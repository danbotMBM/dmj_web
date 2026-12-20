// The table everything happens on: renderer, lights, camera that keeps the action framed,
// name tags, floating words and bits of confetti.
import * as THREE from "three";
import { canvasTex, plastic } from "./materials.js";
import { makeProp } from "./toys.js";
import { PALETTE, inkOn } from "./palette.js";

const MAX_BITS = 420;
export class Stage {
  constructor(canvas, layer) {
    this.canvas = canvas; this.layer = layer; this.still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" }));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.92;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color("#176a6b"); this.scene.fog = new THREE.Fog("#176a6b", 45, 110);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.5, 200);
    this.scene.environment = this.softbox(); this.scene.backgroundIntensity = 1; this.scene.add(new THREE.HemisphereLight("#fff6e6", "#2f7f7c", 0.3));
    const key = (this.key = new THREE.DirectionalLight("#fff1d8", 2.5)); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03; key.shadow.radius = 5; this.scene.add(key, key.target);
    this.table(); this.root = new THREE.Group(); this.scene.add(this.root);
    this.look = new THREE.Vector3(); this.dist = 22; this.goal = { c: new THREE.Vector3(), d: 22 }; this.pitch = 0.98; this.pitchNow = 0.98; this.yaw = 0; this.inset = { left: 0, right: 0, top: 0, bottom: 0 }; this.shakeAmt = 0;
    this.bits = []; this.bitMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.6 }), MAX_BITS); this.bitMesh.frustumCulled = false; this.bitMesh.count = 0; this.bitMesh.setColorAt(0, new THREE.Color()); this.scene.add(this.bitMesh);
    this.tags = new Map(); this.words = []; this.v = new THREE.Vector3(); this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.s = new THREE.Vector3(); this.c = new THREE.Color();
    this.resize(); addEventListener("resize", () => this.resize());
  }
  /** Studio lighting for reflections, built from glowing panels so nothing is downloaded. */
  softbox() {
    const s = new THREE.Scene(), panel = (c, k, w, h, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    s.background = new THREE.Color("#2c4f50"); panel("#fffaf0", 5, 8, 5, 4, 9, 3); panel("#cfe8ff", 3, 5, 8, -10, 4, -2); panel("#ffe0b8", 3, 4, 6, 9, 3, -6); panel("#d8b98c", 0.7, 30, 30, 0, -6, 0);
    const g = new THREE.PMREMGenerator(this.renderer), t = g.fromScene(s, 0.04).texture; g.dispose(); return t;
  }
  table() {
    const tex = canvasTex(512, 512, (g, w) => { g.fillStyle = "#1d7f7d"; g.fillRect(0, 0, w, w); g.strokeStyle = "rgba(255,255,255,.13)"; g.lineWidth = 2; for (let k = 0; k <= 8; k++) { g.globalAlpha = k % 4 ? 0.55 : 1; g.beginPath(); g.moveTo(k * 64, 0); g.lineTo(k * 64, w); g.moveTo(0, k * 64); g.lineTo(w, k * 64); g.stroke(); } }, [24, 24]);
    const t = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 })); t.rotation.x = -Math.PI / 2; t.position.y = -2.6; t.receiveShadow = true; this.scene.add(t); this.floorY = -2.6;
    this.clutter = new THREE.Group(); this.scene.add(this.clutter);
  }
  /** Craft-table clutter outside a radius, so the arena sits somewhere. */
  scatter(rx, rz) {
    this.clutter.clear(); this.clutter.position.set(0, 0, 0); const add = (o, a, k, ry, s = 1.5) => { o.position.set(Math.cos(a) * (rx + k), this.floorY, Math.sin(a) * (rz + k * 0.8)); o.rotation.y = ry; o.scale.setScalar(s); this.clutter.add(o); };
    add(makeProp("pencil"), 0.5, 4, 0.5, 2); add(makeProp("pencil"), 3.9, 4.5, 2.1, 2); add(makeProp("letter", "T", "#2b59e0"), 3.5, 3, 0.4); add(makeProp("letter", "O", "#e5322d"), 3.72, 3.4, 0.9); add(makeProp("letter", "Y", "#278a37"), 5.6, 3.2, 0.2); add(makeProp("tire"), 2.5, 3.4, 0, 1.8); add(makeProp("tower", "#ffb81f", 3), 0.05, 4.4, 0.5); add(makeProp("bead", "#e5322d"), 5.1, 3, 0, 2); add(makeProp("bead", "#31cdf0"), 2.15, 3.2, 0, 2);
  }
  resize() { const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight; this.w = w; this.h = h; this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75)); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  clear() { this.root.clear(); for (const t of this.tags.values()) t.remove(); this.tags.clear(); for (const w of this.words) w.el.remove(); this.words = []; this.bits = []; this.shakeAmt = 0; }
  shadowArea(r) { const c = this.key.shadow.camera; c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = r * 5 + 10; c.updateProjectionMatrix(); this.shadowR = r; }

  /** Keep these world points in view. Points are {x, y, z}; pad is in world units. */
  frame(points, { pad = 1.2, pitch = 0.98, min = 9, snap = false } = {}) {
    if (!points.length) return;
    this.pitch = pitch;
    const c = new THREE.Box3(); for (const p of points) c.expandByPoint(this.v.set(p.x, p.y || 0, p.z)); const mid = c.getCenter(new THREE.Vector3());
    const tv = Math.tan((this.camera.fov * Math.PI) / 360), usableW = (this.w - this.inset.left - this.inset.right) / this.w, usableH = (this.h - this.inset.top - this.inset.bottom) / this.h;
    const th = tv * this.camera.aspect * usableW, tvv = tv * usableH, f = { y: -Math.sin(pitch), z: -Math.cos(pitch) }, u = { y: Math.cos(pitch), z: -Math.sin(pitch) };
    let d = min; for (const p of points) { const x = p.x - mid.x, y = (p.y || 0) - mid.y, z = p.z - mid.z, depth = y * f.y + z * f.z; d = Math.max(d, (Math.abs(x) + pad) / th - depth, (Math.abs(y * u.y + z * u.z) + pad) / tvv - depth); }
    this.goal.c.copy(mid); this.goal.d = d; if (snap) { this.look.copy(mid); this.dist = d; this.pitchNow = pitch; }
  }
  shake(k) { if (!this.still) this.shakeAmt = Math.min(0.5, this.shakeAmt + k); }
  burst(x, y, z, colors, n = 14, v = 4, size = 0.13) {
    for (let k = 0; k < n && this.bits.length < MAX_BITS; k++) { const a = Math.random() * 6.283, u = Math.random(); this.bits.push({ x, y, z, vx: Math.cos(a) * v * u, vy: v * (0.5 + Math.random() * 0.8), vz: Math.sin(a) * v * u, r: Math.random() * 6, w: (Math.random() - 0.5) * 14, s: size * (0.6 + Math.random() * 0.8), life: 0.7 + Math.random() * 0.8, c: colors[k % colors.length], t: 0 }); }
  }
  /** Name tag over a toy. */
  tag(p) { let t = this.tags.get(p.id); if (!t) { t = document.createElement("div"); t.className = "tag"; t.style.setProperty("--c", PALETTE[p.color]); t.style.setProperty("--ink", inkOn(p.color)); t.append(p.name, document.createElement("small")); this.layer.append(t); this.tags.set(p.id, t); } return t; }
  /** A speech bubble over a toy's name tag. False if that toy has no tag on screen. */
  say(id, text, secs = 3) { const t = this.tags.get(id); if (!t) return false; let b = t.querySelector(".say"); if (!b) { b = document.createElement("span"); b.className = "say"; t.prepend(b); } b.textContent = text; clearTimeout(b.timer); b.timer = setTimeout(() => b.remove(), secs * 1000); return true; }
  place(el, x, y, z) { this.v.set(x, y, z).project(this.camera); el.style.transform = `translate(${((this.v.x + 1) / 2) * this.w}px, ${((1 - this.v.y) / 2) * this.h}px) translate(-50%, -100%)`; }
  word(text, x, y, z, color = "#fff") { const el = document.createElement("div"); el.className = "word"; el.style.color = color; const b = document.createElement("b"); b.textContent = text; el.append(b); this.layer.append(el); this.words.push({ el, x, y, z, t: 0 }); }

  render(dt) {
    const k = this.still ? 1 : 1 - Math.exp(-dt * 2.6); this.look.lerp(this.goal.c, k); this.dist += (this.goal.d - this.dist) * k; this.pitchNow += (this.pitch - this.pitchNow) * k; this.shakeAmt *= Math.exp(-dt * 7);
    const sx = (Math.random() - 0.5) * this.shakeAmt, sy = (Math.random() - 0.5) * this.shakeAmt, cp = Math.cos(this.pitchNow), sp = Math.sin(this.pitchNow);
    this.camera.position.set(this.look.x + Math.sin(this.yaw) * cp * this.dist + sx, this.look.y + sp * this.dist + sy, this.look.z + Math.cos(this.yaw) * cp * this.dist); this.scene.fog.near = this.dist * 1.7; this.scene.fog.far = this.dist * 5; this.camera.lookAt(this.look.x + sx, this.look.y + sy, this.look.z);
    this.camera.setViewOffset(this.w, this.h, (this.inset.right - this.inset.left) / 2, (this.inset.bottom - this.inset.top) / 2, this.w, this.h); this.camera.updateMatrixWorld();
    const R = this.shadowR || 14; this.key.position.set(this.look.x + R * 0.55, R * 1.7 + 4, this.look.z + R * 0.6); this.key.target.position.copy(this.look);
    let n = 0; this.bits = this.bits.filter((b) => (b.t += dt) < b.life);
    for (const b of this.bits) { b.vy -= 11 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; const q = 1 - (b.t / b.life) ** 3; this.m.compose(this.v.set(b.x, b.y, b.z), this.q.setFromEuler(this.e.set(b.r + b.w * b.t, b.w * b.t, 0)), this.s.setScalar(b.s * q)); this.bitMesh.setMatrixAt(n, this.m); this.bitMesh.setColorAt(n++, this.c.set(b.c)); }
    this.bitMesh.count = n; this.bitMesh.instanceMatrix.needsUpdate = true; this.bitMesh.instanceColor.needsUpdate = true;
    this.words = this.words.filter((w) => { w.t += dt; if (w.t > 1.3) { w.el.remove(); return false; } this.place(w.el, w.x, w.y + w.t * 0.9, w.z); w.el.style.opacity = w.t > 0.9 ? 1 - (w.t - 0.9) / 0.4 : 1; return true; });
    this.renderer.render(this.scene, this.camera);
  }
}
/** Spin anything that spins on a hat. */
export function liveHat(toy, dt) { const s = toy.userData.hat.userData.spinner; if (s) s.rotation.y += s.userData.spin * dt; }
