import * as THREE from "three";
import { makeToy } from "../kit/toys.js";
import { wood, felt, glow, plastic } from "../kit/materials.js";
import { cyl, ring, group, turned } from "../kit/shapes.js";
import { makeHat } from "../kit/hats.js";
import { PALETTE } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";
import { TOP, BASE, RISE } from "./hill.js";

export function createView(stage, sim) {
  const root = stage.root, R = sim.R, toys = new Map(), find = (id) => sim.all.find((p) => p.id === id);
  root.add(cyl(R + 0.25, R + 0.4, 0.7, wood("#a9713c"), 0, -0.36, 0, 64), cyl(R, R, 0.06, felt("#4f9d58"), 0, 0, 0, 64), ring(R + 0.05, 0.14, wood("#f0cd96"), 0, 0.1, 0));
  const hill = group(turned([[BASE + 0.05, 0], [BASE - 0.1, 0.06], [TOP + 0.1, RISE - 0.04], [TOP, RISE]], felt("#7ccf78")), cyl(TOP, TOP, 0.06, felt("#ffd866"), 0, RISE - 0.03, 0, 40), ring(TOP, 0.06, plastic("#ffffff"), 0, RISE, 0), ring((TOP + BASE) / 2, 0.035, felt("#58b368"), 0, RISE / 2 + 0.02, 0)); root.add(hill);
  const mark = group(ring(TOP, 0.09, glow("#ffd21f", 0.9), 0, 0.12, 0), ring(BASE, 0.05, glow("#ffd21f", 0.6), 0, 0.1, 0)); mark.visible = false; root.add(mark);
  const crown = makeHat("crown"); crown.scale.setScalar(0.42); root.add(crown); let pop = 1; stage.scatter(R + 1.5, R + 1); stage.shadowArea(R + 2);
  for (const p of sim.all) { const t = makeToy("figure", p.color, p.hat); t.scale.setScalar(p.cls === "brute" ? 1.22 : p.cls === "springer" ? 0.98 : 1.06); if (p.cls === "magnet") { const m = ring(0.15, 0.05, plastic("#e5322d"), 0.42, 0.5, 0, Math.PI); m.rotation.set(Math.PI / 2, 0, -Math.PI / 2); t.userData.parts.tilt.add(m); } if (p.cls === "springer") for (const y of [0.04, 0.12]) t.add(ring(0.3, 0.035, plastic("#c9ced6"), 0, y, 0)); root.add(t); toys.set(p.id, t); }
  return {
    update(dt, events) {
      for (const e of events) {
        if (e.type === "hit") { const p = find(e.id); stage.burst(e.x, p.z + 0.6, e.y, ["#ffffff", "#c8f0b0"], 10, 3.2); stage.shake(0.08); play("knock", e.power); }
        if (e.type === "shove") { play("whoosh"); if (e.pull) { const a = find(e.id), b = find(e.on); for (let k = 1; k < 5; k++) stage.burst(a.x + ((b.x - a.x) * k) / 5, a.z + 0.6, a.y + ((b.y - a.y) * k) / 5, ["#e5322d", "#dfe3ea"], 2, 1, 0.1); } }
        if (e.type === "leap") play("pop"); if (e.type === "land") { stage.burst(e.x, 0.3, e.y, ["#c8f0b0"], 10, 3); play("knock", 0.7); }
        if (e.type === "crown") { const p = find(e.id); pop = 0; play("chip"); stage.burst(p.x, p.z + 1.6, p.y, ["#ffd21f", "#ffffff"], 16, 3); }
        if (e.type === "nexthill") play("warn"); if (e.type === "hill") { stage.shake(0.3); play("boom"); stage.burst(e.x, 1, e.y, ["#7ccf78", "#ffd866", "#ffffff"], 50, 6); }
        if (e.type === "finish" && e.id) { const p = find(e.id); stage.burst(p.x, p.z + 1.4, p.y, Object.values(PALETTE), 80, 6); play("win"); }
      }
      hill.position.x += (sim.hill.x - hill.position.x) * Math.min(1, dt * 9); hill.position.z += (sim.hill.y - hill.position.z) * Math.min(1, dt * 9); mark.visible = !!sim.next; if (sim.next) { mark.position.set(sim.next.x, 0, sim.next.y); mark.scale.setScalar(1 + Math.sin(sim.t * 9) * 0.03); }
      for (const p of sim.all) { const t = toys.get(p.id), { tilt } = t.userData.parts, run = Math.hypot(p.vx, p.vy); t.position.set(p.x, p.z, p.y); t.rotation.y = -p.a; const lean = p.stun > 0 ? 1.2 * Math.min(1, p.stun * 4) : p.wind > 0 ? 0.35 : -run * 0.035; tilt.rotation.z += (lean - tilt.rotation.z) * 0.3; tilt.position.y = p.stun > 0 ? 0.1 : Math.abs(Math.sin(sim.t * 11 + p.i)) * Math.min(0.1, run * 0.03); liveHat(t, dt); const tag = stage.tag(p); tag.lastChild.textContent = p.score.toFixed(0); stage.place(tag, p.x, p.z + (p === sim.king ? 2.25 : 1.85), p.y); }
      const k = sim.king; pop = Math.min(1, pop + dt * 4); if (k) crown.position.set(k.x, k.z + 1.62, k.y); else crown.position.set(sim.hill.x, RISE + 0.7 + Math.sin(sim.t * 3) * 0.1, sim.hill.y); crown.rotation.y += dt * 1.5; crown.scale.setScalar(0.42 * (0.7 + 0.5 * Math.sin(pop * Math.PI * 0.6)));
      const pts = []; for (let q = 0; q < 8; q++) pts.push({ x: Math.cos(q * 0.785) * R, y: 0, z: Math.sin(q * 0.785) * R }); stage.frame(pts, { pad: 0.4, pitch: 0.78, min: 11 });
    },
  };
}
