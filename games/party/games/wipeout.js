// Wipeout: a foam course over a paddling pool. Along the course: x, start to finish. Across it: y, from -H to H.
// Every obstacle is a function of time, so a toy can ask "if I go now, does anything hit me?" and get an exact answer.
import { DT, TAU, clamp, ramp, angDiff } from "../engine/core.js";
import { Sim, actor } from "../engine/arena.js";

export const manifest = {
  id: "wipeout", name: "Wipeout", teams: false, min: 2, max: 10,
  goal: "Finish the course first, or get the farthest.",
  rules: ["Fall in the pool and you start that obstacle again.", "Every obstacle moves on a beat: wait for the gap, or just go.", "The pool rises from behind at 70 seconds, or once half of you are across.", "Six of eight obstacles, picked fresh each match."],
  classes: [
    { id: "sprinter", name: "Sprinter", desc: "The fastest legs.", speed: 2.3, hop: 0.45 },
    { id: "jumper", name: "Jumper", desc: "Hops the sweeper and the rolling log, and rarely misses the springboard.", speed: 2.12, hop: 0.85, spring: 0.9 },
    { id: "sturdy", name: "Sturdy", desc: "Knocks push it half as far. Hard to shove.", speed: 2.07, hop: 0.4, mass: 1.8, knock: 0.45 },
    { id: "lucky", name: "Lucky", desc: "The first two times it falls in, it bounces straight back out.", speed: 2.1, hop: 0.5, saves: 2 },
  ],
  dials: {
    patience: { desc: "waits for the gap instead of going now", up: ["patien", "wait", "gap", "time it", "timing"], down: ["go now", "never wait", "rush", "hurry", "impatient"] },
    risk: { desc: "takes the fast side and the springboard", up: ["risk", "fast side", "shortcut", "springboard", "yolo", "brave"], down: ["safe", "careful", "cautious", "plank", "slow and steady"] },
    aggression: { desc: "shoves people into the pool", up: ["aggress", "shove", "push", "knock", "barge", "mean"], down: ["peaceful", "gentle", "leave them alone", "nice"] },
    confidence: { desc: "trusts its own line instead of following others", up: ["confident", "lead", "own way", "trust", "first"], down: ["follow", "copy", "behind someone", "let others go first"] },
  },
  actions: {
    go: { label: "go now", desc: "run straight on, whatever is moving", dials: { patience: -1, risk: 0.3 }, words: ["go now", "run", "straight", "charge", "rush", "don't stop"] },
    wait: { label: "wait for the gap", desc: "stop before the obstacle and go when it's clear", dials: { patience: 1 }, words: ["wait", "gap", "timing", "time it", "pause"] },
    safe: { label: "take the safe side", desc: "move to the line where the fewest things hit", dials: { risk: -1 }, words: ["safe side", "safe", "edge", "plank", "long way"] },
    fast: { label: "take the fast side", desc: "the straight line, or the springboard", dials: { risk: 1 }, words: ["fast side", "shortcut", "springboard", "middle", "fast way"] },
    shove: { label: "shove", desc: "push someone towards the water", dials: { aggression: 1 }, words: ["shove", "push", "knock", "barge", "into the pool"] },
    follow: { label: "follow", desc: "copy someone ahead: their line and their timing", dials: { confidence: -1 }, words: ["follow", "copy", "behind", "let them go first"] },
  },
  readings: {
    progress: { desc: "percent of the course done", lo: 0, hi: 100, mid: 50, high: true, words: ["halfway", "percent", "progress", "near the end", "finish"] },
    danger: { desc: "chance of being hit if I go now, in percent", lo: 0, hi: 100, mid: 40, high: true, words: ["danger", "risky", "about to hit", "moving", "clear"], lowWords: ["clear"] },
    place: { desc: "my place right now, 1 is in front", lo: 1, hi: 10, mid: 1, words: ["first", "leading", "in front", "last", "losing", "behind"], highWords: ["last", "losing", "behind"] },
    time_left: { desc: "seconds left", lo: 0, hi: 100, mid: 30, words: ["seconds", "end", "late", "last"], lowWords: ["end", "late", "last"] },
    pool_distance: { desc: "steps between me and the rising pool", lo: 0, hi: 60, mid: 8, words: ["pool", "water", "flood", "rising"] },
    falls: { desc: "times I've fallen in", lo: 0, hi: 6, mid: 1, high: true, words: ["fell", "fall in", "splash", "wet"] },
  },
  ideas: ["Wait for every gap, then go.", "Always take the fast side.", "Follow whoever is in front of me.", "Shove people into the pool at the sweeper.", "Take the safe side, but hurry when the pool rises."],
};
export const KINDS = ["sweeper", "balls", "punch", "log", "steps", "doors", "hammers", "plank"];
export const NAMES = { sweeper: "the sweeper", balls: "the big balls", punch: "the punching walls", log: "the rolling log", steps: "the sinking steps", doors: "the door wall", hammers: "the hammers", plank: "the springboard" };
const RUN = 2.15; // the pace the balls, hammers and steps are timed for: start in the gap and it travels with you
const GAP = 1.9, START = 2.4, RISE_T = 70, FLOOD = 30, PR = 0.3;
const ordinal = (n) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
const frac = (u) => u - Math.floor(u);

// Each obstacle: x0..x1 along the course. danger(x, y, t) is 1 where standing then gets you hit; hit(p, t, sim) does the hitting.
const MAKE = {
  sweeper(s, x) {
    const R = s.H + 0.2, cx = x + R + 0.2, w = (s.rng.next() < 0.5 ? 1 : -1) * s.rng.range(1.15, 1.35), ph = s.rng.range(0, TAU);
    const arc = (X, Y, t) => { const r = Math.hypot(X - cx, Y); if (r > R + 0.15 || r < 0.35) return 9; const a = Math.atan2(Y, X - cx), th = w * t + ph; return Math.min(Math.abs(angDiff(a, th)), Math.abs(angDiff(a, th + Math.PI))) * r; };
    return { kind: "sweeper", x0: x, x1: cx + R + 0.2, cx, R, w, ph, low: true, fast: s.H - 0.5, pillar: { x: cx, y: 0, r: 0.42 },
      danger: (X, Y, t) => (arc(X, Y, t) < 0.45 ? 1 : 0),
      hit(p, t, sim) { if (arc(p.x, p.y, t) < 0.28) { const a = Math.atan2(p.y, p.x - cx), k = Math.sign(w) * (3.2 + 2.3 * ramp(Math.hypot(p.x - cx, p.y), 0.5, R)); sim.knock(p, -Math.sin(a) * k, Math.cos(a) * k, 0.5, "sweeper"); } } };
  },
  balls(s, x) {
    const H = s.H, w = s.rng.range(1.0, 1.35), base = s.rng.range(0, TAU), bs = [0, 1, 2, 3].map((k) => ({ x: x + 1.0 + k * 1.55, w, ph: base - (w * k * 1.55) / RUN + (k % 2) * Math.PI, r: 0.72 })), A = H - 0.3, yb = (b, t) => A * Math.sin(b.w * t + b.ph);
    return { kind: "balls", x0: x, x1: x + 6.6, bs, yb, fast: 0,
      danger: (X, Y, t) => { for (const b of bs) if (Math.hypot(X - b.x, Y - yb(b, t)) < b.r + 0.45) return 1; return 0; },
      hit(p, t, sim) { for (const b of bs) { const by = yb(b, t), d = Math.hypot(p.x - b.x, p.y - by) || 1e-6; if (d < b.r + PR - 0.05) { const vy = A * b.w * Math.cos(b.w * t + b.ph); sim.knock(p, ((p.x - b.x) / d) * 3, ((p.y - by) / d) * 3 + vy * 1.25, 0.6, "ball"); return; } } } };
  },
  punch(s, x) {
    const H = s.H, P = 2.5, first = s.rng.next() < 0.5 ? 1 : -1, ws = [0, 1, 2].map((k) => ({ x: x + 1.1 + k * 2.2, s: k % 2 ? -first : first, ph: s.rng.next() })), far = 2 * H * 0.62;
    const out = (w, t) => { const u = frac(t / P + w.ph); return u < 0.1 ? u / 0.1 : u < 0.38 ? 1 : u < 0.6 ? 1 - (u - 0.38) / 0.22 : 0; }, reach = (w, t) => 0.12 + out(w, t) * far, pushing = (w, t) => frac(t / P + w.ph) < 0.12;
    return { kind: "punch", x0: x, x1: x + 6.6, ws, reach, P, fast: 0,
      danger: (X, Y, t) => { for (const w of ws) if (Math.abs(X - w.x) < 0.6 && w.s * Y > H - Math.max(reach(w, t), reach(w, t + 0.2)) - 0.25) return 1; return 0; },
      hit(p, t, sim) { for (const w of ws) { if (Math.abs(p.x - w.x) > 0.45 + PR) continue; const face = H - reach(w, t); if (w.s * p.y > face - PR) { if (pushing(w, t)) { sim.knock(p, 0, -w.s * 8.5, 0.6, "punch"); return; } p.y = w.s * (face - PR); } } } };
  },
  log(s, x) {
    const len = 6, w = s.rng.range(1.0, 1.3), ph = s.rng.range(0, TAU), xb = (t) => x + 0.6 + (len - 1.2) * (0.5 + 0.5 * Math.sin(w * t + ph)), vb = (t) => (len - 1.2) * 0.5 * w * Math.cos(w * t + ph);
    return { kind: "log", x0: x, x1: x + len, xb, vb, low: true, fast: 0,
      danger: (X, Y, t) => (Math.abs(X - xb(t)) < 0.5 ? 1 : 0),
      hit(p, t, sim) { if (Math.abs(p.x - xb(t)) < 0.34) { const v = vb(t); sim.knock(p, v * 1.4 + Math.sign(v || 1) * 1.6, p.rng.range(-2.4, 2.4), 0.9, "log"); } } };
  },
  steps(s, x) {
    const H = s.H, P = 3.6, base = s.rng.next(), rows = [0, 1, 2, 3, 4].map((k) => ({ x: x + 0.3 + k * 1.45, ph: [frac(base - k * 0.16), frac(base + 0.5 - k * 0.16)] })), side = (Y) => (Y > 0 ? 1 : 0);
    const sunk = (r, i, t) => { const u = frac(t / P + r.ph[i]); return u > 0.64 && u < 0.93; }, at = (X) => rows.find((r) => X >= r.x && X < r.x + 1.2);
    return { kind: "steps", look: 2.6, x0: x, x1: x + 0.3 + 5 * 1.45, rows, P, sunk, lanes: [-H / 2, H / 2],
      ground: (X, Y, t) => { const r = at(X); return !r || !sunk(r, side(Y), t); },
      danger: (X, Y, t) => { const r = at(X); return r && (sunk(r, side(Y), t) || sunk(r, side(Y), t + 0.35)) ? 1 : 0; } };
  },
  doors(s, x) {
    const H = s.H, n = Math.max(3, Math.round((H * 2) / 1.05)), wx = x + 1.3, real = s.rng.shuffle([...Array(n).keys()]).slice(0, Math.max(1, Math.round(n * 0.45))), dw = (2 * H) / n;
    const ds = [...Array(n).keys()].map((k) => ({ k, y: -H + dw * (k + 0.5), real: real.includes(k), seen: false })), door = (Y) => ds[clamp(Math.floor((Y + H) / dw), 0, n - 1)], mid = ds.reduce((a, b) => (Math.abs(b.y) < Math.abs(a.y) ? b : a));
    return { kind: "doors", x0: x, x1: x + 2.6, wx, ds, dw, door, lanes: ds.map((d) => d.y), get fast() { return mid.seen && !mid.real ? undefined : mid.y; }, avoid: (y) => { const real = ds.filter((d) => d.seen && d.real), ok = real.length ? real : ds.filter((d) => !d.seen); return ok.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a), ok[0]).y; },
      danger: (X, Y) => { if (Math.abs(X - wx) > 0.35) return 0; const d = door(Y); return d.seen ? (d.real ? 0 : 1) : 0.55; },
      hit(p, t, sim) { if (p.x < wx - 0.32 || p.x > wx + 0.1 || p.vx <= 0) return; const d = door(p.y); if (!d.real) { p.x = wx - 0.33; p.vx = 0; sim.knock(p, -3.2, 0, 0.7, "door", false); if (!d.seen) { d.seen = true; sim.emit("fake", { k: d.k, id: p.id, x: wx, y: d.y }); } } else if (!d.seen) { d.seen = true; sim.emit("open", { k: d.k, id: p.id, x: wx, y: d.y, text: `${p.name} finds a real door` }); } } };
  },
  hammers(s, x) {
    const H = s.H, w = s.rng.range(1.65, 2.0), base = s.rng.range(0, TAU), hs = [0, 1, 2].map((k) => ({ x: x + 1.2 + k * 1.7, w, ph: base - (w * k * 1.7) / RUN + (k % 2) * Math.PI })), A = H * 1.02, yh = (h, t) => A * Math.sin(h.w * t + h.ph);
    return { kind: "hammers", x0: x, x1: x + 5.6, hs, yh, A, fast: 0,
      danger: (X, Y, t) => { for (const h of hs) if (Math.abs(X - h.x) < 0.65 && Math.abs(Y - yh(h, t)) < 0.9) return 1; return 0; },
      hit(p, t, sim) { for (const h of hs) if (Math.abs(p.x - h.x) < 0.3 + PR && Math.abs(p.y - yh(h, t)) < 0.35 + PR) { const v = A * h.w * Math.cos(h.w * t + h.ph); sim.knock(p, -1.2, v * 1.3 + Math.sign(v || 1) * 2.5, 0.6, "hammer"); return; } } };
  },
  plank(s, x) {
    const H = s.H, g0 = x + 1.5, g1 = g0 + 3.6, py = H - 0.42, onPlank = (Y) => Math.abs(Math.abs(Y) - py) < 0.3;
    return { kind: "plank", x0: x, x1: g1 + 0.6, g0, g1, py, spring: x + 0.85, lanes: [-py, py, 0], fast: 0,
      ground: (X, Y) => X < g0 || X > g1 || onPlank(Y), slow: (X, Y) => (X >= g0 - 0.2 && X <= g1 + 0.2 && onPlank(Y) ? 0.6 : 1),
      danger: (X, Y) => (X >= g0 && X <= g1 && !onPlank(Y) && Math.abs(Y) > 0.6 ? 1 : 0), still: (p, Y) => (Math.abs(Y) < 0.6 ? 1 - (p.c.spring || 0.62) : 0),
      hit(p, t, sim) { if (!p.fly && Math.abs(p.y) < 0.6 && p.x > x + 0.6 && p.x < g0) { const ok = p.rng.next() < (p.c.spring || 0.62) || p.force === "fast"; p.fly = { t: 0, T: ok ? 1 : 0.75, x0: p.x, y0: p.y, x1: ok ? g1 + 0.5 : (g0 + g1) / 2, y1: p.y * 0.5, ok }; sim.emit("spring", { id: p.id, x: p.x, y: p.y }); } } };
  },
};

export function create(o) { return new Wipeout(o); }

class Wipeout extends Sim {
  constructor(o) {
    super(manifest, o, o.players); this.H = 1.6 + 0.12 * Math.max(this.n, this.all.length); this.flood = -99; this.done = 0; this.rise = RISE_T;
    let x = START; this.mods = (this.map.mods || this.rng.shuffle([...KINDS]).slice(0, 6)).map((k) => { const m = MAKE[k](this, x); x = m.x1 + GAP; return m; }); this.L = x - GAP + 2.4;
    const per = Math.max(2, Math.round(this.H * 1.6)), H = this.H; this.lanes = [-0.7, -0.35, 0, 0.35, 0.7].map((k) => k * (H - 0.35) / 0.7);
    this.rng.shuffle([...this.all]).forEach((p, k) => Object.assign(p, { x: 0.9 - Math.floor(k / per) * 0.75, y: (((k % per) + 0.5) / per - 0.5) * (2 * H - 0.6), kx: 0, ky: 0, air: 0, jcd: 0, hcd: 0, fall: 0, fly: null, cp: 0.6, finish: null, falls: 0, hits: 0, saves: p.c.saves || 0, best: 0, hold: false, hx: 0, goAt: 0, ty: 0, waited: 0, cd: 1.5, shoves: 0, a: 0 })); for (const p of this.all) p.ty = p.y;
  }
  modAt(p) { return this.mods.find((m) => p.x < m.x1 + 0.2) || null; }
  knock(p, kx, ky, stun, what, count = true) { const k = p.c.knock || 1; p.kx += kx * k; p.ky += ky * k; p.stun = Math.max(p.stun, stun * (0.6 + 0.4 * k)); p.hcd = 0.45; p.air = 0; if (count) p.hits++; this.emit("hit", { id: p.id, what, x: p.x, y: p.y }); }
  splash(p) {
    const m = this.modAt(p); p.fly = null; p.kx = p.ky = 0; p.vx = p.vy = 0; p.air = 0;
    if (p.saves > 0) { p.saves--; if (Math.abs(p.y) > this.H - 0.2) p.y = Math.sign(p.y) * (this.H - 0.5); else p.x = Math.min(p.x, m ? m.x0 - 0.4 : p.x); p.stun = 0.4; this.emit("save", { id: p.id, x: p.x, y: p.y, text: `${p.name} bounces back out` }); return; }
    p.falls++; p.fall = 1.8; p.fx = p.x; p.fy = clamp(p.y, -this.H - 0.6, this.H + 0.6); this.emit("splash", { id: p.id, by: p.byId, x: p.fx, y: p.fy, text: p.byId ? `${this.all.find((q) => q.id === p.byId).name} shoves ${p.name} in` : `${p.name} falls in` }); p.byId = null;
  }
  order() { return [...this.all].sort((a, b) => (a.finish ?? 1e9) - (b.finish ?? 1e9) || b.best - a.best || (a.outT ?? 1e9) - (b.outT ?? 1e9)); }
  step() {
    if (this.over) return; this.t += DT; this.tick++; const end = this.closing(); if (this.over) return; const list = this.rota();
    if (!end && !this.demo) { if (this.rise > this.t && this.done * 2 >= this.n) { this.rise = this.t; this.emit("rise", { text: "Half are across. The pool is rising!" }); } else if (this.t >= RISE_T && this.t - DT < RISE_T && this.rise === RISE_T) this.emit("rise", { text: "The pool is rising!" }); this.flood = this.t < this.rise ? -99 : -1.5 + (this.L + 3) * ((this.t - this.rise) / FLOOD) ** 1.15; }
    if (!end) for (const p of list) if (!p.out && p.finish === null && this.thinks(p)) this.think(p);
    for (const p of list) this.move(p, end); this.separate(list.filter((p) => !p.out && p.fall <= 0 && !p.fly && p.finish === null), PR, (a, b) => { a.kx *= 0.9; b.kx *= 0.9; });
    for (const p of list) if (!p.out && p.fall <= 0 && !p.fly && p.finish === null) { if (Math.abs(p.y) > this.H + 0.05) this.splash(p); else { const m = this.modAt(p); if (m?.ground && p.air <= 0 && !m.ground(p.x, p.y, this.t)) this.splash(p); } }
    if (this.demo || end) return;
    for (const p of list) if (!p.out && p.finish === null) {
      if (p.x >= this.L - 0.3 && p.fall <= 0) { p.finish = this.t; p.best = this.L; this.emit("finish_line", { id: p.id, x: p.x, y: p.y, text: this.done++ ? `${p.name} finishes ${ordinal(this.done)}` : `${p.name} wins the course!` }); }
      else if ((p.fall > 0 ? p.cp : p.x) < this.flood) { p.out = true; p.outT = this.t; this.emit("washed", { id: p.id, x: p.x, y: p.y, text: `The pool gets ${p.name}` }); }
    }
    if (this.all.every((p) => p.out || p.finish !== null) || this.t > this.rise + FLOOD + 2) this.finish(2.6, null);
  }
  move(p, end) {
    p.cd -= DT; p.jcd -= DT; p.hcd -= DT; p.air -= DT; if (p.out) return;
    if (p.finish !== null) { p.mx = p.x < this.L + 1.6 ? 0.5 : 0; p.my = 0; this.walk(p, 1.5); return; }
    if (p.fall > 0) { if ((p.fall -= DT) <= 0) { p.x = p.cp; p.y = p.rng.range(-0.5, 0.5) * this.H; p.ty = p.y; p.vx = p.vy = 0; p.stun = 0.3; p.hold = false; this.emit("back", { id: p.id }); } return; }
    if (p.fly) { const f = p.fly; f.t += DT; const k = Math.min(1, f.t / f.T); p.x = f.x0 + (f.x1 - f.x0) * k; p.y = f.y0 + (f.y1 - f.y0) * k; p.z = Math.sin(k * Math.PI) * (f.ok ? 1.5 : 0.9); if (k >= 1) { p.fly = null; p.z = 0; if (!f.ok) this.splash(p); else this.emit("land", { id: p.id, x: p.x, y: p.y }); } return; }
    const m = this.modAt(p);
    if (end) { p.mx = p.my = 0; } else { const tx = p.hold ? p.hx : p.x + 4; this.go(p, tx, p.ty, 0.35); if (!p.hold && Math.abs(p.ty - p.y) > 0.05) { p.mx = 1; p.my = clamp((p.ty - p.y) * 1.6, -1.4, 1.4); } if (m?.pillar) this.avoid(p, [m.pillar], PR); if (m?.door && p.x > m.wx - 1.5 && p.x < m.wx && m.door(p.y) !== m.door(p.ty)) p.mx = Math.min(p.mx, 0); }
    if (m?.low && p.jcd <= 0 && p.air <= 0 && p.stun <= 0 && !m.danger(p.x, p.y, this.t) && m.danger(p.x + p.vx * 0.22, p.y + p.vy * 0.22, this.t + 0.22)) { p.jcd = 1.1; if (p.rng.next() < p.c.hop) { p.air = 0.55; this.emit("hop", { id: p.id }); } }
    this.walk(p, p.c.speed * (m?.slow?.(p.x, p.y) ?? 1)); p.x += p.kx * DT; p.y += p.ky * DT; const f = Math.exp(-3.2 * DT); p.kx *= f; p.ky *= f; p.z = p.air > 0 ? Math.sin((p.air / 0.55) * Math.PI) * 0.55 : 0;
    if (m?.pillar) this.blocked(p, [m.pillar], PR); p.x = Math.max(p.x, -2);
    if (m && p.hcd <= 0 && (p.air <= 0 || !m.low) && p.x > m.x0 - 0.6 && p.x < m.x1 + 0.4) m.hit?.(p, this.t, this);
    if (m && p.x >= m.x0 - 0.3 && p.cp < m.x0 - 0.6) p.cp = m.x0 - 0.6; p.best = Math.max(p.best, Math.min(p.x, this.L));
  }
  /** The worst thing that happens on a straight run through m along lane y (only the next stretch where there are safe places to stop), starting after `wait` seconds. */
  cross(p, m, y, wait, err) { const v = p.c.speed, x0 = Math.max(p.x, m.x0 - 0.5), t0 = this.t + wait + err + Math.max(0, m.x0 - 0.5 - p.x) / v + 0.13 * (1 - clamp(wait > 0 ? 0 : p.vx / v, 0, 1)) + 0.08 * Math.abs(y - p.y); let worst = m.still?.(p, y) || 0; const x1 = Math.min(m.x1, x0 + (m.look || 4.2)); for (let x = x0; x <= x1 && worst < 1; x += v * 0.06) worst = Math.max(worst, m.danger(x, y, t0 + (x - x0) / (v * (m.slow?.(x, y) ?? 1)))); return worst; }
  think(p) {
    p.held = p.hold; p.hold = false; if (p.stun > 0 || p.fly || p.fall > 0) return; const m = this.modAt(p), d = p.brain.dial, H = this.H;
    const foes = this.all.filter((q) => q !== p && !q.out && q.finish === null && q.fall <= 0 && !q.fly), place = this.order().indexOf(p) + 1, gap = this.flood < -50 ? 60 : clamp(p.x - this.flood, 0, 60), hurry = ramp(gap, 9, 2), base = { progress: (100 * p.best) / this.L, place, time_left: this.clock(), pool_distance: gap, falls: p.falls };
    const near = m && p.x > m.x0 - 3.2, err = p.rng.bell() * 0.1, risk = (y, w) => this.cross(p, m, y, w, err), lanes = m?.lanes || this.lanes, cur = m?.avoid ? m.avoid(p.ty) : lanes.reduce((a, b) => (Math.abs(b - p.ty) < Math.abs(a - p.ty) ? b : a)), now = near ? risk(cur, 0) : 0;
    const fastR = near && m.fast !== undefined ? risk(m.fast, 0) : 1; let safeY = cur, safeR = now; if (near) for (const y of lanes) { const r = risk(y, 0) + 0.04 * Math.abs(y - p.y); if (r < safeR - 0.02) { safeR = r; safeY = y; } }
    const t = p.brain.pickTarget(foes.filter((q) => Math.abs(q.x - p.x) < 1.3 && Math.abs(q.y - p.y) < 1.3).map((q) => ({ p: q, d: Math.hypot(q.x - p.x, q.y - p.y), lead: q.best / this.L, power: (q.c.mass || 1) / 1.8 })), 1)?.p;
    const lead = near ? p.brain.pickTarget(foes.filter((q) => q.x > p.x + 0.4 && q.x < p.x + 5).map((q) => ({ p: q, d: q.x - p.x, lead: q.best / this.L, power: 0.5 })), 3)?.p : null; p.target = t;
    const act = this.decide(p, {
      go: near ? 0.2 + 0.3 * (1 - now) + 0.35 * hurry : 0.8, wait: near && now > 0.15 && p.x < m.x1 - 0.6 ? 0.22 + 0.45 * now - 0.35 * hurry - 0.05 * Math.min(6, p.waited) : 0,
      safe: near ? (safeR < now - 0.1 ? 0.24 + 0.5 * (now - safeR) : 0.1) : 0, fast: near && m.fast !== undefined ? 0.23 + 0.3 * (1 - fastR) + 0.1 * hurry : 0,
      shove: t && p.cd <= 0 ? 0.24 + 0.3 * ramp(Math.abs(t.y), H - 1.3, H - 0.4) + (near ? 0.08 : 0) : 0, follow: lead ? 0.22 + 0.3 * now + (m.kind === "doors" ? 0.15 : 0) - 0.04 * Math.min(4, p.waited) : 0,
    }, { ...base, danger: now * 100 });
    if (act !== "wait" && act !== "safe") p.goAt = 0; p.waited = act === "wait" || (act === "follow" && p.hold) ? p.waited + 0.1 : Math.max(0, p.waited - 0.05);
    // stand still before the obstacle; once in, keep going, except on the steps, where a toy can wait on a stone or step back or across to a dry one
    const stay = (y) => { if (p.x < m.x0 - 0.5) { p.hold = true; p.hx = m.x0 - 0.65; return; } if (!m.ground) return; const ok = (x, yy) => { for (let k = 0; k <= 0.8; k += 0.1) for (const dx of [0, PR + 0.1]) if (m.danger(x + dx, yy, this.t + k) || (m.ground && !m.ground(x + dx, yy, this.t + k))) return false; return true; }, x0 = p.held ? Math.min(p.hx, p.x) : p.x - 0.05;
      for (let back = 0; back <= (m.ground ? 2.01 : 0); back += 0.4) { const x = Math.max(m.x0 - 0.65, x0 - back); for (const yy of [y, ...(m.lanes || this.lanes).filter((l) => Math.abs(l - p.y) < 1.3)]) if (ok(x, yy)) { p.hold = true; p.hx = x; p.ty = yy; return; } if (x <= m.x0 - 0.65) break; } };
    // time it: find the start within three seconds that gives the clearest run, then go at that moment
    const timed = (y) => { if (!near) return; if (p.goAt > this.t) { stay(y); return; } let bd = 0, br = risk(y, 0); if (br > 0.15) for (let w = 0.25; w <= 3; w += 0.25) { const r = risk(y, w) + 0.04 * w; if (r < br - 0.2) { br = r; bd = w; } } if (bd > 0) { p.goAt = this.t + bd; stay(y); } };
    if (!m) return; // the last stretch: everyone just runs
    switch (act) {
      case "go": p.ty = near ? cur : clamp(p.ty, -H + 0.4, H - 0.4); break;
      case "wait": p.ty = cur; timed(cur); break;
      case "safe": p.ty = safeY; timed(safeY); break;
      case "fast": p.ty = m.fast ?? cur; break;
      case "shove": if (t) { p.ty = t.y; if (p.cd <= 0 && Math.hypot(t.x - p.x, t.y - p.y) < 0.75) { const s = Math.sign(t.y - p.y) || Math.sign(t.y) || 1, k = 1.8 / (t.c.mass || 1); p.cd = 2.6; p.shoves++; t.ky += s * 4.6 * k; t.kx += 0.5; t.stun = Math.max(t.stun, 0.45); t.byId = p.id; t.byT = this.t; this.emit("shove", { id: p.id, on: t.id, x: t.x, y: t.y }); } } break;
      case "follow": if (lead) { p.ty = m.avoid ? m.avoid(lead.y) : lead.y; if (lead.stun > 0 || lead.hold) timed(p.ty); } break;
    }
    // a reflex, whatever the plan: get off a step that's about to sink, onto whichever side holds
    if (m?.ground && p.x >= m.x0 && !m.ground(p.x, p.y, this.t + 0.55)) { p.hold = false; const ys = (m.lanes || this.lanes).filter((y) => m.ground(p.x, y, this.t + 0.55) && m.ground(p.x + 0.9, y, this.t + 0.9)); if (ys.length) p.ty = ys.reduce((a, b) => (Math.abs(b - p.y) < Math.abs(a - p.y) ? b : a)); }
    if (p.byId && this.t - p.byT > 1.5) p.byId = null;
  }
  ranking() { return this.order().map((p) => p.id); }
  tied(a, b) { return a.finish !== null ? a.finish === b.finish : b.finish === null && Math.abs(a.best - b.best) < 1e-6; }
  status(p) { const k = this.order().indexOf(p) + 1, pc = Math.round((100 * p.best) / this.L); return { out: p.out, value: p.finish !== null ? ordinal(k) : `${pc}%`, unit: p.finish !== null ? "across the line" : "of the course", intent: p.out ? "washed out" : p.finish !== null ? "done" : p.fall > 0 ? "splash" : p.fly ? "flying" : p.stun > 0 ? "knocked" : p.hold ? "waiting for the gap" : this.label(p, ["shove", "follow"]) }; }
  clock() { return Math.max(0, (this.t < this.rise ? this.rise : this.rise + FLOOD) - this.t); }
  clockLabel() { return this.t < this.rise ? "Pool rises in" : "The pool is rising"; }
}

const at = (p, x, y, o = {}) => Object.assign(p, { x, y, ty: y, best: x, cp: x, cd: 0, ...o });
export const demo = [
  { caption: "Every obstacle moves on a beat. Go now and you might get swept", secs: 4.4, map: { mods: ["sweeper"] }, players: [actor(0, "sprinter", "go"), actor(1, "jumper", "wait")], prep: (s) => { const m = s.mods[0]; at(s.all[0], m.x0 - 0.8, 1.1); at(s.all[1], m.x0 - 1.2, -0.9); m.w = 1.25; m.ph = 0; } },
  { caption: "Find the safe side: punches reach most of the way, not all", secs: 4.6, map: { mods: ["punch"] }, players: [actor(1, "sturdy", "go"), actor(4, "sprinter", "safe")], prep: (s) => { const m = s.mods[0]; at(s.all[0], m.x0 - 1.2, -m.ws[0].s * 0.2); at(s.all[1], m.x0 - 1.4, 0.8); } },
  { caption: "Some doors are fake. Let someone else find a real one", secs: 4.6, map: { mods: ["doors"] }, players: [actor(2, "sprinter", "fast"), actor(3, "lucky", "follow"), actor(5, "sturdy", "follow")], prep: (s) => { const m = s.mods[0], mid = m.door(0); m.ds.forEach((d) => (d.real = d.k === (mid.k + 1) % m.ds.length)); at(s.all[0], m.x0 - 1.4, mid.y); at(s.all[1], m.x0 - 2.2, 0.6); at(s.all[2], m.x0 - 2.6, -0.6); } },
  { caption: "Springboard or plank: fast and risky, or slow and safe", secs: 4.4, map: { mods: ["plank"] }, players: [actor(0, "jumper", "fast"), actor(1, "sturdy", "safe")], prep: (s) => { const m = s.mods[0]; at(s.all[0], m.x0 - 1, 0); at(s.all[1], m.x0 - 1.1, m.py - 0.3); } },
];
