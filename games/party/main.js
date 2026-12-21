// Host screen: lobby, choosing, demo, coaching, play, results, and a podium when the host ends the party.
// Dev switches: ?cpus=5 adds CPU toys, ?auto=1 starts by itself, ?game=tanks fixes the game, ?fast=1 shortens the waits.
// The party survives a refresh of this page (sessionStorage); Settings has the only reset.
import { GAMES, suits } from "./engine/registry.js";
import { validateSpec, placePoints, sideOf, teamName } from "./engine/brain.js";
import { readInstructions, describe } from "./engine/reader.js";
import { DT } from "./engine/core.js";
import { Stage, liveHat } from "./kit/stage.js";
import { PALETTE, COLOR_IDS, inkOn, TEAM_COLORS } from "./kit/palette.js";
import { HATS } from "./kit/hats.js";
import { makeToy, BODIES } from "./kit/toys.js";
import { wood, cork } from "./kit/materials.js";
import { cyl, box } from "./kit/shapes.js";
import * as sound from "./kit/sound.js";
import { hostRoom, compile, report, stayAwake } from "./net.js";

const VIEWS = {}; const viewOf = async (id) => (VIEWS[id] ??= (await import(`./games/${id}.view.js`)).createView);
const Q = new URLSearchParams(location.search), FAST = Q.has("fast"), $ = (s) => document.querySelector(s);
const SECS = FAST ? { vote: 2, pick: 3, coach: 3, results: 2 } : { vote: 25, pick: 45, coach: 75, results: 10 };
const MAX = 10, hud = $("#hud"), stage = new Stage($("#stage"), $("#labels"));
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e; };
const chip = (p, cls = "") => { const e = el("span", "chip " + cls, p.name); e.style.setProperty("--c", PALETTE[p.color]); e.style.setProperty("--ink", inkOn(p.color)); return e; };
const button = (text, cls, fn) => { const b = el("button", "btn " + cls, text); b.type = "button"; b.onclick = () => { sound.wake(); sound.play("click"); fn(); }; return b; };

const newId = () => Math.random().toString(36).slice(2, 14);
const state = { phase: "lobby", players: [], round: 0, game: null, last: null, options: [], deadline: 0, room: null, pick: "host", turn: 0, chooser: null, stop: null, party: newId(), booted: {} };
const MODES = [["host", "Host picks"], ["vote", "Everyone votes"], ["turns", "Take turns"]];
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const free = () => COLOR_IDS.filter((c) => !state.players.some((p) => p.color === c));
const cleanName = (s) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 12);
const active = () => state.players.filter((p) => p.playing);
const hostOf = () => state.players.find((p) => !p.cpu); // the first person who joined runs the party from their phone
const humans = () => active().filter((p) => !p.cpu);

// ---------------------------------------------------------------- survive a refresh
const SAVE = "toyparty-party";
function save() { try { sessionStorage.setItem(SAVE, JSON.stringify({ v: 1, party: state.party, round: state.round, pick: state.pick, turn: state.turn, last: state.last, booted: state.booted, live: !["lobby", "podium"].includes(state.phase), players: state.players.map(({ pid, id, name, color, hat, score, rank, cpu, peer }) => ({ pid, id, name, color, hat, score, rank, cpu, peer })) })); } catch {} }
let saveT = 0; const saveSoon = () => { if (!saveT) saveT = setTimeout(() => { saveT = 0; save(); }, 250); };
addEventListener("pagehide", save);
function restore() {
  let s = null; try { s = JSON.parse(sessionStorage.getItem(SAVE)); } catch {} if (!s || s.v !== 1) return false;
  Object.assign(state, { party: s.party, round: s.round, pick: s.pick, turn: s.turn, last: s.last, booted: s.booted || {} });
  state.players = s.players.map((p) => ({ ...p, playing: true, online: !!p.cpu, awayAt: Date.now() })); return s.live && state.players.length >= 2;
}
const resumed = restore();

// ---------------------------------------------------------------- phones
const room = hostRoom({
  room(code) { state.room = code; if (state.phase === "lobby") lobby(); badge(); },
  join(peer, info) {
    const pid = String(info.pid || peer).slice(0, 40); let p = state.players.find((x) => x.pid === pid);
    const ban = state.booted[pid] - Date.now(); if (ban > 0) return room.send(peer, { k: "booted", ms: ban });
    if (!p) {
      if (state.players.length >= MAX) return room.send(peer, { k: "full" });
      const c = free(); p = { pid, id: "h" + pid, name: cleanName(info.name) || "Player", color: c.includes(info.color) ? info.color : c[0], hat: HATS.includes(info.hat) ? info.hat : HATS[(Math.random() * HATS.length) | 0], score: 0, rank: 0, playing: false };
      state.players.push(p); seat(p); sound.play("join");
    } else dress(p, info, state.phase === "lobby" || !p.playing); // changes made while the phone was cut off
    if (p.online && p.peer && p.peer !== peer && p.tab !== info.tab) room.send(p.peer, { k: "moved" }); // same phone, second tab: the newest one wins
    p.peer = peer; p.tab = info.tab; p.online = true; changed();
  },
  leave(peer) { const p = state.players.find((x) => x.peer === peer); if (!p) return; p.online = false; const at = (p.awayAt = Date.now()); setTimeout(() => { if (!p.online && p.awayAt === at && state.phase === "lobby") remove(p); }, LOBBY_AWAY); changed(); },
  msg(peer, d) {
    const p = state.players.find((x) => x.peer === peer); if (!p) return;
    if (d.round !== undefined && d.round !== state.round) return; // sent before a dropout, for a round that is over
    if (d.k === "me") { dress(p, d, state.phase === "lobby" || !p.playing); changed(); }
    if (d.k === "vote" && state.phase === "choose" && state.options.includes(d.game) && !p.cpu && (state.pick === "vote" || state.chooser === p.pid)) { p.vote = d.game; changed(); }
    if (d.k === "draft" && writing() && !p.locked) { p.text = String(d.text || "").slice(0, 400); aim(p, d.target); }
    if (d.k === "lock" && writing() && !p.locked) { p.text = String(d.text || "").slice(0, 400); aim(p, d.target); p.lockedAt = (Date.now() - state.coachFrom) / 1000; lock(p); changed(); }
    if (d.k === "unlock" && writing()) { p.locked = false; p.lockedAt = null; p.build = null; p.spec = null; changed(); }
    if (d.k === "host" && p === hostOf()) hostDo(d);
  },
  down() {}, replaced() { hud.replaceChildren(el("div", "sheet center", el("h2", "", "This party moved to another tab"))); },
});
/** Name and hat can change any time; the color only while not in a game, since plans name people by color. */
const dress = (p, d, color = true) => { if (cleanName(d.name)) p.name = cleanName(d.name); if (color && free().includes(d.color)) p.color = d.color; if (HATS.includes(d.hat)) p.hat = d.hat; };
const LOBBY_AWAY = 5 * 60e3, GRACE = 25e3; // ms
const remove = (p) => { state.players = state.players.filter((x) => x !== p); changed(); };
const gone = (p) => p.booted || (!p.cpu && !p.online && Date.now() - p.awayAt > GRACE); // a phone that blinked off is still playing
const manOf = (p) => sideOf(GAMES[state.game].manifest, p.team); // what this player is playing by: their side's rules in a one-sided game
/** Whom the player tapped to go after: a color in the game with them, on the other side in a team game, or nobody. */
const aim = (p, c) => { p.target = c && active().some((x) => x !== p && x.color === c && (p.team === undefined || x.team !== p.team)) ? c : null; };
/** Out of the party. A person can come back, but not for 10 seconds. */
function boot(p) {
  if (!p.cpu) { state.booted[p.pid] = Date.now() + 10e3; if (p.online && p.peer) room.send(p.peer, { k: "booted", ms: 10e3 }); }
  p.booted = true; p.playing = false; p.online = false; remove(p);
}
/** Someone new arrives mid-party: straight into the game being set up if there's still time to coach, otherwise from the next one. */
function seat(p) {
  const ph = state.phase; if (["lobby", "choose", "podium"].includes(ph)) { p.playing = true; return; } if (!["demo", "coach"].includes(ph)) return;
  const m = GAMES[state.game].manifest; p.playing = true; Object.assign(p, { locked: false, lockedAt: null, text: "", spec: null, build: null, target: null, team: undefined });
  if (m.teams) { const n = [0, 1].map((t) => active().filter((x) => x !== p && x.team === t).length); p.team = n[0] <= n[1] ? 0 : 1; }
  p.cls = manOf(p).classes[0].id;
}
/** The host's phone (or the big screen's Settings) running the party. */
function hostDo(d) {
  if (d.do === "mode" && MODES.some(([k]) => k === d.pick)) { state.pick = d.pick; changed(); }
  if (d.do === "start" && ["lobby", "podium"].includes(state.phase)) skip?.();
  if (d.do === "skip" && ["demo", "coach", "results"].includes(state.phase)) skip?.();
  if (d.do === "endgame") endGame();
  if (d.do === "endparty") stopParty("end");
  if (d.do === "boot") { const q = state.players.find((x) => x.pid === d.pid); if (q && q !== hostOf()) boot(q); }
}
/** Stop the game being played now; it still counts, as it stands. */
function endGame() { if (state.phase === "play") live?.endNow?.(); }
/** Leave the party loop now: "end" goes to the podium, "reset" back to the lobby with every score at 0. */
function stopParty(kind) { if (state.phase === "lobby") { if (kind === "reset") freshParty(); return; } if (state.phase === "podium") { if (kind === "reset") skip?.(); return; } state.stop = kind; skip?.(); live?.fail?.(); }
function freshParty() { state.party = newId(); state.round = 0; state.turn = 0; state.last = null; state.booted = {}; for (const p of state.players) Object.assign(p, { score: 0, rank: 0, gained: 0, place: 0, playing: true, locked: false, spec: null }); if (state.phase === "lobby") lobby(); changed(); }
function push(p) {
  if (!p.peer || !p.online) return; const h = hostOf(), c = state.players.find((x) => x.pid === state.chooser);
  room.send(p.peer, { k: "state", phase: p.playing || state.phase === "lobby" ? state.phase : "wait", ms: Math.max(0, state.deadline - Date.now()), game: state.game, options: state.options, taken: state.players.filter((x) => x !== p).map((x) => x.color), round: state.round, code: state.room,
    pick: state.pick, chooser: c ? c.name : null, mine: state.pick === "vote" || c === p, host: p === h, hostName: h?.name || "", count: state.players.length,
    people: p === h ? state.players.map((x) => ({ pid: x.pid, name: x.name, color: x.color, cpu: !!x.cpu, online: !!(x.cpu || x.online) })) : null,
    rivals: active().filter((x) => x !== p).map((x) => ({ name: x.name, color: x.color, team: x.team, score: x.score })), me: { name: p.name, color: p.color, hat: p.hat, text: p.text, vote: p.vote, locked: !!p.locked, summary: p.spec?.summary || null, quotes: p.spec?.quotes || [], talk: p.spec?.talk || [], target: p.target || null, team: p.team, score: p.score, place: p.place, gained: p.gained, rank: p.rank } });
}
let onChange = null; function changed() { for (const p of state.players) push(p); onChange?.(); menu(); badge(); saveSoon(); }

/** Coaching text -> spec: the compiler if it answers in time, the offline reader if not. */
function lock(p) {
  p.locked = true; sound.play("pop"); const man = manOf(p), text = (p.text || "").trim(), build = (p.build = {});
  const done = (spec) => { if (p.build !== build) return; if (p.target) { spec.rival = p.target; if (spec.ally === p.target) spec.ally = null; spec.summary = `${spec.summary} Goes after ${p.target}.`.trim(); } p.spec = spec; push(p); };
  build.source = p.cpu ? "cpu" : text ? "claude" : "blank"; build.promise = p.cpu || !text ? Promise.resolve(done(readInstructions(man, text))) : compile(room, { game: man.id, class: p.cls, color: p.color, text }).then((raw) => { if (!raw) build.source = "offline"; done(raw ? validateSpec(man, raw) : readInstructions(man, text)); });
}

// ---------------------------------------------------------------- timing
let skip = null;
/** Resolves when time is up, when cond() holds, or when the host skips ahead. */
function until(secs, cond) {
  state.deadline = Date.now() + secs * 1000; changed();
  return new Promise((ok) => { let t; const end = () => { clearInterval(t); skip = null; ok(); }; skip = end; t = setInterval(() => { const ms = state.deadline - Date.now(), c = $("#count"); if (c) { c.textContent = Math.max(0, Math.ceil(ms / 1000)); c.classList.toggle("hot", ms < 10000); } if (ms <= 0 || cond?.()) end(); }, 100); });
}
const skipBtn = (text) => button(text, "quiet", () => skip?.());
const setPhase = (ph, body) => { state.phase = ph; document.body.dataset.phase = ph; onChange = null; hud.replaceChildren(...body); };

// ---------------------------------------------------------------- what's on the table
let live = null;
let lastT = performance.now();
requestAnimationFrame(function loop(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  try { live?.frame(dt); } catch (e) { console.error(e); live?.fail?.(); live = null; }
  stage.render(dt); requestAnimationFrame(loop);
});
function show(next) { stage.clear(); live = next; }

/** Everyone standing on blocks. Taller block = better place. */
function lineup(list, { heights = false, body = "figure" } = {}) {
  stage.clear(); stage.inset = { left: 0, right: 0, top: state.phase === "lobby" ? 0 : 40, bottom: 0 };
  const n = Math.max(1, list.length), toys = [], pts = []; stage.scatter(n * 0.8 + 3, 4.2); stage.shadowArea(n * 0.9 + 5);
  const base = box(n * 1.55 + 1.2, 0.4, 3.2, cork(), 0, -0.2, 0, 0.08); stage.root.add(base);
  list.forEach((p, i) => { const x = (i - (n - 1) / 2) * 1.55, h = heights ? 0.3 + 1.9 * (1 - (p.rank - 1) / Math.max(1, n - 1)) : 0.3, t = makeToy(p.body || body, p.color, p.hat); stage.root.add(box(1.25, h, 1.25, wood(["#f0b35a", "#7cc6a4", "#e88f72", "#8fb8e8"][i % 4]), x, h / 2, 0, 0.07)); t.position.set(x, h, 0); t.scale.setScalar(1.35); t.rotation.y = -Math.PI / 2; stage.root.add(t); toys.push({ t, h, p }); pts.push({ x: x - 0.5, y: 0, z: 0.8 }, { x: x + 0.5, y: h + 2.7, z: 0 }); });
  let time = 0; return { toys, frame(dt) { time += dt; toys.forEach(({ t, h, p }, i) => { t.position.y = h + Math.max(0, Math.sin(time * 4 + i * 1.1)) * (heights && p.rank === 1 ? 0.4 : 0.09); t.rotation.y = -Math.PI / 2 + Math.sin(time * 1.3 + i) * 0.25; liveHat(t, dt); if (p.pid) stage.place(stage.tag(p), t.position.x, t.position.y + 2.45, 0); }); stage.frame(pts, { pad: 0.6, pitch: 0.32, min: 10 }); } };
}
const ATTRACT = [["tank", "red", "cowboy"], ["marble", "blue", "crown"], ["horse", "pink", "party"], ["figure", "yellow", "wizard"], ["car", "green", "viking"], ["snake", "orange", "propeller"], ["bike", "cyan", "duck"]].map(([body, color, hat]) => ({ body, color, hat, rank: 1 }));

// ---------------------------------------------------------------- lobby
const CPU_NAMES = ["Biscuit", "Waffles", "Pickle", "Noodle", "Turnip", "Muffin", "Gizmo", "Sprout", "Button", "Wobble"];
function addCpu() { if (state.players.length >= MAX) return; const c = shuffle(free())[0], used = state.players.map((p) => p.name), p = { pid: "cpu" + Math.random(), id: "c" + c, cpu: true, name: CPU_NAMES.find((n) => !used.includes(n)), color: c, hat: HATS[(Math.random() * HATS.length) | 0], score: 0, rank: 0, playing: false }; state.players.push(p); seat(p); changed(); }
const modeRow = (after) => el("div", "rounds", ...MODES.map(([k, label]) => { const b = button(label, "pick", () => { state.pick = k; changed(); after?.(); }); b.setAttribute("aria-pressed", String(state.pick === k)); return b; }));
const joinUrl = () => (state.room ? new URL("/games/party/pad.html#" + state.room, location.href).href : "");
function qrOf(url, cell = 4) { const box = el("div", "qr"); if (url && globalThis.qrcode) { const q = qrcode(0, "M"); q.addData(url); q.make(); box.innerHTML = q.createSvgTag({ cellSize: cell, margin: 2, scalable: true }); box.firstChild.setAttribute("aria-label", "QR code to join"); } return box; }
let lobbySig = "";
function lobby() {
  const qr = qrOf(joinUrl()), list = el("div", "crew"), go = button("Start the party", "big", () => skip?.()), modes = el("div", "modes");
  setPhase("lobby", [el("section", "join", el("h1", "", "Toy Party"), el("span", "wip", "Work in progress"), el("p", "lead", "You coach. Your toy plays."), qr, el("p", "", "Scan to join, or enter ", el("b", "code", state.room || "...."), el("br"), `at ${location.host}/games/party/pad.html`), el("p", "small", "Next game picked by:"), modes, el("div", "row", button("Add a CPU toy", "quiet", addCpu), go)), list]);
  onChange = () => {
    const ps = state.players, h = hostOf(); go.disabled = ps.length < 2; modes.replaceChildren(modeRow());
    list.replaceChildren(ps.length ? el("p", "crewcount", `${ps.length} of ${MAX} in`, h && el("small", "", `. ${h.name} is the host and can start from their phone`)) : el("p", "crewcount", "Waiting for players. 2 to 10 can play."), ...ps.filter((p) => p.cpu || !p.online).map((p) => button(p.cpu ? `Remove ${p.name}` : `${p.name} is away. Remove`, "tiny", () => remove(p))));
    const sig = JSON.stringify(ps.map((p) => [p.name, p.color, p.hat])); if (sig !== lobbySig || !live) { lobbySig = sig; live = ps.length ? lineup(ps) : lineup(ATTRACT); }
    stage.inset = { left: stage.w * 0.36, right: 0, top: 20, bottom: 40 };
  };
  live = null; onChange();
}

// ---------------------------------------------------------------- one round
/** The full list of games that suit this many players. Picked by the host, by a vote of the people (CPUs never vote) or by each person in turn. */
async function choose() {
  const n = active().length, ps = humans(); state.options = Q.get("game") ? [Q.get("game")] : suits(n); state.ballot = {}; state.game = null; state.chooser = null; state.choice = null;
  for (const p of state.players) p.vote = null;
  const fallback = () => { const pool = state.options.filter((id) => id !== state.last); return shuffle(pool.length ? pool : [...state.options])[0]; };
  if (state.options.length === 1) return state.options[0]; if (!ps.length) return fallback();
  const mode = state.pick, chooser = mode === "vote" ? null : mode === "host" ? hostOf() : ps[state.turn++ % ps.length]; state.chooser = chooser?.pid || null;
  const tiles = state.options.map((id) => { const m = GAMES[id].manifest, tally = el("span", "tally"), b = el("button", "tile", el("b", "", m.name), el("small", "", m.sides ? "Two sides" : m.teams ? "Teams" : "Free for all"), tally); b.type = "button"; b.onclick = () => { sound.wake(); sound.play("click"); state.choice = id; skip?.(); }; return { id, tally, e: b }; });
  live = lineup(active()); stage.inset = { left: 0, right: 0, top: stage.h * 0.55, bottom: 0 };
  const head = mode === "vote" ? "Vote for the next game on your phone" : `${chooser.name} ${mode === "turns" ? "gets to pick this time" : "picks the next game"}`;
  setPhase("choose", [el("section", "sheet top", el("p", "eyebrow", `Game ${state.round}`), el("div", "row spread", el("h2", "", head), el("span", "count", "")), el("div", "tiles", ...tiles.map((c) => c.e))), skipBtn("Pick for us")]);
  hud.querySelector(".count").id = "count";
  onChange = () => { for (const c of tiles) c.tally.replaceChildren(...humans().filter((p) => p.vote === c.id).map((p) => chip(p))); };
  const who = () => state.players.find((p) => p.pid === state.chooser);
  await until(mode === "vote" ? SECS.vote : SECS.pick, () => (mode === "vote" ? humans().every((p) => p.vote || gone(p)) : !who() || who().vote || gone(who())));
  if (state.choice) return state.choice;
  state.ballot = Object.fromEntries(state.options.map((id) => [id, humans().filter((p) => p.vote === id).length]));
  const votes = (id) => humans().filter((p) => p.vote === id).length, top = Math.max(...state.options.map(votes)); return top ? shuffle(state.options.filter((id) => votes(id) === top))[0] : fallback();
}

/** Short live clips of the real simulation, one caption each. */
async function demoReel(id, onCaption, loop) {
  const G = GAMES[id], make = await viewOf(id); let k = 0, stop = false, finish; const done = new Promise((ok) => (finish = ok));
  const start = () => {
    if (stop) return; const clip = G.demo[k], sim = G.create({ players: clip.players.map((p) => ({ ...p })), seed: 5 + k, demo: true, map: clip.map }); clip.prep?.(sim); sim.events.length = 0; stage.clear(); const view = make(stage, sim); onCaption(clip.caption, k, G.demo.length);
    let t = 0, acc = 0, first = true; const me = { fail: () => finish(), frame(dt) { acc = Math.min(acc + dt, 0.1); while (acc >= DT) { acc -= DT; t += DT; clip.during?.(sim); sim.step(); } view.update(dt, sim.events.splice(0)); if (first) { stage.look.copy(stage.goal.c); stage.dist = stage.goal.d; stage.pitchNow = stage.pitch; first = false; } if (t > clip.secs) { k++; if (k >= G.demo.length) { if (!loop) return finish(); k = 0; } start(); } } }; live = me;
  };
  start(); return { done, stop() { stop = true; finish(); } };
}
/** Teams are drawn before the demo, so in a one-sided game everyone watches knowing which side they'll coach. */
function deal() {
  const m = GAMES[state.game].manifest, ps = active(); state.coachFrom = Date.now(); // writing opens now
  for (const p of ps) { p.locked = false; p.lockedAt = null; p.text = ""; p.spec = null; p.build = null; p.team = undefined; p.target = null; }
  if (m.teams) shuffle([...ps]).forEach((p, i) => (p.team = i % 2));
  for (const p of ps) p.cls = manOf(p).classes[0].id; // every toy is the same; only the plan differs
}
/** Phones can write their plan from the moment the game is picked: through the demo and the coaching. */
const writing = () => ["demo", "coach"].includes(state.phase);
async function demo() {
  const m = GAMES[state.game].manifest, cap = el("p", "caption", ""), dots = el("div", "dots"); stage.inset = { left: 0, right: 0, top: 150, bottom: 150 };
  setPhase("demo", [el("section", "title", el("h2", "", m.name), el("p", "", m.goal)), el("section", "lower", cap, dots), skipBtn("Skip demo")]); changed();
  let early = false; skip = () => (early = true); // pressed while the game is still loading
  const reel = await demoReel(state.game, (t, k, n) => { cap.textContent = t; dots.replaceChildren(...Array.from({ length: n }, (_, i) => el("i", i === k ? "on" : ""))); }, false);
  skip = () => reel.stop(); if (early) reel.stop(); await reel.done; skip = null;
}
async function coach() {
  const m = GAMES[state.game].manifest, ps = { every: (f) => active().every(f), map: (f) => active().map(f), filter: (f) => active().filter(f), [Symbol.iterator]: () => active()[Symbol.iterator]() }; // newcomers can still join while people write
  const cap = el("p", "caption small", ""), who = el("div", "who"); stage.inset = { left: 0, right: Math.min(430, stage.w * 0.34), top: 60, bottom: 110 };
  setPhase("coach", [el("section", "side", el("h2", "", "Coach your toy"), el("p", "", "On your phone: write your plan and pick whom to go after. Nobody else can see it."), el("div", "bigcount", ""), who, el("ul", "rules", ...m.rules.map((r) => el("li", "", r)))), el("section", "lower left", cap), skipBtn("Start now")]);
  hud.querySelector(".bigcount").id = "count";
  onChange = () => { const row = (p) => { const c = chip(p, p.locked ? "in" : "out"); c.append(el("small", "", p.locked ? "ready" : p.online || p.cpu ? "writing" : "reconnecting")); return c; }; who.replaceChildren(...(m.teams ? [0, 1].map((t) => el("div", "team", el("h4", "", teamName(m, t)), m.sides && el("p", "job", m.sides[t].job), ...ps.filter((p) => p.team === t).map(row))) : ps.map(row))); };
  const reel = await demoReel(state.game, (t) => (cap.textContent = t), true);
  for (const p of ps) if (p.cpu) { const { ideas } = manOf(p); p.text = ideas[(Math.random() * ideas.length) | 0]; lock(p); }
  await until(SECS.coach, () => ps.every((p) => p.locked || gone(p)));
  if (state.stop) return reel.stop();
  for (const p of ps) if (!p.locked) lock(p);          // time's up: whatever they had typed counts
  state.deadline = 0; changed(); const side = hud.querySelector(".side"); side.replaceChildren(el("h2", "", "Winding up the toys"), el("p", "", "Pens down. Here we go."));
  await Promise.all(ps.map((p) => p.build?.promise)); reel.stop();
}
async function play() {
  const G = GAMES[state.game], m = G.manifest, make = await viewOf(state.game), ps = active();
  const sim = G.create({ players: ps.map((p) => ({ id: p.id, name: p.name, color: p.color, hat: p.hat, cls: p.cls, spec: p.spec, team: p.team })), seed: (Math.random() * 2 ** 31) | 0 });
  stage.clear(); stage.inset = { left: Math.min(290, stage.w * 0.24), right: 10, top: 96, bottom: 74 }; const view = make(stage, sim);
  const rows = new Map(), roster = el("aside", "roster"), clock = el("div", "clock", el("small", "", ""), el("b", "", "")), board = m.teams ? el("div", "board") : null, ticker = el("p", "ticker", "");
  for (const t of m.teams ? [0, 1] : [null]) { if (t !== null) { const h = el("h4", "", teamName(m, t)); h.style.color = m.sides ? m.sides[t].color : t ? "#a9b8ff" : TEAM_COLORS[0]; roster.append(h); } for (const p of sim.players) if (t === null || p.team === t) { const r = { v: el("b", "val", ""), i: el("small", "", "") }, c = chip(p); r.e = el("div", "rrow", c, r.v, r.i); rows.set(p.id, r); roster.append(r.e); } }
  setPhase("play", [roster, el("header", "topbar", clock, board), ticker, el("div", "big321", "")]); changed();
  let hide = 0, ui = 0, acc = 0, go = false, finish; const done = new Promise((ok) => (finish = ok)), say = (t, big) => { ticker.textContent = t; ticker.className = "ticker show" + (big ? " loud" : ""); hide = 2.4; };
  const hudTick = () => { for (const p of sim.players) { const s = sim.status(p), r = rows.get(p.id); r.v.textContent = `${s.value} ${s.unit}`; r.i.textContent = s.intent || ""; r.e.classList.toggle("gone", s.out); } const c = sim.clock(); clock.firstChild.textContent = sim.clockLabel(); clock.lastChild.textContent = c === null || sim.golden ? "" : Math.ceil(c); clock.classList.toggle("hot", c !== null && c < 10); if (board && sim.board) board.replaceChildren(...sim.board().map(({ text, color, ink }) => { const b = el("b", "", text); b.style.background = color; b.style.color = ink || ""; return b; })); else if (board) { const a = el("b", "", String(sim.score[0])), b = el("b", "", String(sim.score[1])); a.style.background = TEAM_COLORS[0]; b.style.background = TEAM_COLORS[1]; board.replaceChildren(a, b); } };
  // talk: lines compiled out of each plan, said when their moment comes (spec.talk, TALK_WHEN)
  const host = (id) => ps.find((p) => p.id === id), byId = new Map(sim.players.map((p) => [p.id, p])); let leader = null, score = sim.score ? [...sim.score] : null; const outs = new Set();
  const speak = talker(), talk = (id, when) => { const p = host(id); if (p && !p.booted) speak(id, p.spec?.talk, when); };
  const side = (t, when) => { const q = rngPick(sim.players.filter((p) => p.team === t && host(p.id)?.spec?.talk?.some((x) => x.when === when))); if (q) talk(q.id, when); };
  const watch = () => {
    if (score) { for (const t of [0, 1]) if (sim.score[t] > score[t]) { side(t, "lead"); side(1 - t, "behind"); } score = [...sim.score]; }
    else { const first = sim.ranking()[0]; if (first !== leader && leader !== null) { talk(first, "lead"); talk(leader, "behind"); } leader = first; }
    for (const p of sim.players) if (!outs.has(p.id) && sim.status(p).out) { outs.add(p.id); talk(p.id, "hurt"); }
    speak.flush();
    for (const p of ps) { const sp = byId.get(p.id); if (!sp || !p.peer || !p.online || p.cpu) continue; const a = sp.intent || null; if (a !== p.doing) { p.doing = a; room.send(p.peer, { k: "doing", a, label: m.sides ? sideOf(m, p.team).actions[a]?.label || "" : m.actions[a]?.label || "" }); } }
  };
  let watchT = 0;
  live = { sim, fail: () => finish(), endNow() { sim.over = true; finish(); }, frame(dt) {
    if (go) { acc = Math.min(acc + dt, 0.1); while (acc >= DT && !sim.over) { acc -= DT; sim.step(); } }
    const ev = sim.events.splice(0); for (const e of ev) { if (e.text) say(e.text, ["goal", "roundwin", "win", "whistle"].includes(e.type)); if (typeof e.by === "string" && e.by !== e.id && byId.has(e.by)) { talk(e.by, "hit"); if (byId.has(e.id)) talk(e.id, "hurt"); } } view.update(dt, ev);
    if (hide > 0 && (hide -= dt) <= 0) ticker.className = "ticker"; if ((ui -= dt) < 0) { ui = 0.15; hudTick(); } if (go && (watchT -= dt) < 0) { watchT = 0.3; watch(); } if (sim.over) finish();
  } };
  const big = hud.querySelector(".big321"); if (!FAST) for (const t of ["3", "2", "1"]) { big.textContent = t; sound.play("count"); await new Promise((r) => setTimeout(r, 800)); }
  big.textContent = "Go!"; sound.play("go"); go = true; setTimeout(() => big.remove(), 700); for (const p of shuffle([...ps])) talk(p.id, "start");
  await done; for (const p of ps) p.doing = undefined; await new Promise((r) => setTimeout(r, FAST ? 200 : 900)); live = null; return sim;
}
const rngPick = (a) => a[(Math.random() * a.length) | 0];
/** Says a toy's line for a moment, if it has one: one toy at a time, a few seconds apart per toy, and a line that waited too long is dropped. */
function talker() {
  const wait = [], said = new Map(); let last = -1e9;
  const out = () => { const now = performance.now(); while (wait.length && now - wait[0].at > 2500) wait.shift(); if (!wait.length || now - last < 900) return; const { id, line } = wait.shift(); if (stage.say(id, line)) { last = now; said.set(id, now); sound.play("pop"); } };
  const speak = (id, talk, when) => { const lines = (talk || []).filter((t) => t.when === when); if (!lines.length || performance.now() - (said.get(id) ?? -1e9) < 5000 || wait.some((w) => w.id === id)) return; wait.push({ id, line: rngPick(lines).line, at: performance.now() }); out(); };
  speak.flush = out; return speak;
}
/** Best score first, ties share a place. */
function rank(list) { const s = [...list].sort((a, b) => b.score - a.score); s.forEach((p, i) => (p.rank = i && s[i - 1].score === p.score ? s[i - 1].rank : i + 1)); return s; }
/** Tournament points. First place gets one point per toy in the game, each place after one fewer (5 toys: 5, 4, 3, 2, 1), ties share the better place. Teams: the winners share first place and the losers share the place after the last winner; a draw shares first. How well a toy played never counts, only where it finished. */
function award(sim) {
  const ps = active().filter((p) => sim.players.some((q) => q.id === p.id)), by = (id) => ps.find((p) => p.id === id) || {}, order = sim.ranking(); // someone booted mid-game is skipped
  for (const p of ps) p.gained = 0;
  if (sim.result) { const r = sim.result(); for (const t of r.teams) { const place = r.winner < 0 || r.teams[r.winner] === t ? 0 : r.teams[r.winner].ids.length; for (const id of t.ids) { by(id).gained = placePoints(sim.players.length, place); by(id).place = place ? 2 : 1; } } }
  else { let place = 0; order.forEach((id, i) => { const a = sim.players.find((p) => p.id === id), prev = i && sim.players.find((p) => p.id === order[i - 1]); if (i && !sim.tied(a, prev)) place = i; by(id).gained = placePoints(sim.players.length, place); by(id).place = place + 1; }); }
  for (const p of ps) p.score += p.gained; const s = rank(ps); save(); return { order: order.map(by), table: s };
}
/** One finished game for the stats page: classes, plans and places. No names. Test runs (?game, ?auto, ?fast) stay out unless ?log is there. */
function record(sim) {
  if ((["game", "auto", "fast"].some((k) => Q.has(k)) && !Q.has("log")) || state.round > 50) return; const m = GAMES[state.game].manifest;
  report(room, { party: state.party, game: state.game, round: state.round, rounds: state.round, seconds: sim.t, votes: state.ballot, toys: active().filter((p) => p.build && sim.players.some((q) => q.id === p.id)).map((p) => { const s = sim.status(sim.players.find((q) => q.id === p.id)); return { cpu: !!p.cpu, class: p.cls, side: m.sides?.[p.team].key || "", team: m.teams ? p.team : -1, place: p.place, result: `${s.value} ${s.unit}`.trim(), prompt: (p.text || "").trim(), source: p.build.source, summary: p.spec?.summary || "", spec: p.spec, lock: p.cpu ? null : p.lockedAt }; }) });
}
async function results(sim) {
  const { table } = award(sim); record(sim); const pts = new Map(table.map((p) => [p, p.gained])); const m = GAMES[state.game].manifest, r = sim.result?.(), head = r ? (r.headline ? r.headline : r.winner < 0 ? "It's a draw" : `${r.teams[r.winner].name} win ${Math.max(...sim.score)} to ${Math.min(...sim.score)}`) : `${active().filter((p) => p.place === 1).map((p) => p.name).join(" and ")} won ${m.name}`;
  state.phase = "results"; live = lineup(table, { heights: true });
  const speak = talker(), cheer = setInterval(() => speak.flush(), 200); setTimeout(() => { for (const p of shuffle([...table])) speak(p.id, p.spec?.talk, p.place === 1 ? "win" : "lose"); }, 600); setTimeout(() => clearInterval(cheer), 8000); stage.inset = { left: 0, right: Math.min(460, stage.w * 0.36), top: 40, bottom: 40 };
  setPhase("results", [el("section", "side", el("h2", "", head), el("p", "", "The party goes on until the host ends it."), el("ol", "table", ...table.map((p) => el("li", "", el("i", "", String(p.rank)), chip(p), el("small", "", `+${pts.get(p)}`), el("b", "", String(p.score)))))), skipBtn("Next")]); changed(); sound.play("win");
  await until(SECS.results);
}
async function podium() {
  for (const p of state.players) p.doing = undefined;
  const t = rank(state.players), win = t.filter((p) => p.rank === 1), order = [...t.filter((_, i) => i % 2).reverse(), ...t.filter((_, i) => i % 2 === 0)]; state.phase = "podium"; live = lineup(order, { heights: true }); stage.inset = { left: 0, right: 0, top: 190, bottom: 90 };
  setPhase("podium", [el("section", "title", el("h2", "", `${win.map((p) => p.name).join(" and ")} ${win.length > 1 ? "win" : "wins"} the party`), el("p", "", t.slice(0, 5).map((p) => `${p.name} ${p.score}`).join("   "))), el("div", "row bottom", button("New party", "big", () => skip?.()))]); changed(); sound.play("win");
  const rain = setInterval(() => stage.burst((Math.random() - 0.5) * 12, 5, 0, Object.values(PALETTE), 24, 4, 0.18), 600); await until(600); clearInterval(rain);
}

// ---------------------------------------------------------------- settings, and the way in that's always on screen
const menuEl = $("#menu"), badgeEl = $("#joinbadge"); let menuOpen = false, resetArm = 0, badgeCode = "";
function menu() {
  menuEl.hidden = !menuOpen; if (!menuOpen) return; const h = hostOf(), ph = state.phase, inParty = !["lobby", "podium"].includes(ph), armed = resetArm > Date.now();
  const close = button("Close", "tiny", () => { menuOpen = false; menu(); });
  menuEl.replaceChildren(el("div", "menubox", el("div", "row spread", el("h3", "", "Settings"), close),
    el("h4", "", "Who picks the next game"), modeRow(),
    el("h4", "", "Players"), el("div", "mlist", ...state.players.map((p) => el("div", "mrow", chip(p), el("small", "", p === h ? "host" : p.cpu ? "CPU" : p.online ? "" : "away"), button(p.cpu ? "Remove" : "Boot", "tiny", () => boot(p))))),
    state.players.length < MAX && button("Add a CPU toy", "tiny", addCpu),
    el("h4", "", "Party"), el("div", "row wrap", ph === "play" && button("End this game now", "quiet", endGame), inParty && button("End the party", "quiet", () => { menuOpen = false; stopParty("end"); }),
      button(armed ? "Press again to reset everything" : "Reset", "quiet danger", () => { if (resetArm > Date.now()) { resetArm = 0; menuOpen = false; stopParty("reset"); } else { resetArm = Date.now() + 4000; menu(); setTimeout(menu, 4100); } })),
    el("p", "small", "Reset sets every score to 0 and goes back to the lobby. Refreshing this page doesn't reset anything.")));
  close.focus({ preventScroll: true });
}
/** A small code and QR in the corner, so people can join at any time. */
function badge() {
  const show = !!state.room && state.phase !== "lobby"; badgeEl.hidden = !show; if (!show || badgeCode === state.room) return; badgeCode = state.room;
  badgeEl.replaceChildren(qrOf(joinUrl(), 3), el("p", "", "Join", el("b", "", state.room)));
}
$("#gear").onclick = () => { sound.wake(); menuOpen = !menuOpen; menu(); };
addEventListener("keydown", (e) => { if (e.key === "Escape" && menuOpen) { menuOpen = false; menu(); } });
$("#mute").onclick = (e) => { sound.wake(); sound.setMuted(!sound.isMuted()); e.target.textContent = sound.isMuted() ? "Sound off" : "Sound on"; };
$("#full").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());

// ---------------------------------------------------------------- go
/** Game after game until the host ends the party (or resets it). */
async function party() {
  for (;;) {
    state.round++; for (const p of state.players) p.playing = true; save();
    state.game = await choose(); if (state.stop) return; await document.fonts.ready; deal();
    if (!FAST) await demo(); if (state.stop) return;
    await coach(); if (state.stop) return;
    const sim = await play(); if (state.stop) return;
    await results(sim); state.last = state.game; if (state.stop) return;
  }
}
async function main() {
  if (!state.players.length) for (let i = 0; i < +(Q.get("cpus") || 0); i++) addCpu();
  let resume = resumed;
  for (;;) {
    if (!resume) { freshParty(); lobby(); if (!Q.has("auto")) await new Promise((ok) => (skip = () => { if (state.players.length >= 2) { skip = null; ok(); } })); }
    resume = false; state.stop = null; await party(); const why = state.stop; state.stop = null;
    if (why === "end") await podium();
  }
}
// For poking at from the console and for tests: ff(20) plays 20 seconds of the current game without drawing them.
globalThis.toyparty = { state, stage, get live() { return live; }, skip: () => skip?.(), ff(secs) { for (let t = 0; t < secs && live; t += 1 / 30) live.frame(1 / 30); stage.look.copy(stage.goal.c); stage.dist = stage.goal.d; stage.pitchNow = stage.pitch; } };
stayAwake(); document.fonts.load("600 20px Jost").finally(main);
