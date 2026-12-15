// Flick reader for the paper plane: turns the finger's path into a throw.
//
// Runs on the phone, where touch timestamps are exact; the desktop only ever
// sees the result, so network jitter never touches the velocity estimate.
//
// The estimator follows what Android's VelocityTracker and Flutter (which
// copies it) do for fling gestures:
//   - fit a quadratic, by least squares, to x(t) and y(t) over the last
//     HORIZON ms of samples (at least 3), and differentiate it;
//   - if the finger stopped (no movement for STOP ms) before lifting, the
//     velocity is zero: press, hold, lift is a drop, not a throw.
// Plus two throw-specific fixes:
//   - fingers brake in the last few ms before lifting, so the velocity is
//     read LOOKBACK ms before the lift rather than at it;
//   - a peak speed over the end of the stroke is kept as a floor, so a flick
//     that brakes hard still reads close to how fast it really moved.
//
// Units: positions in metres of real finger travel (CSS px x MM_PER_PX), time
// in ms, velocities in m/s. Phone screen axes: x right, y down, so forward
// (toward the top of the phone, into the world) is -y.

/** CSS px are ~0.16-0.18 mm on phones (Android's dp is 1/160 in; iPhones run ~0.17). */
export const MM_PER_PX = 0.17;

export const DEFAULTS = {
  horizonMs: 100,   // quadratic-fit window (Android / Flutter)
  stopMs: 40,       // no movement this long before lift = stopped (Android / Flutter)
  lookbackMs: 16,   // read the fit this long before the lift (dodges release braking)
  peakSpanMs: 24,   // minimum span for a speed chord
  strokeMs: 220,    // how far back the stroke (direction, peak, curve) is read
  fastFrac: 0.5,    // the "fast part" of the stroke: chords at >= this x peak speed
  // direction: from the backmost point of the flick to where the finger is after travelling
  // this fraction of the screen height (or to the lift, if it lets go sooner)
  angleSpan: 0.33,
  angleMinMm: 6,    // a shorter forward stroke than this falls back to the fast part's direction
  peakFloor: 0.85,  // final speed >= this x peak
  // throw / drop decision
  minSpeed: 0.15,   // m/s of finger: slower is a drop
  maxAngle: 70,     // deg off forward: wider (or backward) is a drop
  // finger speed (m/s) -> launch speed (m/s), smoothstep between the two
  sLo: 0.2, sHi: 1.4,
  vLo: 3.5, vHi: 9,
  // slingshot aim: pulling back and to one side aims the nose lightly the other way
  aimPull: 0.012,   // m of pull-back for full aim authority
  aimGain: 0.35,    // fraction of the sling angle the nose turns
  aimMax: 18,       // deg
  aimFreeze: 0.12,  // m/s forward: past this the flick has begun and the aim holds
  // launch heading = aim + flickWeight x flick angle, limited. The pull-back aim steers;
  // the flick's own direction only nudges it.
  flickWeight: 0.1,
  headingMax: 45,   // deg
  // curve -> bank: a flick that turns as it goes leaves the plane banked that way
  curveDead: 25,    // deg of turn ignored: only a deliberate curve banks
  curveGain: 0.3,   // deg of bank per deg of turn past the deadzone
  bankMax: 15,      // deg, either way: a hard limit
  launchPitch: 6,   // deg nose-up, fixed
};

const DEG = 180 / Math.PI;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class FlickTracker {
  /** screenH: the touch surface's height in metres (sets how far the direction is measured). */
  constructor(cfg = DEFAULTS, screenH = 0.14) { this.cfg = cfg; this.screenH = screenH; this.s = []; }

  reset() { this.s.length = 0; }

  /** A finger sample: t ms (event timeStamp), x/y metres. */
  add(t, x, y) {
    const s = this.s, last = s[s.length - 1];
    if (last && t <= last.t) { if (t === last.t) { last.x = x; last.y = y; } return; }
    s.push({ t, x, y });
    while (s.length > 2 && t - s[0].t > 600) s.shift();
  }

  /** Forward finger speed (m/s, + = toward the top of the phone) over the last ~spanMs. */
  forwardSpeed(spanMs = 30) {
    const s = this.s; if (s.length < 2) return 0;
    const b = s[s.length - 1]; let a = s[s.length - 2];
    for (let i = s.length - 2; i >= 0 && b.t - s[i].t <= spanMs; i--) a = s[i];
    const dt = b.t - a.t; return dt > 0 ? -(b.y - a.y) / dt * 1000 : 0;
  }

  /** The last `ms` of samples, relative times, for recording. */
  recent(ms = 500) {
    const s = this.s; if (!s.length) return [];
    const t0 = s[s.length - 1].t;
    return s.filter(p => t0 - p.t <= ms).map(p => [Math.round((p.t - t0) * 10) / 10, +(p.x * 1000).toFixed(2), +(p.y * 1000).toFixed(2)]);
  }

  /** Finger lifted at tUp. Returns the release velocity and how it was read. */
  release(tUp) {
    const c = this.cfg, s = this.s;
    const out = { vx: 0, vy: 0, speed: 0, lift: 0, look: 0, peak: 0, turn: 0, fast: null, ruler: null, peakAt: 0, stoppedMs: 0, n: s.length, stopped: false };
    if (s.length < 2) { out.stopped = true; return out; }
    const last = s[s.length - 1];
    out.stoppedMs = Math.max(0, tUp - last.t);
    if (out.stoppedMs > c.stopMs) { out.stopped = true; return out; }

    // Quadratic fit over the horizon, times relative to the last sample.
    const win = s.filter(p => last.t - p.t <= c.horizonMs);
    let look, lift;
    if (win.length >= 3) {
      const fx = fitQuad(win, 'x', last.t), fy = fitQuad(win, 'y', last.t);
      const span = last.t - win[0].t;
      const tl = -Math.min(c.lookbackMs, span * 0.5);
      look = [fx[1] + 2 * fx[2] * tl, fy[1] + 2 * fy[2] * tl];
      lift = [fx[1], fy[1]];
    } else {
      const a = s[s.length - 2], dt = last.t - a.t;
      look = lift = [(last.x - a.x) / dt, (last.y - a.y) / dt];
    }
    // per ms -> per s
    look = look.map(v => v * 1000); lift = lift.map(v => v * 1000);
    out.look = Math.hypot(...look); out.lift = Math.hypot(...lift);

    // The stroke: chord velocities (>= peakSpanMs apart, which smooths touch jitter) over the
    // last strokeMs. Only forward-moving chords count, so a quick pull-back before the flick
    // can never be mistaken for it.
    const chords = [];
    for (let i = s.length - 1; i > 0 && last.t - s[i].t <= c.strokeMs; i--) {
      let j = i - 1;
      while (j > 0 && s[i].t - s[j].t < c.peakSpanMs) j--;
      const dt = s[i].t - s[j].t; if (dt < c.peakSpanMs * 0.5) break;
      const vx = (s[i].x - s[j].x) / dt * 1000, vy = (s[i].y - s[j].y) / dt * 1000;
      chords.unshift({ t: (s[i].t + s[j].t) / 2 - last.t, vx, vy, v: Math.hypot(vx, vy), a: Math.atan2(vx, -vy) * DEG });
    }
    let pk = -1;
    chords.forEach((ch, i) => { if (ch.vy < 0 && (pk < 0 || ch.v > chords[pk].v)) pk = i; });

    let dir = look;
    if (pk >= 0) {
      const peak = chords[pk];
      out.peak = peak.v;
      // The fast part: the run of forward chords around the peak at >= fastFrac of its speed.
      let a = pk, b = pk;
      while (a > 0 && chords[a - 1].vy < 0 && chords[a - 1].v >= c.fastFrac * peak.v) a--;
      while (b < chords.length - 1 && chords[b + 1].vy < 0 && chords[b + 1].v >= c.fastFrac * peak.v) b++;
      // Direction: speed^2-weighted mean over the fast part, so it is where the finger was
      // going fastest-ish, not just its last instant.
      let wx = 0, wy = 0;
      for (let k = a; k <= b; k++) { const ch = chords[k], w = ch.v; wx += ch.vx * w; wy += ch.vy * w; }
      dir = [wx, wy];
      // Curve: how far the finger's direction turned across the fast part (+ = turned right).
      // ( drawn upward starts heading left and ends heading right: + = bank right.
      let turn = 0;
      for (let k = a + 1; k <= b; k++) { let d = chords[k].a - chords[k - 1].a; d -= 360 * Math.round(d / 360); turn += d; }
      out.turn = turn;
      out.fast = [chords[a].t, chords[b].t];
      out.peakAt = peak.t;
    }

    // Direction by a fixed ruler: the forward stroke starts at its backmost point (walk back
    // from the lift while the finger was moving forward, allowing 1 mm of jitter), and the
    // direction is the line from there to the finger after angleSpan of the screen height.
    let k = s.length - 1, back = k;
    while (k > 0 && s[k - 1].y >= s[back].y - 0.001) { k--; if (s[k].y > s[back].y) back = k; }
    const st = s[back], reach = c.angleSpan * this.screenH;
    let end = last;
    for (let i = back + 1; i < s.length; i++) {
      const d = Math.hypot(s[i].x - st.x, s[i].y - st.y);
      if (d >= reach) {
        const p = s[i - 1], d0 = Math.hypot(p.x - st.x, p.y - st.y), u = (reach - d0) / Math.max(d - d0, 1e-9);
        end = { t: p.t + (s[i].t - p.t) * u, x: p.x + (s[i].x - p.x) * u, y: p.y + (s[i].y - p.y) * u };
        break;
      }
    }
    const chordLen = Math.hypot(end.x - st.x, end.y - st.y);
    if (chordLen * 1000 >= c.angleMinMm && end.y < st.y) {
      dir = [end.x - st.x, end.y - st.y];
      out.ruler = [[st.t - last.t, st.x, st.y], [end.t - last.t, end.x, end.y]];
    }

    const speed = Math.max(out.look, c.peakFloor * out.peak);
    const dl = Math.hypot(...dir) || 1;
    out.speed = speed; out.vx = dir[0] / dl * speed; out.vy = dir[1] / dl * speed;
    return out;
  }
}

/** Least-squares a + b t + c t^2 for samples p[key] at times p.t - t0. Returns [a, b, c]. */
function fitQuad(pts, key, t0) {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
  for (const p of pts) {
    const t = p.t - t0, v = p[key], t2 = t * t;
    s0++; s1 += t; s2 += t2; s3 += t2 * t; s4 += t2 * t2;
    y0 += v; y1 += v * t; y2 += v * t2;
  }
  // Solve the 3x3 normal equations by Cramer's rule.
  const det = (a, b, c, d, e, f, g, h, i) => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const D = det(s0, s1, s2, s1, s2, s3, s2, s3, s4);
  if (Math.abs(D) < 1e-12) {           // degenerate (samples at ~one time): fall back to a line
    const Dl = s0 * s2 - s1 * s1;
    if (Math.abs(Dl) < 1e-12) return [y0 / s0, 0, 0];
    return [(y0 * s2 - s1 * y1) / Dl, (s0 * y1 - s1 * y0) / Dl, 0];
  }
  return [
    det(y0, s1, s2, y1, s2, s3, y2, s3, s4) / D,
    det(s0, y0, s2, s1, y1, s3, s2, y2, s4) / D,
    det(s0, s1, y0, s1, s2, y1, s2, s3, y2) / D,
  ];
}

/**
 * Aim to use after a move: the live slingshot aim, except once the finger is
 * moving forward fast (the flick has begun), when the aim set by the pull-back
 * holds. Without this the flick itself, passing the anchor, would undo the aim.
 */
export function updateAim(prev, tracker, dx, dy, cfg = DEFAULTS) {
  return tracker.forwardSpeed() > cfg.aimFreeze ? prev : slingAim(dx, dy, cfg);
}

/**
 * Slingshot aim, in degrees (+ = nose right), from the finger's offset from
 * where it first touched (dx right, dy back/down, metres). Pulling back and
 * left aims lightly right. Sideways moves without pulling back barely aim.
 */
export function slingAim(dx, dy, cfg = DEFAULTS) {
  if (dy <= 0) return 0;
  const sling = Math.atan2(-dx, dy) * DEG;
  return clamp(cfg.aimGain * sling * smoothstep(0, cfg.aimPull, dy), -cfg.aimMax, cfg.aimMax);
}

/** Release velocity + aim -> the throw, or a drop with the reason. */
export function mapThrow(r, aim, cfg = DEFAULTS) {
  const angle = r.speed > 0 ? Math.atan2(r.vx, -r.vy) * DEG : 0;   // + = flicked to the right
  const t = { ok: false, reason: '', angle, aim, heading: 0, power: 0, launch: 0, pitch: cfg.launchPitch, bank: 0 };
  if (r.stopped) { t.reason = 'stopped before lifting'; return t; }
  if (r.speed < cfg.minSpeed) { t.reason = 'too slow'; return t; }
  if (Math.abs(angle) > cfg.maxAngle) { t.reason = Math.abs(angle) > 110 ? 'flicked backward' : 'flicked sideways'; return t; }
  t.ok = true;
  t.power = smoothstep(cfg.sLo, cfg.sHi, r.speed);
  t.launch = cfg.vLo + (cfg.vHi - cfg.vLo) * t.power;
  t.heading = clamp(aim + cfg.flickWeight * angle, -cfg.headingMax, cfg.headingMax);
  const turn = r.turn || 0, past = Math.max(0, Math.abs(turn) - cfg.curveDead);
  t.bank = clamp(Math.sign(turn) * past * cfg.curveGain, -cfg.bankMax, cfg.bankMax);
  return t;
}
