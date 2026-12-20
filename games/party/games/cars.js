// Demolition Derby: pull-back cars in a ring of tires. Where you get hit matters more than how hard.
import { DT, TAU, angDiff, clamp, dist, ramp } from "../engine/core.js";
import { Sim, actor } from "../engine/arena.js";

export const manifest = {
  id: "cars", name: "Demolition Derby", teams: false, min: 2, max: 10,
  goal: "Be the last car running.",
  rules: ["Ram the others. Faster hits hurt more.", "Sides are weak. The front is strong.", "Land on a roof from a ramp for the most damage.", "Hit nobody for 12 seconds and your engine leaks."],
  classes: [
    { id: "muscle", name: "Muscle", desc: "The fastest car. Thin sides.", speed: 7.5, acc: 7, turn: 2.6, mass: 1.05, hp: 104, power: 1.12, fly: 1 },
    { id: "truck", name: "Truck", desc: "Heavy and tough. Turns slowly.", speed: 6.3, acc: 5.2, turn: 2.15, mass: 1.4, hp: 106, power: 1, fly: 0.9 },
    { id: "buggy", name: "Buggy", desc: "Turns tightly and flies off ramps.", speed: 6.9, acc: 7.5, turn: 3.2, mass: 0.85, hp: 112, power: 1.12, fly: 1.35 },
    { id: "hearse", name: "Hearse", desc: "Its back bumper is a weapon.", speed: 6.6, acc: 6.4, turn: 2.6, mass: 1.15, hp: 94, power: 0.94, fly: 1, back: true },
  ],
  dials: {
    aggression: { desc: "keeps ramming, whatever shape it's in", up: ["aggress", "ram", "attack", "crash", "smash", "destroy", "brutal"], down: ["peaceful", "passive", "avoid", "gentle"] },
    caution: { desc: "keeps its sides covered and backs off when damaged", up: ["careful", "cautious", "safe", "surviv", "protect"], down: ["reckless", "yolo", "brave", "don't care"] },
    showmanship: { desc: "goes for ramps and big jumps", up: ["jump", "ramp", "show", "stunt", "fly", "roof", "style"], down: ["no ramps", "stay on the ground", "boring"] },
    grudges: { desc: "goes after whoever hit it last", up: ["grudge", "revenge", "payback", "get back at"], down: ["forgive", "ignore who"] },
  },
  actions: {
    ram: { label: "ram the side", desc: "line up on the target's side and hit it fast", dials: { aggression: 1 }, words: ["ram", "side", "t-bone", "hit", "attack", "crash into", "smash"] },
    ramp: { label: "use a ramp", desc: "drive over a ramp to land on someone", dials: { showmanship: 1 }, words: ["ramp", "jump", "fly", "roof", "land on"] },
    reverse: { label: "back into", desc: "reverse into the target, keeping my engine safe", dials: { caution: 0.4, aggression: 0.4 }, words: ["reverse", "backwards", "back into", "back bumper"] },
    escape: { label: "escape", desc: "drive away to open space", dials: { caution: 1, aggression: -0.7 }, words: ["escape", "run away", "avoid", "flee", "keep away", "hide"] },
    circle: { label: "circle", desc: "keep moving along the edge and wait for an opening", dials: { caution: 0.5, aggression: -0.4 }, words: ["circle", "edge", "wait", "keep moving", "around the outside"] },
    face_them: { label: "face them", desc: "turn the strong front toward the nearest car", dials: { caution: 0.7 }, words: ["face", "front", "protect my side", "head on", "block"] },
  },
  readings: {
    my_health: { desc: "percent of my health left", lo: 0, hi: 100, mid: 35, words: ["health", "damaged", "hurt", "low"], lowWords: ["damaged", "hurt", "low"] },
    target_health: { desc: "percent of my target's health left", lo: 0, hi: 100, mid: 35, words: ["weak", "almost dead", "finish off"], lowWords: ["weak", "almost dead", "finish off"] },
    cars_left: { desc: "cars still running, mine included", lo: 1, hi: 10, mid: 3, words: ["cars left", "left", "final two", "last two", "one on one"], lowWords: ["final two", "last two", "one on one"] },
    target_distance: { desc: "car lengths to my target", lo: 0, hi: 25, mid: 5, words: ["close", "near", "far"], highWords: ["far"] },
    seconds_since_hit: { desc: "seconds since I last hit someone. 12 starts a leak", lo: 0, hi: 30, mid: 8, high: true, words: ["leak", "haven't hit", "since i hit"] },
    time: { desc: "seconds since the start", lo: 0, hi: 120, mid: 40, high: true, words: ["late", "early", "start", "first"], lowWords: ["early", "start", "first"] },
  },
  ideas: ["Stay out of it until three cars are left, then attack.", "Jump off every ramp you see.", "Only hit people from the side.", "Reverse into everyone.", "Get revenge on whoever hit me last."],
};
export const CR = 0.52; const ZONE = { front: 0.3, rear: 1, side: 1.75 };
export function create(o) { return new Cars(o); }

class Cars extends Sim {
  constructor(o) {
    super(manifest, o, o.players); const n = this.all.length; this.R0 = this.R = this.map.R || 5.6 + 0.48 * Math.max(3, n); this.ramps = this.demo ? this.map.ramps || [] : Array.from({ length: 2 + Math.floor(n / 4) }, (_, k, c = 2 + Math.floor(n / 4)) => { const a = (k / c) * TAU + 0.4, r = this.R * 0.42; return { x: Math.cos(a) * r, y: Math.sin(a) * r, a: a + Math.PI / 2 }; });
    const a0 = this.rng.range(0, TAU), q = this.rng.shuffle([...this.all]); q.forEach((p, k) => { const a = a0 + (k / n) * TAU; Object.assign(p, { x: Math.cos(a) * (this.R - 1), y: Math.sin(a) * (this.R - 1), a: a + Math.PI, hp: p.c.hp, gas: 0, steer: 0, vz: 0, hitT: 0, spin: 0, stuck: 0, back: 0, by: null, wrecks: 0, outT: 0, cool: {}, dealt: 0 }); });
  }
  step() {
    if (this.over) return; this.t += DT; this.tick++; const end = this.closing(); if (this.over) return; const list = this.rota().filter((p) => !p.out);
    if (!this.demo && !end && this.t > 40) { if (!this.told) { this.told = true; this.emit("warn", { text: "The tire ring is closing in" }); } this.R = this.R0 * (1 - 0.48 * ramp(this.t, 40, 95)); }
    for (const p of list) { if (end) { p.gas = 0; p.steer = 0; } else if (this.thinks(p)) this.think(p); this.drive(p); } this.crash(list);
    if (this.demo || end) return; for (const p of list) if (this.t - p.hitT > 12) { if (!p.leak) { p.leak = true; this.emit("leak", { id: p.id, text: `${p.name}'s engine is leaking` }); } this.hurt(p, 3.2 * DT * (this.t > 90 ? 2 : 1), null); } else p.leak = false; if (this.t > 95) for (const p of list) this.hurt(p, 2 * DT, null);
    const left = this.all.filter((p) => !p.out); if (left.length < 2) { const w = left[0] || this.all.find((p) => p.id === this.ranking()[0]); this.finish(3, `${w.name} is the last one running`, { id: w.id }); }
  }
  drive(p) {
    const ca = Math.cos(p.a), sa = Math.sin(p.a); let f = p.vx * ca + p.vy * sa, s = -p.vx * sa + p.vy * ca; if (p.z > 0) { p.vz -= 14 * DT; p.z += p.vz * DT; p.x += p.vx * DT; p.y += p.vy * DT; if (p.z <= 0) { p.z = 0; p.vz = 0; this.emit("land", { id: p.id, x: p.x, y: p.y }); for (const q of this.all) if (q !== p && !q.out && q.z <= 0 && dist(p, q) < CR * 2.15) { const dmg = (9 + Math.hypot(p.vx, p.vy) * 2.4) * p.c.power; this.hurt(q, dmg, p); p.hitT = this.t; this.emit("hit", { id: q.id, by: p.id, x: q.x, y: q.y, zone: "roof", dmg, text: `${p.name} lands on ${q.name}` }); p.vz = 3.2; p.z = 0.01; break; } } }
    else { const top = p.c.speed * (p.gas < 0 ? (p.c.back ? 0.95 : 0.68) : 1), want = p.stun > 0 ? 0 : p.gas * top; p.stun -= DT; f += clamp(want - f, -p.c.acc * DT * 1.5, p.c.acc * DT); s *= Math.exp(-5 * DT); p.a += p.steer * p.c.turn * clamp(f / 2.2, -1, 1) * DT * (p.stun > 0 ? 0 : 1) + p.spin * DT; p.spin *= Math.exp(-4 * DT); p.vx = Math.cos(p.a) * f - Math.sin(p.a) * s; p.vy = Math.sin(p.a) * f + Math.cos(p.a) * s; p.x += p.vx * DT; p.y += p.vy * DT; for (const r of this.ramps) { const al = Math.cos(p.a - r.a); if (f > 3.6 && Math.abs(al) > 0.7 && dist(p, r) < 0.55) { p.z = 0.35; p.vz = 4.4 * p.c.fly ** 0.5; p.vx *= 1.1; p.vy *= 1.1; this.emit("jump", { id: p.id }); } } }
    p.f = f; const r = Math.hypot(p.x, p.y), m = this.R - CR; if (r > m) { const nx = p.x / r, ny = p.y / r, v = p.vx * nx + p.vy * ny; p.x = nx * m; p.y = ny * m; if (v > 0) { p.vx -= nx * v * 1.5; p.vy -= ny * v * 1.5; if (v > 2.5) this.emit("wall", { id: p.id, x: p.x, y: p.y }); } }
    if (Math.abs(p.gas) > 0.3 && Math.abs(f) < 0.5 && p.z <= 0) p.stuck += DT; else p.stuck = Math.max(0, p.stuck - DT * 2); if (p.stuck > 0.45) { p.back = 0.7; p.dirn = p.gas > 0 ? -1 : 1; p.stuck = 0; } if (p.back > 0) p.back -= DT;
  }
  zone(p, x, y) { const k = Math.abs(angDiff(p.a, Math.atan2(y, x))); return k < 0.7 ? "front" : k > 2.45 ? "rear" : "side"; }
  crash(list) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = list[i], b = list[j], d = dist(a, b); if (a.out || b.out || d > CR * 2 || d < 1e-6 || Math.abs(a.z - b.z) > 0.55) continue; const nx = (b.x - a.x) / d, ny = (b.y - a.y) / d, o = CR * 2 - d, M = a.c.mass + b.c.mass, va = a.vx * nx + a.vy * ny, vb = b.vx * nx + b.vy * ny, rel = va - vb; a.x -= (nx * o * b.c.mass) / M; a.y -= (ny * o * b.c.mass) / M; b.x += (nx * o * a.c.mass) / M; b.y += (ny * o * a.c.mass) / M; if (rel <= 0) continue; const J = (1.45 * rel * a.c.mass * b.c.mass) / M; a.vx -= (J / a.c.mass) * nx; a.vy -= (J / a.c.mass) * ny; b.vx += (J / b.c.mass) * nx; b.vy += (J / b.c.mass) * ny; if (rel < 1.6) continue; const key = Math.min(a.i, b.i) * 99 + Math.max(a.i, b.i); if (this.t - (this.cool?.[key] ?? -9) < 0.5) continue; (this.cool ??= {})[key] = this.t;
      const za = this.zone(a, nx, ny), zb = this.zone(b, -nx, -ny), hit = (p, q, zp, zq, push) => { let k = ZONE[zq]; if (zq === "rear" && q.c.back) k = 0.35; let w = zp === "side" ? 0.35 : zp === "rear" ? (p.c.back ? 1.2 : 0.75) : 1; const dmg = rel * 2.3 * k * w * p.c.power * (0.35 + 0.65 * clamp(push / rel, 0, 1)) * Math.min(1.2, Math.sqrt(p.c.mass / q.c.mass)); this.hurt(q, dmg, p); p.hitT = zp === "side" ? p.hitT : this.t; if (zq === "side") { q.spin = (q.rng.next() < 0.5 ? -1 : 1) * rel * 0.5; q.stun = 0.25; } return dmg; }; const db = hit(a, b, za, zb, Math.max(0, va)), da = hit(b, a, zb, za, Math.max(0, -vb)); const worst = db >= da ? b : a, by = worst === b ? a : b, zone = worst === b ? zb : za, dmg = Math.max(da, db); this.emit("hit", { id: worst.id, by: by.id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, zone, dmg, text: zone === "side" && dmg > 22 ? `${by.name} slams into ${worst.name}'s side` : null }); }
  }
  hurt(p, dmg, by) { if (p.out || this.endAt !== null) return; p.hp -= dmg; if (by) { p.by = by; p.byT = this.t; by.dealt += dmg; } if (p.hp <= 0 && !this.demo) { const k = by || (p.by && p.byT > this.t - 5 ? p.by : null); p.out = true; p.hp = 0; p.outT = this.t; p.vx = p.vy = 0; p.z = 0; if (k) k.wrecks++; this.emit("wreck", { id: p.id, x: p.x, y: p.y, text: k ? `${k.name} wrecks ${p.name}` : `${p.name} breaks down` }); } }
  steerTo(p, x, y, gas = 1) { const want = Math.atan2(y - p.y, x - p.x), e = angDiff(gas < 0 ? p.a + Math.PI : p.a, want); p.steer = clamp(e * 2.4, -1, 1) * (gas < 0 ? -1 : 1); p.gas = gas * (Math.abs(e) > 1.9 ? 0.55 : 1); return Math.abs(e); }
  think(p) {
    if (p.back > 0) { p.gas = p.dirn; p.steer = p.phase % 2 ? 1 : -1; return; } const d = p.brain.dial, foes = this.foes(p), n = foes.length + 1, since = this.t - p.hitT, t = p.brain.pickTarget(foes.map((q) => ({ p: q, d: 0.9 * foes.filter((z) => z !== q && dist(z, q) < 2.6).length + dist(p, q) * (q === p.by ? Math.exp(-0.3 * d.grudges) : 1) + 2 * Math.cos(q.a - Math.atan2(p.y - q.y, p.x - q.x)), lead: q.hp / 110, power: q.hp / 110 })), 5)?.p, dt = t ? dist(p, t) : 25, hp = (100 * p.hp) / p.c.hp, near = foes.filter((q) => dist(p, q) < 3.5), c = [...near].sort((a, b) => dist(p, a) - dist(p, b))[0]; p.target = t;
    let rp = null, rs = 0; for (const r of this.ramps) for (const s of [1, -1]) { const ax = Math.cos(r.a) * s, ay = Math.sin(r.a) * s, lx = r.x + ax * 3.4 * p.c.fly, ly = r.y + ay * 3.4 * p.c.fly; let v = 0.3; for (const q of foes) v += ramp(Math.hypot(q.x + q.vx * 0.6 - lx, q.y + q.vy * 0.6 - ly), 3, 0.5) * 0.5; const behind = (p.x - r.x) * ax + (p.y - r.y) * ay; v -= behind > -0.8 ? 0.35 : 0; v -= 0.04 * dist(p, r); if (Math.hypot(r.x, r.y) < this.R - 1.2 && v > rs) { rs = v; rp = { r, ax, ay, behind }; } }
    const act = this.decide(p, {
      ram: t ? 0.46 + 0.2 * ramp(since, 2, 8) - (since < 1.6 && p.hitT > 0 ? 0.16 : 0) : 0, ramp: rp ? 0.22 + 0.36 * Math.min(1, rs) * (p.c.fly > 1.2 ? 1.25 : 1) : 0, reverse: t ? (p.c.back ? 0.46 + 0.1 * ramp(dt, 7, 2) : 0.18) : 0, escape: 0.14 + 0.2 * ramp(hp, 50, 15) * (since < 8 ? 1 : 0.2) + 0.03 * near.length, circle: 0.35 * (since < 8 ? 1 : 0.3) + (n > 5 ? 0.04 : 0), face_them: c && this.zone(p, c.x - p.x, c.y - p.y) !== "front" && Math.hypot(c.vx, c.vy) > 2.5 ? 0.5 : 0.1,
    }, { my_health: hp, target_health: t ? (100 * t.hp) / t.c.hp : 0, cars_left: n, target_distance: dt, seconds_since_hit: since, time: this.t });
    const lead = (q) => { const k = clamp(dist(p, q) / 7, 0, 0.8); return { x: q.x + q.vx * k, y: q.y + q.vy * k }; }, open = () => { let bx = 0, by = 0, top = -1e9; for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU, x = Math.cos(a) * (this.R - 1.6), y = Math.sin(a) * (this.R - 1.6); let s = -0.25 * Math.abs(angDiff(p.a, Math.atan2(y - p.y, x - p.x))); for (const q of foes) s -= 2.5 / (0.6 + Math.hypot(q.x - x, q.y - y)) + 1 / (0.6 + Math.hypot(q.x - (p.x + x) / 2, q.y - (p.y + y) / 2)); if (s > top) { top = s; bx = x; by = y; } } return [bx, by]; };
    switch (act) {
      case "ram": { if (!t) break; const q = lead(t); if (dt < 2.2 && this.steerTo(p, q.x, q.y) > 1.4) { p.gas = -0.8; p.steer *= -1; } else { const side = { x: -Math.sin(t.a), y: Math.cos(t.a) }, s = Math.sign((p.x - t.x) * side.x + (p.y - t.y) * side.y) || 1, head = Math.cos(t.a - Math.atan2(p.y - t.y, p.x - t.x)) > 0.7 && dt > 2.5, k = head ? Math.min(2.2, dt * 0.45) : 0; this.steerTo(p, q.x + side.x * s * k, q.y + side.y * s * k); } break; }
      case "ramp": { if (!rp) break; const { r, ax, ay, behind } = rp, off = Math.abs((p.x - r.x) * -ay + (p.y - r.y) * ax); if (behind < -0.8 && (off < 0.5 || off < -behind * 0.35)) this.steerTo(p, r.x, r.y); else { this.steerTo(p, r.x - ax * 3, r.y - ay * 3); if (Math.hypot(p.x - r.x + ax * 3, p.y - r.y + ay * 3) < 0.8) this.steerTo(p, r.x, r.y); } break; }
      case "reverse": if (t) { const q = lead(t); this.steerTo(p, q.x, q.y, -1); } break;
      case "escape": { const [x, y] = open(); this.steerTo(p, x, y); break; }
      case "circle": { const a = Math.atan2(p.y, p.x), s = Math.sin(p.a - a) >= 0 ? 1 : -1, r = this.R - 1.7; this.steerTo(p, Math.cos(a + s * 0.55) * r, Math.sin(a + s * 0.55) * r); p.gas *= 0.85; break; }
      case "face_them": if (c || t) { const q = c || t; if (this.steerTo(p, q.x, q.y, 0.75) < 0.3) p.gas = 1; } break;
    }
  }
  ranking() { return [...this.players].sort((a, b) => a.out - b.out || b.outT - a.outT || b.hp - a.hp || b.dealt - a.dealt).map((p) => p.id); }
  tied() { return false; }
  status(p) { return { out: p.out, value: p.out ? "Wreck" : `${Math.max(1, Math.round((100 * p.hp) / p.c.hp))}%`, unit: p.leak && !p.out ? "leaking" : "", intent: p.out ? "" : p.back > 0 ? "backing up" : this.label(p, ["ram", "reverse"]) }; }
  clock() { return null; }
  clockLabel() { const n = this.all.filter((p) => !p.out).length; return n === 1 ? "One car left" : `${n} cars running`; }
}
const at = (p, x, y, a, v = 0) => Object.assign(p, { x, y, a, vx: Math.cos(a) * v, vy: Math.sin(a) * v, gas: 0 }), drive = (fn) => (s) => { s.think = (p) => { p.gas = 0; p.steer = 0; fn(p, s); }; }, M = { R: 6 };
export const demo = [
  { caption: "Hit the side. That's where it hurts", secs: 3.2, map: M, players: [actor(0, "muscle", "idle"), actor(1, "truck", "idle")], prep: (s) => { at(s.all[0], -5, 0, 0); at(s.all[1], 0.8, 0, Math.PI / 2); drive((p) => { if (p === s.all[0]) { p.gas = p.hitT ? 0 : 1; p.intent = "ram"; } })(s); } },
  { caption: "Head on, the front shrugs it off", secs: 3, map: M, players: [actor(0, "muscle", "idle"), actor(2, "muscle", "idle")], prep: (s) => { at(s.all[0], -4.8, 0, 0); at(s.all[1], 4.8, 0, Math.PI); drive((p) => { p.gas = p.hitT ? 0 : 1; p.intent = "ram"; })(s); } },
  { caption: "Take a ramp and land on a roof", secs: 3.4, map: { R: 6, ramps: [{ x: -1.2, y: 0, a: 0 }] }, players: [actor(3, "buggy", "idle"), actor(1, "truck", "idle")], prep: (s) => { at(s.all[0], -5.2, 0, 0); at(s.all[1], 2.95, 0, 1.2); drive((p) => { if (p === s.all[0]) { p.gas = p.hitT ? 0 : 1; p.intent = "ramp"; } })(s); } },
];
