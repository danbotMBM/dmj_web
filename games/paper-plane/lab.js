// Paper Plane (desktop side): flick, then fly.
//
// The phone (pad.html) measures the flick and sends the result; this page mirrors
// the held plane, decides throw vs drop with the current tuning and launches it
// from the top of a cardboard tower. In flight, the phone's tilt (its orientation
// stream) steers: see flight.js for the glide model and the tilt stick. The flight
// state is streamed back to the phone, which shows the plane from above.
import * as THREE from 'three';
import { createHost, padUrl, saveRecording } from '/games/motion/link.js';
import { FlickTracker, mapThrow, updateAim, DEFAULTS } from '/games/paper-plane/flick.js';
import { Glider, FLIGHT, InfluenceGlider, INFLUENCE, TiltStick, TILT } from '/games/paper-plane/flight.js';
import { makePlane, makeRing, floorTexture, cardboardTexture, addLights } from '/games/paper-plane/craft.js';
import { PhoneGuide } from '/games/paper-plane/guide.js';
import { Confetti } from '/games/paper-plane/confetti.js';

const $ = id => document.getElementById(id);
const DEG = Math.PI / 180;
const PAD_PAGE = '/games/paper-plane/pad.html';

// ---------------------------------------------------------------- tuning
const TUNE_KEY = 'dmj-paper-plane-cfg-v3';   // bump when DEFAULTS change meaning
const SLIDERS = [
  ['sLo', 'Finger speed for min launch', 0, 1, 0.01, 'm/s'],
  ['sHi', 'Finger speed for max launch', 0.4, 3, 0.05, 'm/s'],
  ['vLo', 'Min launch speed', 1, 8, 0.1, 'm/s'],
  ['vHi', 'Max launch speed', 4, 16, 0.1, 'm/s'],
  ['minSpeed', 'Slower than this drops', 0, 0.6, 0.01, 'm/s'],
  ['maxAngle', 'Widest flick that throws', 30, 90, 1, '°'],
  ['flickWeight', 'Flick direction weight', 0, 1, 0.05, ''],
  ['aimGain', 'Slingshot aim strength', 0, 1, 0.05, ''],
  ['aimPull', 'Pull-back for full aim', 0.003, 0.04, 0.001, 'm'],
  ['aimMax', 'Max slingshot aim', 0, 35, 1, '°'],
  ['headingMax', 'Max heading', 5, 60, 1, '°'],
  ['curveGain', 'Bank per degree of curve', 0, 1.5, 0.05, ''],
  ['curveDead', 'Curve ignored below', 0, 30, 1, '°'],
  ['bankMax', 'Max bank', 0, 60, 1, '°'],
  ['fastFrac', 'Fast part = speed above', 0.2, 0.9, 0.05, '× peak'],
  ['angleSpan', 'Angle ruler length', 0.1, 0.8, 0.01, '× screen'],
  ['lookbackMs', 'Read velocity before lift', 0, 40, 1, 'ms'],
  ['stopMs', 'Still this long = drop', 20, 120, 5, 'ms'],
];
const FLIGHT_KEY = 'dmj-paper-plane-flight-v4';   // bump when defaults change
const FLIGHT_SLIDERS = [
  ['influence', 'Model: 1 = influence, 0 = direct', 0, 1, 1, '', 'model'],
  ['authority', 'Influence: authority', 0, 2, 0.05, '×', 'inf'],
  ['bankSteady', 'Influence: bank held at full tilt', 5, 50, 1, '°', 'inf'],
  ['stability', 'Influence: rights itself (dihedral)', 0.8, 5, 0.1, '', 'inf'],
  ['trimUp', 'Influence: top up slows it by', 0, 0.7, 0.01, '×', 'inf'],
  ['trimDown', 'Influence: top down speeds it by', 0, 1.2, 0.01, '×', 'inf'],
  ['vStall', 'Influence: stall speed', 1.5, 5, 0.1, 'm/s', 'inf'],
  ['trimLag', 'Influence: pull-up eases in over', 0.2, 8, 0.1, 's', 'inf'],
  ['stallDelay', 'Influence: slow this long to stall', 0.5, 8, 0.1, 's', 'inf'],
  ['stallSoft', 'Influence: stall nose drop over', 0.1, 4, 0.1, 's', 'inf'],
  ['swoopDamp', 'Influence: swoops die out', 0, 2, 0.05, '/s', 'inf'],
  ['turbulence', 'Influence: wiggle waggle', 0, 3, 0.1, '×', 'inf'],
  ['vTrim', 'Influence: glide speed', 3, 12, 0.1, 'm/s', 'inf'],
  ['dead', 'Tilt dead zone', 0, 10, 0.5, '°', 'tilt'],
  ['full', 'Tilt for full stick', 10, 50, 1, '°', 'tilt'],
  ['expo', 'Tilt expo (finer centre)', 1, 2.5, 0.05, '', 'tilt'],
  ['invertPitch', 'Invert pitch (top down = climb)', 0, 1, 1, '', 'tilt'],
  ['minCutoff', 'Tilt smoothing (lower = smoother)', 0.2, 5, 0.1, 'Hz', 'tilt'],
  ['bankMax', 'Direct: Bank at full stick', 15, 70, 1, '°', 'flight'],
  ['bankTau', 'Direct: Bank response', 0.05, 1, 0.01, 's', 'flight'],
  ['pitchUp', 'Direct: Climb at full stick', 0, 40, 1, '°', 'flight'],
  ['pitchDown', 'Direct: Dive at full stick', 0, 50, 1, '°', 'flight'],
  ['vTrim', 'Direct: Glide speed', 3, 12, 0.1, 'm/s', 'flight'],
  ['LD', 'Direct: Glide ratio', 3, 15, 0.5, ':1', 'flight'],
  ['speedLift', 'Direct: Swoop (lift from speed)', 0, 30, 1, '°', 'flight'],
];
let cfg = { ...DEFAULTS };
try { Object.assign(cfg, JSON.parse(localStorage.getItem(TUNE_KEY)) || {}); } catch {}
const flightCfg = { ...FLIGHT }, tiltCfg = { ...TILT }, infCfg = { ...INFLUENCE }, modelCfg = { influence: 1 };
try {
  const f = JSON.parse(localStorage.getItem(FLIGHT_KEY)) || {};
  Object.assign(flightCfg, f.flight || {}); Object.assign(tiltCfg, f.tilt || {}); Object.assign(infCfg, f.inf || {}); Object.assign(modelCfg, f.model || {});
} catch {}
const saveFlight = () => { try { localStorage.setItem(FLIGHT_KEY, JSON.stringify({ flight: flightCfg, tilt: tiltCfg, inf: infCfg, model: modelCfg })); } catch {} };

function sliderRows(box, list, objOf, onChange) {
  box.innerHTML = '';
  for (const [k, label, min, max, step, unit, which] of list) {
    const obj = objOf(which);
    const row = document.createElement('label'); row.className = 'pp-slider';
    row.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}"><output></output>`;
    const input = row.querySelector('input'), out = row.querySelector('output');
    const show = () => { out.textContent = (+obj[k]).toFixed(step < 0.01 ? 3 : step < 1 ? 2 : 0) + (unit ? ' ' + unit : ''); };
    input.value = obj[k]; show();
    input.addEventListener('input', () => { obj[k] = +input.value; show(); onChange(); });
    box.appendChild(row);
  }
}
function buildSliders() {
  sliderRows($('fsliders'), FLIGHT_SLIDERS, w => ({ tilt: tiltCfg, inf: infCfg, model: modelCfg }[w] || flightCfg), saveFlight);
  const box = $('sliders'); box.innerHTML = '';
  for (const [k, label, min, max, step, unit] of SLIDERS) {
    const row = document.createElement('label'); row.className = 'pp-slider';
    row.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}"><output></output>`;
    const input = row.querySelector('input'), out = row.querySelector('output');
    const show = () => { out.textContent = (+cfg[k]).toFixed(step < 0.01 ? 3 : step < 1 ? 2 : 0) + (unit ? ' ' + unit : ''); };
    input.value = cfg[k]; show();
    input.addEventListener('input', () => { cfg[k] = +input.value; show(); cfgChanged(); });
    box.appendChild(row);
  }
}
function cfgChanged() {
  try { localStorage.setItem(TUNE_KEY, JSON.stringify(cfg)); } catch {}
  host?.sendAll({ k: 'cfg', cfg });
  if (lastThrow) showThrow(lastThrow, mapThrow(lastThrow, lastThrow.aim, cfg));
}
$('reset').addEventListener('click', () => { cfg = { ...DEFAULTS }; buildSliders(); cfgChanged(); });
$('freset').addEventListener('click', () => { Object.assign(flightCfg, FLIGHT); Object.assign(tiltCfg, TILT); Object.assign(infCfg, INFLUENCE); modelCfg.influence = 1; saveFlight(); buildSliders(); });
buildSliders();

// ---------------------------------------------------------------- scene
const canvas = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe9dcc4);
scene.fog = new THREE.Fog(0xe9dcc4, 60, 190);
const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.05, 400);
const sun = addLights(scene, { shadowSize: 30 });

const floor = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshStandardMaterial({ map: floorTexture(125), roughness: 1 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

const cardMat = new THREE.MeshStandardMaterial({ map: cardboardTexture(1), roughness: 1, side: THREE.DoubleSide });
const greenMat = new THREE.MeshStandardMaterial({ color: 0x7d9a5a, roughness: 1, side: THREE.DoubleSide });
const darkGreenMat = new THREE.MeshStandardMaterial({ color: 0x5f7d45, roughness: 1, side: THREE.DoubleSide });

// The launch tower: stacked cardboard boxes, the thrower stands on top.
const TOWER_H = 14;
const HAND = new THREE.Vector3(0, TOWER_H + 1.2, 0);
for (const [w, h, y] of [[5, 5, 0], [4.2, 5, 5], [3.4, 4, 10]]) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), cardMat); b.position.set(0, y + h / 2, 1.2); b.castShadow = b.receiveShadow = true; scene.add(b);
}
// a strip of tape across each box, like a packed carton
for (const [w, y] of [[5.02, 2.5], [4.22, 7.5], [3.42, 12]]) {
  const t = new THREE.Mesh(new THREE.BoxGeometry(w, 0.35, w), new THREE.MeshStandardMaterial({ color: 0xc9b48a, roughness: 0.6 }));
  t.position.set(0, y, 1.2); scene.add(t);
}

// The levels: rings along the glide. [x, y, z, radius]; each faces the previous ring (the
// first faces the tower). Heights follow a hands-off glide from the tower (it lands ~100 m out).
const LEVELS = [
  [[0, 5.8, -65, 3]],                                                       // 1: one big ring, far, straight ahead
  [[-6, 10, -35, 2.2], [7, 5.5, -72, 2.2]],                                 // 2: two, well apart
  [[0, 12.5, -22, 1.8], [9, 9, -44, 1.8], [2, 6, -66, 1.8], [-10, 3, -86, 2]],   // 3: the full course
];
const ALL_RINGS = LEVELS.flat();
let level = 0;
let rings = [];
const courseGroup = new THREE.Group(); scene.add(courseGroup);
function buildCourse(i) {
  level = i; rings = [];
  for (const o of [...courseGroup.children]) { courseGroup.remove(o); o.traverse(m => { if (m.isMesh) { m.geometry.dispose(); if (m.material !== cardMat) m.material.dispose(); } }); }
  const course = LEVELS[i];
  course.forEach(([x, y, z, r], k) => {
    const from = k ? course[k - 1] : [HAND.x, HAND.y, HAND.z];
    const g = makeRing(r); g.position.set(x, y, z);
    const yaw = Math.atan2(x - from[0], -(z - from[2]));
    g.rotation.y = -yaw;
    courseGroup.add(g);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.25, y - r, 0.08), cardMat);
    post.position.set(x, (y - r) / 2, z); post.rotation.y = -yaw; post.castShadow = true; courseGroup.add(post);
    const n = new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw));            // the way through
    rings.push({ g, c: new THREE.Vector3(x, y, z), r, n, passed: false, side: 0 });
  });
  document.querySelectorAll('[data-level]').forEach(b => b.setAttribute('aria-checked', +b.dataset.level === i ? 'true' : 'false'));
}
buildCourse(0);

// Cardboard cut-out scenery, scattered deterministically.
let rs = 9; const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
const SCENERY = [];   // [kind, x, z, size] for the phone's top-down view: 't' tree, 'b' box
function cutoutTree(x, z, h) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.PlaneGeometry(0.4, h * 0.4), cardMat); trunk.position.y = h * 0.2;
  const shape = new THREE.Shape(); shape.moveTo(-h * 0.3, 0); shape.lineTo(0, h * 0.75); shape.lineTo(h * 0.3, 0); shape.closePath();
  const top = new THREE.Mesh(new THREE.ShapeGeometry(shape), rnd() < 0.5 ? greenMat : darkGreenMat); top.position.y = h * 0.3;
  const top2 = top.clone(); top2.rotation.y = Math.PI / 2;                      // crossed cut-outs read from any side
  for (const m of [trunk, top, top2]) { m.castShadow = true; g.add(m); }
  g.position.set(x, 0, z); g.rotation.y = rnd() * Math.PI; scene.add(g);
  SCENERY.push(['t', +x.toFixed(1), +z.toFixed(1), +(h * 0.3).toFixed(1)]);
}
for (let i = 0; i < 140; i++) {
  const x = (rnd() - 0.5) * 220, z = -rnd() * 200 + 25;
  if (Math.abs(x) < 6 && z > -8) continue;                                       // keep the tower clear
  if (ALL_RINGS.some(([cx, , cz]) => Math.hypot(x - cx, z - cz) < 7)) continue;  // and every level's rings
  cutoutTree(x, z, 3 + rnd() * 5);
}
for (let i = 0; i < 18; i++) {
  const w = 1.5 + rnd() * 3, h = 1 + rnd() * 3, x = (rnd() - 0.5) * 160, z = -rnd() * 170;
  if (ALL_RINGS.some(([cx, , cz]) => Math.hypot(x - cx, z - cz) < 6) || (Math.abs(x) < 6 && z > -8)) continue;
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * (0.6 + rnd())), cardMat);
  b.position.set(x, h / 2, z); b.rotation.y = rnd(); b.castShadow = b.receiveShadow = true; scene.add(b);
  SCENERY.push(['b', +x.toFixed(1), +z.toFixed(1), +w.toFixed(1)]);
}
// a blue paper stream winding across the far end
{
  const pts = []; for (let i = 0; i <= 40; i++) { const u = i / 40; pts.push(new THREE.Vector2((u - 0.5) * 300, -110 + Math.sin(u * 9) * 12)); }
  const shape = new THREE.Shape([...pts, ...pts.slice().reverse().map(p => new THREE.Vector2(p.x, p.y + 7))]);
  const stream = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: 0x7fa7c4, roughness: 0.8 }));
  stream.rotation.x = Math.PI / 2; stream.position.y = 0.02; stream.receiveShadow = true; scene.add(stream);
}

const plane = makePlane(0.28); scene.add(plane);
// soft ring under the held plane so its height reads
const handMark = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 32), new THREE.MeshBasicMaterial({ color: 0x5a4030, transparent: true, opacity: 0.25 }));
handMark.rotation.x = -Math.PI / 2; scene.add(handMark);
// the flight trail: a pencil line drawn behind the plane
const TRAIL_N = 600, trailPos = new Float32Array(TRAIL_N * 3);
const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3)); trailGeo.setDrawRange(0, 0);
const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0x5a4030, transparent: true, opacity: 0.45 }));
trail.frustumCulled = false; scene.add(trail);
let trailN = 0;
const guide = new PhoneGuide();   // how the phone is held, over the flight view

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);

// ---------------------------------------------------------------- plane state
// mode: hand (mirroring the phone), flying, landed
const S = { mode: 'hand', held: false, hx: 0, hz: 0, aim: 0, shown: new THREE.Vector3().copy(HAND), yaw: 0,
  landedAt: 0, start: new THREE.Vector3(), rings: 0, why: '' };
let glider = new Glider(flightCfg), flightN = 0;
const stick = new TiltStick(tiltCfg);
let tiltSeenAt = -1;          // performance.now() of the last orientation sample
let ignoreBelow = -1;         // touch frames at or below this seq predate the last throw

function onTouchFrame(f) {
  if (S.mode !== 'hand' || f.s <= ignoreBelow) return;
  S.held = !!f.d; S.hx = f.x; S.hz = f.z; S.aim = f.a;
}

// ---------------------------------------------------------------- throws
let lastThrow = null, seenThrows = new Set(), logN = 0, session = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const motionBuf = [];        // last ~2 s of phone motion frames, attached to saved flicks

function onThrow(peer, m) {
  host?.send(peer.id, { k: 'ack', n: m.n }, true);
  const key = peer.id + ':' + m.n;
  if (seenThrows.has(key)) return;
  seenThrows.add(key);
  ignoreBelow = m.s;
  const t = mapThrow(m, m.aim, cfg);
  lastThrow = m; showThrow(m, t); logThrow(m, t);
  if (t.ok) launch(m, t); else { S.mode = 'hand'; S.held = false; banner(`Dropped: ${t.reason}`, 1200); host?.sendAll({ k: 'ready' }); }
  if ($('save').checked && host) {
    saveRecording({ room: host.room, key: host.key(), session, prompt: 'flick', take: m.n, frames: m.samples,
      throw: { ...m, samples: undefined }, result: t, cfg, phone: peer.info, motion: motionBuf.slice() })
      .then(r => { $('savestat').textContent = r.ok ? '✓ saved' : '✗ ' + (r.error || 'failed'); })
      .catch(() => { $('savestat').textContent = '✗ failed'; });
  }
}

function launch(m, t) {
  S.mode = 'flying'; S.held = false; S.rings = 0; S.why = '';
  const p = HAND.clone().add(new THREE.Vector3(m.x, 0, m.z));
  S.start.copy(p);
  glider = modelCfg.influence ? new InfluenceGlider(infCfg, ++flightN) : new Glider(flightCfg);
  glider.launch([p.x, p.y, p.z], t.launch, t.heading, t.pitch, t.bank);
  S.wasStalled = false;
  // The pose the phone is in right now is "level" for this flight.
  const now = performance.now() / 1000;
  if (stick.raw) stick.setNeutral(stick.raw.roll, stick.raw.pitch, now); else stick.neutral = null;
  for (const r of rings) { r.passed = false; r.side = r.n.dot(p.clone().sub(r.c)); tintRing(r, null); }
  trailN = 0; trailGeo.setDrawRange(0, 0);
  host?.sendAll({ k: 'course', tilt: tiltCfg, scenery: SCENERY, rings: rings.map(r => [r.c.x, r.c.y, r.c.z, r.r, Math.atan2(r.n.x, -r.n.z) / DEG]) });
  banner(`${t.launch.toFixed(1)} m/s`, 900);
}

function tintRing(r, color) {
  r.g.traverse(o => { if (o.isMesh && o.material.color && !o.material.map) o.material.color.set(color ?? 0xc8402e); });
}

// Keyboard sticks (no phone, or to override): arrows / WASD.
const keys = new Set();
addEventListener('keydown', e => { if (/^(Arrow|Key[WASD])/.test(e.code) && S.mode === 'flying') { keys.add(e.code); e.preventDefault(); } });
addEventListener('keyup', e => keys.delete(e.code));
function sticks(nowS) {
  const kr = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
  const kp = (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0) - (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0);
  const tilt = stick.read(nowS);
  if (kr || kp) return { roll: kr, pitch: kp, src: 'keys', tilt };
  return { roll: tilt.roll, pitch: tilt.pitch, src: tilt.live ? 'tilt' : 'none', tilt };
}

const tmpV = new THREE.Vector3();
function fly(dt, nowS) {
  const st = sticks(nowS); S.sticks = st;
  const prev = tmpV.set(glider.x, glider.y, glider.z).clone();
  glider.step(dt, st.roll, st.pitch);
  const pos = new THREE.Vector3(glider.x, glider.y, glider.z);
  for (const r of rings) {
    if (r.passed) continue;
    const side = r.n.dot(tmpV.copy(pos).sub(r.c));
    if (r.side < 0 && side >= 0) {                                   // crossed the ring's plane, going through
      const u = -r.side / (side - r.side), at = prev.clone().lerp(pos, u);
      const miss = at.distanceTo(r.c);
      if (miss < r.r - 0.08) {
        r.passed = true; S.rings++; tintRing(r, 0x4f8a4b);
        banner(miss < r.r * 0.3 ? 'Bullseye!' : 'Through!', 1100);
        host?.sendAll({ k: 'vibe', ms: 40 });
      }
    }
    r.side = side;
  }
  if (glider.stalled && !S.wasStalled) { banner('Stall!', 900); host?.sendAll({ k: 'vibe', ms: 90 }); }
  S.wasStalled = !!glider.stalled;
  if (trailN < TRAIL_N && glider.t * 20 > trailN) { trailPos.set([pos.x, pos.y, pos.z], trailN * 3); trailN++; trailGeo.setDrawRange(0, trailN); trailGeo.attributes.position.needsUpdate = true; }
  if (glider.y <= 0.05) { glider.y = 0.05; S.mode = 'landed'; S.landedAt = performance.now(); }
  else if (glider.t > 90) { S.mode = 'landed'; S.landedAt = performance.now(); }
}

// ---------------------------------------------------------------- mouse fallback (no phone)
// Same reader as the phone; mouse px are bigger than finger px, so it is only for trying things out.
{
  const tr = new FlickTracker(cfg); let g = null, mseq = 1e9, mouseN = 0, maim = 0;
  const MPX = 0.0011;                     // mouse: metres of "finger" per screen px
  canvas.addEventListener('pointerdown', e => {
    if (S.mode !== 'hand') return;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    tr.cfg = cfg; tr.screenH = canvas.clientHeight * MPX; tr.reset(); tr.add(e.timeStamp, e.clientX * MPX, e.clientY * MPX);
    g = { x: e.clientX, y: e.clientY }; maim = 0;
    onTouchFrame({ s: ++mseq, d: 1, x: 0, z: 0, a: 0 });
  });
  canvas.addEventListener('pointermove', e => {
    if (!g) return;
    for (const ce of (e.getCoalescedEvents?.() || [e])) tr.add(ce.timeStamp, ce.clientX * MPX, ce.clientY * MPX);
    const dx = (e.clientX - g.x) * MPX, dy = (e.clientY - g.y) * MPX;
    maim = updateAim(maim, tr, dx, dy, cfg);
    onTouchFrame({ s: ++mseq, d: 1, x: dx * 2, z: dy * 2, a: maim });
  });
  const up = e => {
    if (!g) return;
    const r = tr.release(e.timeStamp), dx = (e.clientX - g.x) * MPX, dy = (e.clientY - g.y) * MPX; g = null;
    if (e.type === 'pointercancel') { S.held = false; return; }
    if (r.ruler) r.ruler = r.ruler.map(([t, x, y]) => [t, x * 1000, y * 1000]);
    onThrow({ id: 'mouse' }, { ...r, nS: r.n, n: ++mouseN, s: mseq, aim: maim, x: dx * 2, z: dy * 2, samples: tr.recent(500) });
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
}

// ---------------------------------------------------------------- loop
let last = performance.now(), lastFl = 0;
const HAND_CAM = new THREE.Vector3(0, HAND.y + 0.7, HAND.z + 1.9), HAND_LOOK = new THREE.Vector3(0, HAND.y - 3.5, -20);
const camPos = HAND_CAM.clone(), camLook = HAND_LOOK.clone();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  let wantPos, wantLook;
  if (S.mode === 'hand') {
    const target = HAND.clone().add(new THREE.Vector3(S.hx, S.held ? 0.04 : 0, S.hz));
    S.shown.lerp(target, 1 - Math.exp(-dt / 0.035));            // smooths network jitter
    S.yaw += (S.aim - S.yaw) * (1 - Math.exp(-dt / 0.05));
    plane.position.copy(S.shown); plane.rotation.set(0, -S.yaw * DEG, 0, 'YXZ');
    handMark.position.set(S.shown.x, HAND.y - 0.25, S.shown.z); handMark.visible = true;
    wantPos = HAND_CAM; wantLook = HAND_LOOK;
  } else {
    if (S.mode === 'flying') fly(dt, now / 1000);
    handMark.visible = false;
    plane.position.set(glider.x, glider.y, glider.z);
    plane.rotation.set(glider.gamma * DEG, -glider.psi * DEG, -glider.phi * DEG, 'YXZ');
    const hd = glider.psi * DEG, fwd = new THREE.Vector3(Math.sin(hd), 0, -Math.cos(hd));
    wantPos = plane.position.clone().addScaledVector(fwd, -1.25).add(new THREE.Vector3(0, 0.38, 0));
    wantPos.y = Math.max(wantPos.y, 0.3);
    wantLook = plane.position.clone().addScaledVector(fwd, 6).add(new THREE.Vector3(0, -0.5, 0));
    if (now - lastFl > 33 && host) {                              // flight state to the phone, ~30 Hz
      lastFl = now;
      host.sendAll({ k: 'fl', x: +glider.x.toFixed(2), y: +glider.y.toFixed(2), z: +glider.z.toFixed(2), psi: +glider.psi.toFixed(1),
        phi: +glider.phi.toFixed(1), gamma: +glider.gamma.toFixed(1), v: +glider.v.toFixed(2), rings: S.rings, of: rings.length, lvl: level, last: level === LEVELS.length - 1, landed: S.mode === 'landed', stalled: !!glider.stalled, inf: !!modelCfg.influence });
    }
    if (S.mode === 'landed' && now - S.landedAt > 2600) {
      S.mode = 'hand'; $('result').classList.add('hidden');
      if (S.rings === rings.length && level < LEVELS.length - 1) buildCourse(level + 1);   // passed: on to the next level
      S.hx = S.hz = S.aim = 0; S.shown.copy(HAND).add(new THREE.Vector3(0, -0.3, 0.3));
      host?.sendAll({ k: 'ready' });
    } else if (S.mode === 'landed' && !S.reported) {
      S.reported = true;
      const dist = Math.hypot(glider.x - S.start.x, glider.z - S.start.z);
      banner(`${dist.toFixed(0)} m · ${glider.t.toFixed(1)} s · ${S.rings}/${rings.length} rings`, 2500);
      showResult(S.rings, rings.length);
    }
    if (S.mode === 'flying') S.reported = false;
  }
  const k = 1 - Math.exp(-dt / (S.mode === 'hand' ? 0.3 : 0.07));
  camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
  cam.position.copy(camPos); cam.lookAt(camLook);
  sun.target.position.set(camLook.x, 0, camLook.z); sun.position.set(camLook.x - 8, 30, camLook.z + 10);
  renderer.render(scene, cam);
  // only while the phone is what steers: not on the keyboard, not once its stream stops
  const guiding = S.mode === 'flying' && S.sticks?.src === 'tilt' && S.sticks.tilt.gain > 0 && now - tiltSeenAt < 500;
  guide.update(dt, guiding ? lastOri : null, stick.neutral, tiltCfg);
  guide.render(renderer, canvas.clientWidth, canvas.clientHeight);
  confetti.draw(dt);
  if (debugOn) hud(now);
  requestAnimationFrame(frame);
}
resize(); requestAnimationFrame(frame);

// The in-game readout and the tilt bubble, plus the side panel's live tilt numbers.
let hudAt = 0;
function hud(now) {
  if (now - hudAt < 80) return; hudAt = now;
  const fl = S.mode !== 'hand', st = (fl && S.sticks) || sticks(now / 1000);
  if (fl) $('f-now').textContent = `${glider.y.toFixed(1)} m up · ${glider.v.toFixed(1)} m/s · ${S.rings}/${rings.length} rings`;
  const lvl = $('level'), c = lvl.getContext('2d'), W = lvl.width, R = W / 2 - 4;
  c.clearRect(0, 0, W, W);
  c.strokeStyle = '#3b2a1c'; c.lineWidth = 1.5; c.beginPath(); c.arc(W / 2, W / 2, R, 0, 7); c.stroke();
  c.globalAlpha = 0.35; c.beginPath(); c.arc(W / 2, W / 2, R * tiltCfg.dead / tiltCfg.full, 0, 7); c.stroke(); c.globalAlpha = 1;
  c.fillStyle = st.src === 'none' ? '#b0a090' : '#c8402e';
  c.beginPath(); c.arc(W / 2 + st.roll * R, W / 2 - st.pitch * R, 6, 0, 7); c.fill();
  const t = st.tilt, live = performance.now() - tiltSeenAt < 500;
  $('t-status').textContent = !live ? 'No tilt data. Tap Start on the phone (it asks for motion access).'
    : t.live ? `roll ${t.dRoll.toFixed(1)}° · pitch ${t.dPitch.toFixed(1)}° from level` : stick.raw ? `phone at roll ${stick.raw.roll.toFixed(1)}° · pitch ${stick.raw.pitch.toFixed(1)}° (level is set at the throw)` : '';
  $('t-sticks').textContent = `roll ${(st.roll * 100).toFixed(0)}% · pitch ${(st.pitch * 100).toFixed(0)}% of the cap (${st.src})`;
}

// ---------------------------------------------------------------- readouts
// Flight messages go to the side panel: nothing is drawn over the 3D view.
function banner(text) { $('f-msg').textContent = text; }
const f2 = (v, d = 2) => (v ?? 0).toFixed(d);
function showThrow(m, t) {
  $('r-verdict').textContent = t.ok ? 'Throw' : 'Drop: ' + t.reason;
  $('r-verdict').className = t.ok ? 'pp-ok' : 'pp-bad';
  $('r-speed').textContent = f2(m.speed) + ' m/s';
  $('r-parts').textContent = `${f2(m.look)} · ${f2(m.lift)} · ${f2(m.peak)}`;
  $('r-angle').textContent = f2(t.angle, 1) + '°';
  $('r-aim').textContent = f2(m.aim, 1) + '°';
  $('r-heading').textContent = t.ok ? f2(t.heading, 1) + '°' : '–';
  $('r-curve').textContent = `${f2(m.turn, 0)}° → ${t.ok ? (Math.abs(t.bank) < 0.5 ? 'no bank' : `bank ${t.bank > 0 ? 'right' : 'left'} ${f2(Math.abs(t.bank), 0)}°`) : '–'}`;
  $('r-launch').textContent = t.ok ? `${f2(t.launch, 1)} m/s (${Math.round(t.power * 100)}%)` : '–';
  $('r-samples').textContent = `${m.nS ?? m.n ?? '?'} · ${f2(m.stoppedMs, 0)} ms`;
  drawTrace(m.samples || [], m.fast, t, m.ruler);
}
function logThrow(m, t) {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td>${++logN}</td><td>${f2(m.speed)}</td><td>${f2(t.angle, 0)}°</td><td>${t.ok ? f2(t.bank, 0) + '°' : '–'}</td>` +
    `<td>${t.ok ? f2(t.launch, 1) : '–'}</td><td class="${t.ok ? 'pp-ok' : 'pp-bad'}">${t.ok ? 'throw' : t.reason}</td>`;
  const log = $('log'); log.prepend(tr); while (log.children.length > 12) log.lastChild.remove();
}
// The finger path of the last 500 ms (mm), forward up, with speed as colour.
function drawTrace(s, fast, th, ruler) {
  const cv = $('trace'), c = cv.getContext('2d'), W = cv.width, H = cv.height;
  c.clearRect(0, 0, W, H);
  if (s.length < 2) return;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [, x, y] of s) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const sc = Math.min((W - 20) / Math.max(x1 - x0, 1), (H - 20) / Math.max(y1 - y0, 1));
  const px = x => 10 + (x - x0) * sc + ((W - 20) - (x1 - x0) * sc) / 2, py = y => 10 + (y - y0) * sc + ((H - 20) - (y1 - y0) * sc) / 2;
  c.lineWidth = 3; c.lineCap = 'round';
  for (let i = 1; i < s.length; i++) {
    const dt = s[i][0] - s[i - 1][0], v = dt > 0 ? Math.hypot(s[i][1] - s[i - 1][1], s[i][2] - s[i - 1][2]) / dt : 0;  // mm/ms = m/s
    c.strokeStyle = `hsl(${Math.max(0, 40 - v * 30)}, 70%, ${45 - Math.min(v, 1.5) * 8}%)`;
    c.beginPath(); c.moveTo(px(s[i - 1][1]), py(s[i - 1][2])); c.lineTo(px(s[i][1]), py(s[i][2])); c.stroke();
  }
  if (fast) {   // the fast part: what set the direction and curve
    c.strokeStyle = 'rgba(200,64,46,0.35)'; c.lineWidth = 10; c.beginPath(); let started = false;
    for (const [t, x, y] of s) if (t >= fast[0] - 12 && t <= fast[1] + 12) { started ? c.lineTo(px(x), py(y)) : c.moveTo(px(x), py(y)); started = true; }
    c.stroke();
  }
  if (ruler) {   // the angle ruler: backmost point -> a third of the screen along
    const [a, b] = ruler.map(([, x, y]) => [px(x), py(y)]);
    c.strokeStyle = '#3b2a1c'; c.lineWidth = 1.5; c.setLineDash([4, 4]);
    c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke(); c.setLineDash([]);
    c.fillStyle = '#3b2a1c'; for (const q of [a, b]) { c.beginPath(); c.arc(q[0], q[1], 3.5, 0, 7); c.fill(); }
  }
  if (th && th.ok) {   // throw direction arrow from the ruler's end (or the last point)
    const [, x, y] = ruler ? ruler[1] : s[s.length - 1], a = th.angle * DEG, X = px(x), Y = py(y);
    c.strokeStyle = '#3b2a1c'; c.lineWidth = 2; c.beginPath(); c.moveTo(X, Y); c.lineTo(X + Math.sin(a) * 30, Y - Math.cos(a) * 30); c.stroke();
  }
  c.fillStyle = '#3b2a1c'; c.font = '11px system-ui';
  c.fillText(`${(x1 - x0).toFixed(0)} × ${(y1 - y0).toFixed(0)} mm, last ${-s[0][0]} ms`, 6, H - 4);
}

// ---------------------------------------------------------------- pairing
let host = null;
const setS = (t, cls) => { $('status').textContent = t; $('dot').className = 'pp-dot ' + (cls || ''); };
function renderQR(el, text) {
  const qr = qrcode(0, 'M'); qr.addData(text); qr.make();   // global from /games/motion/qrcode.js
  el.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}
host = createHost({
  page: 'paper-plane',
  onStatus(s, d) {
    if (s === 'ready') {
      $('code').textContent = d; renderQR($('qr'), padUrl(PAD_PAGE, d));
      if (!host.peers.size) setS('Waiting for a phone', '');
    } else if (s === 'connecting') setS('Connecting to the server…', '');
    else if (s === 'replaced') { setS('Opened in another tab. Reload to take it back.', 'bad'); showPair(true); }
  },
  onPeer(p) {
    setS(`Phone connected (${p.info.os || 'phone'})`, 'on');
    host.send(p.id, { k: 'cfg', cfg }, true); host.send(p.id, { k: 'debug', on: debugOn }, true);
    clearTimeout(repairT); showPair(false); setSetup('start');
  },
  onPeerGone() {
    if (host.peers.size) return;
    setS('Phone left · waiting for it', '');
    // a reloading phone comes straight back; only ask again if it stays gone
    setSetup(null);
    clearTimeout(repairT); repairT = setTimeout(() => { if (!host.peers.size && !mouseMode) showPair(true); }, 3000);
  },
  onTransport(p) { setS(`Phone connected (${p.info.os || 'phone'}, ${p.transport === 'p2p' ? 'peer-to-peer' : 'relay'})`, 'on'); },
  onFrame(p, f) {
    motionBuf.push([f.t, ...f.acc, ...f.rot]); while (motionBuf.length > 150) motionBuf.shift();
    if (f.ori[1] || f.ori[2]) { stick.sample(f.ori[1], f.ori[2], f.recv / 1000); tiltSeenAt = performance.now(); lastOri = f.ori; }
  },
  onMessage(p, m) {
    if (!$('pair').classList.contains('hidden')) showPair(false);     // a phone is talking: the QR is done
    if (m.k === 'state') setSetup(m.motion ? 'flat' : null);          // no motion sensors: nothing to set up
    else if (m.k === 'setup') setSetup(m.phase === 'done' ? null : m.phase);
    else if (m.k === 'f') onTouchFrame(m);
    else if (m.k === 'throw') onThrow(p, m);
    else if (m.k === 'drop') { if (m.s > ignoreBelow) { S.held = false; ignoreBelow = m.s; } }
  },
});

// ---------------------------------------------------------------- the screen: cog menu, pairing card, debug, result
let mouseMode = false, repairT = 0;
const DEBUG_KEY = 'dmj-paper-plane-debug';
let debugOn = false;
try { debugOn = localStorage.getItem(DEBUG_KEY) === '1'; } catch {}
const confetti = new Confetti($('confetti'));

function showPair(on) { $('pair').classList.toggle('hidden', !on); if (on) showMenu(false); }
$('nophone').addEventListener('click', () => { mouseMode = true; showPair(false); canvas.focus?.(); });
$('pair').addEventListener('click', e => { if (e.target === $('pair')) { mouseMode = true; showPair(false); } });   // click past it

function showMenu(on) { $('menu').classList.toggle('hidden', !on); $('cog').setAttribute('aria-expanded', on ? 'true' : 'false'); }
$('cog').addEventListener('click', e => { e.stopPropagation(); showMenu($('menu').classList.contains('hidden')); });
addEventListener('pointerdown', e => { if (!$('menu').contains(e.target) && e.target !== $('cog') && !$('cog').contains(e.target)) showMenu(false); });
addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('menu').classList.contains('hidden')) showMenu(false);
  else if (!$('pair').classList.contains('hidden')) { mouseMode = true; showPair(false); }
});
$('m-pair').addEventListener('click', () => { mouseMode = false; showPair(true); });
$('m-full').addEventListener('click', () => {
  showMenu(false);
  if (document.fullscreenElement) document.exitFullscreen?.(); else document.documentElement.requestFullscreen?.().catch(() => {});
});
document.addEventListener('fullscreenchange', () => { $('m-full').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'; });

$('m-invert').checked = !!tiltCfg.invertPitch;
$('m-invert').addEventListener('change', () => { tiltCfg.invertPitch = $('m-invert').checked ? 1 : 0; saveFlight(); buildSliders(); });

function setDebug(on) {
  debugOn = on; $('m-debug').checked = on; $('debug').classList.toggle('hidden', !on);
  try { localStorage.setItem(DEBUG_KEY, on ? '1' : '0'); } catch {}
  host?.sendAll({ k: 'debug', on });
}
$('m-debug').addEventListener('change', () => setDebug($('m-debug').checked));
setDebug(debugOn);

// The only words in play: how many rings, when the plane lands; confetti for all of them.
function showResult(got, of) {
  const last = level === LEVELS.length - 1;
  $('res-head').textContent = got === of ? (last ? 'All the rings!' : `Level ${level + 1} done!`) : '';
  $('res-n').textContent = `${got} / ${of}`;
  const el = $('result'); el.classList.add('hidden'); void el.offsetWidth; el.classList.remove('hidden');   // replay the pop
  if (got === of) confetti.burst();
}

// ---------------------------------------------------------------- setup: lay the phone flat
// start: phone joined, Start not tapped yet · flat: a phone that copies the real one until it
// lies flat (the phone decides, it has the lag-free reading) · ready: good to go · null: play.
let lastOri = null, setupPhase = null;
const SETUP_TEXT = {
  start: ['Tap Start on your phone', 'Your phone is connected.'],
  flat: ['Lay your phone flat', 'Screen up, with the top pointing at this screen.'],
  ready: ['Good to go!', 'Grab the plane on your phone, pull back to aim, flick to throw.'],
};
function setSetup(phase) {
  setupPhase = phase;
  const el = $('setup');
  el.classList.toggle('hidden', !phase);
  if (!phase) return;
  showPair(false);
  el.className = 'pp-modal pp-setup is-' + phase;
  [$('setup-msg').textContent, $('setup-sub').textContent] = SETUP_TEXT[phase];
  if (phase !== 'flat') $('phone3d').style.transform = phase === 'ready' ? 'translateZ(0)' : '';
}
(function setupLoop() {
  if (setupPhase === 'flat' && lastOri) {
    const [, b, g] = lastOri;
    $('phone3d').style.transform = `translateZ(${Math.min(60, Math.hypot(b, g) * 0.6)}px) rotateX(${-b}deg) rotateY(${g}deg)`;
    $('setup').classList.toggle('is-flat', Math.abs(b) < 8 && Math.abs(g) < 8);
  }
  requestAnimationFrame(setupLoop);
})();

// Level picker in the cog menu.
document.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => {
  if (S.mode !== 'hand') return;          // not mid-flight
  buildCourse(+b.dataset.level); showMenu(false);
}));
buildCourse(level);
