import * as THREE from "three";
import { makeToy, makeProp } from "../kit/toys.js";
import { wood, felt, plastic, card, glow, label } from "../kit/materials.js";
import { box, cyl, group, ball, ring } from "../kit/shapes.js";
import { PALETTE, TEAM_COLORS } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";

const FURNITURE = ["#c98f52", "#7cc6c0", "#e9a6b8", "#a9713c", "#f0cd96", "#9fb7e8"];

export function createView(stage, sim) {
  const root = stage.root, { W, D } = sim, toys = new Map(), find = (id) => sim.all.find((p) => p.id === id), darts = [], puffs = new Map(); let lastWord = -9;
  // the dollhouse: a wooden floor, low outer walls, furniture for cover, and the two sites painted on rugs
  root.add(box(2 * W + 1, 0.4, 2 * D + 1, wood("#d9a66b"), 0, -0.2, 0, 0.1)); for (let k = -Math.floor(D); k <= D; k += 1) root.add(box(2 * W, 0.005, 0.03, wood("#b98650"), 0, 0.003, k, 0.002));
  for (const s of [-1, 1]) root.add(box(2 * W + 1, 0.8, 0.25, card("#fff3d6"), 0, 0.4, s * (D + 0.37), 0.04), box(0.25, 0.8, 2 * D + 1, card("#fff3d6"), s * (W + 0.37), 0.4, 0, 0.04));
  sim.walls.forEach((w, k) => { const ww = w.x1 - w.x0, dd = w.y1 - w.y0, h = Math.min(ww, dd) < 0.9 ? 1.05 : 0.8; root.add(box(ww, h, dd, wood(FURNITURE[k % FURNITURE.length]), (w.x0 + w.x1) / 2, h / 2, (w.y0 + w.y1) / 2, 0.06)); });
  for (const s of sim.sites) { root.add(cyl(s.r, s.r, 0.03, felt(s.i ? "#7fa6e8" : "#e88f7f"), s.x, 0.015, s.y, 40)); const l = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), label("AB"[s.i], { bg: s.i ? "#7fa6e8" : "#e88f7f", ink: "#fffdf6", size: 110 })); l.rotation.x = -Math.PI / 2; l.position.set(s.x + s.r * 0.35, 0.04, s.y); root.add(l); }
  for (const [k, sp] of sim.spawn.entries()) root.add(ring(0.9, 0.05, plastic("#ffffff"), sp[0], 0.03, sp[1]));
  // sight cones are cut by furniture and smoke: each one is a fan of rays, redrawn every frame
  const RAYS = 24, fan = (c) => { const g = new THREE.BufferGeometry(), pos = new Float32Array((RAYS + 2) * 3), idx = []; for (let k = 1; k <= RAYS; k++) idx.push(0, k + 1, k); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide })); m.frustumCulled = false; return group(m); };
  const ray = (x, y, a, far) => { const dx = Math.cos(a), dy = Math.sin(a); let t = far; for (const w of sim.walls) { let t0 = 0, t1 = far; for (const [d, o, lo, hi] of [[dx, x, w.x0, w.x1], [dy, y, w.y0, w.y1]]) { if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { t0 = far + 1; break; } continue; } let a1 = (lo - o) / d, b1 = (hi - o) / d; if (a1 > b1) [a1, b1] = [b1, a1]; t0 = Math.max(t0, a1); t1 = Math.min(t1, b1); } if (t0 <= t1 && t0 < t) t = Math.max(0, t0); }
    for (const sm of sim.smokes) { const r = sm.r * Math.min(1, Math.max(0, sm.t) / 0.6 + (sm.t > 0.6 ? 1 : 0)), fx = x - sm.x, fy = y - sm.y, b = fx * dx + fy * dy, c = fx * fx + fy * fy - r * r, disc = b * b - c; if (disc > 0) { const hit = -b - Math.sqrt(disc); if (hit > 0 && hit < t) t = hit; } } return t; };
  const sweep = (m, p, far) => { const pos = m.geometry.attributes.position.array; pos[0] = p.x; pos[1] = 0.02; pos[2] = p.y; for (let k = 0; k <= RAYS; k++) { const a = p.look - 1.1 + (2.2 * k) / RAYS, l = ray(p.x, p.y, a, far); pos[(k + 1) * 3] = p.x + Math.cos(a) * l; pos[(k + 1) * 3 + 1] = 0.02; pos[(k + 1) * 3 + 2] = p.y + Math.sin(a) * l; } m.geometry.attributes.position.needsUpdate = true; };
  for (const p of sim.all) { const t = makeToy("figure", p.color, p.hat); t.scale.setScalar(0.8); const base = ring(0.42, 0.06, plastic(TEAM_COLORS[p.team]), 0, 0.05, 0); t.add(base); const work = ring(0.6, 0.05, glow("#ffd21f", 1.2), 0, 0.08, 0); work.visible = false; t.add(work); const cone = fan(TEAM_COLORS[p.team]); root.add(t, cone); toys.set(p.id, { t, cone, work }); }
  const bomb = makeProp("bomb"), blink = ball(0.08, glow("#ff2a2a", 2.5), 0, 0.62, 0, 10); bomb.add(blink); bomb.scale.setScalar(0.8); bomb.visible = false; root.add(bomb);
  stage.scatter(W + 2, D + 2); stage.shadowArea(W + 2);
  return {
    update(dt, events) {
      for (const e of events) {
        if (e.type === "dart") { const m = group(cyl(0.05, 0.05, 0.34, plastic("#ff8a1f"), 0, 0, 0, 8), cyl(0.06, 0.06, 0.08, plastic("#2b59e0"), 0, 0.2, 0, 8)); m.rotation.z = -Math.PI / 2; const g = group(m); g.position.set(e.x, 0.6, e.y); g.rotation.y = -Math.atan2(e.ty - e.y, e.tx - e.x); root.add(g); darts.push({ g, x: e.x, y: e.y, tx: e.tx, ty: e.ty, t: 0, T: Math.max(0.08, Math.hypot(e.tx - e.x, e.ty - e.y) / 26), hit: e.hit, life: 1.6 }); play("shot"); }
        if (e.type === "tag") { const p = find(e.id); stage.burst(e.x, 0.7, e.y, [PALETTE[p.color], "#ffffff", "#ff8a1f"], 18, 3.6); if (e.by && !(lastWord > sim.t - 0.45)) { lastWord = sim.t; stage.word("Tagged!", e.x, 1.6, e.y); } play("knock", 1); }
        if (e.type === "plant") { stage.word("Planted!", e.x, 1.8, e.y, "#ffb0b0"); play("warn"); } if (e.type === "defuse") { stage.word("Defused!", e.x, 1.8, e.y, "#b8f0c0"); stage.burst(e.x, 0.8, e.y, ["#6bd66b", "#ffffff"], 30, 4); play("win"); }
        if (e.type === "boom") { stage.burst(e.x, 0.6, e.y, ["#ff6a1f", "#ffd21f", "#5d4538", "#ffffff"], 90, 8, 0.18); stage.shake(0.5); play("boom"); } if (e.type === "smoke") play("whoosh"); if (e.type === "flash") play("whoosh"); if (e.type === "flashpop") { stage.burst(e.x, 0.9, e.y, ["#ffffff", "#fffbe0"], 40, 6); stage.word("Flash!", e.x, 1.8, e.y, "#fffbe0"); play("pop"); } if (e.type === "blind") stage.word("Blinded", e.x, 1.5, e.y, "#fffbe0");
        if (e.type === "roundwin" || e.type === "finish") play("whistle"); if (e.type === "reveal") play("warn"); if (e.type === "round") play("go");
      }
      for (const d of darts) { d.t += dt; const k = Math.min(1, d.t / d.T); d.g.position.set(d.x + (d.tx - d.x) * k, k < 1 ? 0.6 : Math.max(0.05, 0.6 - (d.t - d.T) * 3), d.y + (d.ty - d.y) * k); if (k >= 1 && d.hit) d.life = Math.min(d.life, 0.15); d.life -= k >= 1 ? dt : 0; if (d.life <= 0) root.remove(d.g); } for (let i = darts.length - 1; i >= 0; i--) if (darts[i].life <= 0) darts.splice(i, 1);
      const seen = new Set(); for (const s of sim.smokes) { seen.add(s); let g = puffs.get(s); if (!g) { g = group(); for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.283, r = k ? s.r * 0.55 : 0, b = ball(s.r * (k ? 0.5 : 0.62), new THREE.MeshStandardMaterial({ color: "#dfe3ea", roughness: 1, transparent: true, opacity: 0.9 }), Math.cos(a) * r, s.r * 0.45, Math.sin(a) * r, 14); b.castShadow = false; g.add(b); } g.position.set(s.x, 0, s.y); root.add(g); puffs.set(s, g); } const k = Math.min(1, (6.5 - s.t) / 0.5) * Math.min(1, Math.max(0, s.t + 0.6) / 0.6); g.scale.setScalar(Math.max(0.01, k)); } for (const [s, g] of puffs) if (!seen.has(s)) { root.remove(g); puffs.delete(s); }
      bomb.visible = !!sim.bomb; if (sim.bomb) { bomb.position.set(sim.bomb.x, 0, sim.bomb.y); blink.visible = Math.sin(sim.t * (6 + (12 - sim.bomb.t) * 2)) > 0; }
      for (const p of sim.all) { const { t, cone, work } = toys.get(p.id), { tilt } = t.userData.parts, tag = stage.tag(p), run = Math.hypot(p.vx, p.vy); t.position.set(p.x, 0.01, p.y); t.rotation.y = -p.look; tilt.rotation.z += ((p.out ? 1.5 : p.blind > 0 ? 0.25 : -run * 0.05) - tilt.rotation.z) * 0.25; tilt.position.y = p.out ? 0 : Math.abs(Math.sin(sim.t * 13 + p.i)) * Math.min(0.1, run * 0.035); liveHat(t, dt); cone.visible = !p.out && !sim.pause; if (cone.visible) sweep(cone.children[0], p, Math.min(p.c.range + 2, 4.2)); cone.children[0].material.opacity = p.blind > 0 ? 0.03 : p.sees?.length ? 0.24 : 0.12; work.visible = p.planting > 0 || p.defusing > 0; if (work.visible) work.scale.setScalar(1 + 0.15 * Math.sin(sim.t * 10)); tag.style.visibility = p.out ? "hidden" : ""; stage.place(tag, p.x, 1.6, p.y); }
      stage.frame([{ x: -W, z: -D }, { x: W, z: -D }, { x: -W, z: D }, { x: W, z: D }], { pad: 0.3, pitch: 1.0, min: 12 });
    },
  };
}
