// node games/paper-plane/test/flick.test.mjs
import assert from 'node:assert/strict';
import { FlickTracker, mapThrow, slingAim, DEFAULTS } from '../flick.js';

let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
const PX = 0.17e-3;                       // one CSS px in metres
// Sample a path pos(tms)->[x,y] metres at hz with +-0.5 px quantising jitter; lift at tUp.
function stroke(pos, ms, hz = 120, liftGap = 4) {
  const f = new FlickTracker();
  let t = 0; for (; t <= ms; t += 1000 / hz) { const [x, y] = pos(t); f.add(t, x + rnd() * PX, y + rnd() * PX); }
  return f.release(t - 1000 / hz + liftGap);
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a.toFixed(3)} vs ${b} (+-${tol})`);

// 1. Steady forward flick at 1 m/s, 120 Hz.
let r = stroke(t => [0, -t / 1000], 150);
near(r.speed, 1, 0.08, 'steady 1 m/s');
let th = mapThrow(r, 0); assert.ok(th.ok); near(th.angle, 0, 3, 'straight angle');

// 2. Same at 60 Hz (older phones / some Android browsers).
r = stroke(t => [0, -t / 1000], 150, 60);
near(r.speed, 1, 0.1, 'steady 1 m/s @60Hz');

// 3. Brakes hard in the last 20 ms: speed falls 1.2 -> 0.3 m/s. Lift-instant reads low; the reader should not.
const brake = t => (t < 130 ? 1.2 * t : 1.2 * 130 + (1.2 * (t - 130) - 0.0225 * (t - 130) ** 2)) / 1000;
r = stroke(t => [0, -brake(t)], 150);
// (the true speed at lift is 0.3 m/s)
assert.ok(r.speed > 0.95 && r.speed < 1.3, `reader holds the stroke speed (${r.speed.toFixed(2)})`);

// 4. Moves, then holds still 60 ms, then lifts: a drop.
const f = new FlickTracker();
for (let t = 0; t <= 100; t += 8) f.add(t, 0, -t / 1000);
r = f.release(160);
assert.ok(r.stopped); assert.equal(mapThrow(r, 0).reason, 'stopped before lifting');

// 5. Slow drag is a drop; backward flick is a drop; diagonal reads its angle.
assert.equal(mapThrow(stroke(t => [0, -0.08 * t / 1000], 150), 0).reason, 'too slow');
assert.equal(mapThrow(stroke(t => [0, t / 1000], 150), 0).reason, 'flicked backward');
th = mapThrow(stroke(t => [0.5 * t / 1000, -t / 1000], 150), 0);
near(th.angle, 26.6, 3, 'diagonal angle');
near(th.heading, 2.7, 1, 'flick direction only nudges the heading');

// 6. Slingshot: pull back-left aims right; pull back-right aims left; sideways with no pull barely aims.
assert.ok(slingAim(-0.01, 0.015) > 5, 'back-left aims right');
assert.ok(slingAim(0.01, 0.015) < -5, 'back-right aims left');
assert.equal(slingAim(0.02, 0), 0, 'no pull, no aim');
assert.ok(Math.abs(slingAim(-0.05, 0.03)) <= DEFAULTS.aimMax, 'aim is limited');

// 7. Power curve: faster finger, faster launch, within range.
const p = s => mapThrow({ speed: s, vx: 0, vy: -s, stopped: false }, 0);
assert.equal(p(0.2).launch, DEFAULTS.vLo); assert.equal(p(3).launch, DEFAULTS.vHi);
assert.ok(p(0.6).launch < p(1).launch);

console.log('flick: all tests passed');

// 8. Aim holds through the flick: pull back-left (slow), then flick forward past the anchor.
{
  const { updateAim } = await import('../flick.js');
  const f = new FlickTracker(); let aim = 0, t = 0;
  for (; t <= 300; t += 8) { const dx = -0.012 * t / 300, dy = 0.016 * t / 300; f.add(t, dx, dy); aim = updateAim(aim, f, dx, dy); }
  const loaded = aim; assert.ok(loaded > 5, `pull back-left loads a right aim (${loaded.toFixed(1)})`);
  for (let u = 8; u <= 120; u += 8) { const dx = -0.012 + 0.004 * u / 120, dy = 0.016 - 0.06 * u / 120; f.add(t + u, dx, dy); aim = updateAim(aim, f, dx, dy); }
  assert.equal(aim, loaded, 'aim held through the forward flick');
  const r = f.release(t + 124); const th = mapThrow(r, aim);
  assert.ok(th.ok && th.heading > 5, `throw heads right (${th.heading.toFixed(1)})`);
}
console.log('flick: aim-hold test passed');

// 9. Curves. A "(" drawn forward (starts heading left, bows, ends heading right) with a
// bell-shaped speed profile: throws about straight, banked right. ")" banks left. Straight: no bank.
{
  const arc = (side) => {
    const f = new FlickTracker(), T = 200, L = 0.10, A = 0.015;   // longer than the 46 mm ruler
    for (let t = 0; t <= T; t += 1000 / 120) {
      const u = (1 - Math.cos(Math.PI * t / T)) / 2;           // eases in and out: fastest mid-stroke
      f.add(t, side * -A * Math.sin(Math.PI * u), -L * u);
    }
    // a flick ends still moving: lift just after a final fast sample
    return mapThrow(f.release(T - 20), 0);
  };
  const open = arc(1), close = arc(-1);
  assert.ok(open.ok && close.ok, 'arcs throw');
  assert.ok(open.bank > 5, `( banks right (${open.bank.toFixed(1)})`);
  assert.ok(close.bank < -5, `) banks left (${close.bank.toFixed(1)})`);
  assert.ok(open.angle < -5, `( throws left (${open.angle.toFixed(1)})`);
  assert.ok(close.angle > 5, `) throws right (${close.angle.toFixed(1)})`);
  const straight = mapThrow(stroke(t => [0, -t / 1000], 150), 0);
  assert.equal(straight.bank, 0, 'straight flick: no bank');
  // A fast pull-back right before a slower forward flick: the pull-back is not the flick.
  const f = new FlickTracker(); let t = 0;
  for (; t <= 60; t += 8) f.add(t, 0, 0.03 * t / 60);           // 0.5 m/s back
  for (let u = 8; u <= 100; u += 8) f.add(t + u, 0, 0.03 - 0.03 * u / 100);   // 0.3 m/s forward
  const r = f.release(t + 102), th = mapThrow(r, 0);
  assert.ok(th.ok, `forward flick after a fast pull-back throws (${th.reason})`);
}
console.log('flick: curve tests passed');

// 10. The ruler: direction is backmost point -> a third of the screen height along, whatever comes after.
{
  const H = 0.15, reach = H * 0.33;                     // 49.5 mm
  // pull back 10 mm, then 30 mm forward-left at 30 deg, then 40 mm straight forward, fast throughout
  const f = new FlickTracker(DEFAULTS, H); let t = 0;
  for (; t <= 80; t += 8) f.add(t, 0, 0.01 * t / 80);
  const a = 30 * Math.PI / 180;
  for (let d = 0.002; d <= 0.030001; d += 0.002) { t += 8; f.add(t, -Math.sin(a) * d, 0.01 - Math.cos(a) * d); }
  const kx = -Math.sin(a) * 0.03, ky = 0.01 - Math.cos(a) * 0.03;
  for (let d = 0.004; d <= 0.040001; d += 0.004) { t += 8; f.add(t, kx, ky - d); }
  const r = f.release(t + 4), th = mapThrow(r, 0);
  // expected: start (0, 0.01); the point on the path 49.5 mm away from it
  assert.ok(r.ruler, 'ruler measured');
  const [[, sx, sy], [, ex, ey]] = r.ruler;
  near(sy, 0.01, 0.0015, 'ruler starts at the backmost point');
  near(Math.hypot(ex - sx, ey - sy), reach, 0.0005, 'ruler is a third of the screen');
  const want = Math.atan2(ex - sx, -(ey - sy)) * 180 / Math.PI;
  near(th.angle, want, 0.5, 'angle is the ruler');
  assert.ok(th.angle < -10 && th.angle > -30, `angle leans left, between the two legs (${th.angle.toFixed(1)})`);
  // lifting before the ruler's length: start -> lift point
  const g = new FlickTracker(DEFAULTS, H); let u = 0;
  for (; u <= 64; u += 8) g.add(u, 0.02 * u / 64 * 0.5, -0.02 * u / 64);   // 22 mm at ~27 deg right
  const r2 = g.release(u - 4);
  near(mapThrow(r2, 0).angle, 26.6, 1.5, 'short flick: start to lift');
}
console.log('flick: ruler tests passed');

// 11. Aim steers, flick direction barely does; bank has a wide dead zone and a hard cap.
{
  const thr = (vx, vy, turn, aim) => mapThrow({ speed: Math.hypot(vx, vy), vx, vy, turn, stopped: false }, aim);
  near(thr(0.5, -1, 0, 0).heading, 2.7, 1, 'a 27 deg flick moves the heading ~3 deg');
  near(thr(0, -1, 0, 12).heading, 12, 0.01, 'a straight flick goes where the pull-back aimed');
  assert.equal(thr(0, -1, 24, 0).bank, 0, 'a 24 deg curve is inside the dead zone');
  assert.ok(thr(0, -1, 40, 0).bank > 3, 'a deliberate curve banks');
  assert.equal(thr(0, -1, 200, 0).bank, 15, 'bank is capped at +15');
  assert.equal(thr(0, -1, -200, 0).bank, -15, 'bank is capped at -15');
}
console.log('flick: aim/bank limit tests passed');
