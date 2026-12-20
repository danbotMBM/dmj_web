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

// ---------------------------------------------------------------- influence model
//
// The phone does not command the plane: it nudges it (as if bending its paper flaps,
// which is how a real paper plane is trimmed), and the plane's own physics decides
// what that does.
//
// PITCH: the phugoid glider (Lanchester; Barba's numerical-mooc "Phugoid model of
// glider flight"): lift / weight = (v / vTrim)^2, so a plane faster than its trim speed
// rises and slows, slower sinks and speeds up: it swoops, and the swoops die out. The
// pitch stick moves vTrim (flaps up = prefers slower), so it changes what the plane
// wants, not where it points. Lift collapses below vStall: pull up too hard and the
// plane mushes, the nose drops, it picks up speed and recovers.
// ROLL: the stick is an aileron moment; roll damping and dihedral (the wings' slight V,
// which rolls a paper plane back level) fight it. Holding the stick gives a modest
// steady bank; letting go, the plane rights itself. Bank turns it (g tan(bank)/v) and
// tilts its lift, so a bank sinks.
// AIR: slow, smooth turbulence in roll, heading and up/down air: a wiggle waggle.

export const INFLUENCE = {
  g: 9.81,
  vTrim: 6.5,       // m/s, hands-off speed
  LD: 7,            // glide ratio
  authority: 1,     // scales everything the phone can do
  trimUp: 0.6,      // full back stick: trim speed x (1 - this), below vStall: held hard, it stalls
  trimDown: 0.42,   // full forward stick: trim speed x (1 + this)
  vStall: 3.0,      // m/s: lift collapses below this, once the plane has been that slow a while
  trimLag: 3,       // s: pulling up eases the trim in this slowly, so the plane bleeds speed gradually
  trimLagDown: 0.8, // s: pushing over / letting go eases back this fast
  stallSoft: 1.2,   // s: once stalled, the lift fades out over this long (a slow, gentle nose drop)
  maxLoad: 1.3,     // g: the most lift a pull can make, so pulling up can't snap the nose skyward
  stallDelay: 3,     // s: how long (in total) it must be below vStall before the stall takes hold
  swoopDamp: 0.45,  // 1/s: how quickly the swoops die out
  bankSteady: 18,   // deg of bank held at full roll stick
  stability: 2.4,   // rad/s: how stiffly the plane rolls itself level (dihedral)
  rollDamp: 0.85,   // damping ratio of the roll
  turbulence: 1,    // 0 = still air
  vMax: 16,
};

const smooth01 = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class InfluenceGlider {
  constructor(cfg = INFLUENCE, seed = 1) { this.cfg = cfg; this.seed = seed; }

  launch(pos, v, psi, gamma, bank) {
    Object.assign(this, { x: pos[0], y: pos[1], z: pos[2], v, psi, gamma, phi: bank, p: 0, t: 0, stalled: false, stallCount: 0,
      pitchIn: 0, stallS: 0, liftF: 1 });
    // turbulence: a few slow sines per axis with seeded phases (smooth, repeatable)
    let s = this.seed * 7919 + 13; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 * Math.PI;
    this.ph = Array.from({ length: 9 }, r);
    return this;
  }

  _turb(axis, t) {
    const f = [[0.23, 0.53, 1.13], [0.17, 0.41, 0.89], [0.29, 0.61, 1.37]][axis], ph = this.ph;
    return (Math.sin(2 * Math.PI * f[0] * t + ph[axis * 3]) + 0.6 * Math.sin(2 * Math.PI * f[1] * t + ph[axis * 3 + 1])
      + 0.35 * Math.sin(2 * Math.PI * f[2] * t + ph[axis * 3 + 2])) / 1.95;
  }

  step(dt, roll = 0, pitch = 0) {
    const c = this.cfg, n = Math.ceil(dt / 0.004), h = dt / n;
    for (let i = 0; i < n; i++) this._step(h, clamp(roll, -1, 1) * c.authority, clamp(pitch, -1, 1) * c.authority, c);
    return this;
  }

  _step(h, roll, pitch, c) {
    const t = this.t += h, g = c.g, tb = c.turbulence;
    // roll: aileron moment vs damping and dihedral (second order, in degrees)
    const wn = c.stability, k = wn * wn;
    const pd = k * (c.bankSteady * roll - this.phi) - 2 * c.rollDamp * wn * this.p + tb * 30 * this._turb(0, t)
      + (this.stalled ? tb * 60 * this._turb(2, t * 2.3) : 0);          // a stalled wing drops a little
    this.p += pd * h; this.phi = clamp(this.phi + this.p * h, -70, 70);

    // pitch: phugoid with a movable trim speed, lift collapsing below vStall
    // The trim follows the stick smoothly, the pull's lift is capped, and the stall only
    // takes hold after the plane has stayed slow for stallDelay: brief slow moments in a
    // swoop are forgiven, a held hard pull still gets there.
    const lag = pitch > this.pitchIn && pitch > 0 ? c.trimLag : c.trimLagDown;
    this.pitchIn += (pitch - this.pitchIn) * (1 - Math.exp(-h / Math.max(lag, 1e-3)));
    const pin = this.pitchIn;
    const vt = c.vTrim * (pin >= 0 ? 1 - c.trimUp * pin : 1 - c.trimDown * pin);
    const v = Math.max(this.v, 0.8), gm = this.gamma * D, ph = this.phi * D;
    // stallS builds while the plane is below vStall and drains only once it is clearly
    // faster again; when it fills, the stall latches: lift collapses, the nose drops, and
    // it holds until the plane has picked up speed.
    const wasStalled = this.stalled;
    if (v < c.vStall) this.stallS = Math.min(1, this.stallS + h / c.stallDelay);
    else if (v > c.vStall + 0.3) this.stallS = Math.max(0, this.stallS - h / 0.6);
    if (this.stallS >= 1) this.stalled = true;
    else if (this.stalled && v > c.vStall + 1) { this.stalled = false; this.stallS = 0; }
    this.liftF += ((this.stalled ? 0.3 : 1) - this.liftF) * (1 - Math.exp(-h / (this.stalled ? c.stallSoft : 0.4)));
    const liftF = this.liftF;
    const lift = Math.min((v / vt) ** 2, c.maxLoad) * liftF;          // lift / weight
    if (this.stalled && !wasStalled) this.stallCount++;
    const drag = g / c.LD * (0.55 * lift + 0.45 * (v / c.vTrim) ** 2);
    this.v = clamp(this.v + (-g * Math.sin(gm) - drag) * h, 0.8, c.vMax);
    const trimG = -Math.atan(1 / c.LD);
    this.gamma += ((g / v) * (lift * Math.cos(ph) - Math.cos(gm)) - c.swoopDamp * (gm - trimG)) / D * h;
    this.gamma = clamp(this.gamma, -80, 70);

    // heading: the bank turns it; the air nudges it
    this.psi += (g * Math.tan(ph) / v / D + tb * 4 * this._turb(1, t)) * h;
    const cg = Math.cos(this.gamma * D), ps = this.psi * D;
    this.x += this.v * cg * Math.sin(ps) * h;
    this.y += (this.v * Math.sin(this.gamma * D) + tb * 0.25 * this._turb(2, t)) * h;
    this.z -= this.v * cg * Math.cos(ps) * h;
  }
}

// ---------------------------------------------------------------- tilt

export const TILT = {
  dead: 3,         // deg of tilt ignored around neutral
  full: 35,        // deg of tilt for a full stick: the cap, tilting further does nothing more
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

// ---------------------------------------------------------------- phone guide
//
// What the on-screen guide shows: how the phone is held, as the direction of world up in
// the phone's own axes (x right, y out of the screen, z toward the bottom edge: the same
// axes as the paper plane model). A direction has no trouble spots, unlike roll / pitch
// angles, whose roll is noise when the phone stands upright: a common way to be off.

export const GUIDE = {
  outBy: 20,   // deg past full stick before the guide calls the phone out of range (both axes full is ~13 past)
  rollExtra: 15, // deg more than that when the tip is side to side: banking gets more room than pitching
  backBy: 10,  // deg past full stick at which it is back in range (the gap stops flicker)
};

const upFromTilt = (roll, pitch) => {
  const r = roll * D, p = pitch * D;
  return [-Math.cos(p) * Math.sin(r), Math.cos(p) * Math.cos(r), -Math.sin(p)];
};

/** World up in the phone's axes, as if `neutral` ({ roll, pitch } deg) were flat: [0, 1, 0] when held level. */
export function upFromLevel(beta, gamma, neutral) {
  const t = tiltFromOri(beta, gamma), [x, y, z] = upFromTilt(t.roll, t.pitch);
  // undo the neutral pose: roll about z, then pitch about x
  const r = -neutral.roll * D, p = neutral.pitch * D;
  const x1 = x * Math.cos(r) - y * Math.sin(r), y1 = x * Math.sin(r) + y * Math.cos(r);
  return [x1, y1 * Math.cos(p) - z * Math.sin(p), y1 * Math.sin(p) + z * Math.cos(p)];
}

/** Degrees the phone is tipped away from level, 0..180. */
export const tipAngle = up => Math.acos(clamp(up[1] / Math.hypot(...up), -1, 1)) / D;

/** Is the phone way out of the steering range? `was` = the last answer. */
export function outOfRange(up, was, tilt = TILT, cfg = GUIDE) {
  const side = up[0] ** 2 / Math.max(up[0] ** 2 + up[2] ** 2, 1e-9);   // 1 = tipped purely sideways, 0 = purely fore and aft
  return tipAngle(up) > tilt.full + (was ? cfg.backBy : cfg.outBy) + cfg.rollExtra * side;
}
