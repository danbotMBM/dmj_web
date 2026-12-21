import * as THREE from "three";
import { makeToy, makeProp } from "../kit/toys.js";
import { wood, felt, plastic, card, canvasTex } from "../kit/materials.js";
import { box, cyl, group, mesh } from "../kit/shapes.js";
import { PALETTE } from "../kit/palette.js";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";
import { STRAIGHT } from "./horses.js";

export function createView(stage, sim) {
  const root = stage.root, { R, W } = sim, A = STRAIGHT / 2, toys = new Map(), out = R + W, find = (id) => sim.all.find((p) => p.id === id);
  const oval = (r) => { const s = new THREE.Shape(); s.moveTo(-A, -r); s.lineTo(A, -r); s.absarc(A, 0, r, -Math.PI / 2, Math.PI / 2, false); s.lineTo(-A, r); s.absarc(-A, 0, r, Math.PI / 2, Math.PI * 1.5, false); return s; }, slab = (shape, mat, y, d = 0.05) => { const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: 48 }); g.rotateX(-Math.PI / 2); const m = mesh(g, mat, 0, y, 0); root.add(m); return m; };
  slab(oval(out + 1.1), wood("#a9713c"), -0.75, 0.7); slab(oval(out + 0.9), felt("#4f9d58"), -0.06); slab(oval(out + 0.12), card("#d9a066"), 0); slab(oval(R - 0.12), felt("#5fb06a"), 0.01, 0.05);
  // rails
  for (const [r, col] of [[R - 0.05, "#ffffff"], [out + 0.08, "#ffffff"]]) { const pts = []; for (let k = 0; k < 96; k++) { const c = sim.at((k / 96) * sim.L, r - R); pts.push(new THREE.Vector3(c.x, 0.5, c.y)); } root.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 192, 0.045, 8, true), plastic(col))); for (let k = 0; k < 96; k += 3) root.add(cyl(0.035, 0.035, 0.5, plastic(col), pts[k].x, 0.25, pts[k].z, 8)); }
  const post = sim.at(0, W / 2), line = new THREE.Mesh(new THREE.PlaneGeometry(0.5, W + 0.2), new THREE.MeshStandardMaterial({ roughness: 0.9, map: canvasTex(32, 256, (g) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 2; x++) { g.fillStyle = (x + y) % 2 ? "#17233a" : "#ffffff"; g.fillRect(x * 16, y * 16, 16, 16); } }) })); line.rotation.x = -Math.PI / 2; line.position.set(post.x, 0.06, post.y); if (!sim.demo) { root.add(line); for (const u of [-0.25, W + 0.3]) { const c = sim.at(0, u), pole = group(cyl(0.07, 0.07, 2.4, wood("#e5322d"), 0, 1.2, 0), makeProp("flag", "#ffc22e")); pole.position.set(c.x, 0, c.y); pole.children[1].position.y = 1.5; pole.children[1].scale.setScalar(0.7); root.add(pole); } }
  for (const s of sim.hurdles) { const a = sim.at(s, 0.1), b = sim.at(s, W - 0.1), m = sim.at(s, W / 2), g = group(box(0.1, 0.1, W - 0.2, plastic("#e5322d"), 0, 0.42, 0, 0.03), box(0.08, 0.08, W - 0.2, plastic("#ffffff"), 0, 0.22, 0, 0.03)); for (const z of [-1, 0, 1]) g.add(box(0.1, 0.5, 0.1, wood(), 0, 0.25, z * (W / 2 - 0.15), 0.02)); g.position.set(m.x, 0, m.y); g.rotation.y = Math.atan2(b.x - a.x, b.y - a.y); root.add(g); }
  for (const m of sim.mud) for (let s = m.s0 + 0.5; s < m.s1; s += 0.8) for (let u = m.u0 + 0.4; u < m.u1; u += 0.65) { const c = sim.at(s + Math.sin(u * 9) * 0.2, Math.min(W - 0.4, u)), d = cyl(0.62, 0.62, 0.02, felt("#6b4526"), c.x, 0.062 + 0.004 * ((s * 10) % 3), c.y, 20); d.castShadow = false; root.add(d); }
  for (const [x, z, k] of [[-4, 0.5, 1.5], [3.6, -0.8, 1.8], [0.4, 0.9, 1.2], [5.4, 0.9, 1.1], [-6, -0.9, 1.3]]) { const t = makeProp("tree"); t.scale.setScalar(k); t.position.set(x, 0.06, z); root.add(t); } for (const x of [-1.8, -1, 1.9]) { const h = makeProp("hay"); h.position.set(x, 0.06, 0.2); root.add(h); }
  for (const p of sim.all) { const t = makeToy("horse", p.color, p.hat); t.scale.setScalar(0.92); const bar = group(box(0.84, 0.13, 0.05, plastic("#17233a"), 0, 0, 0, 0.03), box(0.78, 0.08, 0.06, plastic("#5fcf6a"), 0, 0, 0.01, 0.02)); root.add(t, bar); toys.set(p.id, { t, bar }); } stage.scatter(A + out + 2, out + 2); stage.shadowArea(A + out + 1);
  return {
    update(dt, events) {
      for (const e of events) {
        if (e.type === "off") play("go"); if (e.type === "jump") play("pop"); if (e.type === "bell") { play("whistle"); } if (e.type === "clip") { stage.burst(e.x, 0.6, e.y, ["#e5322d", "#ffffff"], 18, 3.5); stage.word("Clipped!", e.x, 1.9, e.y); play("knock", 1); stage.shake(0.1); } if (e.type === "bump") { stage.burst(e.x, 0.8, e.y, ["#ffffff"], 8, 2.5); play("knock", 0.6); } if (e.type === "spent") { const p = find(e.id); stage.word("Out of puff", p.x, 2, p.y, "#ffb1a3"); }
        if (e.type === "won") { const p = find(e.id); stage.burst(p.x, 1.6, p.y, Object.values(PALETTE), 100, 7); play("win"); stage.shake(0.15); }
      }
      for (const p of sim.all) { const { t, bar } = toys.get(p.id), { rock } = t.userData.parts, c = sim.at(p.s, p.u); const o = toys.get(p.id); o.g = (o.g ?? p.i) + dt * (3.2 + p.v * 2.6); const g = o.g, trot = Math.min(1, p.v / 2), side = clamp((p.tu - p.u) * 0.35 + p.vu * 0.15, -0.35, 0.35); o.yaw = (o.yaw ?? 0) + (side - (o.yaw ?? 0)) * Math.min(1, dt * 6);
        t.position.set(c.x, p.z + 0.05 + Math.max(0, Math.sin(g)) * 0.16 * trot, c.y); t.rotation.y = -c.a + o.yaw; // a gallop: a big rock and a hop each stride, turned toward the lane it wants
        rock.rotation.z = p.trip > 0 ? -0.5 * Math.min(1, p.trip * 3) : p.z > 0 ? p.vz * 0.11 : Math.sin(g) * (p.push ? 0.32 : 0.24) * trot; rock.position.y = 0; liveHat(t, dt); if (p.muddy && Math.random() < dt * 14) stage.burst(c.x, 0.2, c.y, ["#6b4526"], 2, 2, 0.1); if (p.push && p.E > 0 && Math.random() < dt * 7) stage.burst(c.x, 0.2, c.y, ["#e7c79a"], 2, 1.6, 0.1);
        bar.position.set(c.x, 2, c.y); bar.quaternion.copy(stage.camera.quaternion); const k = Math.max(0.001, p.E / 100), f = bar.children[1]; f.scale.x = k; f.position.x = -0.39 * (1 - k); f.material = plastic(k > 0.5 ? "#5fcf6a" : k > 0.2 ? "#ffc22e" : "#f0563f"); bar.visible = p.finish === null; stage.place(stage.tag(p), c.x, 2.15, c.y); }
      if (sim.demo) { const s = sim.order()[0].s - 1.2, pts = []; for (const ds of [-3, 3]) for (const u of [0, W]) { const c = sim.at(s * 0.35 + ds, u); pts.push({ x: c.x, y: 0, z: c.y }, { x: c.x, y: 2.2, z: c.y }); } return stage.frame(pts, { pad: 0.5, pitch: 0.6, min: 9 }); }
      stage.frame([{ x: -A - out, z: 0 }, { x: A + out, z: 0 }, { x: 0, z: -out }, { x: 0, z: out }], { pad: 0.5, pitch: 0.86, min: 11 });
    },
  };
}
