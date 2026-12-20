// Bumper Marbles: last marble on a shrinking round table.
import { RNG, rotate, DT, THINK_EVERY, TAU, clamp, dist, norm, ramp } from "../engine/core.js";
import { Brain, validateSpec } from "../engine/brain.js";

export const manifest = {
  id: "sumo", name: "Bumper Marbles", teams: false, min: 2, max: 10,
  goal: "Be the last marble on the table.",
  rules: ["Ram rivals off the edge.", "The table falls away ring by ring.", "Placings from every round add up."],
  classes: [
    { id: "steelie", name: "Steelie", desc: "Heavy and slow. Hard to shift.", mass: 1.14, accel: 5.8, dash: 4.9, hopCd: 5, r: 0.52 },
    { id: "glassie", name: "Glassie", desc: "Balanced at everything.", mass: 1, accel: 7.4, dash: 6, hopCd: 3.4, r: 0.48 },
    { id: "bouncy", name: "Bouncy Ball", desc: "Light, quick, hops often.", mass: 0.92, accel: 9.4, dash: 7.4, hopCd: 1.9, r: 0.46 },
  ],
  dials: {
    aggression: { desc: "how eagerly it goes after others", up: ["aggress", "attack", "ram", "charge", "hunt", "fight", "kill", "smash", "brutal", "reckless"], down: ["passive", "peaceful", "survive", "defens", "run away", "pacifist"] },
    caution: { desc: "how far it stays from the edge and how early it reacts to danger", up: ["careful", "cautious", "safe", "stay away from the edge", "surviv"], down: ["reckless", "risk", "yolo", "brave", "crazy", "fearless"] },
    patience: { desc: "waits for a good opening instead of forcing it", up: ["patien", "wait", "sneak", "let them", "late"], down: ["impatient", "fast", "rush", "immediately", "quick"] },
    trickiness: { desc: "hops, sidesteps and flanks rather than going head-on", up: ["trick", "dodge", "hop", "jump", "flank", "sneak", "clever"], down: ["direct", "straight", "head-on", "head on"] },
  },
  actions: {
    ram: { label: "ram", desc: "wind up and dash into the target", dials: { aggression: 1, patience: -0.5 }, words: ["ram", "charge", "dash", "attack", "hit", "slam", "bump", "smash"] },
    flank: { label: "flank", desc: "get between the target and the center, to push outward", dials: { trickiness: 0.8, aggression: 0.4 }, words: ["flank", "behind", "get inside", "around"] },
    hold_middle: { label: "hold the middle", desc: "stay near the center of the table", dials: { caution: 0.7, aggression: -0.5 }, words: ["middle", "center", "centre"] },
    brace: { label: "brace", desc: "plant itself: hard to move, can barely steer", dials: { caution: 0.3, trickiness: -0.6 }, words: ["brace", "plant", "hold ground", "stand ground", "block"] },
    dodge: { label: "dodge", desc: "hop or sidestep an incoming ram", dials: { trickiness: 0.9, caution: 0.3 }, words: ["dodge", "hop", "jump", "sidestep", "evade"] },
    stalk: { label: "stalk", desc: "keep clear of fights and wait for leftovers", dials: { patience: 1, aggression: -0.6 }, words: ["wait", "stalk", "hide", "stay away from everyone", "let them fight", "avoid"] },
  },
  readings: {
    edge_distance: { desc: "my distance to the safe edge, in marble widths", lo: 0, hi: 8, mid: 1.5, words: ["edge", "fall"], lowWords: ["near", "close"] },
    rival_distance: { desc: "distance to my target, in marble widths", lo: 0, hi: 16, mid: 2, words: ["close", "near", "far", "distance"], highWords: ["far"] },
    target_edge_distance: { desc: "my target's distance to the edge", lo: 0, hi: 8, mid: 1.5, words: ["they are near the edge", "they're near the edge", "someone is near the edge"], lowWords: ["near"] },
    marbles_left: { desc: "marbles still on the table, me included", lo: 1, hi: 10, mid: 3, words: ["left", "remain", "final", "last", "few"], lowWords: ["few", "left", "last", "final"] },
    round_time: { desc: "seconds since this round started", lo: 0, hi: 60, mid: 15, high: true, words: ["seconds", "later", "time", "end"], highWords: ["after", "end"] },
    table_size: { desc: "percent of the table still standing", lo: 0, hi: 100, mid: 45, words: ["shrink", "small", "table"], lowWords: ["small", "shrink"] },
  },
  ideas: ["Hold the middle until three are left, then go wild.", "Hunt Blue from the start.", "Stay calm, hop over every ram.", "Sneak behind people who are near the edge."],
};

const RINGS = 4;

export function create({ players, seed = 1, demo = false }) { return new Sumo(players, seed, demo); }

class Sumo {
  constructor(players, seed, demo) {
    this.man = manifest; this.rng = new RNG(seed); this.demo = demo;
    const n = players.length;
    this.n = n; this.R0 = 2.2 * Math.sqrt(Math.max(2, n)) + 1;
    this.rounds = demo ? 1 : n <= 4 ? 3 : 2;
    this.roundSecs = n <= 4 ? 34 : 44;
    this.t = 0; this.tick = 0; this.round = 0; this.over = false; this.events = [];
    this.players = players.map((p, i) => {
      const c = manifest.classes.find((k) => k.id === p.cls) || manifest.classes[1];
      return { ...p, i, c, r: c.r, score: 0, kos: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, intent: null, say: "" , lastHit: null };
    });
    for (const p of this.players) p.brain = new Brain(manifest, validateSpec(manifest, p.spec), new RNG(seed * 31 + p.i * 977 + 7));
    this.startRound();
  }
  startRound() {
    this.round++; this.rt = -2; this.fallen = 0; this.warned = 0; this.endAt = null; this.outOrder = [];
    const a0 = this.rng.range(0, TAU), order = this.rng.shuffle(this.players.map((_, i) => i));
    order.forEach((pi, k) => {
      const p = this.players[pi]; p.phase = k; const a = a0 + (k / this.n) * TAU, d = this.R0 * 0.62;
      Object.assign(p, { x: Math.cos(a) * d, y: Math.sin(a) * d, z: 0, vx: 0, vy: 0, vz: 0, out: false, ax: 0, ay: 0, braced: false,
        windup: 0, dashX: 0, dashY: 0, dashCd: this.rng.range(0.5, 1.5), hopCd: 1, lastHit: null, target: null, want: null });
    });
    this.emit("round", { text: `Round ${this.round} of ${this.rounds}` });
  }
  emit(type, o = {}) { this.events.push({ type, ...o }); }
  ringR(k) { return this.R0 * [1, 0.8, 0.6, 0.38][k]; }           // outer radius of ring k
  get radius() { return this.fallen >= RINGS ? 0 : this.ringR(this.fallen); }
  fallTime(k) { return this.roundSecs * [0.28, 0.52, 0.76, 1][k]; }
  get safeRadius() { const k = this.fallen; return k < RINGS && this.rt > this.fallTime(k) - 3 ? (k + 1 < RINGS ? this.ringR(k + 1) : this.radius) : this.radius; }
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
    if (k >= RINGS) return;
    if (this.warned === k && this.rt > this.fallTime(k) - 3) { this.warned++; this.emit("warn", { ring: k, text: k === RINGS - 1 ? "Nothing left to stand on!" : "The outer ring is going!" }); }
    if (this.rt > this.fallTime(k)) { this.fallen++; this.emit("ring", { ring: k }); }
  }
  finishRound() {
    const last = this.alive()[0];
    if (last) { this.outOrder.push([last]); last.want = null; last.braced = false; last.ax = last.ay = 0; }
    let below = 0; // points = how many you outlasted; marbles that fell in the same instant share
    for (const group of this.outOrder) { for (const p of group) p.score += below; below += group.length; }
    const winners = this.outOrder[this.outOrder.length - 1];
    this.emit("roundwin", { ids: winners.map((p) => p.id), text: `${winners.map((p) => p.name).join(" and ")} ${winners.length > 1 ? "share" : "takes"} the round` });
    this.endAt = this.t + 3;
  }

  physics() {
    const live = rotate(this.alive(), this.tick);
    for (const p of live) {
      const drag = p.braced ? 5 : 1.35, grip = p.z > 0.02 ? 0.25 : 1;
      p.vx += (p.ax * p.c.accel * grip * (p.braced ? 0.15 : 1) - p.vx * drag * grip) * DT;
      p.vy += (p.ay * p.c.accel * grip * (p.braced ? 0.15 : 1) - p.vy * drag * grip) * DT;
      p.dashCd -= DT; p.hopCd -= DT;
      if (p.windup > 0 && (p.windup -= DT) <= 0) {
        p.vx += p.dashX * p.c.dash; p.vy += p.dashY * p.c.dash; p.dashing = 0.5;
        this.emit("dash", { id: p.id, x: p.x, y: p.y });
      }
      if (p.dashing > 0) p.dashing -= DT;
      p.x += p.vx * DT; p.y += p.vy * DT;
      if (p.z > 0 || p.vz > 0) { p.vz -= 14 * DT; p.z += p.vz * DT; if (p.z <= 0) { p.z = 0; p.vz = 0; this.emit("land", { x: p.x, y: p.y }); } }
    }
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, need = a.r + b.r, d = Math.hypot(dx, dy);
      if (d >= need || Math.abs(dz) > need * 0.75 || d < 1e-6) continue;
      const nx = dx / d, ny = dy / d, ma = a.c.mass * (a.braced ? 2.6 : 1), mb = b.c.mass * (b.braced ? 2.6 : 1), push = need - d;
      a.x -= nx * push * mb / (ma + mb); a.y -= ny * push * mb / (ma + mb);
      b.x += nx * push * ma / (ma + mb); b.y += ny * push * ma / (ma + mb);
      const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (rel <= 0) continue;
      const imp = (1.92 * rel) / (1 / ma + 1 / mb);
      a.vx -= (imp / ma) * nx; a.vy -= (imp / ma) * ny; b.vx += (imp / mb) * nx; b.vy += (imp / mb) * ny;
      a.lastHit = { id: b.id, t: this.t }; b.lastHit = { id: a.id, t: this.t };
      if (rel > 1.2) this.emit("hit", { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, power: clamp(rel / 8, 0.1, 1), a: a.id, b: b.id });
    }
    const dropped = [];
    for (const p of live) if (p.z <= 0.02 && Math.hypot(p.x, p.y) > this.radius) dropped.push(p);
    for (const p of dropped) {
      p.out = true; p.vz = 0; p.intent = null;
      const by = p.lastHit && this.t - p.lastHit.t < 2.5 ? this.players.find((q) => q.id === p.lastHit.id) : null;
      if (by) by.kos++;
      this.emit("out", { id: p.id, by: by?.id, x: p.x, y: p.y, text: by ? `${by.name} knocks out ${p.name}` : `${p.name} rolls off` });
    }
    if (dropped.length && this.endAt === null) this.outOrder.push(dropped);
    for (const p of this.players) if (p.out && p.z > -30) { p.vz -= 14 * DT; p.z += p.vz * DT; p.x += p.vx * DT; p.y += p.vy * DT; }
  }

  think(p) {
    const b = p.brain, d = b.dial, foes = this.alive().filter((q) => q !== p), safe = this.safeRadius;
    p.ax = p.ay = 0; p.braced = false;
    if (!foes.length) return;
    const rad = (q) => Math.hypot(q.x, q.y), top = Math.max(1, ...this.players.map((q) => q.score));
    const pick = b.pickTarget(foes.map((q) => ({ p: q, d: dist(p, q) + Math.max(0, safe - rad(q)) * 0.6, lead: q.score / top, power: (q.c.mass - 0.9) / 0.25 })), 4);
    const q = (p.target = pick.p), dq = dist(p, q), to = norm(q.x - p.x, q.y - p.y);
    const myR = rad(p), out = norm(q.x, q.y), edge = safe - myR, qEdge = safe - rad(q);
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
      brace: alarm > 0 ? alarm * (0.3 + 0.3 * p.c.mass * ramp(edge, 0.3, 1.5)) : 0,
      dodge: alarm > 0 && p.z === 0 ? alarm * (p.hopCd <= 0 ? 0.95 : 0.5) * (0.75 + 0.4 * ramp(edge, 2, 0)) : 0,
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
      case "flank": { const s = Math.max(0, rad(q) - 1.6); seek(out.x * s, out.y * s, 0.4); break; }
      case "hold_middle": seek(0, 0, 1.4); break;
      case "brace": p.braced = true; break;
      case "dodge": {
        const inc = threat ? norm(threat.vx || p.x - threat.x, threat.vy || p.y - threat.y) : to;
        let sx = -inc.y, sy = inc.x; if (sx * p.x + sy * p.y > 0) { sx = -sx; sy = -sy; }
        gx = sx; gy = sy;
        if (p.hopCd <= 0 && p.z === 0 && eta < 0.42) { p.vz = 4.6; p.z = 0.01; p.hopCd = p.c.hopCd; this.emit("hop", { id: p.id }); }
        break;
      }
      case "stalk": {
        // drift to the emptiest spot that is still well inside
        let best = -1e9, bx = 0, by = 0;
        for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU, rr = safe * 0.5, x = Math.cos(a) * rr, y = Math.sin(a) * rr; let s = -0.25 * Math.hypot(x - p.x, y - p.y); for (const f of foes) s += Math.min(3, Math.hypot(x - f.x, y - f.y)); if (s > best) { best = s; bx = x; by = y; } }
        seek(bx, by); break;
      }
    }
    // Safety reflex: will my momentum carry me off? Caution only shifts the margin.
    if (!lethal && p.force === undefined) {
      const fx = p.x + p.vx * 0.55, fy = p.y + p.vy * 0.55, fr = Math.hypot(fx, fy), margin = 0.75 + 0.14 * d.caution;
      const k = ramp(fr, safe - margin - 0.5, safe - margin + 0.35);
      if (k > 0) { const l = fr || 1; gx = gx * (1 - k) - (fx / l) * k * 1.4; gy = gy * (1 - k) - (fy / l) * k * 1.4; if (k > 0.7) p.braced = false; }
    }
    const l = Math.hypot(gx, gy); p.ax = l > 1 ? gx / l : gx; p.ay = l > 1 ? gy / l : gy;
  }

  ranking() { return [...this.players].sort((a, b) => b.score - a.score || b.kos - a.kos).map((p) => p.id); }
  /** Tied only when both score and knock-outs match. */
  tied(a, b) { return a.score === b.score && a.kos === b.kos; }
  status(p) { return { out: p.out, value: `${p.score}`, unit: "pts", intent: p.out ? "out" : p.intent ? manifest.actions[p.intent]?.label + (p.target && ["ram", "flank"].includes(p.intent) ? ` ${p.target.name}` : "") : "" }; }
  clock() { return this.fallen < RINGS ? Math.max(0, this.fallTime(this.fallen) - Math.max(0, this.rt)) : 0; }
  clockLabel() { return `Round ${this.round} of ${this.rounds}, next ring falls in`; }
}

const P = (i, cls, force) => ({ id: "d" + i, name: ["Red", "Blue", "Yellow"][i], color: ["red", "blue", "yellow"][i], hat: ["cone", "tophat", "propeller"][i], cls, force });
const put = (p, x, y) => Object.assign(p, { x, y, vx: 0, vy: 0, dashCd: 0, hopCd: 0 });
export const demo = [
  { caption: "Ram the others off the table", secs: 4.2, players: [P(0, "glassie", (t) => (t > 0.5 ? "ram" : "idle")), P(1, "glassie", "idle")], prep: (s) => { put(s.players[0], -0.4, 0); put(s.players[1], 2.6, 0.1); } },
  { caption: "Brace to take a hit without moving", secs: 3.6, players: [P(0, "glassie", (t) => (t > 0.5 && t < 1.5 ? "ram" : "idle")), P(1, "steelie", "brace")], prep: (s) => { put(s.players[0], -2.2, 0); put(s.players[1], 1.2, 0); } },
  { caption: "Hop, and they sail right past", secs: 3.8, players: [P(0, "steelie", (t) => (t > 0.4 && t < 1 ? "ram" : "idle")), P(1, "bouncy", "dodge")], prep: (s) => { put(s.players[0], -2.2, 0); put(s.players[1], 1.6, 0); } },
  { caption: "The table falls away. Last one standing wins", secs: 4.5, players: [P(0, "glassie", "idle"), P(1, "bouncy", "hold_middle"), P(2, "steelie", "idle")], prep: (s) => { put(s.players[0], 3.9, 0.8); put(s.players[1], 2.5, -1); put(s.players[2], -0.5, 0.6); }, during: (s) => { if (s.rt > 0.2 && s.warned === 0) { s.warned = 1; s.emit("warn", { ring: 0 }); } if (s.rt > 2 && s.fallen === 0) { s.fallen = 1; s.emit("ring", { ring: 0 }); } } },
];
