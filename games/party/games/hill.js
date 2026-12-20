// King of the Hill: whoever stands on top wears the crown, and only the crown scores.
import { DT, TAU, dist, norm, ramp, clamp } from "../engine/core.js";
import { Sim, actor } from "../engine/arena.js";

export const manifest = {
  id: "hill", name: "King of the Hill", teams: false, min: 2, max: 10,
  goal: "Wear the crown for the most seconds.",
  rules: ["Stand on top of the hill to take the crown. Only the crown scores.", "Charge a shove: you walk slower, but it hits harder and catches everyone in front.", "A big shove sends toys flying, maybe off the table. They're back 3 seconds later.", "Jump at the right moment and a shove misses you.", "The hill moves. The next spot shows 5 seconds early.", "Crown time counts double after 40 seconds and triple after 65."],
  classes: [{ id: "toy", name: "Toy", desc: "Every toy is the same. Only the plan differs.", speed: 3.0, mass: 1.05, uphill: 0.85 }],
  dials: {
    aggression: { desc: "shoves more and goes looking for fights", up: ["aggress", "shove", "push", "fight", "attack", "brutal", "violent"], down: ["peaceful", "avoid fights", "gentle", "passive"] },
    patience: { desc: "waits below for a clear chance, charges its shoves longer and times its jumps", up: ["patien", "wait", "lurk", "sneak", "let them fight", "charge", "big shove", "jump"], down: ["rush", "immediately", "impatient", "non stop", "quick shove"] },
    greed: { desc: "wants the crown whatever the crowd, and won't leave the top", up: ["greed", "crown", "stay on top", "king", "always on the hill"], down: ["share", "modest", "stay off"] },
    grudges: { desc: "goes after whoever shoved it last", up: ["grudge", "revenge", "payback", "get back at", "retaliate"], down: ["forgive", "ignore who"] },
  },
  actions: {
    climb: { label: "climb", desc: "go for the top of the hill", dials: { greed: 1, patience: -0.4 }, words: ["climb", "go up", "top", "take the crown", "get the crown", "rush the hill"] },
    hold: { label: "hold the top", desc: "stay on the top plate and shove anyone who comes close", dials: { greed: 1, aggression: 0.2 }, words: ["hold", "stay on top", "defend", "keep the crown", "stand ground"] },
    shove: { label: "shove", desc: "go after the target, charge up and shove it. A longer charge hits harder and wider", dials: { aggression: 1, grudges: 0.4 }, words: ["shove", "push", "knock", "attack", "hit", "bully"] },
    dethrone: { label: "dethrone", desc: "go straight for whoever wears the crown", dials: { aggression: 0.6, greed: 0.3 }, words: ["dethrone", "king off", "gang up", "whoever has the crown", "the king"] },
    move_early: { label: "move early", desc: "leave for the next hill before it appears", dials: { patience: 0.8, greed: 0.2 }, words: ["next hill", "early", "ahead of time", "get there first", "next spot"] },
    lurk: { label: "lurk", desc: "wait at the foot of the hill for the top to clear", dials: { patience: 1, aggression: -0.6, greed: -0.4 }, words: ["lurk", "wait", "bottom", "hang back", "let them fight", "hide"] },
  },
  readings: {
    my_place: { desc: "my place by crown time, 1 is first", lo: 1, hi: 10, mid: 1, words: ["first", "winning", "in the lead", "last", "losing"], highWords: ["last", "losing"] },
    crowd_on_top: { desc: "other players on the top plate", lo: 0, hi: 9, mid: 2, high: true, words: ["crowd", "busy", "people on top", "empty"], lowWords: ["empty"] },
    hill_distance: { desc: "steps to the top of the hill", lo: 0, hi: 20, mid: 4, words: ["far from", "near the hill", "close to the hill"], highWords: ["far"] },
    hill_moves_in: { desc: "seconds until the hill moves", lo: 0, hi: 25, mid: 6, words: ["about to move", "moves", "before it moves"] },
    time_left: { desc: "seconds left", lo: 0, hi: 85, mid: 25, words: ["seconds", "end", "late", "triple", "last"], lowWords: ["end", "late", "triple", "last"] },
    my_crown_time: { desc: "points I have from the crown", lo: 0, hi: 100, mid: 15, high: true, words: ["points", "crown time"] },
  },
  ideas: ["Wait at the bottom, then shove the king off near the end.", "Always get to the next hill first.", "Stay on top and charge a big shove when a crowd climbs up.", "Go after whoever shoved me last.", "Make Blue's life miserable."],
};

export const TOP = 1.85, BASE = 3.9, RISE = 1.5; const SECS = 85, MOVES = [0, 22, 44, 66], PR = 0.4, FULL = 1.2, HOP = 0.42, BACK = 3;
export function create(o) { return new Hill(o); }

class Hill extends Sim {
  constructor(o) {
    super(manifest, o, o.players); this.R = 6.2 + 0.5 * Math.max(3, this.n); this.left = SECS; this.king = null; this.leg = 0; this.hill = { x: 0, y: 0 }; this.next = null;
    const a0 = this.rng.range(0, TAU), q = this.rng.shuffle([...this.all]); q.forEach((p, k) => { const a = a0 + (k / this.all.length) * TAU; Object.assign(p, { x: Math.cos(a) * (this.R - 0.8), y: Math.sin(a) * (this.R - 0.8), z: 0, score: 0, cd: this.rng.range(0, 1), charge: 0, want: 0, aim: null, hop: 0, hopCd: 0, fly: false, fz: 0, vz: 0, off: 0, inv: 0, by: null, shoves: 0, falls: 0 }); });
  }
  mult() { return this.left > SECS - 40 ? 1 : this.left > SECS - 65 ? 2 : 3; }
  height(x, y) { return RISE * ramp(Math.hypot(x - this.hill.x, y - this.hill.y), BASE, TOP); }
  up(p) { return dist(p, this.hill) < TOP && !p.fly && p.off <= 0; }
  /** On the table and on its feet: can shove and be shoved. */
  free(p) { return !p.fly && p.off <= 0; }
  movesIn() { const at = MOVES[this.leg + 1]; return at === undefined ? this.left : Math.max(0, at - (SECS - this.left)); }
  step() {
    if (this.over) return; this.t += DT; this.tick++; const done = this.closing(); if (this.over) return;
    if (!done && !this.demo) {
      const was = this.mult(); this.left -= DT; if (this.mult() !== was) this.emit("say", { text: this.mult() === 2 ? "Crown time counts double" : "Crown time counts triple!" });
      const m = this.movesIn(); if (MOVES[this.leg + 1] !== undefined) { if (!this.next && m <= 5) { let b, tries = 0; do { const a = this.rng.range(0, TAU), r = (this.R - BASE) * this.rng.range(0.55, 1); b = { x: Math.cos(a) * r, y: Math.sin(a) * r }; } while (dist(b, this.hill) < 3.2 && ++tries < 40); this.next = b; this.emit("nexthill", { ...b, text: "The hill moves there next" }); } if (m <= 0) { this.hill = this.next; this.next = null; this.leg++; this.crown(null); this.emit("hill", { ...this.hill }); } }
      if (this.left <= 0) { const w = this.all.find((p) => p.id === this.ranking()[0]); this.crown(null); this.finish(3, `${w.name} rules the hill`, { id: w.id }); }
    }
    const list = this.rota(); for (const p of list) if (!done && this.thinks(p)) this.think(p); else if (done) p.mx = p.my = 0;
    for (const p of list) this.move(p); this.separate(list.filter((p) => this.free(p) && p.hop <= 0), PR);
    for (const p of list) { if (p.off > 0) { p.z = -6; continue; } if (p.fly) { p.z = p.fz; continue; } const r = Math.hypot(p.x, p.y), m = this.R - PR; if (r > m) { p.x *= m / r; p.y *= m / r; } p.z = this.height(p.x, p.y) + (p.hop > 0 ? Math.sin((1 - p.hop / HOP) * Math.PI) * 0.75 : 0); }
    if (done) return; if (this.king && (!this.up(this.king) || this.king.stun > 0)) this.crown(null);
    if (!this.king) { const c = list.filter((p) => this.up(p) && p.stun <= 0).sort((a, b) => dist(a, this.hill) - dist(b, this.hill))[0]; if (c) this.crown(c); } else if (!this.demo) this.king.score += DT * this.mult(); else this.king.score += DT;
  }
  crown(p) { if (p === this.king) return; const was = this.king; this.king = p; if (p) this.emit("crown", { id: p.id, text: was || this.t < 1 ? null : `${p.name} takes the crown` }); }
  move(p) {
    p.cd -= DT; p.hopCd -= DT; p.inv -= DT; if (p.hop > 0) p.hop -= DT;
    if (p.off > 0) { if ((p.off -= DT) <= 0) this.respawn(p); return; }
    if (p.fly) { // thrown in an arc: no control until it lands, and past the rim there is nothing to land on
      p.x += p.vx * DT; p.y += p.vy * DT; p.vz -= 18 * DT; p.fz += p.vz * DT; const over = Math.hypot(p.x, p.y) > this.R + 0.15;
      if (over && p.fz < -2.5) { p.fly = false; p.off = BACK; p.falls++; const by = p.by && p.byT > this.t - 3 ? p.by : null; this.emit("off", { id: p.id, by: by?.id, x: p.x, y: p.y, text: by ? `${by.name} throws ${p.name} off the table` : `${p.name} falls off the table` }); }
      else if (!over && p.fz <= this.height(p.x, p.y) && p.vz < 0) { p.fly = false; p.stun = 0.45; p.vx *= 0.3; p.vy *= 0.3; this.emit("land", { id: p.id, x: p.x, y: p.y }); }
      return;
    }
    if (p.charge > 0) { p.charge += DT; if (p.charge >= p.want) this.release(p); else if (!p.aim || !this.free(p.aim) || dist(p, p.aim) > 3.5) { p.charge = 0; p.aim = null; } }
    const r = dist(p, this.hill), n = norm(this.hill.x - p.x, this.hill.y - p.y), slope = r > TOP && r < BASE, upward = p.mx * n.x + p.my * n.y > 0.2; this.walk(p, p.c.speed * (slope && upward ? p.c.uphill : 1) * (p.charge > 0 ? 0.45 : 1)); if (slope && p.stun > 0) { p.vx -= n.x * 7 * DT; p.vy -= n.y * 7 * DT; }
  }
  respawn(p) { const a = p.rng.range(0, TAU), r = this.R - 0.8; Object.assign(p, { x: Math.cos(a) * r, y: Math.sin(a) * r, vx: 0, vy: 0, fz: 0, vz: 0, inv: 1, stun: 0, charge: 0, aim: null }); this.emit("back", { id: p.id }); }
  /** Charge time sets the power: a tap nudges one toy, a full charge sends everyone in front flying. */
  power(p) { return clamp(p.charge / FULL, 0.15, 1); }
  reach(p) { return 1.0 + 0.75 * this.power(p); }
  release(p) {
    const k = this.power(p), q = p.aim, f = q ? norm(q.x - p.x, q.y - p.y) : { x: Math.cos(p.a ?? 0), y: Math.sin(p.a ?? 0) }, reach = this.reach(p); p.charge = 0; p.cd = 0.55 + 0.5 * k; p.aim = null; let any = false;
    for (const o of this.foes(p)) { if (!this.free(o) || o.inv > 0) continue; const dx = o.x - p.x, dy = o.y - p.y, d = Math.hypot(dx, dy); if (d > reach + PR || (d > 0.3 && (dx * f.x + dy * f.y) / d < -0.2)) continue; if (o.hop > 0) { this.emit("dodge", { id: o.id, x: o.x, y: o.y }); continue; } this.hit(p, o, k); any = true; }
    this.emit("shove", { id: p.id, x: p.x, y: p.y, power: k, reach, any });
  }
  hit(p, q, k) { const n = norm(q.x - p.x, q.y - p.y), f = (3 + 7.5 * k) / q.c.mass; q.fly = true; q.fz = q.z; q.vz = 2.4 + 4.6 * k; q.vx = n.x * f; q.vy = n.y * f; q.stun = 0; q.charge = 0; q.aim = null; q.hop = 0; q.by = p; q.byT = this.t; p.shoves++; this.emit("hit", { id: q.id, by: p.id, x: q.x, y: q.y, power: k }); }
  /** Start charging at q. How long depends on the plan and on how many are bunched up in front. */
  push(p, q) { if (p.cd > 0 || p.charge > 0 || p.hop > 0 || !q) return; const d = p.brain.dial, crowd = this.foes(p).filter((o) => this.free(o) && dist(o, q) < 1.6).length; p.aim = q; p.charge = 1e-3; p.want = clamp(0.25 + 0.22 * crowd + 0.12 * d.patience + 0.08 * d.aggression + p.rng.range(0, 0.4), 0.2, FULL); this.emit("charge", { id: p.id }); }
  /** Jump a shove that is about to go off. Timing is the skill: too early and you land before it hits. */
  dodge(p) {
    if (p.hopCd > 0 || p.hop > 0 || p.stun > 0) return; const d = p.brain.dial;
    for (const o of this.foes(p)) { if (o.charge <= 0 || o.aim === undefined || !this.free(o)) continue; const reach = 1.0 + 0.75 * clamp(o.want / FULL, 0.15, 1), dd = dist(p, o); if (dd > reach + PR + 0.3) continue; const left = o.want - o.charge, lead = p.perfect ? 0.18 : 0.18 + p.rng.range(-0.3, 0.3) * (1 - 0.1 * d.patience); if (left < Math.max(0.03, lead)) { if (p.rng.next() < (p.perfect ? 1 : 0.6 + 0.08 * d.patience)) { p.hop = HOP; p.hopCd = 1.6; this.emit("hop", { id: p.id }); } else p.hopCd = 0.4; return; } }
  }
  think(p) {
    p.mx = p.my = 0; if (p.stun > 0 || !this.free(p)) return; this.dodge(p); if (p.hop > 0) return;
    const d = p.brain.dial, H = this.hill, foes = this.foes(p), r = dist(p, H), onTop = r < TOP, king = this.king, top = foes.filter((q) => this.up(q)), m = this.movesIn(), best = Math.max(1, ...this.players.map((q) => q.score)), place = 1 + foes.filter((q) => q.score > p.score + 0.05).length;
    const t = p.brain.pickTarget(foes.filter((q) => this.free(q)).map((q) => ({ p: q, d: dist(p, q) * (q === p.by ? Math.exp(-0.35 * d.grudges) : 1) * (q === king ? 0.75 : 1), lead: q.score / best, power: 0.5 })), 3)?.p, dt = t ? dist(p, t) : 99; p.target = t;
    const act = this.decide(p, {
      climb: onTop ? 0 : 0.52 + 0.06 * this.mult() - 0.04 * top.length, hold: onTop ? 0.8 : 0, shove: t ? 0.24 + 0.4 * ramp(dt, 3.5, 1) * (p.cd <= 0.3 ? 1 : 0.4) + (p.charge > 0 ? 0.3 : 0) : 0, dethrone: king && king !== p ? 0.34 + 0.16 * (king.score / best) + 0.1 * ramp(r, 6, 2) : 0,
      move_early: this.next ? 0.9 * ramp(m, 6, 1.5) * (king === p ? 0.5 : 1) + 0.1 : 0, lurk: (0.24 + 0.06 * top.length + (p.cd > 0.8 ? 0.1 : 0)) * (top.length < 2 && p.cd <= 0.3 ? 0.5 : 1),
    }, { my_place: place, crowd_on_top: top.length, hill_distance: r, hill_moves_in: m, time_left: this.left, my_crown_time: p.score });
    const close = foes.filter((q) => this.free(q) && dist(p, q) < 1.6).sort((a, b) => (b === king) - (a === king) || dist(p, a) - dist(p, b))[0];
    switch (act) {
      case "climb": this.go(p, H.x, H.y, 0.3); if (close && (this.up(close) || dist(close, H) < r) && p.rng.next() < 0.45) this.push(p, close); break;
      case "hold": this.go(p, H.x, H.y, 0.5); if (close && p.rng.next() < 0.5) this.push(p, close); break;
      case "shove": case "dethrone": { const q = act === "shove" ? t : king; if (!q) break; p.target = q; const n = norm(q.x - H.x, q.y - H.y), inside = this.up(q) ? 0.5 : 0; this.go(p, q.x - n.x * inside, q.y - n.y * inside, 0.2); if (dist(p, q) < 2.2) this.push(p, q); break; }
      case "move_early": if (this.next) this.go(p, this.next.x, this.next.y, 0.5); if (close && p.rng.next() < 0.2) this.push(p, close); break;
      case "lurk": { const a = Math.atan2(p.y - H.y, p.x - H.x) + 0.25 * Math.sin(p.phase * 2.4), n = { x: Math.cos(a), y: Math.sin(a) }, w = BASE + 0.5 + 0.6 * ((p.phase % 3) - 1); /* each lurker its own spot */ this.go(p, clamp(H.x + n.x * w, -this.R, this.R), clamp(H.y + n.y * w, -this.R, this.R), 0.8); if (close && p.rng.next() < 0.12 + 0.05 * d.aggression) this.push(p, close); break; }
    }
  }
  ranking() { return [...this.players].sort((a, b) => b.score - a.score || b.shoves - a.shoves || a.phase - b.phase).map((p) => p.id); }
  tied(a, b) { return Math.abs(a.score - b.score) < 0.05; }
  status(p) { return { out: false, value: p.score.toFixed(1), unit: "pts", intent: p.off > 0 ? "climbing back on" : p.fly ? "flying" : p.stun > 0 ? "tumbling" : p.hop > 0 ? "jumping" : p.charge > 0 ? "charging a shove" : this.label(p, ["shove"]) }; }
  clock() { return Math.max(0, this.left); }
  clockLabel() { return this.mult() > 1 ? `Crown time x${this.mult()}` : "Time left"; }
}
const at = (p, x, y) => Object.assign(p, { x, y, vx: 0, vy: 0, cd: 0 });
export const demo = [
  { caption: "Stand on top to wear the crown. Only the crown scores", secs: 3.8, players: [actor(0, "climber", "climb"), actor(1, "brute", "idle")], prep: (s) => { at(s.all[0], -5, 1); at(s.all[1], 5.2, 2); } },
  { caption: "Shove the king off the top", secs: 4, players: [actor(1, "climber", "idle"), actor(0, "brute", "dethrone")], prep: (s) => { at(s.all[0], 0.2, 0); at(s.all[1], -4.4, 0.6); } },
  { caption: "Charge a shove. The longer, the harder and wider", secs: 4.2, players: [actor(0, "brute", "idle"), actor(1, "climber", "idle"), actor(2, "climber", "idle")], prep: (s) => { at(s.all[0], -2.2, 0); at(s.all[1], 0, 0.45); at(s.all[2], 0.1, -0.5); s.think = (p) => { p.mx = p.my = 0; if (p !== s.all[0]) return; if (!p.did) { p.did = true; p.aim = s.all[1]; p.charge = 1e-3; p.want = 1.2; } if (p.charge > 0) p.mx = 1; }; } },
  { caption: "Jump just as it goes off, and the shove misses", secs: 3.6, players: [actor(3, "brute", "idle"), actor(4, "climber", "idle")], prep: (s) => { at(s.all[0], -1.2, 0); at(s.all[1], 0, 0); s.all[1].perfect = true; s.all[1].hopCd = 0; s.think = (p) => { p.mx = p.my = 0; if (p === s.all[1]) { s.dodge(p); return; } if (!p.did) { p.did = true; p.aim = s.all[1]; p.charge = 1e-3; p.want = 0.9; } }; } },
  { caption: "The hill moves. A ring shows where it goes next", secs: 4.6, players: [actor(0, "springer", (t) => (t > 0.8 ? "move_early" : "idle")), actor(2, "brute", "hold")], prep: (s) => { at(s.all[0], 1.4, 3.4); at(s.all[1], -0.2, 0); s.hill = { x: -2.4, y: 0 }; at(s.all[1], -2.4, 0); }, during: (s) => { if (!s.next && !s.leg && s.t > 0.5) { s.next = { x: 3.2, y: 0.6 }; s.emit("nexthill", s.next); } if (s.next && s.t > 2.6) { s.hill = s.next; s.next = null; s.leg = 1; s.king = null; s.emit("hill", { ...s.hill }); s.all[0].force = "climb"; s.all[1].force = "idle"; } } },
];
