// Phones <-> host over the site's existing relay (backend/motion_relay.go).
// Nothing here is time-critical, so unlike games/motion/link.js there is no peer-to-peer path.
import { API_BASE } from "/utils.js";
const STORE = "toyparty-room";

class Socket {
  constructor(hello, onMessage, onDown) { Object.assign(this, { hello, onMessage, onDown, delay: 400, closed: false }); this.open(); }
  open() {
    const ws = (this.ws = new WebSocket(API_BASE.replace(/^http/, "ws") + "/motion/ws"));
    ws.onopen = () => { this.delay = 400; this.send(this.hello()); };
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.onMessage(m); };
    ws.onclose = () => { if (this.closed) return; this.onDown?.(); setTimeout(() => this.open(), this.delay); this.delay = Math.min(this.delay * 2, 6000); };
  }
  send(o) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  close() { this.closed = true; this.ws.close(); }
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
export function joinRoom(room, info, on) {
  const s = new Socket(() => ({ t: "join", room, info: info() }), (m) => {
    if (m.t === "joined") on.status(m.host ? "linked" : "no-host"); else if (m.t === "host-back") { s.close(); on.rejoin(); } else if (m.t === "host-gone") on.status("no-host");
    else if (m.t === "err") { if (m.code === "no-room") s.close(); on.status(m.code); } else if (m.t === "down") on.msg(m.d || {});
  }, () => on.status("offline"));
  return { send: (d) => s.send({ t: "up", d }), close: () => s.close() };
}
/** Coaching text -> raw spec, or null if the compiler can't answer in time. */
export async function compile(room, body) {
  try { const r = await fetch(API_BASE + "/party/compile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ room: room.room, key: room.key, ...body }), signal: AbortSignal.timeout(12000) }); if (!r.ok) return null; return (await r.json()).spec || null; } catch { return null; }
}
