// Bead Snakes: eat, grow, and don't crash. Simultaneous moves on a grid whose edge folds in.
import { DT, clamp, ramp } from "../engine/core.js";
import { Sim, actor } from "../engine/arena.js";

export const manifest = {
  id: "snake", name: "Bead Snakes", teams: false, min: 2, max: 10,
  goal: "Be the longest snake when time runs out.",
  rules: ["Eat beads to grow.", "Hit a wall or a body and you fall apart. You start again small.", "Two heads meet: the longer snake lives.", "The edge folds in. Gold beads land in the middle near the end."],
  classes: [
    { id: "viper", name: "Viper", desc: "Dashes two squares at once. Each dash costs a bead.", start: 4 },
    { id: "python", name: "Python", desc: "Starts longer. Can't turn twice in a row.", start: 13 },
    { id: "ghost", name: "Ghost", desc: "Slips through one body in each life.", start: 4 },
    { id: "magnet", name: "Magnet", desc: "Pulls in beads from a square away, but starts tiny.", start: 2 },
  ],
  dials: {
    greed: { desc: "goes for beads even in tight or crowded spots", up: ["greed", "eat", "hungry", "food", "beads", "grow"], down: ["ignore food", "not hungry", "stay small"] },
    aggression: { desc: "tries to make others crash", up: ["aggress", "attack", "kill", "cut off", "trap", "hunt", "fight"], down: ["peaceful", "leave them alone", "avoid", "passive"] },
    caution: { desc: "keeps open space around it and stays clear of other heads", up: ["careful", "cautious", "safe", "surviv", "don't crash", "space"], down: ["reckless", "risk", "yolo", "brave"] },
    patience: { desc: "coils up and waits instead of racing around", up: ["patien", "wait", "coil", "calm", "slow"], down: ["rush", "impatient", "fast", "hurry"] },
  },
  actions: {
    eat: { label: "eat", desc: "go for the best bead in reach", dials: { greed: 1 }, words: ["eat", "food", "bead", "grow", "crumbs"] },
    gold: { label: "go for gold", desc: "head for the middle and the gold beads", dials: { greed: 0.8, caution: -0.4 }, words: ["gold", "middle", "center", "centre"] },
    cut_off: { label: "cut off", desc: "get in front of the target so it crashes into me", dials: { aggression: 1, caution: -0.3 }, words: ["cut off", "cut them off", "attack", "kill", "trap", "block", "hunt", "in front of"] },
    coil: { label: "coil up", desc: "circle after my own tail, safe and tight", dials: { patience: 1, caution: 0.4 }, words: ["coil", "circle", "curl", "spin", "chase my tail"] },
    open_space: { label: "find space", desc: "go where the most room is", dials: { caution: 1 }, words: ["space", "room", "away from everyone", "open", "alone", "run away"] },
    hug_wall: { label: "hug the wall", desc: "run along walls and bodies", dials: { patience: 0.4, greed: -0.3 }, words: ["wall", "edge", "border", "side"] },
  },
  readings: {
    my_length: { desc: "my length in beads", lo: 0, hi: 50, mid: 12, high: true, words: ["long", "length", "big", "small", "short"], lowWords: ["small", "short"] },
    my_place: { desc: "my place by length, 1 is longest", lo: 1, hi: 10, mid: 1, words: ["longest", "first", "winning", "in the lead", "last", "losing"], highWords: ["last", "losing"] },
    space: { desc: "free squares I can reach, up to 100", lo: 0, hi: 100, mid: 30, words: ["space", "room", "trapped", "tight"] },
    target_distance: { desc: "squares to my target's head", lo: 0, hi: 40, mid: 6, words: ["close", "near", "next to"] },
    time_left: { desc: "seconds left", lo: 0, hi: 80, mid: 20, words: ["seconds", "end", "last", "late", "final"], lowWords: ["end", "last", "late", "final"] },
  },
  ideas: ["Eat everything, worry later.", "Coil up safely once I'm the longest.", "Cut off Red every chance you get.", "Stay near the wall until the gold shows up.", "Never go near another snake's head."],
};
const SECS = 80, PACE = 10, DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
export function create(o) { return new Snakes(o); }

class Snakes extends Sim {
  constructor(o) {
    super(manifest, o, o.players); const n = Math.max(3, this.n); this.W = this.map.W || 14 + Math.round(n * 1.6); this.H = this.map.H || 10 + Math.round(n * 0.9); this.left = SECS; this.margin = 0; this.folds = Math.floor((this.H - 7) / 2); this.food = []; this.beat = 0; this.occ = new Int16Array(this.W * this.H);
    for (const p of this.all) Object.assign(p, { body: [], dir: 0, grow: 0, kills: 0, best: 0, back: 0, alive: false, dashCd: 2, ghost: false, turned: false });
    if (!this.demo) { const q = this.rng.shuffle([...this.all]); q.forEach((p, k) => { const cols = Math.ceil(Math.sqrt((q.length * this.W) / this.H)), rows = Math.ceil(q.length / cols), gx = k % cols, gy = Math.floor(k / cols); this.place(p, Math.round(((gx + 0.5) / cols) * this.W), clamp(Math.round(((gy + 0.5) / rows) * this.H), 1, this.H - 2), (k + gy) % 2 ? 2 : 0); }); while (this.food.length < this.want()) this.sow(); }
  }
  want() { return 3 + Math.round(this.n * 1.1); }
  inside(x, y, m = this.margin) { return x >= m && y >= m && x < this.W - m && y < this.H - m; }
  place(p, x, y, dir, len = p.c.start) { p.body = [{ x, y }]; p.prev = [{ x, y }]; p.dir = dir; p.grow = len - 1; p.alive = true; p.ghost = p.c.id === "ghost"; p.back = 0; p.dead = null; p.x = x; p.y = y; }
  /** How many moves until each square is free again. */
  fill() { this.occ.fill(0); for (const p of this.all) if (p.alive) p.body.forEach((c, k) => { const i = c.y * this.W + c.x; this.occ[i] = Math.max(this.occ[i], p.body.length - k + p.grow); }); }
  sow(x, y, v = 1) { if (x === undefined) { this.fill(); for (let k = 0; k < 60; k++) { x = this.margin + this.rng.int(this.W - 2 * this.margin); y = this.margin + this.rng.int(this.H - 2 * this.margin); if (!this.occ[y * this.W + x] && !this.food.some((f) => f.x === x && f.y === y)) break; x = undefined; } if (x === undefined) return; } if (!this.food.some((f) => f.x === x && f.y === y)) this.food.push({ x, y, v, id: ++this.beat }); }
  len(p) { return p.alive ? p.body.length + p.grow : 0; }
  foldIn() { return this.margin >= this.folds ? 99 : 18 + (this.margin * 46) / Math.max(1, this.folds) - (SECS - this.left); }
  step() {
    if (this.over) return; this.t += DT; this.tick++; if (this.closing()) return;
    if (!this.demo) {
      const was = this.left; this.left -= DT; const f = this.foldIn(); this.warn = f < 3; if (this.warn && !this.told) { this.told = true; this.emit("warn", { text: "The edge is folding in" }); }
      if (f <= 0) { this.margin++; this.told = this.warn = false; this.emit("fold", {}); this.food = this.food.filter((q) => this.inside(q.x, q.y)); for (const p of this.all) if (p.alive) { if (!this.inside(p.body[0].x, p.body[0].y)) this.crash(p, null); else { const k = p.body.findIndex((c) => !this.inside(c.x, c.y)); if (k > 0) p.body.length = k; } } }
      for (const at of [26, 18, 10]) if (was > at && this.left <= at) { const x = Math.floor(this.W / 2) + this.rng.int(3) - 1, y = Math.floor(this.H / 2) + this.rng.int(3) - 1; this.food = this.food.filter((q) => q.x !== x || q.y !== y); this.sow(x, y, 4); this.emit("gold", { x, y, text: "Gold bead! Worth four" }); }
      if (this.left <= 0) { const w = this.all.find((p) => p.id === this.ranking()[0]); return this.finish(3, `${w.name} is the longest snake`, { id: w.id }); }
      for (const p of this.all) if (!p.alive && (p.back -= DT) <= 0 && this.left > 8) this.hatch(p);
    }
    if (this.tick % PACE) return; const go = this.rota().filter((p) => p.alive); this.fill(); for (const p of go) this.think(p); this.advance(go); const dash = go.filter((p) => p.alive && p.dash && this.len(p) > 3); for (const p of dash) { p.dash = false; p.dashCd = 2.2; if (p.grow > 0) p.grow--; else p.body.pop(); this.emit("dash", { id: p.id }); } if (dash.length) { this.fill(); for (const p of dash) this.think(p, true); this.advance(dash, true); }
    while (!this.demo && this.food.filter((f) => f.v === 1).length < this.want()) { const k = this.food.length; this.sow(); if (this.food.length === k) break; }
  }
  hatch(p) { this.fill(); let best = null, top = 1; for (let k = 0; k < 24; k++) { const x = this.margin + 1 + p.rng.int(Math.max(1, this.W - 2 * this.margin - 2)), y = this.margin + 1 + p.rng.int(Math.max(1, this.H - 2 * this.margin - 2)); if (this.occ[y * this.W + x]) continue; let room = 99; for (const q of this.all) if (q.alive) for (const c of q.body) room = Math.min(room, Math.abs(c.x - x) + Math.abs(c.y - y)); if (room > top) { top = room; best = { x, y }; } } if (best) { this.place(p, best.x, best.y, best.x < this.W / 2 ? 0 : 2, Math.max(3, p.c.start - 1)); this.emit("hatch", { id: p.id, ...best }); } else p.back = 0.5; }
  advance(list, extra) {
    const heads = list.map((p) => ({ p, x: p.body[0].x + DX[p.dir], y: p.body[0].y + DY[p.dir] })); for (const p of list) { p.prev = p.body.map((c) => ({ ...c })); if (p.grow > 0) p.grow--; else p.body.pop(); }
    const dead = []; for (const h of heads) { const { p } = h; if (!this.inside(h.x, h.y)) { dead.push([p, null]); continue; } let hit = null; for (const q of this.all) if (q.alive && q.body.some((c) => c.x === h.x && c.y === h.y)) hit = q; if (hit) { if (p.ghost) { p.ghost = false; this.emit("ghost", { id: p.id, x: h.x, y: h.y }); } else { dead.push([p, hit]); continue; } } for (const o of heads) if (o !== h && o.x === h.x && o.y === h.y && this.len(o.p) >= this.len(p)) { dead.push([p, o.p]); break; } }
    for (const h of heads) if (!dead.some(([p]) => p === h.p)) { h.p.body.unshift({ x: h.x, y: h.y }); h.p.x = h.x; h.p.y = h.y; const r = h.p.c.id === "magnet" ? 1 : 0; this.food = this.food.filter((f) => { if (Math.abs(f.x - h.x) + Math.abs(f.y - h.y) > r) return true; h.p.grow += f.v; this.emit("eat", { id: h.p.id, x: f.x, y: f.y, v: f.v }); return false; }); h.p.best = Math.max(h.p.best, this.len(h.p)); }
    for (const [p, by] of dead) this.crash(p, by);
  }
  crash(p, by) { if (!p.alive) return; const cells = p.body; p.alive = false; p.back = 2.5; p.grow = 0; p.dead = cells; if (by && by !== p) by.kills++; this.emit("crash", { id: p.id, x: p.x, y: p.y, cells, text: by && by !== p ? `${p.name} crashes into ${by.name}` : by ? `${p.name} bites its own tail` : `${p.name} hits the wall` }); p.body = []; cells.forEach((c, k) => { if (k % 2 === 0 && this.inside(c.x, c.y)) this.sow(c.x, c.y); }); }
  /** Distances from a square, counting bodies that will have moved by the time we get there. */
  flood(x, y, cap = 400) { const { W, H } = this, D = new Int16Array(W * H).fill(-1), q = [y * W + x], m = this.margin + (this.warn ? 1 : 0); D[q[0]] = 1; let k = 0; for (; k < q.length && k < cap; k++) { const c = q[k], cx = c % W, cy = (c / W) | 0; for (let d = 0; d < 4; d++) { const nx = cx + DX[d], ny = cy + DY[d], i = ny * W + nx; if (!this.inside(nx, ny, m) || D[i] >= 0 || this.occ[i] > D[c]) continue; D[i] = D[c] + 1; q.push(i); } } return { D, area: k }; }
  think(p, second) {
    const { W } = this, d = p.brain.dial, h = p.body[0], foes = this.all.filter((q) => q !== p && q.alive), me = this.len(p), mid = { x: Math.floor(W / 2), y: Math.floor(this.H / 2) }, opts = [];
    for (const turn of [0, 1, 3]) { const dir = (p.dir + turn) % 4, x = h.x + DX[dir], y = h.y + DY[dir], i = y * W + x; if (!this.inside(x, y)) continue; if (turn && p.c.id === "python" && p.turned && this.inside(h.x + DX[p.dir], h.y + DY[p.dir]) && this.occ[(h.y + DY[p.dir]) * W + h.x + DX[p.dir]] <= 1) continue; const busy = this.occ[i] > 1; if (busy && !(p.ghost && opts.length === 0 && turn === 3)) continue; const f = this.flood(x, y); let risk = 0; for (const q of foes) if (Math.abs(q.body[0].x - x) + Math.abs(q.body[0].y - y) === 1 && this.len(q) >= me) risk++; opts.push({ dir, x, y, turn, ...f, risk, busy, edge: !this.inside(x, y, this.margin + (this.warn ? 1 : 0)) }); }
    if (!opts.length) { for (const turn of [0, 1, 3]) { const dir = (p.dir + turn) % 4, x = h.x + DX[dir], y = h.y + DY[dir]; if (p.ghost && this.inside(x, y)) { p.dir = dir; return; } } return; }
    const room = Math.max(...opts.map((o) => o.area)), best = Math.max(1, ...this.players.map((q) => this.len(q))), place = 1 + foes.filter((q) => this.len(q) > me).length, reach = (o, x, y) => { const v = o.D[y * W + x]; return v < 0 ? 99 : v; };
    let snack = null, sv = -1; for (const f of this.food) { const dd = Math.min(...opts.map((o) => reach(o, f.x, f.y))); if (dd > 90) continue; const rush = foes.filter((q) => Math.abs(q.body[0].x - f.x) + Math.abs(q.body[0].y - f.y) < dd).length, v = (f.v * (1 - 0.18 * rush * (1 - 0.2 * d.greed))) / (dd + 2); if (v > sv) { sv = v; snack = { ...f, dd }; } }
    const t = p.brain.pickTarget(foes.map((q) => ({ p: q, d: Math.abs(q.body[0].x - h.x) + Math.abs(q.body[0].y - h.y), lead: this.len(q) / best, power: this.len(q) / best })), 6)?.p, td = t ? Math.abs(t.body[0].x - h.x) + Math.abs(t.body[0].y - h.y) : 40, gold = this.food.find((f) => f.v > 1); p.target = t;
    const act = second ? p.intent : this.decide(p, {
      eat: snack ? 0.46 + 0.25 * ramp(snack.dd, 9, 1) : 0, gold: gold ? 0.72 : this.left < 32 ? 0.3 : 0.1, cut_off: t ? 0.16 + 0.36 * ramp(td, 9, 2) * (me >= this.len(t) ? 1 : 0.6) : 0,
      coil: me > 5 ? 0.25 + 0.2 * (place === 1 ? ramp(this.left, 30, 5) : 0) : 0, open_space: 0.16 + 0.6 * ramp(room, 45, 12), hug_wall: 0.14,
    }, { my_length: me, my_place: place, space: Math.min(100, room), target_distance: td, time_left: this.left });
    let pick = opts[0], top = -1e9; const tail = p.body[p.body.length - 1], lead = t && [4, 3, 2, 1].map((k) => ({ x: t.body[0].x + DX[t.dir] * k, y: t.body[0].y + DY[t.dir] * k })).find((c) => this.inside(c.x, c.y));
    for (const o of opts) {
      let s = p.rng.next() * 0.15 + (o.turn ? 0 : 0.12), to = (x, y) => -0.8 * Math.min(40, reach(o, x, y));
      if (act === "eat" && snack) s += to(snack.x, snack.y); else if (act === "gold") s += gold ? to(gold.x, gold.y) : to(mid.x, mid.y); else if (act === "cut_off" && lead) s += to(lead.x, lead.y); else if (act === "coil") s += to(tail.x, tail.y) * (p.body.length > 3 ? 1 : 0); else if (act === "open_space") { let near = 0; for (const q of foes) near += ramp(Math.abs(q.body[0].x - o.x) + Math.abs(q.body[0].y - o.y), 7, 1); s += o.area * 0.05 - near * 1.5 - 0.12 * (Math.abs(o.x - mid.x) + Math.abs(o.y - mid.y)); } else if (act === "hug_wall") { let w = 0; for (let k = 0; k < 4; k++) { const x = o.x + DX[k], y = o.y + DY[k]; if (!this.inside(x, y) || this.occ[y * W + x] > 1) w++; } s += w * 1.6; }
      if (p.force === undefined) { if (o.area < Math.min(room, me + 4)) s -= 60 + (room - o.area); s -= o.risk * (6 + 2.5 * d.caution) * (o.risk ? 1 : 0); if (o.edge) s -= 25; if (o.busy) s -= 90; if (d.caution > 0) s += Math.min(60, o.area) * 0.01 * d.caution; }
      if (s > top) { top = s; pick = o; }
    }
    p.turned = pick.turn !== 0; p.dir = pick.dir; if (!second && p.c.id === "viper") { p.dashCd -= DT * PACE; const want = act === "cut_off" ? td < 6 : act === "gold" ? !!gold : act === "eat" && snack && snack.v > 1; p.dash = p.force === undefined && want && p.dashCd <= 0 && me > 5 && pick.area > me + 8 && !pick.turn; }
  }
  ranking() { return [...this.players].sort((a, b) => this.len(b) - this.len(a) || b.best - a.best || b.kills - a.kills || a.phase - b.phase).map((p) => p.id); }
  tied(a, b) { return this.len(a) === this.len(b) && a.best === b.best && a.kills === b.kills; }
  status(p) { return { out: !p.alive, value: `${this.len(p)}`, unit: "beads", intent: p.alive ? this.label(p, ["cut_off"]) : "in pieces" }; }
  clock() { return Math.max(0, this.left); }
  clockLabel() { return "Time left"; }
}
const lay = (s, p, x, y, dir, len) => { s.place(p, x, y, dir, len); p.body = Array.from({ length: len }, (_, k) => ({ x: x - DX[dir] * k, y: y - DY[dir] * k })); p.prev = p.body.map((c) => ({ ...c })); p.grow = 0; };
const D = { W: 16, H: 9 };
export const demo = [
  { caption: "Eat beads to grow", secs: 3.4, map: D, players: [actor(0, "magnet", "eat")], prep: (s) => { lay(s, s.all[0], 4, 4, 0, 4); for (const [x, y] of [[7, 4], [9, 6], [12, 6], [13, 3]]) s.sow(x, y); } },
  { caption: "Crash into a body and you fall apart", secs: 3.6, map: D, players: [actor(0, "viper", "idle"), actor(1, "python", "idle")], prep: (s) => { lay(s, s.all[0], 3, 5, 0, 4); lay(s, s.all[1], 9, 1, 1, 7); s.think = (p) => { if (p === s.all[1] && p.body[0].y >= 7) p.dir = 0; }; } },
  { caption: "Cut across in front of someone", secs: 3.4, map: D, players: [actor(2, "ghost", "idle"), actor(1, "viper", "idle")], prep: (s) => { lay(s, s.all[0], 5, 4, 0, 6); lay(s, s.all[1], 5, 6, 0, 8); s.think = (p) => { if (p === s.all[1]) { if (p.body[0].x === 9 && p.dir === 0) p.dir = 3; else if (p.body[0].y === 2 && p.dir === 3) p.dir = 0; } }; s.all[0].ghost = false; s.all[1].body = Array.from({ length: 8 }, (_, k) => ({ x: 8 - k, y: 6 })); s.all[1].prev = s.all[1].body.map((c) => ({ ...c })); } },
  { caption: "The edge folds in, and gold beads are worth four", secs: 3.8, map: D, players: [actor(3, "magnet", "gold")], prep: (s) => { lay(s, s.all[0], 3, 5, 0, 5); }, during: (s) => { if (!s.did && s.t > 0.5) { s.did = 1; s.sow(9, 4, 4); s.emit("gold", { x: 9, y: 4 }); s.warn = true; s.emit("warn", {}); } if (s.did === 1 && s.t > 2) { s.did = 2; s.warn = false; s.margin = 1; s.emit("fold", {}); } } },
];
