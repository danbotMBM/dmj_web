// Tank Tactics — the temperament engine.
//
// A tank is a character sheet, not a rule list:
//   traits      ~10 numbers that bend every decision (range, patience, ...)
//   stances     what it's trying to do right now, picked by scored, ranked
//               considerations and then held (patience sets how long)
//   habits      short trigger -> response reflexes that take over ONE channel
//   style       stances it never / prefers to use
//   signature   the move it favours
//   breaking point  one condition that flips it into a stance for good
//
// Every decision (10/s) runs five channels side by side, each writing its own
// part of the controls: reflex (dodging), movement, aim, fire and mines. So a
// tank can back away, bank-shoot and drop a mine in the same decision.
//
// Same engine limits as every AI (ai.js): 200 ms perception delay, aim error,
// 64-angle bank search, decisions at 10/s. Everything is deterministic: the
// only randomness is the seeded stream, drawn in a fixed order.

import { T, TPS, lineOfSight, circleHitsWalls, bulletsOut, minesOut, shotsLeft, stepBullet as stepBulletPure, recoilTarget } from "./sim.js";
import { TankAI, AI_LIMITS, search, centre, traceShot, hidden } from "./ai.js";

export const SPEC_VERSION = "tt-temperament-1";
const NEVER = 999;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

// ================================================================ vocabulary

export const STANCES = {
  press: "close in and fight",
  kite: "hold my preferred range and shoot",
  hold_cover: "sit in cover at range",
  ambush: "hide close to where they'll come",
  peek: "pop out to shoot, then duck back",
  hunt: "go to where I last saw them",
  trap: "mine the gap between us",
  retreat: "get away and hide",
  all_in: "charge straight at them",
};

// What a stance consideration can read. All from the AI's delayed view.
export const READINGS = {
  enemy_distance: "tiles to them",
  enemy_visible: "1 if I can see them",
  seen_ago: "seconds since I last saw them",
  me_hidden: "1 if they can't see me",
  enemy_hidden: "1 if they're behind cover",
  threat_soon: "seconds until a shell hits me (999 if none)",
  shells_ready: "shots I can fire before I overheat (0 while overheated)",
  my_shells_out: "my shells in the air",
  enemy_shells_out: "their shells in the air (3+ means they are firing fast)",
  my_heat: "my gun's heat, 0 cool to 1 overheated",
  enemy_heat: "their gun's heat, 0 to 1",
  enemy_overheated: "1 while they're overheated: they can't fire and are slow",
  enemy_approach: "how fast they're closing on me (tiles/s)",
  enemy_speed: "how fast they're moving (tiles/s)",
  time_left: "seconds left in the round",
  round: "round number",
  score_diff: "my round wins minus theirs",
  mines_left: "mines I can still lay",
  enemy_near_my_mine: "1 if they're in one of my mines' blast",
  can_shoot_their_mine: "1 if I have a clear shot at one of their mines",
  stance_time: "seconds in my current stance",
};

export const CURVES = ["rising", "falling", "peak", "step", "below"];
const SHOTS = ["direct", "lead", "bank", "block"];
export const SIGNATURES = ["direct_shot", "lead_shot", "bank_shot", "block_bullet", "mines"];
export const MINE_STYLES = ["none", "trap", "wall", "bomb"];
export const MOVE_STYLES = ["orbit", "charge", "anchor", "wall_hug", "weave"];
export const HABIT_RESPONSES = {
  movement: ["retreat", "charge", "take_cover", "hold", "strafe", "hunt"],
  aim: ["direct_shot", "lead_shot", "bank_shot", "block_bullet", "shoot_their_mine", "hold_fire"],
  mines: ["place_mine", "detonate"],
};
export const BREAKING = ["losing", "enemy_close", "low_time"];

// ================================================================ validator

const TRAITS = {
  aggression: [-3, 3, 0], patience: [-3, 3, 0], risk_tolerance: [-3, 3, 0],
  fire_discipline: [-3, 3, 0], ammo_reserve: [-3, 3, 0], erraticness: [-3, 3, 0],
  preferred_range: [2, 14, 7],
};
const num = (v, lo, hi, def) => { const n = Number(v); return Number.isFinite(n) ? clamp(n, lo, hi) : def; };
const pick = (v, list, def) => (list.includes(v) ? v : def);

// Clamps and fills a spec; anything outside the vocabulary is dropped with a note.
export function validateSpec(input) {
  const notes = [];
  const o = input && typeof input === "object" ? input : {};
  const ti = o.traits || {};
  const traits = {};
  for (const [k, [lo, hi, def]] of Object.entries(TRAITS)) traits[k] = num(ti[k]?.value ?? ti[k], lo, hi, def);
  const ss = ti.shot_style || {};
  traits.shot_style = Object.fromEntries(SHOTS.map((k) => [k, num(ss[k], -3, 3, 0)]));
  traits.mine_style = pick(ti.mine_style?.value ?? ti.mine_style, MINE_STYLES, "none");
  traits.movement_style = pick(ti.movement_style?.value ?? ti.movement_style, MOVE_STYLES, "orbit");

  const kinds = Object.keys(STANCES);
  const style = {
    forbid: (o.style?.forbid || []).filter((k) => kinds.includes(k)),
    prefer: (o.style?.prefer || []).filter((k) => kinds.includes(k)),
  };
  const stances = [];
  for (const st of (o.stances || []).slice(0, 6)) {
    if (!kinds.includes(st?.kind)) { notes.push(`unknown stance ${st?.kind}`); continue; }
    const when = [];
    for (const c of (st.when || []).slice(0, 3)) {
      if (!READINGS[c?.reading]) { notes.push(`unknown reading ${c?.reading}`); continue; }
      when.push({ reading: c.reading, curve: pick(c.curve, CURVES, "step"), lo: num(c.lo, -1000, 1000, 0), hi: num(c.hi, -1000, 1000, 1) });
    }
    stances.push({ kind: st.kind, rank: Math.round(num(st.rank, 1, 3, 1)), weight: num(st.weight, 0, 3, 1), when, label: String(st.label || STANCES[st.kind]).slice(0, 40) });
  }
  if (!stances.length) { stances.push({ kind: "kite", rank: 1, weight: 1, when: [], label: STANCES.kite }); notes.push("no stances: added kite"); }

  const habits = [];
  for (const h of (o.habits || []).slice(0, 6)) {
    const ch = h?.channel === "fire" ? "aim" : h?.channel;
    if (!HABIT_RESPONSES[ch] || !HABIT_RESPONSES[ch].includes(h.response) || !READINGS[h.trigger?.reading]) { notes.push("habit dropped"); continue; }
    habits.push({
      trigger: { reading: h.trigger.reading, op: h.trigger.op === "gt" ? "gt" : "lt", value: num(h.trigger.value, -1000, 1000, 0) },
      channel: ch, response: h.response, duration: num(h.duration_s ?? h.duration, 0.2, 3, 1), priority: Math.round(num(h.priority, 1, 3, 2)),
      label: String(h.label || `${h.response.replace(/_/g, " ")}`).slice(0, 40),
    });
  }
  const bp = o.breaking_point ?? o.breaking; // a spec that was already validated says "breaking"
  const breaking = bp && BREAKING.includes(bp.trigger) && kinds.includes(bp.becomes)
    ? { trigger: bp.trigger, param: num(bp.param, 0, 90, 0), becomes: bp.becomes } : null;
  return {
    spec: {
      spec_version: SPEC_VERSION, name: String(o.name || "Untitled").slice(0, 40),
      traits, signature: pick(o.signature, SIGNATURES, null), style, stances, habits, breaking,
    },
    notes,
  };
}

// One line per part, for the debug panel and (later) the player.
export function describeSpec(sp) {
  const t = sp.traits, sign = (v) => (v > 0 ? `+${v}` : `${v}`);
  const out = [
    `Range ${t.preferred_range} tiles · aggression ${sign(t.aggression)} · patience ${sign(t.patience)} · risk ${sign(t.risk_tolerance)}`,
    `Fire discipline ${sign(t.fire_discipline)} · ammo reserve ${sign(t.ammo_reserve)} · erratic ${sign(t.erraticness)}`,
    `Shots: ${SHOTS.map((k) => `${k} ${sign(t.shot_style[k])}`).join(", ")}`,
    `Moves: ${t.movement_style} · mines: ${t.mine_style}${sp.signature ? ` · signature: ${sp.signature.replace(/_/g, " ")}` : ""}`,
  ];
  if (sp.style.forbid.length) out.push(`Never: ${sp.style.forbid.join(", ")}`);
  if (sp.style.prefer.length) out.push(`Prefers: ${sp.style.prefer.join(", ")}`);
  if (sp.breaking) out.push(`Breaking point: ${sp.breaking.trigger.replace(/_/g, " ")}${sp.breaking.param ? ` ${sp.breaking.param}` : ""} → ${sp.breaking.becomes}`);
  return out;
}
export const considerationEn = (c) =>
  c.curve === "step" ? `${c.reading} ≥ ${c.lo}` : c.curve === "below" ? `${c.reading} < ${c.lo}` : `${c.reading} ${c.curve} ${c.lo}..${c.hi}`;
export const habitEn = (h) => `${h.trigger.reading} ${h.trigger.op === "lt" ? "<" : ">"} ${h.trigger.value} → ${h.channel}: ${h.response.replace(/_/g, " ")} for ${h.duration}s`;

function curve(c, x) {
  const span = c.hi - c.lo || 1e-9;
  switch (c.curve) {
    case "rising": return clamp((x - c.lo) / span, 0, 1);
    case "falling": return 1 - clamp((x - c.lo) / span, 0, 1);
    case "peak": { const mid = (c.lo + c.hi) / 2, half = Math.abs(span) / 2 || 1e-9; return clamp(1 - Math.abs(x - mid) / half, 0, 1); }
    case "step": return x >= c.lo ? 1 : 0;
    case "below": return x < c.lo ? 1 : 0;
  }
  return 0;
}

// ================================================================ engine

export class TemperamentAI extends TankAI {
  constructor(spec, me, seed) {
    super(me, seed);
    this.spec = spec;
    const t = spec.traits;
    this.commit = 1 + 0.08 * (t.patience + 3);          // incumbent stance bonus, x1.0 .. x1.48
    this.minHold = Math.round((0.6 + 0.4 * (t.patience + 3)) * TPS); // 0.6 .. 3.0 s
    this.band = 0.05 * (t.erraticness + 3);               // random pick among options within this of the best
    this.horizon = clamp(0.62 - 0.07 * t.risk_tolerance, 0.35, 0.8); // dodge shells landing sooner than this (s)
    this.stanceLog = [];
  }

  resetRound(s) {
    super.resetRound(s);
    this.stance = -1;
    this.stanceSince = s.tick;
    this.left = {};                    // stance index -> tick it was last left
    this.habitUntil = this.spec.habits.map(() => -Infinity);
    this.habitReady = this.spec.habits.map(() => 0);
    this.broken = false;
    this.closeSince = -1;
    this.dest = null;
    this.lastDodge = null;
    this.aimKind = null;
    this.flank = this.rand() < 0.5 ? 1 : -1;  // which way it circles, fixed for the round
    this.stanceLog = [];
  }

  // ---- readings (cached per decision)
  read(ctx, name) {
    const c = ctx.rd;
    if (name in c) return c[name];
    const { s, me, enemy, v, map } = ctx;
    let x = 0;
    switch (name) {
      case "enemy_distance": x = dist(me, enemy); break;
      case "enemy_visible": x = ctx.sees ? 1 : 0; break;
      case "seen_ago": x = this.seen.lastSeen === -Infinity ? NEVER : (v.tick - this.seen.lastSeen) / TPS; break;
      case "me_hidden": x = hidden(map, enemy, me) ? 1 : 0; break;
      case "enemy_hidden": x = hidden(map, me, enemy) ? 1 : 0; break;
      case "threat_soon": { const th = this.threats(ctx); x = th.length ? th[0].t / TPS : NEVER; break; }
      case "shells_ready": x = shotsLeft(ctx.self); break;
      case "my_heat": x = ctx.self.heat; break;
      case "enemy_heat": x = v.enemyHeat; break;
      case "enemy_overheated": x = v.enemyOverheated ? 1 : 0; break;
      case "my_shells_out": x = bulletsOut(s, this.me); break;
      case "enemy_shells_out": x = v.enemyBullets; break;
      case "enemy_approach": { const e = this.enemyVel(), d = dist(me, enemy) || 1; x = ((e.x * (me.x - enemy.x) + e.y * (me.y - enemy.y)) / d) * TPS; break; }
      case "enemy_speed": { const e = this.enemyVel(); x = Math.hypot(e.x, e.y) * TPS; break; }
      case "time_left": x = Math.max(0, T.roundTicks - s.tick) / TPS; break;
      case "round": x = s.round; break;
      case "score_diff": x = s.wins[this.me] - s.wins[1 - this.me]; break;
      case "mines_left": x = T.mineCap - minesOut(s, this.me); break;
      case "enemy_near_my_mine": x = v.mines.some((m) => m.owner === this.me && dist(m, enemy) < T.mineBlast - 0.2) ? 1 : 0; break;
      case "can_shoot_their_mine": x = this.mineShot(ctx, "theirs") ? 1 : 0; break;
      case "stance_time": x = (s.tick - this.stanceSince) / TPS; break;
    }
    return (c[name] = x);
  }

  // ---- one decision: all channels
  decide(s) {
    const self = s.tanks[this.me];
    const v = this.view();
    const ctx = { s, self, v, map: s.map, me: { x: self.x, y: self.y }, enemy: v.enemy, cache: {}, rd: {} };
    ctx.penalty = this.minePenalty(ctx);
    if (ctx.enemy.alive && lineOfSight(ctx.map, self.x, self.y, ctx.enemy.x, ctx.enemy.y, T.bulletWall)) {
      ctx.sees = true;
      this.seen.lastSeen = v.tick; this.seen.lastSeenX = ctx.enemy.x; this.seen.lastSeenY = ctx.enemy.y;
    }
    const tr = this.debug ? { tick: s.tick } : null;
    this.chooseStance(ctx, tr);
    const habits = this.runHabits(ctx, tr);
    let move = this.movement(ctx, habits.movement, tr);
    // Route hysteresis: two near-equal routes to the same place (either side
    // of a block) would otherwise flip every decision and leave it jittering.
    const prev = this.intent && this.intent.move;
    if (move && move.path && move.path.length && prev && prev.path && prev.path.length &&
        dist(prev.path[prev.path.length - 1], move.path[move.path.length - 1]) < 0.75 && s.tick - prev.planned < 60) {
      move = prev;
      if (tr) tr.keptRoute = true;
    } else if (move) move.planned = s.tick;
    const aim = this.aimAndFire(ctx, habits.aim, tr);
    const mine = this.mines(ctx, habits.mines, tr);
    this.intent = { move, aim: aim.angle, fire: aim.fire, mine, expires: s.tick + AI_LIMITS.decisionEvery };
    if (tr) {
      tr.believed = { x: ctx.enemy.x, y: ctx.enemy.y, alive: ctx.enemy.alive, tick: v.tick };
      tr.lastSeen = { x: this.seen.lastSeenX, y: this.seen.lastSeenY, tick: this.seen.lastSeen };
      tr.sees = !!ctx.sees;
      tr.threats = ctx.cache.threats ? ctx.cache.threats.map((t) => ({ id: t.b.id, t: t.t })) : null;
      tr.bank = "bank" in ctx.cache ? ctx.cache.bank : undefined;
      tr.readings = { ...ctx.rd };
      this.trace = tr;
    }
  }

  // ---- intent layer: which stance, held with commitment
  chooseStance(ctx, tr) {
    const { s } = ctx, sp = this.spec;
    // breaking point: once it trips, it holds for the round (enemy_close: while it lasts)
    if (sp.breaking && !this.broken) {
      const b = sp.breaking;
      let hit = false;
      if (b.trigger === "losing") hit = s.wins[this.me] < s.wins[1 - this.me];
      else if (b.trigger === "low_time") hit = this.read(ctx, "time_left") < b.param;
      else if (b.trigger === "enemy_close") {
        if (ctx.enemy.alive && this.read(ctx, "enemy_distance") < (b.param || 3)) {
          if (this.closeSince < 0) this.closeSince = s.tick;
          hit = s.tick - this.closeSince >= 1.5 * TPS;
        } else this.closeSince = -1;
      }
      if (hit) this.broken = true;
    }
    const scores = sp.stances.map((st, i) => {
      if (sp.style.forbid.includes(st.kind)) return { i, score: 0, forbidden: true, cons: [] };
      const cons = st.when.map((c) => curve(c, this.read(ctx, c.reading)));
      let score = st.weight;
      for (const x of cons) score *= x;
      if (sp.style.prefer.includes(st.kind)) score *= 1.25;
      if (i === this.stance) score *= this.commit;
      else if (this.left[i] != null) score *= clamp((s.tick - this.left[i]) / (1.5 * TPS), 0, 1) ** 2; // just left: slow to come back
      return { i, score, cons };
    });
    let next = this.stance;
    let why = "held";
    if (this.broken) {
      const bi = sp.stances.findIndex((st) => st.kind === sp.breaking.becomes);
      next = bi >= 0 ? bi : -2; // -2: a stance that isn't in the list
      why = "breaking point";
    } else {
      const live = scores.filter((x) => x.score > 0);
      const held = this.stance >= 0 && s.tick - this.stanceSince < this.minHold;
      const curRank = this.stance >= 0 ? sp.stances[this.stance].rank : 0;
      if (live.length) {
        const top = Math.max(...live.map((x) => sp.stances[x.i].rank));
        // in the hold, only a higher rank can take over
        if (!held || top > curRank) {
          const band = live.filter((x) => sp.stances[x.i].rank === top);
          const best = Math.max(...band.map((x) => x.score));
          const near = band.filter((x) => x.score >= best * (1 - this.band));
          let pickI = near[0].i;
          if (near.length > 1) {
            let r = this.rand() * near.reduce((a, x) => a + x.score, 0);
            for (const x of near) { r -= x.score; if (r <= 0) { pickI = x.i; break; } }
          } else pickI = band.find((x) => x.score === best).i;
          next = pickI;
          why = held ? "higher rank took over" : next === this.stance ? "still best" : "best now";
        } else why = "holding";
      } else if (this.stance < 0) { next = 0; why = "nothing scored, first stance"; }
    }
    if (next !== this.stance) {
      if (this.stance >= 0) this.left[this.stance] = s.tick;
      this.stance = next;
      this.stanceSince = s.tick;
      this.stanceLog.push([s.tick, next]);
      if (this.stanceLog.length > 600) this.stanceLog.shift();
    }
    this.kind = next >= 0 ? sp.stances[next].kind : sp.breaking.becomes;
    if (tr) Object.assign(tr, { stance: next, kind: this.kind, why, scores, stanceSince: this.stanceSince, minHold: this.minHold, broken: this.broken });
  }

  // ---- habits: a trigger claims one channel for a while
  runHabits(ctx, tr) {
    const out = { movement: null, aim: null, mines: null };
    const t = ctx.s.tick;
    this.spec.habits.forEach((h, i) => {
      if (t >= this.habitUntil[i] && t >= this.habitReady[i]) {
        const x = this.read(ctx, h.trigger.reading);
        if (h.trigger.op === "lt" ? x < h.trigger.value : x > h.trigger.value) {
          this.habitUntil[i] = t + Math.round(h.duration * TPS);
          this.habitReady[i] = this.habitUntil[i] + 30; // can't re-fire for 0.5 s after
        }
      }
      if (t < this.habitUntil[i]) {
        const cur = out[h.channel];
        if (!cur || h.priority > cur.priority) out[h.channel] = { ...h, i };
      }
    });
    if (tr) tr.habits = Object.values(out).filter(Boolean).map((h) => h.i);
    return out;
  }

  // ---- movement channel: reflex dodge > habit > stance position query
  movement(ctx, habit, tr) {
    const ts = this.read(ctx, "threat_soon");
    const reflex = ts < this.horizon && !(habit && habit.priority >= 3);
    // The plan comes first even when dodging: the dodge picks, among the safe
    // ways out, the one closest to where the plan is heading (interest vs danger).
    const plan = habit ? { move: this.habitMove(ctx, habit.response), why: habit.label, src: "habit" } : { ...this.stanceMove(ctx), src: "stance" };
    if (reflex) {
      const pm = plan.move, me = ctx.me;
      const want = pm.dir ? pm.dir : pm.path && pm.path.length ? [pm.path[0].x - me.x, pm.path[0].y - me.y] : null;
      const d = this.steadyDodge(ctx, want);
      if (tr) tr.move = { src: "reflex", why: `shell in ${ts.toFixed(2)}s, ${plan.why}` };
      return { dir: d };
    }
    if (tr) tr.move = { src: plan.src, why: plan.why, dest: this.dest };
    return plan.move;
  }

  // The sim-accurate dodge from ai.js, but with memory: it keeps going the way
  // it was dodging unless another way is clearly safer, and turning right
  // round costs a little. Without this a dodge flips direction every decision.
  steadyDodge(ctx, want) {
    const wl = want ? Math.hypot(want[0], want[1]) : 0;
    const th = this.threats(ctx);
    if (!th.length) return [0, 0];
    const prev = this.lastDodge && ctx.s.tick - this.lastDodge.tick <= 12 ? this.lastDodge.dir : null;
    const heading = [Math.sign(ctx.self.vx), Math.sign(ctx.self.vy)];
    let best = [0, 0], bestScore = -Infinity;
    const dirs = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (const [dx, dy] of dirs) {
      const k = dx && dy ? Math.SQRT1_2 : 1;
      let px = ctx.me.x, py = ctx.me.y, vx = ctx.self.vx, vy = ctx.self.vy, minClear = Infinity;
      let recoil = ctx.self.recoil || 0;
      const rx = ctx.self.recoilX, ry = ctx.self.recoilY;
      const top = T.tankSpeed * (ctx.self.overheated ? T.overheatSpeed : 1);
      const bs = th.slice(0, 3).map((x) => ({ ...x.b }));
      for (let t = 1; t <= 40; t++) {
        const [tx, ty] = recoilTarget(dx * k * top, dy * k * top, recoil, rx, ry);
        if (recoil > 0) recoil--;
        const ex = tx - vx, ey = ty - vy, e = Math.hypot(ex, ey), rate = dx || dy ? T.tankAccel : T.tankBrake;
        if (e <= rate) { vx = tx; vy = ty; } else { vx += (ex / e) * rate; vy += (ey / e) * rate; }
        const nx = px + vx, ny = py + vy;
        if (!circleHitsWalls(ctx.map, nx, ny, T.tankBody)) { px = nx; py = ny; } else { vx = 0; vy = 0; }
        for (const b of bs) {
          if (b.dead) continue;
          if (!stepBulletPure(ctx.map, b)) { b.dead = true; continue; }
          minClear = Math.min(minClear, Math.hypot(b.x - px, b.y - py));
        }
      }
      for (const m of ctx.v.mines) if (Math.hypot(m.x - px, m.y - py) < T.mineBlast) minClear -= 1;
      // hit radius is ~0.75: past ~1.2 clear, extra clearance doesn't matter much
      // safety first (below ~1 tile clear is a likely hit), then the plan's direction
      let score = Math.min(minClear, 1.6) - (minClear < 1.0 ? 2 : 0);
      if (wl > 1e-6 && (dx || dy)) score += 0.35 * ((dx * want[0] + dy * want[1]) / (wl * Math.hypot(dx, dy)));
      if (prev && prev[0] === dx && prev[1] === dy) score += 0.25;
      if ((dx || dy) && dx * heading[0] + dy * heading[1] < 0) score -= 0.15;
      if (score > bestScore + 1e-6) { bestScore = score; best = [dx, dy]; }
    }
    this.lastDodge = { dir: best, tick: ctx.s.tick };
    return best;
  }

  habitMove(ctx, r) {
    switch (r) {
      case "retreat": return this.backOff(ctx);
      case "charge": return this.charge(ctx, "direct");
      case "take_cover": return { path: this.coverPath(ctx) };
      case "hold": return { path: [] };
      case "strafe": return this.strafe(ctx, this.flank > 0 ? "left" : "right");
      case "hunt": return { path: this.pathTo(ctx, { x: this.seen.lastSeenX, y: this.seen.lastSeenY }, 1.2) || [] };
    }
    return { path: [] };
  }

  // A generate-filter-weight query over reachable cells (one Dijkstra), shaped by stance and traits.
  stanceMove(ctx) {
    const { me, enemy, map } = ctx, t = this.spec.traits, g = this.grid, k = this.kind;
    const R = t.preferred_range, a = t.aggression;
    if (!enemy.alive) return { move: { path: [] }, why: "enemy down" };
    const lastSeen = { x: this.seen.lastSeenX, y: this.seen.lastSeenY };
    this.trapSpot = null;
    this.stanceRange = k === "all_in" ? 1.2 : null;
    // point-goal stances
    if (k === "all_in") { this.dest = enemy; return { move: dist(me, enemy) < 1.4 ? { path: [] } : { path: this.pathTo(ctx, enemy, 1.2) || [] }, why: "straight at them" }; }
    if (k === "hunt" && !ctx.sees) { this.dest = lastSeen; return { move: { path: this.pathTo(ctx, lastSeen, 1.2) || [] }, why: "to last sighting" }; }
    if (k === "peek") { const r = this.phased(ctx, "peek", 36, 60, false); return { move: r.move, why: `peek ${this.phase.step}` }; }
    if (k === "trap") {
      const mid = { x: (me.x + enemy.x) / 2, y: (me.y + enemy.y) / 2 };
      const gap = map.gaps.reduce((p, q) => (dist(p, mid) <= dist(q, mid) ? p : q));
      // lay at the gap only if I'll get there well before them
      if (minesOut(ctx.s, this.me) < T.mineCap && dist(me, gap) + 2 < dist(enemy, gap)) {
        this.dest = gap; this.trapSpot = gap;
        return { move: dist(me, gap) < 0.5 ? { path: [] } : { path: this.pathTo(ctx, gap, 0.4) || [] }, why: "to the gap" };
      }
      this.trapSpot = null;
    }
    // field stances: weights for each term
    let range = R, wR = 1, wHide = 0, wSee = 0, wAway = 0, wCost = 0.15, maxCost = 10;
    switch (k) {
      case "press": range = Math.max(1.8, R * 0.45 - 0.3 * a); wSee = 1.5; break;
      case "kite": case "hunt": case "trap": wSee = 1.2; break;
      case "hold_cover": wHide = 2.5; wR = 0.6; break;
      case "ambush": range = Math.max(3, R * 0.6); wHide = 3; wCost = 0.5; break;
      case "retreat": wR = 0; wAway = 1; wHide = 2; break;
    }
    const st = t.movement_style;
    if (st === "anchor") wCost += 0.6;
    if (st === "charge") range = Math.max(1.8, range - 2);
    this.stanceRange = wR > 0 ? range : null;
    const hid = new Int8Array(g.cols * g.rows).fill(-1), los = new Int8Array(g.cols * g.rows).fill(-1);
    const myAng = Math.atan2(me.y - enemy.y, me.x - enemy.x);
    const prev = this.dest;
    let bestScore = -Infinity;
    const path = search(g, ctx.penalty, me, maxCost, (i, cost) => {
      const c = centre(g, i), d = dist(c, enemy);
      let sc = -wR * Math.abs(d - range) + wAway * d - wCost * cost;
      if (wHide) { if (hid[i] < 0) hid[i] = hidden(map, enemy, c) ? 1 : 0; sc += wHide * hid[i]; }
      if (wSee) { if (los[i] < 0) los[i] = lineOfSight(map, enemy.x, enemy.y, c.x, c.y, T.bulletWall) ? 1 : 0; sc += wSee * los[i]; }
      if (st === "wall_hug" && circleHitsWalls(map, c.x, c.y, 1.0)) sc += 0.8;
      if (st === "orbit") {
        // circle round them: reward a bearing change of 20-50 degrees, one way
        let da = Math.atan2(c.y - enemy.y, c.x - enemy.x) - myAng;
        da = Math.atan2(Math.sin(da), Math.cos(da)) * this.flank;
        if (da > 0.35 && da < 0.9) sc += 0.9;
      }
      if (prev && dist(c, prev) < 1.0) sc += 0.6; // stick with the last destination
      if (sc > bestScore) bestScore = sc;
      return sc;
    });
    let p = path || [];
    if (st === "weave" && p.length > 2) {
      // a lateral wobble on the next waypoint
      const q = p[0], ph = Math.sin(ctx.s.tick / 20) * 0.35;
      p = [{ x: q.x + ph * (enemy.y - me.y) / (dist(me, enemy) || 1), y: q.y - ph * (enemy.x - me.x) / (dist(me, enemy) || 1) }, ...p.slice(1)];
    }
    this.dest = p.length ? p[p.length - 1] : { x: me.x, y: me.y };
    return { move: { path: p }, why: k };
  }

  // ---- aim + fire: score shot solutions, then gate the trigger
  aimAndFire(ctx, habit, tr) {
    const { me, enemy, map } = ctx, t = this.spec.traits, ss = t.shot_style;
    const toEnemy = Math.atan2(enemy.y - me.y, enemy.x - me.x);
    const cands = [];
    const ev = this.enemyVel(), speed = Math.hypot(ev.x, ev.y) * TPS;
    const want = habit && habit.response;
    // Chance a shell lands: how far off it'll be when it arrives (their sideways
    // motion, prediction error, aim error growing with distance) against the
    // hit radius, times the chance they see it coming and get out of the way.
    const HIT = T.tankHit + T.bulletHit - 0.15;
    const hitP = (angle, ticks, kind) => {
      const f = ticks / TPS, ux = Math.cos(angle), uy = Math.sin(angle);
      const side = Math.abs(-uy * ev.x + ux * ev.y) * TPS;        // their speed across the shot
      const pathLen = f * T.bulletSpeed * TPS;
      const aimMiss = pathLen * Math.tan(AI_LIMITS.aimError) * 0.5;
      const miss = kind === "direct" ? side * (f + AI_LIMITS.reactionTicks / TPS) + aimMiss
        : kind === "lead" ? 0.35 * speed * f + aimMiss
        : 0.5 * speed * f + aimMiss * 1.5;                          // bank: longer, one bounce
      const geom = clamp(1 - miss / (2 * HIT), 0, 1);
      const seen = kind === "bank" ? 0.6 : 1;                       // a bank shot comes from an odd angle
      const dodged = clamp((f - 0.35) / 1.8, 0, 1) * 0.6 * seen;    // slow shells get dodged
      return clamp(geom * (1 - dodged), 0, 0.97);
    };
    if (want === "hold_fire") { if (tr) tr.aim = { cands, why: "habit: hold fire" }; return { angle: toEnemy, fire: false }; }
    if (enemy.alive) {
      const d = traceShot(map, me, toEnemy, enemy, me, ctx.v.mines);
      if (d) cands.push({ kind: "direct", angle: toEnemy, p: hitP(toEnemy, d.ticks, "direct"), ticks: d.ticks });
      // lead: where they'll be when the shell gets there
      let p2 = { x: enemy.x, y: enemy.y };
      for (let k = 0; k < 3; k++) {
        const ft = Math.max(0, dist(me, p2) - T.muzzle) / T.bulletSpeed + AI_LIMITS.reactionTicks;
        p2 = { x: clamp(enemy.x + ev.x * ft, 0.5, map.W - 0.5), y: clamp(enemy.y + ev.y * ft, 0.5, map.H - 0.5) };
      }
      if (speed > 0.3) {
        const la = Math.atan2(p2.y - me.y, p2.x - me.x), l = traceShot(map, me, la, p2, me, ctx.v.mines);
        if (l) cands.push({ kind: "lead", angle: la, p: hitP(la, l.ticks, "lead"), ticks: l.ticks });
      }
      // banks only when there's no straight line (64 traces), or a habit asks
      if ((!cands.length && ss.bank > -3) || want === "bank_shot") {
        const b = this.bankSolution(ctx);
        if (b) cands.push({ kind: "bank", angle: b.angle, p: hitP(b.angle, b.ticks, "bank"), ticks: b.ticks });
      }
      const ms = this.mineShot(ctx, "mine");
      if (ms) cands.push({ kind: "mine_shot", angle: ms.angle, p: 0.85 });
      if (want === "shoot_their_mine") { const tm = this.mineShot(ctx, "theirs"); if (tm) cands.push({ kind: "their_mine", angle: tm.angle, p: 0.9 }); }
    }
    // shooting down a shell that's coming for me
    const th = (ctx.cache.threats || this.threats(ctx)).find((x) => x.b.owner !== this.me && x.t <= 36);
    if (th && (ss.block > -3 || want === "block_bullet")) {
      const b = th.b;
      let pt = { x: b.x, y: b.y };
      for (let k = 0; k < 4; k++) { const ft = Math.max(0, dist(me, pt) - T.muzzle) / T.bulletSpeed; pt = { x: b.x + b.vx * ft, y: b.y + b.vy * ft }; }
      cands.push({ kind: "block", angle: Math.atan2(pt.y - me.y, pt.x - me.x), p: 0.55 + 0.1 * (36 - th.t) / 36 });
    }
    const app = (kind) => {
      const x = kind === "mine_shot" ? (t.mine_style === "none" ? 0 : 1) : kind === "their_mine" ? 0 : ss[kind] ?? 0;
      let m = 1 + 0.25 * x;
      if (this.spec.signature === `${kind}_shot` || (this.spec.signature === "block_bullet" && kind === "block") || (this.spec.signature === "mines" && kind === "mine_shot")) m *= 1.3;
      if (want && want.startsWith(kind)) m *= 3;
      if (want === "shoot_their_mine" && kind === "their_mine") m *= 3;
      if (kind === this.aimKind) m *= 1.15; // keep tracking the same kind of shot
      return m;
    };
    for (const c of cands) c.v = c.p * app(c.kind);
    cands.sort((x, y) => y.v - x.v);
    const best = cands[0];
    // fire gate
    const left = shotsLeft(ctx.self), heat = ctx.self.heat;
    let need = clamp(0.2 + 0.06 * t.fire_discipline, 0.04, 0.5);
    // Firing slows the tank toward its shot, which is usually toward them. A
    // tank far from where its stance wants it pays for that, more the more
    // aggressive it is: rushers rush.
    const want_ = this.stanceRange, dNow = dist(me, enemy);
    if (want_ != null && t.aggression > 0 && dNow - want_ > 2) need += 0.06 * t.aggression;
    const keep = [0, 1, 1, 2][Math.max(0, Math.round(t.ammo_reserve))];
    if (t.ammo_reserve < 0) need = Math.max(0.05, need + 0.03 * t.ammo_reserve);
    if (best && best.kind !== "block" && keep && left <= keep) need += 0.25 * (keep - left + 1); // keep heat in hand for shooting shells down
    if (ctx.self.overheated) need = Infinity;
    if (this.kind === "all_in") need -= 0.15; else if (this.kind === "press") need -= 0.05;
    if (want) need = Math.min(need, 0.1);
    // The shot that overheats me leaves me slow and unable to fire for 2.5 s:
    // it has to count, habit or not. Shooting down a shell about to hit me is
    // the exception.
    if (best && left === 1 && !(best.kind === "block" && this.read(ctx, "threat_soon") < 0.4))
      need = Math.max(need, clamp(0.7 + 0.05 * t.ammo_reserve, 0.5, 0.85));
    let fire = false, veto = null;
    if (best) {
      fire = best.p >= need;
      // firing slows the tank toward the shot: don't, if I'm dodging that way from a shell about to land
      const dd = this.lastDodge && this.lastDodge.tick === ctx.s.tick ? this.lastDodge.dir : null;
      if (fire && best.kind !== "block" && dd && (dd[0] || dd[1]) && this.read(ctx, "threat_soon") < 0.35 &&
          (dd[0] * Math.cos(best.angle) + dd[1] * Math.sin(best.angle)) / Math.hypot(dd[0], dd[1]) > 0.3) {
        fire = false; veto = "dodging toward the shot";
      }
    }
    this.aimKind = best ? best.kind : null;
    const angle = best ? this.aimWithError(best.angle) : toEnemy;
    if (tr) tr.aim = { cands: cands.map(({ kind, p, v }) => ({ kind, p, v })), chosen: best ? best.kind : null, need, fire, veto, heat, overheated: ctx.self.overheated, angle: best ? best.angle : null, why: want ? `habit: ${habit.label}` : null };
    return { angle, fire };
  }

  // ---- mines channel
  mines(ctx, habit, tr) {
    const { s, me, enemy } = ctx, t = this.spec.traits;
    const cap = minesOut(s, this.me) >= T.mineCap;
    const ownClose = ctx.v.mines.some((m) => m.owner === this.me && dist(m, me) < 1.6);
    const canLay = !cap && !ownClose;
    let mine = false, why = null;
    if (this.canDetonate(ctx)) {
      const oldest = s.mines.find((m) => m.owner === this.me);
      if (enemy.alive && dist(oldest, enemy) < T.mineBlast - 0.2) { mine = true; why = "they're in my older mine's blast"; }
    }
    if (!mine && habit) {
      if (habit.response === "place_mine" && canLay) { mine = true; why = `habit: ${habit.label}`; }
      if (habit.response === "detonate" && this.canDetonate(ctx)) { mine = true; why = `habit: ${habit.label}`; }
    }
    if (!mine && canLay && enemy.alive) {
      const d = dist(me, enemy), approach = this.read(ctx, "enemy_approach"), sig = this.spec.signature === "mines";
      switch (t.mine_style) {
        case "trap": if (this.trapSpot && dist(me, this.trapSpot) < 0.6) { mine = true; why = "trap at the gap"; } break;
        case "wall": if (approach > 1.2 && d < (sig ? 8 : 6)) { mine = true; why = "they're coming: mine behind me"; } break;
        case "bomb": if (d < (sig ? 3.5 : 2.5)) { mine = true; why = "up close: drop and go"; } break;
      }
    }
    if (tr) tr.mines = { mine, why };
    return mine;
  }
}

// ================================================================ factory

export function makeAI(program, me, seed) {
  if (!isSpec(program)) throw new Error("not a tank spec");
  return new TemperamentAI(validateSpec(program).spec, me, seed);
}
export const isSpec = (p) => !!p && p.spec_version === SPEC_VERSION;

// A stored spec made ready to run, or null if it isn't one.
export function checkProgram(p) {
  return isSpec(p) ? validateSpec(p).spec : null;
}

// Every part of a spec in plain lines: traits, stances, habits.
export function describeFull(sp) {
  return [
    ...describeSpec(sp),
    ...sp.stances.map((st) => `Stance ${st.kind} (rank ${st.rank}, weight ${st.weight}): "${st.label}"${st.when.length ? " when " + st.when.map(considerationEn).join(" and ") : " always"}`),
    ...sp.habits.map((h) => `Habit "${h.label}": ${habitEn(h)}`),
  ];
}
