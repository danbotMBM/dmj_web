// node games/paper-plane/test/guide.test.mjs
import assert from 'node:assert/strict';
import { upFromLevel, tipAngle, outOfRange, tiltFromOri, TILT, GUIDE } from '../flight.js';
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a.toFixed(3)} vs ${b} (+-${tol})`);
const flat = { roll: 0, pitch: 0 };

// 1. Held at neutral is level, whatever the neutral.
for (const [b, g] of [[0, 0], [25, 0], [0, -20], [30, 15], [-10, 40]]) {
  const n = tiltFromOri(b, g);
  near(tipAngle(upFromLevel(b, g, n)), 0, 1e-4, `level at ${b},${g}`);
}

// 2. One axis at a time matches the degrees the stick sees.
near(tipAngle(upFromLevel(35, 0, flat)), 35, 1e-6, 'pitch');
near(tipAngle(upFromLevel(0, -35, flat)), 35, 1e-6, 'roll');
near(tipAngle(upFromLevel(50, 0, { roll: 0, pitch: 20 })), 30, 1e-6, 'pitch from a tipped neutral');

// 3. Directions: right edge down -> up leans to the phone's left; top edge up -> up leans to the top (-z).
assert.ok(upFromLevel(0, 30, flat)[0] < -0.4, 'right edge down');
assert.ok(upFromLevel(30, 0, flat)[2] < -0.4, 'top edge up');

// 4. Full stick on both axes is still in range; upright and face down are not.
const tip = (b, g) => upFromLevel(b, g, flat);
assert.ok(!outOfRange(tip(TILT.full, TILT.full), false), 'both axes full');
assert.ok(outOfRange(tip(90, 0), false) && outOfRange(tip(180, 0), false) && outOfRange(tip(0, 80), false), 'way out');

// 5. Upright, the roll angle is noise; the direction barely moves.
const a = upFromLevel(90, 3, flat), b = upFromLevel(90, -3, flat);
near(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), 0, 0.12, 'steady upright');

// 6. No flicker at the edge, and banking gets more room than pitching.
const mid = TILT.full + (GUIDE.outBy + GUIDE.backBy) / 2, edge = TILT.full + GUIDE.outBy;
for (const [b, g] of [[mid, 0], [-mid, 0], [0, mid + GUIDE.rollExtra], [0, -mid - GUIDE.rollExtra]]) {
  assert.equal(outOfRange(tip(b, g), false), false); assert.equal(outOfRange(tip(b, g), true), true);
}
assert.ok(outOfRange(tip(edge + 5, 0), false), 'pitch past its edge');
assert.ok(!outOfRange(tip(0, edge + 5), false) && !outOfRange(tip(0, -edge - 5), false), 'the same bank is still fine');
console.log('guide: ok');
