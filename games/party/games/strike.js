// Micro Strike: a dollhouse floor plan, foam darts, one life a round. Attackers plant a bomb at A or B; defenders stop them.
// Best of three. Team 0 attacks every round and team 1 defends, so everyone writes for one side. Fights go to whoever sees first, plus a reaction delay.
import { DT, TAU, clamp, dist, ramp, angDiff } from "../engine/core.js";
import { TeamSim, actor, teamUp } from "../engine/arena.js";

export const manifest = {
  id: "strike", name: "Micro Strike", teams: true, min: 2, max: 10,
  goal: "Best of three rounds. Attackers plant the bomb and let it blow. Defenders stop them.",
  rules: ["One team attacks, the other defends, every round. Your phone says which you are.", "Best of three rounds.", "One dart and you're out until the next round.", "Attackers plant at A or B. The bomb blows 12 seconds later unless it's defused.", "Nobody planting after 20 seconds? Everyone can see the attackers."],
  classes: [{ id: "toy", name: "Toy", desc: "Every toy is the same. Only the plan differs.", speed: 2.6, range: 7.5, acc: 0.62, react: 0.3, cd: 0.65, kit: true }],
  dials: {
    aggression: { desc: "goes looking for fights instead of waiting for them", up: ["aggress", "attack", "push", "fight", "hunt", "rush", "kill"], down: ["passive", "careful", "hide", "avoid fights"] },
    patience: { desc: "holds an angle and lets the enemy come", up: ["patien", "wait", "hold", "camp", "slow"], down: ["fast", "hurry", "right away", "no waiting"] },
    teamwork: { desc: "sticks with teammates and covers them", up: ["team", "together", "cover", "help", "stick with"], down: ["alone", "solo", "lone wolf", "lurk"] },
    stealth: { desc: "takes the quiet way round and avoids being seen", up: ["sneak", "quiet", "stealth", "flank", "lurk", "hidden"], down: ["loud", "straight", "direct", "obvious"] },
  },
  actions: {
    rusha: { label: "go A", desc: "on attack, storm site A; on defense, guard A", dials: { aggression: 0.5 }, words: ["site a", "rush a", "go a", "guard a", "a site", "to a"] },
    rushb: { label: "go B", desc: "on attack, storm site B; on defense, guard B", dials: { aggression: 0.5 }, words: ["site b", "rush b", "go b", "guard b", "b site", "to b"] },
    hold: { label: "hold an angle", desc: "stand still and watch a doorway", dials: { patience: 1, aggression: -0.5 }, words: ["hold", "angle", "camp", "watch", "doorway", "wait"] },
    peek: { label: "hunt", desc: "go and find an enemy and take the fight", dials: { aggression: 1, patience: -0.4 }, words: ["peek", "hunt", "fight", "find them", "chase"] },
    rotate: { label: "rotate", desc: "switch to the other site", dials: { teamwork: 0.4, stealth: 0.4 }, words: ["rotate", "switch", "other site", "flank"] },
    plant: { label: "plant", desc: "on attack, plant the bomb on a site", dials: {}, words: ["plant", "bomb"] },
    defuse: { label: "defuse", desc: "on defense, defuse a planted bomb", dials: {}, words: ["defuse", "disarm"] },
    cover: { label: "cover", desc: "stay by a teammate and watch their back", dials: { teamwork: 1 }, words: ["cover", "protect", "back up", "with my team", "help"] },
    save: { label: "hide", desc: "stay alive when the round looks lost", dials: { aggression: -1, stealth: 0.5 }, words: ["save", "hide", "survive", "stay alive", "run away"] },
  },
  readings: {
    alive_gap: { desc: "teammates alive minus enemies alive", lo: -4, hi: 4, mid: 0, high: true, words: ["outnumbered", "more of us", "alive", "numbers"], lowWords: ["outnumbered"] },
    time_left: { desc: "seconds left in the round", lo: 0, hi: 30, mid: 10, words: ["seconds", "end", "late", "last"], lowWords: ["end", "late", "last"] },
    fuse: { desc: "seconds before the bomb blows, 99 if it isn't planted", lo: 0, hi: 12, mid: 6, words: ["fuse", "planted", "blow", "explode"] },
    enemies_seen: { desc: "enemies I can see", lo: 0, hi: 5, mid: 1, high: true, words: ["see", "spotted", "in sight"] },
    score_gap: { desc: "rounds my team is ahead or behind by", lo: 0, hi: 3, mid: 1, high: true, words: ["behind", "ahead", "losing", "winning"] },
  },
  ideas: ["Rush A every round.", "Hold an angle and let them come to me.", "Stick with my team and cover whoever plants.", "Sneak round to B while they watch A.", "Defuse the bomb no matter what."],
};
// The two sides share the toy and the floor plan; each gets only the moves that make sense for it.
const pick = (keys, relabel = {}) => Object.fromEntries(keys.map((k) => [k, { ...manifest.actions[k], ...relabel[k] }]));
manifest.sides = [
  { key: "attack", classes: manifest.classes, dials: manifest.dials, name: "Attackers", color: "#ff9a7a", noun: "an attacker", role: "You're ATTACKING", job: "Plant the bomb at A or B and keep it safe until it blows.", goal: "Plant the bomb at A or B and let it blow, or tag every defender.",
    actions: pick(["rusha", "rushb", "hold", "peek", "rotate", "plant", "cover", "save"], { rusha: { label: "go A", desc: "storm site A" }, rushb: { label: "go B", desc: "storm site B" }, rotate: { desc: "switch to the other site" }, hold: { desc: "stand still and watch a doorway; after the plant, guard the bomb" } }),
    ideas: ["Rush A every round.", "Sneak round to B while they watch A.", "Stick with my team and cover whoever plants.", "Hold an angle by the bomb once it's planted.", "Go after Red first."] },
  { key: "defend", classes: manifest.classes, dials: manifest.dials, name: "Defenders", color: "#8fc4ff", noun: "a defender", role: "You're DEFENDING", job: "Stop the bomb: tag the attackers, or defuse it.", goal: "Stop the attackers: tag them all, run out their clock, or defuse the bomb.",
    actions: pick(["rusha", "rushb", "hold", "peek", "rotate", "defuse", "cover", "save"], { rusha: { label: "guard A", desc: "guard site A" }, rushb: { label: "guard B", desc: "guard site B" }, rotate: { desc: "go help at the other site" } }),
    ideas: ["Guard A and hold an angle.", "Hunt them down before they reach a site.", "Defuse the bomb no matter what.", "Stick with my team and cover whoever defuses.", "Guard B, then rotate if they go A."] },
];

export const ROUND = 30, FUSE = 12, PLANT = 2.5, DEFUSE = 5, PAUSE = 2.8, R = 0.3;
// The floor plan, in units at scale 1: walls are [x0, y0, x1, y1]. Attackers start on the left, defenders on the right.
const PLAN = {
  W: 11, D: 7,
  walls: [[-6, -2.6, -1, -1.6], [-6, 1.6, -1, 2.6], [1, -3.6, 3, -1.0], [1, 1.0, 3, 3.6], [-9, -0.8, -7.6, 0.8], [4.5, -1.2, 5.5, 1.2], [6.6, -5.9, 7.6, -4.9], [6.6, 4.9, 7.6, 5.9], [-1, -7, -0.3, -4.6], [-1, 4.6, -0.3, 7], [8.6, -2.6, 9.4, -1.8], [8.6, 1.8, 9.4, 2.6]],
  sites: [{ x: 6.4, y: -3.9, r: 1.9 }, { x: 6.4, y: 3.9, r: 1.9 }], atk: [-9.9, 0], def: [9.8, 0],
  // where to stand and what to watch, for each site: defenders' angles, then attackers' post-plant spots
  guard: [[[7.9, -2.0, 1.6, -5.4], [8.4, -5.5, 2.0, -5.0], [5.8, -1.6, 2.6, -0.4]], [[7.9, 2.0, 1.6, 5.4], [8.4, 5.5, 2.0, 5.0], [5.8, 1.6, 2.6, 0.4]]],
  lanes: [[-3.5, -4.6, 1.8, -4.2], [-3.5, 0, 4.0, 0], [-3.5, 4.6, 1.8, 4.2]], hide: [[-10.2, -6.2], [-10.2, 6.2], [10.2, -6.3], [10.2, 6.3]],
};
const CELL = 0.4;

export function create(o) { return new Strike(o); }

class Strike extends TeamSim {
  constructor(o) {
    const per = Math.max(2, Math.ceil(o.players.length / 2)); super(manifest, o, teamUp(o.players, per, o.seed || 1, "rifler", !o.demo)); this.per = per;
    const k = (this.k = per >= 4 ? 1.22 : 1), s = (v) => v * k; this.W = s(PLAN.W); this.D = s(PLAN.D); this.walls = PLAN.walls.map(([a, b, c, d]) => ({ x0: s(a), y0: s(b), x1: s(c), y1: s(d) })); this.sites = PLAN.sites.map((q, i) => ({ i, x: s(q.x), y: s(q.y), r: s(q.r) }));
    this.guard = PLAN.guard.map((g) => g.map((q) => q.map(s))); this.lanes = PLAN.lanes.map((q) => q.map(s)); this.hide = PLAN.hide.map((q) => q.map(s)); this.spawn = [PLAN.atk.map(s), PLAN.def.map(s)];
    this.gw = Math.ceil((2 * this.W) / CELL); this.gh = Math.ceil((2 * this.D) / CELL); this.free = new Uint8Array(this.gw * this.gh); for (let j = 0; j < this.gh; j++) for (let i = 0; i < this.gw; i++) { const x = -this.W + (i + 0.5) * CELL, y = -this.D + (j + 0.5) * CELL; this.free[j * this.gw + i] = Math.abs(x) < this.W - R && Math.abs(y) < this.D - R && !this.walls.some((w) => x > w.x0 - R && x < w.x1 + R && y > w.y0 - R && y < w.y1 + R) ? 1 : 0; }
    this.flows = new Map(); this.round = 0; this.atk = 0; /* team 0 attacks every round */ this.smokes = []; this.flashes = []; this.bomb = null; this.intel = [new Map(), new Map()]; this.pause = 0;
    for (const p of this.all) Object.assign(p, { tags: 0, plants: 0, defuses: 0, lived: 0 }); this.newRound();
  }
  worth(p) { return p.tags * 2 + p.plants * 2 + p.defuses * 3 + p.lived * 0.5; }
  // ----- the floor plan -----
  cell(x, y) { return clamp(Math.floor((y + this.D) / CELL), 0, this.gh - 1) * this.gw + clamp(Math.floor((x + this.W) / CELL), 0, this.gw - 1); }
  /** Steps from every cell to the goal cell, walking round the walls. */
  flow(x, y) {
    let g = this.cell(x, y); if (!this.free[g]) { let best = 1e9; for (let c = 0; c < this.free.length; c++) if (this.free[c]) { const d = Math.hypot((c % this.gw) - (g % this.gw), Math.floor(c / this.gw) - Math.floor(g / this.gw)); if (d < best) { best = d; g = c; } if (best <= 1) break; } }
    let f = this.flows.get(g); if (f) return f; if (this.flows.size > 80) this.flows.clear(); f = new Float32Array(this.free.length).fill(1e9); f[g] = 0; const q = [g]; const W = this.gw;
    for (let h = 0; h < q.length; h++) { const c = q[h], cx = c % W, cy = (c - cx) / W; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= this.gh) continue; const n = ny * W + nx; if (!this.free[n] || (dx && dy && (!this.free[cy * W + nx] || !this.free[ny * W + cx]))) continue; const v = f[c] + (dx && dy ? 1.414 : 1); if (v < f[n] - 1e-6) { f[n] = v; q.push(n); } } }
    this.flows.set(g, f); return f;
  }
  /** Does the line from a to b cross a wall (or a smoke, if `smoke`)? */
  blocked(ax, ay, bx, by, smoke = true, pad = 0) {
    for (const w of this.walls) { let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay; let hit = true; for (const [p, q] of [[-dx, ax - (w.x0 - pad)], [dx, w.x1 + pad - ax], [-dy, ay - (w.y0 - pad)], [dy, w.y1 + pad - ay]]) { if (Math.abs(p) < 1e-9) { if (q < 0) { hit = false; break; } } else { const r = q / p; if (p < 0) { if (r > t1) { hit = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { hit = false; break; } if (r < t1) t1 = r; } } } if (hit) return true; }
    if (smoke) for (const s of this.smokes) { const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9, u = clamp(((s.x - ax) * dx + (s.y - ay) * dy) / l2, 0, 1); if (Math.hypot(ax + dx * u - s.x, ay + dy * u - s.y) < s.r * ramp(s.t, 0, 0.6)) return true; }
    return false;
  }
  /** Walk towards (x, y) by the shortest way round the walls. */
  path(p, x, y, arrive = 0.3) { const d = Math.hypot(x - p.x, y - p.y); if (d < 0.08) { p.mx = p.my = 0; return d; } if (!this.blocked(p.x, p.y, x, y, false, R + 0.05)) { const k = Math.min(1, d / arrive); p.mx = ((x - p.x) / d) * k; p.my = ((y - p.y) / d) * k; return d; } const f = this.flow(x, y), c = this.cell(p.x, p.y), W = this.gw; let best = f[c], bx = 0, by = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const n = c + dy * W + dx; if ((dx || dy) && n >= 0 && n < f.length && f[n] < best) { best = f[n]; bx = dx; by = dy; } } if (!bx && !by) { p.mx = (x - p.x) / d; p.my = (y - p.y) / d; return d; } const tx = -this.W + ((c % W) + bx + 0.5) * CELL, ty = -this.D + (Math.floor(c / W) + by + 0.5) * CELL, l = Math.hypot(tx - p.x, ty - p.y) || 1; p.mx = (tx - p.x) / l; p.my = (ty - p.y) / l; return d; }
  pushOut(p) { for (const w of this.walls) { const cx = clamp(p.x, w.x0, w.x1), cy = clamp(p.y, w.y0, w.y1), dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy); if (d < R) { if (d < 1e-6) { p.x = p.x < (w.x0 + w.x1) / 2 ? w.x0 - R : w.x1 + R; } else { p.x = cx + (dx / d) * R; p.y = cy + (dy / d) * R; } } } p.x = clamp(p.x, -this.W + R, this.W - R); p.y = clamp(p.y, -this.D + R, this.D - R); }
  // ----- rounds -----
  side(p) { return p.team === this.atk ? "atk" : "def"; }
  newRound() {
    this.round++; this.left = ROUND; this.bomb = null; this.smokes = []; this.flashes = []; this.revealed = false; this.intel = [new Map(), new Map()]; this.pause = 0; this.ended = false;
    for (const s of [0, 1]) { const q = this.rng.shuffle(this.all.filter((p) => p.team === s)), [sx, sy] = this.spawn[s === this.atk ? 0 : 1], dir = s === this.atk ? 1 : -1; q.forEach((p, k) => Object.assign(p, { out: false, x: sx + dir * (k % 2) * 0.7, y: sy + ((k + 0.5) / q.length - 0.5) * Math.min(5, q.length * 1.1) * this.k, vx: 0, vy: 0, mx: 0, my: 0, a: dir > 0 ? 0 : Math.PI, look: dir > 0 ? 0 : Math.PI, aim: null, cd: 0, blind: 0, planting: 0, defusing: 0, smoke: p.c.kit ? 1 : 0, flash: p.c.kit ? 1 : 0, kitCd: 2, hx: null, still: 0, waited: 0, target: null, intent: null })); }
    const atk = this.all.filter((p) => p.team === this.atk), def = this.all.filter((p) => p.team !== this.atk), pref = (p) => Math.log(p.brain.mult.rusha / p.brain.mult.rushb);
    this.plan = atk.reduce((v, p) => v + pref(p), 0) + this.rng.bell() * 0.3 > 0 ? 0 : 1; [...def].sort((a, b) => pref(b) - pref(a) || a.phase - b.phase).forEach((p, k, l) => (p.site = Math.abs(pref(p)) > 0.25 ? (pref(p) > 0 ? 0 : 1) : k < l.length / 2 ? 0 : 1));
    if (!this.demo) this.emit("round", { round: this.round, atk: this.atk, text: this.round === 3 ? "One round each. This one decides it" : `Round ${this.round} of 3` });
  }
  endRound(win, why) { if (this.ended) return; this.ended = true; this.score[win]++; this.pause = PAUSE; for (const p of this.all) if (!p.out) p.lived++; this.emit("roundwin", { team: win, text: `${this.teamName(win)} win the round: ${why}` }); }
  alive(s) { return this.all.filter((p) => p.team === s && !p.out); }
  step() {
    if (this.over) return; this.t += DT; this.tick++; const end = this.closing(); if (this.over) return;
    if (this.pause > 0 && !this.demo) { if ((this.pause -= DT) <= 0) { if (Math.max(...this.score) >= 2 || this.round >= 3) this.bell(); else this.newRound(); } return; } if (end) return;
    if (!this.demo) { if (this.bomb) this.bomb.t -= DT; else this.left -= DT; }
    for (const s of this.smokes) s.t -= DT; this.smokes = this.smokes.filter((s) => s.t > -0.6); for (const f of this.flashes) if ((f.t -= DT) <= 0 && !f.done) this.pop(f); this.flashes = this.flashes.filter((f) => f.t > -0.5);
    if (!this.revealed && !this.demo && !this.bomb && ROUND - this.left >= 20 && !this.all.some((p) => p.planting > 0)) { this.revealed = true; this.emit("reveal", { text: "Nobody is planting. Everyone can see the attackers!" }); }
    const list = this.rota(); for (const p of list) if (!p.out) { this.sight(p); if (this.thinks(p)) this.think(p); }
    for (const p of list) if (!p.out) { p.cd -= DT; p.blind -= DT; p.kitCd -= DT; const slow = p.planting > 0 || p.defusing > 0 ? 0 : p.shooting ? 0.25 : 1; this.walk(p, p.c.speed * slow * (p.blind > 0 ? 0.6 : 1), 9); this.pushOut(p); const want = p.aimAt ?? (Math.hypot(p.vx, p.vy) > 0.4 ? Math.atan2(p.vy, p.vx) : p.watch ?? p.look); p.look += clamp(angDiff(p.look, want), -7 * DT, 7 * DT); p.a = p.look; this.fire(p); this.work(p); }
    this.separate(list.filter((p) => !p.out), R);
    if (this.demo) return;
    if (this.bomb && this.bomb.t <= 0) { this.emit("boom", { x: this.bomb.x, y: this.bomb.y, text: "The bomb goes off!" }); for (const p of this.all) if (!p.out && dist(p, this.bomb) < 2.2 * this.k) { p.out = true; this.emit("tag", { id: p.id, x: p.x, y: p.y }); } this.endRound(this.atk, "the bomb went off"); return; }
    if (!this.alive(this.atk).length && !this.bomb) { this.endRound(1 - this.atk, "no attackers left"); return; } if (!this.alive(1 - this.atk).length) { this.endRound(this.atk, "no defenders left"); return; } if (!this.bomb && this.left <= 0) this.endRound(1 - this.atk, "time ran out");
    if (this.bomb && !this.alive(1 - this.atk).length) this.endRound(this.atk, "no defenders left");
  }
  /** What p can see right now; seen enemies go into the team's shared picture. */
  sight(p) {
    const me = this.intel[p.team]; p.sees = []; if (p.blind > 0) return; const far = p.c.range + 2;
    for (const q of this.foes(p)) { const d = dist(p, q); if (d > far) continue; if (d > 1.5 && Math.abs(angDiff(p.look, Math.atan2(q.y - p.y, q.x - p.x))) > 1.1) continue; if (this.blocked(p.x, p.y, q.x, q.y)) continue; p.sees.push(q); me.set(q.id, { x: q.x, y: q.y, t: this.t, q }); }
    if (this.revealed && p.team !== this.atk) for (const q of this.alive(this.atk)) me.set(q.id, { x: q.x, y: q.y, t: this.t, q });
  }
  known(p, age = 4) { const r = []; for (const [, v] of this.intel[p.team]) if (!v.q.out && this.t - v.t < age) r.push(v); return r; }
  /** Fights: pick someone I can see, wait out my reaction, then throw a dart. */
  fire(p) {
    p.shooting = false; p.aimAt = null; if (p.blind > 0 || p.planting > 0 || p.defusing > 0) { p.aim = null; return; } const vis = p.sees.filter((q) => !q.out); if (!vis.length) { p.aim = null; return; }
    let q = p.aim && vis.find((v) => v.id === p.aim.id); if (!q) { q = vis.reduce((a, b) => (dist(p, b) < dist(p, a) ? b : a)); p.aim = { id: q.id, at: this.t + p.c.react * (1 + 0.25 * Math.abs(p.rng.bell())) * (Math.hypot(p.vx, p.vy) > 0.6 ? 1.2 : 1) * (Math.abs(angDiff(p.look, Math.atan2(q.y - p.y, q.x - p.x))) > 0.5 ? 1.35 : 1) }; }
    p.aimAt = Math.atan2(q.y - p.y, q.x - p.x); p.shooting = !p.run; if (this.t < p.aim.at || p.cd > 0) return;
    const d = dist(p, q), c = p.c, base = c.long ? c.acc * (d < 2.2 ? 0.75 : 1) : c.acc * (d < c.range * 0.4 ? 1 : ramp(d, c.range + 1.5, c.range * 0.4)), moving = Math.hypot(p.vx, p.vy) > 0.8 ? 0.6 : 1, dodge = Math.hypot(q.vx, q.vy) > 1.2 ? 0.85 : 1, hit = p.rng.next() < base * moving * dodge;
    p.cd = c.cd; const miss = hit ? 0 : (p.rng.next() < 0.5 ? 1 : -1) * p.rng.range(0.4, 0.9); this.emit("dart", { id: p.id, on: q.id, x: p.x, y: p.y, tx: q.x - Math.sin(p.aimAt) * miss, ty: q.y + Math.cos(p.aimAt) * miss, hit });
    if (hit) { q.out = true; p.tags++; q.planting = q.defusing = 0; this.emit("tag", { id: q.id, by: p.id, x: q.x, y: q.y, text: this.alive(q.team).length === 0 ? null : this.clutch(q.team) }); }
  }
  clutch(s) { const a = this.alive(this.atk).length, d = this.alive(1 - this.atk).length; return a === 1 && d === 1 ? "One against one!" : null; }
  /** Planting and defusing: stand still on the spot until it's done. */
  work(p) {
    if (p.planting > 0) { if (Math.hypot(p.vx, p.vy) > 0.5 || this.bomb) { p.planting = 0; return; } if ((p.planting += DT) >= PLANT) { p.planting = 0; p.plants++; const s = this.sites.reduce((a, b) => (dist(p, b) < dist(p, a) ? b : a)); this.bomb = { x: p.x, y: p.y, t: FUSE, site: s.i, by: p.id }; this.emit("plant", { id: p.id, x: p.x, y: p.y, text: `${p.name} plants the bomb at ${"AB"[s.i]}!` }); } }
    if (p.defusing > 0) { if (!this.bomb || dist(p, this.bomb) > 0.9 || Math.hypot(p.vx, p.vy) > 0.5) { p.defusing = 0; return; } if ((p.defusing += DT) >= DEFUSE) { p.defusing = 0; p.defuses++; this.emit("defuse", { id: p.id, x: p.x, y: p.y, text: `${p.name} defuses it!` }); const b = this.bomb; this.bomb = null; b.t = 99; this.endRound(1 - this.atk, "bomb defused"); } }
  }
  pop(f) { f.done = true; this.emit("flashpop", { x: f.x, y: f.y }); for (const q of this.all) if (!q.out && q.team !== f.team && dist(q, f) < 3.2 * this.k && !this.blocked(q.x, q.y, f.x, f.y, false) && Math.abs(angDiff(q.look, Math.atan2(f.y - q.y, f.x - q.x))) < 1.4) { q.blind = 1.7; q.aim = null; this.emit("blind", { id: q.id, x: q.x, y: q.y }); } }
  throwKit(p, kind, x, y) { p[kind]--; p.kitCd = 2.5; if (kind === "smoke") { const s = { x, y, r: 1.45 * this.k, t: 6.5, team: p.team }; this.smokes.push(s); this.emit("smoke", { id: p.id, x, y }); } else { this.flashes.push({ x, y, t: 0.5, team: p.team }); this.emit("flash", { id: p.id, x: p.x, y: p.y, tx: x, ty: y }); } }
  inSite(p) { return this.sites.find((s) => dist(p, s) < s.r) || null; }
  think(p) {
    const atk = p.team === this.atk, d = p.brain.dial, mates = this.mates(p), vis = p.sees.filter((q) => !q.out), intel = this.known(p), b = this.bomb, mine = this.alive(p.team).length, theirs = this.alive(1 - p.team).length;
    const at = (s, list) => list.filter((v) => Math.hypot(v.x - this.sites[s].x, v.y - this.sites[s].y) < this.sites[s].r + 3).length, plan = atk ? this.plan : p.site, other = 1 - plan, site = this.inSite(p), worker = mates.find((q) => q.planting > 0 || q.defusing > 0), near = (x, y) => Math.hypot(p.x - x, p.y - y);
    p.run = false; p.target = vis[0] || null; const late = ramp(ROUND - this.left, 8, 20);
    const sc = atk ? {
      rusha: b ? 0 : 0.34 + (plan === 0 ? 0.24 : 0) - 0.08 * at(0, intel) + 0.1 * late, rushb: b ? 0 : 0.34 + (plan === 1 ? 0.24 : 0) - 0.08 * at(1, intel) + 0.1 * late,
      hold: b ? 0.55 : 0.2 * (1 - late), peek: vis.length ? 0.42 : intel.length ? 0.28 : 0.12, rotate: b ? 0 : at(plan, intel) >= 2 && at(other, intel) === 0 ? 0.5 : 0.06,
      plant: b ? 0 : site ? 0.95 - 0.2 * vis.length : 0.12 + 0.25 * late, defuse: 0, cover: worker ? 0.55 : 0.12 * mates.length / Math.max(1, this.per - 1), save: mine - theirs <= -2 && !b ? 0.35 : 0.02,
    } : {
      rusha: b ? (b.site === 0 ? 0.45 : 0.05) : 0.32 + (p.site === 0 ? 0.24 : 0) + 0.16 * at(0, intel), rushb: b ? (b.site === 1 ? 0.45 : 0.05) : 0.32 + (p.site === 1 ? 0.24 : 0) + 0.16 * at(1, intel),
      hold: b ? 0.05 : 0.5, peek: vis.length ? 0.42 : intel.length ? 0.3 : 0.08, rotate: b ? (b.site !== p.site ? 0.5 : 0) : intel.length && at(other, intel) > at(plan, intel) ? 0.42 : 0.04,
      plant: 0, defuse: b ? 0.5 + 0.4 * ramp(b.t, 8, 5.5) - 0.12 * vis.length - 0.1 * (1 - ramp(b.t, 8, 5.5)) * intel.filter((v) => Math.hypot(v.x - b.x, v.y - b.y) < 4).length : 0, cover: worker ? 0.55 : 0.1, save: b && b.t < 3.2 && near(b.x, b.y) > 5 ? 0.6 : 0.02,
    };
    const act = this.decide(p, sc, { alive_gap: mine - theirs, time_left: Math.max(0, this.left), fuse: b ? b.t : 99, enemies_seen: vis.length, score_gap: Math.abs(this.score[0] - this.score[1]) });
    p.waited = act === "hold" ? p.waited + 0.1 : Math.max(0, p.waited - 0.05); p.watch = null; const stealthy = d.stealth > 0.5;
    const watchFrom = (g) => { p.hx = g; this.path(p, g[0], g[1]); p.watch = Math.atan2(g[3] - g[1], g[2] - g[0]); };
    const goSite = (s) => { const t = this.sites[s]; if (atk) { const lane = stealthy && p.x < -2 * this.k ? this.lanes[s ? 2 : 0] : null; if (lane && near(lane[0], lane[1]) > 1) this.path(p, lane[0], lane[1]); else this.path(p, t.x + (p.phase % 3 - 1) * 0.6, t.y + ((p.phase >> 1) % 2 ? 0.5 : -0.5)); } else watchFrom(this.guard[s][p.phase % this.guard[s].length]); };
    switch (act) {
      case "rusha": case "rushb": goSite(act === "rusha" ? 0 : 1); p.run = atk && d.aggression > 0.5; break;
      case "hold": if (atk) { if (b) { const a = Math.PI + (((p.phase % 5) - 2) * 0.45) * (b.site ? -1 : 1), r = 2.6 * this.k; let x = b.x + Math.cos(a) * r, y = b.y + Math.sin(a) * r; if (this.blocked(x, y, b.x, b.y, false)) { x = (x + b.x) / 2; y = (y + b.y) / 2; } this.path(p, x, y); p.watch = Math.atan2(b.y - y, b.x - x); } else { const l = this.lanes[p.phase % 3]; this.path(p, l[0], l[1]); p.watch = Math.atan2(l[3] - l[1], l[2] - l[0]); } } else watchFrom(this.guard[p.site][p.phase % this.guard[p.site].length]); break;
      case "peek": { const t = vis[0] || intel.reduce((a, v) => (!a || near(v.x, v.y) < near(a.x, a.y) ? v : a), null); if (t) { if (vis.length && d.aggression < 1) { p.mx = p.my = 0; } else this.path(p, t.x, t.y); } else goSite(plan); break; }
      case "rotate": if (atk) { this.plan = other; goSite(other); } else if (b) this.path(p, b.x, b.y); else { p.site = other; goSite(other); } break;
      case "plant": { const s = site || this.sites[plan]; if (site && !this.bomb && !mates.some((q) => q.planting > 0)) { p.mx = p.my = 0; if (Math.hypot(p.vx, p.vy) < 0.4 && !vis.length) p.planting = Math.max(p.planting, DT); } else this.path(p, s.x, s.y); break; }
      case "defuse": if (b) { if (near(b.x, b.y) < 0.75) { p.mx = p.my = 0; if (Math.hypot(p.vx, p.vy) < 0.4 && !mates.some((q) => q.defusing > 0)) p.defusing = Math.max(p.defusing, DT); } else this.path(p, b.x, b.y, 0.2); } break;
      case "cover": { const m = worker || mates.reduce((a, q) => (!a || dist(p, q) < dist(p, a) ? q : a), null); if (m) { this.path(p, m.x - Math.cos(m.look) * 1.1, m.y - Math.sin(m.look) * 1.1); p.watch = m.look + Math.PI * (p.phase % 2 ? 0.6 : -0.6); } else goSite(plan); break; }
      case "save": { const h = this.hide.filter((q) => !intel.some((v) => Math.hypot(v.x - q[0], v.y - q[1]) < 5)).reduce((a, q) => (!a || near(q[0], q[1]) < near(a[0], a[1]) ? q : a), null) || this.hide[0]; this.path(p, h[0], h[1]); break; }
    }
    if (p.c.kit && p.kitCd <= 0) { const t = vis[0] || intel.find((v) => near(v.x, v.y) < 6); if (t) { const dd = near(t.x, t.y); if (p.flash && dd < 6 && dd > 1.5 && (act === "peek" || act === "rusha" || act === "rushb" || act === "defuse")) this.throwKit(p, "flash", t.x, t.y); else if (p.smoke && dd > 3) this.throwKit(p, "smoke", p.x + (t.x - p.x) * 0.55, p.y + (t.y - p.y) * 0.55); } }
  }
  status(p) { return { out: p.out, value: String(p.tags), unit: p.tags === 1 ? "tag" : "tags", intent: p.out ? "out this round" : p.planting > 0 ? "planting" : p.defusing > 0 ? "defusing" : p.blind > 0 ? "flashed" : manifest.sides[p.team === this.atk ? 0 : 1].actions[p.intent]?.label || "" }; }
  clock() { return this.bomb ? Math.max(0, this.bomb.t) : Math.max(0, this.left); }
  teamName(s) { return manifest.sides[s].name; }
  clockLabel() { return this.bomb ? "Bomb planted" : this.pause > 0 ? `Round ${this.round} over` : `Round ${this.round} of 3`; }
}

const at = (p, x, y, a = 0) => Object.assign(p, { x, y, look: a, a });
export const demo = [
  { caption: "Attackers plant the bomb on a site", secs: 4.4, players: [actor(0, "entry", "plant", 0), actor(1, "rifler", "save", 1)], prep: (s) => { s.atk = 0; at(s.all[0], s.sites[0].x - 3.2, s.sites[0].y - 1.6); at(s.all[1], 10, 6.2, Math.PI); } },
  { caption: "Defenders defuse it before it blows", secs: 6.4, players: [actor(1, "rifler", "defuse", 1), actor(0, "entry", "save", 0)], prep: (s) => { s.atk = 0; s.bomb = { x: s.sites[1].x, y: s.sites[1].y, t: 9, site: 1, by: "d0" }; at(s.all[0], s.sites[1].x + 1.3, s.sites[1].y - 0.8, Math.PI); at(s.all[1], -10, -6, 0); } },
  { caption: "Hold an angle: whoever sees first throws first", secs: 3.6, players: [actor(2, "sniper", "hold", 1), actor(3, "entry", "rusha", 0)], prep: (s) => { s.atk = 0; for (const p of s.all) Object.assign(p, { smoke: 0, flash: 0 }); s.plan = 0; at(s.all[0], 7.9, -2.0, Math.atan2(-3.4, -6.3)); Object.assign(s.all[0], { site: 0, phase: 0 }); at(s.all[1], -0.7, -3.6, 0); } },
  { caption: "Everyone has one smoke a round. Nobody throws through it", secs: 3.0, players: [actor(4, "support", "rusha", 0), actor(5, "sniper", "hold", 1)], prep: (s) => { s.atk = 0; Object.assign(s.all[1], { smoke: 0, flash: 0 }); s.all[0].flash = 0; s.plan = 0; at(s.all[0], -0.7, -3.6, 0); at(s.all[1], 7.9, -2.0, Math.atan2(-3.4, -6.3)); Object.assign(s.all[1], { site: 0, phase: 0 }); Object.assign(s.all[0], { kitCd: 0.3 }); } },
];
