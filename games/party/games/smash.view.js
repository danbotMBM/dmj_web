import * as THREE from "three";
import { makeToy } from "../kit/toys.js";
import { wood, felt, plastic } from "../kit/materials.js";
import { box, cyl, group, ring } from "../kit/shapes.js";
import { PALETTE } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";
import { FLOOR, SIDE } from "./smash.js";

const UP = -FLOOR + 0.3;
export function createView(stage, sim) {
  const root = stage.root, H = sim.half, toys = new Map(), plats = new Map(), find = (id) => sim.all.find((p) => p.id === id);
  root.add(box(H * 2 + 0.3, 0.7, 2.6, wood("#a9713c"), 0, UP - 0.36, 0, 0.1), box(H * 2 + 0.1, 0.08, 2.4, felt("#5fb06a"), 0, UP, 0, 0.03)); const cols = ["#e5322d", "#2f6fed", "#ffd21f", "#36a83f", "#fb8b24"]; for (let k = 0; k < 5; k++) for (const s of [-1, 1]) root.add(box(1.5 - k * 0.06, 1.05, 1.5, wood(cols[(k + (s > 0 ? 2 : 0)) % 5]), s * H * 0.45 + (k % 2 ? 0.08 : -0.06), 0.55 + k * 1.1, 0, 0.1));
  for (const f of sim.plats.slice(1)) { const g = group(box(f.w * 2 + 0.2, 0.22, 1.7, wood("#f0cd96"), 0, -0.11, 0, 0.07), box(f.w * 2, 0.05, 1.5, felt("#ffd866"), 0, 0.005, 0, 0.02)); for (const s of [-1, 1]) g.add(cyl(0.025, 0.025, 14, plastic("#ffffff"), s * f.w * 0.85, 7, 0, 6)); g.position.set(f.x, UP + f.y, 0); root.add(g); plats.set(f.id, { g, fall: 0 }); }
  for (const p of sim.all) { const t = makeToy("figure", p.color, p.hat); t.scale.setScalar(p.cls === "heavy" ? 1.28 : p.cls === "feather" ? 0.98 : 1.1); const fist = box(0.34, 0.34, 0.34, plastic(PALETTE[p.color]), 0.42, 0.5, 0, 0.12), shield = new THREE.Mesh(new THREE.SphereGeometry(0.85, 24, 16), new THREE.MeshStandardMaterial({ color: PALETTE[p.color], transparent: true, opacity: 0.35, roughness: 0.2, depthWrite: false })); shield.position.y = 0.6; shield.visible = false; t.add(shield); t.userData.parts.tilt.add(fist); if (p.cls === "slugger") fist.add(cyl(0.09, 0.13, 0.8, wood("#c98f52"), 0.45, 0, 0, 12)), (fist.children.at(-1).rotation.z = -Math.PI / 2); root.add(t); toys.set(p.id, { t, fist, shield, punch: 0, z: ((p.i * 0.37) % 1) * 1.1 - 0.55 }); } stage.scatter(H + 5, 4); stage.shadowArea(H + 4);
  return {
    update(dt, events) {
      for (const e of events) {
        const Y = UP + (e.y ?? 0); if (e.type === "hit") { const p = find(e.id); stage.burst(e.x, Y + 0.6, 0, ["#ffffff", "#ffd21f", PALETTE[p.color]], e.big ? 26 : 9, e.big ? 6 : 3.2, e.big ? 0.16 : 0.1); if (e.big) { stage.shake(Math.min(0.35, 0.12 + e.power * 0.12)); play("boom"); } else play("knock", 0.6 + e.power * 0.3); }
        if (e.type === "swing") { toys.get(e.id).punch = e.big ? 1.5 : 1; play("whoosh"); } if (e.type === "jump") play("pop"); if (e.type === "block") play("click"); if (e.type === "break") { stage.word("Shield broken!", e.x, Y + 1.8, 0, "#ffd21f"); play("boom"); } if (e.type === "warn") play("warn"); if (e.type === "pop") { stage.burst(e.x, Y + 0.5, 0, ["#ffffff", "#ffd21f"], 30, 5); play("pop"); } if (e.type === "drop") { for (const f of e.plats) plats.get(f.id).fall = 0.01; play("fall"); }
        if (e.type === "ko") { const p = find(e.id); stage.burst(e.x, Math.max(0.5, Y), 0, [PALETTE[p.color], "#ffffff", "#ffd21f"], 60, 8, 0.2); if (sim.n < 6) stage.word("Knocked off!", Math.max(-H - 2, Math.min(H + 2, e.x)), Math.max(1.6, Math.min(UP + 8, Y)), 0); stage.shake(0.35); play("fall"); } if (e.type === "finish" && e.id) { const p = find(e.id); stage.burst(p.x, UP + p.y + 1.5, 0, Object.values(PALETTE), 80, 6); play("win"); }
      }
      for (const o of plats.values()) if (o.fall) { o.fall += dt; o.g.position.y -= o.fall * 14 * dt; o.g.rotation.z += dt * 0.5; if (o.g.position.y < -3) o.g.visible = false; }
      const xs = []; for (const p of sim.all) { const o = toys.get(p.id), { t } = o, { tilt } = t.userData.parts, here = sim.here(p); t.visible = here; const tag = stage.tag(p); tag.style.visibility = here ? "" : "hidden"; if (!here) continue; t.position.set(p.x, UP + p.y + 0.04, o.z); const want = p.face > 0 ? 0 : Math.PI; let da = want - t.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da)); t.rotation.y += da * 0.35; const fly = p.stun > 0.15 && !p.on; if (fly) tilt.rotation.z += dt * 13; else { tilt.rotation.z = Math.atan2(Math.sin(tilt.rotation.z), Math.cos(tilt.rotation.z)); const lean = p.swing?.big ? 0.5 : p.swing ? 0.2 : p.stun > 0 ? 0.5 : -Math.abs(p.vx) * 0.03; tilt.rotation.z += (lean - tilt.rotation.z) * 0.35; }
        tilt.position.x = fly ? 0.55 * Math.sin(tilt.rotation.z) : 0; tilt.position.y = fly ? 0.55 - 0.55 * Math.cos(tilt.rotation.z) : p.on ? Math.abs(Math.sin(sim.t * 13 + p.i)) * Math.min(0.1, Math.abs(p.vx) * 0.025) : 0; o.punch = Math.max(0, o.punch - dt * 5); const back = p.swing ? -0.35 * (1 - p.swing.t / p.swing.full) * (p.swing.big ? 1.3 : 0.7) : 0; o.fist.position.x = 0.42 + Math.min(1, o.punch) * (p.c.reach - 0.35) + back; o.fist.scale.setScalar(1 + (p.swing?.big ? 0.7 * (1 - p.swing.t / p.swing.full) : 0)); o.shield.visible = p.shield > 0; o.shield.scale.setScalar(0.5 + 0.5 * p.guard); t.visible = p.inv <= 0 || Math.sin(sim.t * 30) > -0.3; liveHat(t, dt); tag.lastChild.textContent = `${Math.round(p.dmg)}%`; tag.lastChild.style.fontSize = `${Math.min(1.9, 1.05 + p.dmg / 180)}em`; tag.lastChild.style.fontWeight = "700"; stage.place(tag, p.x, UP + p.y + 1.75, o.z); xs.push(p.x); }
      const w = Math.max(H + (sim.demo ? 2.5 : SIDE * 0.55), ...xs.map((x) => Math.min(H + SIDE, Math.abs(x) + 0.6))); stage.frame([{ x: -w, y: UP - 3.2, z: 0 }, { x: w, y: UP - 3.2, z: 0 }, { x: -w, y: UP + (sim.demo ? 4.5 : 6.3), z: 0 }, { x: w, y: UP + (sim.demo ? 4.5 : 6.3), z: 0 }], { pad: 0.3, pitch: 0.2, min: 10 });
    },
  };
}
