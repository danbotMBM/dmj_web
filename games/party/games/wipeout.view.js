import * as THREE from "three";
import { makeToy, makeProp } from "../kit/toys.js";
import { wood, felt, plastic, metal } from "../kit/materials.js";
import { box, cyl, group, ball, ring } from "../kit/shapes.js";
import { PALETTE } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";

const FOAM = ["#ff6f91", "#ffc93c", "#6bd66b", "#b48cff", "#ff9f43", "#ffb3c7"], WATER = -0.62, WORDS = { sweeper: "Swept!", ball: "Boing!", punch: "Punch!", log: "Trip!", hammer: "Bonk!" };

export function createView(stage, sim) {
  const root = stage.root, H = sim.H, L = sim.L, ox = -L / 2, toys = new Map(), said = new Map(), find = (id) => sim.all.find((p) => p.id === id), live = [];
  const W = new THREE.MeshPhysicalMaterial({ color: "#46b9ea", roughness: 0.15, clearcoat: 1, transparent: true, opacity: 0.88 }), course = new THREE.Group(); course.position.x = ox; root.add(course);
  // the paddling pool: a blue tub with a striped rim, standing on the table
  const PW = L + 9, PD = 2 * H + 7, water = new THREE.Mesh(new THREE.PlaneGeometry(PW, PD, 48, 16), W); water.rotation.x = -Math.PI / 2; water.position.y = WATER; root.add(water); const wp = water.geometry.attributes.position, lap = (t) => { for (let i = 0; i < wp.count; i++) wp.setZ(i, 0.04 * Math.sin(wp.getX(i) * 1.3 + t * 1.8) + 0.03 * Math.sin(wp.getY(i) * 2.2 - t * 1.4)); wp.needsUpdate = true; };
  root.add(box(PW + 0.6, 0.3, PD + 0.6, plastic("#2f8fcf"), 0, -2.45, 0, 0.1)); for (const s of [-1, 1]) { root.add(box(PW + 0.6, 2.3, 0.4, plastic("#2f8fcf"), 0, -1.45, s * (PD / 2 + 0.1), 0.15), box(0.4, 2.3, PD + 0.6, plastic("#2f8fcf"), s * (PW / 2 + 0.1), -1.45, 0, 0.15)); for (let k = 0; k < 14; k++) root.add(cyl(0.32, 0.32, PW / 14 - 0.05, plastic(k % 2 ? "#ffffff" : "#ff5a5a"), -PW / 2 + (k + 0.5) * (PW / 14), -0.2, s * (PD / 2 + 0.1), 14).rotateZ(Math.PI / 2)); }
  const pad = (x0, x1, c, y = 0, w = 2 * H) => { if (x1 - x0 < 0.05) return; course.add(box(x1 - x0, 0.32, w, felt(c), (x0 + x1) / 2, -0.16, y, 0.08)); for (const px of [x0 + 0.3, x1 - 0.3]) for (const s of [-1, 1]) course.add(cyl(0.09, 0.09, 0.7, wood("#e2b67e"), px, -0.5, y + s * (w / 2 - 0.25), 8)); };
  // run-up, start line, the gaps between obstacles, the finish arch
  pad(-2.4, sim.mods[0].x0, "#f2f2f2"); course.add(box(0.12, 0.02, 2 * H, plastic("#ffffff"), 0.95, 0.01, 0, 0.01)); sim.mods.forEach((m, k) => pad(m.x1, sim.mods[k + 1]?.x0 ?? L + 2.2, k % 2 ? "#f2f2f2" : "#ffe9b8")); const arch = group(); for (const s of [-1, 1]) arch.add(cyl(0.16, 0.16, 2.6, plastic("#ffd21f"), 0, 1.3, s * (H + 0.25), 14)); arch.add(box(0.3, 0.42, 2 * H + 0.8, plastic("#e5322d"), 0, 2.6, 0, 0.12)); for (let k = 0; k < 8; k++) arch.add(box(0.06, 0.02, (2 * H) / 8, plastic(k % 2 ? "#17233a" : "#ffffff"), 0, 0.012, -H + ((k + 0.5) * 2 * H) / 8, 0.005)); arch.position.x = L - 0.3; course.add(arch);
  sim.mods.forEach((m, k) => { const c = FOAM[k % FOAM.length], o = { m }; live.push(o);
    if (m.kind === "sweeper") { pad(m.x0, m.x1, c); course.add(cyl(m.R + 0.25, m.R + 0.25, 0.06, felt("#fff3d6"), m.cx, 0.02, 0, 40), cyl(0.42, 0.5, 0.9, plastic("#8a3fe8"), m.cx, 0.45, 0)); o.arm = group(box(m.R * 2, 0.22, 0.22, plastic("#ffd21f"), 0, 0.5, 0, 0.1), ...[-1, 1].map((s) => box(0.3, 0.36, 0.36, plastic("#e5322d"), s * (m.R - 0.1), 0.5, 0, 0.12))); o.arm.position.set(m.cx, 0, 0); course.add(o.arm); }
    if (m.kind === "balls") { pad(m.x0, m.x1, c); o.b = m.bs.map((b) => { const g = group(ball(b.r, plastic(["#e5322d", "#ff9f43"][b.x % 2 > 1 ? 1 : 0]), 0, b.r, 0, 32)); course.add(g); return g; }); for (const s of [-1, 1]) course.add(box(m.x1 - m.x0, 0.12, 0.12, plastic("#ffffff"), (m.x0 + m.x1) / 2, 0.06, s * (H - 0.05), 0.05)); }
    if (m.kind === "punch") { pad(m.x0, m.x1, c); o.p = m.ws.map((w) => { course.add(box(1.1, 1.4, 0.5, wood("#58a6d6"), w.x, 0.7, w.s * (H + 0.35), 0.06)); const face = box(0.9, 1.1, 0.24, plastic("#ff5a5a"), 0, 0.6, 0, 0.1), rod = cyl(0.08, 0.08, 1, metal(), 0, 0.6, 0, 12); rod.rotation.x = Math.PI / 2; course.add(face, rod); return { face, rod, w }; }); }
    if (m.kind === "log") { pad(m.x0, m.x1, c); const lg = cyl(0.3, 0.3, 2 * H + 0.3, plastic("#a9713c"), 0, 0, 0, 20); lg.rotation.x = Math.PI / 2; o.log = group(lg, ...[-0.5, 0, 0.5].map((f) => { const r = ring(0.31, 0.04, plastic("#ffd21f"), 0, 0, f * 2 * H); r.rotation.set(0, 0, 0); return r; })); o.log.position.y = 0.3; course.add(o.log); }
    if (m.kind === "steps") { o.s = m.rows.map((r) => [0, 1].map((i) => { const st = box(1.2, 0.3, H - 0.08, felt(i ? c : "#fff3d6"), r.x + 0.6, -0.15, (i ? 1 : -1) * H / 2, 0.08); course.add(st); return st; })); for (let k = 0; k < 4; k++) course.add(box(0.25, 0.28, 2 * H, felt("#fff3d6"), m.rows[k].x + 1.325, -0.16, 0, 0.05)); course.add(box(0.3, 0.28, 2 * H, felt("#fff3d6"), m.x0 + 0.15, -0.16, 0, 0.05), box(m.x1 - m.rows[4].x - 1.2, 0.28, 2 * H, felt("#fff3d6"), (m.rows[4].x + 1.2 + m.x1) / 2, -0.16, 0, 0.05)); }
    if (m.kind === "doors") { pad(m.x0, m.x1, c); o.d = m.ds.map((d) => { const g = group(box(0.3, 1.25, m.dw - 0.12, wood(FOAM[(d.k + 2) % FOAM.length]), 0, 0.64, 0, 0.06)); g.position.set(m.wx, 0, d.y); course.add(g); return { g, d }; }); for (let k = 0; k <= m.ds.length; k++) course.add(box(0.24, 1.5, 0.1, plastic("#5ec8f2"), m.wx, 0.75, -H + k * m.dw, 0.03)); course.add(box(0.2, 0.14, 2 * H + 0.1, plastic("#ffffff"), m.wx, 1.52, 0, 0.05)); }
    if (m.kind === "hammers") { pad(m.x0, m.x1, c); const R = m.A + 0.5, top = R + 0.5; o.R = R; o.h = m.hs.map((h) => { for (const s of [-1, 1]) course.add(cyl(0.1, 0.1, top - WATER, wood("#ffe0a8"), h.x, (top + WATER) / 2, s * (m.A + 0.6), 10)); const bar = cyl(0.09, 0.09, 2 * m.A + 1.3, wood("#ffe0a8"), h.x, top, 0, 10); bar.rotation.x = Math.PI / 2; course.add(bar); const head = cyl(0.36, 0.36, 0.9, plastic("#ff5a5a"), 0, -R, 0, 20), stick = cyl(0.05, 0.05, R, metal(), 0, -R / 2, 0, 8), arm = group(stick, head); head.rotation.z = Math.PI / 2; arm.position.set(h.x, top, 0); course.add(arm); return { arm, h }; }); }
    if (m.kind === "plank") { pad(m.x0, m.g0, c); pad(m.g1, m.x1, c); for (const s of [-1, 1]) course.add(box(m.g1 - m.g0 + 0.3, 0.14, 0.6, wood("#e2b67e"), (m.g0 + m.g1) / 2, -0.07, s * m.py, 0.03)); const sp = makeProp("ramp"); sp.scale.set(0.55, 0.6, 0.95); sp.position.set(m.spring, 0, 0); course.add(sp); }
  });
  const flood = box(1, 0.2, 2 * H + 1.6, W, 0, 0, 0, 0.05); flood.visible = false; course.add(flood);
  for (const p of sim.all) { const t = makeToy("figure", p.color, p.hat); t.scale.setScalar(0.7); if (p.cls === "sturdy") t.scale.setScalar(0.8); course.add(t); toys.set(p.id, t); }
  stage.scatter(L / 2 + 6, H + 5); stage.shadowArea(Math.min(26, L / 2 + 4));
  return {
    update(dt, events) {
      for (const e of events) {
        const X = (e.x ?? 0) + ox, Z = e.y ?? 0;
        if (e.type === "hit") { stage.burst(X, 0.6, Z, ["#ffffff", "#ffd21f"], e.what === "door" ? 6 : 12, 3.5); const w = WORDS[e.what]; if (w && !(said.get(e.id) > sim.t - 2.5) && !(said.get("any") > sim.t - 0.35)) { said.set(e.id, sim.t); said.set("any", sim.t); stage.word(w, X, 1.5, Z); } play("knock", e.what === "door" ? 0.5 : 0.9); }
        if (e.type === "splash") { stage.burst(X, WATER + 0.1, Z, ["#ffffff", "#9fe0ff", "#46b9ea"], 30, 4.5, 0.15); stage.word("Splash!", X, 1.2, Z, "#cdefff"); play("fall"); }
        if (e.type === "save") { stage.word("Saved!", X, 1.6, Z, "#ffd21f"); play("pop"); } if (e.type === "fake") { stage.word("Fake!", X, 1.8, Z, "#ffb0b0"); play("knock", 1); } if (e.type === "open") { stage.burst(X, 0.8, Z, ["#ffe0a8"], 14, 3); play("pop"); }
        if (e.type === "spring") play("whoosh"); if (e.type === "land") { stage.burst(X, 0.1, Z, ["#ffffff"], 8, 2); play("knock", 0.6); } if (e.type === "hop") play("click"); if (e.type === "shove") { stage.burst(X, 0.6, Z, ["#ffffff"], 9, 3); play("knock", 0.7); }
        if (e.type === "finish_line") { stage.burst(X, 1.4, Z, Object.values(PALETTE), 60, 6); play("win"); } if (e.type === "washed") { stage.burst(X, 0.3, Z, ["#9fe0ff", "#ffffff"], 30, 4); play("fall"); } if (e.type === "rise") { play("warn"); stage.shake(0.2); }
      }
      const t = sim.t; lap(t);
      for (const o of live) { const m = o.m;
        if (o.arm) o.arm.rotation.y = -(m.w * t + m.ph);
        if (o.b) m.bs.forEach((b, k) => { const y = m.yb(b, t); o.b[k].position.set(b.x, 0, y); o.b[k].children[0].rotation.x = -y / b.r; });
        if (o.p) for (const q of o.p) { const r = m.reach(q.w, t), face = H - r; q.face.position.set(q.w.x, 0, q.w.s * (face + 0.12)); q.rod.scale.y = Math.max(0.05, r + 0.25); q.rod.position.set(q.w.x, 0.6, q.w.s * (face + (r + 0.25) / 2)); }
        if (o.log) { o.log.position.x = m.xb(t); o.log.rotation.z = -m.xb(t) / 0.3; }
        if (o.s) m.rows.forEach((r, k) => [0, 1].forEach((i) => { const st = o.s[k][i], down = m.sunk(r, i, t), soon = !down && m.sunk(r, i, t + 0.5); st.position.y += ((down ? -0.75 : -0.15) - st.position.y) * Math.min(1, dt * 9); st.rotation.x = soon ? Math.sin(t * 40) * 0.04 : 0; }));
        if (o.d) for (const q of o.d) { if (q.d.seen && q.d.real) q.g.rotation.z += (-1.45 - q.g.rotation.z) * Math.min(1, dt * 8); if (q.d.seen && !q.d.real && !q.red) { q.red = true; q.g.children[0].material = plastic("#5b2b2b"); } }
        if (o.h) for (const q of o.h) q.arm.rotation.x = Math.asin(Math.max(-1, Math.min(1, m.yh(q.h, t) / o.R)));
      }
      flood.visible = sim.flood > -50; if (flood.visible) { const x1 = Math.max(-2.5, sim.flood); flood.scale.x = x1 + 2.6; flood.position.set((x1 - 2.6) / 2, 0.08, 0); }
      const racing = []; for (const p of sim.all) {
        const o = toys.get(p.id), { tilt } = o.userData.parts, tag = stage.tag(p); let x = p.x, y = p.z || 0, z = p.y, show = !p.out;
        if (p.fall > 0) { const k = Math.min(1, (1.8 - p.fall) / 0.45); x = p.fx; z = p.fy; y = -k * k * 1.2 + Math.sin(k * Math.PI) * 0.4; show = k < 1; }
        o.visible = show; tag.style.visibility = show ? "" : "hidden"; o.position.set(x, y, z); const run = Math.hypot(p.vx, p.vy), want = p.fly ? 0 : run > 0.3 ? -Math.atan2(p.vy, p.vx) : o.rotation.y; o.rotation.y += Math.atan2(Math.sin(want - o.rotation.y), Math.cos(want - o.rotation.y)) * 0.2;
        tilt.rotation.z += ((p.stun > 0 ? 1.2 : p.fall > 0 ? 2 : -run * 0.05) - tilt.rotation.z) * 0.3; tilt.position.y = p.stun > 0 ? 0.1 : Math.abs(Math.sin(t * 13 + p.i)) * Math.min(0.12, run * 0.04); liveHat(o, dt); stage.place(tag, x + ox, y + 1.45, z);
        if (!p.out && p.finish === null) racing.push(p.fall > 0 ? p.cp : x);
      }
      let lo = racing.length ? Math.min(...racing) : L - 4, hi = racing.length ? Math.max(...racing) : L; if (sim.demo) { lo = sim.mods[0].x0 - 2; hi = sim.mods[0].x1 + 0.5; } else { if (hi - lo > 15) lo = hi - 15; hi = Math.min(L + 1, hi + 2.5); lo = Math.max(-1.5, lo - 1); }
      stage.frame([{ x: lo + ox, z: -H - 0.4 }, { x: hi + ox, z: -H - 0.4 }, { x: lo + ox, z: H + 0.4 }, { x: hi + ox, z: H + 0.4 }, { x: (lo + hi) / 2 + ox, y: 1.4, z: 0 }], { pad: 0.6, pitch: 0.82, min: 9 });
    },
  };
}
