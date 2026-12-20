import * as THREE from "three";
import { makeToy, makeProp } from "../kit/toys.js";
import { wood, felt, plastic, card } from "../kit/materials.js";
import { box, cyl, group, ring } from "../kit/shapes.js";
import { PALETTE, TEAM_COLORS } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";

export function createView(stage, sim) {
  const root = stage.root, { HL, HW } = sim, toys = new Map(), find = (id) => sim.all.find((p) => p.id === id), walls = [];
  root.add(box(HL * 2 + 1, 0.6, HW * 2 + 1, wood("#a9713c"), 0, -0.32, 0, 0.12), box(HL, 0.06, HW * 2, felt("#8fc77a"), -HL / 2, 0, 0, 0.02), box(HL, 0.06, HW * 2, felt("#6fa9c9"), HL / 2, 0, 0, 0.02), box(0.14, 0.02, HW * 2, plastic("#ffffff"), 0, 0.04, 0, 0.01)); for (const s of [-1, 1]) root.add(box(HL * 2 + 0.6, 0.32, 0.2, wood("#f0cd96"), 0, 0.14, s * (HW + 0.15), 0.06), box(0.2, 0.32, HW * 2 + 0.5, wood("#f0cd96"), s * (HL + 0.15), 0.14, 0, 0.06));
  for (const w of sim.walls) { const g = group(box(1.05, 0.85, 1.05, card("#c98f52"), 0, 0.43, 0, 0.03), box(1.07, 0.1, 0.2, card("#e7c79a"), 0, 0.85, 0, 0.02)); g.position.set(w.x, 0.03, w.y); g.rotation.y = w.x * 0.6; root.add(g); walls.push(g); }
  const bases = [0, 1].map((s) => { const x = (s ? 1 : -1) * sim.bx, col = TEAM_COLORS[s]; root.add(ring(1.5, 0.07, plastic(col), x, 0.05, 0), cyl(0.3, 0.36, 0.12, wood(), x, 0.06, 0)); const f = makeProp("flag", col); f.scale.setScalar(1.15); root.add(f); return f; });
  for (const p of sim.all) { const t = makeToy("figure", p.color, p.hat); t.scale.setScalar(p.cls === "blocker" ? 1.25 : 1); t.add(ring(0.46, 0.06, plastic(TEAM_COLORS[p.team]), 0, 0.05, 0)); const b = box(0.85, 1.15, 0.85, card("#c98f52"), 0, 0.6, 0, 0.03); b.visible = false; t.add(b); root.add(t); toys.set(p.id, { t, b }); } stage.scatter(HL + 2, HW + 2); stage.shadowArea(HL + 2);
  return {
    update(dt, events) {
      for (const e of events) {
        if (e.type === "grab") { const p = find(e.id); stage.word("Got it!", e.x, 2.2, e.y, "#ffd21f"); stage.burst(e.x, 1, e.y, [TEAM_COLORS[1 - p.team], "#ffffff"], 18, 3.5); play("chip"); } if (e.type === "tag") { const p = find(e.id); stage.burst(e.x, 0.7, e.y, [PALETTE[p.color], "#ffffff"], 22, 4); stage.word("Tagged!", e.x, 1.9, e.y); stage.shake(0.1); play("knock", 1); } if (e.type === "cloak") play("pop"); if (e.type === "return") play("card"); if (e.type === "golden") { play("warn"); stage.shake(0.2); }
        if (e.type === "goal") { stage.burst(e.x, 1.2, e.y, [TEAM_COLORS[e.team], "#ffffff", "#ffd21f"], 80, 7); stage.shake(0.25); play("win"); } if (e.type === "finish") play("whistle");
      }
      if (!sim.walls.length) for (const w of walls) w.scale.y += (0.06 - w.scale.y) * Math.min(1, dt * 6);
      sim.flags.forEach((f, s) => { const o = bases[s]; if (f.by) { const p = f.by; o.position.set(p.x - Math.cos(p.a) * 0.32, 0.5, p.y - Math.sin(p.a) * 0.32); o.rotation.z = Math.sin(sim.t * 12) * 0.08; } else { o.position.set(f.x, f.home ? 0.1 : 0.04, f.y); o.rotation.z = f.home ? 0 : -0.5; } });
      for (const p of sim.all) { const { t, b } = toys.get(p.id), { tilt } = t.userData.parts, on = p.back <= 0, run = Math.hypot(p.vx, p.vy), tag = stage.tag(p); t.visible = on; tag.style.visibility = on ? "" : "hidden"; b.visible = p.cloak > 0; tilt.visible = p.cloak <= 0; t.position.set(p.x, 0.03, p.y); t.rotation.y = -p.a; tilt.rotation.z = -run * 0.04; tilt.position.y = Math.abs(Math.sin(sim.t * 12 + p.i)) * Math.min(0.12, run * 0.035); liveHat(t, dt); stage.place(tag, p.x, p.cls === "blocker" ? 2.05 : 1.75, p.y); }
      const k = sim.demo ? 0.8 : 1; stage.frame([{ x: -HL * k, z: -HW }, { x: HL * k, z: -HW }, { x: -HL * k, z: HW }, { x: HL * k, z: HW }], { pad: 0.5, pitch: 0.9, min: 11 });
    },
  };
}
