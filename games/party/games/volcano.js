// Volcano Run: a zigzag path up a cardboard volcano. Along the path: s. Across it: u, 0 at the rock wall, W at the open edge.
import { DT, clamp, ramp } from "../engine/core.js";
import { Sim, actor } from "../engine/arena.js";

export const manifest = {
  id: "volcano", name: "Volcano Run", teams: false, min: 2, max: 10,
  goal: "Reach the top first, or get higher than the rest.",
  rules: ["Lava rises, faster and faster. It ends your run.", "The game ends when only one toy is still climbing.", "A shadow on the path means a meteor lands there.", "Ladders skip a long stretch, but rungs can snap.", "Get shoved over the edge and you drop to the path below."],
  classes: [{ id: "toy", name: "Toy", desc: "Every toy is the same. Only the plan differs.", speed: 1.02 }],
  dials: {
    risk: { desc: "takes ladders, runs through shadows and near the edge", up: ["risk", "ladder", "reckless", "brave", "yolo", "shortcut", "fearless"], down: ["safe", "careful", "cautious", "no ladders", "steady"] },
    aggression: { desc: "shoves people towards the edge", up: ["aggress", "shove", "push", "attack", "knock", "mean", "fight"], down: ["peaceful", "leave them alone", "gentle", "avoid people"] },
    caution: { desc: "dodges early and keeps to the rock wall", up: ["dodge", "careful", "cautious", "watch", "meteor", "safe"], down: ["ignore", "reckless", "never dodge"] },
    pacing: { desc: "saves its breath for later instead of sprinting now", up: ["pace", "save", "steady", "late", "patien"], down: ["sprint", "all out", "fast start", "full speed", "rush"] },
  },
  actions: {
    sprint: { label: "sprint", desc: "run flat out while breath lasts", dials: { pacing: -1 }, words: ["sprint", "run", "fast", "full speed", "rush", "all out"] },
    jog: { label: "jog", desc: "steady pace that gets breath back", dials: { pacing: 1 }, words: ["jog", "steady", "pace", "save"] },
    dodge: { label: "dodge", desc: "get out from under a meteor", dials: { caution: 1, risk: -0.4 }, words: ["dodge", "avoid meteors", "watch out", "evade"] },
    ladder: { label: "take the ladder", desc: "climb a ladder to the path above: shorter, but a rung may snap", dials: { risk: 1 }, words: ["ladder", "shortcut", "climb"] },
    shove: { label: "shove", desc: "push the target over the edge", dials: { aggression: 1 }, words: ["shove", "push", "knock", "attack", "off the edge"] },
    shelter: { label: "shelter", desc: "wait under a rock ledge until the meteors let up", dials: { caution: 0.8, pacing: 0.4, risk: -0.5 }, words: ["shelter", "hide", "cover", "ledge", "wait"] },
  },
  readings: {
    height: { desc: "percent of the way up", lo: 0, hi: 100, mid: 70, high: true, words: ["top", "summit", "halfway", "height", "percent"] },
    lava_distance: { desc: "steps of path between me and the lava", lo: 0, hi: 60, mid: 8, words: ["lava"] },
    place: { desc: "my place right now, 1 is highest", lo: 1, hi: 10, mid: 1, words: ["first", "leading", "in the lead", "winning", "last", "losing"], highWords: ["last", "losing"] },
    breath: { desc: "percent of breath left", lo: 0, hi: 100, mid: 30, words: ["breath", "tired", "stamina", "energy"], lowWords: ["tired"] },
    shadows_near: { desc: "meteor shadows close to me", lo: 0, hi: 6, mid: 1, high: true, words: ["shadow", "meteor"] },
    people_near: { desc: "other players within two steps", lo: 0, hi: 9, mid: 1, high: true, words: ["near me", "next to me", "crowd", "close"] },
  },
  ideas: ["Take every ladder.", "Dodge everything, stay by the wall, never shove.", "Shove whoever is next to me off the edge.", "Jog until halfway, then sprint to the top.", "Only run for it when the lava gets close."],
};
export const ROWS = 7, RISE = 1.5, BACK = 1.95; const PR = 0.32, JOG = 1.42, RUN = 2.02;
const ordinal = (n) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
export function create(o) { return new Volcano(o); }

class Volcano extends Sim {
  constructor(o) {
    super(manifest, o, o.players); this.W = 1.75; this.rows = []; let s = 0; const wide = 13.5 + 0.35 * this.n; for (let k = 0; k < ROWS; k++) { const len = wide - k * 1.45; this.rows.push({ k, s0: s, len, dir: k % 2 ? -1 : 1 }); s += len; } this.L = s; this.lava = -1.2; this.rocks = []; this.peels = []; this.next = 4; this.calm = 0; this.done = 0; this.ids = 0;
    this.ladders = this.demo ? this.map.ladders || [] : [1, 3, 5].map((k) => k - 1).map((k) => this.ladder(k, this.rng.range(0.28, 0.42))); this.ledges = this.demo ? [] : [1, 2, 4].map((k) => { const r = this.rows[k], m = r.s0 + r.len * this.rng.range(0.55, 0.75); return { s0: m - 1, s1: m + 1 }; });
    const q = this.rng.shuffle([...this.all]), per = 5; q.forEach((p, k) => Object.assign(p, { s: 2.2 - Math.floor(k / per) * 0.7, u: 0.35 + ((k % per) / (per - 1)) * 1.05, v: 0, vu: 0, breath: 100, on: null, fall: null, armor: p.c.armor || 0, cd: 1 + this.rng.next(), peelCd: 3, finish: null, best: 0, tu: 0.8 })); for (const p of this.all) this.put(p);
  }
  row(s) { return this.rows[clamp(this.rows.findIndex((r) => s < r.s0 + r.len), 0, ROWS - 1) + (s >= this.L ? ROWS - 1 : 0)] || this.rows[ROWS - 1]; }
  hAt(s) { return (s / this.L) * RISE * ROWS; }
  /** x along the row, h up, z towards the viewer. */
  at(s, u) { const r = this.row(s), f = s - r.s0; return { x: r.dir * (f - r.len / 2), h: this.hAt(s), z: -r.k * BACK + u - this.W / 2, k: r.k, dir: r.dir }; }
  sOn(k, x) { const r = this.rows[k]; return clamp(r.dir * x + r.len / 2, 0.05, r.len - 0.05) + r.s0; }
  ladder(k, f) { const r = this.rows[k], s0 = r.s0 + r.len * f, x = this.at(s0, 0).x, up = this.rows[k + 1], s1 = this.sOn(k + 1, clamp(x, -up.len / 2 + 0.4, up.len / 2 - 0.4)); return { s0, s1, x, h: this.hAt(s1) - this.hAt(s0) }; }
  put(p) { const c = p.on ? { ...this.at(p.on.s0, 0.1), h: this.hAt(p.on.s0) + p.on.h * p.up } : this.at(p.s, p.u); p.x = c.x; p.y = c.z; p.z = c.h; }
  height(p) { return p.on ? this.hAt(p.on.s0) + p.on.h * p.up : this.hAt(p.s); }
  order() { return [...this.all].sort((a, b) => (a.finish ?? 1e9) - (b.finish ?? 1e9) || (a.out && b.out ? b.lastT - a.lastT || b.s - a.s : a.out - b.out) || this.height(b) - this.height(a)); }
  step() {
    if (this.over) return; this.t += DT; this.tick++; const end = this.closing(); if (this.over) return; const list = this.rota();
    if (!end) { if (!this.demo) { this.lava = -1.2 + (RISE * ROWS + 1.4) * Math.max(0, (this.t - 6) / 80) ** 1.35; this.rain(); } for (const p of list) if (!p.out && p.finish === null && this.thinks(p)) this.think(p); }
    for (const p of list) this.move(p); this.crowd(list); for (const r of this.rocks) if ((r.t -= DT) <= 0) this.land(r); this.rocks = this.rocks.filter((r) => r.t > 0); for (const p of list) this.put(p); if (this.demo || end) return;
    for (const p of list) if (!p.out && p.finish === null) { if (p.s >= this.L - 0.6 && !p.on) { p.finish = this.t - (p.s - this.L + 0.6) / 3; this.emit("summit", { id: p.id, x: p.x, y: p.y, z: p.z, text: this.done++ ? `${p.name} makes it` : `${p.name} reaches the top!` }); } else if (this.height(p) < this.lava) { p.out = true; p.lastT = this.t; p.on = null; this.emit("burn", { id: p.id, x: p.x, y: p.y, z: p.z, text: `The lava gets ${p.name}` }); } }
    const up = this.all.filter((p) => !p.out && p.finish === null); // once one toy or none is still climbing, nobody's place can change: stop there
    if (up.length <= 1 && !this.ended) { this.ended = true; this.finish(2.6, up.length && !this.done ? `${up[0].name} is the last one up` : null, up.length ? { id: up[0].id } : {}); }
  }
  rain() {
    if (this.t < this.next) return; const run = this.all.filter((p) => !p.out && p.finish === null); if (!run.length) return; const hard = ramp(this.t, 5, 60), p = this.rng.pick(run), warn = 1.6 - 0.6 * hard; this.next = this.t + this.rng.range(0.7, 1.5) / (0.8 + 0.14 * run.length + 0.5 * hard);
    const s = clamp(p.s + this.rng.range(0.2, 1.5) * warn * 2 + this.rng.bell() * 0.8, 0.5, this.L - 2); if (this.ledges.some((l) => s > l.s0 - 0.3 && s < l.s1 + 0.3)) return; const r = { id: ++this.ids, s, u: this.rng.range(0.25, this.W - 0.25), t: warn, warn, r: 0.72 }; this.rocks.push(r); this.emit("shadow", { id: r.id });
  }
  land(r) { const c = this.at(r.s, r.u); this.emit("boom", { x: c.x, y: c.z, z: c.h }); for (const p of this.all) { if (p.out || p.finish !== null || p.on || p.fall || Math.abs(p.s - r.s) > r.r || Math.abs(p.u - r.u) > r.r) continue; if (p.armor > 0) { p.armor--; this.emit("shrug", { id: p.id, x: p.x, y: p.y, z: p.z }); continue; } p.stun = 1.5; p.v = -1.6; this.emit("hit", { id: p.id, x: p.x, y: p.y, z: p.z, text: `${p.name} is flattened` }); } }
  move(p) {
    p.cd -= DT; p.peelCd -= DT; if (p.out) return; if (p.finish !== null) { p.s = Math.min(this.L - 0.25, p.s + DT); return; }
    if (p.fall) { p.fall.t += DT; if (p.fall.t >= 0.6) { p.fall = null; p.stun = 0.7; this.emit("thud", { id: p.id, x: p.x, y: p.y, z: p.z }); } return; }
    if (p.on) { p.up += (DT * JOG * (p.c.climb || 1) * 0.4) / Math.max(1.5, p.on.h * 1.55); p.breath = Math.min(100, p.breath + 4 * DT); if (p.snap && p.up > p.snap) { const l = p.on; p.on = null; p.s = l.s0; p.u = 0.6; p.stun = 1.5; p.v = 0; p.snap = 0; p.tried = l; this.emit("snap", { id: p.id, x: p.x, y: p.y, z: p.z, text: `A rung snaps under ${p.name}` }); } else if (p.up >= 1) { p.s = p.on.s1; p.u = this.W * 0.75; p.on = null; p.v = 0; } return; }
    p.stun -= DT; const want = p.stun > 0 ? 0 : p.hold ? 0 : (p.fast && p.breath > 0 ? RUN : JOG) * p.c.speed * (p.breath <= 0 ? 0.8 : 1); p.breath = clamp(p.breath + (p.fast && p.stun <= 0 && !p.hold ? -15 : p.hold ? 14 : 6.5 * (p.c.regen || 1)) * DT, 0, 100); p.v += clamp(want - p.v, -8 * DT, 6 * DT); p.s = clamp(p.s + p.v * DT, 0.1, this.L); p.u += (p.stun > 0 ? 0 : clamp((p.tu - p.u) * 5, -1.5, 1.5)) * DT + p.vu * DT; p.vu *= Math.exp(-4 * DT);
    if (p.u < PR) p.u = PR; if (p.u > this.W + 0.05) { const r = this.row(p.s); if (r.k === 0 || p.finish !== null) p.u = this.W; else { const c = this.at(p.s, p.u); p.fall = { t: 0, x: c.x, h: c.h, z: c.z }; p.s = this.sOn(r.k - 1, c.x); p.u = 0.7; p.vu = 0; p.v = 0; this.emit("edge", { id: p.id, by: p.byId, x: c.x, y: c.z, z: c.h, text: `${p.name} goes over the edge` }); } }
    for (const b of this.peels) if (!b.gone && b.by !== p && p.stun <= 0 && Math.abs(b.s - p.s) < 0.3 && Math.abs(b.u - p.u) < 0.36) { b.gone = true; p.stun = 0.9; p.v = 0.8; this.emit("slip", { id: p.id, peel: b.id, x: p.x, y: p.y, z: p.z }); } this.peels = this.peels.filter((b) => !b.gone);
  }
  crowd(list) { for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = list[i], b = list[j]; if (a.on || b.on || a.out || b.out || a.fall || b.fall || a.finish !== null || b.finish !== null) continue; const ds = b.s - a.s, du = b.u - a.u, d = Math.hypot(ds, du); if (d > PR * 1.7 || d < 1e-6) continue; const k = (PR * 1.7 - d) * 0.3; a.s -= (ds / d) * k; b.s += (ds / d) * k; a.u = Math.min(a.u - (du / d) * k, this.W - 0.1); b.u = Math.min(b.u + (du / d) * k, this.W - 0.1); } }
  think(p) {
    p.hold = false; if (p.stun > 0 || p.on || p.fall) return; const d = p.brain.dial, foes = this.all.filter((q) => q !== p && !q.out && q.finish === null), place = this.order().indexOf(p) + 1, up = p.s / this.L, gap = ((this.height(p) - this.lava) / (RISE * ROWS)) * this.L, speed = p.fast ? RUN : JOG;
    let danger = null, when = 9; for (const r of this.rocks) { const eta = (r.s - p.s) / speed; if (Math.abs(r.s - p.s - speed * r.t * 0.6) < r.r + 0.55 + 0.1 * d.caution && r.t < when && eta > -0.5) { when = r.t; danger = r; } }
    const l = this.ladders.find((q) => q !== p.tried && q.s0 > p.s - 0.1 && q.s0 < p.s + 4), near = foes.filter((q) => !q.on && !q.fall && Math.abs(q.s - p.s) < 1.6), reach = foes.filter((q) => !q.on && !q.fall && Math.abs(q.s - p.s) < 3.5), t = p.brain.pickTarget(reach.map((q) => ({ p: q, d: Math.abs(q.s - p.s) + Math.abs(q.u - p.u), lead: q.s / this.L, power: (q.c.mass || 1) / 1.5 })), 1)?.p, ledge = this.ledges.find((q) => p.s > q.s0 - 1.5 && p.s < q.s1), seen = this.rocks.filter((r) => Math.abs(r.s - p.s) < 3).length; p.target = t;
    const act = this.decide(p, {
      sprint: p.breath > (p.fast ? 2 : 22) ? 0.44 + 0.3 * ramp(gap, 12, 4) + 0.25 * ramp(up, 0.75, 0.9) + 0.1 * ramp(p.breath, 40, 100) : 0, jog: 0.46, dodge: danger && p.armor < 1 ? 0.45 * ramp(when, 1.7, 0.9) + 0.22 : 0, ladder: l ? 0.5 + (p.c.sure ? 0.12 : 0) - (gap < 5 ? 0.1 : 0) : 0,
      shove: t && p.cd <= 0.6 ? 0.3 + 0.25 * ramp(t.u, 0.5, 1.4) * (t.u > p.u - 0.2 ? 1 : 0.4) : 0, shelter: ledge && gap > 10 ? 0.2 + 0.14 * Math.min(3, seen) : 0,
    }, { height: up * 100, lava_distance: clamp(gap, 0, 60), place, breath: p.breath, shadows_near: seen, people_near: near.length });
    p.fast = act === "sprint" || (act === "ladder" && p.breath > 40) || (act === "dodge" && p.breath > 10); p.tu = clamp(0.84 - 0.16 * d.caution + ((p.phase % 3) - 1) * 0.2, PR, this.W - 0.3); // caution hugs the rock wall for (const b of this.peels) if (b.by !== p && b.s > p.s && b.s < p.s + 1.6 && Math.abs(b.u - p.tu) < 0.4 && p.rng.next() < 0.7) p.tu = b.u > 0.9 ? 0.4 : 1.35;
    if (act === "dodge" && danger) { p.tu = danger.u > this.W / 2 ? 0.34 : this.W - 0.22; const clear = Math.abs(danger.u - p.tu) > danger.r + 0.1, ahead = danger.s - p.s; if (!clear) { if (ahead > 0.2 && (ahead + danger.r) / RUN > danger.t) p.hold = ahead < danger.r + 0.6; } }
    else if (act === "ladder" && l) { p.tu = PR; if (Math.abs(l.s0 - p.s) < 0.25 && p.u < 0.75 && !this.all.some((q) => q.on === l && q.up < 0.22)) { p.on = l; p.up = 0; p.tried = l; p.snap = p.rng.next() < (p.c.sure ? 0.16 : 0.36) ? p.rng.range(0.35, 0.85) : 0; if (p.force !== undefined) p.snap = 0; } else if (Math.abs(l.s0 - p.s) < 0.25) p.hold = true; }
    else if (act === "shove" && t) { const ds = t.s - p.s; p.fast = ds > 0.3 && p.breath > 10; p.hold = ds < -0.4 && gap > 4; /* catch them up, or wait for them */ p.tu = Math.max(0.35, t.u - 0.5); if (p.cd <= 0 && Math.abs(t.s - p.s) < 0.75 && Math.abs(t.u - p.u) < 0.95) { p.cd = 2.4; t.vu += (p.u <= t.u + 0.1 ? 1 : -1) * 4.8 / (t.c.mass || 1); t.stun = Math.max(t.stun, 0.5); t.byId = p.id; this.emit("shove", { id: p.id, on: t.id, x: t.x, y: t.y, z: t.z }); } }
    else if (act === "shelter" && ledge) { p.tu = 0.5; p.hold = p.s > ledge.s0 + 0.2; }
    if (p.c.banana && p.peelCd <= 0 && near.some((q) => q.s < p.s) && this.peels.length < 12) { p.peelCd = 5.5; const b = { id: ++this.ids, s: p.s - 0.3, u: p.u, by: p }; this.peels.push(b); this.emit("peel", { id: b.id }); }
  }
  ranking() { return this.order().map((p) => p.id); }
  tied(a, b) { return a.finish !== null ? a.finish === b.finish : a.out && b.out && a.lastT === b.lastT && Math.abs(a.s - b.s) < 1e-6; }
  status(p) { const k = this.order().indexOf(p) + 1; return { out: p.out, value: p.finish !== null ? ordinal(k) : `${Math.round((100 * this.height(p)) / (RISE * ROWS))}%`, unit: p.finish !== null ? "to the top" : "up", intent: p.out ? "toast" : p.finish !== null ? "planting a flag" : p.stun > 0 ? "flat out" : this.label(p, ["shove"]) }; }
  clock() { return null; }
  clockLabel() { const run = this.all.filter((p) => !p.out && p.finish === null); return run.length ? `${run.length} still climbing` : "It's over"; }
}
const at = (p, s, u) => Object.assign(p, { s, u, tu: u, cd: 0 });
const lad = { ladders: [{ s0: 0, s1: 0, x: 0, h: 0 }] };
export const demo = [
  { caption: "Run for the top. The lava is coming", secs: 4, players: [actor(0, "sprinter", "sprint"), actor(1, "tank", "jog")], prep: (s) => { at(s.all[0], 18, 0.5); at(s.all[1], 13.6, 1); }, during: (s) => { s.lava = -0.6 + s.t * 0.45; } },
  { caption: "A shadow means a meteor. Get out from under it", secs: 3.8, players: [actor(0, "sprinter", "idle"), actor(2, "sprinter", "idle")], prep: (s) => { at(s.all[0], 19, 1.4); at(s.all[1], 20.6, 0.5); s.think = (p) => { p.hold = p === s.all[1] || p.s > 21.6; p.tu = p === s.all[0] ? 1.5 : 0.5; p.fast = true; p.intent = p === s.all[0] ? "dodge" : "jog"; }; s.rocks.push({ id: 1, s: 20.7, u: 0.5, t: 1.9, warn: 1.9, r: 0.72 }); } },
  { caption: "Ladders are quicker, but a rung can snap", secs: 5, map: lad, players: [actor(3, "climber", "idle"), actor(0, "sprinter", "idle")], prep: (s) => { s.ladders = [s.ladder(1, 0.3), s.ladder(1, 0.5)]; s.all.forEach((p, k) => { const l = s.ladders[k]; at(p, l.s0, 0.4); p.on = l; p.up = 0; p.snap = k ? 0.6 : 0; }); s.think = (p) => { p.tu = 0.5; p.hold = p === s.all[1]; p.fast = true; }; } },
  { caption: "Shove people over the edge", secs: 3.4, players: [actor(1, "tank", "idle"), actor(4, "sprinter", "idle")], prep: (s) => { at(s.all[0], 21, 0.6); at(s.all[1], 21.1, 1.4); s.think = (p) => { p.hold = s.t < 0.8 || p === s.all[1]; p.tu = p === s.all[0] ? 0.6 : 1.4; p.fast = false; if (p === s.all[0] && s.t > 0.8 && !s.did) { s.did = true; const t = s.all[1]; t.vu = 5; t.stun = 0.5; s.emit("shove", { id: p.id, on: t.id, x: t.x, y: t.y, z: t.z }); } p.intent = p === s.all[0] ? "shove" : "jog"; }; } },
];
