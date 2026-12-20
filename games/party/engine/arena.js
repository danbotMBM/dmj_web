// What most simulations share: setting up toys, deciding, walking, bumping, teams and their stand-in pegs.
import { RNG, DT, THINK_EVERY, clamp, dist, angDiff, rotate } from "./core.js";
import { Brain, validateSpec } from "./brain.js";

const PEGS = ["Peg", "Dowel", "Knot", "Twig", "Plank"];
export const classOf = (man, id) => man.classes.find((k) => k.id === id) || man.classes[0];

/** Two even teams. Seats without a team are dealt at random; wooden pegs fill the gaps. */
export function teamUp(players, per, seed, pegClass, fill = true) {
  const rng = new RNG(seed * 13 + 5), order = rng.shuffle(players.map((_, i) => i)), team = []; order.forEach((i, k) => (team[i] = players[i].team ?? k % 2));
  const all = players.map((p, i) => ({ ...p, team: team[i] }));
  if (fill) for (const s of [0, 1]) for (let k = 0; all.filter((p) => p.team === s).length < per; k++) all.push({ id: `peg${s}${k}`, name: PEGS[(s * 2 + k) % 5], color: "wood", hat: null, cls: pegClass, cpu: true, team: s });
  return all;
}

export class Sim {
  constructor(man, { seed = 1, demo = false, map = null }, toys) {
    Object.assign(this, { man, demo, map: map || {}, rng: new RNG(seed), t: 0, tick: 0, over: false, events: [], endAt: null });
    const phase = this.rng.shuffle(toys.map((_, i) => i));
    this.all = toys.map((p, i) => ({ ...p, i, phase: phase[i], c: classOf(man, p.cls), x: 0, y: 0, z: 0, vx: 0, vy: 0, mx: 0, my: 0, a: 0, stun: 0, out: false, intent: null, target: null, brain: new Brain(man, validateSpec(man, p.spec), new RNG(seed * 31 + i * 977 + 7)), rng: new RNG(seed * 53 + i * 383 + 9) }));
    this.players = this.all.filter((p) => !p.cpu); this.n = this.players.length;
  }
  emit(type, o = {}) { this.events.push({ type, ...o }); }
  thinks(p) { return (this.tick + p.phase) % THINK_EVERY === 0; }
  rota() { return rotate(this.all, this.tick); }
  foes(p) { return this.all.filter((q) => q !== p && !q.out && (p.team === undefined || q.team !== p.team)); }
  mates(p) { return this.all.filter((q) => q !== p && !q.out && q.team === p.team); }
  /** Pick an action (demo toys are told what to do) and remember it for the big screen. */
  decide(p, scores, readings, t = this.t) { return (p.intent = p.force !== undefined ? (typeof p.force === "function" ? p.force(this.t, this) : p.force) : p.brain.choose(scores, (k) => readings[k], t)); }
  finish(secs, text, o = {}) { if (this.endAt === null) { this.endAt = this.t + secs; this.emit("finish", { text, ...o }); } }
  /** True while the closing moment plays; ends the match when it's done. */
  closing() { if (this.endAt === null) return false; if (this.t > this.endAt) { this.over = true; this.emit("over"); } return true; }
  label(p, named = []) { const a = this.man.actions[p.intent]; return a ? a.label + (named.includes(p.intent) && p.target ? ` ${p.target.name}` : "") : ""; }

  /** Walk towards (mx, my), each 0..1. */
  walk(p, speed, grip = 8) { const l = Math.hypot(p.mx, p.my), k = p.stun > 0 ? 0 : speed / Math.max(1, l), g = Math.min(1, DT * (p.stun > 0 ? 3 : grip)); p.stun -= DT; p.vx += (p.mx * k - p.vx) * g; p.vy += (p.my * k - p.vy) * g; p.x += p.vx * DT; p.y += p.vy * DT; if (p.stun <= 0 && Math.hypot(p.vx, p.vy) > 0.35) p.a += angDiff(p.a, Math.atan2(p.vy, p.vx)) * Math.min(1, DT * 10); }
  go(p, x, y, arrive = 0.4) { const dx = x - p.x, dy = y - p.y, l = Math.hypot(dx, dy), k = Math.min(1, l / arrive); p.mx = l > 0.05 ? (dx / l) * k : 0; p.my = l > 0.05 ? (dy / l) * k : 0; return l; }
  /** Push overlapping toys apart; heavier ones move less. */
  separate(list, r, touch) { for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = list[i], b = list[j], d = dist(a, b); if (d >= r * 2 || d < 1e-6 || Math.abs(a.z - b.z) > 0.8) continue; const ma = a.c.mass || 1, mb = b.c.mass || 1, k = (r * 2 - d) / (ma + mb), nx = (b.x - a.x) / d, ny = (b.y - a.y) / d; a.x -= nx * k * mb; a.y -= ny * k * mb; b.x += nx * k * ma; b.y += ny * k * ma; touch?.(a, b, nx, ny); } }
  /** Bend a walking direction around round obstacles. */
  avoid(p, blocks, r = 0.4) { for (const b of blocks) { const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy), near = b.r + r + 0.75; if (d > near || d < 1e-6) continue; const nx = dx / d, ny = dy / d, into = p.mx * nx + p.my * ny; if (into <= 0) continue; const side = p.mx * -ny + p.my * nx >= 0 ? 1 : -1, k = clamp((near - d) / 0.75, 0, 1); p.mx += (-nx * into + -ny * side * into) * k; p.my += (-ny * into + nx * side * into) * k; } }
  blocked(p, blocks, r = 0.4) { for (const b of blocks) { const d = Math.hypot(p.x - b.x, p.y - b.y) || 1e-6, o = b.r + r - d; if (o > 0) { p.x += ((p.x - b.x) / d) * o; p.y += ((p.y - b.y) / d) * o; } } }
}

/** Adds what a team game must answer. The sim keeps `score` as [sun, moon]. */
export class TeamSim extends Sim {
  constructor(...a) { super(...a); this.score = [0, 0]; }
  teamName(s) { return s ? "Team Moon" : "Team Sun"; }
  get ahead() { return this.score[0] === this.score[1] ? -1 : this.score[0] > this.score[1] ? 0 : 1; }
  result() { return { winner: this.ahead, teams: [0, 1].map((s) => ({ name: this.teamName(s), score: this.score[s], ids: this.players.filter((p) => p.team === s).map((p) => p.id) })) }; }
  ranking() { const w = this.ahead; return [...this.players].sort((a, b) => (b.team === w) - (a.team === w) || this.worth(b) - this.worth(a) || a.phase - b.phase).map((p) => p.id); }
  tied() { return false; }
  behind(p) { return Math.max(0, this.score[1 - p.team] - this.score[p.team]); }
  lead(p) { return Math.max(0, this.score[p.team] - this.score[1 - p.team]); }
  bell() { this.finish(2.8, this.ahead < 0 ? "It's a draw" : `${this.teamName(this.ahead)} win!`); }
}

const CAST = [["Red", "cone"], ["Blue", "tophat"], ["Yellow", "propeller"], ["Green", "crown"], ["Pink", "party"], ["Orange", "viking"]];
/** A toy in a demo clip. `force` is an action, or a function of time. */
export const actor = (i, cls, force, team) => ({ id: "d" + i, name: CAST[i][0], color: CAST[i][0].toLowerCase(), hat: CAST[i][1], cls, force, team });
