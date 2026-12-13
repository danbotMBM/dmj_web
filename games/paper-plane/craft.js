// Craft-paper look shared by the phone and desktop views: kraft paper,
// corrugated cardboard, printer paper. All textures are drawn procedurally on
// canvases (no image files), in the spirit of motionlab's wood-and-felt toys.
import * as THREE from 'three';

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function canvasTex(size, draw, repeat = 1) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  draw(cv.getContext('2d'), size);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  return t;
}

/** Fibrous paper: a base colour, blotches, then short fibres. */
function fibres(c, n, base, blot, fibre, light) {
  c.fillStyle = base; c.fillRect(0, 0, n, n);
  for (let i = 0; i < 260; i++) {
    c.fillStyle = blot(rnd()); c.beginPath();
    c.arc(rnd() * n, rnd() * n, 6 + rnd() * 40, 0, 7); c.fill();
  }
  c.lineWidth = 1;
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * n, y = rnd() * n, a = rnd() * 6.3, l = 2 + rnd() * 9;
    c.strokeStyle = rnd() < 0.5 ? fibre : light;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
  }
}

export function kraftTexture(repeat = 1) {
  seed = 11;
  return canvasTex(512, (c, n) => fibres(c, n, '#c49a68',
    r => `rgba(${r < 0.5 ? '120,80,40' : '230,200,160'},0.05)`, 'rgba(95,60,30,0.18)', 'rgba(240,215,175,0.16)'), repeat);
}

export function paperTexture() {
  seed = 23;
  return canvasTex(256, (c, n) => fibres(c, n, '#f6f1e4',
    () => 'rgba(180,170,150,0.04)', 'rgba(150,140,120,0.10)', 'rgba(255,255,255,0.3)'));
}

/** Corrugated cardboard: kraft with the flutes showing as soft bands. */
export function cardboardTexture(repeat = 1) {
  seed = 37;
  return canvasTex(512, (c, n) => {
    fibres(c, n, '#b98a54', r => `rgba(${r < 0.5 ? '110,70,35' : '220,180,130'},0.05)`, 'rgba(90,55,25,0.15)', 'rgba(235,205,160,0.12)');
    for (let x = 0; x < n; x += 16) {
      const g = c.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, 'rgba(70,40,15,0.10)'); g.addColorStop(0.5, 'rgba(255,230,190,0.06)'); g.addColorStop(1, 'rgba(70,40,15,0.10)');
      c.fillStyle = g; c.fillRect(x, 0, 16, n);
    }
  }, repeat);
}

/** Pencil grid on kraft: a big sheet of craft paper for the floor. */
export function floorTexture(repeat) {
  seed = 51;
  return canvasTex(512, (c, n) => {
    fibres(c, n, '#c9a06e', r => `rgba(${r < 0.5 ? '120,80,40' : '235,205,165'},0.05)`, 'rgba(95,60,30,0.16)', 'rgba(240,215,175,0.14)');
    c.strokeStyle = 'rgba(70,50,35,0.22)'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, 1); c.lineTo(n, 1); c.moveTo(1, 0); c.lineTo(1, n); c.stroke();
  }, repeat);
}

/**
 * A dart-style paper plane, nose toward -Z, about `len` metres long. Two wings
 * and a keel, flat-shaded so the folds catch the light, with crease lines, and a
 * paper flap (elevon) on each trailing edge: plane.userData.setFlaps(left, right).
 */
export function makePlane(len = 0.28) {
  const s = len, w = len * 0.62, k = len * 0.16;
  const N = [0, 0, -s / 2], L = [-w / 2, k * 0.25, s / 2], R = [w / 2, k * 0.25, s / 2],
    T = [0, 0, s / 2], K = [0, -k, s / 2], Lm = [-w * 0.18, k * 0.08, s * 0.1], Rm = [w * 0.18, k * 0.08, s * 0.1];
  // wings in two panels each (inner fold + outer flap) so the shading shows the crease
  const tris = [N, Lm, T, N, L, Lm, Lm, L, T, N, T, Rm, N, Rm, R, Rm, T, R, N, T, K];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.computeVertexNormals();
  const uv = []; for (let i = 0; i < tris.length; i++) uv.push(tris[i][0] / w + 0.5, tris[i][2] / s + 0.5);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mat = new THREE.MeshStandardMaterial({ map: paperTexture(), roughness: 0.92, side: THREE.DoubleSide, flatShading: true });
  const mesh = new THREE.Mesh(g, mat); mesh.castShadow = true;

  const crease = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints([N, T, N, Lm, N, Rm, Lm, T, Rm, T].map(p => new THREE.Vector3(...p))),
    new THREE.LineBasicMaterial({ color: 0x9b8f7a, transparent: true, opacity: 0.55 }));
  // a hand-drawn red stripe on each wing, like a kid's marker
  const stripe = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints([[-w * 0.36, k * 0.2, s * 0.42], [-w * 0.12, k * 0.06, s * 0.0], [w * 0.36, k * 0.2, s * 0.42], [w * 0.12, k * 0.06, s * 0.0]]
      .map(p => new THREE.Vector3(p[0], p[1] + 0.002, p[2]))),
    new THREE.LineBasicMaterial({ color: 0xc8402e }));
  const plane = new THREE.Group(); plane.add(mesh, crease, stripe);

  // Elevons: a paper flap folded at each wing's trailing edge. setFlaps(left, right) in
  // degrees, + = bent up. Hinges run along the trailing edge, so a flap turns about x.
  const flapLen = w * 0.26, flapD = s * 0.09, pivots = [];
  for (const side of [-1, 1]) {
    const xm = side * w * 0.27, pivot = new THREE.Group();
    pivot.position.set(xm, k * 0.25 * Math.abs(xm) / (w / 2) + 0.001, s / 2);
    const fg = new THREE.PlaneGeometry(flapLen, flapD); fg.rotateX(-Math.PI / 2); fg.translate(0, 0, flapD / 2);
    const flap = new THREE.Mesh(fg, mat); flap.castShadow = true;
    pivot.add(flap); plane.add(pivot); pivots.push(pivot);
  }
  plane.userData.setFlaps = (left, right) => { pivots[0].rotation.x = -left * Math.PI / 180; pivots[1].rotation.x = -right * Math.PI / 180; };
  return plane;
}

/** A cardboard ring standing upright, facing +Z, centre at the origin. */
export function makeRing(radius = 1.2, tube = 0.09) {
  const tex = cardboardTexture(1); tex.repeat.set(8, 1);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 48),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  ring.castShadow = true;
  // marker-red bands
  const bands = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const b = new THREE.Mesh(new THREE.TorusGeometry(radius, tube * 1.04, 8, 6, Math.PI / 16),
      new THREE.MeshStandardMaterial({ color: 0xc8402e, roughness: 0.9 }));
    b.rotation.z = i * Math.PI / 4; bands.add(b);
  }
  const g = new THREE.Group(); g.add(ring, bands);
  return g;
}

/** Warm studio light: sky/ground fill plus one soft shadow-casting sun. */
export function addLights(scene, { shadowSize = 30 } = {}) {
  scene.add(new THREE.HemisphereLight(0xfff3dd, 0x8a6a48, 1.1));
  const sun = new THREE.DirectionalLight(0xfff0d8, 1.6);
  sun.position.set(-6, 14, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const c = sun.shadow.camera; c.left = c.bottom = -shadowSize; c.right = c.top = shadowSize; c.far = 80;
  sun.shadow.bias = -0.0005; sun.shadow.radius = 4;
  scene.add(sun, sun.target);
  return sun;
}

/** Elevon mixing: sticks in [-1, 1] (+pitch = nose up, +roll = bank right) -> flap angles (deg, + = up). */
export function flapAngles(roll, pitch, max = 32) {
  return [max * Math.max(-1, Math.min(1, pitch - roll)), max * Math.max(-1, Math.min(1, pitch + roll))];
}
