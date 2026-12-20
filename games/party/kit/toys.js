// Every body a player can be, and every prop the 18 games need.
// Bodies face +x, stand on y = 0, and return a Group with userData:
//   hat: anchor the hat hangs on    parts: named pieces the game view animates
import * as THREE from "three";
import { plastic, wood, felt, cork, card, paper, metal, glow, marbleGlass, label } from "./materials.js";
import { box, ball, cyl, ring, turned, group, cut, mesh } from "./shapes.js";
import { makeHat } from "./hats.js";
import { PALETTE } from "./palette.js";

const dark = () => plastic("#2c3038"), cream = "#f6e3c2";
function body(g, hatAt, size, parts = {}) {
  const a = new THREE.Group(); a.position.set(...hatAt); a.scale.setScalar(size); (parts.hatParent || g).add(a);
  g.userData = { hat: a, parts }; return g;
}
export function wear(toy, hat) { const a = toy.userData.hat; a.clear(); if (hat) { const h = makeHat(hat); a.add(h); a.userData.spinner = null; h.traverse((o) => { if (o.userData.spin) a.userData.spinner = o; }); } return toy; }
const face = (r, y, x) => group(ball(r, plastic("#17233a"), x, y, r * 2.3, 10), ball(r, plastic("#17233a"), x, y, -r * 2.3, 10));

export const BODIES = {
  marble: { name: "Marble", make: (c) => { const m = ball(0.5, marbleGlass(c), 0, 0.5, 0, 36), top = group(); top.position.y = 0.98; const g = group(m, top); return body(g, [0, -0.04, 0], 0.36, { ball: m, hatParent: top, top }); } },
  figure: { name: "Peg person", make: (c) => { const b = turned([[0.01, 0], [0.34, 0], [0.37, 0.05], [0.33, 0.3], [0.24, 0.62], [0.15, 0.72], [0.01, 0.73]], plastic(c)), h = ball(0.25, wood("#f1cfa0"), 0, 0.9, 0), f = face(0.034, 0.93, 0.225); const tilt = group(b, h, f); const g = group(tilt); return body(g, [0, 1.06, 0], 0.235, { tilt, hatParent: tilt }); } },
  tank: { name: "Tank", make: (c) => { const p = plastic(c), t1 = box(0.92, 0.26, 0.2, dark(), 0, 0.15, 0.31, 0.1), t2 = box(0.92, 0.26, 0.2, dark(), 0, 0.15, -0.31, 0.1); const hull = group(box(0.82, 0.26, 0.5, p, 0, 0.27, 0, 0.07), t1, t2); for (const z of [0.42, -0.42]) for (const x of [-0.28, 0, 0.28]) hull.add(Object.assign(cyl(0.085, 0.085, 0.03, wood(), x, 0.15, z, 14)).rotateX(Math.PI / 2)); const barrel = cyl(0.07, 0.07, 0.5, p, 0.42, 0.06, 0, 16); barrel.rotation.z = -Math.PI / 2; const muzzle = cyl(0.1, 0.1, 0.12, dark(), 0.66, 0.06, 0, 16); muzzle.rotation.z = -Math.PI / 2; const gun = group(barrel, muzzle), turret = group(cyl(0.21, 0.26, 0.22, p, 0, 0.06, 0), gun); turret.position.y = 0.45; const g = group(hull, turret); return body(g, [0, 0.16, 0], 0.22, { hull, turret, gun, hatParent: turret }); } },
  car: { name: "Pull-back car", make: (c) => { const p = plastic(c), chassis = group(box(1.15, 0.26, 0.62, p, 0, 0.29, 0, 0.1), box(0.56, 0.26, 0.52, p, -0.08, 0.52, 0, 0.1), box(0.6, 0.16, 0.54, plastic("#bfe9ff"), -0.08, 0.53, 0, 0.04), ball(0.06, glow("#fff3b0", 0.6), 0.57, 0.31, 0.19, 10), ball(0.06, glow("#fff3b0", 0.6), 0.57, 0.31, -0.19, 10)); const wheels = []; for (const x of [-0.36, 0.36]) for (const z of [-0.32, 0.32]) { const w = group(cyl(0.17, 0.17, 0.13, dark(), 0, 0, 0, 20), cyl(0.08, 0.08, 0.14, plastic("#ffd21f"), 0, 0, 0, 12)); w.rotation.x = Math.PI / 2; w.position.set(x, 0.17, z); wheels.push(w); } const g = group(chassis, ...wheels); return body(g, [-0.08, 0.64, 0], 0.24, { chassis, wheels, hatParent: chassis }); } },
  horse: { name: "Rocking horse", make: (c) => { const p = plastic(c), w = wood("#e8c08a"); const neck = box(0.22, 0.56, 0.2, w, 0.4, 0.92, 0, 0.08); neck.rotation.z = -0.45; const head = box(0.42, 0.22, 0.2, w, 0.64, 1.16, 0, 0.08); head.rotation.z = -0.25; const mane = box(0.12, 0.56, 0.1, felt(c), 0.28, 0.98, 0, 0.04); mane.rotation.z = -0.45; const tail = cyl(0.03, 0.09, 0.5, felt(c), -0.56, 0.62, 0, 10); tail.rotation.z = -0.5; const rock = group(box(0.95, 0.36, 0.34, w, 0, 0.66, 0, 0.14), neck, head, mane, tail, box(0.42, 0.09, 0.38, p, -0.04, 0.86, 0, 0.04)); for (const x of [-0.32, 0.32]) for (const z of [-0.13, 0.13]) rock.add(box(0.1, 0.42, 0.1, w, x, 0.34, z, 0.04)); for (const z of [-0.17, 0.17]) { const r = mesh(new THREE.TorusGeometry(1.1, 0.045, 10, 30, 1.25), p, 0, 1.2, z); r.rotation.z = -Math.PI / 2 - 0.625; rock.add(r); } const g = group(rock); return body(g, [0.62, 1.26, 0], 0.17, { rock, hatParent: rock }); } },
  bike: { name: "Light bike", make: (c) => { const p = plastic(c), g = group(); for (const x of [-0.36, 0.36]) { const w = ring(0.2, 0.075, dark(), x, 0.26, 0); w.rotation.x = 0; g.add(w, Object.assign(cyl(0.12, 0.12, 0.06, glow(c, 0.7), x, 0.26, 0, 18)).rotateX(Math.PI / 2)); } const b = box(0.78, 0.2, 0.2, p, 0, 0.42, 0, 0.09), s = box(0.3, 0.14, 0.2, p, -0.22, 0.54, 0, 0.06), r = ball(0.16, wood("#f1cfa0"), 0.02, 0.76, 0, 18), t = turned([[0.01, 0.28], [0.1, 0.25], [0.15, 0]], plastic(c), -0.06, 0.48, 0); g.add(b, s, t, r); return body(g, [0.02, 0.87, 0], 0.15, {}); } },
  snake: { name: "Bead snake", make: (c) => { const g = group(), beads = []; for (let k = 4; k >= 1; k--) { const b = ball(0.27 - k * 0.018, k % 2 ? wood("#f1d9b0") : plastic(c), -k * 0.42, 0.26, Math.sin(k * 1.3) * 0.14, 20); beads.push(b); g.add(b); } const h = ball(0.34, plastic(c), 0, 0.33, 0); const tongue = box(0.2, 0.02, 0.06, felt("#e5322d"), 0.4, 0.28, 0, 0.01); g.add(h, tongue, ball(0.075, plastic("#ffffff"), 0.22, 0.48, 0.14, 12), ball(0.075, plastic("#ffffff"), 0.22, 0.48, -0.14, 12), ball(0.04, plastic("#17233a"), 0.28, 0.5, 0.15, 8), ball(0.04, plastic("#17233a"), 0.28, 0.5, -0.15, 8)); return body(g, [-0.04, 0.62, 0], 0.22, { head: h, beads }); } },
};
BODIES.chef = { name: "Chef", make: (c) => { const g = BODIES.figure.make(c), a = turned([[0.345, 0.12], [0.3, 0.42], [0.25, 0.58]], felt("#ffffff")); a.scale.setScalar(1.06); g.userData.parts.tilt.add(a); return g; } };
BODIES.zombie = { name: "Felt zombie", make: (c) => { const m = felt("#7fae5a"), arm = (z) => { const a = cyl(0.06, 0.07, 0.42, m, 0.27, 0.56, z, 10); a.rotation.z = -Math.PI / 2; return a; }; const tilt = group(turned([[0.01, 0], [0.3, 0], [0.31, 0.06], [0.25, 0.6], [0.01, 0.7]], felt(c || "#5b6b86")), ball(0.25, m, 0, 0.86, 0), arm(0.15), arm(-0.15), ball(0.06, plastic("#ffffff"), 0.2, 0.92, 0.09, 10), ball(0.045, plastic("#ffffff"), 0.21, 0.9, -0.09, 10)); const g = group(tilt); return body(g, [0, 1.02, 0], 0.2, { tilt, hatParent: tilt }); } };

/** A dressed body: makeToy("tank", "red", "crown"). Color is a palette name or any CSS color. */
export function makeToy(kind, color, hat) { const g = BODIES[kind].make(PALETTE[color] || color); wear(g, hat); return g; }

export const PROPS = {
  // blocks and arenas
  block: ["Wooden block", (c = "#e2b67e", h = 0.8) => box(0.98, h, 0.98, wood(c), 0, h / 2, 0, 0.07)],
  letter: ["Letter block", (t = "A", c = "#e5322d") => { const g = group(box(0.94, 0.94, 0.94, wood("#ecc890"), 0, 0.47, 0, 0.08)); const l = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), label(t, { ink: c, bg: "#f8ead0" })); for (let k = 0; k < 4; k++) { const f = l.clone(); f.rotation.y = (k * Math.PI) / 2; f.position.set(Math.sin((k * Math.PI) / 2) * 0.475, 0.47, Math.cos((k * Math.PI) / 2) * 0.475); g.add(f); } return g; }],
  wall: ["Cardboard wall", () => { const g = group(box(1.9, 0.9, 0.12, card(), 0, 0.45, 0, 0.02)); for (const x of [-0.7, 0.7]) g.add(box(0.1, 0.5, 0.5, card("#b78752"), x, 0.25, 0, 0.02)); return g; }],
  castle: ["Castle tower", () => { const m = wood("#d9d3c8"), g = group(cyl(0.52, 0.58, 1.2, m, 0, 0.6, 0), cyl(0.62, 0.55, 0.22, m, 0, 1.28, 0)); for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283; g.add(box(0.2, 0.22, 0.2, m, Math.cos(a) * 0.5, 1.48, Math.sin(a) * 0.5, 0.03)); } g.add(box(0.06, 0.34, 0.2, dark(), 0.54, 0.6, 0, 0.02)); return g; }],
  gate: ["Castle gate", () => { const g = group(box(0.26, 1.3, 0.3, wood("#d9d3c8"), 0, 0.65, 0.78, 0.04), box(0.26, 1.3, 0.3, wood("#d9d3c8"), 0, 0.65, -0.78, 0.04), box(0.28, 0.24, 1.86, wood("#d9d3c8"), 0, 1.36, 0, 0.04)); for (let k = -2; k <= 2; k++) g.add(box(0.1, 1.1, 0.22, wood("#a9713c"), 0, 0.56, k * 0.25, 0.03)); g.add(box(0.14, 0.1, 1.22, metal("#8a919c"), 0, 0.8, 0, 0.02)); return g; }],
  ramp: ["Ramp", () => cut([[-0.8, 0], [0.8, 0], [0.8, 0.6]], 1, wood("#f0a63c"), 0, 0, 0)],
  platform: ["Floating platform", () => group(box(2, 0.22, 0.9, wood("#7cc6a4"), 0, 0.9, 0, 0.06), cyl(0.03, 0.03, 0.8, metal(), -0.6, 0.4, 0, 8), cyl(0.03, 0.03, 0.8, metal(), 0.6, 0.4, 0, 8))],
  hill: ["The hill", () => group(cyl(1.1, 1.2, 0.3, felt("#58b368"), 0, 0.15, 0), cyl(0.78, 0.88, 0.3, felt("#7ccf78"), 0, 0.45, 0), cyl(0.46, 0.56, 0.3, felt("#ffd866"), 0, 0.75, 0))],
  tire: ["Tire", () => { const t = group(ring(0.32, 0.15, plastic("#33363d"), 0, 0.15, 0)); return t; }],
  volcano: ["Volcano", () => group(turned([[1.3, 0], [0.95, 0.5], [0.6, 1.1], [0.38, 1.6], [0.28, 1.5]], card("#8f5a3c")), cyl(0.3, 0.3, 0.1, glow("#ff5a1f"), 0, 1.5, 0))],
  track: ["Marble track", () => { const m = wood("#e8bd80"), g = group(box(2, 0.16, 0.9, m, 0, 0.5, 0, 0.04), box(2, 0.3, 0.1, m, 0, 0.6, 0.45, 0.04), box(2, 0.3, 0.1, m, 0, 0.6, -0.45, 0.04)); g.add(cyl(0.07, 0.07, 0.5, wood("#d0564a"), -0.7, 0.22, 0, 12), cyl(0.07, 0.07, 0.36, wood("#3b7dd8"), 0.7, 0.16, 0, 12)); g.children.slice(0, 3).forEach((c) => (c.rotation.z = -0.1)); return g; }],
  // things you collect, carry or kick
  flag: ["Flag", (c = "#e5322d") => { const f = cut([[0, 0], [0.62, 0.2], [0, 0.42]], 0.03, felt(c), 0.03, 0.82, 0); return group(cyl(0.2, 0.24, 0.1, wood(), 0, 0.05, 0), cyl(0.035, 0.035, 1.3, wood("#f6e3c2"), 0, 0.65, 0, 12), ball(0.06, plastic("#ffd21f"), 0, 1.32, 0, 10), f); }],
  crown: ["Crown to hold", () => { const h = makeHat("crown"); h.scale.setScalar(0.42); return group(h); }],
  soccerball: ["Ball", () => { const g = group(ball(0.24, plastic("#ffffff"), 0, 0, 0)), p = (1 + Math.sqrt(5)) / 2; for (const a of [-1, 1]) for (const b of [-p, p]) for (const v of [[0, a, b], [a, b, 0], [b, 0, a]]) { const n = new THREE.Vector3(...v).normalize(), d = cyl(0.075, 0.075, 0.03, dark(), n.x * 0.232, n.y * 0.232, n.z * 0.232, 5); d.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n); g.add(d); } g.position.y = 0.24; return group(g); }],
  coin: ["Coin", () => { const c = cyl(0.24, 0.24, 0.06, metal("#f5c02b"), 0, 0.26, 0); c.rotation.z = Math.PI / 2; return group(c); }],
  chip: ["Poker chip", (c = "#e5322d") => { const g = group(cyl(0.2, 0.2, 0.055, plastic(c), 0, 0.028, 0)); for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283, b = box(0.05, 0.057, 0.07, plastic("#ffffff"), Math.cos(a) * 0.18, 0.028, Math.sin(a) * 0.18, 0.008); b.rotation.y = -a; g.add(b); } return g; }],
  tile: ["Number tile", (n = 7) => { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.54), label(String(n), { w: 128, h: 172, size: n > 9 ? 84 : 104, bg: "#fff6e0", ink: ["#e5322d", "#2b59e0", "#278a37", "#8a3fe8"][(n - 1) % 4] })); f.rotation.x = -Math.PI / 2; f.position.y = 0.082; return group(box(0.48, 0.08, 0.64, wood("#f0cd96"), 0, 0.04, 0, 0.035), f); }],
  bead: ["Food bead", (c = "#ffd21f") => group(ball(0.17, plastic(c), 0, 0.18, 0, 18))],
  heart: ["Castle heart", () => { const a = []; for (let k = 0; k <= 28; k++) { const t = (k / 28) * 6.283; a.push([0.026 * 16 * Math.sin(t) ** 3, 0.026 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]); } return group(cut(a, 0.22, plastic("#ff3b5c"), 0, 0.6, 0)); }],
  // things that hurt
  shell: ["Tank shell", () => { const g = group(cyl(0.075, 0.075, 0.16, plastic("#ffffff"), -0.04, 0, 0, 14), ball(0.075, plastic("#ffffff"), 0, 0.08, 0, 14)); g.children.forEach((c) => (c.rotation.z = -Math.PI / 2)); g.children[1].position.set(0.05, 0, 0); return group(g); }],
  mine: ["Mine", () => group(cyl(0.24, 0.28, 0.1, plastic("#ffd21f"), 0, 0.05, 0), cyl(0.11, 0.13, 0.08, plastic("#e5322d"), 0, 0.13, 0))],
  bomb: ["Bomb", () => { const f = cyl(0.025, 0.025, 0.22, card("#e9d9b0"), 0.06, 0.66, 0, 8); f.rotation.z = -0.4; return group(ball(0.3, plastic("#2b2b33"), 0, 0.3, 0), cyl(0.1, 0.1, 0.1, metal(), 0, 0.59, 0, 14), f, ball(0.05, glow("#ff8a1f", 2), 0.11, 0.77, 0, 8)); }],
  meteor: ["Meteor", () => { const g = group(ball(0.34, card("#5d4538"), 0, 0.36, 0, 8)); for (let k = 0; k < 6; k++) g.add(ball(0.1, glow("#ff6a1f", 1.6), Math.cos(k * 1.9) * 0.28, 0.36 + Math.sin(k * 2.7) * 0.24, Math.sin(k * 1.9) * 0.28, 8)); return g; }],
  sweeper: ["Sweeper arm", () => group(cyl(0.3, 0.36, 0.44, plastic("#8a3fe8"), 0, 0.22, 0), box(2.4, 0.22, 0.22, plastic("#ffd21f"), 0.6, 0.5, 0, 0.1), box(0.3, 0.24, 0.24, plastic("#e5322d"), 1.1, 0.5, 0, 0.1))],
  bigball: ["Big red ball", () => group(ball(0.7, plastic("#e5322d"), 0, 0.7, 0, 32), cyl(0.12, 0.2, 0.14, wood(), 0, 0.02, 0))],
  puncher: ["Punching wall", () => group(box(0.2, 1.2, 1.6, wood("#58a6d6"), -0.5, 0.6, 0, 0.05), cyl(0.07, 0.07, 0.6, metal(), -0.12, 0.7, 0, 12).rotateZ(Math.PI / 2), ball(0.26, plastic("#e5322d"), 0.28, 0.7, 0))],
  hurdle: ["Hurdle", () => group(box(0.1, 0.6, 0.1, wood(), 0, 0.3, 0.7, 0.02), box(0.1, 0.6, 0.1, wood(), 0, 0.3, -0.7, 0.02), box(0.09, 0.12, 1.5, plastic("#e5322d"), 0, 0.52, 0, 0.03), box(0.09, 0.12, 1.5, plastic("#ffffff"), 0, 0.32, 0, 0.03))],
  hay: ["Hay bale", () => { const b = cyl(0.36, 0.36, 0.7, felt("#e8c24a"), 0, 0.36, 0); b.rotation.x = Math.PI / 2; return group(b); }],
  // kitchen
  stove: ["Stove", () => group(box(0.96, 0.7, 0.96, plastic("#e9edf2"), 0, 0.35, 0, 0.06), cyl(0.3, 0.3, 0.05, dark(), 0, 0.72, 0), cyl(0.22, 0.22, 0.03, glow("#ff5a1f", 1.1), 0, 0.75, 0))],
  counter: ["Counter", () => group(box(0.96, 0.62, 0.96, wood("#7cc6c0"), 0, 0.31, 0, 0.05), box(1, 0.1, 1, wood("#f0cd96"), 0, 0.67, 0, 0.04))],
  pot: ["Pot", () => group(turned([[0.01, 0], [0.26, 0], [0.3, 0.06], [0.3, 0.32], [0.26, 0.32], [0.26, 0.08]], metal("#d65a3a")), box(0.14, 0.05, 0.1, dark(), 0.35, 0.25, 0, 0.02), box(0.14, 0.05, 0.1, dark(), -0.35, 0.25, 0, 0.02))],
  plate: ["Plate", () => turned([[0.01, 0.03], [0.18, 0.03], [0.32, 0.09], [0.32, 0.06], [0.2, 0], [0.01, 0]], plastic("#ffffff"))],
  tomato: ["Tomato", () => { const b = ball(0.2, plastic("#e5322d"), 0, 0.18, 0); b.scale.y = 0.85; return group(b, cyl(0.02, 0.1, 0.05, felt("#36a83f"), 0, 0.36, 0, 5)); }],
  // scenery
  tree: ["Felt tree", () => group(cyl(0.09, 0.12, 0.35, wood("#a9713c"), 0, 0.17, 0, 12), cyl(0.04, 0.46, 0.6, felt("#3f9c4c"), 0, 0.6, 0), cyl(0.03, 0.36, 0.5, felt("#55b560"), 0, 0.95, 0))],
  pin: ["Finish pin", () => group(turned([[0.01, 0], [0.12, 0], [0.18, 0.3], [0.07, 0.62], [0.11, 0.8], [0.01, 0.92]], plastic("#ffffff")), ring(0.095, 0.02, plastic("#e5322d"), 0, 0.6, 0))],
  tower: ["Price tower", (c = "#31cdf0", n = 4) => { const g = group(box(0.9, 0.1, 0.9, wood(), 0, 0.05, 0, 0.03)); for (let k = 0; k < n; k++) g.add(box(0.64, 0.28, 0.64, plastic(c), 0, 0.24 + k * 0.3, 0, 0.05)); return g; }],
  pencil: ["Pencil", () => { const g = group(cyl(0.12, 0.12, 2.2, plastic("#ffb81f"), 0, 0, 0, 6), cyl(0.12, 0.02, 0.3, wood("#f1d9b0"), 0, -1.25, 0, 6), cyl(0.12, 0.12, 0.16, metal(), 0, 1.16, 0, 12), cyl(0.12, 0.12, 0.2, plastic("#ff7dc0"), 0, 1.33, 0, 12)); g.rotation.z = Math.PI / 2; g.position.y = 0.12; return group(g); }],
};
export const makeProp = (id, ...a) => PROPS[id][1](...a);
