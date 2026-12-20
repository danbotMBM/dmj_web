import * as THREE from "three";
import { makeToy, makeProp } from "../kit/toys.js";
import { wood, card, plastic } from "../kit/materials.js";
import { box, cyl, cut, group } from "../kit/shapes.js";
import { PALETTE } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";

export function createView(stage, sim) {
  const root = stage.root, R0 = sim.R0, toys = new Map(), tires = [], ramps = [], find = (id) => sim.all.find((p) => p.id === id), smoke = new Map();
  root.add(cyl(R0 + 1.2, R0 + 1.4, 0.7, wood("#a9713c"), 0, -0.36, 0, 64), cyl(R0 + 1.05, R0 + 1.05, 0.06, card("#d9a066"), 0, 0, 0, 64)); const N = Math.round(R0 * 5.6); for (let k = 0; k < N; k++) { const t = makeProp("tire"); t.userData.a = (k / N) * Math.PI * 2; root.add(t); tires.push(t); const b = new THREE.Box3().setFromObject(t), w = Math.max(b.max.x - b.min.x, b.max.z - b.min.z); t.scale.setScalar(1.12 / w); }
  for (const r of sim.ramps) { const g = cut([[-0.75, 0], [0, 0.4], [0.75, 0]], 1.3, wood("#ffc22e")), o = group(g, box(0.1, 0.03, 1.3, plastic("#e5322d"), 0, 0.4, 0, 0.01)); o.position.set(r.x, 0.03, r.y); o.rotation.y = -r.a; ramps.push([r, o]); root.add(o); }
  for (const p of sim.all) { const t = makeToy("car", p.color, p.hat), { chassis } = t.userData.parts; t.scale.setScalar(p.cls === "truck" ? 1.06 : 0.92); const parts = [box(0.1, 0.12, 0.66, plastic("#dfe3ea"), 0.6, 0.22, 0, 0.04), box(0.1, 0.12, 0.66, plastic("#dfe3ea"), -0.6, 0.22, 0, 0.04), box(0.5, 0.05, 0.5, plastic("#ffffff"), 0.33, 0.44, 0, 0.02)]; chassis.add(...parts); if (p.cls === "hearse") chassis.add(box(0.14, 0.26, 0.74, plastic("#17233a"), -0.68, 0.26, 0, 0.04)); if (p.cls === "truck") chassis.add(box(0.12, 0.3, 0.7, plastic("#8a93a3"), 0.66, 0.28, 0, 0.04)); if (p.cls === "buggy") for (const z of [-0.2, 0.2]) chassis.add(cyl(0.03, 0.03, 0.5, plastic("#ffd21f"), -0.4, 0.6, z, 8)); if (p.cls === "muscle") chassis.add(box(0.12, 0.05, 0.74, plastic("#ffffff"), -0.5, 0.66, 0, 0.02)); root.add(t); toys.set(p.id, { t, parts }); } stage.scatter(R0 + 2.5, R0 + 2); stage.shadowArea(R0 + 2);
  return {
    update(dt, events) {
      for (const e of events) {
        if (e.type === "hit") { const p = find(e.id), big = e.dmg > 16; stage.burst(e.x, 0.6, e.y, [PALETTE[p.color], "#ffd21f", "#ffffff"], big ? 28 : 8, big ? 6 : 3, big ? 0.17 : 0.1); stage.shake(Math.min(0.35, e.dmg * 0.011)); play(big ? "boom" : "knock", Math.min(1, e.dmg / 14)); if (big && (sim.n < 5 || e.zone === "roof" || e.dmg > 30)) stage.word(e.zone === "roof" ? "On the roof!" : e.zone === "side" ? "Side on!" : "Crunch!", e.x, 1.9, e.y, "#ffd21f"); }
        if (e.type === "jump") play("whoosh"); if (e.type === "land") play("knock", 0.7); if (e.type === "wall") play("knock", 0.3); if (e.type === "warn" || e.type === "leak") play("warn"); if (e.type === "wreck") { const p = find(e.id); stage.burst(e.x, 0.7, e.y, [PALETTE[p.color], "#17233a", "#ff8a1f", "#ffd21f"], 70, 8, 0.22); stage.shake(0.4); play("fall"); } if (e.type === "finish" && e.id) { const p = find(e.id); stage.burst(p.x, 1.4, p.y, Object.values(PALETTE), 80, 6); play("win"); }
      }
      for (const t of tires) { const r = sim.R + 0.42; t.position.set(Math.cos(t.userData.a) * r, 0.03, Math.sin(t.userData.a) * r); } for (const [r, o] of ramps) o.visible = Math.hypot(r.x, r.y) < sim.R - 0.6;
      for (const p of sim.all) { const { t, parts } = toys.get(p.id), { chassis, wheels } = t.userData.parts; t.position.set(p.x, p.z + 0.03, p.y); t.rotation.y = -p.a; const k = p.hp / p.c.hp; parts.forEach((q, i) => (q.visible = k > [0.7, 0.45, 0.25][i])); chassis.rotation.x = p.out ? 0.22 : p.steer * 0.06 * Math.min(1, Math.abs(p.f || 0) / 4); chassis.rotation.z = p.z > 0 ? p.vz * 0.06 : p.out ? -0.12 : 0; chassis.position.y = p.out ? -0.08 : Math.abs(Math.sin(sim.t * 30 + p.i)) * 0.012; for (const w of wheels) w.rotation.y += (p.f || 0) * dt * 5; liveHat(t, dt); const puff = p.out ? 5 : p.leak ? 9 : k < 0.35 ? 5 : 0; if (puff && Math.random() < dt * puff) stage.burst(p.x + Math.cos(p.a) * 0.4, 0.7, p.y + Math.sin(p.a) * 0.4, p.leak ? ["#ff8a1f", "#5d6673"] : ["#5d6673", "#8a93a3"], 2, 1.2, 0.16); const tag = stage.tag(p); tag.style.opacity = p.out ? "0.45" : ""; tag.lastChild.textContent = p.out ? "Wreck" : `${Math.max(1, Math.round(100 * k))}%`; stage.place(tag, p.x, p.z + 1.45, p.y); }
      const pts = [], r = sim.demo ? 4.6 : sim.R + 0.8; for (let q = 0; q < 8; q++) pts.push({ x: Math.cos(q * 0.785) * r, y: 0, z: Math.sin(q * 0.785) * r }); if (sim.demo) pts.push({ x: 0, y: 0, z: -7.4 }); stage.frame(pts, { pad: 0.4, pitch: 0.86, min: 10 });
    },
  };
}
