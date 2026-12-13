// node games/paper-plane/test/influence.test.mjs
import assert from 'node:assert/strict';
import { InfluenceGlider, INFLUENCE } from '../flight.js';
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a.toFixed(3)} vs ${b} (+-${tol})`);
const still = { ...INFLUENCE, turbulence: 0 };
const run = (g, secs, roll = 0, pitch = 0, each) => { for (let t = 0; t < secs; t += 1 / 60) { g.step(1 / 60, roll, pitch); each?.(g); } return g; };

// 1. Hands off, still air: swoops die out into a steady glide at about vTrim and LD.
let g = run(new InfluenceGlider(still).launch([0, 200, 0], 9, 0, 6, 0), 25);
near(g.v, INFLUENCE.vTrim, 0.3, 'settles to trim speed');
let y0 = g.y, z0 = g.z; run(g, 5);
near((z0 - g.z) / (y0 - g.y), INFLUENCE.LD, 0.6, 'settles to the glide ratio');

// 2. It swoops: a hard throw climbs, then dips below the settled speed's path at least once.
g = new InfluenceGlider(still).launch([0, 200, 0], 9, 0, 6, 0); let top = 0, gmin = 99, gmax = -99;
run(g, 8, 0, 0, q => { top = Math.max(top, q.y); gmin = Math.min(gmin, q.gamma); gmax = Math.max(gmax, q.gamma); });
assert.ok(top > 200.3, `hard throw zooms up (${top.toFixed(2)})`);
assert.ok(gmax > 5 && gmin < -12, `it swoops (gamma ${gmin.toFixed(0)}..${gmax.toFixed(0)})`);

// 3. Back stick changes what it wants, not where it points: slower, still gliding down.
g = run(new InfluenceGlider(still).launch([0, 200, 0], 6.5, 0, -8, 0), 25, 0, 0.6);
assert.ok(g.v < 5.5, `back stick: slower trim (${g.v.toFixed(2)})`);
y0 = g.y; run(g, 5, 0, 0.6); assert.ok(g.y < y0, 'no sustained climb');
g = run(new InfluenceGlider(still).launch([0, 200, 0], 6.5, 0, -8, 0), 25, 0, -1);
assert.ok(g.v > 8.5, `forward stick: faster trim (${g.v.toFixed(2)})`);

// 4. Pull up hard from fast: zoom, then it mushes, the nose drops, and it recovers.
g = new InfluenceGlider(still).launch([0, 200, 0], 8, 0, 0, 0); let stalledAt = -1, droppedAt = -1, t = 0;
run(g, 12, 0, 1, q => { t += 1 / 60; if (q.stalled && stalledAt < 0) stalledAt = t; if (stalledAt > 0 && droppedAt < 0 && q.gamma < -15) droppedAt = t; });
assert.ok(stalledAt > 0, 'full back stick from fast eventually stalls');
assert.ok(droppedAt > stalledAt, 'and the nose drops');
run(g, 6); assert.ok(!g.stalled && g.v > INFLUENCE.vStall, `and it recovers hands-off (${g.v.toFixed(2)})`);

// 5. Gentle back stick never stalls.
g = new InfluenceGlider(still).launch([0, 200, 0], 6.5, 0, -8, 0);
run(g, 20, 0, 0.3); assert.equal(g.stallCount, 0, 'gentle back stick: no stall');

// 6. Roll: full stick holds a modest bank; letting go rights it; it turns the way it banks.
g = run(new InfluenceGlider(still).launch([0, 200, 0], 6.5, 0, -8, 0), 4, 1, 0);
near(g.phi, INFLUENCE.bankSteady, 3, 'full stick: modest steady bank');
assert.ok(g.psi > 20, 'turns right');
run(g, 2); assert.ok(Math.abs(g.phi) < 3, `let go: rights itself within 2 s (${g.phi.toFixed(1)})`);
g = run(new InfluenceGlider(still).launch([0, 200, 0], 6.5, 0, -8, 0), 0.3, 1, 0);
assert.ok(g.phi < 15, `bank builds over time, not instantly (${g.phi.toFixed(1)})`);

// 7. The flick's launch bank fades by itself (dihedral).
g = run(new InfluenceGlider(still).launch([0, 200, 0], 6.5, 0, -8, 15), 2.5);
assert.ok(Math.abs(g.phi) < 3, `launch bank fades (${g.phi.toFixed(1)})`);

// 8. Wiggle waggle: turbulence wobbles it a little, hands-off, without upsetting it.
g = new InfluenceGlider(INFLUENCE, 3).launch([0, 200, 0], 6.5, 0, -8, 0); let pmax = 0;
run(g, 30, 0, 0, q => { pmax = Math.max(pmax, Math.abs(q.phi)); });
assert.ok(pmax > 1.5 && pmax < 10, `turbulence: a few degrees of wobble (${pmax.toFixed(1)})`);
assert.equal(g.stallCount, 0, 'turbulence alone never stalls it');

// 9. Authority 0: the phone does nothing.
g = run(new InfluenceGlider({ ...still, authority: 0 }).launch([0, 200, 0], 6.5, 0, -8, 0), 5, 1, 1);
near(g.phi, 0, 0.01, 'authority 0: no bank');
console.log('influence: all tests passed');

// 10. Held full back from an ordinary glide: it slows, stalls, the nose drops; let go and it recovers.
{
  const g = new InfluenceGlider(still).launch([0, 200, 0], 6.5, 0, -8, 0); let st = -1, dropped = false, t = 0;
  run(g, 16, 0, 1, q => { t += 1 / 60; if (q.stalled && st < 0) st = t; if (st > 0 && q.gamma < -15) dropped = true; });
  assert.ok(st > 6 && st < 14, `full back stick held: a long slow-down, then a stall (${st.toFixed(1)} s)`);
  assert.ok(dropped, 'nose drops');
  run(g, 6); assert.ok(!g.stalled && g.v > INFLUENCE.vStall, 'recovers when let go');
  const h = new InfluenceGlider(still).launch([0, 200, 0], 6.5, 0, -8, 0);
  run(h, 25, 0, 0.8); assert.equal(h.stallCount, 0, '0.8 back stick held: no stall');
  // A quick hard yank and let go is forgiven: no stall.
  const k = new InfluenceGlider(still).launch([0, 200, 0], 6.5, 0, -8, 0);
  run(k, 1, 0, 1); run(k, 6); assert.equal(k.stallCount, 0, 'a 1 s full yank: no stall');
}
console.log('influence: held-stall tests passed');
