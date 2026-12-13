// Paper Plane flight: the glide model and the tilt stick. Pure (no DOM, no three.js), so
// it runs the same in the page and in node tests.
//
// FLIGHT MODEL. An energy-style arcade glider rather than a full aerodynamic sim:
//   - Speed: gravity along the flight path minus drag scaled so that, at the trim glide
//     angle, the plane settles at vTrim. Diving speeds it up, climbing bleeds speed:
//     pitch trades height for speed and back, like a real glider (and the phugoid).
//   - Flight path angle (gamma) eases toward a commanded angle: the trim glide
//     (-atan(1/LD)) plus the pitch stick, plus a speed term (extra lift when fast). Below vMin the nose is eased down instead, so
//     the plane never stalls and falls out of the sky; it just dips and picks up speed.
//   - Bank follows the roll stick (position control: tilt sets bank angle, not roll rate),
//     and bank turns the plane as a coordinated turn: turn rate = g tan(bank) / v.
//     Banking costs a little: extra drag and sink with load factor n = 1/cos(bank).
//
// TILT. Which way world-up points in the phone's own frame, from deviceorientation
// beta/gamma only. Alpha (compass heading) is unstable when the phone is flat and is
// never used, and orientation angles share one convention on iOS and Android, unlike
// raw accelerometer signs. Angles are relative to a neutral captured at the throw
// (nobody holds a phone exactly flat), filtered with a 1-euro filter (Casiez et al.,
// CHI 2012: low jitter when still, low lag when moving), then shaped with a dead zone
// and an expo curve into sticks in [-1, 1].

const D = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);

export const FLIGHT = {
  g: 9.81,
  vTrim: 6.5,      // m/s, hands-off glide speed
  LD: 7,           // glide ratio: 7 m forward per 1 m down, hands off
  vMin: 3.2,       // m/s: slower and the nose is eased down
  vMax: 16,        // m/s
  stallEase: 7,    // deg of extra nose-down per m/s under vMin
  bankMax: 45,     // deg at full roll stick
  bankTau: 0.28,   // s for bank to follow the stick
  pitchUp: 18,     // deg of flight path above the trim glide at full back... (stick +1)
  pitchDown: 28,   // deg below it at full forward (stick -1)
  gammaTau: 0.5,   // s for the flight path to follow
  turnDrag: 0.6,   // extra drag per (n^2 - 1)
  turnSink: 5,     // deg extra descent per (n - 1)
  speedLift: 12,   // deg of nose-up per unit of (v^2/vTrim^2 - 1): lift grows with speed squared,
                   // so a hard throw climbs and a dive pulls out by itself (the phugoid swoop)
  speedLiftMax: 15,
  launchBankTau: 2.5, // s: the flick's bank fades as the stick takes over
};

export class Glider {
  constructor(cfg = FLIGHT) { this.cfg = cfg; }

  /** Launch from pos [x,y,z] at speed v (m/s), heading psi (deg, + right), path angle gamma (deg), bank (deg). */
  launch(pos, v, psi, gamma, bank) {
    Object.assign(this, { x: pos[0], y: pos[1], z: pos[2], v, psi, gamma, phi: bank, bias: bank, t: 0 });
    return this;
  }

  /** Advance by dt seconds with sticks roll, pitch in [-1, 1] (+roll = bank right, +pitch = nose up). */
  step(dt, roll = 0, pitch = 0) {
    const c = this.cfg, n = Math.ceil(dt / 0.005), h = dt / n;
    for (let i = 0; i < n; i++) this._step(h, roll, pitch, c);
    this.t += dt;
    return this;
  }

  _step(h, roll, pitch, c) {
    this.bias *= Math.exp(-h / c.launchBankTau);
    const phiT = clamp(roll * c.bankMax + this.bias, -c.bankMax, c.bankMax);
    this.phi += (phiT - this.phi) * ease(h, c.bankTau);
    const load = 1 / Math.cos(this.phi * D);

    const trim = -Math.atan(1 / c.LD) / D;
    const lift = clamp(c.speedLift * (this.v * this.v / (c.vTrim * c.vTrim) - 1), -c.speedLiftMax, c.speedLiftMax);
    let gT = trim + (pitch >= 0 ? pitch * c.pitchUp : pitch * c.pitchDown) - c.turnSink * (load - 1) + lift;
    if (this.v < c.vMin) gT = Math.min(gT, trim - c.stallEase * (c.vMin - this.v));
    this.gamma += (gT - this.gamma) * ease(h, c.gammaTau);

    const drag = c.g * (this.v * this.v) / (c.vTrim * c.vTrim) / c.LD * (1 + c.turnDrag * (load * load - 1));
    this.v = clamp(this.v + (-c.g * Math.sin(this.gamma * D) - drag) * h, 0.5, c.vMax);
    this.psi += c.g * Math.tan(this.phi * D) / Math.max(this.v, 1) / D * h;

    const cg = Math.cos(this.gamma * D), ps = this.psi * D;
    this.x += this.v * cg * Math.sin(ps) * h;
    this.y += this.v * Math.sin(this.gamma * D) * h;
    this.z -= this.v * cg * Math.cos(ps) * h;
  }
}

// ---------------------------------------------------------------- tilt

export const TILT = {
  dead: 3,         // deg of tilt ignored around neutral
  full: 28,        // deg of tilt for a full stick
  expo: 1.4,       // >1 = finer near centre
  invertPitch: 0,  // 1: top edge down = nose up (flight-sim style)
  graceMs: 200,    // after the throw, ignore tilt this long (the flick jostles the phone)
  rampMs: 450,     // then fade it in over this long
  minCutoff: 1.2,  // 1-euro filter: Hz when still
  beta: 0.04,      // 1-euro filter: speed coefficient
};

/**
 * Phone tilt from deviceorientation beta/gamma (deg). roll + = right edge down,
 * pitch + = top edge up. World up in device axes is the third row of
 * R = Rz(alpha) Rx(beta) Ry(gamma): (-cos b sin g, sin b, cos b cos g), alpha-free.
 */
export function tiltFromOri(beta, gamma) {
  const b = beta * D, g = gamma * D;
  const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b), uz = Math.cos(b) * Math.cos(g);
  return { roll: Math.atan2(-ux, uz) / D, pitch: Math.atan2(uy, Math.hypot(ux, uz)) / D };
}

/** 1-euro filter (Casiez, Roussel, Vogel, CHI 2012). */
export class OneEuro {
  constructor(minCutoff = 1, beta = 0, dCutoff = 1) { Object.assign(this, { minCutoff, beta, dCutoff, x: null, dx: 0, t: 0 }); }
  filter(x, tSec) {
    if (this.x === null) { this.x = x; this.t = tSec; return x; }
    const dt = Math.max(1e-3, tSec - this.t); this.t = tSec;
    const a = fc => { const r = 2 * Math.PI * fc * dt; return r / (r + 1); };
    this.dx += a(this.dCutoff) * ((x - this.x) / dt - this.dx);
    this.x += a(this.minCutoff + this.beta * Math.abs(this.dx)) * (x - this.x);
    return this.x;
  }
  reset() { this.x = null; this.dx = 0; }
}

/** Dead zone + expo: degrees off neutral -> stick in [-1, 1]. */
export function shape(deg, cfg = TILT) {
  const a = Math.abs(deg) - cfg.dead;
  if (a <= 0) return 0;
  return Math.sign(deg) * Math.pow(clamp(a / (cfg.full - cfg.dead), 0, 1), cfg.expo);
}

/** Orientation samples in, sticks out. */
export class TiltStick {
  constructor(cfg = TILT) { this.cfg = cfg; this.fr = new OneEuro(); this.fp = new OneEuro(); this.neutral = null; this.raw = null; this.t0 = 0; }

  /** Feed one deviceorientation sample (beta, gamma deg) at tSec. */
  sample(beta, gamma, tSec) {
    const t = tiltFromOri(beta, gamma);
    this.fr.minCutoff = this.fp.minCutoff = this.cfg.minCutoff; this.fr.beta = this.fp.beta = this.cfg.beta;
    this.raw = { roll: this.fr.filter(t.roll, tSec), pitch: this.fp.filter(t.pitch, tSec), t: tSec };
  }

  /** Hold this pose as level, starting the post-throw grace period at tSec. */
  setNeutral(roll, pitch, tSec) { this.neutral = { roll, pitch }; this.t0 = tSec; }

  /** Current sticks (and the degrees they came from). */
  read(tSec) {
    const out = { roll: 0, pitch: 0, dRoll: 0, dPitch: 0, live: false, gain: 0 };
    if (!this.raw || !this.neutral) return out;
    const c = this.cfg;
    let dr = this.raw.roll - this.neutral.roll, dp = this.raw.pitch - this.neutral.pitch;
    dr -= 360 * Math.round(dr / 360); dp -= 360 * Math.round(dp / 360);
    const ms = (tSec - this.t0) * 1000;
    out.gain = clamp((ms - c.graceMs) / c.rampMs, 0, 1);
    out.dRoll = dr; out.dPitch = dp; out.live = true;
    out.roll = shape(dr, c) * out.gain;
    out.pitch = shape(dp, c) * out.gain * (c.invertPitch ? -1 : 1);
    return out;
  }
}
