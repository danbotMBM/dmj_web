// Tank Tactics — AI base: what every AI tank can sense and do.
//
// The temperament engine (temperament.js) builds on this. Every tank gets the
// same engine-fixed limits (decision rate, reaction delay, aim error, bank
// search), and emits the same per-tick input a human produces. The sim never
// knows which side is the AI.

import {
  T, TPS, rng, stepBullet, lineOfSight, circleHitsWalls, angleDiff,
  bulletsOut, minesOut,
} from "./sim.js";

export const AI_LIMITS = {
  decisionEvery: 6,           // ticks (10/s)
  reactionTicks: 12,          // 200 ms
  aimError: (4 * Math.PI) / 180,
  bankAngles: 64,
  traceTicks: 240,
  fireTolerance: (2.5 * Math.PI) / 180,
};

const CELL = 0.5;
const SQ2 = Math.SQRT2;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------------------------------------------------------------- nav grid
function buildGrid(map) {
  const cols = Math.round(map.W / CELL), rows = Math.round(map.H / CELL);
  const free = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = (c + 0.5) * CELL, y = (r + 0.5) * CELL;
    free[r * cols + c] = circleHitsWalls(map, x, y, T.tankBody + 0.04) ? 0 : 1;
  }
  return { cols, rows, free };
}
const cellOf = (g, x, y) => {
  const c = Math.max(0, Math.min(g.cols - 1, Math.floor(x / CELL)));
  const r = Math.max(0, Math.min(g.rows - 1, Math.floor(y / CELL)));
  return r * g.cols + c;
};
const centre = (g, i) => ({ x: ((i % g.cols) + 0.5) * CELL, y: (Math.floor(i / g.cols) + 0.5) * CELL });

const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, SQ2], [1, -1, SQ2], [-1, 1, SQ2], [-1, -1, SQ2]];

// Dijkstra from `from`. score(cellIdx, costInTiles) -> number; the reachable
// cell with the highest score wins, and Infinity stops early. Returns a path
// (list of points, excluding the start cell) or null.
function search(g, penalty, from, maxCost, score) {
  const n = g.cols * g.rows;
  const cost = new Float32Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  let start = cellOf(g, from.x, from.y);
  if (!g.free[start]) {
    // standing on a cell flagged as blocked (hugging a wall): start from the nearest free one
    let best = -1, bd = Infinity;
    for (let i = 0; i < n; i++) if (g.free[i]) { const d = dist(centre(g, i), from); if (d < bd) { bd = d; best = i; } }
    start = best;
  }
  const H = heapFor(n);
  H.len = 0;
  heapPush(H, 0, start);
  cost[start] = 0;
  const cols = g.cols, rows = g.rows, free = g.free;
  let bestIdx = -1, bestScore = -Infinity;
  while (H.len) {
    const cst = H.k[0], i = H.v[0];
    heapPop(H);
    if (cst > cost[i]) continue;
    const sc = score(i, cst * CELL);
    if (sc > bestScore) { bestScore = sc; bestIdx = i; }
    if (sc === Infinity) break;
    const c = i % cols, r = (i - c) / cols;
    for (let q = 0; q < 8; q++) {
      const dc = NBC[q], dr = NBR[q];
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const j = nr * cols + nc;
      if (!free[j]) continue;
      if (dc && dr && (!free[r * cols + nc] || !free[nr * cols + c])) continue; // no corner cutting
      const nc2 = cst + NBW[q] + penalty[j];
      if (nc2 * CELL > maxCost || nc2 >= cost[j]) continue;
      cost[j] = nc2; prev[j] = i;
      heapPush(H, nc2, j);
    }
  }
  if (bestIdx < 0 || bestScore === -Infinity) return null;
  const path = [];
  for (let i = bestIdx; i !== start && i >= 0; i = prev[i]) path.push(centre(g, i));
  return path.reverse();
}
const NBC = NB.map((x) => x[0]), NBR = NB.map((x) => x[1]), NBW = NB.map((x) => x[2]);

// Binary heap on flat typed arrays (keys as doubles, cell ids). Same
// comparisons and swaps as a plain [key, id] array heap, so the pop order,
// and every path, is identical; it just doesn't allocate per entry.
let HEAP = null;
function heapFor(n) {
  if (!HEAP || HEAP.k.length < n * 8) HEAP = { k: new Float64Array(n * 8), v: new Int32Array(n * 8), len: 0 };
  return HEAP;
}
function heapGrow(h) {
  const k = new Float64Array(h.k.length * 2), v = new Int32Array(h.v.length * 2);
  k.set(h.k); v.set(h.v); h.k = k; h.v = v;
}
function heapPush(h, key, val) {
  if (h.len === h.k.length) heapGrow(h);
  const K = h.k, V = h.v;
  let i = h.len++;
  K[i] = key; V[i] = val;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (K[p] <= K[i]) break;
    const tk = K[p]; K[p] = K[i]; K[i] = tk;
    const tv = V[p]; V[p] = V[i]; V[i] = tv;
    i = p;
  }
}
function heapPop(h) {
  const K = h.k, V = h.v;
  const last = --h.len;
  if (last > 0) {
    K[0] = K[last]; V[0] = V[last];
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < last && K[l] < K[m]) m = l;
      if (r < last && K[r] < K[m]) m = r;
      if (m === i) break;
      const tk = K[m]; K[m] = K[i]; K[i] = tk;
      const tv = V[m]; V[m] = V[i]; V[i] = tv;
      i = m;
    }
  }
}

// ---------------------------------------------------------------- skills
// Fire a phantom shell with the real bullet physics and see what it hits first.
// The mine a shell at (x, y) would set off, if any.
function mineAt(mines, x, y) {
  if (!mines) return null;
  for (const m of mines) if (Math.hypot(x - m.x, y - m.y) < T.bulletVsMine) return m;
  return null;
}

// A shell that reaches a mine stops there and sets it off: that counts as a
// hit if the target is in the blast, and as hitting myself if I am.
function traceShot(map, from, angle, target, selfPos, mines) {
  const cx = Math.cos(angle), cy = Math.sin(angle);
  const b = { x: from.x + cx * T.muzzle, y: from.y + cy * T.muzzle, vx: cx * T.bulletSpeed, vy: cy * T.bulletSpeed, bounces: T.bounces };
  if (!lineOfSight(map, from.x, from.y, b.x, b.y, T.bulletWall)) return null;
  const hitR = T.tankHit + T.bulletHit;
  for (let t = 1; t <= AI_LIMITS.traceTicks; t++) {
    if (!stepBullet(map, b)) return null;
    if (Math.hypot(b.x - target.x, b.y - target.y) < hitR - 0.15) return { ticks: t, bounced: b.bounces < T.bounces };
    if (Math.hypot(b.x - selfPos.x, b.y - selfPos.y) < hitR + 0.1) return null; // would hit myself
    const m = mineAt(mines, b.x, b.y);
    if (m) {
      if (dist(m, selfPos) < T.mineBlast + 0.2) return null;
      return dist(m, target) < T.mineBlast - 0.2 ? { ticks: t, bounced: b.bounces < T.bounces, mine: true } : null;
    }
  }
  return null;
}

function hidden(map, from, to) {
  // Hidden if the centre line and both shoulder lines are blocked.
  const dx = to.x - from.x, dy = to.y - from.y, d = Math.hypot(dx, dy) || 1;
  const px = (-dy / d) * T.tankBody, py = (dx / d) * T.tankBody;
  return !lineOfSight(map, from.x, from.y, to.x, to.y, T.bulletWall) &&
    !lineOfSight(map, from.x, from.y, to.x + px, to.y + py, T.bulletWall) &&
    !lineOfSight(map, from.x, from.y, to.x - px, to.y - py, T.bulletWall);
}

function octant(dx, dy) {
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return [0, 0];
  const o = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  const a = (o * Math.PI) / 4;
  return [Math.round(Math.cos(a)), Math.round(Math.sin(a))];
}

// ---------------------------------------------------------------- controller
// A subclass supplies decide(s), which sets this.intent every decision tick.
export class TankAI {
  constructor(me, seed) {
    this.me = me;
    this.rand = rng((seed ^ Math.imul(me + 1, 0x9e3779b9)) >>> 0);
    this.grid = null;
    this.hist = [];
    this.round = -1;
    // Debug tracing (debug.js reads it). Only records what decide() already
    // works out; it never evaluates anything extra, so it can't use up the
    // RNG or change a single decision.
    this.debug = false;
    this.trace = null;     // the last decision, explained
  }

  resetRound(s) {
    this.round = s.round;
    this.hist = [];
    this.intent = { move: null, aim: null, fire: false, mine: false };
    this.phase = null;
    this.trace = null;
    // what it has noticed this round
    this.seen = { enemyShots: 0, enemyLastShot: -Infinity, enemyMaxId: -1, myShots: 0, myLastShot: -Infinity, myMaxId: -1,
      lastSeen: -Infinity, lastSeenX: s.map.spawns[1 - this.me].x, lastSeenY: s.map.spawns[1 - this.me].y };
    if (!this.grid || this.grid.mapId !== s.map.id) { this.grid = buildGrid(s.map); this.grid.mapId = s.map.id; }
  }

  // What the AI is allowed to know: itself now, everything else 200 ms ago.
  snapshot(s) {
    const e = s.tanks[1 - this.me];
    return {
      tick: s.tick,
      enemy: { x: e.x, y: e.y, alive: e.alive, turret: e.turret },
      enemyBullets: bulletsOut(s, 1 - this.me),
      enemyHeat: e.heat, enemyOverheated: e.overheated, // shown on the tank, so it can be seen
      bullets: s.bullets.map((b) => ({ id: b.id, x: b.x, y: b.y, vx: b.vx, vy: b.vy, bounces: b.bounces, owner: b.owner })),
      mines: s.mines.map((m) => ({ x: m.x, y: m.y, owner: m.owner, age: m.age })),
    };
  }

  input(s) {
    if (s.round !== this.round) this.resetRound(s);
    this.hist.push(this.snapshot(s));
    if (this.hist.length > AI_LIMITS.reactionTicks * 3) this.hist.shift();
    this.notice(s);
    const self = s.tanks[this.me];
    if (!self.alive) return { mx: 0, my: 0, aim: self.turret, fire: false, mine: false };
    if (s.tick % AI_LIMITS.decisionEvery === 0) this.decide(s);
    return this.emit(s, self);
  }

  // Count shots as they show up: mine at once, theirs when they reach the (delayed) view.
  notice(s) {
    const n = this.seen, v = this.view();
    for (const b of s.bullets) if (b.owner === this.me && b.id > n.myMaxId) { n.myMaxId = b.id; n.myShots++; n.myLastShot = s.tick; }
    for (const b of v.bullets) if (b.owner !== this.me && b.id > n.enemyMaxId) { n.enemyMaxId = b.id; n.enemyShots++; n.enemyLastShot = v.tick; }
  }

  view() {
    const i = Math.max(0, this.hist.length - 1 - AI_LIMITS.reactionTicks);
    return this.hist[i];
  }

  // enemy velocity (tiles/tick) over the 200 ms before the view
  enemyVel() {
    const i = Math.max(0, this.hist.length - 1 - AI_LIMITS.reactionTicks);
    const j = Math.max(0, i - AI_LIMITS.reactionTicks);
    if (i === j) return { x: 0, y: 0 };
    const a = this.hist[j].enemy, b = this.hist[i].enemy;
    return { x: (b.x - a.x) / (i - j), y: (b.y - a.y) / (i - j) };
  }

  minePenalty(ctx) {
    const g = this.grid, p = new Float32Array(g.cols * g.rows);
    for (const m of ctx.v.mines) {
      // Every blast hurts me. My own mines only go off if shot or detonated, so they cost less.
      const R = T.mineBlast + 0.3, w = m.owner === this.me ? 5 : 12;
      for (let i = 0; i < p.length; i++) if (g.free[i] && dist(centre(g, i), m) < R) p[i] += w;
    }
    return p;
  }

  // Bullets (anyone's) predicted to pass through me within ~0.8 s.
  threats(ctx) {
    if (ctx.cache.threats) return ctx.cache.threats;
    const out = [];
    const R = T.tankHit + T.bulletHit + 0.15;
    for (const b0 of ctx.v.bullets) {
      const b = { ...b0 };
      for (let t = 1; t <= 48; t++) {
        if (!stepBullet(ctx.map, b)) break;
        if (Math.hypot(b.x - ctx.me.x, b.y - ctx.me.y) < R) { out.push({ b: b0, t }); break; }
      }
    }
    out.sort((a, b) => a.t - b.t);
    return (ctx.cache.threats = out);
  }

  bankSolution(ctx) {
    if ("bank" in ctx.cache) return ctx.cache.bank;
    let best = null;
    if (ctx.enemy.alive) {
      const n = AI_LIMITS.bankAngles;
      const off = this.rand() * ((2 * Math.PI) / n); // sample a different fan each time
      for (let k = 0; k < n; k++) {
        const ang = off + (k * 2 * Math.PI) / n;
        const r = traceShot(ctx.map, ctx.me, ang, ctx.enemy, ctx.me, ctx.v.mines);
        if (r && r.bounced && (!best || r.ticks < best.ticks)) best = { angle: ang, ticks: r.ticks };
      }
    }
    return (ctx.cache.bank = best);
  }

  aimWithError(angle) { return angle + (this.rand() * 2 - 1) * AI_LIMITS.aimError; }

  pathTo(ctx, point, stopWithin = 0.6, maxCost = 60) {
    const g = this.grid;
    return search(g, ctx.penalty, ctx.me, maxCost, (i) => {
      const d = dist(centre(g, i), point);
      return d < stopWithin ? Infinity : -d;
    });
  }

  coverPath(ctx) {
    if (hidden(ctx.map, ctx.enemy, ctx.me)) return [];
    const g = this.grid;
    // which cells are hidden from them, worked out once per decision
    const hid = (ctx.cache.hiddenCells ??= new Int8Array(g.cols * g.rows).fill(-1));
    return search(g, ctx.penalty, ctx.me, 25, (i, cost) => {
      if (hid[i] < 0) hid[i] = hidden(ctx.map, ctx.enemy, centre(g, i)) ? 1 : 0;
      return hid[i] ? Infinity : -1e6 - cost;
    }) || [];
  }

  exposedPath(ctx) {
    const g = this.grid;
    return search(g, ctx.penalty, ctx.me, 25, (i, cost) => {
      const c = centre(g, i);
      return lineOfSight(ctx.map, ctx.enemy.x, ctx.enemy.y, c.x, c.y, T.bulletWall) ? Infinity : -1e6 - cost;
    }) || [];
  }

  // ---- movement skills
  // Rush them, or (style flank_left/right, while far) swing round to their side.
  charge(ctx, style) {
    const { me, enemy } = ctx;
    let target = enemy;
    if (style !== "direct" && dist(me, enemy) > 5) {
      const d = dist(me, enemy) || 1;
      const ux = (enemy.x - me.x) / d, uy = (enemy.y - me.y) / d;
      const side = style === "flank_left" ? 1 : -1; // left of my heading toward them
      target = { x: enemy.x - ux * 3 + uy * 4 * side, y: enemy.y - uy * 3 - ux * 4 * side };
      if (dist(me, target) < 1.5) target = enemy;
    }
    if (target === enemy && dist(me, enemy) < 1.6) return { path: [] };
    return { path: this.pathTo(ctx, target, target === enemy ? 1.2 : 0.8) || [] };
  }

  // Back away from them, preferring spots they can't see.
  backOff(ctx) {
    const { me, enemy, map } = ctx, g = this.grid;
    const path = search(g, ctx.penalty, me, 7, (i, cost) => {
      const c = centre(g, i);
      const exposed = lineOfSight(map, enemy.x, enemy.y, c.x, c.y, T.bulletWall) ? 1 : 0;
      return dist(c, enemy) - 0.3 * cost - 1.5 * exposed;
    });
    return { path: path || [] };
  }

  // Sideways to the line between us: left/right as seen facing them.
  strafe(ctx, dir) {
    const { me, enemy } = ctx;
    const ang = Math.atan2(enemy.y - me.y, enemy.x - me.x) + (dir === "left" ? -Math.PI / 2 : Math.PI / 2);
    const pt = { x: me.x + Math.cos(ang) * 2, y: me.y + Math.sin(ang) * 2 };
    return { path: this.pathTo(ctx, pt, 0.6, 6) || [] };
  }

  // peek / bait: out for `outT` ticks toward the nearest exposed spot, then
  // back into cover for `inT`. Peek takes a direct shot if one is clear.
  phased(ctx, kind, outT, inT, shoots) {
    const t = ctx.s.tick;
    if (!this.phase || this.phase.kind !== kind || t >= this.phase.until) {
      const out = !this.phase || this.phase.kind !== kind || this.phase.step === "in";
      this.phase = { kind, step: out ? "out" : "in", until: t + (out ? outT : inT) };
    }
    if (this.phase.step === "out") {
      const res = { move: { path: this.exposedPath(ctx) } };
      if (shoots) {
        const toEnemy = Math.atan2(ctx.enemy.y - ctx.me.y, ctx.enemy.x - ctx.me.x);
        if (traceShot(ctx.map, ctx.me, toEnemy, ctx.enemy, ctx.me, ctx.v.mines)) {
          res.aim = this.aimWithError(toEnemy);
          res.fire = true;
          this.phase.until = Math.min(this.phase.until, t + 12);
        }
      }
      return res;
    }
    return { move: { path: this.coverPath(ctx) } };
  }

  // Remote detonation only when I'm clear of the older mine's blast.
  canDetonate(ctx) {
    if (minesOut(ctx.s, this.me) < T.mineCap || ctx.self.detonateCooldown > 0) return false;
    const oldest = ctx.s.mines.find((m) => m.owner === this.me);
    return !!oldest && dist(oldest, ctx.me) >= T.mineBlast + 0.2;
  }

  // A direct shot at a mine I'm clear of. "theirs": an enemy mine (clears the
  // way; nearest first). "mine": one of my mines with them in its blast.
  mineShot(ctx, whose) {
    const key = "mineShot_" + whose;
    if (key in ctx.cache) return ctx.cache[key];
    let best = null;
    for (const m of ctx.v.mines) {
      if (whose === "mine" ? m.owner !== this.me : m.owner === this.me) continue;
      if (whose === "mine" && !(ctx.enemy.alive && dist(m, ctx.enemy) < T.mineBlast - 0.2)) continue;
      const d = dist(m, ctx.me);
      if (d < T.mineBlast + 0.2 || (best && d >= best.d)) continue;
      if (!lineOfSight(ctx.map, ctx.me.x, ctx.me.y, m.x, m.y, T.bulletWall)) continue;
      const ang = Math.atan2(m.y - ctx.me.y, m.x - ctx.me.x);
      // fly the shell: the first mine it reaches has to be this one
      const cx = Math.cos(ang), cy = Math.sin(ang);
      const b = { x: ctx.me.x + cx * T.muzzle, y: ctx.me.y + cy * T.muzzle, vx: cx * T.bulletSpeed, vy: cy * T.bulletSpeed, bounces: 0 };
      let reached = null;
      for (let t = 0; t < 60 && !reached; t++) {
        reached = mineAt(ctx.v.mines, b.x, b.y);
        if (!reached && !stepBullet(ctx.map, b)) break;
      }
      if (reached !== m) continue;
      best = { angle: ang, d };
    }
    return (ctx.cache[key] = best);
  }

  // ---- per-tick: turn intent into input
  emit(s, self) {
    const it = this.intent;
    let mx = 0, my = 0;
    if (it.move && it.move.dir) {
      [mx, my] = it.move.dir;
    } else if (it.move && it.move.path) {
      const path = it.move.path;
      while (path.length && Math.hypot(path[0].x - self.x, path[0].y - self.y) < 0.18) path.shift();
      if (path.length) [mx, my] = octant(path[0].x - self.x, path[0].y - self.y);
    }
    const aim = it.aim ?? self.turret;
    let fire = false;
    // hold the shot (rather than waste it) while overheated or still turning
    if (it.fire && !self.overheated && Math.abs(angleDiff(self.turret, aim)) < AI_LIMITS.fireTolerance) { fire = true; it.fire = false; }
    if (this.debug) it.held = it.fire ? (self.overheated ? "overheated" : "turning") : null;
    const mine = it.mine; it.mine = false;
    return { mx, my, aim, fire, mine };
  }
}

// Shared skills for the temperament engine (temperament.js).
export { search, cellOf, centre, traceShot, hidden, octant, mineAt, CELL };
