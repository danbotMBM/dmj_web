import * as THREE from "three";
import { makeToy } from "../kit/toys.js";
import { wood, felt, plastic, metal, glow } from "../kit/materials.js";
import { box, ball, cyl, ring, group, turned } from "../kit/shapes.js";
import { PALETTE } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";

export function createView(stage, sim) {
  const root = stage.root, T = sim.track, { hw, L } = T, toys = new Map(), at = (s, u, h) => T.at(s, u, h);
  /** A solid bar that follows the track: s0..s1 long, u0..u1 wide, h0..h1 tall. */
  const bar = (s0, s1, ua, ub, h0, h1, mat) => {
    const u0 = Math.min(ua, ub), u1 = Math.max(ua, ub);
    const n = Math.max(1, Math.ceil((s1 - s0) / 0.45)), pos = [], uv = [], quad = (a, b, c, d, w) => { for (const [p, x, y] of [[a, 0, 0], [b, 1, 0], [c, 1, w], [a, 0, 0], [c, 1, w], [d, 0, w]]) { pos.push(p.x, p.y, p.z); uv.push(x * 0.5, y); } }, ringAt = (s) => [at(s, u0, h1), at(s, u1, h1), at(s, u1, h0), at(s, u0, h0)];
    let a = ringAt(s0); quad(a[1], a[0], a[3], a[2], 0.2); for (let k = 1; k <= n; k++) { const b = ringAt(s0 + ((s1 - s0) * k) / n); for (let e = 0; e < 4; e++) { const f = (e + 1) % 4; quad(a[e], a[f], b[f], b[e], Math.abs(u1 - u0) / 2); } a = b; } quad(a[0], a[1], a[2], a[3], 0.2);
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; root.add(m); return m;
  };
  const two = (m) => { const k = m.clone(); k.side = THREE.DoubleSide; return k; }, floor = wood("#e8bd80"), railA = wood("#d0564a"), railB = wood("#3b7dd8"), bridge = wood("#f6dfb4"), fast = plastic("#ffd45c"), slow = felt("#8cab8f");
  // pieces of s that a list of cuts leaves over
  const keep = (from, to, cuts) => { let parts = [[from, to]]; for (const [a, b] of cuts) parts = parts.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]].filter(([p, q]) => q - p > 0.02))); return parts; };
  const gaps = sim.hazards.filter((h) => h.type === "gap"), gapCuts = gaps.map((h) => [h.s0, h.s1]);
  for (const [a, b] of keep(0, L, gapCuts)) bar(a, b, -hw, hw, -0.22, 0, floor);
  for (const s of [-1, 1]) { const cuts = [...gapCuts, ...sim.open.filter((o) => o.side === s).map((o) => [o.s0, o.s1])]; keep(0, L, cuts).forEach(([a, b], i) => bar(a, b, s * hw, s * (hw + 0.2), -0.22, 0.42, i % 2 === (s > 0 ? 0 : 1) ? railA : railB)); for (const o of sim.open.filter((q) => q.side === s)) bar(o.s0, o.s1, s * (hw - 0.14), s * hw, 0, 0.015, plastic("#e5322d")); }
  for (const h of gaps) { if (h.bridge) bar(h.s0 - 0.25, h.s1 + 0.25, h.bridge.u - h.bridge.w, h.bridge.u + h.bridge.w, -0.14, 0.02, bridge); for (const s of [h.s0 - 0.28, h.s1]) bar(s, s + 0.28, -hw, hw, 0, 0.012, plastic(h.last ? "#e5322d" : "#ffffff")); }
  for (const h of sim.hazards.filter((k) => k.type === "fork")) { bar(h.s0, h.s1, -0.09, 0.09, 0, 0.5, railB); const lane = (f, m) => bar(h.s0, h.s1, Math.min(f * 0.1, f * (hw - 0.02)), Math.max(f * 0.1, f * (hw - 0.02)), 0, 0.01, m); lane(h.fast, fast); lane(-h.fast, slow); }
  const flat = (o, s, u, h = 0) => { const p = at(s, u, h); o.position.set(p.x, p.y, p.z); o.rotation.set(0, -p.a, -0.075); root.add(o); return o; }; // the track drops 0.075 for every 1 forward
  for (const g of sim.pegs) flat(turned([[0.01, 0], [g.r, 0], [g.r * 0.8, 0.5], [g.r * 1.15, 0.62], [0.01, 0.85]], plastic(["#7cc6a4", "#f2cc5b", "#b58ae0", "#ff9d7a"][Math.round(g.s * 3) % 4])), g.s, g.u); for (const h of sim.holes) flat(group(cyl(h.r, h.r, 0.02, plastic("#17302f"), 0, 0.012, 0), ring(h.r, 0.05, plastic("#e5322d"), 0, 0.03, 0)), h.s, h.u);
  for (const p of sim.pads) { const g = group(box(1.1, 0.04, 1, plastic("#31cdf0"), 0, 0.02, 0, 0.02)); for (const x of [-0.25, 0.15]) for (const z of [-1, 1]) { const b = box(0.42, 0.03, 0.12, plastic("#ffffff"), x, 0.05, z * 0.14, 0.01); b.rotation.y = z * 0.75; g.add(b); } flat(g, p.s, p.u); }
  const spin = sim.spinners.map((w) => { const hub = group(cyl(0.26, 0.32, 0.4, plastic("#8a3fe8"), 0, 0.2, 0)), arm = group(box(w.len * 2, 0.2, 0.2, plastic("#ffd21f"), 0, 0.36, 0, 0.08), box(0.3, 0.23, 0.23, plastic("#e5322d"), w.len - 0.12, 0.36, 0, 0.08), box(0.3, 0.23, 0.23, plastic("#e5322d"), -w.len + 0.12, 0.36, 0, 0.08)); hub.add(arm); flat(hub, w.s, w.u); return { w, arm }; });
  for (let s = 2, k = 0; s < L; s += 7.5, k++) { if (gaps.some((h) => s > h.s0 - 0.5 && s < h.s1 + 0.5)) continue; const p = at(s, 0, -0.22), h = p.y + 2.6; root.add(cyl(0.2, 0.26, h, wood(["#d0564a", "#3b7dd8", "#f2cc5b", "#58a65c"][k % 4]), p.x, p.y - h / 2, p.z, 14)); }
  // the cup everyone is racing for: a wide bowl just past the end
  const end = at(L, 0, 0), dir = Math.cos(end.a), R = 1.25 + 0.16 * sim.n, cup = new THREE.Vector3(end.x + dir * (R + 0.5), end.y - 0.7, end.z); if (!sim.demo) { const c = turned([[0.01, 0.1], [R * 0.8, 0.1], [R, 0.95], [R + 0.16, 0.95], [R * 0.9, -0.1], [0.01, -0.1]], plastic("#ffc22e")); c.position.copy(cup); c.material = two(c.material); root.add(c, cyl(0.5, 0.9, cup.y + 2.5, wood("#a9713c"), cup.x, (cup.y - 2.6) / 2, cup.z)); }
  for (const p of sim.players) { const t = makeToy("marble", p.color, p.hat); root.add(t); toys.set(p.id, t); t.userData.r = { x: 0, y: 0, z: 0 }; }
  const q = new THREE.Quaternion(), ax = new THREE.Vector3(), find = (id) => sim.players.find((p) => p.id === id); let cam = 0;
  stage.scatter(T.RL / 2 + T.R + 3, ((T.rows - 1) * T.gapZ) / 2 + hw + 2.5); stage.shadowArea(19);
  return {
    update(dt, events) {
      for (const e of events) {
        const p = e.id && find(e.id), o = p && toys.get(p.id).position;
        if (e.type === "jump") play("pop"); if (e.type === "land") play("knock", 0.3); if (e.type === "peg" || e.type === "rail") play("knock", 0.25); if (e.type === "knock") play("knock", Math.min(1, e.v / 5));
        if (e.type === "boost") { stage.burst(o.x, o.y + 0.3, o.z, ["#31cdf0", "#ffffff"], 12, 3, 0.11); play("whoosh"); } if (e.type === "lunge") play("whoosh"); if (e.type === "bump") { stage.word("Bump!", o.x, o.y + 1.2, o.z, PALETTE[p.color]); stage.burst(o.x, o.y + 0.5, o.z, ["#ffffff", PALETTE[p.color]], 12, 3); play("knock", 1); }
        if (e.type === "spin") { stage.burst(o.x, o.y + 0.5, o.z, ["#ffd21f", "#ffffff"], 12, 3.2); play("knock", 0.9); stage.shake(0.06); } if (e.type === "fall") { stage.word("Off!", o.x, o.y + 1, o.z, PALETTE[p.color]); play("fall"); } if (e.type === "tip") { stage.shake(0.35); play("warn"); }
        if (e.type === "finish") { stage.burst(cup.x, cup.y + 1.2, cup.z, [PALETTE[p.color], "#ffd21f", "#ffffff"], e.place === 1 ? 90 : 34, e.place === 1 ? 8 : 5, 0.18); play(e.place === 1 ? "win" : "join"); } if (e.type === "whistle") play("whistle");
      }
      for (const { w, arm } of spin) arm.rotation.y = -w.a;
      const live = [], k = 1 - Math.exp(-dt * 8);
      for (const p of sim.players) {
        const t = toys.get(p.id), { ball: b, top } = t.userData.parts, tag = stage.tag(p); let x, y, z, yaw;
        if (p.done !== null) { const i = sim.finished.indexOf(p), n = sim.finished.length, a = i * 2.4, r = i ? Math.min(R * 0.72, 0.62 * Math.sqrt(i)) : 0; x = cup.x + Math.cos(a) * r; z = cup.z + Math.sin(a) * r; y = cup.y + 0.15 + (i > 6 ? 0.5 : 0); const f = Math.min(1, (sim.t - p.done) * 2.4); if (f < 1) { const e = at(L, p.u, 0); x = e.x + (x - e.x) * f; z = e.z + (z - e.z) * f; y = e.y + (y - e.y) * f + Math.sin(f * Math.PI) * 0.6; } yaw = 0; }
        else { const w = sim.world(p); x = w.x; y = w.y; z = w.z; yaw = w.a; live.push(p); }
        const o = t.position, dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz); if (d > 1e-4 && d < 1.5) b.quaternion.premultiply(q.setFromAxisAngle(ax.set(dz / d, 0, -dx / d), d / 0.5)); o.set(x, y, z); top.rotation.y = -yaw; top.rotation.z = Math.max(-0.3, Math.min(0.3, -p.vu * 0.05)); t.visible = !(p.safe > 0 && p.done === null && Math.sin(sim.t * 30) < -0.4) && !(p.down > 0 && p.h < -2.4); liveHat(t, dt); tag.style.visibility = p.down > 0 ? "hidden" : ""; stage.place(tag, x, y + 1.75, z);
      }
      // follow the pack: the leaders and whoever is close enough to matter
      if (sim.demo) { const m = at(15, 0, 0); stage.frame([{ x: -9, y: m.y - 0.5, z: m.z - hw }, { x: 9, y: m.y + 1.5, z: m.z + hw }], { pad: 0.9, pitch: 0.82, min: 12 }); return; }
      const lead = live.length ? Math.max(...live.map((p) => p.s)) : L; cam += (lead - cam) * k; const pts = []; for (const p of live) if (p.s > lead - 48) { const w = sim.world({ s: p.s, u: 0, h: 0 }); pts.push({ x: w.x, y: w.y + 1, z: w.z }); } for (const s of [cam + 5, cam - 4]) { const w = at(Math.max(0, Math.min(L, s)), 0, 0); pts.push({ x: w.x, y: w.y, z: w.z - hw }, { x: w.x, y: w.y, z: w.z + hw }); } if (lead > L - 16 || !live.length) pts.push({ x: cup.x + dir * R, y: cup.y + 1, z: cup.z }, { x: cup.x, y: cup.y, z: cup.z + R });
      stage.frame(pts, { pad: 1.6, pitch: 0.86, min: 19 });
    },
  };
}
