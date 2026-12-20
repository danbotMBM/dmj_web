import * as THREE from "three";
import { plastic, wood, felt, metal, canvasTex } from "../kit/materials.js";
import { box, ball, boxGeo, group } from "../kit/shapes.js";
import { makeHat } from "../kit/hats.js";
import { PALETTE } from "../kit/palette.js";
import { play } from "../kit/sound.js";

const MAX = 70;
export function createView(stage, sim) {
  const { W, H } = sim, root = stage.root, X = (x) => x - (W - 1) / 2, Z = (y) => y - (H - 1) / 2, snakes = new Map(), foods = new Map(), m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), find = (id) => sim.all.find((p) => p.id === id);
  const tex = canvasTex(W * 32, H * 32, (g) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { g.fillStyle = (x + y) % 2 ? "#e9dcc0" : "#f3e8d0"; g.fillRect(x * 32, y * 32, 32, 32); } }), floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; root.add(floor, box(W + 1.2, 0.6, H + 1.2, wood("#a9713c"), 0, -0.32, 0, 0.12));
  // the rim: one block per edge square, raised ring by ring as the border folds in
  const cells = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const r = Math.min(x, y, W - 1 - x, H - 1 - y); if (r < sim.folds || r === 0) cells.push({ x, y, r, h: 0 }); } const rim = new THREE.InstancedMesh(boxGeo(0.98, 1, 0.98, 0.08), wood("#e58f4a").clone(), cells.length); rim.castShadow = rim.receiveShadow = true; rim.frustumCulled = false; cells.forEach((c, i) => rim.setColorAt(i, new THREE.Color("#ffffff"))); root.add(rim);
  const ends = []; for (const s of [-1, 1]) ends.push(box(W + 0.8, 0.5, 0.3, wood("#c0743a"), 0, 0.2, s * (H / 2 + 0.2), 0.08), box(0.3, 0.5, H + 0.8, wood("#c0743a"), s * (W / 2 + 0.2), 0.2, 0, 0.08)); root.add(...ends); stage.scatter(W / 2 + 2, H / 2 + 2); stage.shadowArea(Math.max(W, H) / 2 + 2);
  for (const p of sim.all) { const body = new THREE.InstancedMesh(new THREE.SphereGeometry(0.43, 20, 14), plastic("#ffffff"), MAX); body.castShadow = true; body.frustumCulled = false; const c1 = new THREE.Color(PALETTE[p.color]), c2 = c1.clone().lerp(new THREE.Color(p.color === "white" ? "#b9b4a4" : "#ffffff"), 0.42); for (let k = 0; k < MAX; k++) body.setColorAt(k, k % 2 ? c2 : c1); root.add(body);
    const head = group(ball(0.5, plastic(PALETTE[p.color]), 0, 0.42, 0), ball(0.13, plastic("#ffffff"), 0.3, 0.68, 0.2, 12), ball(0.13, plastic("#ffffff"), 0.3, 0.68, -0.2, 12), ball(0.07, plastic("#17233a"), 0.39, 0.71, 0.21, 8), ball(0.07, plastic("#17233a"), 0.39, 0.71, -0.21, 8)), hat = makeHat(p.hat || "party"); hat.scale.setScalar(0.32); hat.position.set(-0.06, 0.84, 0); head.add(hat); root.add(head); snakes.set(p.id, { body, head, hat }); }
  return {
    update(dt, events) {
      for (const e of events) {
        if (e.type === "eat") { stage.burst(X(e.x), 0.4, Z(e.y), [e.v > 1 ? "#ffd21f" : "#ffffff", PALETTE[find(e.id).color]], e.v > 1 ? 24 : 6, 2.6, 0.1); play(e.v > 1 ? "win" : "pop"); }
        if (e.type === "crash") { const c = PALETTE[find(e.id).color]; for (const s of e.cells) stage.burst(X(s.x), 0.4, Z(s.y), [c, "#ffffff"], 4, 3, 0.16); if (sim.n < 5) stage.word("Crash!", X(e.x), 1.2, Z(e.y), "#ffffff"); stage.shake(0.18); play("fall"); }
        if (e.type === "dash") play("whoosh"); if (e.type === "ghost") { stage.word("Slips through", X(e.x), 1.2, Z(e.y), "#ffffff"); play("whoosh"); } if (e.type === "warn") play("warn"); if (e.type === "fold") { play("boom"); stage.shake(0.2); } if (e.type === "gold") { play("chip"); stage.burst(X(e.x), 1, Z(e.y), ["#ffd21f"], 26, 4); } if (e.type === "hatch") play("join");
        if (e.type === "finish") { const p = find(e.id); if (p) stage.burst(X(p.x), 1, Z(p.y), Object.values(PALETTE), 70, 6); play("win"); }
      }
      const flash = sim.warn && Math.sin(sim.t * 14) > 0; cells.forEach((c, i) => { const up = c.r < sim.margin ? 0.62 : sim.warn && c.r === sim.margin ? (flash ? 0.16 : 0.05) : 0.001; c.h += (up - c.h) * Math.min(1, dt * 10); m4.compose(v.set(X(c.x), c.h / 2 - 0.03, Z(c.y)), q0, sc.set(1, c.h, 1)); rim.setMatrixAt(i, m4); }); rim.instanceMatrix.needsUpdate = true;
      const seen = new Set(); for (const f of sim.food) { seen.add(f.id); let o = foods.get(f.id); if (!o) { o = f.v > 1 ? ball(0.4, metal("#ffc61f"), 0, 0.45, 0) : ball(0.2, plastic("#fb6f4c"), 0, 0.24, 0, 16); o = group(o); foods.set(f.id, o); root.add(o); } o.position.set(X(f.x), Math.abs(Math.sin(sim.t * 3 + f.x)) * (f.v > 1 ? 0.2 : 0.06), Z(f.y)); } for (const [id, o] of foods) if (!seen.has(id)) { root.remove(o); foods.delete(id); }
      const k = (sim.tick % 10) / 10;
      for (const p of sim.all) { const s = snakes.get(p.id), n = p.alive ? Math.min(MAX, p.body.length) : 0; s.head.visible = p.alive; s.body.count = Math.max(0, n - 1); const at = (i) => { const c = p.body[i], o = p.prev?.[i === 0 ? 0 : i] || c, from = p.prev ? (p.prev.length > i ? p.prev[i] : c) : c; return { x: X(from.x + (c.x - from.x) * k), z: Z(from.y + (c.y - from.y) * k), o }; };
        for (let i = 1; i < n; i++) { const a = at(i), z = 1 - 0.35 * (i / Math.max(8, n)); m4.compose(v.set(a.x, 0.38 * z, a.z), q0, sc.setScalar(z)); s.body.setMatrixAt(i - 1, m4); } s.body.instanceMatrix.needsUpdate = true;
        const tag = stage.tag(p); tag.style.visibility = p.alive ? "" : "hidden"; if (n) { const a = at(0); s.head.position.set(a.x, 0, a.z); let da = -p.dir * (Math.PI / 2) - s.head.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da)); s.head.rotation.y += da * 0.35; tag.lastChild.textContent = String(sim.len(p)); stage.place(tag, a.x, 1.75, a.z); } if (s.hat.userData.spinner) s.hat.userData.spinner.rotation.y += dt * 6; }
      stage.frame([{ x: -W / 2, z: -H / 2 }, { x: W / 2, z: -H / 2 }, { x: -W / 2, z: H / 2 }, { x: W / 2, z: H / 2 }], { pad: 0.5, pitch: 1.02, min: 10 });
    },
  };
}
