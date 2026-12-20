// Phones <-> host over the site's existing relay (backend/motion_relay.go).
// Nothing here is time-critical, so unlike games/motion/link.js there is no peer-to-peer path.
import { API_BASE } from "/utils.js";
const STORE = "toyparty-room";

const PING = 4000, SILENT = 6000, WOKE = 2500, OPENING = 6000; // ms
/** A socket that notices when it is dead. Phones that lock or switch apps often come back to one that looks open but isn't. */
class Socket {
  constructor(hello, onMessage, onDown, { resting = false } = {}) {
    Object.assign(this, { hello, onMessage, onDown, resting, delay: 400, closed: false, asked: 0, heard: 0, tick: Date.now() }); this.open();
    this.timer = setInterval(() => this.check(), 1000); this.wake = () => { if (document.visibilityState === "visible") this.poke(); };
    document.addEventListener("visibilitychange", this.wake); for (const e of ["pageshow", "online", "focus"]) addEventListener(e, this.wake);
  }
  open() {
    clearTimeout(this.retry); this.retry = 0; this.asked = 0; this.born = Date.now(); let ws; try { ws = this.ws = new WebSocket(API_BASE.replace(/^http/, "ws") + "/motion/ws"); } catch { this.ws = null; return this.later(); }
    // an abandoned socket can still speak up later, so every handler checks that it is the current one
    ws.onopen = () => { if (ws !== this.ws) return; this.heard = Date.now(); this.send(this.hello()); };
    ws.onmessage = (e) => { if (ws !== this.ws) return; this.heard = Date.now(); this.asked = 0; let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t !== "pong") { this.delay = 400; this.onMessage(m); } };
    ws.onclose = () => { if (ws === this.ws) this.drop(); };
  }
  drop() { const ws = this.ws; this.ws = null; try { ws?.close(); } catch {} if (this.closed) return; this.onDown?.(); this.later(); }
  later() { clearTimeout(this.retry); this.retry = setTimeout(() => { this.retry = 0; if (!this.sleeping()) this.open(); }, this.delay); this.delay = Math.min(this.delay * 2, 4000); }
  /** A phone page nobody is looking at stays quiet, so a forgotten tab can't take the seat back from the one in use. */
  sleeping() { return this.resting && document.visibilityState === "hidden"; }
  ask(limit) { if (!this.asked) { this.asked = Date.now(); this.limit = limit; } else this.limit = Math.min(this.limit, Date.now() - this.asked + limit); this.send({ t: "ping" }); }
  check() {
    const now = Date.now(), slept = now - this.tick > 5000; this.tick = now; if (this.closed || this.sleeping()) return; if (slept) return this.poke();
    if (!this.ws) { if (!this.retry) this.open(); } else if (this.ws.readyState !== 1) { if (now - this.born > OPENING) this.drop(); } else if (this.asked) { if (now - this.asked > this.limit) this.drop(); } else if (now - this.heard > PING) this.ask(SILENT);
  }
  /** Back from sleep, or the person asked: connect now, or make sure the connection is real. */
  poke() { if (this.closed) return; this.tick = Date.now(); this.delay = 400; if (!this.ws) this.open(); else if (this.ws.readyState === 1 && Date.now() - this.heard > 12000) { this.drop(); this.open(); } else if (this.ws.readyState === 1) { this.asked = 0; this.ask(WOKE); } else if (Date.now() - this.born > 1500) { this.drop(); this.open(); } }
  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  close() { this.closed = true; clearInterval(this.timer); clearTimeout(this.retry); document.removeEventListener("visibilitychange", this.wake); for (const e of ["pageshow", "online", "focus"]) removeEventListener(e, this.wake); this.ws?.close(); }
}

/** on: { room(code), join(id, info), leave(id), msg(id, data), down(), replaced() } */
export function hostRoom(on) {
  let saved = {}; try { saved = JSON.parse(sessionStorage.getItem(STORE)) || {}; } catch {}
  const s = new Socket(() => ({ t: "host", room: saved.room, key: saved.key }), (m) => {
    if (m.t === "room") { saved = { room: m.room, key: m.key }; try { sessionStorage.setItem(STORE, JSON.stringify(saved)); } catch {} on.room(m.room); }
    else if (m.t === "peer") on.join(m.id, m.info || {}); else if (m.t === "peer-gone") on.leave(m.id); else if (m.t === "from") on.msg(m.id, m.d || {}); else if (m.t === "replaced") { s.close(); on.replaced(); }
  }, () => on.down());
  return { send: (id, d) => s.send({ t: "to", id, d }), get room() { return saved.room; }, get key() { return saved.key; } };
}
/** on: { status("linked" | "no-host" | "no-room" | "full" | "offline"), msg(data) }. It never gives up: the party may only be restarting. */
export function joinRoom(room, info, on) {
  const s = new Socket(() => ({ t: "join", room, info: info() }), (m) => {
    if (m.t === "joined") on.status(m.host ? "linked" : "no-host"); else if (m.t === "host-back") { s.send({ t: "up", d: { k: "me", ...info() } }); on.status("linked"); } else if (m.t === "host-gone") on.status("no-host");
    else if (m.t === "err") { on.status(m.code); s.delay = 2500; const ws = s.ws; s.ws = null; ws?.close(); s.later(); } else if (m.t === "down") on.msg(m.d || {});
  }, () => on.status("offline"), { resting: true });
  return { send: (d) => s.send({ t: "up", d }), poke: () => s.poke(), close: () => s.close() };
}
/** Keeps the screen on while the page is in view, where the browser allows it. A locked phone loses its connection. */
export function stayAwake() {
  let lock = null, busy = false; const get = async () => { if (busy || document.visibilityState !== "visible" || (lock && !lock.released)) return; busy = true; try { lock = await navigator.wakeLock?.request("screen"); } catch {} busy = false; };
  for (const e of ["visibilitychange", "pointerup"]) document.addEventListener(e, get); get();
}
/** Coaching text -> raw spec, or null if the compiler can't answer in time. */
export async function compile(room, body) {
  try { const r = await fetch(API_BASE + "/party/compile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ room: room.room, key: room.key, ...body }), signal: AbortSignal.timeout(12000) }); if (!r.ok) return null; return (await r.json()).spec || null; } catch { return null; }
}
/** Saves a finished game for the stats. The party never waits for it, and it doesn't matter if it fails. */
export async function report(room, game) {
  const body = JSON.stringify({ room: room.room, key: room.key, ...game });
  for (let i = 0; i < 3; i++) { try { const r = await fetch(API_BASE + "/party/results", { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(10000) }); if (r.ok || r.status === 400) return; } catch {} await new Promise((ok) => setTimeout(ok, 5000)); }
}
