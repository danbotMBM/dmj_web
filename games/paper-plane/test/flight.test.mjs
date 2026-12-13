// node games/paper-plane/test/flight.test.mjs
import assert from 'node:assert/strict';
import { Glider, FLIGHT, tiltFromOri, shape, TiltStick, TILT, OneEuro } from '../flight.js';
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a.toFixed(3)} vs ${b} (+-${tol})`);
const fly = (g, secs, roll = 0, pitch = 0) => { for (let t = 0; t < secs; t += 1 / 60) g.step(1 / 60, roll, pitch); return g; };

// 1. Hands off from a trim launch: settles at vTrim on a 1:LD glide, straight.
let g = fly(new Glider().launch([0, 100, 0], 6.5, 0, -8, 0), 20);
near(g.v, FLIGHT.vTrim, 0.15, 'trim speed');
const y0 = g.y, z0 = g.z; fly(g, 5);
near((z0 - g.z) / (y0 - g.y), FLIGHT.LD, 0.2, 'glide ratio');
near(g.x, 0, 0.01, 'flies straight');

// 2. A hard throw zooms then settles; a soft one does not stall out of the sky.
g = new Glider().launch([0, 10, 0], 9, 0, 6, 0); let top = 0;
for (let t = 0; t < 2; t += 1 / 60) { g.step(1 / 60); top = Math.max(top, g.y); }
assert.ok(top > 10.15, `hard throw climbs a little first (${top.toFixed(2)})`);
const soft = new Glider().launch([0, 10, 0], 4, 0, 6, 0); let topS = 0;
for (let t = 0; t < 2; t += 1 / 60) { soft.step(1 / 60); topS = Math.max(topS, soft.y); }
assert.ok(topS < top, 'a soft throw climbs less');
g = new Glider().launch([0, 10, 0], 3.5, 0, 6, 0);
let minV = 9; for (let t = 0; t < 6; t += 1 / 60) { g.step(1 / 60); minV = Math.min(minV, g.v); }
assert.ok(minV > 2.4, `never stalls (${minV.toFixed(2)})`);

// 3. Full back stick: climbs while it has speed, then the nose is eased down; speed never collapses.
g = new Glider().launch([0, 50, 0], 8, 0, 0, 0); minV = 99; let maxY = 0;
for (let t = 0; t < 8; t += 1 / 60) { g.step(1 / 60, 0, 1); minV = Math.min(minV, g.v); maxY = Math.max(maxY, g.y); }
assert.ok(maxY > 50.5, 'back stick climbs (zoom)');
assert.ok(minV > 2.2, `held back stick does not stall (${minV.toFixed(2)})`);
assert.ok(g.y < maxY, 'but it cannot climb forever');

// 4. Forward stick dives faster than the glide.
g = fly(new Glider().launch([0, 100, 0], 6.5, 0, -8, 0), 4, 0, -1);
assert.ok(g.v > 9, `dive gains speed (${g.v.toFixed(1)})`);

// 5. Banking turns the way it banks, at about g tan(phi)/v; banking sinks more.
g = fly(new Glider().launch([0, 100, 0], 6.5, 0, -8, 0), 6, 0.5, 0);
near(g.phi, 22.5, 0.5, 'half stick = half bank');
const rate = 9.81 * Math.tan(g.phi * Math.PI / 180) / g.v * 180 / Math.PI;
const p0 = g.psi; g.step(1, 0.5, 0);
near(g.psi - p0, rate, rate * 0.08, 'coordinated turn rate');
assert.ok(g.psi > 0, 'right stick turns right');
assert.ok(fly(new Glider().launch([0, 100, 0], 6.5, 0, -8, 0), 6, -1, 0).psi < 0, 'left stick turns left');
const level = fly(new Glider().launch([0, 100, 0], 6.5, 0, -8, 0), 8), banked = fly(new Glider().launch([0, 100, 0], 6.5, 0, -8, 0), 8, 1, 0);
assert.ok(banked.y < level.y, 'a steep turn costs height');

// 6. The flick's launch bank fades out by itself.
g = fly(new Glider().launch([0, 100, 0], 6.5, 0, -8, 15), 8);
near(g.phi, 0, 1.5, 'launch bank fades');

// 7. Tilt: flat is zero; right edge down is + roll; top edge up is + pitch; alpha never matters.
let t = tiltFromOri(0, 0); near(t.roll, 0, 1e-9, 'flat roll'); near(t.pitch, 0, 1e-9, 'flat pitch');
t = tiltFromOri(0, 20); near(t.roll, 20, 0.01, 'right edge down');
t = tiltFromOri(15, 0); near(t.pitch, 15, 0.01, 'top edge up');
t = tiltFromOri(10, -12); assert.ok(t.roll < -11 && t.pitch > 9, 'combined tilt');

// 8. Shaping: dead zone, full at TILT.full, clamped, expo finer near centre.
assert.equal(shape(2), 0); assert.equal(shape(-3), 0);
near(shape(TILT.full), 1, 1e-9, 'full'); near(shape(-90), -1, 1e-9, 'clamped');
assert.ok(shape(10) < (10 - TILT.dead) / (TILT.full - TILT.dead), 'expo: finer near centre');

// 9. Stick: grace then ramp after the throw, relative to the captured neutral.
const s = new TiltStick();
for (let i = 0; i < 30; i++) s.sample(8, 4, i / 60);                 // held at a slight angle
s.setNeutral(s.raw.roll, s.raw.pitch, 0.5);
for (let i = 30; i < 90; i++) s.sample(8, 4 + 20, i / 60);          // then rolled 20 deg right
assert.equal(s.read(0.6).roll, 0, 'grace: tilt ignored just after the throw');
assert.ok(s.read(0.9).roll > 0 && s.read(0.9).gain < 1, 'ramping in');
near(s.read(1.5).roll, shape(20), 0.02, 'full authority, relative to neutral');
near(s.read(1.5).pitch, 0, 0.05, 'no pitch from a pure roll');

// 10. 1-euro: still input -> steady; step input -> follows within ~0.3 s.
const f = new OneEuro(1.2, 0.04); let x;
for (let i = 0; i < 60; i++) x = f.filter(10 + (i % 2 ? 0.3 : -0.3), i / 60);
near(x, 10, 0.2, 'jitter suppressed');
for (let i = 60; i < 80; i++) x = f.filter(30, i / 60);
assert.ok(x > 27, `step followed (${x.toFixed(1)})`);
console.log('flight: all tests passed');
