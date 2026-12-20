// Bumper Marbles: last marble on a shrinking round table. Bumps hit harder the longer a round goes, so somebody always goes over.
import { RNG, rotate, DT, THINK_EVERY, TAU, clamp, dist, norm, ramp } from "../engine/core.js";
import { Brain, validateSpec } from "../engine/brain.js";

export const manifest = {
  id: "sumo", name: "Bumper Marbles", teams: false, min: 2, max: 10,
  goal: "Be the last marble on the table.",
  rules: ["Ram rivals off the edge, or into a hole.", "The outer rings fall away. The last one stays.", "Bumps get harder the longer a round goes.", "Placings from every round add up."],
  classes: [{ id: "toy", name: "Toy", desc: "Every toy is the same. Only the plan differs.", mass: 1, accel: 7.4, dash: 6, r: 0.48 }],
  dials: {
    aggression: { desc: "how eagerly it goes after others", up: ["aggress", "attack", "ram", "charge", "hunt", "fight", "kill", "smash", "brutal", "reckless"], down: ["passive", "peaceful", "survive", "defens", "run away", "pacifist"] },
    caution: { desc: "how far it stays from the edge and how early it reacts to danger", up: ["careful", "cautious", "safe", "stay away from the edge", "surviv"], down: ["reckless", "risk", "yolo", "brave", "crazy", "fearless"] },
    patience: { desc: "waits for a good opening instead of forcing it", up: ["patien", "wait", "sneak", "let them", "late"], down: ["impatient", "fast", "rush", "immediately", "quick"] },
    trickiness: { desc: "sidesteps and flanks rather than going head-on", up: ["trick", "dodge", "sidestep", "flank", "sneak", "clever"], down: ["direct", "straight", "head-on", "head on"] },
  },
  actions: {
    ram: { label: "ram", desc: "wind up and dash into the target", dials: { aggression: 1, patience: -0.5 }, words: ["ram", "charge", "dash", "attack", "hit", "slam", "bump", "smash"] },
    flank: { label: "flank", desc: "get between the target and the center, to push outward", dials: { trickiness: 0.8, aggression: 0.4 }, words: ["flank", "behind", "get inside", "around"] },
    hold_middle: { label: "hold the safe spot", desc: "stay on the safest part of the table: the middle, or between the holes on a table with holes", dials: { caution: 0.7, aggression: -0.5 }, words: ["middle", "center", "centre", "safe spot"] },
    dodge: { label: "sidestep", desc: "roll out of the way of an incoming ram", dials: { trickiness: 0.9, caution: 0.3 }, words: ["dodge", "sidestep", "evade", "get out of the way"] },
    stalk: { label: "stalk", desc: "keep clear of fights and wait for leftovers", dials: { patience: 1, aggression: -0.6 }, words: ["wait", "stalk", "hide", "stay away from everyone", "let them fight", "avoid"] },
  },
  readings: {
    edge_distance: { desc: "my distance to the nearest drop (the edge or a hole), in marble widths", lo: 0, hi: 8, mid: 1.5, words: ["edge", "fall"], lowWords: ["near", "close"] },
    rival_distance: { desc: "distance to my target, in marble widths", lo: 0, hi: 16, mid: 2, words: ["close", "near", "far", "distance"], highWords: ["far"] },
    target_edge_distance: { desc: "my target's distance to the nearest drop", lo: 0, hi: 8, mid: 1.5, words: ["they are near the edge", "they're near the edge", "someone is near the edge"], lowWords: ["near"] },
    marbles_left: { desc: "marbles still on the table, me included", lo: 1, hi: 10, mid: 3, words: ["left", "remain", "final", "last", "few"], lowWords: ["few", "left", "last", "final"] },
    round_time: { desc: "seconds since this round started", lo: 0, hi: 60, mid: 15, high: true, words: ["seconds", "later", "time", "end"], highWords: ["after", "end"] },
    table_size: { desc: "percent of the table still standing", lo: 0, hi: 100, mid: 45, words: ["shrink", "small", "table"], lowWords: ["small", "shrink"] },
  },
  ideas: ["Hold the middle until three are left, then go wild.", "Hunt Blue from the start.", "Stay calm and sidestep every ram.", "Sneak behind people who are near the edge or a hole."],
};

const RINGS = 4, FALLS = 3; // the middle ring never falls

export function create({ players, seed = 1, demo = false, map }) { return new Sumo(players, seed, demo, map); }

class Sumo {
  constructor(players, seed, demo, map) {
    this.man = manifest; this.rng = new RNG(seed); this.demo = demo;
    const n = players.length;
    this.n = n; this.R0 = 2.2 * Math.sqrt(Math.max(2, n)) + 1;
    // five or more: a hole in the middle and three on the way in, so the middle is no hiding place
    const R0 = this.R0, holed = map?.holes ?? n >= 5; this.holes = holed ? [{ x: 0, y: 0, r: R0 * 0.16 }, ...[0, 1, 2].map((k) => ({ x: Math.cos(k * 2.094 + 0.52) * R0 * 0.49, y: Math.sin(k * 2.094 + 0.52) * R0 * 0.49, r: R0 * 0.085, ring: 2 }))] : [];
    this.rounds = demo ? 1 : n <= 4 ? 3 : 2;
    this.roundSecs = n <= 4 ? 34 : 44;
    this.t = 0; this.tick = 0; this.round = 0; this.over = false; this.events = [];
    this.players = players.map((p, i) => {
      const c = manifest.classes.find((k) => k.id === p.cls) || manifest.classes[0];
      return { ...p, i, c, r: c.r, score: 0, kos: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, intent: null, say: "" , lastHit: null };
    });
    for (const p of this.players) p.brain = new Brain(manifest, validateSpec(manifest, p.spec), new RNG(seed * 31 + p.i * 977 + 7));
    this.startRound();
  }
  startRound() {
    this.round++; this.rt = -2; this.fallen = 0; this.furious = false; this.warned = 0; this.endAt = null; this.outOrder = [];
    const a0 = this.rng.range(0, TAU), order = this.rng.shuffle(this.players.map((_, i) => i));
    order.forEach((pi, k) => {
      const p = this.players[pi]; p.phase = k; const a = a0 + (k / this.n) * TAU, d = this.R0 * (this.holes.length ? 0.7 : 0.62);
      Object.assign(p, { x: Math.cos(a) * d, y: Math.sin(a) * d, z: 0, vx: 0, vy: 0, vz: 0, out: false, ax: 0, ay: 0, 
        windup: 0, dashX: 0, dashY: 0, dashCd: this.rng.range(0.5, 1.5), lastHit: null, target: null, want: null });
    });
    this.emit("round", { text: `Round ${this.round} of ${this.rounds}` });
  }
  emit(type, o = {}) { this.events.push({ type, ...o }); }
  ringR(k) { return this.R0 * [1, 0.8, 0.6, 0.38][k]; }           // outer radius of ring k
  get radius() { return this.fallen >= RINGS ? 0 : this.ringR(this.fallen); }
  fallTime(k) { return this.roundSecs * [0.28, 0.52, 0.76][k]; }
  get safeRadius() { const k = this.fallen; return k < FALLS && this.rt > this.fallTime(k) - 3 ? this.ringR(k + 1) : this.radius; }
  /** How hard everything pushes: 1 at the start, more than double by the time only the last ring is left, and still climbing. */
  get fury() { return 1 + 1.3 * ramp(this.rt, this.roundSecs * 0.3, this.roundSecs * 0.85) + 0.06 * Math.max(0, this.rt - this.roundSecs * 0.85); }
  /** Holes still there: the three small ones go with their ring. */
  live_holes() { return this.holes.filter((h) => !h.ring || this.fallen <= h.ring); }
  /** Distance to the nearest drop, edge or hole. */
  drop(x, y, R = this.safeRadius) { let d = R - Math.hypot(x, y); for (const h of this.live_holes()) d = Math.min(d, Math.hypot(x - h.x, y - h.y) - h.r); return d; }
  alive() { return this.players.filter((p) => !p.out); }

  step() {
    if (this.over) return;
    this.t += DT; this.rt += DT; this.tick++;
    if (this.endAt !== null) {
      this.physics();
      if (this.t > this.endAt) { if (this.round >= this.rounds) { this.over = true; this.emit("over"); } else this.startRound(); }
      return;
    }
    if (this.rt < 0) return;
    for (const p of this.players) if (!p.out && (this.tick + p.phase) % THINK_EVERY === 0) this.think(p);
    this.physics();
    if (!this.demo) this.shrink();
    if (!this.demo && this.alive().length <= 1) this.finishRound();
  }
  shrink() {
    const k = this.fallen;
    if (k >= FALLS) { if (!this.furious && this.rt > this.roundSecs * 0.85) { this.furious = true; this.emit("warn", { text: "Bumps are getting huge!" }); } if (this.rt > this.roundSecs + 40) this.finishRound(true); return; }
    if (this.warned === k && this.rt > this.fallTime(k) - 3) { this.warned++; this.emit("warn", { ring: k, text: "The outer ring is going!" }); }
    if (this.rt > this.fallTime(k)) { this.fallen++; this.emit("ring", { ring: k }); }
  }
  finishRound(timeUp) {
    const left = this.alive().sort((a, b) => this.drop(b.x, b.y) - this.drop(a.x, a.y)); // the time cap almost never comes: whoever is safest goes last
    for (const p of [...left].reverse()) { this.outOrder.push([p]); p.want = null; p.ax = p.ay = 0; }
    let below = 0; // points = how many you outlasted; marbles that fell in the same instant share
    for (const group of this.outOrder) { for (const p of group) { p.score += below; p.last = below; } below += group.length; }
    const winners = this.outOrder[this.outOrder.length - 1];
    this.emit("roundwin", { ids: winners.map((p) => p.id), text: `${winners.map((p) => p.name).join(" and ")} ${winners.length > 1 ? "share" : "takes"} the round` });
    this.endAt = this.t + 3;
  }

  physics() {
    const live = rotate(this.alive(), this.tick);
    for (const p of live) {
      const drag = 1.35, F = this.fury, acc = p.c.accel * (0.6 + 0.4 * F);
      p.vx += (p.ax * acc - p.vx * drag) * DT;
      p.vy += (p.ay * acc - p.vy * drag) * DT;
      p.dashCd -= DT;
      if (p.windup > 0 && (p.windup -= DT) <= 0) {
        p.vx += p.dashX * p.c.dash * (0.7 + 0.3 * F); p.vy += p.dashY * p.c.dash * (0.7 + 0.3 * F); p.dashing = 0.5;
        this.emit("dash", { id: p.id, x: p.x, y: p.y });
      }
      if (p.dashing > 0) p.dashing -= DT;
      p.x += p.vx * DT; p.y += p.vy * DT;
    }
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, need = a.r + b.r, d = Math.hypot(dx, dy);
      if (d >= need || Math.abs(dz) > need * 0.75 || d < 1e-6) continue;
      const nx = dx / d, ny = dy / d, ma = a.c.mass, mb = b.c.mass, push = need - d;
      a.x -= nx * push * mb / (ma + mb); a.y -= ny * push * mb / (ma + mb);
      b.x += nx * push * ma / (ma + mb); b.y += ny * push * ma / (ma + mb);
      const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (rel <= 0) continue;
      const imp = ((1.92 + 0.5 * (this.fury - 1)) * rel) / (1 / ma + 1 / mb);
      a.vx -= (imp / ma) * nx; a.vy -= (imp / ma) * ny; b.vx += (imp / mb) * nx; b.vy += (imp / mb) * ny;
      a.lastHit = { id: b.id, t: this.t }; b.lastHit = { id: a.id, t: this.t };
      if (rel > 1.2) this.emit("hit", { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, power: clamp(rel / 8, 0.1, 1), a: a.id, b: b.id });
    }
    const dropped = [];
    for (const p of live) if (this.drop(p.x, p.y, this.radius) < 0) dropped.push(p);
    dropped.sort((a, b) => this.drop(a.x, a.y, this.radius) - this.drop(b.x, b.y, this.radius)); // the one further over went first: no shared places
    for (const p of dropped) {
      p.out = true; p.vz = 0; p.intent = null;
      const by = p.lastHit && this.t - p.lastHit.t < 2.5 ? this.players.find((q) => q.id === p.lastHit.id) : null;
      if (by) by.kos++;
      this.emit("out", { id: p.id, by: by?.id, x: p.x, y: p.y, text: by ? `${by.name} knocks out ${p.name}` : `${p.name} rolls off` });
    }
    if (this.endAt === null) for (const p of dropped) this.outOrder.push([p]);
    for (const p of this.players) if (p.out && p.z > -30) { p.vz -= 14 * DT; p.z += p.vz * DT; p.x += p.vx * DT; p.y += p.vy * DT; }
  }

  think(p) {
    const b = p.brain, d = b.dial, foes = this.alive().filter((q) => q !== p), safe = this.safeRadius;
    p.ax = p.ay = 0;
    if (!foes.length) return;
    const rad = (q) => Math.hypot(q.x, q.y), top = Math.max(1, ...this.players.map((q) => q.score));
    const pick = b.pickTarget(foes.map((q) => ({ p: q, d: dist(p, q) + Math.max(0, safe - rad(q)) * 0.6, lead: q.score / top, power: (q.c.mass - 0.9) / 0.25 })), 4);
    const q = (p.target = pick.p), dq = dist(p, q), to = norm(q.x - p.x, q.y - p.y);
    const holeOf = (o) => this.live_holes().find((h) => Math.hypot(o.x - h.x, o.y - h.y) - h.r < safe - rad(o)), qh = holeOf(q), out = qh ? norm(qh.x - q.x, qh.y - q.y) : norm(q.x, q.y), edge = this.drop(p.x, p.y), qEdge = this.drop(q.x, q.y);
    const line = to.x * out.x + to.y * out.y;                       // 1 when a ram would send them outward
    // the most dangerous thing coming at me
    let threat = null, eta = 9;
    for (const f of foes) {
      const r = norm(p.x - f.x, p.y - f.y), df = dist(p, f), close = (f.vx - p.vx) * r.x + (f.vy - p.vy) * r.y;
      const t = (df - p.r - f.r) / Math.max(0.1, close);
      if (close > 2 && t < eta) { eta = t; threat = f; }
      if (f.windup > 0 && f.dashX * r.x + f.dashY * r.y > 0.85 && df < 4 && 0.6 < eta) { eta = 0.6; threat = f; }
    }
    const alarm = threat ? ramp(eta, 0.9 + 0.12 * d.caution, 0.15) : 0;
    const crowd = foes.filter((f) => dist(p, f) < 2.2).length;
    const scores = {
      ram: p.dashCd <= 0 && dq < 5 ? 0.36 + 0.5 * ramp(line, -0.2, 0.8) * ramp(qEdge, safe, 0.4) + 0.25 * ramp(dq, 4.5, 1.5) : dq < 2 ? 0.3 * ramp(line, 0, 0.8) : 0,
      flank: 0.44 + 0.25 * ramp(qEdge, 2.5, 0.5) - 0.3 * ramp(line, 0.5, 0.95),
      hold_middle: 0.27 + 0.35 * ramp(edge, 1.6, 0.2) - 0.04 * crowd,
      dodge: alarm > 0 ? alarm * 0.75 * (0.75 + 0.4 * ramp(edge, 2, 0)) : 0,
      stalk: foes.length > 1 ? 0.25 + 0.04 * crowd : 0,
    };
    const read = (k) => ({ edge_distance: edge, rival_distance: dq, target_edge_distance: qEdge, marbles_left: foes.length + 1, round_time: this.rt, table_size: (100 * this.radius ** 2) / this.R0 ** 2 })[k];
    const act = p.force !== undefined ? (typeof p.force === "function" ? p.force(this.rt) : p.force) : b.choose(scores, read, this.rt);
    p.intent = act;
    let gx = 0, gy = 0, lethal = false;
    const seek = (x, y, arrive = 0.6) => { const g = { x: x - p.x - p.vx * 0.35, y: y - p.y - p.vy * 0.35 }, l = Math.hypot(g.x, g.y), k = Math.min(1, l / arrive); gx = (g.x / (l || 1)) * k; gy = (g.y / (l || 1)) * k; };
    switch (act) {
      case "ram": {
        const lead = clamp(dq / 7, 0, 0.5), v = norm(q.x + q.vx * lead - p.x, q.y + q.vy * lead - p.y);
        gx = v.x; gy = v.y;
        // don't dash at someone if a miss carries me over the edge, unless reckless
        const missR = Math.hypot(p.x + v.x * p.c.dash * 0.62, p.y + v.y * p.c.dash * 0.62);
        if (p.dashCd <= 0 && p.windup <= 0 && dq < 4.6 && (missR < safe + 0.25 * -d.caution + 0.5 || dq < 1.6 || p.force)) {
          p.windup = 0.32; p.dashX = v.x; p.dashY = v.y; p.dashCd = 2.6 + 0.35 * d.patience + this.rng.range(0, 0.7);
          this.emit("windup", { id: p.id });
        }
        lethal = p.windup > 0;
        break;
      }
      case "flank": { seek(q.x - out.x * 1.6, q.y - out.y * 1.6, 0.4); break; }
      case "hold_middle": { const c = this.safest(p); seek(c.x, c.y, 1.4); break; }
      case "dodge": {
        const inc = threat ? norm(threat.vx || p.x - threat.x, threat.vy || p.y - threat.y) : to;
        let sx = -inc.y, sy = inc.x; if (sx * p.x + sy * p.y > 0) { sx = -sx; sy = -sy; }
        gx = sx; gy = sy;
        break;
      }
      case "stalk": {
        // drift to the emptiest spot that is still well inside
        let best = -1e9, bx = 0, by = 0;
        for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU, rr = this.holes.length ? (this.holes[0].r + safe) / 2 : safe * 0.5, x = Math.cos(a) * rr, y = Math.sin(a) * rr; if (this.drop(x, y) < 0.9) continue; let s = -0.25 * Math.hypot(x - p.x, y - p.y); for (const f of foes) s += Math.min(3, Math.hypot(x - f.x, y - f.y)); if (s > best) { best = s; bx = x; by = y; } }
        seek(bx, by); break;
      }
    }
    // Safety reflex: will my momentum carry me off? Caution only shifts the margin.
    if (!lethal && p.force === undefined) {
      const fx = p.x + p.vx * 0.55, fy = p.y + p.vy * 0.55, fr = Math.hypot(fx, fy), margin = 0.75 + 0.14 * d.caution;
      const k = ramp(fr, safe - margin - 0.5, safe - margin + 0.35);
      if (k > 0) { const l = fr || 1; gx = gx * (1 - k) - (fx / l) * k * 1.4; gy = gy * (1 - k) - (fy / l) * k * 1.4; }
      for (const h of this.live_holes()) { const hx = fx - h.x, hy = fy - h.y, hd = Math.hypot(hx, hy) - h.r, kh = ramp(hd, margin + 0.5, margin - 0.35); if (kh > 0) { const l = Math.hypot(hx, hy) || 1; gx = gx * (1 - kh) + (hx / l) * kh * 1.4; gy = gy * (1 - kh) + (hy / l) * kh * 1.4; } }
    }
    const l = Math.hypot(gx, gy); p.ax = l > 1 ? gx / l : gx; p.ay = l > 1 ? gy / l : gy;
  }

  /** The safest spot near me: the middle, or the middle of the solid band on a table with holes. */
  safest(p) { if (!this.holes.length) return { x: 0, y: 0 }; const rr = (this.holes[0].r + this.safeRadius) / 2, a = Math.atan2(p.y, p.x); let best = null; for (let k = -4; k <= 4; k++) { const b = a + k * 0.25, x = Math.cos(b) * rr, y = Math.sin(b) * rr, d = this.drop(x, y); if (!best || d > best.d + 0.05) best = { x, y, d }; } return best; }
  ranking() { return [...this.players].sort((a, b) => b.score - a.score || b.kos - a.kos || (b.last ?? 0) - (a.last ?? 0)).map((p) => p.id); }
  /** Points, then knock-outs, then who lasted longer in the last round: nobody ever shares a place. */
  tied(a, b) { return a.score === b.score && a.kos === b.kos && a.last === b.last; }
  status(p) { return { out: p.out, value: `${p.score}`, unit: "pts", intent: p.out ? "out" : p.intent ? manifest.actions[p.intent]?.label + (p.target && ["ram", "flank"].includes(p.intent) ? ` ${p.target.name}` : "") : "" }; }
  clock() { return this.fallen < FALLS ? Math.max(0, this.fallTime(this.fallen) - Math.max(0, this.rt)) : null; }
  clockLabel() { return this.fallen < FALLS ? `Round ${this.round} of ${this.rounds}, next ring falls in` : `Round ${this.round} of ${this.rounds}, bumps getting bigger`; }
}

const P = (i, cls, force) => ({ id: "d" + i, name: ["Red", "Blue", "Yellow"][i], color: ["red", "blue", "yellow"][i], hat: ["cone", "tophat", "propeller"][i], cls, force });
const put = (p, x, y) => Object.assign(p, { x, y, vx: 0, vy: 0, dashCd: 0 });
export const demo = [
  { caption: "Ram the others off the table", secs: 4.2, players: [P(0, "glassie", (t) => (t > 0.5 ? "ram" : "idle")), P(1, "glassie", "idle")], prep: (s) => { put(s.players[0], -0.4, 0); put(s.players[1], 2.6, 0.1); } },
  { caption: "Sidestep, and they roll right past", secs: 3.8, players: [P(0, "steelie", (t) => (t > 0.4 && t < 1 ? "ram" : "idle")), P(1, "bouncy", "dodge")], prep: (s) => { put(s.players[0], -2.6, 0); put(s.players[1], 1.6, 0); } },
  { caption: "With five or more, the table has holes", secs: 4.2, map: { holes: true }, players: [P(0, "glassie", (t) => (t > 0.5 ? "ram" : "idle")), P(1, "glassie", "idle")], prep: (s) => { const h = s.holes[0].r; put(s.players[0], -h - 3.4, 0.1); put(s.players[1], -h - 0.75, 0); } },
  { caption: "The table falls away. Last one standing wins", secs: 4.5, players: [P(0, "glassie", "idle"), P(1, "bouncy", "hold_middle"), P(2, "steelie", "idle")], prep: (s) => { put(s.players[0], 3.9, 0.8); put(s.players[1], 2.5, -1); put(s.players[2], -0.5, 0.6); }, during: (s) => { if (s.rt > 0.2 && s.warned === 0) { s.warned = 1; s.emit("warn", { ring: 0 }); } if (s.rt > 2 && s.fallen === 0) { s.fallen = 1; s.emit("ring", { ring: 0 }); } } },
];
