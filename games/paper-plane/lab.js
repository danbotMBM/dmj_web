// Paper Plane, stage one: the flick lab (desktop side).
//
// The phone (pad.html) does all the flick measuring and sends the result; this
// page mirrors the held plane, decides throw vs drop with the current tuning,
// launches it, and shows the numbers. The flight below is a placeholder: the
// phugoid glider model (Lanchester; see Barba's numerical-mooc "Phugoid model
// of glider flight") with limits on pitch. Stage two replaces it.
import * as THREE from 'three';
import { createHost, padUrl, saveRecording } from '/games/motion/link.js';
import { FlickTracker, mapThrow, updateAim, DEFAULTS } from '/games/paper-plane/flick.js';
import { makePlane, makeRing, floorTexture, cardboardTexture, addLights } from '/games/paper-plane/craft.js';

const $ = id => document.getElementById(id);
const DEG = Math.PI / 180;
const PAD_PAGE = '/games/paper-plane/pad.html';

// ---------------------------------------------------------------- tuning
const TUNE_KEY = 'dmj-paper-plane-cfg-v2';   // bump when DEFAULTS change meaning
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
let cfg = { ...DEFAULTS };
try { Object.assign(cfg, JSON.parse(localStorage.getItem(TUNE_KEY)) || {}); } catch {}

function buildSliders() {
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
buildSliders();

// ---------------------------------------------------------------- scene
const canvas = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe9dcc4);
scene.fog = new THREE.Fog(0xe9dcc4, 28, 70);
const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.05, 200);
const sun = addLights(scene, { shadowSize: 25 });

const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ map: floorTexture(60), roughness: 1 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

const HAND = new THREE.Vector3(0, 1.4, 0);
const RING = { pos: new THREE.Vector3(0, 1.6, -16), r: 1.2 };
const ring = makeRing(RING.r); ring.position.copy(RING.pos); scene.add(ring);
// a cardboard post under the ring
const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, RING.pos.y - RING.r, 0.05), new THREE.MeshStandardMaterial({ map: cardboardTexture(1), roughness: 1 }));
post.position.set(0, (RING.pos.y - RING.r) / 2, RING.pos.z); post.castShadow = true; scene.add(post);

// Cardboard cut-out scenery: flat trees and blocks standing on the paper.
const cardMat = new THREE.MeshStandardMaterial({ map: cardboardTexture(1), roughness: 1, side: THREE.DoubleSide });
const greenMat = new THREE.MeshStandardMaterial({ color: 0x7d9a5a, roughness: 1, side: THREE.DoubleSide });
function cutoutTree(x, z, h) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.PlaneGeometry(0.25, h * 0.4), cardMat); trunk.position.y = h * 0.2;
  const shape = new THREE.Shape(); shape.moveTo(-h * 0.3, 0); shape.lineTo(0, h * 0.75); shape.lineTo(h * 0.3, 0); shape.closePath();
  const top = new THREE.Mesh(new THREE.ShapeGeometry(shape), greenMat); top.position.y = h * 0.3;
  for (const m of [trunk, top]) { m.castShadow = true; g.add(m); }
  g.position.set(x, 0, z); g.rotation.y = (x * 7.3 % 1) * 0.6; scene.add(g);
}
for (const [x, z, h] of [[-5, -8, 3], [6, -11, 3.6], [-7, -19, 4], [4.5, -22, 3.2], [-3, -28, 4.4], [8, -30, 5], [-10, -12, 3.4], [11, -18, 4.2]]) cutoutTree(x, z, h);
for (const [x, z, w, h] of [[-3.5, -4, 1.2, 0.8], [3.8, -6, 0.9, 1.3], [-6, -24, 1.6, 1.0]]) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), cardMat); b.position.set(x, h / 2, z); b.castShadow = b.receiveShadow = true; scene.add(b);
}

const plane = makePlane(0.28); scene.add(plane);
// soft blob under the held plane so its height reads
const handMark = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 32), new THREE.MeshBasicMaterial({ color: 0x5a4030, transparent: true, opacity: 0.25 }));
handMark.rotation.x = -Math.PI / 2; handMark.position.set(0, 0.002, 0); scene.add(handMark);

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);

// ---------------------------------------------------------------- plane state
// mode: hand (mirroring the phone), flying, landed
const S = { mode: 'hand', held: false, hx: 0, hz: 0, aim: 0, shown: new THREE.Vector3().copy(HAND), yaw: 0,
  pos: new THREE.Vector3(), v: 0, theta: 0, heading: 0, t: 0, landedAt: 0, ringDone: false, maxDist: 0 };
let ignoreBelow = -1;        // touch frames at or below this seq predate the last throw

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
  S.mode = 'flying'; S.held = false; S.ringDone = false;
  S.pos.copy(HAND).add(new THREE.Vector3(m.x, 0, m.z));
  S.v = t.launch; S.theta = t.pitch * DEG; S.heading = t.heading; S.bank = t.bank; S.t = 0; S.start = S.pos.clone(); S.maxDist = 0;
  banner(`${t.launch.toFixed(1)} m/s`, 900);
}

// Placeholder flight: phugoid glider (Barba, numerical-mooc lesson 1) with pitch limits.
const G = 9.81, VT = 5.5, CD_CL = 1 / 5;
function fly(dt) {
  const steps = Math.ceil(dt / 0.004), h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const v = Math.max(S.v, 0.6);
    S.v += (-G * Math.sin(S.theta) - CD_CL * G / (VT * VT) * v * v) * h;
    S.theta += (-G / v * Math.cos(S.theta) + G / (VT * VT) * v) * h;
    S.theta = Math.min(40 * DEG, Math.max(-55 * DEG, S.theta));
    // bank turns the plane (coordinated turn), and a paper plane slowly rolls itself level
    S.heading += G * Math.tan(S.bank * DEG) / v / DEG * h;
    S.bank *= Math.exp(-h / 2.5);
    const hd = S.heading * DEG, prevZ = S.pos.z, prev = S.pos.clone();
    S.pos.x += v * Math.cos(S.theta) * Math.sin(hd) * h;
    S.pos.y += v * Math.sin(S.theta) * h;
    S.pos.z -= v * Math.cos(S.theta) * Math.cos(hd) * h;
    if (!S.ringDone && prevZ > RING.pos.z && S.pos.z <= RING.pos.z) {
      S.ringDone = true;
      const u = (prevZ - RING.pos.z) / (prevZ - S.pos.z), at = prev.lerp(S.pos, u);
      const miss = Math.hypot(at.x - RING.pos.x, at.y - RING.pos.y);
      banner(miss < RING.r - 0.1 ? (miss < 0.35 ? 'Bullseye!' : 'Through the ring!') : `Missed the ring by ${(miss - RING.r + 0.1).toFixed(1)} m`, 1800);
    }
    if (S.pos.y <= 0.03) { S.pos.y = 0.03; S.mode = 'landed'; S.landedAt = performance.now(); S.theta = 0; break; }
  }
  S.maxDist = Math.max(S.maxDist, Math.hypot(S.pos.x - S.start.x, S.pos.z - S.start.z));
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
let last = performance.now();
const camPos = new THREE.Vector3(0, 2.0, 1.7), camLook = new THREE.Vector3(0, 1.1, -8);
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  let wantPos, wantLook;
  if (S.mode === 'hand') {
    const target = HAND.clone().add(new THREE.Vector3(S.hx, S.held ? 0.04 : 0, S.hz));
    S.shown.lerp(target, 1 - Math.exp(-dt / 0.035));            // smooths network jitter
    S.yaw += (S.aim - S.yaw) * (1 - Math.exp(-dt / 0.05));
    plane.position.copy(S.shown); plane.rotation.set(0, -S.yaw * DEG, 0, 'YXZ');
    handMark.position.set(S.shown.x, 0.002, S.shown.z); handMark.visible = true;
    wantPos = new THREE.Vector3(0, 2.0, 1.7); wantLook = new THREE.Vector3(0, 1.1, -8);
  } else {
    if (S.mode === 'flying') fly(dt);
    handMark.visible = false;
    plane.position.copy(S.pos);
    plane.rotation.set(S.theta, -S.heading * DEG, -(S.bank || 0) * DEG, 'YXZ');
    const hd = S.heading * DEG, back = new THREE.Vector3(Math.sin(hd), 0, -Math.cos(hd));
    wantPos = S.pos.clone().addScaledVector(back, -2.6).add(new THREE.Vector3(0, 0.8, 0));
    wantPos.y = Math.max(wantPos.y, 0.6);
    wantLook = S.pos.clone().addScaledVector(back, 6);
    if (S.mode === 'landed' && now - S.landedAt > 1400) {
      banner(`${S.maxDist.toFixed(1)} m`, 1200);
      S.mode = 'hand'; S.hx = S.hz = S.aim = 0; S.shown.copy(HAND).add(new THREE.Vector3(0, -0.3, 0.3));
      host?.sendAll({ k: 'ready' });
    }
  }
  const k = 1 - Math.exp(-dt / (S.mode === 'hand' ? 0.25 : 0.12));
  camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
  cam.position.copy(camPos); cam.lookAt(camLook);
  sun.target.position.set(camLook.x, 0, camLook.z - 6); sun.position.set(camLook.x - 6, 14, camLook.z + 2);
  renderer.render(scene, cam);
  requestAnimationFrame(frame);
}
resize(); requestAnimationFrame(frame);

// ---------------------------------------------------------------- readouts
function banner(text, ms) {
  const b = $('banner'); b.textContent = text; b.classList.remove('hidden');
  clearTimeout(banner.t); banner.t = setTimeout(() => b.classList.add('hidden'), ms);
}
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
    else if (s === 'replaced') setS('Opened in another tab. Reload to take it back.', 'bad');
  },
  onPeer(p) { setS(`Phone connected (${p.info.os || 'phone'})`, 'on'); host.send(p.id, { k: 'cfg', cfg }, true); $('pair').classList.add('pp-paired'); },
  onPeerGone() { if (!host.peers.size) { setS('Phone left · waiting', ''); $('pair').classList.remove('pp-paired'); } },
  onTransport(p) { setS(`Phone connected (${p.info.os || 'phone'}, ${p.transport === 'p2p' ? 'peer-to-peer' : 'relay'})`, 'on'); },
  onFrame(p, f) { motionBuf.push([f.t, ...f.acc, ...f.rot]); while (motionBuf.length > 150) motionBuf.shift(); },
  onMessage(p, m) {
    if (m.k === 'f') onTouchFrame(m);
    else if (m.k === 'throw') onThrow(p, m);
    else if (m.k === 'drop') { if (m.s > ignoreBelow) { S.held = false; ignoreBelow = m.s; } }
  },
});
