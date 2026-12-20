// Host screen: lobby, vote, demo, coaching, play, results, podium.
// Dev switches: ?cpus=5 adds CPU toys, ?auto=1 starts by itself, ?game=tanks fixes the game, ?fast=1 shortens the waits.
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
const SECS = FAST ? { vote: 2, coach: 3, results: 2 } : { vote: 15, coach: 75, results: 10 };
const MAX = 10, hud = $("#hud"), stage = new Stage($("#stage"), $("#labels"));
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e; };
const chip = (p, cls = "") => { const e = el("span", "chip " + cls, p.name); e.style.setProperty("--c", PALETTE[p.color]); e.style.setProperty("--ink", inkOn(p.color)); return e; };
const button = (text, cls, fn) => { const b = el("button", "btn " + cls, text); b.type = "button"; b.onclick = () => { sound.wake(); sound.play("click"); fn(); }; return b; };

const state = { phase: "lobby", players: [], rounds: +(Q.get("rounds") || 5), round: 0, game: null, options: [], deadline: 0, double: false, room: null };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const free = () => COLOR_IDS.filter((c) => !state.players.some((p) => p.color === c));
const cleanName = (s) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 12);
const active = () => state.players.filter((p) => p.playing);

// ---------------------------------------------------------------- phones
const room = hostRoom({
  room(code) { state.room = code; if (state.phase === "lobby") lobby(); },
  join(peer, info) {
    const pid = String(info.pid || peer).slice(0, 40); let p = state.players.find((x) => x.pid === pid);
    if (!p) {
      if (state.players.length >= MAX) return room.send(peer, { k: "full" });
      const c = free(); p = { pid, id: "h" + pid, name: cleanName(info.name) || "Player", color: c.includes(info.color) ? info.color : c[0], hat: HATS.includes(info.hat) ? info.hat : HATS[(Math.random() * HATS.length) | 0], score: 0, playing: state.phase === "lobby" };
      state.players.push(p); sound.play("join");
    } else if (state.phase === "lobby") dress(p, info); // changes made while the phone was cut off
    if (p.online && p.peer && p.peer !== peer && p.tab !== info.tab) room.send(p.peer, { k: "moved" }); // same phone, second tab: the newest one wins
    p.peer = peer; p.tab = info.tab; p.online = true; changed();
  },
  leave(peer) { const p = state.players.find((x) => x.peer === peer); if (!p) return; p.online = false; const at = (p.awayAt = Date.now()); setTimeout(() => { if (!p.online && p.awayAt === at && state.phase === "lobby") remove(p); }, LOBBY_AWAY); changed(); },
  msg(peer, d) {
    const p = state.players.find((x) => x.peer === peer); if (!p) return;
    if (d.round !== undefined && d.round !== state.round) return; // sent before a dropout, for a round that is over
    if (d.k === "me" && state.phase === "lobby") { dress(p, d); changed(); }
    if (d.k === "vote" && state.phase === "vote" && state.options.includes(d.game)) { p.vote = d.game; changed(); }
    if (d.k === "draft" && state.phase === "coach" && !p.locked) { p.text = String(d.text || "").slice(0, 400); if (isClass(p, d.cls)) p.cls = d.cls; }
    if (d.k === "lock" && state.phase === "coach" && !p.locked) { p.text = String(d.text || "").slice(0, 400); if (isClass(p, d.cls)) p.cls = d.cls; p.lockedAt = (Date.now() - state.coachFrom) / 1000; lock(p); changed(); }
    if (d.k === "unlock" && state.phase === "coach") { p.locked = false; p.lockedAt = null; p.build = null; p.spec = null; changed(); }
  },
  down() {}, replaced() { hud.replaceChildren(el("div", "sheet center", el("h2", "", "This party moved to another tab"))); },
});
const dress = (p, d) => { if (cleanName(d.name)) p.name = cleanName(d.name); if (free().includes(d.color)) p.color = d.color; if (HATS.includes(d.hat)) p.hat = d.hat; };
const LOBBY_AWAY = 5 * 60e3, GRACE = 25e3; // ms
const remove = (p) => { state.players = state.players.filter((x) => x !== p); changed(); };
const gone = (p) => !p.cpu && !p.online && Date.now() - p.awayAt > GRACE; // a phone that blinked off is still playing
const manOf = (p) => sideOf(GAMES[state.game].manifest, p.team); // what this player is playing by: their side's rules in a one-sided game
const isClass = (p, c) => manOf(p).classes.some((k) => k.id === c);
function push(p) {
  if (!p.peer || !p.online) return;
  room.send(p.peer, { k: "state", phase: p.playing || state.phase === "lobby" ? state.phase : "wait", ms: Math.max(0, state.deadline - Date.now()), game: state.game, options: state.options, taken: state.players.filter((x) => x !== p).map((x) => x.color), round: state.round, rounds: state.rounds, double: state.double,
    rivals: active().filter((x) => x !== p).map((x) => ({ name: x.name, color: x.color, team: x.team })), me: { name: p.name, color: p.color, hat: p.hat, cls: p.cls, text: p.text, vote: p.vote, locked: !!p.locked, summary: p.spec?.summary || null, team: p.team, score: p.score, place: p.place, gained: p.gained, rank: p.rank } });
}
let onChange = null; function changed() { for (const p of state.players) push(p); onChange?.(); }

/** Coaching text -> spec: the compiler if it answers in time, the offline reader if not. */
function lock(p) {
  p.locked = true; sound.play("pop"); const man = manOf(p), text = (p.text || "").trim(), build = (p.build = {});
  const done = (spec) => { if (p.build !== build) return; p.spec = spec; push(p); };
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
function addCpu() { if (state.players.length >= MAX) return; const c = shuffle(free())[0], used = state.players.map((p) => p.name); state.players.push({ pid: "cpu" + Math.random(), id: "c" + c, cpu: true, name: CPU_NAMES.find((n) => !used.includes(n)), color: c, hat: HATS[(Math.random() * HATS.length) | 0], score: 0, playing: true }); changed(); }
let lobbySig = "";
function lobby() {
  const join = state.room ? new URL("/games/party/pad.html#" + state.room, location.href).href : "", qr = el("div", "qr"), list = el("div", "crew"), go = button("Start the party", "big", () => skip?.()), rounds = el("div", "rounds");
  if (join) { const q = qrcode(0, "M"); q.addData(join); q.make(); qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); qr.firstChild.setAttribute("aria-label", "QR code to join"); }
  for (const n of [3, 5, 7]) { const b = button(`${n} games`, "pick", () => { state.rounds = n; lobby(); }); b.setAttribute("aria-pressed", String(state.rounds === n)); rounds.append(b); }
  setPhase("lobby", [el("section", "join", el("h1", "", "Toy Party"), el("span", "wip", "Work in progress"), el("p", "lead", "You coach. Your toy plays."), qr, el("p", "", "Scan to join, or enter ", el("b", "code", state.room || "...."), el("br"), `at ${location.host}/games/party/pad.html`), rounds, el("div", "row", button("Add a CPU toy", "quiet", addCpu), go)), list]);
  onChange = () => {
    const ps = state.players; go.disabled = ps.length < 2; list.replaceChildren(ps.length ? el("p", "crewcount", `${ps.length} of ${MAX} in`) : el("p", "crewcount", "Waiting for players. 2 to 10 can play."), ...ps.filter((p) => p.cpu || !p.online).map((p) => button(p.cpu ? `Remove ${p.name}` : `${p.name} is away. Remove`, "tiny", () => remove(p))));
    const sig = JSON.stringify(ps.map((p) => [p.name, p.color, p.hat])); if (sig !== lobbySig || !live) { lobbySig = sig; live = ps.length ? lineup(ps) : lineup(ATTRACT); }
    stage.inset = { left: stage.w * 0.36, right: 0, top: 20, bottom: 40 };
  };
  live = null; onChange();
}

// ---------------------------------------------------------------- one round
async function vote() {
  const n = active().length; let ids = suits(n).filter((id) => id !== state.game); if (!ids.length) ids = suits(n);
  state.options = Q.get("game") ? [Q.get("game")] : shuffle(ids).slice(0, 3);
  for (const p of active()) p.vote = p.cpu ? state.options[(Math.random() * state.options.length) | 0] : null;
  state.ballot = {}; state.game = null; if (state.options.length === 1) return state.options[0];
  const cards = state.options.map((id) => { const m = GAMES[id].manifest, tally = el("div", "tally"); return { id, tally, e: el("article", "gamecard", el("h3", "", m.name), el("p", "", m.goal), el("small", "", m.sides ? `Two sides: ${m.sides[0].name} against ${m.sides[1].name}` : m.teams ? "Teams" : "Everyone for themselves"), tally) }; });
  live = lineup(active()); stage.inset = { left: 0, right: 0, top: stage.h * 0.4, bottom: 0 };
  setPhase("vote", [el("section", "sheet top", el("p", "eyebrow", `Game ${state.round} of ${state.rounds}${state.double ? ", worth double" : ""}`), el("h2", "", "Vote for the next game"), el("div", "cards", ...cards.map((c) => c.e)), el("span", "count", "")), skipBtn("Skip")]);
  hud.querySelector(".count").id = "count";
  onChange = () => { for (const c of cards) c.tally.replaceChildren(...active().filter((p) => p.vote === c.id).map((p) => chip(p))); };
  await until(SECS.vote, () => active().every((p) => p.vote || gone(p)));
  state.ballot = Object.fromEntries(state.options.map((id) => [id, active().filter((p) => !p.cpu && p.vote === id).length]));
  const votes = (id) => active().filter((p) => p.vote === id).length, top = Math.max(...state.options.map(votes)); return shuffle(state.options.filter((id) => votes(id) === top))[0];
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
  const m = GAMES[state.game].manifest, ps = active();
  for (const p of ps) { p.locked = false; p.lockedAt = null; p.text = ""; p.spec = null; p.build = null; p.team = undefined; }
  if (m.teams) shuffle([...ps]).forEach((p, i) => (p.team = i % 2));
  for (const p of ps) { const c = manOf(p).classes; p.cls = c[(Math.random() * c.length) | 0].id; }
}
async function demo() {
  const m = GAMES[state.game].manifest, cap = el("p", "caption", ""), dots = el("div", "dots"); stage.inset = { left: 0, right: 0, top: 150, bottom: 150 };
  setPhase("demo", [el("section", "title", el("h2", "", m.name), el("p", "", m.goal)), el("section", "lower", cap, dots), skipBtn("Skip demo")]); changed();
  let early = false; skip = () => (early = true); // pressed while the game is still loading
  const reel = await demoReel(state.game, (t, k, n) => { cap.textContent = t; dots.replaceChildren(...Array.from({ length: n }, (_, i) => el("i", i === k ? "on" : ""))); }, false);
  skip = () => reel.stop(); if (early) reel.stop(); await reel.done; skip = null;
}
async function coach() {
  const m = GAMES[state.game].manifest, ps = active();
  const cap = el("p", "caption small", ""), who = el("div", "who"); stage.inset = { left: 0, right: Math.min(430, stage.w * 0.34), top: 60, bottom: 110 };
  setPhase("coach", [el("section", "side", el("h2", "", "Coach your toy"), el("p", "", "On your phone: pick a class, write your plan. Nobody else can see it."), el("div", "bigcount", ""), who, el("ul", "rules", ...m.rules.map((r) => el("li", "", r)))), el("section", "lower left", cap), skipBtn("Start now")]);
  hud.querySelector(".bigcount").id = "count";
  onChange = () => { const row = (p) => { const c = chip(p, p.locked ? "in" : "out"); c.append(el("small", "", p.locked ? "ready" : p.online || p.cpu ? "writing" : "reconnecting")); return c; }; who.replaceChildren(...(m.teams ? [0, 1].map((t) => el("div", "team", el("h4", "", teamName(m, t)), m.sides && el("p", "job", m.sides[t].job), ...ps.filter((p) => p.team === t).map(row))) : ps.map(row))); };
  const reel = await demoReel(state.game, (t) => (cap.textContent = t), true);
  for (const p of ps) if (p.cpu) { const { ideas } = manOf(p); p.text = ideas[(Math.random() * ideas.length) | 0]; lock(p); }
  state.coachFrom = Date.now(); await until(SECS.coach, () => ps.every((p) => p.locked || gone(p)));
  for (const p of ps) if (!p.locked) lock(p);          // time's up: whatever they had typed counts
  state.deadline = 0; changed(); const side = hud.querySelector(".side"); side.replaceChildren(el("h2", "", "Winding up the toys"), el("p", "", "Pens down. Here we go."));
  await Promise.all(ps.map((p) => p.build.promise)); reel.stop();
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
  live = { sim, fail: () => finish(), frame(dt) {
    if (go) { acc = Math.min(acc + dt, 0.1); while (acc >= DT && !sim.over) { acc -= DT; sim.step(); } }
    const ev = sim.events.splice(0); for (const e of ev) if (e.text) say(e.text, ["goal", "roundwin", "win", "whistle"].includes(e.type)); view.update(dt, ev);
    if (hide > 0 && (hide -= dt) <= 0) ticker.className = "ticker"; if ((ui -= dt) < 0) { ui = 0.15; hudTick(); } if (sim.over) finish();
  } };
  const big = hud.querySelector(".big321"); if (!FAST) for (const t of ["3", "2", "1"]) { big.textContent = t; sound.play("count"); await new Promise((r) => setTimeout(r, 800)); }
  big.textContent = "Go!"; sound.play("go"); go = true; setTimeout(() => big.remove(), 700);
  await done; await new Promise((r) => setTimeout(r, FAST ? 200 : 900)); live = null; return sim;
}
/** Tournament points. Individual games: 10 down to 1 by place, ties share. Teams: 8 win, 5 draw, 3 lose, the same for everyone on a side. How well a toy played never counts, only where it finished. */
function award(sim) {
  const ps = active(), by = (id) => ps.find((p) => p.id === id), k = state.double ? 2 : 1, order = sim.ranking();
  if (sim.result) { const r = sim.result(); for (const t of r.teams) { const won = r.winner < 0 ? 5 : r.teams[r.winner] === t ? 8 : 3; for (const id of t.ids) { by(id).gained = won * k; by(id).place = r.winner < 0 ? 1 : r.teams[r.winner] === t ? 1 : 2; } } }
  else { let place = 0; order.forEach((id, i) => { const a = sim.players.find((p) => p.id === id), prev = i && sim.players.find((p) => p.id === order[i - 1]); if (i && !sim.tied(a, prev)) place = i; by(id).gained = placePoints(ps.length, place) * k; by(id).place = place + 1; }); }
  for (const p of ps) p.score += p.gained; const s = [...ps].sort((a, b) => b.score - a.score); s.forEach((p, i) => (p.rank = i && s[i - 1].score === p.score ? s[i - 1].rank : i + 1)); return { order: order.map(by), table: s };
}
/** One finished game for the stats page: classes, plans and places. No names. Test runs (?game, ?auto, ?fast) stay out unless ?log is there. */
function record(sim) {
  if (["game", "auto", "fast"].some((k) => Q.has(k)) && !Q.has("log")) return; const m = GAMES[state.game].manifest;
  report(room, { party: state.party, game: state.game, round: state.round, rounds: state.rounds, seconds: sim.t, votes: state.ballot, toys: active().map((p) => { const s = sim.status(sim.players.find((q) => q.id === p.id)); return { cpu: !!p.cpu, class: p.cls, side: m.sides?.[p.team].key || "", team: m.teams ? p.team : -1, place: p.place, result: `${s.value} ${s.unit}`.trim(), prompt: (p.text || "").trim(), source: p.build.source, summary: p.spec?.summary || "", spec: p.spec, lock: p.cpu ? null : p.lockedAt }; }) });
}
async function results(sim) {
  const { table } = award(sim); record(sim); const m = GAMES[state.game].manifest, r = sim.result?.(), head = r ? (r.headline ? r.headline : r.winner < 0 ? "It's a draw" : `${r.teams[r.winner].name} win ${Math.max(...sim.score)} to ${Math.min(...sim.score)}`) : `${active().filter((p) => p.place === 1).map((p) => p.name).join(" and ")} won ${m.name}`;
  state.phase = "results"; live = lineup(table, { heights: true }); stage.inset = { left: 0, right: Math.min(460, stage.w * 0.36), top: 40, bottom: 40 };
  setPhase("results", [el("section", "side", el("h2", "", head), el("p", "", state.round < state.rounds ? `${state.rounds - state.round} to go. The last one is worth double.` : "That was the last game."), el("ol", "table", ...table.map((p) => el("li", "", el("i", "", String(p.rank)), chip(p), el("small", "", `+${p.gained}`), el("b", "", String(p.score)))))), skipBtn("Next")]); changed(); sound.play("win");
  await until(SECS.results);
}
async function podium() {
  const t = active().sort((a, b) => a.rank - b.rank), win = t.filter((p) => p.rank === 1), order = [...t.filter((_, i) => i % 2).reverse(), ...t.filter((_, i) => i % 2 === 0)]; state.phase = "podium"; live = lineup(order, { heights: true }); stage.inset = { left: 0, right: 0, top: 190, bottom: 90 };
  setPhase("podium", [el("section", "title", el("h2", "", `${win.map((p) => p.name).join(" and ")} ${win.length > 1 ? "win" : "wins"} the party`), el("p", "", t.slice(0, 5).map((p) => `${p.name} ${p.score}`).join("   "))), el("div", "row bottom", button("Play again", "big", () => skip?.()))]); changed(); sound.play("win");
  const rain = setInterval(() => stage.burst((Math.random() - 0.5) * 12, 5, 0, Object.values(PALETTE), 24, 4, 0.18), 600); await until(600); clearInterval(rain);
}

// ---------------------------------------------------------------- go
$("#mute").onclick = (e) => { sound.wake(); sound.setMuted(!sound.isMuted()); e.target.textContent = sound.isMuted() ? "Sound off" : "Sound on"; };
$("#full").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
addEventListener("beforeunload", (e) => { if (!["lobby", "podium"].includes(state.phase) && !Q.has("auto")) e.preventDefault(); });
async function main() {
  for (let i = 0; i < +(Q.get("cpus") || 0); i++) addCpu();
  for (;;) {
    state.party = Math.random().toString(36).slice(2, 14); state.round = 0; state.game = null; state.deadline = 0; for (const p of state.players) Object.assign(p, { score: 0, playing: true, rank: 1, gained: 0, locked: false, spec: null });
    lobby(); if (!Q.has("auto")) await new Promise((ok) => (skip = () => { if (state.players.length >= 2) { skip = null; ok(); } }));
    for (state.round = 1; state.round <= state.rounds; state.round++) {
      state.double = state.round === state.rounds; for (const p of state.players) p.playing = true;
      state.game = await vote(); await document.fonts.ready; deal(); if (!FAST) await demo(); await coach(); const sim = await play(); await results(sim);
    }
    await podium();
  }
}
// For poking at from the console and for tests: ff(20) plays 20 seconds of the current game without drawing them.
globalThis.toyparty = { state, stage, get live() { return live; }, skip: () => skip?.(), ff(secs) { for (let t = 0; t < secs && live; t += 1 / 30) live.frame(1 / 30); stage.look.copy(stage.goal.c); stage.dist = stage.goal.d; stage.pitchNow = stage.pitch; } };
stayAwake(); document.fonts.load("600 20px Jost").finally(main);
