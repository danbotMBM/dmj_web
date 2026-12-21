// Derby Day: rocking horses, two laps, and only so much stamina. Physics along the track: s forward, u out from the rail.
import { DT, TAU, clamp, ramp } from "../engine/core.js";
import { Sim, actor } from "../engine/arena.js";

export const manifest = {
  id: "horses", name: "Derby Day", teams: false, min: 2, max: 10,
  goal: "Be first past the post after two laps.",
  rules: ["Going fast burns stamina. Empty means crawling.", "Tucking in behind another horse saves stamina.", "Jump hurdles at full speed and you may clip them.", "Mud slows everyone down."],
  classes: [{ id: "toy", name: "Toy", desc: "Every toy is the same. Only the plan differs." }],
  dials: {
    early_speed: { desc: "goes out fast and spends its stamina early", up: ["fast start", "early", "from the start", "lead", "front", "sprint", "full speed"], down: ["slow start", "save", "hold back", "start slow", "conserve"] },
    patience: { desc: "sits behind others and saves the sprint for the end", up: ["patien", "wait", "behind", "draft", "last second", "final stretch"], down: ["impatient", "rush", "go now", "immediately"] },
    risk: { desc: "takes hurdles at full speed", up: ["risk", "reckless", "full speed", "brave", "fearless", "don't slow"], down: ["careful", "safe", "slow down", "cautious", "clean"] },
    rivalry: { desc: "blocks and bumps others instead of running its own race", up: ["block", "bump", "rival", "shove", "in their way", "cut"], down: ["own race", "ignore", "clean", "fair"] },
  },
  actions: {
    cruise: { label: "cruise", desc: "hold the fastest pace its stamina can last", dials: { patience: 0.3 }, words: ["cruise", "steady", "pace", "save", "conserve"] },
    sprint: { label: "sprint", desc: "whip on at full speed, burning stamina", dials: { early_speed: 1, patience: -0.7 }, words: ["sprint", "whip", "full speed", "gallop", "go all out", "kick", "fast"] },
    draft: { label: "tuck in", desc: "sit right behind the horse ahead to save stamina", dials: { patience: 0.9, early_speed: -0.4 }, words: ["draft", "tuck", "behind", "follow", "slipstream"] },
    pass: { label: "overtake", desc: "swing out and go past the horse ahead", dials: { early_speed: 0.5, patience: -0.5 }, words: ["pass", "overtake", "go around", "get past"] },
    block: { label: "block", desc: "stay in front of the horse behind", dials: { rivalry: 1 }, words: ["block", "in front of them", "don't let", "in the way"] },
    bump: { label: "bump", desc: "lean into the target and shove it wide", dials: { rivalry: 1, risk: 0.3 }, words: ["bump", "shove", "push", "lean", "hit", "knock"] },
  },
  readings: {
    place: { desc: "my place right now, 1 is first", lo: 1, hi: 10, mid: 1, words: ["first", "leading", "in the lead", "winning", "last", "losing"], highWords: ["last", "losing"] },
    race_left: { desc: "percent of the race still to run", lo: 0, hi: 100, mid: 25, words: ["stretch", "final", "end", "left", "lap", "finish", "percent"], lowWords: ["stretch", "final", "end", "left", "finish"] },
    stamina: { desc: "percent of my stamina left", lo: 0, hi: 100, mid: 30, words: ["stamina", "energy", "tired"], lowWords: ["tired"] },
    gap_ahead: { desc: "lengths to the horse in front, 30 when I lead", lo: 0, hi: 30, mid: 3, words: ["catch", "someone ahead", "in front of me"] },
    gap_behind: { desc: "lengths to the horse behind, 30 when nobody is", lo: 0, hi: 30, mid: 3, words: ["behind me", "catching up", "on my tail"] },
  },
  ideas: ["Sit behind the leader, then sprint the last stretch.", "Go out fast and never look back.", "Take every hurdle at full speed.", "Block whoever is behind me when I'm in front.", "Bump Yellow into the mud."],
};
const V = 2.3, LAPS = 2; export const STRAIGHT = 13;
const ordinal = (n) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
export function create(o) { return new Horses(o); }

class Horses extends Sim {
  constructor(o) {
    super(manifest, o, o.players); const n = this.all.length; this.W = 1.3 + 0.56 * Math.max(4, n); this.R = 3.6; this.Rm = this.R + this.W / 2; this.L = 2 * STRAIGHT + TAU * this.Rm; this.D = this.demo ? 999 : this.L * LAPS; this.done = 0; this.firstAt = null;
    const q = this.rng.shuffle([...this.all]); q.forEach((p, k) => Object.assign(p, { s: 0, u: 0.5 + ((this.W - 1) * (k + 0.5)) / n, v: 0, vu: 0, tu: 0, pace: 1, push: false, careful: false, E: 100, z: 0, vz: 0, trip: 0, finish: null, clips: 0, surgeW: p.rng.range(0.3, 0.55), surgeA: p.rng.range(0, TAU), drafted: 0 })); for (const p of this.all) { p.tu = p.u; p.home = p.u; }
    const L = this.L, r = this.rng, A = STRAIGHT, B = A + (TAU * this.Rm) / 2; // the post stands at s = 0, in the middle of the near straight
    this.hurdles = this.demo ? this.map.hurdles || [] : [A / 2 + (B - A) * 0.5, B + A * r.range(0.1, 0.35), L - A * 0.5 - 6]; this.mud = this.demo ? this.map.mud || [] : [0, 1].map((k) => { const w = this.W * r.range(0.4, 0.55), u = r.next() < 0.5 ? 0 : this.W - w; return { s0: k ? B + A * 0.55 : A / 2 + 1.5, s1: 0, u0: u, u1: u + w }; }).map((m) => ({ ...m, s1: m.s1 || m.s0 + 4 })); this.wait = this.demo ? 0 : 0.8;
  }
  /** Where a point of the track is on the table, and which way it runs. */
  at(s, u) { const A = STRAIGHT, R = this.R + u, C = (TAU * this.Rm) / 2; let k = ((s % this.L) + this.L) % this.L; if (k < A / 2) return { x: k, y: R, a: 0 }; k -= A / 2; if (k < C) { const g = (k / C) * Math.PI; return { x: A / 2 + Math.sin(g) * R, y: Math.cos(g) * R, a: -g }; } k -= C; if (k < A) return { x: A / 2 - k, y: -R, a: Math.PI }; k -= A; if (k < C) { const g = (k / C) * Math.PI; return { x: -A / 2 - Math.sin(g) * R, y: -Math.cos(g) * R, a: Math.PI - g }; } return { x: k - C - A / 2, y: R, a: 0 }; }
  curve(s) { const A = STRAIGHT, C = (TAU * this.Rm) / 2, k = ((s % this.L) + this.L) % this.L; return (k > A / 2 && k < A / 2 + C) || (k > 1.5 * A + C && k < 1.5 * A + 2 * C); }
  ahead(p, list) { let k = ((p.s % this.L) + this.L) % this.L, best = 99; for (const h of list) { const d = (h - k + this.L) % this.L; if (d < best) best = d; } return best; }
  order() { return [...this.all].sort((a, b) => (a.finish ?? 1e9) - (b.finish ?? 1e9) || b.s - a.s); }
  step() {
    if (this.over) return; this.t += DT; this.tick++; if (this.closing()) { for (const p of this.all) this.run(p, true); return; } if (this.wait > 0) { this.wait -= DT; if (this.wait <= 0) this.emit("off", { text: "And they're off!" }); return; }
    const list = this.rota(); for (const p of list) if (p.finish === null && this.thinks(p)) this.think(p); for (const p of list) this.run(p); this.bumps(list);
    if (this.demo) return; for (const p of list) if (p.finish === null && p.s >= this.D) { p.finish = this.t - (p.s - this.D) / Math.max(0.5, p.v); this.done++; if (this.firstAt === null) { this.firstAt = this.t; this.emit("won", { id: p.id, text: `${p.name} is past the post!` }); } }
    const lead = this.order()[0]; if (!this.bell && lead.s > this.D - this.L * 0.3) { this.bell = true; this.emit("bell", { text: "The final stretch" }); } if (this.done === this.all.length || (this.firstAt !== null && this.t > this.firstAt + 9) || this.t > 110) this.finish(2, null);
  }
  run(p, stop) {
    const left = 1 - p.s / this.D, sprint = p.push, tired = p.E <= 0; let want = p.finish !== null || stop ? 1.2 : V * p.pace; if (p.trip > 0) { p.trip -= DT; want = 0.7; } if (tired && p.finish === null) want = Math.min(want, V * 0.74);
    if (sprint && left < 0.25 && p.c.kick) want *= p.c.kick; const k = ((p.s % this.L) + this.L) % this.L; p.muddy = p.z < 0.1 && this.mud.some((m) => k > m.s0 && k < m.s1 && p.u > m.u0 && p.u < m.u1); if (p.muddy && !p.c.mud) want *= 0.68;
    if (p.finish === null && !stop && !this.demo) want *= 1 + 0.085 * Math.sin(this.t * p.surgeW + p.surgeA); // every horse has its good and bad patches: the field keeps changing order
    p.v += clamp(want - p.v, -3.2 * DT, (p.v < 1.4 ? 2.4 : 1.1) * DT); const bend = this.curve(p.s) ? this.Rm / (this.R + p.u) : 1; p.s += p.v * DT * (1 + (bend - 1) * 0.45); p.u += clamp((p.tu - p.u) * 3, -1.15, 1.15) * DT + p.vu * DT; p.vu *= Math.exp(-3 * DT); p.u = clamp(p.u, 0.3, this.W - 0.3);
    const front = this.all.some((q) => q !== p && q.s > p.s + 0.2), shelter = this.all.find((q) => q !== p && q.s > p.s + 0.6 && q.s < p.s + 2.6 && Math.abs(q.u - p.u) < 0.6); p.sheltered = !!shelter; const cost = (p.v / V) ** 3 * (100 / (this.D / V)) * 0.93 * (shelter ? p.c.draft || 0.7 : 1) * (!front && p.c.front ? p.c.front : 1); if (p.finish === null && !this.demo) p.E = Math.max(0, p.E - cost * DT); if (p.E <= 0 && !p.spent && p.finish === null) { p.spent = true; this.emit("spent", { id: p.id, text: left > 0.04 ? `${p.name} is out of puff` : null }); }
    const h = this.ahead(p, this.hurdles); if (p.z === 0 && h < 0.62 && p.vz === 0) { p.vz = 3.1; p.z = 0.01; const chance = p.c.mud ? 0 : p.careful ? 0.02 : 0.3 * ramp(p.v, V * 0.9, V * 1.3) + (p.E < 12 ? 0.2 : 0.03); p.clip = p.rng.next() < chance; this.emit("jump", { id: p.id }); }
    if (p.z > 0) { p.vz -= 9.5 * DT; p.z += p.vz * DT; if (p.clip && p.vz < 0) { p.clip = false; p.trip = 0.8; p.v *= 0.5; p.clips++; const c = this.at(p.s, p.u); this.emit("clip", { id: p.id, x: c.x, y: c.y, text: `${p.name} clips the hurdle` }); } if (p.z <= 0) { p.z = 0; p.vz = 0; } } const c = this.at(p.s, p.u); p.x = c.x; p.y = c.y; p.a = c.a;
  }
  bumps(list) { for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = list[i], b = list[j], ds = b.s - a.s, du = b.u - a.u; if (Math.abs(ds) > 0.95 || Math.abs(du) > 0.5) continue; const os = 0.95 - Math.abs(ds), ou = 0.5 - Math.abs(du); if (os < ou * 0.8) { const [f, r] = ds > 0 ? [b, a] : [a, b]; r.s -= os * 0.5; r.v = Math.min(r.v, f.v + 0.05); } else { const k = Math.sign(du || a.phase - b.phase); a.u -= k * ou * 0.5; b.u += k * ou * 0.5; } } }
  think(p) {
    const d = p.brain.dial, foes = this.all.filter((q) => q !== p && q.finish === null), left = clamp(1 - p.s / this.D, 0.001, 1), order = this.order(), place = order.indexOf(p) + 1, front = foes.filter((q) => q.s > p.s).sort((a, b) => a.s - b.s)[0], rear = foes.filter((q) => q.s <= p.s).sort((a, b) => b.s - a.s)[0], ga = front ? Math.min(30, front.s - p.s) : 30, gb = rear ? Math.min(30, p.s - rear.s) : 30;
    const even = Math.sqrt((p.E / 100 / left) * (1 / 0.93)), spare = p.E / 100 - left * 0.93 * 1.27 ** 2, t = p.brain.pickTarget(foes.map((q) => ({ p: q, d: Math.abs(q.s - p.s) + Math.abs(q.u - p.u), lead: q.s / this.D, power: q.E / 100 })), 3)?.p, dt = t ? Math.abs(t.s - p.s) : 99; p.target = t;
    const slow = front && ga < 2.2 && Math.abs(front.u - p.u) < 0.55, act = this.decide(p, {
      cruise: 0.5, sprint: 0.16 + 0.75 * ramp(spare, -0.06, 0.03) + 0.1 * (left > 0.9 ? 1 : 0), draft: front && ga < 5 ? (0.4 + 0.1 * ramp(ga, 5, 2) - 0.25 * ramp(p.drafted, 4, 10)) * ramp(left, 0.1, 0.3) : front ? 0.15 : 0, pass: slow ? 0.42 + 0.3 * ramp(even, 0.98, 1.12) + 0.2 * ramp(p.drafted, 4, 9) : 0, block: rear && gb < 4 ? 0.26 + 0.2 * ramp(left, 0.3, 0.05) : 0, bump: t && dt < 1.4 ? 0.22 + 0.08 * d.rivalry : 0,
    }, { place, race_left: left * 100, stamina: p.E, gap_ahead: ga, gap_behind: gb }, Math.max(0, this.t - 0.8));
    p.drafted = act === "draft" ? p.drafted + DT * 6 : Math.max(0, p.drafted - DT * 12); p.push = act === "sprint"; let pace = clamp(even, 0.8, 1.24) + 0.012 * d.early_speed * ramp(left, 0.4, 0.8); const lane = (u) => { let s = -0.3 * Math.abs(u - p.u) - 0.12 * Math.abs(u - p.home) - 0.07 * u * (this.curve(p.s + 3) ? 1 : 0.3); const k = ((p.s % this.L) + this.L) % this.L; for (const m of this.mud) if (!p.c.mud && m.s1 > k && m.s0 - k < 5 && u > m.u0 - 0.25 && u < m.u1 + 0.25) s -= 2.2; for (const q of foes) { if (q.s > p.s - 0.8 && q.s < p.s + 2.6 && Math.abs(q.u - u) < 0.58) s -= q.v < p.v + 0.15 ? 1.1 : 0.3; if (Math.abs(q.s - p.s) < 1.6) s -= 0.25 * ramp(Math.abs(q.u - u), 0.9, 0.3); } return s; };
    let u = p.u, top = -1e9; for (let k = 0; k <= 8; k++) { const c = 0.35 + ((this.W - 0.7) * k) / 8, s = lane(c); if (s > top) { top = s; u = c; } }
    if (act === "sprint") pace = 1.27; else if (act === "draft" && front) { u = clamp(front.u + (p.home > front.u ? 0.25 : -0.25), 0.35, this.W - 0.35); pace = clamp(front.v / V + (ga - 1.35) * 0.22, 0.8, 1.24); } else if (act === "pass") pace = Math.min(1.24, Math.max(pace, (front?.v || 0) / V + 0.12)); else if (act === "block" && rear) { u = rear.u; pace = Math.min(pace, 1.12); } else if (act === "bump" && t) { u = t.u; pace = clamp(t.v / V + (t.s - p.s) * 0.3, 0.8, 1.24); if (dt < 0.9 && Math.abs(t.u - p.u) < 0.62 && !(t.shovedAt > this.t - 1.5)) { const k = Math.sign(t.u - p.u) || 1; t.vu += k * 2.6; t.v *= 0.9; t.shovedAt = this.t; this.emit("bump", { id: p.id, on: t.id, x: t.x, y: t.y }); } }
    const h = this.ahead(p, this.hurdles); p.careful = h < 2.6 && p.force === undefined && p.rng.next() < 0.5 - 0.17 * d.risk ? true : h > 3 ? false : p.careful; if (p.careful && h < 2.4) pace = Math.min(pace, 0.9); p.pace = pace; p.tu = u;
  }
  ranking() { return this.order().map((p) => p.id); }
  tied(a, b) { return a.finish !== null && a.finish === b.finish; }
  status(p) { const k = this.order().indexOf(p) + 1; return { out: false, value: ordinal(k), unit: p.finish !== null ? "home" : "", intent: p.finish !== null ? "taking a bow" : p.trip > 0 ? "stumbling" : `${this.label(p, ["bump"])}, ${Math.round(p.E)}% stamina` }; }
  clock() { return null; }
  clockLabel() { const s = this.order()[0].s; return s >= this.D ? "They're coming home" : `Lap ${Math.min(LAPS, Math.floor(s / this.L) + 1)} of ${LAPS}`; }
}
const at = (p, s, u, v = V) => Object.assign(p, { s, u, tu: u, v, pace: v / V });
export const demo = [
  { caption: "Sprinting is fast, but burns your stamina", secs: 4.4, players: [actor(0, "closer", "idle"), actor(1, "stalker", "idle")], prep: (s) => { at(s.all[0], -3.5, 1.2); at(s.all[1], -3.5, 2.4); s.think = (p) => { p.pace = p === s.all[0] ? (p.E > 2 ? 1.6 : 0.6) : 1.05; p.push = false; p.intent = p === s.all[0] ? "sprint" : "cruise"; }; }, during: (s) => { s.all[0].E = Math.max(0, 100 - s.t * 42); } },
  { caption: "Tuck in behind to save it", secs: 3.6, players: [actor(1, "frontrunner", "idle"), actor(2, "stalker", "idle")], prep: (s) => { at(s.all[0], -2.4, 1.6); at(s.all[1], -3.8, 1.6); s.all[1].E = 90; s.think = (p) => { p.pace = 1; p.intent = p === s.all[0] ? "cruise" : "draft"; }; }, during: (s) => { s.all[0].E = 90 - s.t * 18; s.all[1].E = 90 - s.t * 5; } },
  { caption: "Hit a hurdle too fast and you'll clip it", secs: 3.8, map: { hurdles: [1.6] }, players: [actor(0, "closer", "idle"), actor(3, "mudder", "idle")], prep: (s) => { at(s.all[0], -3.4, 1.2, 3); at(s.all[1], -3.4, 2.6, 2); s.all[0].rng = { next: () => 0 }; s.all[1].rng = { next: () => 1 }; s.think = (p) => { p.pace = p === s.all[0] ? 1.3 : 0.95; p.intent = "cruise"; }; } },
];
