// Small shared maths: seeded random numbers and helpers. No DOM, runs in node.
export const TAU = Math.PI * 2;
export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const ramp = (x, lo, hi) => clamp((x - lo) / (hi - lo), 0, 1); // 0 at lo, 1 at hi (works reversed too)
export const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
export function norm(x, y) { const l = Math.hypot(x, y) || 1e-9; return { x: x / l, y: y / l }; }

/** mulberry32. Every simulation draws only from its own stream, so a seed replays exactly. */
export class RNG {
  constructor(seed) { this.s = seed >>> 0; }
  next() {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(n) { return Math.floor(this.next() * n); }
  pick(a) { return a[this.int(a.length)]; }
  bell() { return (this.next() + this.next() + this.next()) * (2 / 3) - 1; } // about -1..1, peaked at 0
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = this.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
}

/** The list, started from a different place each tick, so no seat is always handled first or last. */
export function rotate(list, tick) { const n = list.length; if (n < 2) return list; const k = tick % n, r = [...list.slice(k), ...list.slice(0, k)]; return (tick / n) & 1 ? r.reverse() : r; }

export const DT = 1 / 60;          // every simulation runs on this step
export const THINK_EVERY = 6;      // ticks between one toy's decisions (10 a second)
