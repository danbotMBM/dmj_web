// Marble Run: a race down a wooden track. Physics in track coordinates: s along it, u sideways, h above it.
import { RNG, rotate, DT, THINK_EVERY, TAU, clamp, ramp } from "../engine/core.js";
import { Brain, validateSpec } from "../engine/brain.js";

export const manifest = {
  id: "marbles", name: "Marble Run", teams: false, min: 2, max: 10,
  goal: "First marble to the cup.",
  rules: ["Marbles roll downhill by themselves. They steer, jump and bump.", "Fall off and you start again a little way back.", "Every gap has a narrow bridge, except the last one.", "Near the end the whole table tips steeper."],
  classes: [
    { id: "steelie", name: "Steelie", desc: "Heavy. Highest top speed, weak jump, slow to get going.", top: 5.68, pick: 0.95, steer: 6.2, jump: 3.75, cd: 1.5, mass: 1.9, grip: 0.9 },
    { id: "bouncy", name: "Bouncy Ball", desc: "Jumps high and often.", top: 5.08, pick: 0.95, steer: 6.6, jump: 4.5, cd: 0.7, mass: 0.85, grip: 0.9 },
    { id: "glassie", name: "Glassie", desc: "Steers best. Keeps its speed through bends.", top: 5.2, pick: 0.95, steer: 8.6, jump: 3.95, cd: 1.3, mass: 1.05, grip: 1.04 },
    { id: "pingpong", name: "Ping-Pong", desc: "Quick off the mark, floats over gaps, easy to bump.", top: 4.76, pick: 1.7, steer: 7, jump: 3.9, cd: 1.2, mass: 0.6, grip: 0.9, float: 0.88 },
  ],
  dials: {
    risk: { desc: "takes shortcuts, jumps gaps and rides near open edges", up: ["risk", "reckless", "shortcut", "brave", "yolo", "daring", "crazy", "fearless"], down: ["safe", "careful", "cautious", "don't fall", "steady", "bridge"] },
    aggression: { desc: "goes out of its way to bump others", up: ["aggress", "bump", "ram", "knock", "shove", "attack", "mean", "fight"], down: ["peaceful", "avoid others", "clean", "gentle", "keep to myself"] },
    patience: { desc: "sits behind others in the draft and saves its moves for the end", up: ["patien", "draft", "wait", "behind", "save", "last second"], down: ["lead", "get in front", "immediately", "fast start", "from the start"] },
    defense: { desc: "blocks whoever is trying to pass", up: ["block", "defen", "don't let", "hold my place", "protect"], down: ["let them pass", "ignore who is behind"] },
  },
  actions: {
    race_line: { label: "race line", desc: "the quickest sensible way: smooth steering, boost pads when handy, jumps most gaps", dials: { patience: -0.2 }, words: ["fast", "race", "speed", "quick", "boost"] },
    safe_line: { label: "play it safe", desc: "stay central, use bridges and the slow lane, brake before trouble", dials: { risk: -1 }, words: ["safe", "careful", "bridge", "slow down", "brake", "middle"] },
    shortcut: { label: "take the risk", desc: "fast lane with holes and no rail, boost pads by the open edge, always jump", dials: { risk: 1 }, words: ["shortcut", "risk", "fast lane", "jump", "leap"] },
    bump: { label: "bump", desc: "steer into the target and shove it sideways", dials: { aggression: 1 }, words: ["bump", "ram", "knock", "shove", "push", "hit", "attack"] },
    block: { label: "block", desc: "stay in front of whoever is right behind", dials: { defense: 1 }, words: ["block", "in front of them", "don't let"] },
    draft: { label: "draft", desc: "tuck in behind the marble ahead for extra speed. To draft behind one player, set `rival` to their color", dials: { patience: 1, aggression: -0.2 }, words: ["draft", "follow", "behind", "slipstream", "tuck"] },
    hop: { label: "hop over", desc: "jump over marbles and obstacles in the way", dials: { risk: 0.4, patience: -0.3 }, words: ["hop", "jump over", "over them"] },
  },
  readings: {
    place: { desc: "my place right now, 1 is first", lo: 1, hi: 10, mid: 1, words: ["first", "leading", "in the lead", "winning", "last", "losing", "place"], highWords: ["last", "losing"] },
    progress: { desc: "percent of the track I have finished", lo: 0, hi: 100, mid: 75, high: true, words: ["end", "finish", "halfway", "percent", "final", "near the cup"] },
    gap_ahead: { desc: "distance to the marble in front, 30 when nobody is", lo: 0, hi: 30, mid: 3, words: ["someone ahead", "in front of me", "catch"] },
    gap_behind: { desc: "distance to the marble behind, 30 when nobody is", lo: 0, hi: 30, mid: 3, words: ["someone behind", "behind me", "catching up", "on my tail", "pass me"] },
    hazard_distance: { desc: "distance to the next gap, fork, spinner or pegs", lo: 0, hi: 30, mid: 5, words: ["gap", "fork", "spinner", "pegs", "obstacle", "hazard"] },
    falls: { desc: "times I have fallen so far", lo: 0, hi: 10, mid: 1, high: true, words: ["fall", "fell", "fallen"] },
  },
  ideas: ["Take every shortcut and jump every gap.", "Play it safe, use the bridges, never fall.", "Draft behind the leader, then go all out at the end.", "Bump Blue off the edge whenever you can.", "If I'm first, block. If I'm last, take every risk."],
};

export const MR = 0.5; const G = 10, ROWS = 5, RL = 30, DROP = 0.075;
const ordinal = (n) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
export function create({ players, seed = 1, demo = false, map }) { return new Marbles(players, seed, demo, map); }

/** The track: rows running left and right, joined by half circles, always dropping toward the camera. */
function layout(hw, rows) {
  const gapZ = 2 * hw + 1.5, R = gapZ / 2, bend = Math.PI * R, unit = RL + bend, L = rows * RL + (rows - 1) * bend;
  return { hw, rows, gapZ, R, L, RL, unit,
    bendAt(s) { const k = s % unit; return k > RL && s < L ? 1 : 0; },
    at(s, u, h = 0) { // track position -> world. +u is to the right when rolling forward
      const k = Math.min(rows - 1, Math.max(0, Math.floor(s / unit))), q = s - k * unit, d = k % 2 ? -1 : 1, z0 = (k - (rows - 1) / 2) * gapZ, y = (L - s) * DROP + h; let x, z, a;
      if (q <= RL || k === rows - 1) { x = d * (q - RL / 2); z = z0 + d * u; a = d > 0 ? 0 : Math.PI; }
      else { const t = (q - RL) / R, r = R - d * u; x = d * (RL / 2 + Math.sin(t) * r); z = z0 + R - Math.cos(t) * r; a = d > 0 ? t : Math.PI - t; }
      return { x, y, z, a };
    } };
}
const ROW = { // what a row holds, at offsets from its start
  pegs: (c, o) => { // every opening is either wider than a marble or closed: a narrower one is a trap
    const m = Math.max(2, Math.floor((2 * c.hw) / 1.65)), sp = (2 * c.hw) / m; for (let k = 0; k < 4; k++) { const at = k % 2 ? [-c.hw + 0.05, c.hw - 0.05] : []; for (let j = 0; j < m; j++) { const u = -c.hw + sp * (j + (k % 2 ? 0.5 : 1)); if (c.hw - Math.abs(u) > 1.3) at.push(u); } for (const u of at) c.pegs.push({ s: o + k * 1.9, u, r: 0.2 }); } c.hazards.push({ type: "pegs", s0: o - 0.6, s1: o + 6.3 }); },
  gap: (c, o, w = 2.8) => { const f = c.rng.next() < 0.5 ? 1 : -1; c.hazards.push({ type: "gap", s0: o, s1: o + w, bridge: { u: f * (c.hw - 0.55), w: 0.55 } }); },
  final: (c, o) => c.hazards.push({ type: "gap", s0: o, s1: o + 3.3, last: true }),
  fork: (c, o) => { const f = c.rng.next() < 0.5 ? 1 : -1; c.hazards.push({ type: "fork", s0: o, s1: o + 10, fast: f }); c.holes.push({ s: o + 3.2, u: f * c.hw * 0.82, r: c.hw * 0.27 }, { s: o + 6.8, u: f * c.hw * 0.3, r: c.hw * 0.27 }); c.open.push({ s0: o + 1, s1: o + 9.5, side: f }); c.pads.push({ s: o + 1.4, u: f * c.hw * 0.5 }); },
  spinner: (c, o) => { c.spinners.push({ s: o, u: 0, len: c.hw * 0.94, a: c.rng.range(0, TAU), w: (c.rng.next() < 0.5 ? 1 : -1) * 1.9 }); c.hazards.push({ type: "spinner", s0: o - c.hw, s1: o + c.hw }); c.open.push({ s0: o - 1.5, s1: o + 2.5, side: 1 }, { s0: o - 1.5, s1: o + 2.5, side: -1 }); },
  edge: (c, o, f) => { c.open.push({ s0: o, s1: o + 8, side: f }); c.pads.push({ s: o + 1.5, u: f * (c.hw - 0.6) }, { s: o + 5, u: f * (c.hw - 0.6) }); },
};

class Marbles {
  constructor(players, seed, demo, map) {
    const n = players.length; this.man = manifest; this.demo = demo; this.rng = new RNG(seed); this.n = n; this.t = 0; this.tick = 0; this.over = false; this.events = []; this.finished = []; this.slope = 1;
    const hw = map?.hw || 1.5 + 0.085 * n, tr = (this.track = layout(hw, map?.rows || ROWS)), c = { hw, rng: this.rng, pegs: [], hazards: [], holes: [], open: [], pads: [], spinners: [] }, row = (k) => k * tr.unit, f = this.rng.next() < 0.5 ? 1 : -1;
    if (map) map.build(c, ROW); else {
      ROW.pegs(c, row(0) + 8); ROW.gap(c, row(0) + 22);
      const mid = this.rng.shuffle([(o) => { ROW.edge(c, o + 2, f); ROW.gap(c, o + 19); }, (o) => { ROW.fork(c, o + 5); ROW.pegs(c, o + 20); }, (o) => { ROW.spinner(c, o + 9); ROW.gap(c, o + 21, 3); }]); mid.forEach((m, k) => m(row(k + 1)));
      ROW.edge(c, row(4) + 1, -f); ROW.spinner(c, row(4) + 14); ROW.final(c, row(4) + 23.5);
    }
    c.hazards.sort((a, b) => a.s0 - b.s0); Object.assign(this, { pegs: c.pegs, hazards: c.hazards, holes: c.holes, open: c.open, pads: c.pads, spinners: c.spinners, hw }); this.L = tr.L;
    const order = this.rng.shuffle([...players.keys()]), per = Math.max(2, Math.floor((2 * hw) / 1.15));
    this.players = players.map((p, i) => { const k = order[i]; return { ...p, i, c: manifest.classes.find((x) => x.id === p.cls) || manifest.classes[2], s: 3.2 - Math.floor(k / per) * 1.15, u: (((k % per) + 0.5) / per) * 2 * hw - hw, h: 0, vs: 0, vu: 0, vh: 0, want: 0, brake: false, jumpCd: 0, lunge: 0, boost: 0, wob: 0, safe: 0, down: 0, falls: 0, bumps: 0, place: 1, done: null, intent: null, brain: new Brain(manifest, validateSpec(manifest, p.spec), new RNG(seed * 41 + i * 877 + 1)), rng: new RNG(seed * 53 + i * 383 + 9), pickFork: {} }; });
    for (const p of this.players) p.want = p.u;
  }
  emit(type, o = {}) { this.events.push({ type, ...o }); }
  world(p) { return this.track.at(p.s, p.u, p.h); }
  railed(p) { return !this.open.some((o) => p.s > o.s0 && p.s < o.s1 && Math.sign(p.u) === o.side); }
  ground(s, u) { // is there track here?
    for (const h of this.hazards) if (h.type === "gap" && s > h.s0 && s < h.s1) return !!h.bridge && Math.abs(u - h.bridge.u) < h.bridge.w; for (const h of this.holes) if (Math.hypot(s - h.s, u - h.u) < h.r) return false; return Math.abs(u) <= this.hw + 0.05;
  }
  step() {
    if (this.over) return; this.t += DT; this.tick++; if (this.endAt) { if (this.t > this.endAt) { this.over = true; this.emit("over"); } }
    const live = this.players.filter((p) => p.done === null);
    if (!this.demo) {
      const lead = Math.max(...this.players.map((p) => p.s)); if (!this.tipped && (lead > this.L * 0.72 || this.t > 60)) { this.tipped = true; this.emit("tip", { text: "The table tips steeper!" }); } this.slope += ((this.tipped ? 1.2 : 1) + (this.t > 75 ? 0.25 : 0) - this.slope) * DT * 0.8;
      if (!this.endAt && this.finished.length && (live.length <= (this.n > 2 ? 1 : 0) || this.t > this.finished[0].done + 16)) { this.endAt = this.t + 1.8; this.emit("whistle", { text: live.length > 1 ? "Time's up! Places by distance" : "That's the race" }); } if (this.t > 105 && !this.endAt) this.endAt = this.t + 0.5;
    }
    [...this.players].sort((a, b) => this.key(b) - this.key(a)).forEach((p, k) => (p.place = k + 1));
    for (const w of this.spinners) w.a += w.w * this.slope * DT;
    for (const p of live) if ((this.tick + p.i * 7) % THINK_EVERY === 0) this.think(p);
    for (const p of rotate(this.players, this.tick)) this.move(p); this.collide(live);
  }
  key(p) { return p.done !== null ? 1e6 - p.done : p.s; }
  move(p) {
    if (p.done !== null) { p.vs *= 0.94; return; } p.jumpCd -= DT; p.lunge -= DT; p.boost -= DT; p.wob -= DT; p.safe -= DT;
    if (p.down > 0) { p.h += p.vh * DT; p.vh -= G * DT; if ((p.down -= DT) <= 0) this.back(p); return; }
    this.reflex(p); const c = p.c, air = p.h > 0.02, bend = this.track.bendAt(p.s); let top = c.top * 0.85 * this.slope;
    if (bend) top *= 0.84 * c.grip; if (p.brake) top *= 0.62; if (p.boost > 0) top += 2.4; if (p.drafting) top *= 1.07; const f = this.hazards.find((h) => h.type === "fork" && p.s > h.s0 && p.s < h.s1); if (f) top *= Math.sign(p.u) === f.fast ? 1.16 : 0.8; if (this.n > 2) top *= 1 + 0.045 * ((p.place - 1) / (this.n - 1));
    if (!air) { p.vs += (top - p.vs) * (p.vs > top ? 1.6 : c.pick) * DT; const g = (p.wob > 0 ? 0.25 : 1) * c.steer, w = clamp((p.want - p.u) * 3.2, -3, 3); p.vu += clamp((w - p.vu) * 6, -g, g) * DT * 1.6; if (bend) p.vu += (Math.floor(p.s / this.track.unit) % 2 ? 1 : -1) * p.vs * p.vs * 0.035 * DT * (2 - c.grip); }
    p.still = Math.abs(p.vs) < 0.4 && !air ? (p.still || 0) + DT : 0; if (p.still > 1.2) { p.still = 0; p.vh = p.c.jump; p.h = 0.03; p.vs = 2.6; p.safe = 0.6; } // wedged: hop free
    p.s += p.vs * DT; p.u += p.vu * DT; if (p.s < 0) { p.s = 0; p.vs = 0; }
    if (air || p.vh > 0) { p.vh -= G * (c.float || 1) * DT; p.h += p.vh * DT; if (p.h <= 0) { if (this.ground(p.s, p.u)) { p.h = 0; p.vh = p.vh < -3 && c.id === "bouncy" ? 1.2 : 0; this.emit("land", { id: p.id }); } else return this.fall(p); } }
    else if (!this.ground(p.s, p.u) && !(Math.abs(p.u) > this.hw && this.railed(p))) return this.fall(p);
    if (Math.abs(p.u) > this.hw - MR + 0.12 && p.h < 0.7 && this.railed(p)) { p.u = Math.sign(p.u) * (this.hw - MR + 0.12); if (p.vu * p.u > 0) { if (Math.abs(p.vu) > 1.2) this.emit("rail", { id: p.id }); p.vu *= -0.35; p.vs *= 0.995; } }
    if (f && p.h < 0.6 && Math.abs(p.u) < MR * 0.7 && p.s > f.s0 + 0.2) { p.u = (Math.sign(p.u) || 1) * MR * 0.7; p.vu *= -0.3; }
    if (p.h < 0.45) for (const g of this.pegs) { const ds = p.s - g.s, du = p.u - g.u, d = Math.hypot(ds, du), m = MR + g.r - 0.08; if (d < m && d > 1e-6) { const ns = ds / d, nu = du / d, v = p.vs * ns + p.vu * nu; p.s += ns * (m - d); p.u += nu * (m - d); if (v < 0) { p.vs -= 1.35 * v * ns; p.vu -= 1.6 * v * nu; if (Math.abs(p.vu) < 0.6) p.vu += (du < 0 ? -1 : 1) * 1.1; if (v < -1.5) this.emit("peg", { id: p.id }); } } }
    if (p.h < 0.3) for (const q of this.pads) if (Math.abs(p.s - q.s) < 0.6 && Math.abs(p.u - q.u) < 0.55 && p.boost < 0.4) { p.boost = 0.9; p.vs += 1.4; this.emit("boost", { id: p.id }); }
    if (p.h < 0.55 && p.safe <= 0) for (const w of this.spinners) { const x = p.s - w.s, y = p.u - w.u, ca = Math.cos(w.a), sa = Math.sin(w.a), al = clamp(x * ca + y * sa, -w.len, w.len), dx = x - al * ca, dy = y - al * sa, d = Math.hypot(dx, dy); if (d < MR + 0.1 && d > 1e-6 && Math.hypot(x, y) > 0.3) { const k = w.w * al * this.slope, push = 1.5 + Math.abs(k) * 0.9; p.s += (dx / d) * (MR + 0.1 - d); p.u += (dy / d) * (MR + 0.1 - d); if (p.wob <= 0.1) { p.vs = p.vs * 0.35 + (dx / d) * push - sa * k * 0.5; p.vu = p.vu * 0.4 + (dy / d) * push + ca * k * 0.5; p.wob = 0.45; this.emit("spin", { id: p.id }); } } }
    if (p.s >= this.L - 0.4) { p.done = this.t; this.finished.push(p); p.h = 0; this.emit("finish", { id: p.id, place: this.finished.length, text: this.finished.length === 1 ? `${p.name} is first to the cup!` : this.finished.length < 4 ? `${p.name} is ${ordinal(this.finished.length)}` : null }); }
  }
  fall(p) { p.down = 1.15; p.vh = Math.min(0, p.vh) - 1; p.falls++; p.boost = 0; const fk = this.hazards.find((h) => h.type === "fork" && p.s > h.s0 && p.s < h.s1); if (fk) (p.pickFork[fk.s0] ??= {}).burned = true; this.emit("fall", { id: p.id, s: p.s, u: p.u }); }
  back(p) { // restart far enough back to have speed for the jump
    const h = [...this.hazards].reverse().find((k) => k.s0 - 1 < p.s), s = h && p.s < h.s1 + 3 ? h.s0 - (h.type === "gap" ? 7 : 2.5) : p.s - 3, tries = h ? (p.tries = { ...p.tries, [h.s0]: (p.tries?.[h.s0] || 0) + 1 })[h.s0] : 1; Object.assign(p, { s: Math.max(1, s), u: p.rng.range(-0.5, 0.5) * this.hw, h: 0, vh: 0, vs: Math.min(6, 1.8 + tries * 0.9), vu: 0, safe: 1.3, jumpCd: 0.3, wob: 0, want: 0 }); this.emit("back", { id: p.id });
  }
  collide(live) {
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const p = live[i], q = live[j]; if (p.down > 0 || q.down > 0 || p.safe > 0 || q.safe > 0 || p.done !== null || q.done !== null || Math.abs(p.h - q.h) > 0.75) continue; const ds = q.s - p.s, du = q.u - p.u, d = Math.hypot(ds, du); if (d >= MR * 2 || d < 1e-6) continue;
      const ns = ds / d, nu = du / d, m = p.c.mass + q.c.mass, o = MR * 2 - d; p.s -= ns * o * (q.c.mass / m); p.u -= nu * o * (q.c.mass / m); q.s += ns * o * (p.c.mass / m); q.u += nu * o * (p.c.mass / m); const v = (p.vs - q.vs) * ns + (p.vu - q.vu) * nu; if (v <= 0) continue; const k = (1.75 * v) / m; p.vs -= k * q.c.mass * ns; p.vu -= k * q.c.mass * nu; q.vs += k * p.c.mass * ns; q.vu += k * p.c.mass * nu;
      for (const [a, b, g] of [[p, q, nu], [q, p, -nu]]) if (a.lunge > 0) { a.lunge = 0; b.vu += (g * 3.4 * a.c.mass) / (0.5 * (a.c.mass + b.c.mass)); b.wob = 0.35; a.bumps++; this.emit("bump", { id: a.id, on: b.id }); } if (v > 1.6) this.emit("knock", { id: p.id, v });
    }
  }
  jump(p) { if (p.h > 0.02 || p.jumpCd > 0 || p.down > 0) return false; p.vh = p.c.jump; p.h = 0.03; p.jumpCd = p.c.cd; this.emit("jump", { id: p.id }); return true; }
  think(p) {
    if (p.down > 0) { p.intent = null; return; }
    const B = p.brain, d = B.dial, others = this.players.filter((q) => q !== p && q.done === null && q.down <= 0), ahead = others.filter((q) => q.s > p.s).sort((a, b) => a.s - b.s)[0], behind = others.filter((q) => q.s <= p.s).sort((a, b) => b.s - a.s)[0], ga = ahead ? Math.min(30, ahead.s - p.s) : 30, gb = behind ? Math.min(30, p.s - behind.s) : 30;
    const next = this.hazards.find((h) => h.s1 > p.s), hz = next ? Math.max(0, next.s0 - p.s) : 30, near = others.filter((q) => Math.abs(q.s - p.s) < 3.2), got = B.pickTarget(near.map((q) => ({ p: q, d: Math.hypot(q.s - p.s, q.u - p.u), lead: 1 - (q.place - 1) / this.n, power: q.c.mass / 2 })), 2), t = got?.p, edge = this.open.some((o) => t && t.s > o.s0 - 1 && t.s < o.s1);
    const speed = Math.max(0.5, p.vs), prog = p.s / this.L, pad = this.pads.find((q) => q.s > p.s + 0.4 && q.s < p.s + 7);
    const scores = { race_line: 0.44, safe_line: 0.2 + 0.18 * ramp(hz, 8, 2) + 0.05 * Math.min(3, p.falls), shortcut: 0.14 + (pad ? 0.2 : 0) + (next?.type === "fork" && hz < 7 ? 0.14 : 0) + (0.12 * (p.place - 1)) / Math.max(1, this.n - 1), bump: t ? 0.33 + (edge ? 0.2 : 0) : 0, block: gb < 4 ? 0.28 + 0.12 * ramp(gb, 4, 1.2) + (p.place === 1 ? 0.08 : 0) : 0, draft: ga < 6 && ga > 0.8 ? 0.35 + 0.1 * ramp(prog, 0.9, 0.3) : 0, hop: p.jumpCd <= 0 && ((ahead && ga < 1.6 && Math.abs(ahead.u - p.u) < 0.7) || (next?.type === "pegs" && hz < 1.2)) ? 0.4 : 0 };
    const read = (k) => ({ place: p.place, progress: prog * 100, gap_ahead: ga, gap_behind: gb, hazard_distance: hz, falls: p.falls })[k];
    const act = p.force !== undefined ? (typeof p.force === "function" ? p.force(this.t) : p.force) : B.choose(scores, read, this.t); p.intent = act; p.target = t || null; p.drafting = others.some((q) => q.s - p.s > 0.7 && q.s - p.s < 3.4 && Math.abs(q.u - p.u) < 0.55);
    let u = p.u * 0.8, w = 0.4; p.brake = false; const inBend = this.track.bendAt(p.s + 2), inner = Math.floor((p.s + 2) / this.track.unit) % 2 ? -1 : 1; if (inBend) { u = inner * this.hw * 0.35; w = 0.6; }
    if (act === "race_line" && pad && d.risk > -2 && Math.abs(pad.u) < this.hw - 0.3) { u = pad.u; w = 0.5; } if (act === "shortcut" && pad) { u = pad.u; w = 1.1; } if (act === "safe_line" && !inBend) { u = 0; w = 0.8; }
    if (act === "bump" && t) { u = t.u; w = 1.5; if (Math.abs(t.s - p.s) < 0.95 && Math.abs(t.u - p.u) < 2 && p.lunge < -1.6 && p.h < 0.1) { p.lunge = 0.35; p.vu = Math.sign(t.u - p.u || 1) * 4.2; this.emit("lunge", { id: p.id }); } }
    if (act === "block" && behind) { u = behind.u; w = 1.2; } if (act === "draft" && ahead) { u = ahead.u; w = 1.4; } if (act === "hop" && !(next?.type === "gap" && hz < 4)) this.jump(p);
    // gaps and forks: commit to a way through once, on the approach
    if (next && hz < 7 && next.type !== "pegs" && next.type !== "spinner") {
      const how = (p.pickFork[next.s0] ??= {}), risky = act === "shortcut" ? 1 : act === "safe_line" ? -1 : 0; if (how.fast === undefined || hz > 5) how.fast = risky > 0 || (risky === 0 && (how.roll ??= p.rng.next()) < 0.42 + 0.17 * d.risk);
      if (next.type === "fork") { if (how.burned) how.fast = false; /* fell there once: take the slow lane */ const side = how.fast ? next.fast : -next.fast; u = side * this.hw * 0.52; w = 4; if (p.s > next.s0 - 0.5 && Math.sign(p.u) === next.fast) u = next.fast * this.hw * 0.52; }
      else { const air = (2 * p.c.jump) / (G * (p.c.float || 1)), reach = air * Math.min(speed + 0.2, 9), need = next.s1 - next.s0 + 0.35, can = reach > need + 0.5; const bridge = next.bridge && ((risky < 0 || (!can && hz < 3)) || (!next.last && risky === 0 && !how.fast)); if (bridge && (hz > 1.2 || Math.abs(p.u - next.bridge.u) < 0.42)) { u = next.bridge.u; w = 9; if (Math.abs(p.u - u) > 0.35 && hz < 3.2) p.brake = true; how.bridge = true; } else { how.bridge = false; if (act === "bump" || act === "block") w *= 0.4; how.off ??= 0.5 + p.rng.bell() * 0.5; } }
    }
    if (act === "safe_line" && next && hz < 3 && next.type !== "gap") p.brake = p.vs > 3;
    // pick the lane: pull toward u, away from pegs, holes, open edges and slow marbles
    let top = -1e9, best = p.u; const lanes = 13, caution = 1 - 0.14 * d.risk; for (let k = 0; k < lanes; k++) {
      const c = (((k + 0.5) / lanes) * 2 - 1) * (this.hw - MR * 0.75); let s = -w * Math.abs(c - u) - 0.12 * Math.abs(c - p.u);
      for (const g of this.pegs) { const a = g.s - p.s; if (a > -0.2 && a < 4.2) s -= 2.6 * ramp(Math.abs(c - g.u), MR + g.r + 0.12, 0.25) * ramp(a, 4.4, 0.8); } for (const g of this.holes) { const a = g.s - p.s; if (a > -0.7 && a < 5) s -= 7 * ramp(Math.abs(c - g.u), g.r + 0.5, g.r * 0.6); }
      for (const o of this.open) if (p.s > o.s0 - 2 && p.s < o.s1 && Math.sign(c) === o.side) s -= 2.2 * caution * ramp(this.hw - Math.abs(c), 0.95, 0.3); if (act !== "bump" && act !== "draft") for (const q of others) { const a = q.s - p.s; if (a > 0.3 && a < 2.4 && q.vs < p.vs + 0.4) s -= 0.8 * ramp(Math.abs(c - q.u), 1.05, 0.3); } if (s > top) { top = s; best = c; }
    }
    p.want = best; p.plan = next && this.hazards.includes(next) ? p.pickFork[next.s0] : null;
  }
  /** Split-second reactions, run every tick from move(): take off at a gap, hop a spinner. */
  reflex(p) {
    if (p.h > 0.02 || p.down > 0 || p.done !== null) return; const gap = this.hazards.find((h) => h.type === "gap" && h.s0 > p.s - 0.1 && h.s0 - p.s < 1.6); if (gap) { const how = p.pickFork[gap.s0] || {}; if (!(how.bridge && Math.abs(p.u - gap.bridge.u) < 0.5) && gap.s0 - p.s < Math.max(0.06, (how.off ?? 0.4) * 0.9)) this.jump(p); return; }
    for (const w of this.spinners) { const x = w.s - p.s; if (x > 2.6 || x < -1.5) continue; const lead = 0.16, a = w.a + w.w * lead, px = p.s + p.vs * lead - w.s, py = p.u - w.u, al = clamp(px * Math.cos(a) + py * Math.sin(a), -w.len, w.len); if (Math.hypot(px - al * Math.cos(a), py - al * Math.sin(a)) < MR + 0.3) { if (w.seen !== undefined && p.tried === w && this.t - p.triedAt < 1.1) continue; p.tried = w; w.seen = 1; p.triedAt = this.t; if (p.rng.next() < 0.62) this.jump(p); } }
  }

  ranking() { return [...this.players].sort((a, b) => this.key(b) - this.key(a)).map((p) => p.id); }
  tied(a, b) { return this.key(a) === this.key(b); }
  status(p) { return { out: false, value: ordinal(p.place), unit: p.done !== null ? "in the cup" : "", intent: p.done !== null ? "" : p.down > 0 ? "fell off" : p.intent && manifest.actions[p.intent] ? manifest.actions[p.intent].label + (["bump"].includes(p.intent) && p.target ? ` ${p.target.name}` : "") : "" }; }
  clock() { return this.finished.length ? Math.max(0, this.finished[0].done + 16 - this.t) : null; }
  clockLabel() { const lead = Math.min(100, (100 * Math.max(...this.players.map((p) => p.s))) / this.L); return this.finished.length ? "Race ends in" : `Leader ${Math.floor(lead)}% of the way`; }
}

const P = (i, cls, force) => ({ id: "d" + i, name: ["Red", "Yellow", "Blue"][i], color: ["red", "yellow", "blue"][i], hat: ["crown", "party", "cowboy"][i], cls, force });
const put = (p, s, u, vs = 4) => Object.assign(p, { s, u, vs, want: u });
export const demo = [
  { caption: "Jump the gaps, or take the narrow bridge", secs: 4.2, map: { hw: 1.8, rows: 1, build: (c, R) => { R.gap(c, 15); c.hazards[0].bridge.u = 1.25; } }, players: [P(0, "bouncy", "shortcut"), P(1, "glassie", "safe_line")], prep: (s) => { put(s.players[0], 5.5, -0.7, 4.5); put(s.players[1], 7.5, 0.9, 3.6); } },
  { caption: "Fall off and you start again a little way back", secs: 4.6, map: { hw: 1.8, rows: 1, build: (c, R) => { R.edge(c, 8, 1); R.edge(c, 14, 1); } }, players: [P(2, "steelie", "idle"), P(1, "pingpong", "idle")], prep: (s) => { put(s.players[0], 7, -0.5, 4.2); put(s.players[1], 7.4, 0.8, 4.2); s.pads.length = 0; }, during: (s) => { const [a, b] = s.players; if (s.did) return; if (a.s > 11 && a.lunge < 0 && a.vu < 2) { a.lunge = 0.5; a.vu = 4.4; } if (b.wob > 0) { s.did = true; b.vu = 3.4; a.vu = -1; } } },
  { caption: "At a fork, the fast lane has holes and no rail", secs: 5, map: { hw: 1.8, rows: 1, build: (c, R) => { R.fork(c, 10); c.hazards[0].fast = 1; c.holes.forEach((h) => (h.u = Math.abs(h.u))); c.open[0].side = 1; c.pads[0].u = Math.abs(c.pads[0].u); } }, players: [P(0, "glassie", "shortcut"), P(1, "steelie", "safe_line")], prep: (s) => { put(s.players[0], 4.5, 0.4, 4.2); put(s.players[1], 5.5, -0.5, 4); } },
  { caption: "Spinners knock you about. Hop over the arm", secs: 4.4, map: { hw: 1.8, rows: 1, build: (c, R) => R.spinner(c, 15) }, players: [P(0, "bouncy", "race_line"), P(2, "steelie", "race_line")], prep: (s) => { put(s.players[0], 7, -0.7, 4.4); put(s.players[1], 9, 0.7, 4); s.spinners[0].a = 0.4; s.players[1].jumpCd = 99; } },
];
