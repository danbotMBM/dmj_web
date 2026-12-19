// Tank Tactics — AI runtime.
//
// Runs a compiled Tactics against the sim. Every Tactics gets the same
// engine-fixed limits (decision rate, reaction delay, aim error, bank search),
// and emits the same per-tick input a human produces. The sim never knows
// which side is the AI.

import {
  T, TPS, rng, stepBullet, lineOfSight, circleHitsWalls, angleDiff,
  bulletsOut, minesOut, shellsReady, recoilTarget,
} from "./sim.js";
import { CONDITIONS, ACTIONS } from "./tactics.js";
import { evaluate, EXPR_LIMITS } from "./expr.js";

export const AI_LIMITS = {
  decisionEvery: 6,           // ticks (10/s)
  reactionTicks: 12,          // 200 ms
  aimError: (4 * Math.PI) / 180,
  bankAngles: 64,
  traceTicks: 240,
  fireTolerance: (2.5 * Math.PI) / 180,
  modeDwell: 120,             // ticks a mode must last before another switch counts (2 s)
};

const CELL = 0.5;
const SQ2 = Math.SQRT2;
const entry = (o) => { const k = Object.keys(o)[0]; return [k, o[k]]; };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const DEG = 180 / Math.PI;
const deg = (r) => { let d = r * DEG; d = ((d + 180) % 360 + 360) % 360 - 180; return d; };
const NEVER = 999; // "seconds since" for something that hasn't happened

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

// Would a shell fired from `from` at `angle` come back and hit me?
function hitsSelf(map, from, angle, mines) {
  const cx = Math.cos(angle), cy = Math.sin(angle);
  const b = { x: from.x + cx * T.muzzle, y: from.y + cy * T.muzzle, vx: cx * T.bulletSpeed, vy: cy * T.bulletSpeed, bounces: T.bounces };
  if (!lineOfSight(map, from.x, from.y, b.x, b.y, T.bulletWall)) return true; // fizzles in the wall
  for (let t = 1; t <= AI_LIMITS.traceTicks; t++) {
    if (!stepBullet(map, b)) return false;
    if (t > 8 && Math.hypot(b.x - from.x, b.y - from.y) < T.tankHit + T.bulletHit + 0.1) return true;
    const m = mineAt(mines, b.x, b.y);
    if (m) return dist(m, from) < T.mineBlast + 0.2;
  }
  return false;
}

function hidden(map, from, to) {
  // Hidden if the centre line and both shoulder lines are blocked.
  const dx = to.x - from.x, dy = to.y - from.y, d = Math.hypot(dx, dy) || 1;
  const px = (-dy / d) * T.tankBody, py = (dx / d) * T.tankBody;
  return !lineOfSight(map, from.x, from.y, to.x, to.y, T.bulletWall) &&
    !lineOfSight(map, from.x, from.y, to.x + px, to.y + py, T.bulletWall) &&
    !lineOfSight(map, from.x, from.y, to.x - px, to.y - py, T.bulletWall);
}

function nearWall(map, p, r) { return circleHitsWalls(map, p.x, p.y, r); }

function octant(dx, dy) {
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return [0, 0];
  const o = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  const a = (o * Math.PI) / 4;
  return [Math.round(Math.cos(a)), Math.round(Math.sin(a))];
}

// ---------------------------------------------------------------- controller
export class TacticsAI {
  constructor(tactics, me, seed) {
    this.t = tactics;
    this.me = me;
    this.rand = rng((seed ^ Math.imul(me + 1, 0x9e3779b9)) >>> 0);
    this.grid = null;
    this.hist = [];
    this.round = -1;
    this.lastRule = -1;
    this.vars = {};
    for (const [n, d] of Object.entries(tactics.vars || {})) this.vars[n] = d.start;
    // Debug tracing (debug.js reads it). Only records what decide() already
    // works out; it never evaluates anything extra, so it can't use up the
    // RNG or change a single decision.
    this.debug = false;
    this.trace = null;     // the last decision, explained
    this.ruleLog = [];     // [tick, rule index] per decision this round
  }

  resetRound(s) {
    this.round = s.round;
    this.hist = [];
    this.mode = "default";
    this.modeSince = -Infinity;
    this.intent = { move: null, aim: null, fire: false, mine: false };
    this.phase = null;
    this.lastRule = -1;
    this.ruleSince = 0;
    this.trace = null;
    this.ruleLog = [];
    for (const [n, d] of Object.entries(this.t.vars || {})) if (d.keep !== "match") this.vars[n] = d.start;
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

  // ---- decision tick
  decide(s) {
    const self = s.tanks[this.me];
    const v = this.view();
    const ctx = {
      s, self, v, map: s.map, me: { x: self.x, y: self.y }, enemy: v.enemy,
      cache: {},
    };
    ctx.penalty = this.minePenalty(ctx);
    ctx.rt = this.runtime(ctx);
    if (ctx.enemy.alive && lineOfSight(ctx.map, self.x, self.y, ctx.enemy.x, ctx.enemy.y, T.bulletWall)) {
      ctx.sees = true;
      this.seen.lastSeen = v.tick; this.seen.lastSeenX = ctx.enemy.x; this.seen.lastSeenY = ctx.enemy.y;
    }
    let chosen = -1, a, b;
    // per rule: { skip: "same_mode" | "too_soon" } or { conds: [true, false] } (unchecked ones left off)
    const tr = this.debug ? { tick: s.tick, modeBefore: this.mode, rules: [], fallback: false } : null;
    try {
      this.assign(ctx, this.t.update);
      for (let i = 0; i < this.t.rules.length; i++) {
        const r = this.t.rules[i];
        // A mode switch that would do nothing (already in that mode) or flip
        // modes too soon is skipped, so phases settle instead of thrashing.
        const sw = r.do && r.do.switch_mode;
        if (sw && (sw.name === this.mode || s.tick - this.modeSince < AI_LIMITS.modeDwell)) {
          if (tr) tr.rules[i] = { skip: sw.name === this.mode ? "same_mode" : "too_soon" };
          continue;
        }
        let ok = true;
        const res = tr ? [] : null;
        for (const c of r.when) { // same short-circuit as every()
          const v = this.cond(ctx, c);
          if (res) res.push(v);
          if (!v) { ok = false; break; }
        }
        if (tr) tr.rules[i] = { conds: res, ok };
        if (!ok) continue;
        if (!r.do) { this.assign(ctx, r.set); continue; } // set-only rule: remember, keep checking
        chosen = i; break;
      }
      if (chosen < 0) { chosen = this.t.rules.length - 1; if (tr) tr.fallback = true; }
      const rule = this.t.rules[chosen];
      a = this.act(ctx, rule.do);
      b = rule.then ? this.act(ctx, rule.then) : {};
      this.assign(ctx, rule.set);
    } catch (err) {
      if (!err || !err.overBudget) throw err;
      if (tr) { tr.overBudget = true; this.trace = tr; }
      return; // can't happen for a validated Tactics; keep the last plan
    }
    if (chosen !== this.lastRule) this.ruleSince = s.tick;
    this.lastRule = chosen;
    let move = a.move !== undefined ? a.move : b.move !== undefined ? b.move : null;
    // Path hysteresis: near-equal routes (e.g. either side of a block) would
    // otherwise flip-flop each decision and leave the tank jittering in place.
    const prev = this.intent.move;
    if (move && move.path && move.path.length && prev && prev.path && prev.path.length &&
        dist(prev.path[prev.path.length - 1], move.path[move.path.length - 1]) < 0.75 &&
        s.tick - prev.planned < 60) {
      move = prev;
    } else if (move) move.planned = s.tick;
    this.intent = {
      move,
      aim: a.aim ?? b.aim ?? Math.atan2(ctx.enemy.y - self.y, ctx.enemy.x - self.x),
      fire: !!(a.fire || b.fire),
      mine: !!(a.mine || b.mine),
      expires: s.tick + AI_LIMITS.decisionEvery,
    };
    if (tr) this.finishTrace(tr, ctx, chosen, a, b, move === prev && !!prev);
  }

  // Everything below comes from what this decision already computed
  // (ctx.cache), never from new searches, so tracing is free of side effects.
  finishTrace(tr, ctx, chosen, a, b, keptPath) {
    const frag = (f) => ({
      aim: f.aim ?? null, fire: !!f.fire, mine: !!f.mine,
      move: f.move ? (f.move.dir ? "dir" : f.move.path ? (f.move.path.length ? "path" : "stay") : null) : null,
    });
    const c = ctx.cache;
    tr.chosen = chosen;
    tr.do = frag(a);
    tr.then = this.t.rules[chosen].then ? frag(b) : null;
    tr.keptPath = keptPath;
    tr.mode = this.mode;
    tr.modeSince = this.modeSince;
    tr.ruleSince = this.ruleSince;
    tr.vars = { ...this.vars };
    tr.believed = { x: ctx.enemy.x, y: ctx.enemy.y, alive: ctx.enemy.alive, tick: ctx.v.tick };
    tr.lastSeen = { x: this.seen.lastSeenX, y: this.seen.lastSeenY, tick: this.seen.lastSeen };
    tr.sees = !!ctx.sees;
    tr.threats = c.threats ? c.threats.map((t) => ({ id: t.b.id, t: t.t })) : null;
    tr.bank = "bank" in c ? c.bank : undefined;
    tr.phase = this.phase ? { ...this.phase } : null;
    tr.seen = { ...this.seen };
    this.trace = tr;
    this.ruleLog.push([tr.tick, chosen]);
    if (this.ruleLog.length > 1200) this.ruleLog.shift();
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

  // ---- conditions
  cond(ctx, c) {
    const [name, p0] = entry(c);
    if (name === "check") return evaluate(p0, ctx.rt) !== 0;
    const p = this.resolve(ctx, CONDITIONS[name], p0);
    const { s, self, v, map, me, enemy } = ctx;
    const range = (n) => (p.at_least == null || n >= p.at_least) && (p.at_most == null || n <= p.at_most);
    switch (name) {
      case "can_see_enemy": return enemy.alive && lineOfSight(map, me.x, me.y, enemy.x, enemy.y, T.bulletWall);
      case "enemy_can_see_me": return enemy.alive && lineOfSight(map, enemy.x, enemy.y, me.x, me.y, T.bulletWall);
      case "can_bank_hit_enemy": return !!this.bankSolution(ctx);
      case "enemy_closer_than": return dist(me, enemy) < p.tiles;
      case "enemy_farther_than": return dist(me, enemy) > p.tiles;
      case "enemy_bullets_out": return range(v.enemyBullets);
      case "my_bullets_out": return range(bulletsOut(s, this.me));
      case "bullet_about_to_hit_me": return this.threats(ctx).length > 0;
      case "i_am_in_cover": return hidden(map, enemy, me) && nearWall(map, me, 1.5);
      case "enemy_in_cover": return hidden(map, me, enemy) && nearWall(map, enemy, 1.5);
      case "enemy_coming_at_me": {
        const ev = this.enemyVel(), d = dist(me, enemy) || 1;
        const toward = (ev.x * (me.x - enemy.x) + ev.y * (me.y - enemy.y)) / d;
        return d < 9 && toward > 0.6 * T.tankSpeed;
      }
      case "can_shoot_mine": return !!this.mineShot(ctx, p.whose);
      case "enemy_near_my_mine": return v.mines.some((m) => m.owner === this.me && dist(m, enemy) < 2.5);
      case "i_can_place_mine": return minesOut(s, this.me) < T.mineCap;
      case "time_left_under": return (T.roundTicks - s.tick) / 60 < p.seconds;
      case "round_is": return s.round === p.n;
      case "i_am_winning": return s.wins[this.me] > s.wins[1 - this.me];
      case "i_am_losing": return s.wins[this.me] < s.wins[1 - this.me];
      case "tied": return s.wins[this.me] === s.wins[1 - this.me];
      case "in_mode": return this.mode === p.name;
    }
    return false;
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

  // ---- actions -> intent fragments
  act(ctx, a) {
    const [name, p0] = entry(a);
    const p = this.resolve(ctx, ACTIONS[name], p0);
    const { me, enemy, map, s } = ctx;
    const toEnemy = Math.atan2(enemy.y - me.y, enemy.x - me.x);
    switch (name) {
      case "shoot": {
        const aim = this.aimWithError(toEnemy);
        return { aim, fire: !!traceShot(map, me, toEnemy, enemy, me, ctx.v.mines) };
      }
      case "bank_shot": {
        const sol = this.bankSolution(ctx);
        return sol ? { aim: this.aimWithError(sol.angle), fire: true } : {};
      }
      case "lead_shot": {
        const ev = this.enemyVel();
        let p2 = { x: enemy.x, y: enemy.y };
        for (let k = 0; k < 3; k++) {
          const t = Math.max(0, dist(me, p2) - T.muzzle) / T.bulletSpeed + AI_LIMITS.reactionTicks;
          p2 = { x: enemy.x + ev.x * t, y: enemy.y + ev.y * t };
          p2.x = Math.max(0.5, Math.min(map.W - 0.5, p2.x));
          p2.y = Math.max(0.5, Math.min(map.H - 0.5, p2.y));
        }
        const ang = Math.atan2(p2.y - me.y, p2.x - me.x);
        return { aim: this.aimWithError(ang), fire: !!traceShot(map, me, ang, p2, me, ctx.v.mines) };
      }
      case "block_bullet": {
        const th = this.threats(ctx).find((x) => x.b.owner !== this.me);
        if (!th) return {};
        const b = th.b;
        let pt = { x: b.x, y: b.y };
        for (let k = 0; k < 4; k++) {
          const t = Math.max(0, dist(me, pt) - T.muzzle) / T.bulletSpeed;
          pt = { x: b.x + b.vx * t, y: b.y + b.vy * t };
        }
        return { aim: this.aimWithError(Math.atan2(pt.y - me.y, pt.x - me.x)), fire: true };
      }
      case "dodge": return { move: { dir: this.dodgeDir(ctx) } };
      case "take_cover": return { move: { path: this.coverPath(ctx) } };
      case "peek": return this.phased(ctx, "peek", 36, 60, true);
      case "bait": return this.phased(ctx, "bait", 40, 50, false);
      case "charge": {
        let target = enemy;
        if (p.style !== "direct" && dist(me, enemy) > 5) {
          const d = dist(me, enemy) || 1;
          const ux = (enemy.x - me.x) / d, uy = (enemy.y - me.y) / d;
          const side = p.style === "flank_left" ? 1 : -1; // left of my heading toward them
          target = { x: enemy.x - ux * 3 + uy * 4 * side, y: enemy.y - uy * 3 - ux * 4 * side };
          if (dist(me, target) < 1.5) target = enemy;
        }
        if (target === enemy && dist(me, enemy) < 1.6) return { move: { path: [] } };
        return { move: { path: this.pathTo(ctx, target, target === enemy ? 1.2 : 0.8) || [] } };
      }
      case "back_off": {
        const g = this.grid;
        const path = search(g, ctx.penalty, me, 7, (i, cost) => {
          const c = centre(g, i);
          const exposed = lineOfSight(map, enemy.x, enemy.y, c.x, c.y, T.bulletWall) ? 1 : 0;
          return dist(c, enemy) - 0.3 * cost - 1.5 * exposed;
        });
        return { move: { path: path || [] } };
      }
      case "hold": return { move: { path: [] } };
      case "place_mine": {
        const tooClose = ctx.v.mines.some((m) => m.owner === this.me && dist(m, me) < 1.6);
        const canDrop = minesOut(s, this.me) < T.mineCap && !tooClose;
        let spot = null;
        if (p.where === "in_the_gap") {
          const mid = { x: (me.x + enemy.x) / 2, y: (me.y + enemy.y) / 2 };
          spot = map.gaps.reduce((a, b) => (dist(a, mid) <= dist(b, mid) ? a : b));
        } else if (p.where === "at_cover") {
          const cp = this.coverPath(ctx);
          spot = cp.length ? cp[cp.length - 1] : me;
        }
        // "here" never moves the tank, so a `then` (e.g. back off) keeps control of movement
        if (!spot) return { mine: canDrop };
        if (dist(me, spot) < 0.6) return { mine: canDrop, move: { path: [] } };
        return { move: { path: this.pathTo(ctx, spot, 0.4) || [] } };
      }
      case "switch_mode":
        if (p.name !== this.mode) { this.mode = p.name; this.modeSince = s.tick; }
        return {};
      case "move_to": {
        const pt = { x: Math.max(0.5, Math.min(map.W - 0.5, p.x)), y: Math.max(0.5, Math.min(map.H - 0.5, p.y)) };
        if (dist(me, pt) < p.within) return { move: { path: [] } };
        return { move: { path: this.pathTo(ctx, pt, p.within) || [] } };
      }
      case "move_dir": return { move: { dir: octant(Math.cos(p.angle / DEG), Math.sin(p.angle / DEG)) } };
      case "keep_distance": {
        const d = dist(me, enemy);
        if (Math.abs(d - p.tiles) < 0.6) return { move: { path: [] } };
        const g = this.grid;
        const path = search(g, ctx.penalty, me, 10, (i, cost) => -2 * Math.abs(dist(centre(g, i), enemy) - p.tiles) - 0.2 * cost);
        return { move: { path: path || [] } };
      }
      case "strafe": {
        // sideways to the line between us: left/right as seen facing them
        const ang = toEnemy + (p.dir === "left" ? -Math.PI / 2 : Math.PI / 2);
        const pt = { x: me.x + Math.cos(ang) * 2, y: me.y + Math.sin(ang) * 2 };
        return { move: { path: this.pathTo(ctx, pt, 0.6, 6) || [] } };
      }
      case "aim": return { aim: p.angle / DEG };
      case "fire": {
        const ang = p.angle / DEG;
        return { aim: this.aimWithError(ang), fire: !hitsSelf(map, me, ang, ctx.v.mines) };
      }
      case "fire_at": {
        const ang = Math.atan2(p.y - me.y, p.x - me.x);
        return { aim: this.aimWithError(ang), fire: !hitsSelf(map, me, ang, ctx.v.mines) };
      }
      case "detonate_mine":
        return { mine: this.canDetonate(ctx) };
      case "shoot_mine": {
        const sol = this.mineShot(ctx, p.whose);
        return sol ? { aim: this.aimWithError(sol.angle), fire: true } : {};
      }
    }
    return {};
  }

  // ---- expressions
  // Numbers given as expressions are worked out now and clamped to the param's range.
  resolve(ctx, spec, p) {
    let out = p;
    for (const k in p) {
      const v = p[k];
      if (v === null || typeof v !== "object") continue;
      if (out === p) out = { ...p };
      const ps = spec.params[k];
      out[k] = Math.max(ps.lo, Math.min(ps.hi, evaluate(v, ctx.rt)));
    }
    return out;
  }

  assign(ctx, sets) {
    if (!sets) return;
    for (const [n, e] of sets) this.vars[n] = evaluate(e, ctx.rt);
  }

  runtime(ctx) {
    const ai = this;
    let spent = 0;
    const limit = EXPR_LIMITS.costBudget * 2; // the validator already proved the worst case fits
    return {
      vars: this.vars,
      spend(c) { spent += c; if (spent > limit) throw { overBudget: true }; },
      ref: (n) => ai.ref(ctx, n),
      item: (n, it) => ai.item(ctx, n, it),
      list: (n) => ai.list(ctx, n),
      query: (op, args) => ai.query(ctx, op, args),
      inMode: (n) => ai.mode === n,
      is: (c) => ai.cond(ctx, c),
    };
  }

  ref(ctx, n) {
    const { s, self, v, map, me, enemy } = ctx;
    const sn = this.seen, foe = 1 - this.me;
    const ago = (t) => (t === -Infinity ? NEVER : (s.tick - t) / TPS);
    const c = ctx.cache;
    switch (n) {
      case "me.x": return me.x;
      case "me.y": return me.y;
      case "me.vx": return self.vx * TPS;
      case "me.vy": return self.vy * TPS;
      case "me.speed": return Math.hypot(self.vx, self.vy) * TPS;
      case "me.heading": return deg(self.body);
      case "me.turret": return deg(self.turret);
      case "me.home_x": return map.spawns[this.me].x;
      case "me.home_y": return map.spawns[this.me].y;
      case "me.shots_ready": return shellsReady(s, this.me);
      case "me.bullets_out": return bulletsOut(s, this.me);
      case "me.reloading": return self.reload.length;
      case "me.mines_out": return minesOut(s, this.me);
      case "me.mines_left": return T.mineCap - minesOut(s, this.me);
      case "me.can_detonate": return this.canDetonate(ctx) ? 1 : 0;
      case "me.in_cover": return (c.meCover ??= this.cond(ctx, { i_am_in_cover: {} })) ? 1 : 0;
      case "me.visible": return (c.meVis ??= this.cond(ctx, { enemy_can_see_me: {} })) ? 1 : 0;
      case "me.shots_fired": return sn.myShots;
      case "me.last_shot_ago": return ago(sn.myLastShot);
      case "enemy.x": return enemy.x;
      case "enemy.y": return enemy.y;
      case "enemy.vx": return this.enemyVel().x * TPS;
      case "enemy.vy": return this.enemyVel().y * TPS;
      case "enemy.speed": { const e = this.enemyVel(); return Math.hypot(e.x, e.y) * TPS; }
      case "enemy.heading": { const e = this.enemyVel(); return deg(Math.atan2(e.y, e.x)); }
      case "enemy.turret": return deg(enemy.turret);
      case "enemy.alive": return enemy.alive ? 1 : 0;
      case "enemy.distance": return dist(me, enemy);
      case "enemy.bearing": return deg(Math.atan2(enemy.y - me.y, enemy.x - me.x));
      case "enemy.approach": {
        const e = this.enemyVel(), d = dist(me, enemy) || 1;
        return ((e.x * (me.x - enemy.x) + e.y * (me.y - enemy.y)) / d) * TPS;
      }
      case "enemy.aim_off": return Math.abs(deg(enemy.turret - Math.atan2(me.y - enemy.y, me.x - enemy.x)));
      case "enemy.visible": return (c.enVis ??= this.cond(ctx, { can_see_enemy: {} })) ? 1 : 0;
      case "enemy.in_cover": return (c.enCover ??= this.cond(ctx, { enemy_in_cover: {} })) ? 1 : 0;
      case "enemy.bullets_out": return v.enemyBullets;
      case "enemy.mines_out": return v.mines.filter((m) => m.owner === foe).length;
      case "enemy.shots_fired": return sn.enemyShots;
      case "enemy.last_shot_ago": return ago(sn.enemyLastShot);
      case "enemy.seen_ago": return ago(sn.lastSeen);
      case "enemy.last_seen_x": return sn.lastSeenX;
      case "enemy.last_seen_y": return sn.lastSeenY;
      case "threat.count": return this.threats(ctx).length;
      case "threat.soonest": { const th = this.threats(ctx); return th.length ? th[0].t / TPS : NEVER; }
      case "bank.possible": return this.bankSolution(ctx) ? 1 : 0;
      case "bank.angle": { const b = this.bankSolution(ctx); return b ? deg(b.angle) : 0; }
      case "bank.time": { const b = this.bankSolution(ctx); return b ? b.ticks / TPS : NEVER; }
      case "round.n": return s.round;
      case "round.time": return s.tick / TPS;
      case "round.time_left": return Math.max(0, T.roundTicks - s.tick) / TPS;
      case "score.me": return s.wins[this.me];
      case "score.enemy": return s.wins[foe];
      case "map.w": return map.W;
      case "map.h": return map.H;
      case "mode.time": return this.modeSince === -Infinity ? s.tick / TPS : (s.tick - this.modeSince) / TPS;
      case "rule.last": return this.lastRule + 1;
      case "rule.time": return (s.tick - this.ruleSince) / TPS;
    }
    return 0;
  }

  list(ctx, n) {
    const v = ctx.v, me = this.me;
    switch (n) {
      case "bullets": return v.bullets;
      case "my_bullets": return v.bullets.filter((b) => b.owner === me);
      case "enemy_bullets": return v.bullets.filter((b) => b.owner !== me);
      case "mines": return v.mines;
      case "my_mines": return v.mines.filter((m) => m.owner === me);
      case "enemy_mines": return v.mines.filter((m) => m.owner !== me);
      case "gaps": return ctx.map.gaps;
    }
    return [];
  }

  item(ctx, n, it) {
    const { me, enemy, map } = ctx;
    const isBullet = "vx" in it, isMine = "age" in it;
    switch (n) {
      case "it.x": return it.x;
      case "it.y": return it.y;
      case "it.vx": return isBullet ? it.vx * TPS : 0;
      case "it.vy": return isBullet ? it.vy * TPS : 0;
      case "it.distance": return dist(me, it);
      case "it.enemy_distance": return dist(enemy, it);
      case "it.bearing": return deg(Math.atan2(it.y - me.y, it.x - me.x));
      case "it.heading": return isBullet ? deg(Math.atan2(it.vy, it.vx)) : 0;
      case "it.mine": return "owner" in it && it.owner === this.me ? 1 : 0;
      case "it.age": return isMine ? it.age / TPS : 0;
      case "it.armed": return isMine && it.age >= T.mineArm ? 1 : 0;
      case "it.visible": return lineOfSight(map, me.x, me.y, it.x, it.y, T.bulletWall) ? 1 : 0;
      case "it.time_to_hit_me": {
        if (!isBullet) return NEVER;
        const b = { ...it }, R = T.tankHit + T.bulletHit + 0.15;
        for (let t = 1; t <= 48; t++) {
          if (!stepBullet(map, b)) return NEVER;
          if (Math.hypot(b.x - me.x, b.y - me.y) < R) return t / TPS;
        }
        return NEVER;
      }
    }
    return 0;
  }

  query(ctx, op, a) {
    const { map, me, enemy } = ctx;
    switch (op) {
      case "random": return a[0] + this.rand() * (a[1] - a[0]);
      case "los": return lineOfSight(map, a[0], a[1], a[2], a[3], T.bulletWall) ? 1 : 0;
      case "wall_near": return circleHitsWalls(map, a[0], a[1], Math.max(0, Math.min(3, a[2]))) ? 1 : 0;
      case "hidden_from_enemy": return hidden(map, enemy, { x: a[0], y: a[1] }) ? 1 : 0;
      case "path_dist": {
        const pt = { x: Math.max(0.5, Math.min(map.W - 0.5, a[0])), y: Math.max(0.5, Math.min(map.H - 0.5, a[1])) };
        const path = this.pathTo(ctx, pt, 0.6, 40);
        if (!path || (path.length && dist(path[path.length - 1], pt) > 0.75)) return NEVER;
        let d = 0, prev = me;
        for (const q of path) { d += dist(prev, q); prev = q; }
        return d;
      }
      case "shot_hits": {
        const r = traceShot(map, me, a[0] / DEG, enemy, me, ctx.v.mines);
        return r ? r.ticks / TPS : 0;
      }
    }
    return 0;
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

  dodgeDir(ctx) {
    const th = this.threats(ctx);
    if (!th.length) return [0, 0];
    let best = [0, 0], bestScore = -Infinity;
    const dirs = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (const [dx, dy] of dirs) {
      const k = dx && dy ? Math.SQRT1_2 : 1;
      let px = ctx.me.x, py = ctx.me.y, vx = ctx.self.vx, vy = ctx.self.vy, minClear = Infinity;
      let recoil = ctx.self.recoil || 0; // still slowed toward my last shot
      const rx = ctx.self.recoilX, ry = ctx.self.recoilY;
      const bs = th.slice(0, 3).map((x) => ({ ...x.b }));
      for (let t = 1; t <= 40; t++) {
        // same easing as the sim: the tank has to shed its current momentum first
        const [tx, ty] = recoilTarget(dx * k * T.tankSpeed, dy * k * T.tankSpeed, recoil, rx, ry);
        if (recoil > 0) recoil--;
        const ex = tx - vx, ey = ty - vy, e = Math.hypot(ex, ey), rate = dx || dy ? T.tankAccel : T.tankBrake;
        if (e <= rate) { vx = tx; vy = ty; } else { vx += (ex / e) * rate; vy += (ey / e) * rate; }
        const nx = px + vx, ny = py + vy;
        if (!circleHitsWalls(ctx.map, nx, ny, T.tankBody)) { px = nx; py = ny; } else { vx = 0; vy = 0; }
        for (const b of bs) {
          if (b.dead) continue;
          if (!stepBullet(ctx.map, b)) { b.dead = true; continue; }
          minClear = Math.min(minClear, Math.hypot(b.x - px, b.y - py));
        }
      }
      // avoid stepping onto mines while dodging
      for (const m of ctx.v.mines) if (Math.hypot(m.x - px, m.y - py) < T.mineBlast) minClear -= 1;
      if (minClear > bestScore + 1e-6) { bestScore = minClear; best = [dx, dy]; }
    }
    return best;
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
    // hold the shot (rather than waste it) while every slot is in flight or reloading
    if (it.fire && shellsReady(s, this.me) > 0 && Math.abs(angleDiff(self.turret, aim)) < AI_LIMITS.fireTolerance) { fire = true; it.fire = false; }
    if (this.debug) it.held = it.fire ? (shellsReady(s, this.me) > 0 ? "turning" : "no_shells") : null;
    const mine = it.mine; it.mine = false;
    return { mx, my, aim, fire, mine };
  }
}

// Shared skills for the temperament engine (temperament.js).
export { search, cellOf, centre, traceShot, hitsSelf, hidden, octant, mineAt, CELL };
