import * as THREE from "three";
import { makeToy, makeProp } from "../kit/toys.js";
import { wood, felt, plastic, card, metal, cork } from "../kit/materials.js";
import { box, cyl, ball, ring, group, mesh, turned } from "../kit/shapes.js";
import { PALETTE } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";

const TINT = { gate: "#e5322d", log: "#ff9a2e", pit: "#a65cf0", glue: "#7fe04a" }, WALL = 1.75;
export function createView(stage, sim) {
  const root = stage.root, { hy, len } = sim, toys = new Map(), stone = wood("#d9d3c8"), dark = wood("#b9b1a3"), grass = felt("#4f8f58");
  root.add(box(len + 5.2, 0.5, hy * 2 + 1.2, grass, -len / 2 + 2.1, -0.25, 0, 0.12), box(4.1, 0.04, hy * 2 + 0.4, card("#d8b98a"), 2.4, 0.02, 0, 0.01), box(1.2, 0.06, hy * 2, felt("#3c5a44"), -len + 0.1, 0.01, 0, 0.02));
  // the wall, with a hole for each door
  const doors = [...sim.doors].sort((a, b) => a.y - b.y); let from = -hy - 0.1; const seg = (a, b) => { if (b - a > 0.05) { root.add(box(1, WALL, b - a, stone, 0.5, WALL / 2, (a + b) / 2, 0.05)); } };
  for (const d of doors) { seg(from, d.y - d.w); from = d.y + d.w; root.add(box(1, 0.36, d.w * 2 + 0.1, dark, 0.5, WALL - 0.18, d.y, 0.04)); } seg(from, hy + 0.1);
  for (let y = -hy + 0.3; y < hy; y += 0.72) root.add(box(0.2, 0.26, 0.36, dark, 0.04, WALL + 0.11, y, 0.04));
  for (const s of [-1, 1]) { const t = makeProp("castle"); t.scale.set(1.05, 1.4, 1.05); t.position.set(0.6, 0, s * (hy + (s > 0 ? 0.85 : 0.6))); root.add(t); } const heart = makeProp("heart"); heart.scale.setScalar(1.2); heart.rotation.y = -Math.PI / 2; heart.position.set(3.6, 0.2, 0); root.add(heart, cyl(0.6, 0.7, 0.25, wood("#f0cd96"), 3.6, 0.12, 0));
  const gateBars = group(); { const g = sim.doors[0]; for (let y = -g.w + 0.18; y < g.w; y += 0.34) gateBars.add(box(0.12, 1.4, 0.13, wood("#8a5a34"), 0, 0.7, y, 0.03)); gateBars.add(box(0.15, 0.12, g.w * 2 - 0.1, metal("#8a919c"), 0, 0.45, 0, 0.02), box(0.15, 0.12, g.w * 2 - 0.1, metal("#8a919c"), 0, 1.05, 0, 0.02)); gateBars.position.set(0.35, 1.45, 0); root.add(gateBars); }
  const planks = sim.doors.slice(1).map((d) => { const g = group(); for (let k = 0; k < 4; k++) g.add(box(0.12, 1.34, d.w * 0.48, wood(k % 2 ? "#a9713c" : "#bb8147"), 0, 0.67, (k - 1.5) * d.w * 0.5, 0.03)); g.position.set(0.12, 0, d.y); root.add(g); return { g, d, off: 0 }; });
  for (const c of sim.crates) { const g = group(box(c.hx * 2, 0.85, c.hy * 2, wood("#d99a55"), 0, 0.43, 0, 0.06), box(c.hx * 2 + 0.05, 0.12, c.hy * 2 + 0.05, wood("#b9743a"), 0, 0.72, 0, 0.03), box(c.hx * 2 + 0.05, 0.12, c.hy * 2 + 0.05, wood("#b9743a"), 0, 0.16, 0, 0.03)); g.position.set(c.x, 0, c.y); root.add(g); }
  // each trap: a colored patch on the field and a lever of the same color on the wall
  const traps = sim.levers.map((l) => {
    const c = TINT[l.kind], z = l.zone, w = z.x1 - z.x0, patch = new THREE.Mesh(new THREE.PlaneGeometry(l.kind === "gate" ? 1.4 : w, z.w * 2), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.2, depthWrite: false })); patch.rotation.x = -Math.PI / 2; patch.position.set(l.kind === "gate" ? -0.8 : (z.x0 + z.x1) / 2, 0.025, z.y); root.add(patch);
    const stick = group(cyl(0.05, 0.05, 0.62, metal(), 0, 0.31, 0, 10), ball(0.15, plastic(c), 0, 0.68, 0, 14)), base = box(0.3, 0.16, 0.34, wood("#8a5a34"), 0, 0.08, 0, 0.03), g = group(base, stick); g.position.set(0.82, WALL, l.y); root.add(g); let extra = null;
    if (l.kind === "log") { extra = group(cyl(0.36, 0.36, z.w * 2, wood("#a9713c"), 0, 0.36, 0), cyl(0.3, 0.3, z.w * 2 + 0.03, wood("#f0cd96"), 0, 0.36, 0)); extra.children.forEach((m) => (m.rotation.x = Math.PI / 2)); extra.position.z = z.y; extra.visible = false; }
    if (l.kind === "pit") { extra = box(w, 0.03, z.w * 2, plastic("#1c1626"), (z.x0 + z.x1) / 2, 0.035, z.y, 0.01); extra.visible = false; }
    if (l.kind === "glue") { extra = group(); for (let k = 0; k < 9; k++) { const b = cyl(0.5 + (k % 3) * 0.22, 0.6 + (k % 3) * 0.22, 0.05, plastic("#8ff05a"), z.x0 + ((k * 0.37) % 1) * w, 0.03, z.y + (((k * 0.61) % 1) * 2 - 1) * z.w * 0.85); extra.add(b); } extra.visible = false; }
    if (extra) root.add(extra); return { l, patch, stick, extra };
  });
  for (const p of sim.all) {
    const z = p.team === 0, t = makeToy(z ? "zombie" : "figure", p.color || "#5b6b86", p.hat); t.scale.setScalar(z ? (p.c.id === "brute" ? 1.5 : p.c.id === "runner" ? 1.02 : 1.14) : 1.1); if (z && !p.cpu) t.add(ring(0.42, 0.05, plastic(PALETTE[p.color]), 0, 0.05, 0));
    if (!z) { const bow = group(ring(0.34, 0.035, wood("#8a5a34"), 0, 0, 0, Math.PI), cyl(0.012, 0.012, 0.68, plastic("#ffffff"), 0, 0, 0, 6)); bow.children[0].rotation.set(0, 0, -Math.PI / 2); bow.position.set(0.36, 0.55, 0); bow.scale.setScalar(p.c.id === "longbow" ? 1.35 : 1.05); t.add(bow); t.userData.bow = bow; }
    root.add(t); toys.set(p.id, t); t.userData.hopT = 0; t.userData.in = 0;
  }
  const arrowMesh = () => { const s = cyl(0.028, 0.028, 0.62, wood("#f6e3c2"), 0, 0, 0, 6), h = cyl(0.001, 0.07, 0.16, metal(), 0.36, 0, 0, 6), f = box(0.16, 0.14, 0.02, plastic("#e5322d"), -0.28, 0, 0, 0.005); s.rotation.z = h.rotation.z = -Math.PI / 2; return group(s, h, f); }, flying = new Map(), stuck = [], dir = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0);
  const point = (m, vx, vy, vz) => m.quaternion.setFromUnitVectors(X, dir.set(vx, vz, vy).normalize());
  stage.scatter(len / 2 + 4.5, hy + 1.6); stage.clutter.position.x = -len / 2 + 2; stage.shadowArea(len / 2 + 4);
  return {
    update(dt, events) {
      for (const e of events) {
        const x = e.x ?? 0, z = e.y ?? 0;
        if (e.type === "shot") play("whoosh"); if (e.type === "lever") play("knock", 0.8); if (e.type === "hop") { toys.get(e.id).userData.hopT = 0.3; play("pop"); }
        if (e.type === "stick") { const m = arrowMesh(); m.position.set(e.x, Math.max(0.12, e.z), e.y); point(m, e.vx, e.vy, e.vz); root.add(m); stuck.push({ m, t: 2.5 }); play("tick"); if (stuck.length > 40) root.remove(stuck.shift().m); }
        if (e.type === "hurt") { const p = sim.all.find((q) => q.id === e.id); stage.burst(x, 0.8, z, [PALETTE[p.color] || "#7fae5a", "#ffffff"], 8, 2.5); play("knock", 0.6); }
        if (e.type === "out") { const p = sim.all.find((q) => q.id === e.id); stage.burst(x, 0.6, z, [PALETTE[p.color] || "#5b6b86", "#7fae5a", "#7fae5a"], 18, 3.5, 0.17); play("knock", 1); if (!p.cpu) stage.word("Out!", x, 1.2, z, PALETTE[p.color]); }
        if (e.type === "in") { const p = sim.all.find((q) => q.id === e.id); stage.burst(1.6, 0.8, z, [PALETTE[p.color] || "#9bd873", "#ffd21f", "#ffffff"], 30, 5); stage.word(e.w > 1 ? "In! Two!" : "In!", 1.8, 1.8, z, "#c8ff9e"); stage.shake(0.12); play("join"); }
        if (e.type === "door") { const k = planks.find((q) => q.d.y === e.y); if (k) k.off = 0.01; stage.burst(0.2, 0.8, e.y, ["#a9713c", "#bb8147", "#ffffff"], 34, 5, 0.2); stage.word("Open!", -0.4, 2.2, e.y, "#ffd21f"); stage.shake(0.3); play("boom"); }
        if (e.type === "broken") { stage.burst(0.2, 1, 0, ["#8a5a34", "#8a919c", "#ffd21f"], 50, 6, 0.2); stage.shake(0.4); play("boom"); } if (e.type === "trap") { stage.shake(0.14); play(e.kind === "log" ? "boom" : "knock", 1); } if (e.type === "shove") { stage.burst(-0.6, 0.7, z, ["#ffffff", "#8fc4ff"], 14, 3.5); play("whoosh"); } if (e.type === "fell") play("fall"); if (e.type === "whistle") play(e.side ? "whistle" : "win");
      }
      const broken = sim.broken(), shut = !sim.open(sim.doors[0]); gateBars.visible = !broken; gateBars.position.y += ((shut ? 0.02 : 1.45) - gateBars.position.y) * Math.min(1, dt * (shut ? 22 : 4));
      for (const k of planks) if (k.off > 0 && k.off < 1) { k.off = Math.min(1, k.off + dt * 2.2); k.g.rotation.z = -k.off * 1.5; k.g.position.x = 0.12 + k.off * 0.6; k.g.visible = k.off < 1; }
      for (const { l, patch, stick, extra } of traps) { const ready = l.cd <= 0 && !(l.kind === "gate" && broken), live = l.live > 0; patch.material.opacity = live ? 0.4 : ready ? 0.2 + 0.07 * Math.sin(sim.t * 4) : 0.045; stick.rotation.z += ((ready ? 0.5 : -0.75) - stick.rotation.z) * Math.min(1, dt * 12); stick.children[1].scale.setScalar(ready ? 1.15 : 0.75); if (extra) { extra.visible = live; if (l.kind === "log" && live) { extra.position.x = l.x; extra.rotation.z += dt * 17; extra.children.forEach((m) => m.rotation.x = Math.PI / 2); } } }
      for (const p of sim.all) {
        const t = toys.get(p.id), u = t.userData, { tilt } = u.parts;
        if (p.team) { t.position.set(0.45, WALL, p.y); const tt = p.target && p.target.wait <= 0 ? Math.atan2(p.target.y - p.y, p.target.x - 0.45) : Math.PI; t.rotation.y = p.pull > 0 || p.hold > 0.1 ? 0 : -tt; u.bow.position.x = 0.36 - (p.draw > 0 ? 0.1 * (1 - p.draw / p.drawFull) : 0); tilt.rotation.z = p.draw > 0 ? 0.12 : 0; tilt.position.y = Math.abs(Math.sin(sim.t * 10 + p.i)) * Math.min(0.1, Math.abs(p.vy) * 0.03); liveHat(t, dt); stage.place(stage.tag(p), 0.45, WALL + 1.75, p.y); continue; }
        const up = p.wait <= 0 || (p.x > 1.1 && p.wait > 0.9); t.visible = up; if (!p.cpu) stage.tag(p).style.visibility = up ? "" : "hidden"; if (!up) continue;
        u.hopT = Math.max(0, u.hopT - dt); t.position.set(p.x + (p.wait > 0 ? (1.6 - p.wait) * 1.6 : 0), Math.sin((u.hopT / 0.3) * Math.PI) * 0.55 + (p.wait > 0 ? Math.abs(Math.sin(sim.t * 12)) * 0.4 : 0), p.y); t.rotation.y = -p.a; const run = Math.hypot(p.vx, p.vy); tilt.rotation.x = Math.sin(sim.t * 7 + p.i) * Math.min(0.16, run * 0.07); tilt.rotation.z += ((p.stun > 0 ? 0.7 : -0.1) - tilt.rotation.z) * 0.3; liveHat(t, dt); if (!p.cpu) stage.place(stage.tag(p), t.position.x, t.position.y + (p.c.id === "brute" ? 2.3 : 1.85), p.y);
      }
      const ids = new Set(); for (const a of sim.arrows) { ids.add(a.id); let m = flying.get(a.id); if (!m) { m = arrowMesh(); root.add(m); flying.set(a.id, m); } m.position.set(a.x, a.z, a.y); point(m, a.vx, a.vy, a.vz); } for (const [id, m] of flying) if (!ids.has(id)) { root.remove(m); flying.delete(id); }
      for (let k = stuck.length - 1; k >= 0; k--) if ((stuck[k].t -= dt) < 0) { root.remove(stuck[k].m); stuck.splice(k, 1); }
      heart.position.y = 0.3 + Math.sin(sim.t * 2) * 0.06; stage.frame(sim.demo ? [{ x: -9.5, z: -3.4 }, { x: 3.6, z: -3.4 }, { x: -9.5, z: 3.4 }, { x: 3.6, z: 3.4 }, { x: 0, y: 3.4, z: -3.4 }] : [{ x: -len, z: -hy }, { x: 4.2, z: -hy }, { x: -len, z: hy }, { x: 4.2, z: hy }], { pad: 0.5, pitch: 0.84, min: 12 });
    },
  };
}
