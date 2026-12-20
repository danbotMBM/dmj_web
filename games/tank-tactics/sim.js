// Tank Tactics — shared deterministic simulation.
//
// No DOM, no dependencies: runs in the browser (play) and in Node (verify).
// Units are tiles; time is fixed 60 ticks/s. Both tanks are driven by the same
// per-tick input format, whether a human or a Tactics produced it:
//   { mx: -1|0|1, my: -1|0|1, aim: radians, fire: bool, mine: bool }

// 0.4.0: house tanks run the temperament engine, and firing slows the tank
// toward the shot instead of stopping it. 0.5.0: heat and overheating replace
// the five-shell limit. Older replays would not match.
export const SIM_VERSION = "0.5.0";
export const TPS = 60;

export const T = {
  tankSpeed: 2.7 / TPS,          // tiles per tick (top speed)
  tankAccel: 2.7 / TPS / 12,     // ~0.2 s from standstill to top speed
  tankBrake: 2.7 / TPS / 8,      // ~0.13 s to coast to a stop
  bodyTurn: (540 * Math.PI / 180) / TPS, // hull swings round to face its heading
  bulletSpeed: 5.1 / TPS,
  bounces: 1,
  // Heat instead of a shell limit: each shot adds heatPerShot; reaching 1
  // overheats the tank, which can't fire and drives slower until it has
  // cooled all the way down.
  heatPerShot: 0.2,
  heatCool: 0.3 / TPS,           // per tick, normally (0.3 of the bar per second)
  overheatCool: 0.4 / TPS,       // per tick while overheated (2.5 s from full)
  overheatSpeed: 0.6,            // share of top speed while overheated
  fireCooldown: 12,              // ticks between shots (0.2 s); a press during it is buffered
  recoilTicks: 15,               // after firing, for this long (0.25 s)...
  recoilForward: 0.35,           // ...speed toward where it fired is cut to this share

  turretTurn: (270 * Math.PI / 180) / TPS,
  mineCap: 2,
  mineArm: 60,                   // ticks
  mineDetonateCooldown: 45,      // ticks between remote detonations (0.75 s)
  mineTrigger: 1.0,              // enemy tank centre within this of an armed mine (owners don't set off their own)
  mineBlast: 1.75,
  bulletVsMine: 0.4,             // a shell this close to a mine sets it off
  tankBody: 0.46,                // vs walls
  tankHit: 0.58,                 // vs bullets
  bulletHit: 0.32,               // vs tanks
  bulletWall: 0.12,              // vs walls
  bulletVsBullet: 0.28,          // centre distance at which two bullets cancel
  muzzle: 0.95,                  // bullet spawns this far from tank centre
  roundTicks: 90 * TPS,
  rounds: 3,
};

// ---------------------------------------------------------------- PRNG
// mulberry32: tiny, seedable, identical everywhere.
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- maps
// Interior is W x H tiles. The outer wall is added automatically. Every map is
// mirrored left/right so neither spawn has an advantage.
const W = 21, H = 13;

function mirror(rects) {
  const out = [];
  for (const r of rects) {
    out.push(r);
    const m = { x: W - r.x - r.w, y: r.y, w: r.w, h: r.h };
    if (Math.abs(m.x - r.x) > 1e-9) out.push(m);
  }
  return out;
}

export const MAPS = {
  open_box: {
    name: "Open Box",
    blurb: "Walls only around the edge. Open duelling and bank shots.",
    walls: [],
    gaps: [{ x: W / 2, y: H / 2 }],
  },
  twin_barriers: {
    name: "Twin Barriers",
    blurb: "Two barriers in the middle to use as cover.",
    walls: mirror([{ x: 6.5, y: 3.5, w: 1, h: 6 }]),
    gaps: [{ x: W / 2, y: 2 }, { x: W / 2, y: H - 2 }],
  },
  hallway: {
    name: "Hallway",
    blurb: "A wall splits the arena with one narrow gap. Crossing it is the main event.",
    walls: [
      { x: 10, y: 0, w: 1, h: 5.7 },
      { x: 10, y: 7.3, w: 1, h: 5.7 },
      ...mirror([{ x: 4.5, y: 5.5, w: 1, h: 2 }]),
    ],
    gaps: [{ x: W / 2, y: H / 2 }],
  },
};

export function buildMap(id) {
  const def = MAPS[id];
  if (!def) throw new Error("unknown map " + id);
  const t = 2; // outer wall thickness (only 1 tile is drawn)
  const walls = [
    { x: -t, y: -t, w: W + 2 * t, h: t, outer: true },
    { x: -t, y: H, w: W + 2 * t, h: t, outer: true },
    { x: -t, y: 0, w: t, h: H, outer: true },
    { x: W, y: 0, w: t, h: H, outer: true },
    ...def.walls,
  ];
  return {
    id, name: def.name, W, H, walls, gaps: def.gaps,
    spawns: [{ x: 2, y: H / 2, aim: 0 }, { x: W - 2, y: H / 2, aim: Math.PI }],
  };
}

// ---------------------------------------------------------------- geometry
export function circleHitsRect(x, y, r, w) {
  const cx = Math.max(w.x, Math.min(x, w.x + w.w));
  const cy = Math.max(w.y, Math.min(y, w.y + w.h));
  const dx = x - cx, dy = y - cy;
  return dx * dx + dy * dy < r * r;
}

export function circleHitsWalls(map, x, y, r) {
  for (const w of map.walls) if (circleHitsRect(x, y, r, w)) return true;
  return false;
}

// Push a circle out of one rect. Returns the corrected position.
function pushOut(x, y, r, w) {
  const cx = Math.max(w.x, Math.min(x, w.x + w.w));
  const cy = Math.max(w.y, Math.min(y, w.y + w.h));
  let dx = x - cx, dy = y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return [x, y];
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    return [cx + (dx / d) * r, cy + (dy / d) * r];
  }
  // centre inside the rect: push out along the shallowest side
  const l = x - w.x, rt = w.x + w.w - x, t = y - w.y, b = w.y + w.h - y;
  const m = Math.min(l, rt, t, b);
  if (m === l) return [w.x - r, y];
  if (m === rt) return [w.x + w.w + r, y];
  if (m === t) return [x, w.y - r];
  return [x, w.y + w.h + r];
}

// Segment vs axis-aligned rect, expanded by pad. True if they intersect.
export function segHitsRect(x0, y0, x1, y1, w, pad = 0) {
  const minX = w.x - pad, maxX = w.x + w.w + pad, minY = w.y - pad, maxY = w.y + w.h + pad;
  const dx = x1 - x0, dy = y1 - y0;
  // Liang-Barsky over the four sides, unrolled (no per-call arrays).
  const c = { t0: 0, t1: 1 };
  return clip(-dx, x0 - minX, c) && clip(dx, maxX - x0, c) && clip(-dy, y0 - minY, c) && clip(dy, maxY - y0, c);
}
function clip(p, q, c) {
  if (Math.abs(p) < 1e-12) return !(q < 0);
  const r = q / p;
  if (p < 0) { if (r > c.t1) return false; if (r > c.t0) c.t0 = r; }
  else { if (r < c.t0) return false; if (r < c.t1) c.t1 = r; }
  return true;
}

export function lineOfSight(map, ax, ay, bx, by, pad = 0) {
  for (const w of map.walls) if (segHitsRect(ax, ay, bx, by, w, pad)) return false;
  return true;
}

// ---------------------------------------------------------------- bullets
// One tick of bullet motion against walls. Mutates b. Returns false if the
// bullet is used up. Shared with the AI's ricochet ray-casting so predictions
// match the real thing exactly.
export function stepBullet(map, b) {
  const nx = b.x + b.vx, ny = b.y + b.vy;
  let hit = null;
  for (const w of map.walls) if (circleHitsRect(nx, ny, T.bulletWall, w)) { hit = w; break; }
  if (!hit) { b.x = nx; b.y = ny; return true; }
  if (b.bounces <= 0) return false;
  b.bounces--;
  // Which face? Whichever axis was clear before this step.
  const xClear = !circleHitsRect(nx, b.y, T.bulletWall, hit);
  const yClear = !circleHitsRect(b.x, ny, T.bulletWall, hit);
  if (xClear && !yClear) b.vy = -b.vy;
  else if (yClear && !xClear) b.vx = -b.vx;
  else { b.vx = -b.vx; b.vy = -b.vy; } // corner
  return true;
}

// ---------------------------------------------------------------- state
function newTank(i, spawn) {
  return {
    id: i, x: spawn.x, y: spawn.y, vx: 0, vy: 0,
    body: spawn.aim, turret: spawn.aim, alive: true,
    cooldown: 0, shots: 0,
    fireBuf: 0,        // ticks a buffered fire press stays live
    recoil: 0,         // ticks of recoil left (slower toward recoilX/Y, the last shot's direction)
    recoilX: 0, recoilY: 0,
    heat: 0,           // 0..1; firing adds heatPerShot
    overheated: false, // hit 1: no firing and slower until heat is back to 0
    detonateCooldown: 0,
  };
}

export function createMatch(mapId, seed) {
  const map = buildMap(mapId);
  const s = {
    simVersion: SIM_VERSION, map, seed: seed >>> 0,
    round: 0, wins: [0, 0], draws: 0, results: [],
    over: false, matchResult: null,
  };
  startRound(s);
  return s;
}

export function startRound(s) {
  s.round++;
  s.tick = 0;
  s.tanks = [newTank(0, s.map.spawns[0]), newTank(1, s.map.spawns[1])];
  s.bullets = [];
  s.mines = [];
  s.blasts = [];
  s.nextId = 1;
  s.roundOver = false;
  s.roundResult = null; // 0 | 1 | "draw"
  s.events = [];
}

// Shots this tank can fire before it overheats (0 while overheated).
export function shotsLeft(t) {
  if (t.overheated) return 0;
  return Math.max(1, Math.ceil((1 - t.heat) / T.heatPerShot - 1e-9));
}

export function bulletsOut(s, owner) {
  let n = 0;
  for (const b of s.bullets) if (b.owner === owner) n++;
  return n;
}

export function minesOut(s, owner) {
  let n = 0;
  for (const m of s.mines) if (m.owner === owner) n++;
  return n;
}

function angleDiff(a, b) {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
export { angleDiff };

// Velocity eases toward the commanded direction instead of snapping to it:
// accelerate toward the target, brake harder when there's no input.
// Top speed in a direction while recoiling: the part toward the shot is cut.
export function recoilTarget(tx, ty, recoil, rx, ry) {
  if (recoil <= 0) return [tx, ty];
  const along = tx * rx + ty * ry;
  if (along <= 0) return [tx, ty];
  const k = along * (1 - T.recoilForward);
  return [tx - k * rx, ty - k * ry];
}

function moveTank(s, t, mx, my) {
  let dx = mx, dy = my;
  if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }
  const top = T.tankSpeed * (t.overheated ? T.overheatSpeed : 1);
  const [tx, ty] = recoilTarget(dx * top, dy * top, t.recoil, t.recoilX, t.recoilY);
  const ex = tx - t.vx, ey = ty - t.vy, e = Math.hypot(ex, ey);
  const rate = dx || dy ? T.tankAccel : T.tankBrake;
  if (e <= rate) { t.vx = tx; t.vy = ty; }
  else { t.vx += (ex / e) * rate; t.vy += (ey / e) * rate; }
  if (dx || dy) {
    const d = angleDiff(t.body, Math.atan2(dy, dx));
    t.body += Math.max(-T.bodyTurn, Math.min(T.bodyTurn, d));
  }
  const r = T.tankBody;
  // axis-separated so tanks slide along walls
  const ox = t.x, oy = t.y;
  let x = t.x + t.vx, y = t.y;
  for (const w of s.map.walls) [x, y] = pushOut(x, y, r, w);
  y += t.vy;
  for (const w of s.map.walls) [x, y] = pushOut(x, y, r, w);
  t.x = x; t.y = y;
  // a wall soaks up the velocity going into it
  t.vx = x - ox; t.vy = y - oy;
}

function explode(s, m) {
  s.blasts.push({ x: m.x, y: m.y, ttl: 30 });
  s.events.push({ type: "blast", x: m.x, y: m.y });
  for (const t of s.tanks) {
    // The blast hits every tank in range, the one that laid it included.
    if (t.alive && Math.hypot(t.x - m.x, t.y - m.y) < T.mineBlast) {
      t.alive = false;
      s.events.push({ type: "kill", tank: t.id, by: "mine" });
    }
  }
  s.bullets = s.bullets.filter((b) => Math.hypot(b.x - m.x, b.y - m.y) >= T.mineBlast);
  // chain reaction
  const rest = s.mines.filter((o) => o !== m);
  s.mines = rest;
  for (const o of rest) {
    if (s.mines.includes(o) && Math.hypot(o.x - m.x, o.y - m.y) < T.mineBlast) explode(s, o);
  }
}

// Advance one tick. inputs = [input0, input1].
export function step(s, inputs) {
  if (s.roundOver || s.over) return;
  s.events = [];
  s.tick++;


  // tanks: turret, move, mine, fire
  for (const t of s.tanks) {
    if (!t.alive) continue;
    const inp = inputs[t.id] || {};
    if (typeof inp.aim === "number" && isFinite(inp.aim)) {
      const d = angleDiff(t.turret, inp.aim);
      t.turret += Math.max(-T.turretTurn, Math.min(T.turretTurn, d));
    }
    // Recoil: for a moment after firing the tank is slow to drive toward its shot.
    moveTank(s, t, Math.sign(inp.mx || 0), Math.sign(inp.my || 0));
    if (t.recoil > 0) t.recoil--;
    if (t.cooldown > 0) t.cooldown--;
    if (t.detonateCooldown > 0) t.detonateCooldown--;
    if (t.heat > 0) {
      t.heat = Math.max(0, t.heat - (t.overheated ? T.overheatCool : T.heatCool));
      if (t.heat === 0 && t.overheated) { t.overheated = false; s.events.push({ type: "cooled", tank: t.id }); }
    }

    // Mine button: lay a mine, or with both out, remote-detonate the older one.
    if (inp.mine) {
      if (minesOut(s, t.id) < T.mineCap) {
        s.mines.push({ id: s.nextId++, owner: t.id, x: t.x, y: t.y, age: 0 });
        s.events.push({ type: "mine", tank: t.id });
      } else if (t.detonateCooldown === 0) {
        const oldest = s.mines.find((m) => m.owner === t.id); // mines are kept in lay order
        t.detonateCooldown = T.mineDetonateCooldown;
        s.events.push({ type: "detonate", tank: t.id });
        explode(s, oldest);
      }
    }
    // A press during the cooldown (or while every shell is out) is held for
    // one cooldown's worth of ticks and fires as soon as it can.
    if (inp.fire) t.fireBuf = T.fireCooldown + 1;
    if (t.fireBuf > 0) t.fireBuf--;
    if (t.fireBuf > 0 && t.cooldown === 0 && !t.overheated) {
      t.fireBuf = 0;
      const cx = Math.cos(t.turret), cy = Math.sin(t.turret);
      // the kick: speed toward the shot drops at once, and stays down while the recoil lasts
      t.recoil = T.recoilTicks; t.recoilX = cx; t.recoilY = cy;
      const along = t.vx * cx + t.vy * cy;
      if (along > 0) { t.vx -= along * (1 - T.recoilForward) * cx; t.vy -= along * (1 - T.recoilForward) * cy; }
      const bx = t.x + cx * T.muzzle, by = t.y + cy * T.muzzle;
      t.cooldown = T.fireCooldown;
      t.heat += T.heatPerShot;
      if (t.heat >= 1 - 1e-9) { t.heat = 1; t.overheated = true; t.fireBuf = 0; s.events.push({ type: "overheat", tank: t.id }); }
      // Barrel poking through a wall: the shell fizzles.
      if (lineOfSight(s.map, t.x, t.y, bx, by, T.bulletWall)) {
        const shell = {
          id: s.nextId++, owner: t.id, x: bx, y: by,
          vx: cx * T.bulletSpeed, vy: cy * T.bulletSpeed, bounces: T.bounces,
        };
        s.bullets.push(shell);
        t.shots++;
        s.events.push({ type: "fire", tank: t.id });
      } else {
        s.events.push({ type: "fizzle", tank: t.id });
      }
    }
  }

  // tank vs tank: simple separation
  const [a, b] = s.tanks;
  if (a.alive && b.alive) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = 2 * T.tankBody;
    if (d < min && d > 1e-9) {
      const push = (min - d) / 2, ux = dx / d, uy = dy / d;
      a.x -= ux * push; a.y -= uy * push;
      b.x += ux * push; b.y += uy * push;
      for (const t of s.tanks) for (const w of s.map.walls) [t.x, t.y] = pushOut(t.x, t.y, T.tankBody, w);
    }
  }

  // bullets: move + walls
  s.bullets = s.bullets.filter((bl) => {
    const ok = stepBullet(s.map, bl);
    if (!ok) s.events.push({ type: "pop", x: bl.x, y: bl.y });
    return ok;
  });

  // bullet vs bullet
  const dead = new Set();
  for (let i = 0; i < s.bullets.length; i++) {
    for (let j = i + 1; j < s.bullets.length; j++) {
      const p = s.bullets[i], q = s.bullets[j];
      if (Math.hypot(p.x - q.x, p.y - q.y) < T.bulletVsBullet) {
        dead.add(p); dead.add(q);
        s.events.push({ type: "clash", x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      }
    }
  }

  // bullet vs tank
  for (const bl of s.bullets) {
    if (dead.has(bl)) continue;
    for (const t of s.tanks) {
      if (!t.alive) continue;
      if (Math.hypot(bl.x - t.x, bl.y - t.y) < T.tankHit + T.bulletHit) {
        t.alive = false;
        dead.add(bl);
        s.events.push({ type: "kill", tank: t.id, by: bl.owner === t.id ? "self" : "bullet" });
      }
    }
  }

  // bullet vs mine: a shell that reaches a mine sets it off and is spent
  const shotMines = [];
  for (const bl of s.bullets) {
    if (dead.has(bl)) continue;
    const m = s.mines.find((o) => Math.hypot(bl.x - o.x, bl.y - o.y) < T.bulletVsMine);
    if (m) { dead.add(bl); if (!shotMines.includes(m)) shotMines.push(m); }
  }
  s.bullets = s.bullets.filter((bl) => !dead.has(bl));
  for (const m of shotMines) if (s.mines.includes(m)) explode(s, m);

  // mines: arm, then wait (no fuse) for an enemy tank to come near
  for (const m of [...s.mines]) {
    if (!s.mines.includes(m)) continue;
    m.age++;
    let go = false;
    if (m.age >= T.mineArm) {
      for (const t of s.tanks) {
        if (t.alive && t.id !== m.owner && Math.hypot(t.x - m.x, t.y - m.y) < T.mineTrigger) go = true;
      }
    }
    if (go) explode(s, m);
  }
  for (const bl of s.blasts) bl.ttl--;
  s.blasts = s.blasts.filter((bl) => bl.ttl > 0);

  // round end
  const alive0 = s.tanks[0].alive, alive1 = s.tanks[1].alive;
  let result = null;
  if (!alive0 && !alive1) result = "draw";
  else if (!alive0) result = 1;
  else if (!alive1) result = 0;
  else if (s.tick >= T.roundTicks) result = "draw";
  if (result !== null) endRound(s, result);
}

function endRound(s, result) {
  s.roundOver = true;
  s.roundResult = result;
  s.results.push(result);
  if (result === "draw") s.draws++;
  else s.wins[result]++;
  const need = Math.floor(T.rounds / 2) + 1;
  // Two drawn rounds in a row end the battle early.
  const n = s.results.length;
  const twoDraws = n >= 2 && s.results[n - 1] === "draw" && s.results[n - 2] === "draw";
  if (s.wins[0] >= need || s.wins[1] >= need || s.round >= T.rounds || twoDraws) {
    s.over = true;
    s.matchResult = s.wins[0] > s.wins[1] ? 0 : s.wins[1] > s.wins[0] ? 1 : "draw";
  }
}
