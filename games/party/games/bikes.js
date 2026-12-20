// Light Bikes: your ribbon is a wall. A grid game; each bike picks a new heading every time it reaches a cell.
import { RNG, rotate, DT, clamp, ramp } from "../engine/core.js";
import { Brain, validateSpec } from "../engine/brain.js";

export const manifest = {
  id: "bikes", name: "Ribbon Riders", teams: false, min: 2, max: 10,
  goal: "Outlast everyone. Every bike's ribbon is a wall.",
  rules: ["Hit a ribbon or the edge and you're out for the round.", "Bikes keep getting faster.", "After a while the edge starts closing in.", "A crashed bike's ribbon disappears."],
  classes: [
    { id: "racer", name: "Racer", desc: "Trick: a burst of speed.", trick: "boost", cd: 6 },
    { id: "jumper", name: "Jumper", desc: "Trick: hops over a ribbon.", trick: "jump", cd: 11 },
    { id: "cutter", name: "Cutter", desc: "Trick: slices through a ribbon.", trick: "cut", cd: 11 },
    { id: "roadblock", name: "Roadblock", desc: "Trick: drops a wide wall behind it.", trick: "bar", cd: 6 },
  ],
  dials: {
    aggression: { desc: "goes after other bikes to cut them off or crowd them", up: ["aggress", "attack", "cut off", "hunt", "fight", "kill", "chase", "mean"], down: ["passive", "peaceful", "stay away", "keep to myself", "mind my own"] },
    caution: { desc: "keeps plenty of open space and avoids tight squeezes and close calls", up: ["careful", "cautious", "safe", "surviv", "open space"], down: ["reckless", "risk", "yolo", "crazy", "fearless", "daring"] },
    patience: { desc: "packs its ribbon in tightly and waits for others to crash", up: ["patien", "wait", "slow", "tight", "outlast"], down: ["impatient", "rush", "immediately"] },
    trickiness: { desc: "uses its class trick early and often", up: ["trick", "boost", "jump", "cut through", "wall behind", "spam"], down: ["save my trick", "save the trick", "save it", "hold my trick"] },
  },
  actions: {
    claim: { label: "claim space", desc: "steer to wall off the most room for itself", dials: { aggression: -0.1, caution: 0.2 }, words: ["claim", "space", "territory", "room", "big area", "wall off"] },
    cut_off: { label: "cut off", desc: "race ahead of the target and block its path", dials: { aggression: 1 }, words: ["cut off", "cut them off", "block", "trap", "box in", "in front of"] },
    crowd: { label: "crowd", desc: "ride right up beside the target and squeeze it", dials: { aggression: 0.8, caution: -0.7 }, words: ["crowd", "chase", "squeeze", "next to", "pressure", "follow", "hunt"] },
    pack_tight: { label: "pack in tight", desc: "ride along walls and ribbons, wasting no cells", dials: { patience: 1, aggression: -0.3 }, words: ["tight", "hug", "along the wall", "spiral", "fill", "edge"] },
    take_middle: { label: "take the middle", desc: "head for the center of the board", dials: { aggression: 0.2 }, words: ["middle", "center", "centre"] },
    keep_away: { label: "keep away", desc: "steer far from every other bike", dials: { aggression: -0.9, caution: 0.6 }, words: ["keep away", "stay away", "avoid", "far from", "run away", "corner", "hide"] },
    trick: { label: "use my trick", desc: "use the class trick (boost, hop, slice or wall) at the next useful moment", dials: { trickiness: 1, patience: -0.3 }, words: ["trick", "boost", "jump", "hop", "slice", "cut through", "drop a wall", "ability"] },
  },
  readings: {
    target_distance: { desc: "cells to my target", lo: 0, hi: 50, mid: 6, words: ["close", "near", "far", "next to"], highWords: ["far"] },
    my_space: { desc: "percent of the open board I can reach before anyone else", lo: 0, hi: 100, mid: 20, words: ["space", "room", "trapped", "boxed"], lowWords: ["less", "little", "low", "trapped", "boxed", "running out"] },
    bikes_left: { desc: "bikes still riding, me included", lo: 1, hi: 10, mid: 2, words: ["left", "remain", "final", "last", "few"], lowWords: ["few", "left", "last", "final"] },
    round_time: { desc: "seconds since this round started", lo: 0, hi: 60, mid: 15, high: true, words: ["seconds", "later", "time", "end"], highWords: ["after", "end"] },
    closing_in: { desc: "seconds until the edge starts closing in, 0 once it has", lo: 0, hi: 30, mid: 0, words: ["closing", "shrink", "edge starts"] },
    trick_ready: { desc: "1 when my trick is ready, 0 while it recharges", lo: 0, hi: 1, mid: 1, high: true, words: ["trick is ready", "when ready"] },
  },
  ideas: ["Grab the middle, then wall off the biggest area.", "Hunt Blue and cut them off.", "Keep away from everyone and pack in tight.", "Save my trick until two bikes are left.", "Crowd whoever is closest, be fearless."],
};

const D = [[1, 0], [0, 1], [-1, 0], [0, -1]], CLOSE_AT = 22, CLOSE_EVERY = 2.2, WALL = 99, REST = 2.6;
export function create({ players, seed = 1, demo = false, map }) { return new Bikes(players, seed, demo, map); }

class Bikes {
  constructor(players, seed, demo, map) {
    const n = players.length; this.man = manifest; this.demo = demo; this.map = map; this.rng = new RNG(seed); this.n = n; this.t = 0; this.tick = 0; this.round = 0; this.over = false; this.events = [];
    const area = 170 + 82 * n; this.W = map?.W || Math.round(Math.sqrt(area * 1.65)); this.H = map?.H || Math.round(Math.sqrt(area / 1.65)); this.rounds = demo ? 1 : n <= 5 ? 3 : 2;
    this.players = players.map((p, i) => ({ ...p, i, c: manifest.classes.find((k) => k.id === p.cls) || manifest.classes[0], score: 0, cuts: 0, intent: null })); for (const p of this.players) { p.brain = new Brain(manifest, validateSpec(manifest, p.spec), new RNG(seed * 31 + p.i * 977 + 7)); p.rng = new RNG(seed * 37 + p.i * 571 + 3); }
    const S = this.W * this.H; this.grid = new Uint8Array(S); this.own = new Int8Array(S); this.q = new Int32Array(S); this.dist = new Int16Array(S); this.startRound();
  }
  emit(type, o = {}) { this.events.push({ type, ...o }); }
  id(x, y) { return y * this.W + x; }
  free(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H && !this.grid[y * this.W + x]; }
  ringOf(x, y) { return Math.min(x, y, this.W - 1 - x, this.H - 1 - y); }
  startRound() {
    this.round++; this.rt = -1.4; this.grid.fill(0); this.rings = 0; this.warned = 0; this.endAt = null; this.outs = []; const n = this.n, a0 = this.rng.range(0, 6.283), order = this.rng.shuffle(this.players.map((_, i) => i)), rx = this.W / 2 - 3, ry = this.H / 2 - 3;
    this.players.forEach((p, i) => {
      const a = a0 + (order[i] / n) * 6.283, k = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** 0.6, s = this.map?.starts?.[i]; let x = s ? s[0] : Math.round(clamp(this.W / 2 + Math.cos(a) * rx * k * 0.85, 2, this.W - 3)), y = s ? s[1] : Math.round(clamp(this.H / 2 + Math.sin(a) * ry * k * 0.85, 2, this.H - 3)); while (!this.free(x, y)) x = (x + 2) % (this.W - 2);
      const dx = this.W / 2 - x, dy = this.H / 2 - y, d = s ? s[2] : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3;
      Object.assign(p, { x, y, px: x, py: y, d, nx: x + D[d][0], ny: y + D[d][1], prog: 0, speed: 0, out: false, cd: 1.5, boost: 0, air: 0, hop: false, trail: [[x, y]], intent: null, at: 0, space: 50, steps: 0, ride: this.round }); this.grid[this.id(x, y)] = i + 1; p.brain.current = null;
    });
    this.emit("round", { round: this.round, text: this.demo ? null : `Round ${this.round} of ${this.rounds}` });
  }
  pace() { return this.demo ? 5.5 : Math.min(13, 6 + Math.max(0, this.rt) * 0.14); }
  alive() { return this.players.filter((p) => !p.out); }
  step() {
    if (this.over) return; this.t += DT; this.tick++; this.rt += DT; if (this.rt < 0) return;
    if (this.endAt !== null) { if (this.rt > this.endAt) { if (this.round >= this.rounds) { this.over = true; this.emit("over"); } else this.startRound(); } return; }
    if (!this.demo) this.shrink();
    const crashed = []; for (const p of rotate(this.players, this.tick)) {
      if (p.out) continue; p.cd -= DT; p.boost -= DT; p.speed = this.pace() * (p.boost > 0 ? 1.6 : 1); p.prog += p.speed * DT * (p.hop ? 0.75 : 1); if (p.prog < 1) continue;
      p.prog -= 1; const cell = this.id(p.nx, p.ny);
      if (!this.free(p.nx, p.ny)) { const q = this.players.find((k) => k !== p && !k.out && k.x === p.nx && k.y === p.ny && this.t - k.at < 0.07); crashed.push(p); p.by = this.players[(this.grid[cell] || 0) - 1]; if (q && !crashed.includes(q)) { crashed.push(q); q.by = p; } continue; }
      p.px = p.x; p.py = p.y; p.x = p.nx; p.y = p.ny; p.at = this.t; p.hop = false; p.steps++; this.grid[cell] = p.i + 1; p.trail.push([p.x, p.y]); this.think(p);
    }
    if (crashed.length) this.crash(crashed);
  }
  crash(list) {
    for (const p of list) { if (p.out) continue; p.out = true; p.intent = null; this.emit("crash", { id: p.id, x: p.x + D[p.d][0] * 0.5, y: p.y + D[p.d][1] * 0.5, text: p.by && p.by !== p && p.by !== undefined ? `${p.name} hit ${p.by.name}'s ribbon` : `${p.name} is out` }); if (p.by && p.by !== p && !p.by.out) p.by.cuts++; }
    const left = this.alive(); for (const p of list) p.score += this.n - left.length - list.length; this.outs.push(list.map((p) => p.id));
    if (!this.demo) for (const p of list) { for (let i = 0; i < this.grid.length; i++) if (this.grid[i] === p.i + 1) this.grid[i] = 0; }
    if (left.length <= 1 && !this.demo) { if (left[0]) { left[0].score += this.n - 1; left[0].intent = null; } this.endAt = this.rt + REST; this.emit("roundwin", { id: left[0]?.id, text: left[0] ? `${left[0].name} takes the round` : "Nobody makes it" }); }
  }
  shrink() {
    const at = CLOSE_AT + this.rings * CLOSE_EVERY; if (this.rings === 0 && !this.warned && this.rt > CLOSE_AT - 4) { this.warned = 1; this.emit("warn", { text: "The edge is about to close in" }); } if (this.rt < at || this.ringOf(this.W >> 1, this.H >> 1) < this.rings) return;
    const r = this.rings++, hit = []; for (let y = 0; y < this.H; y++) for (let x = 0; x < this.W; x++) if (this.ringOf(x, y) === r) this.grid[this.id(x, y)] = WALL; for (const p of this.alive()) if (this.ringOf(p.x, p.y) <= r) hit.push(p); this.emit("ring", { r }); if (hit.length) { for (const p of hit) p.by = null; this.crash(hit); }
  }
  /** Seconds from now until a cell's ring closes. */
  closes(x, y) { return this.demo ? 1e9 : CLOSE_AT + this.ringOf(x, y) * CLOSE_EVERY - this.rt; }

  /** Who reaches each open cell first, if p were standing at (x, y)? Fills this.count[owner]. solo: ignore the others. */
  flood(p, x, y, solo) {
    const { grid, own, q, dist, W, H } = this, cnt = (this.count ||= new Int32Array(12)), sp = this.pace(); cnt.fill(0); own.fill(0); let a = 0, b = 0; const add = (cx, cy, who, d) => { const i = cy * W + cx; own[i] = who; dist[i] = d; q[b++] = i; };
    add(x, y, p.i + 1, 1); this.met = false; if (!solo) for (const r of rotate(this.players, this.tick)) // a different seat first each time: ties on a grid are common
      if (r !== p && !r.out && !own[this.id(r.x, r.y)]) add(r.x, r.y, r.i + 1, r.boost > 0 ? 0 : r.prog > 0.5 ? 0 : 1);
    while (a < b) { const i = q[a++], who = own[i], d = dist[i] + 1, cx = i % W, cy = (i / W) | 0; for (let k = 0; k < 4; k++) { const nx = cx + D[k][0], ny = cy + D[k][1]; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = ny * W + nx; if (own[j]) { if (own[j] !== who && (who === p.i + 1 || own[j] === p.i + 1)) this.met = true; continue; } if (grid[j] || this.closes(nx, ny) < d / sp + 0.15) continue; own[j] = who; dist[j] = d; cnt[who]++; q[b++] = j; } }
    return cnt;
  }
  think(p) {
    const turn = (d) => { p.d = d; p.nx = p.x + D[d][0]; p.ny = p.y + D[d][1]; };
    if (p.script) { p.intent = p.say || "claim"; for (const [n, d, trick] of p.script) if (n === p.steps) { if (d !== null) turn(d); if (trick) this.trick(p, trick); } if (!p.hop) turn(p.d); return; }
    const B = p.brain, d = B.dial, foes = this.alive().filter((q) => q !== p), ready = p.cd <= 0, gap = (q) => Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
    const got = B.pickTarget(foes.map((q) => ({ p: q, d: gap(q) + p.rng.next() * 0.9, lead: ramp(q.score, 0, 2 * this.n), power: clamp(q.space / 60, 0, 1) })), 8), t = got?.p, dt = t ? gap(t) : 50, opts = [];
    for (let k = 0; k < 4; k++) {
      if (k === (p.d + 2) % 4) continue; let x = p.x + D[k][0], y = p.y + D[k][1], kind = null; const inside = x >= 0 && y >= 0 && x < this.W && y < this.H;
      if (!this.free(x, y)) { if (!ready || !inside || this.grid[this.id(x, y)] === WALL) continue; if (p.c.trick === "jump") { const x2 = x + D[k][0], y2 = y + D[k][1]; if (!this.free(x2, y2)) continue; x = x2; y = y2; kind = "jump"; } else if (p.c.trick === "cut") kind = "cut"; else continue; }
      if (this.closes(x, y) < 1.6 / this.pace()) continue;
      const was = this.grid[this.id(x, y)]; this.grid[this.id(x, y)] = 0; const c = this.flood(p, x, y, false), terr = c[p.i + 1], theirs = t ? c[t.i + 1] : 0, alone = !this.met; const reach = alone ? terr : this.flood(p, x, y, true)[p.i + 1]; this.grid[this.id(x, y)] = was;
      let walls = 0, risk = 0; for (let m = 0; m < 4; m++) { const ax = x + D[m][0], ay = y + D[m][1]; if (!this.free(ax, ay) && !(ax === p.x && ay === p.y)) walls++; } for (const q of foes) if (Math.abs(q.x - x) + Math.abs(q.y - y) <= 1) risk = 1;
      opts.push({ k, x, y, kind, terr, theirs, reach, alone, walls, risk, target: t ? Math.abs(t.x + D[t.d][0] * 3 - x) + Math.abs(t.y + D[t.d][1] * 3 - y) : 0, mid: Math.hypot(x - this.W / 2, y - this.H / 2), near: foes.length ? Math.min(...foes.map((q) => Math.hypot(q.x - x, q.y - y))) : 20 });
    }
    if (!opts.length) { turn(p.d); p.intent = "pack_tight"; return; }
    const plain = opts.filter((o) => !o.kind), pool = plain.length ? plain : opts, maxR = Math.max(...opts.map((o) => o.reach), 1), maxT = Math.max(...opts.map((o) => o.terr), 1), maxE = Math.max(...opts.map((o) => o.theirs), 1), alone = pool.every((o) => o.alone); let open = 0; for (let i = 0; i < this.grid.length; i++) if (!this.grid[i]) open++; p.space = (100 * maxT) / Math.max(1, open);
    const special = opts.filter((o) => o.kind), bestPlain = plain.length ? Math.max(...plain.map((o) => o.terr)) : 0, gain = special.length ? Math.max(...special.map((o) => o.terr)) / Math.max(6, bestPlain) : 0, behind = foes.some((q) => { const ax = (q.x - p.x) * -D[p.d][0] + (q.y - p.y) * -D[p.d][1], side = Math.abs((q.x - p.x) * D[p.d][1]) + Math.abs((q.y - p.y) * D[p.d][0]); return ax > 1 && ax < 9 && side < 6; });
    const useful = !ready ? 0 : p.c.trick === "boost" ? (alone ? 0 : 0.2 + 0.4 * ramp(dt, 14, 5)) : p.c.trick === "bar" ? (behind ? 0.6 : 0.1) : special.length ? ramp(gain, 1, 2.2) * 0.9 : 0;
    const scores = { claim: alone ? 0.1 : 0.55, cut_off: t && !alone ? 0.3 + 0.28 * ramp(dt, 18, 4) : 0, crowd: t && !alone ? 0.2 + 0.12 * ramp(dt, 12, 3) : 0, pack_tight: alone ? 0.95 : 0.2 + 0.15 * ramp(p.space, 30, 8), take_middle: alone ? 0 : 0.46 * ramp(this.rt, 6, 1) + 0.14, keep_away: alone ? 0 : 0.24 + 0.12 * ramp(dt, 8, 2), trick: useful };
    const read = (k) => ({ target_distance: dt, my_space: p.space, bikes_left: foes.length + 1, round_time: this.rt, closing_in: Math.max(0, CLOSE_AT - this.rt), trick_ready: ready ? 1 : 0 })[k];
    const act = B.choose(scores, read, this.rt); p.intent = act; p.target = t;
    if (act === "trick") { if (p.c.trick === "boost" || p.c.trick === "bar") this.trick(p, p.c.trick); }
    const cands = act === "trick" && special.length ? special : pool; let top = -1e9, best = cands[0];
    for (const o of cands) {
      const T = o.terr / maxT; let s = o.k === p.d ? 0.06 : 0; s -= 2.6 * (1 + 0.28 * d.caution) * Math.max(0, 0.85 - o.reach / maxR) + (o.reach < 5 ? 1 : 0) + o.risk * (0.5 + 0.15 * d.caution);
      if (act === "cut_off") s += 0.55 * T - 1.1 * (o.theirs / maxE) - 0.02 * o.target; else if (act === "crowd") s += 0.35 * T - 0.09 * o.target; else if (act === "pack_tight") s += (alone ? 1.5 * (o.reach / maxR) : 0.5 * T) + 0.3 * o.walls; else if (act === "take_middle") s += 0.4 * T - 0.1 * o.mid; else if (act === "keep_away") s += 0.45 * T + 0.09 * Math.min(14, o.near); else s += 1.2 * T;
      s += p.rng.bell() * 0.09; if (s > top) { top = s; best = o; }
    }
    turn(best.k); if (best.kind) this.trick(p, best.kind);
  }
  trick(p, kind) {
    if (kind === "boost") { p.boost = 1.3; this.emit("boost", { id: p.id, x: p.x, y: p.y }); }
    if (kind === "jump") { p.nx = p.x + D[p.d][0] * 2; p.ny = p.y + D[p.d][1] * 2; p.hop = true; p.trail.push(null); this.emit("jump", { id: p.id, x: p.x, y: p.y, text: this.demo ? null : `${p.name} hops the ribbon` }); }
    if (kind === "cut") { const x = p.x + D[p.d][0], y = p.y + D[p.d][1]; this.slice(x, y); this.emit("cut", { id: p.id, x, y, text: this.demo ? null : `${p.name} slices through` }); }
    if (kind === "bar") { const bx = p.x - D[p.d][0] * 2, by = p.y - D[p.d][1] * 2, cells = []; for (const s of [-1, 1]) for (let k = 1; k <= 3; k++) { const x = bx + D[p.d][1] * k * s, y = by + D[p.d][0] * k * s; if (!this.free(x, y)) break; this.grid[this.id(x, y)] = p.i + 1; cells.push([x, y]); } if (cells.length) { (p.bars ||= []).push({ cells, round: this.round }); this.emit("bar", { id: p.id, x: bx, y: by, cells }); } }
    p.cd = p.c.cd;
  }
  slice(x, y) { const w = this.grid[this.id(x, y)]; if (!w || w === WALL) return; this.grid[this.id(x, y)] = 0; (this.holes ||= []).push({ x, y, who: w - 1, round: this.round }); }

  ranking() { const last = (p) => this.outs.findIndex((l) => l.includes(p.id)), L = (p) => { const k = last(p); return k < 0 ? 99 : k; }; return [...this.players].sort((a, b) => b.score - a.score || b.cuts - a.cuts || L(b) - L(a) || a.i - b.i).map((p) => p.id); }
  tied(a, b) { return a.score === b.score && a.cuts === b.cuts; }
  status(p) { return { out: p.out, value: `${p.score}`, unit: p.score === 1 ? "point" : "points", intent: p.out ? "crashed" : p.intent ? manifest.actions[p.intent].label + (["cut_off", "crowd"].includes(p.intent) && p.target ? ` ${p.target.name}` : "") : "" }; }
  clock() { return this.rt < CLOSE_AT ? CLOSE_AT - Math.max(0, this.rt) : null; }
  clockLabel() { return this.rt < CLOSE_AT ? `Round ${this.round} of ${this.rounds}, edge closes in` : `Round ${this.round} of ${this.rounds}, edge closing`; }
}

const P = (i, cls, script, say) => ({ id: "d" + i, name: ["Red", "Yellow", "Blue"][i], color: ["red", "yellow", "blue"][i], hat: ["viking", "party", "cowboy"][i], cls, script, say });
const MAP = (...starts) => ({ W: 18, H: 10, starts });
export const demo = [
  { caption: "Your ribbon is a wall. Hit one and you're out", secs: 4.2, map: MAP([2, 3, 0], [9, 8, 3]), players: [P(0, "racer", [[11, 1]], "claim"), P(1, "racer", [[4, 2]], "claim")], prep: (s) => { s.rt = 0; s.players[0].script = []; s.players[1].script = [[7, 2]]; } },
  { caption: "Cut in front of someone to box them in", secs: 4.4, map: MAP([3, 6, 0], [1, 4, 0]), players: [P(0, "racer", []), P(1, "racer", [], "cut_off")], prep: (s) => { s.rt = 0; s.players[1].script = [[3, 0, "boost"], [11, 1], [15, 2]]; s.players[0].script = [[10, 3]]; s.players[1].boost = 1; } },
  { caption: "Each class has a trick: boost, hop, slice or drop a wall", secs: 4.4, map: MAP([1, 3, 0], [8, 9, 3], [1, 6, 0]), players: [P(0, "jumper", []), P(1, "roadblock", []), P(2, "cutter", [])], prep: (s) => { s.rt = 0; s.players[0].script = [[6, 0, "jump"]]; s.players[2].script = [[6, 0, "cut"]]; s.players[1].script = [[7, 0], [9, 0, "bar"]]; } },
  { caption: "Later the edge closes in, until one bike is left", secs: 4.4, map: MAP([3, 2, 0], [14, 7, 2]), players: [P(0, "racer", []), P(1, "racer", [])], prep: (s) => { s.rt = 0; s.players[0].script = [[9, 1], [11, 2], [18, 1]]; s.players[1].script = [[9, 3], [11, 0], [18, 3]]; s.closes = () => 1e9; }, during: (s) => { const at = [1, 2.1, 3.2][s.rings]; if (at && s.t > at) { const r = s.rings++; for (let y = 0; y < s.H; y++) for (let x = 0; x < s.W; x++) if (s.ringOf(x, y) === r) s.grid[s.id(x, y)] = WALL; s.emit("ring", { r }); } } },
];
