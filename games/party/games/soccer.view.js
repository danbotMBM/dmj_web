import * as THREE from "three";
import { makeToy, makeProp, wear } from "../kit/toys.js";
import { wood, felt, plastic, paper, canvasTex } from "../kit/materials.js";
import { box, cyl, ring, group, mesh } from "../kit/shapes.js";
import { PALETTE, TEAM_COLORS } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";

export function createView(stage, sim) {
  const root = stage.root, { hx, hy } = sim, toys = new Map(), goals = [];
  const tex = canvasTex(1024, 1024, (g, w, h) => { for (let k = 0; k < 10; k++) { g.fillStyle = k % 2 ? "#4aa957" : "#55b862"; g.fillRect((k * w) / 10, 0, w / 10 + 1, h); } const sx = w / (2 * hx), sy = h / (2 * hy); g.strokeStyle = "rgba(255,255,255,.85)"; const el = (x, y, r) => { g.beginPath(); g.ellipse(x, y, r * sx, r * sy, 0, 0, 7); g.stroke(); }; g.lineWidth = 7; g.strokeRect(10, 10, w - 20, h - 20); g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke(); el(w / 2, h / 2, 1.7); const bw = 2.2 * sx, bh = (sim.gw0 + 1) * 2 * sy; g.strokeRect(10, (h - bh) / 2, bw, bh); g.strokeRect(w - bw - 10, (h - bh) / 2, bw, bh); });
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hy * 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 })); pitch.rotation.x = -Math.PI / 2; pitch.position.y = 0.005; pitch.receiveShadow = true;
  root.add(pitch, box(hx * 2 + 3, 0.9, hy * 2 + 1, wood("#a9713c"), 0, -0.46, 0, 0.1)); for (const s of [-1, 1]) root.add(box(hx * 2 + 0.5, 0.55, 0.28, wood("#f0cd96"), 0, 0.22, s * (hy + 0.14), 0.06));
  const boards = []; for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const b = box(0.28, 0.55, 1, wood("#f0cd96"), 0, 0.22, 0, 0.06); root.add(b); boards.push({ b, sx, sz }); }
  for (const s of [-1, 1]) { const c = plastic(TEAM_COLORS[s < 0 ? 0 : 1]), p1 = cyl(0.1, 0.1, 1.7, c, 0, 0.85, 0), p2 = cyl(0.1, 0.1, 1.7, c, 0, 0.85, 0), bar = cyl(0.1, 0.1, 1, c, 0, 1.7, 0); bar.rotation.x = Math.PI / 2; const net = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.7, 1), new THREE.MeshBasicMaterial({ color: "#ffffff", wireframe: false, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })); net.position.set(s * 0.6, 0.85, 0); const g = group(p1, p2, bar, net); g.position.x = s * hx; root.add(g); goals.push({ g, p1, p2, bar, net }); }
  for (const p of sim.all) { const t = makeToy("figure", p.color, p.hat); t.scale.setScalar(1.12); const r = ring(0.46, 0.06, plastic(TEAM_COLORS[p.team]), 0, 0.05, 0); t.add(r); root.add(t); toys.set(p.id, t); }
  const keepers = sim.keepers.map((k) => { const t = makeToy("figure", "#e8d3a8", null); t.scale.set(1.15, 1.25, 1.5); t.add(ring(0.46, 0.06, plastic(TEAM_COLORS[k.side]), 0, 0.05, 0)); root.add(t); return t; });
  const ball = makeProp("soccerball"); root.add(ball); const spin = ball.children[0], q = new THREE.Quaternion(), ax = new THREE.Vector3(); stage.scatter(hx + 2.5, hy + 1.5); stage.shadowArea(hx + 3);
  return {
    update(dt, events) {
      for (const e of events) {
        if (e.type === "tackle") { stage.burst(e.x, 0.6, e.y, ["#ffffff", "#a6e3a1"], 12, 3); stage.shake(0.14); play("knock", 1); } if (e.type === "slide") play("whoosh"); if (e.type === "pass" || e.type === "throw") play("knock", 0.3); if (e.type === "board") play("knock", 0.2);
        if (e.type === "shot") { stage.burst(e.x, 0.3, e.y, ["#ffffff"], 8, 2.5, 0.09); play("shot"); } if (e.type === "save" && e.text) { stage.word("Saved!", e.x, 1.8, e.y, "#ffffff"); play("pop"); }
        if (e.type === "goal") { stage.burst(e.x, 0.8, e.y, [TEAM_COLORS[e.team], "#ffffff", "#ffd21f"], 80, 8, 0.2); stage.shake(0.4); play("win"); } if (e.type === "whistle") play("whistle");
      }
      for (const { b, sx, sz } of boards) { const len = Math.max(0.05, hy - sim.gw); b.scale.z = len; b.position.set(sx * (hx + 0.14), 0.22, sz * (sim.gw + len / 2)); } for (const { g, p1, p2, bar, net } of goals) { p1.position.z = -sim.gw; p2.position.z = sim.gw; bar.scale.y = net.scale.z = sim.gw * 2; }
      for (const p of sim.all) { const t = toys.get(p.id), { tilt } = t.userData.parts; t.position.set(p.x, 0, p.y); t.rotation.y = -p.a; const down = p.slide > 0 ? 1.15 : p.stun > 0 ? 1.45 * Math.min(1, p.stun * 4) : 0, run = Math.hypot(p.vx, p.vy); tilt.rotation.z += ((p.slide > 0 ? 1 : p.charge > 0 ? 0.35 : -1) * (down || (p.charge > 0 ? 1 : run * 0.035)) - tilt.rotation.z) * 0.35; tilt.position.y = down ? 0.12 : Math.abs(Math.sin(sim.t * 11 + p.i)) * Math.min(0.12, run * 0.03); liveHat(t, dt); if (!p.cpu) stage.place(stage.tag(p), p.x, 1.95, p.y); }
      sim.keepers.forEach((k, i) => { const t = keepers[i]; t.visible = !sim.noKeepers; t.position.set(k.x, 0, k.y); t.rotation.y = k.side ? Math.PI : 0; t.userData.parts.tilt.rotation.x = k.vy * 0.12; });
      const b = sim.ball, v = Math.hypot(b.vx, b.vy); ball.position.set(b.x, b.z, b.y); if (v > 0.05) spin.quaternion.premultiply(q.setFromAxisAngle(ax.set(b.vy / v, 0, -b.vx / v), (v * dt) / 0.24));
      stage.frame([{ x: -hx - 1, z: -hy }, { x: hx + 1, z: -hy }, { x: -hx - 1, z: hy }, { x: hx + 1, z: hy }], { pad: 0.5, pitch: 0.9, min: 11 });
    },
  };
}
