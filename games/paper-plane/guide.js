// The phone guide: how the phone is being held, drawn in the bottom left corner in flight.
//   In range:      a see-through paper plane tipped the way the phone is tipped.
//   Way out of it: a see-through phone in its real pose, the level pose outlined under it,
//                  and an arrow from the phone's raised edge down to where that edge belongs.
import * as THREE from 'three';
import { makePlane } from '/games/paper-plane/craft.js';
import { upFromLevel, tipAngle, outOfRange } from '/games/paper-plane/flight.js';

const OPACITY = 0.62;
const HW = 0.5, HL = 1;                       // the phone's half width and half length, scene units
const CAM_R = 5.6, CAM_PLANE = 12, CAM_PHONE = 28;   // the camera: distance, and degrees above level for each view
const Y = new THREE.Vector3(0, 1, 0);

function roundRect(hw, hl, r) {
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hl); s.lineTo(hw - r, -hl); s.absarc(hw - r, -hl + r, r, -Math.PI / 2, 0);
  s.lineTo(hw, hl - r); s.absarc(hw - r, hl - r, r, 0, Math.PI / 2);
  s.lineTo(-hw + r, hl); s.absarc(-hw + r, hl - r, r, Math.PI / 2, Math.PI);
  s.lineTo(-hw, -hl + r); s.absarc(-hw + r, -hl + r, r, Math.PI, Math.PI * 1.5);
  return s;
}

/** A phone lying flat, screen up, top edge toward -Z, in the colours of the setup card's phone. */
function makePhone() {
  const T = 0.1, g = new THREE.Group();
  const add = (geo, color, y) => {
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide }));
    m.position.y = y; g.add(m);
  };
  add(new THREE.ExtrudeGeometry(roundRect(HW, HL, 0.14), { depth: T, bevelEnabled: false }), 0x2f2620, -T / 2);
  add(new THREE.ShapeGeometry(roundRect(HW - 0.07, HL - 0.07, 0.09)), 0xc49a68, T / 2 + 0.006);
  const dart = new THREE.Shape([[0, 0.5], [0.28, -0.4], [0, -0.26], [-0.28, -0.4]].map(p => new THREE.Vector2(...p)));
  add(new THREE.ShapeGeometry(dart), 0xf6f1e4, T / 2 + 0.012);
  return g;
}

/** Make a model see-through as one solid thing: lay down its depth first, so its far side does not show through. */
function ghost(model) {
  const mats = [], meshes = [];
  model.traverse(o => {
    if (o.isMesh) meshes.push(o);
    if (o.material) { o.material.transparent = true; mats.push([o.material, o.material.opacity]); o.renderOrder = 2; }
  });
  for (const m of meshes) {
    const d = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    d.renderOrder = 1; m.add(d);
  }
  return a => { model.visible = a > 0.01; for (const [m, base] of mats) m.opacity = base * a; };
}

export class PhoneGuide {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xfff3dd, 0x8a6a48, 1.5));
    const sun = new THREE.DirectionalLight(0xfff0d8, 1.8); sun.position.set(-3, 6, 3); this.scene.add(sun);
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.1, 30);

    this.plane = makePlane(2); this.fadePlane = ghost(this.plane);
    this.phone = makePhone(); this.fadePhone = ghost(this.phone);
    const frame = roundRect(HW + 0.03, HL + 0.03, 0.17); frame.holes.push(roundRect(HW - 0.02, HL - 0.02, 0.12));
    this.level = new THREE.Mesh(new THREE.ShapeGeometry(frame).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x4f8a4b, transparent: true, side: THREE.DoubleSide }));
    this.arrowMat = new THREE.MeshBasicMaterial({ color: 0xc8402e, transparent: true, depthTest: false });
    this.shaft = new THREE.Mesh(new THREE.BufferGeometry(), this.arrowMat);
    this.head = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.32, 16), this.arrowMat);
    this.tail = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), this.arrowMat);   // rounds off the shaft's open end
    this.shaft.renderOrder = this.head.renderOrder = this.tail.renderOrder = 3;
    this.scene.add(this.plane, this.phone, this.level, this.shaft, this.head, this.tail);

    this.up = new THREE.Vector3(0, 1, 0);      // smoothed
    this.q = new THREE.Quaternion();
    this.shown = 0; this.mix = 0; this.out = false;
  }

  /** ori = [alpha, beta, gamma] and the stick's neutral, or null to fade the guide away. */
  update(dt, ori, neutral, tilt) {
    const on = !!(ori && neutral);
    if (on) {
      const up = new THREE.Vector3(...upFromLevel(ori[1], ori[2], neutral));
      if (this.shown < 0.01) { this.up.copy(up); this.out = false; this.mix = 0; }
      this.up.lerp(up, 1 - Math.exp(-dt / 0.05));
      if (this.up.lengthSq() < 1e-4) this.up.copy(up);
      this.up.normalize();
      this.out = outOfRange(this.up.toArray(), this.out, tilt);
    }
    this.shown += ((on ? 1 : 0) - this.shown) * (1 - Math.exp(-dt / 0.12));
    this.mix += ((this.out ? 1 : 0) - this.mix) * (1 - Math.exp(-dt / 0.07));
    if (this.shown < 0.01) return;

    this.q.setFromUnitVectors(this.up, Y);     // the pose, without a heading (the phone's compass is not used)
    this.plane.quaternion.copy(this.q); this.phone.quaternion.copy(this.q);
    // Always from behind. Low for the plane, about where the flight camera sits, so level looks
    // level; a little higher for the phone, so the level outline under it opens up.
    const el = (CAM_PLANE + (CAM_PHONE - CAM_PLANE) * this.mix) * Math.PI / 180;
    this.cam.position.set(0, Math.sin(el) * CAM_R, Math.cos(el) * CAM_R); this.cam.lookAt(0, 0, 0);
    const a = this.shown * this.mix;
    this.fadePlane(OPACITY * this.shown * (1 - this.mix));
    this.fadePhone(OPACITY * a);
    this.level.material.opacity = 0.8 * a; this.arrowMat.opacity = 0.95 * a;
    this.level.visible = this.shaft.visible = this.head.visible = this.tail.visible = a > 0.01;
    if (a > 0.01) this._arrow();
  }

  /** The path the raised edge takes back to level: turn about the tipping axis, from the phone to the outline. */
  _arrow() {
    const tip = tipAngle(this.up.toArray()) * Math.PI / 180;
    const axis = new THREE.Vector3(this.up.x, 0, this.up.z);
    if (axis.lengthSq() < 1e-6) axis.set(0, 0, 1);          // exactly upside down: either way round will do
    const low = axis.normalize().clone();                   // level direction of the edge that is raised...
    axis.crossVectors(low, Y);                              // ...and what it turned about
    const r = Math.min(HW / Math.max(Math.abs(low.x), 1e-6), HL / Math.max(Math.abs(low.z), 1e-6)) + 0.16;
    const at = ang => low.clone().multiplyScalar(r).applyAxisAngle(axis, ang);
    const end = Math.min(0.32 / r, tip * 0.6), pts = [];    // the head covers the last stretch
    for (let i = 0; i <= 20; i++) pts.push(at(tip + (end - tip) * i / 20));
    this.shaft.geometry.dispose();
    this.shaft.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.05, 8);
    this.tail.position.copy(pts[0]);
    const a = at(end), b = at(0);
    this.head.position.copy(a).lerp(b, 0.5);
    this.head.quaternion.setFromUnitVectors(Y, b.sub(a).normalize());
  }

  /** Draw over the finished frame, bottom left of a w x h (CSS px) canvas. */
  render(renderer, w, h) {
    if (this.shown < 0.01) return;
    const s = Math.round(Math.min(280, h * 0.34, w * 0.5));
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.setViewport(8, 8, s, s);
    renderer.render(this.scene, this.cam);
    renderer.setViewport(0, 0, w, h);
    renderer.autoClear = true;
  }
}
