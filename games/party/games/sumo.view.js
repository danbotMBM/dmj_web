import * as THREE from "three";
import { makeToy, BODIES } from "../kit/toys.js";
import { wood, felt, plastic } from "../kit/materials.js";
import { cyl, ring, group, mesh } from "../kit/shapes.js";
import { PALETTE } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";

export function createView(stage, sim) {
  const root = stage.root, R0 = sim.R0, rings = [], toys = new Map(), axis = new THREE.Vector3(), q = new THREE.Quaternion();
  const cols = ["#f0b35a", "#e88f4a", "#f3cf86", "#e5674a"];
  for (let k = 0; k < 4; k++) {
    const R = sim.ringR(k) - (k ? 0.03 : 0), r = k < 3 ? sim.ringR(k + 1) : 0;
    const s = new THREE.Shape(); s.absarc(0, 0, R, 0, Math.PI * 2); if (r) { const h = new THREE.Path(); h.absarc(0, 0, r, 0, Math.PI * 2, true); s.holes.push(h); }
    for (const o of sim.holes) { const d = Math.hypot(o.x, o.y); if (d + o.r < R && d - o.r > r) { const h = new THREE.Path(); h.absarc(o.x, o.y, o.r, 0, Math.PI * 2, true); s.holes.push(h); } }
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2, curveSegments: 72 }); geo.rotateX(Math.PI / 2);
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.25, uv.getY(i) * 0.25);
    const m = mesh(geo, wood(cols[k]).clone(), 0, -0.04, 0); root.add(m); rings.push({ m, v: 0, flash: 0 });
  }
  for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.5; root.add(cyl(0.16, 0.2, 2.1, wood("#b9783f"), Math.cos(a) * 0.5, -1.6, Math.sin(a) * 0.5)); }
  stage.scatter(R0 + 1, R0 + 1); stage.shadowArea(R0 + 3);
  for (const p of sim.players) { const t = makeToy("marble", p.color, p.hat); t.scale.setScalar(p.r * 2); root.add(t); toys.set(p.id, t); if (p.cls === "steelie") t.add(Object.assign(ring(0.5, 0.035, plastic("#dfe3ea"), 0, 0.5, 0))); if (p.cls === "bouncy") { const s = ring(0.49, 0.05, plastic("#ffffff"), 0, 0.5, 0); t.userData.parts.ball.add(s); s.position.y = 0; } }
  let squash = new Map(), time = 0;
  return {
    update(dt, events) {
      time += dt;
      for (const e of events) {
        if (e.type === "round") for (const r of rings) { r.m.position.y = -0.04; r.m.visible = true; r.v = 0; r.flash = 0; r.gone = false; }
        if (e.type === "warn") { if (e.ring !== undefined) rings[e.ring].flash = 1; play("warn"); }
        if (e.type === "ring") { rings[e.ring].flash = 0; rings[e.ring].gone = true; stage.shake(0.25); play("boom"); }
        if (e.type === "hit") { stage.burst(e.x, 0.6, e.y, ["#ffffff", "#ffe7a8"], 4 + e.power * 12, 2 + e.power * 3, 0.08); stage.shake(e.power * 0.14); play("knock", e.power); }
        if (e.type === "windup") squash.set(e.id, 0.32);
        if (e.type === "dash") play("whoosh"); if (e.type === "hop") play("pop");
        if (e.type === "out") { const p = sim.players.find((x) => x.id === e.id); stage.burst(e.x, 0.3, e.y, [PALETTE[p.color], "#ffffff"], 22, 4.5); stage.word("Out!", e.x, 1.2, e.y, PALETTE[p.color]); play("fall"); }
        if (e.type === "roundwin") { for (const id of e.ids) { const p = sim.players.find((x) => x.id === id); stage.burst(p.x, 1.4, p.y, Object.values(PALETTE), 40, 6); } play("win"); }
      }
      for (const r of rings) { if (r.gone) { r.v -= 16 * dt; r.m.position.y += r.v * dt; r.m.visible = r.m.position.y > -14; } r.m.material.emissive.set(r.flash ? "#ff3b1f" : "#000"); r.m.material.emissiveIntensity = r.flash ? 0.35 + 0.35 * Math.sin(time * 14) : 0; }
      for (const p of sim.players) {
        const t = toys.get(p.id), { ball, top } = t.userData.parts, sp = Math.hypot(p.vx, p.vy);
        t.position.set(p.x, p.z, p.y); t.visible = p.z > -12;
        if (sp > 0.02 && p.z < 0.3) ball.quaternion.premultiply(q.setFromAxisAngle(axis.set(p.vy / sp, 0, -p.vx / sp), (sp * dt) / p.r));
        let w = squash.get(p.id) || 0; if (w > 0) squash.set(p.id, w - dt); const k = w > 0 ? 0.8 : p.braced ? 0.88 : 1; t.scale.y += (p.r * 2 * k - t.scale.y) * 0.3; t.scale.x = t.scale.z = p.r * 2 * (1 + (1 - t.scale.y / (p.r * 2)) * 0.5);
        top.rotation.z += (-p.vx * 0.06 - top.rotation.z) * 0.2; top.rotation.x += (p.vy * 0.06 - top.rotation.x) * 0.2; if (sp > 0.6) top.rotation.y += Math.sin(Math.atan2(-p.vy, p.vx) - top.rotation.y) * 0.1; liveHat(t, dt);
        const tag = stage.tag(p); tag.style.visibility = p.out ? "hidden" : ""; stage.place(tag, p.x, p.z + p.r * 2 + 0.75, p.y);
      }
      const pts = []; const R = Math.max(1.6, sim.radius * 0.96); for (let k = 0; k < 8; k++) pts.push({ x: Math.cos(k * 0.785) * R, y: 0, z: Math.sin(k * 0.785) * R }); for (const p of sim.players) if (!p.out) pts.push({ x: p.x, y: 1.4, z: p.y });
      stage.frame(pts, { pad: 0.9, pitch: 0.82, min: 11 });
    },
  };
}
