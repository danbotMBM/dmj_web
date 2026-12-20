// Tiny Tanks: bouncing shells, mines and a closing tape line.
import { RNG, rotate, DT, THINK_EVERY, TAU, clamp, dist, norm, ramp, angDiff } from "../engine/core.js";
import { Brain, validateSpec } from "../engine/brain.js";

export const manifest = {
  id: "tanks", name: "Tiny Tanks", teams: false, min: 2, max: 10,
  goal: "Be the last tank rolling.",
  rules: ["Shells bounce off walls.", "Run out of armor and you're out.", "The tape line closes in. Stay inside it."],
  classes: [
    { id: "scout", name: "Scout", desc: "Fast, thin armor, quick gun.", speed: 3, hp: 3, reload: 1.7, shell: 4.8, bounces: 1, mines: 1, blast: 1.5 },
    { id: "bruiser", name: "Bruiser", desc: "Slow, thick armor.", speed: 2, hp: 5, reload: 2.4, shell: 4.4, bounces: 1, mines: 1, blast: 1.5 },
    { id: "sapper", name: "Sapper", desc: "Three big mines.", speed: 2.5, hp: 4, reload: 2, shell: 4.7, bounces: 1, mines: 3, blast: 2.1 },
    { id: "marksman", name: "Marksman", desc: "Fast shells that bounce twice. Slow reload.", speed: 2.3, hp: 4, reload: 3.3, shell: 7.2, bounces: 2, mines: 0, blast: 1.5 },
  ],
  dials: {
    aggression: { desc: "pushes toward enemies instead of keeping away", up: ["aggress", "attack", "charge", "hunt", "rush", "push", "fight", "reckless"], down: ["passive", "defens", "surviv", "camp", "peaceful"] },
    caution: { desc: "dodges earlier, hides when hurt", up: ["careful", "cautious", "safe", "surviv", "dodge", "protect"], down: ["reckless", "risk", "yolo", "fearless", "brave", "crazy"] },
    trigger: { desc: "fires at poor chances rather than waiting for sure shots", up: ["spray", "shoot a lot", "constantly", "spam", "trigger", "keep firing", "shoot everything"], down: ["sure shot", "only shoot when", "accurate", "patient", "precise", "save shells", "conserve"] },
    bank_shots: { desc: "likes bouncing shells off walls", up: ["bank", "bounc", "ricochet", "trick shot", "off the wall"], down: ["direct shot", "straight"] },
    mines: { desc: "how freely it lays mines", up: ["mine", "trap", "bomb"], down: [] },
  },
  actions: {
    attack: { label: "attack", desc: "close in on the target with a clear line and shoot", dials: { aggression: 1, caution: -0.4 }, words: ["attack", "charge", "rush", "push", "chase", "hunt"] },
    keep_range: { label: "keep range", desc: "shoot from far away", dials: { aggression: -0.3, caution: 0.3 }, words: ["range", "distance", "snipe", "far away", "from afar"] },
    take_cover: { label: "take cover", desc: "get behind blocks, out of everyone's sight", dials: { caution: 1, aggression: -0.8 }, words: ["hide", "cover", "camp", "behind"] },
    flank: { label: "flank", desc: "circle round behind the target's gun", dials: { aggression: 0.5 }, words: ["flank", "sneak", "circle", "surprise"] },
    lay_mine: { label: "lay a mine", desc: "drop a mine here and drive off", dials: { mines: 1 }, words: ["mine", "trap"] },
    run: { label: "run", desc: "get away from the nearest enemies", dials: { caution: 0.8, aggression: -1 }, words: ["run", "flee", "retreat", "escape", "back off"] },
  },
  readings: {
    armor: { desc: "my armor left", lo: 0, hi: 8, mid: 2, words: ["armor", "health", "hurt", "damaged", "low", "hit", "dying"], highWords: ["full"] },
    enemy_distance: { desc: "tiles to my target", lo: 0, hi: 25, mid: 4, words: ["close", "near", "far", "distance"], highWords: ["far"] },
    target_armor: { desc: "my target's armor left", lo: 0, hi: 8, mid: 2, words: ["they are weak", "they're weak", "enemy is weak", "they are hurt"] },
    tanks_left: { desc: "tanks still rolling, me included", lo: 1, hi: 10, mid: 3, words: ["left", "remain", "final", "last", "few"], lowWords: ["left", "few", "last", "final"] },
    time: { desc: "seconds since the start", lo: 0, hi: 120, mid: 30, high: true, words: ["seconds", "later", "time", "end"], highWords: ["after", "end"] },
    zone_distance: { desc: "tiles to the tape line (negative = outside)", lo: -10, hi: 15, mid: 2, words: ["tape", "line", "zone", "shrink"] },
  },
  ideas: ["Hide until there are three left, then attack.", "Bounce shells off walls at whoever is winning.", "Lay mines everywhere and run.", "Rush Green straight away, never retreat."],
};

const R = 0.4, SR = 0.11, MAX_SHELLS = 3;
export const zoneSecs = (n) => ({ start: 18 + n, end: 62 + n * 2.2 });

export function create({ players, seed = 1, demo = false, map = null }) { return new Tanks(players, seed, demo, map); }

class Tanks {
  constructor(players, seed, demo, map) {
    this.man = manifest; this.demo = demo; this.rng = new RNG(seed); this.n = players.length;
    this.t = 0; this.tick = 0; this.over = false; this.events = []; this.shells = []; this.mines = []; this.outOrder = []; this.sid = 1;
    if (map) { this.W = map[0].length; this.H = map.length; this.wall = map.map((r) => [...r].map((c) => c === "#")); this.spawns = null; }
    else this.buildMap();
    this.cx = this.W / 2; this.cy = this.H / 2; 
    this.zs = zoneSecs(this.n);
    const spare = demo ? 0 : [0, 0, 3, 2, 1, 1][this.n] || 0; // small games get thicker armor, so they last
    const seat = this.rng.shuffle(players.map((_, i) => i)); // who starts where is drawn, not given
    this.players = players.map((p, i) => {
      const c = manifest.classes.find((k) => k.id === p.cls) || manifest.classes[0], s = this.spawns ? this.spawns[seat[i]] : { x: 2 + i * 3, y: this.H / 2 };
      const a = Math.atan2(this.cy - s.y, this.cx - s.x);
      return { ...p, i, phase: seat.indexOf(i), c, x: s.x, y: s.y, vx: 0, vy: 0, mx: 0, my: 0, body: a, turret: a, hp: c.hp + spare, hpMax: c.hp + spare, mines: c.mines, reload: 1 + i * 0.05, mineCd: 3, shells: 0,
        out: false, kos: 0, burn: 0, hurtAt: -9, intent: null, goal: null, goalAt: -9, seen: {} , aim: null, aimErr: 0 };
    });
    for (const p of this.players) { p.brain = new Brain(manifest, validateSpec(manifest, p.spec), new RNG(seed * 37 + p.i * 991 + 3)); p.rng = new RNG(seed * 41 + p.i * 613 + 5); }
  }
  emit(type, o = {}) { this.events.push({ type, ...o }); }
  solid(cx, cy) { return cx < 0 || cy < 0 || cx >= this.W || cy >= this.H || this.wall[cy][cx]; }
  buildMap() {
    const n = this.n, W = (this.W = Math.round(14 + n * 1.2) & ~1), H = (this.H = Math.round(9.5 + n * 0.85) | 1), rng = this.rng;
    this.spawns = Array.from({ length: n }, (_, i) => { const a = ((i + 0.5) / n) * TAU; return { x: Math.round(W / 2 + Math.cos(a) * (W / 2 - 2) - 0.5) + 0.5, y: Math.round(H / 2 + Math.sin(a) * (H / 2 - 2) - 0.5) + 0.5 }; });
    for (let tries = 0; tries < 200; tries++) {
      const w = Array.from({ length: H }, () => Array(W).fill(false));
      const want = W * H * 0.13; let count = 0;
      for (let k = 0; k < 200 && count < want; k++) {
        const len = 2 + rng.int(3), horiz = rng.next() < 0.5, x0 = 1 + rng.int(W - 2), y0 = 1 + rng.int(H - 2);
        const cells = Array.from({ length: len }, (_, j) => [x0 + (horiz ? j : 0), y0 + (horiz ? 0 : j)]);
        if (cells.some(([x, y]) => x < 1 || y < 1 || x >= W - 1 || y >= H - 1 || w[y][x] || this.spawns.some((s) => Math.hypot(s.x - x - 0.5, s.y - y - 0.5) < 1.9 || Math.hypot(W - s.x - x - 0.5, H - s.y - y - 0.5) < 1.9))) continue;
        for (const [x, y] of cells) { if (!w[y][x]) count++; w[y][x] = true; if (!w[H - 1 - y][W - 1 - x]) count++; w[H - 1 - y][W - 1 - x] = true; }
      }
      w[(H - 1) / 2][W / 2] = w[(H - 1) / 2][W / 2 - 1] = false;
      this.wall = w;
      const f = this.field(Math.floor(this.spawns[0].x), Math.floor(this.spawns[0].y));
      let open = true;
      for (let y = 0; y < H && open; y++) for (let x = 0; x < W; x++) if (!w[y][x] && f[y * W + x] > 9998) { open = false; break; }
      if (open) return;
    }
    this.wall = Array.from({ length: H }, () => Array(W).fill(false));
  }
  /** Walking distance from every cell to (gx, gy). */
  field(gx, gy) {
    const { W, H } = this, f = new Float32Array(W * H).fill(9999), q = [gy * W + gx]; f[q[0]] = 0;
    for (let h = 0; h < q.length; h++) {
      const c = q[h], x = c % W, y = (c / W) | 0, d = f[c] + 1;
      if (x > 0 && !this.wall[y][x - 1] && f[c - 1] > d) { f[c - 1] = d; q.push(c - 1); }
      if (x < W - 1 && !this.wall[y][x + 1] && f[c + 1] > d) { f[c + 1] = d; q.push(c + 1); }
      if (y > 0 && !this.wall[y - 1][x] && f[c - W] > d) { f[c - W] = d; q.push(c - W); }
      if (y < H - 1 && !this.wall[y + 1][x] && f[c + W] > d) { f[c + W] = d; q.push(c + W); }
    }
    return f;
  }
  /** Straight line free of walls for something of half-width w. */
  clear(ax, ay, bx, by, w = 0) {
    const d = Math.hypot(bx - ax, by - ay), k = Math.ceil(d / 0.2), nx = -(by - ay) / (d || 1) * w, ny = (bx - ax) / (d || 1) * w;
    for (let i = 0; i <= k; i++) { const x = ax + ((bx - ax) * i) / (k || 1), y = ay + ((by - ay) * i) / (k || 1);
      if (this.solid(Math.floor(x + nx), Math.floor(y + ny)) || (w && this.solid(Math.floor(x - nx), Math.floor(y - ny)))) return false; }
    return true;
  }
  /** The tape is an ellipse shaped like the arena: 1 touches the corners, 0 is closed. */
  get zoneK() { return this.demo ? (this.demoZone ?? 9) : 1 - ramp(this.t, this.zs.start, this.zs.end); }
  zoneAt(x, y) { return Math.hypot((x - this.cx) / this.cx, (y - this.cy) / this.cy) / Math.SQRT2; }
  /** Roughly how many tiles inside the tape, as it will be in 4 s. */
  zoneGap(x, y) { return (this.zoneAhead - this.zoneAt(x, y)) * (this.cx + this.cy) * 0.7; }
  alive() { return this.players.filter((p) => !p.out); }

  step() {
    if (this.over) return;
    this.t += DT; this.tick++;
    if (this.endAt) { this.moveShells(); if (this.t > this.endAt) { this.over = true; this.emit("over"); } return; }
    if (!this.demo && !this.zoneSaid && this.t > this.zs.start - 2) { this.zoneSaid = true; this.emit("say", { text: "The tape is closing in!" }); }
    const live = rotate(this.alive(), this.tick);
    for (const p of live) if ((this.tick + p.phase) % THINK_EVERY === 0) this.think(p);
    for (const p of live) this.drive(p, live);
    this.moveShells();
    this.tickMines();
    const dead = [];
    for (const p of live) {
      if (this.zoneAt(p.x, p.y) > this.zoneK) { p.burn += DT; if (p.burn > 1.8) { p.burn = 0; this.hurt(p, null, "tape"); } } else p.burn = Math.max(0, p.burn - DT);
      if (p.hp <= 0 && !p.out) dead.push(p);
    }
    for (const p of dead) { p.out = true; p.intent = null; this.emit("out", { id: p.id, x: p.x, y: p.y, by: p.hitBy?.id, text: p.hitBy && p.hitBy !== p ? `${p.hitBy.name} takes out ${p.name}` : p.hitBy === p ? `${p.name} hit their own tank` : `The tape got ${p.name}` }); }
    if (dead.length) this.outOrder.push(dead);
    const left = this.alive();
    if (!this.demo && left.length <= 1) { if (left[0]) this.outOrder.push([left[0]]); this.endAt = this.t + 2.5; }
  }
  hurt(p, by, how) {
    if (p.hp <= 0 || this.t - p.hurtAt < 1.1) return; // a moment of safety after a hit
    p.hp--; p.hurtAt = this.t; p.hitBy = by;
    if (by && by !== p && p.hp <= 0) by.kos++;
    this.emit("hurt", { id: p.id, x: p.x, y: p.y, how });
  }
  drive(p, live) {
    const sp = p.c.speed * (this.t - p.hurtAt < 0.4 ? 0.5 : 1), l = Math.hypot(p.mx, p.my);
    const tx = l > 0.01 ? (p.mx / Math.max(1, l)) * sp : 0, ty = l > 0.01 ? (p.my / Math.max(1, l)) * sp : 0;
    p.vx += (tx - p.vx) * Math.min(1, DT * 9); p.vy += (ty - p.vy) * Math.min(1, DT * 9);
    p.x += p.vx * DT; p.y += p.vy * DT;
    if (Math.hypot(p.vx, p.vy) > 0.3) { let d = angDiff(p.body, Math.atan2(p.vy, p.vx)); if (Math.abs(d) > Math.PI / 2) d = angDiff(p.body, Math.atan2(-p.vy, -p.vx)); p.body += d * Math.min(1, DT * 8); }
    p.turret += clamp(angDiff(p.turret, p.aimA ?? p.turret), -7 * DT, 7 * DT);
    p.reload -= DT; p.mineCd -= DT;
    for (const q of live) if (q !== p && !q.out) { const d = dist(p, q); if (d < R * 2 && d > 1e-6) { const k = (R * 2 - d) / 2, nx = (p.x - q.x) / d, ny = (p.y - q.y) / d; p.x += nx * k; p.y += ny * k; q.x -= nx * k; q.y -= ny * k; this.unwall(q); } }
    this.unwall(p);
    if (p.fireNow && Math.abs(angDiff(p.turret, p.aimA)) < 0.06) this.fire(p);
  }
  unwall(p) {
    p.x = clamp(p.x, R, this.W - R); p.y = clamp(p.y, R, this.H - R);
    for (let y = Math.floor(p.y - R); y <= Math.floor(p.y + R); y++) for (let x = Math.floor(p.x - R); x <= Math.floor(p.x + R); x++) {
      if (!this.solid(x, y)) continue;
      const nx = clamp(p.x, x, x + 1), ny = clamp(p.y, y, y + 1), dx = p.x - nx, dy = p.y - ny, d = Math.hypot(dx, dy);
      if (d < R && d > 1e-6) { p.x += (dx / d) * (R - d); p.y += (dy / d) * (R - d); }
    }
  }
  fire(p) {
    p.fireNow = false;
    if (p.reload > 0 || p.shells >= MAX_SHELLS || p.out) return;
    const a = p.turret, x = p.x + Math.cos(a) * 0.62, y = p.y + Math.sin(a) * 0.62;
    if (!this.clear(p.x, p.y, x, y)) return;
    p.reload = p.c.reload; p.shells++;
    p.vx -= Math.cos(a) * 1.2; p.vy -= Math.sin(a) * 1.2;
    this.shells.push({ id: this.sid++, p, x, y, vx: Math.cos(a) * p.c.shell, vy: Math.sin(a) * p.c.shell, left: p.c.bounces, age: 0 });
    this.emit("fire", { id: p.id, x, y, a });
  }
  /** One shell sub-step with wall bounces. Returns false when it is spent. */
  fly(s, dt) {
    let x = s.x + s.vx * dt;
    if (this.solid(Math.floor(x + Math.sign(s.vx) * SR), Math.floor(s.y))) { if (s.left-- <= 0) return false; s.vx = -s.vx; x = s.x; s.hit = true; }
    s.x = x;
    let y = s.y + s.vy * dt;
    if (this.solid(Math.floor(s.x), Math.floor(y + Math.sign(s.vy) * SR))) { if (s.left-- <= 0) return false; s.vy = -s.vy; y = s.y; s.hit = true; }
    s.y = y; return true;
  }
  moveShells() {
    for (const s of this.shells) {
      s.age += DT;
      for (let k = 0; k < 2 && !s.dead; k++) {
        s.hit = false;
        if (!this.fly(s, DT / 2)) { s.dead = true; this.emit("spark", { x: s.x, y: s.y }); break; }
        if (s.hit) this.emit("bounce", { x: s.x, y: s.y });
        for (const q of this.players) if (!q.out && (q !== s.p || s.age > 0.25) && Math.hypot(q.x - s.x, q.y - s.y) < R + SR) { s.dead = true; if (!this.endAt) this.hurt(q, s.p, "shell"); break; }
        for (const m of this.mines) if (!m.dead && Math.hypot(m.x - s.x, m.y - s.y) < 0.35) { s.dead = true; m.fuse = 0; }
      }
    }
    for (let i = 0; i < this.shells.length; i++) for (let j = i + 1; j < this.shells.length; j++) { const a = this.shells[i], b = this.shells[j]; if (!a.dead && !b.dead && Math.hypot(a.x - b.x, a.y - b.y) < SR * 2.4) { a.dead = b.dead = true; this.emit("spark", { x: a.x, y: a.y }); } }
    this.shells = this.shells.filter((s) => { if (s.dead) s.p.shells--; return !s.dead; });
  }
  tickMines() {
    for (const m of this.mines) {
      m.age += DT; m.fuse -= DT;
      if (m.age > 1 && m.fuse > 0.45 && this.players.some((q) => !q.out && q !== m.p && Math.hypot(q.x - m.x, q.y - m.y) < 1)) m.fuse = 0.45;
      if (m.fuse <= 0) { m.dead = true; this.emit("boom", { x: m.x, y: m.y, r: m.p.c.blast }); for (const q of this.players) if (!q.out && Math.hypot(q.x - m.x, q.y - m.y) < m.p.c.blast + R * 0.5) this.hurt(q, m.p, "mine"); for (const o of this.mines) if (!o.dead && Math.hypot(o.x - m.x, o.y - m.y) < m.p.c.blast) o.fuse = Math.min(o.fuse, 0.1); }
    }
    this.mines = this.mines.filter((m) => !m.dead);
  }

  /** Where the target will be when a shell gets there, from what I saw 200 ms ago. */
  lead(p, q, pathLen) { const t = pathLen / p.c.shell; return { x: q.x - q.vx * 0.2 + q.vx * Math.min(t, 1.2) * 0.85, y: q.y - q.vy * 0.2 + q.vy * Math.min(t, 1.2) * 0.85 }; }
  findShot(p, foes) {
    const d = p.brain.dial; let best = null;
    for (const q of foes) {
      const pref = q === p.target ? 1 : 0.65, dq = dist(p, q);
      if (dq > 14) continue;
      const at = this.lead(p, q, dq);
      if (this.clear(p.x, p.y, at.x, at.y, SR)) { const s = pref * ramp(dq, 15, 1.5) * (1 - 0.06 * d.bank_shots); if (!best || s > best.s) best = { s, a: Math.atan2(at.y - p.y, at.x - p.x), q, bank: false }; }
    }
    if (!best || d.bank_shots > 0.5) {
      const off = p.rng.range(0, TAU / 40);
      for (let k = 0; k < 40; k++) {
        const a = off + (k / 40) * TAU, s = { x: p.x + Math.cos(a) * 0.62, y: p.y + Math.sin(a) * 0.62, vx: Math.cos(a), vy: Math.sin(a), left: p.c.bounces };
        if (!this.clear(p.x, p.y, s.x, s.y)) continue;
        let len = 0.6, bounced = false;
        for (let i = 0; i < 70; i++) {
          s.hit = false; if (!this.fly(s, 0.2)) break; len += 0.2; if (s.hit) bounced = true;
          if (!bounced) continue;
          if (Math.hypot(s.x - p.x, s.y - p.y) < 0.7) break;       // would come back at me
          const q = foes.find((f) => { const at = this.lead(p, f, len); return Math.hypot(at.x - s.x, at.y - s.y) < 0.38; });
          if (q) { const v = (q === p.target ? 1 : 0.65) * ramp(len, 14, 2) * (0.62 + 0.16 * d.bank_shots); if (!best || v > best.s) best = { s: v, a, q, bank: true }; break; }
        }
      }
    }
    return best;
  }
  bestCell(p, score) {
    let best = null, top = -1e9;
    for (let k = 0; k < 36; k++) {
      const x = p.rng.int(this.W), y = p.rng.int(this.H); if (this.solid(x, y)) continue;
      const c = { x: x + 0.5, y: y + 0.5 }, zd = this.zoneGap(c.x, c.y);
      const s = score(c) - 0.18 * dist(p, c) + (zd < 0.8 ? -6 + zd * 2 : 0); if (s > top) { top = s; best = c; }
    }
    return best;
  }
  get zoneAhead() { return this.demo ? 99 : 1 - ramp(this.t + 4, this.zs.start, this.zs.end); }

  think(p) {
    p.mx = p.my = 0;
    const foes = this.alive().filter((q) => q !== p), b = p.brain, d = b.dial;
    if (!foes.length) return;
    const maxK = Math.max(1, ...foes.map((q) => q.kos));
    p.target = b.pickTarget(foes.map((q) => ({ p: q, d: dist(p, q), lead: q.kos / maxK, power: q.hp / 5 })), 6).p;
    const q = p.target, dq = dist(p, q), sees = this.clear(p.x, p.y, q.x, q.y), zd = this.zoneGap(p.x, p.y);
    const exposed = foes.filter((f) => dist(p, f) < 12 && this.clear(p.x, p.y, f.x, f.y)).length, close = foes.filter((f) => dist(p, f) < 3).length, hurtK = 1 - p.hp / p.hpMax;
    const scores = {
      attack: 0.4 + 0.14 * (q.hp < p.hp) + 0.1 * ramp(dq, 4, 9),
      keep_range: 0.44 + 0.12 * (p.c.id === "marksman") + 0.1 * hurtK,
      take_cover: foes.length > 1 ? 0.22 + 0.35 * hurtK + 0.08 * exposed : 0.12 + 0.2 * hurtK,
      flank: 0.36 + 0.12 * (sees && Math.abs(angDiff(q.turret, Math.atan2(p.y - q.y, p.x - q.x))) < 0.5),
      lay_mine: p.mines > 0 && p.mineCd <= 0 ? 0.3 + 0.35 * ramp(dq, 6, 3) * (dq > 1.8) + 0.12 * (p.c.id === "sapper") : 0,
      run: close ? 0.16 + 0.3 * hurtK + 0.12 * (close - 1) : 0,
    };
    const read = (k) => ({ armor: p.hp, enemy_distance: dq, target_armor: q.hp, tanks_left: foes.length + 1, time: this.t, zone_distance: zd })[k];
    const act = p.force !== undefined ? (typeof p.force === "function" ? p.force(this.t) : p.force) : b.choose(scores, read, this.t);
    const changed = act !== p.intent; p.intent = act;
    if (act === "idle") return;
    if (act === "lay_mine" && p.mines > 0 && p.mineCd <= 0) { p.mines--; p.mineCd = 4; this.mines.push({ p, x: p.x, y: p.y, age: 0, fuse: 14 }); this.emit("mine", { id: p.id, x: p.x, y: p.y }); }
    if (changed || !p.goal || this.t - p.goalAt > 0.9 || dist(p, p.goal) < 0.5) {
      p.goalAt = this.t;
      const sight = (c) => this.clear(c.x, c.y, q.x, q.y), away = (c) => Math.min(...foes.map((f) => dist(c, f)));
      const pickers = {
        attack: (c) => (sight(c) ? 2 : 0) - Math.abs(dist(c, q) - (3.2 - 0.35 * d.aggression)) * 0.7,
        keep_range: (c) => (sight(c) ? 2 : 0) - Math.abs(dist(c, q) - 7.5) * 0.5 - (away(c) < 3 ? 2 : 0),
        take_cover: (c) => -2.2 * foes.filter((f) => dist(c, f) < 12 && this.clear(c.x, c.y, f.x, f.y)).length + Math.min(4, away(c)) * 0.3,
        flank: (c) => { const v = norm(c.x - q.x, c.y - q.y); return (sight(c) ? 1.5 : 0) - 1.6 * (v.x * Math.cos(q.turret) + v.y * Math.sin(q.turret)) - Math.abs(dist(c, q) - 3.2) * 0.6; },
        lay_mine: (c) => Math.min(7, away(c)) * 0.6, run: (c) => Math.min(9, away(c)) * 0.7 - (sight(c) ? 1 : 0),
      };
      p.goal = this.bestCell(p, pickers[act]) || p.goal;
    }
    // follow the path to the goal, cutting corners where there is room
    if (p.goal && p.force === undefined) {
      const f = this.field(Math.floor(p.goal.x), Math.floor(p.goal.y)); let cx = Math.floor(p.x), cy = Math.floor(p.y), aim = p.goal;
      if (!this.clear(p.x, p.y, p.goal.x, p.goal.y, R * 0.95)) {
        aim = { x: cx + 0.5, y: cy + 0.5 };
        for (let k = 0; k < 6; k++) {
          let bx = cx, by = cy; for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!this.solid(cx + ox, cy + oy) && f[(cy + oy) * this.W + cx + ox] < f[by * this.W + bx]) { bx = cx + ox; by = cy + oy; }
          if (bx === cx && by === cy) break; cx = bx; cy = by;
          if (k === 0 || this.clear(p.x, p.y, cx + 0.5, cy + 0.5, R * 0.95)) aim = { x: cx + 0.5, y: cy + 0.5 }; else break;
        }
      }
      const g = { x: aim.x - p.x, y: aim.y - p.y }, l = Math.hypot(g.x, g.y); if (l > 0.12) { p.mx = g.x / l; p.my = g.y / l; }
    }
    this.avoid(p, d);
    // the gun runs alongside whatever the tank is doing
    if (p.noFire) return;
    const shot = p.reload < 0.25 && p.shells < MAX_SHELLS ? this.findShot(p, foes) : null;
    if (shot) {
      p.aimErr = p.rng.bell() * (0.12 + 0.015 * Math.max(0, d.trigger));
      p.aimA = shot.a + p.aimErr;
      const bar = 0.4 - 0.09 * d.trigger;
      if (p.reload <= 0 && (shot.s > bar || (p.rng.next() < 0.04 && shot.s > bar * 0.6))) p.fireNow = true;
    } else if (!p.fireNow) p.aimA = Math.atan2(q.y - p.y, q.x - p.x);
  }
  /** Sidestep shells and mines. Caution sets how early; it is never off. */
  avoid(p, d) {
    let sx = 0, sy = 0; const horizon = 0.75 + 0.1 * d.caution;
    for (const s of this.shells) {
      if (s.p === p && s.age < 0.3) continue;
      const g = { x: s.x, y: s.y, vx: s.vx, vy: s.vy, left: s.left };
      for (let k = 0; k < 8; k++) {
        if (!this.fly(g, horizon / 8)) break;
        const dx = p.x + p.vx * (k / 8) * 0.3 - g.x, dy = p.y + p.vy * (k / 8) * 0.3 - g.y, dd = Math.hypot(dx, dy);
        if (dd < 0.72) { const v = norm(g.vx, g.vy), side = dx * -v.y + dy * v.x >= 0 ? 1 : -1, w = 1.6 - k * 0.12; let ox = -v.y * side, oy = v.x * side; if (!this.clear(p.x, p.y, p.x + ox * 0.8, p.y + oy * 0.8, R * 0.8)) { ox = -ox; oy = -oy; } sx += ox * w; sy += oy * w; break; }
      }
    }
    for (const m of this.mines) { const dd = Math.hypot(p.x - m.x, p.y - m.y), rr = m.p.c.blast + 0.6; if (dd < rr && (m.p !== p || m.fuse < 2.5 || m.age < 2)) { const v = norm(p.x - m.x + 1e-3, p.y - m.y); sx += v.x * 1.2; sy += v.y * 1.2; } }
    if (sx || sy) { const l = Math.hypot(sx, sy), k = Math.min(1, l) * 0.85; p.mx = p.mx * (1 - k) + (sx / l) * k; p.my = p.my * (1 - k) + (sy / l) * k; }
  }

  ranking() {
    const rank = new Map(); this.outOrder.forEach((g, i) => g.forEach((p) => rank.set(p, i)));
    return [...this.players].sort((a, b) => (rank.get(b) ?? 99) - (rank.get(a) ?? 99) || b.kos - a.kos).map((p) => p.id);
  }
  tied(a, b) { return this.outOrder.some((g) => g.includes(a) && g.includes(b)) && a.kos === b.kos; }
  status(p) { return { out: p.out, value: `${Math.max(0, p.hp)}`, unit: "armor", intent: p.out ? "out" : p.intent ? manifest.actions[p.intent]?.label + (["attack", "flank"].includes(p.intent) && p.target ? ` ${p.target.name}` : "") : "" }; }
  clock() { return Math.max(0, this.t < this.zs.start ? this.zs.start - this.t : this.zs.end - this.t); }
  clockLabel() { return this.t < this.zs.start ? "Tape starts closing in" : "Tape closes completely in"; }
}

const P = (i, cls, x = {}) => ({ id: "d" + i, name: ["Red", "Blue"][i], color: ["red", "blue"][i], hat: ["cowboy", "wizard"][i], cls, noFire: true, ...x });
const EMPTY = Array(9).fill(".".repeat(13)), WALLED = EMPTY.map((r, y) => (y >= 3 && y <= 8 ? r.slice(0, 6) + "#" + r.slice(7) : r));
const at = (p, x, y) => Object.assign(p, { x, y, vx: 0, vy: 0 });
export const demo = [
  { caption: "Shoot the other tanks. Every hit costs armor", secs: 3.8, map: EMPTY, players: [P(0, "scout", { force: "idle" }), P(1, "scout", { force: "idle" })], prep: (s) => { at(s.players[0], 2.5, 4.5); at(s.players[1], 10.5, 4.5); s.players[0].turret = 0; }, during: (s) => { const p = s.players[0]; p.aimA = 0; if (s.t > 0.8 && p.reload <= 0) p.fireNow = true; } },
  { caption: "Shells bounce, so walls won't always save you", secs: 4, map: WALLED, players: [P(0, "marksman", { force: "idle" }), P(1, "bruiser", { force: "idle" })], prep: (s) => { at(s.players[0], 2.5, 5); at(s.players[1], 10.5, 5); s.players[0].turret = -Math.atan2(9.78, 8); }, during: (s) => { const p = s.players[0]; p.aimA = -Math.atan2(9.78, 8); if (s.t > 0.8 && p.reload <= 0) p.fireNow = true; } },
  { caption: "Lay mines where others will drive", secs: 4.6, map: EMPTY, players: [P(0, "sapper", { force: "idle" }), P(1, "scout", { force: "idle" })], prep: (s) => { at(s.players[0], 6.5, 4.5); at(s.players[1], 11.5, 4.5); }, during: (s) => { const [a, b] = s.players; if (!s.did && s.t > 0.4) { s.did = true; s.mines.push({ p: a, x: a.x, y: a.y, age: 0, fuse: 14 }); s.emit("mine", { id: a.id, x: a.x, y: a.y }); } a.mx = s.t > 0.5 && a.x > 1.5 ? -1 : 0; b.mx = s.t > 1.4 && b.hp === b.hpMax ? -1 : 0; b.my = a.my = 0; } },
  { caption: "The tape closes in. Last tank rolling wins", secs: 4.2, map: EMPTY, players: [P(0, "scout", { force: "idle" }), P(1, "bruiser", { force: "idle" })], prep: (s) => { at(s.players[0], 6.5, 4.5); at(s.players[1], 11, 3); s.demoZone = 1; }, during: (s) => { s.demoZone = Math.max(0.3, 1 - s.t * 0.22); const b = s.players[1]; if (s.t > 2) { b.mx = b.x > 8 ? -1 : 0; b.my = b.y < 4.4 ? 0.5 : 0; } } },
];
