import * as THREE from "three";
import { makeToy } from "../kit/toys.js";
import { wood, plastic, canvasTex } from "../kit/materials.js";
import { box, boxGeo, group } from "../kit/shapes.js";
import { PALETTE } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";

const HIGH = 0.62;
export function createView(stage, sim) {
  const root = stage.root, { W, H } = sim, X = (x) => x + 0.5 - W / 2, Z = (y) => y + 0.5 - H / 2, toys = new Map(), m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const tex = canvasTex(1024, Math.round((1024 * H) / W), (g, w, h) => { const c = w / W; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { g.fillStyle = (x + y) % 2 ? "#6f8892" : "#67808a"; g.fillRect(x * c, y * c, c + 1, c + 1); } });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 })); floor.rotation.x = -Math.PI / 2; floor.position.y = 0.01; floor.receiveShadow = true;
  root.add(floor, box(W + 1.3, 0.9, H + 1.3, wood("#a9713c"), 0, -0.46, 0, 0.12)); for (const k of [-1, 1]) root.add(box(W + 1.1, 0.7, 0.5, wood("#d8914a"), 0, 0.25, k * (H / 2 + 0.27), 0.08), box(0.5, 0.7, H, wood("#d8914a"), k * (W / 2 + 0.27), 0.25, 0, 0.08));
  const cap = W * H, unit = boxGeo(1, 1, 1, 0.001);
  for (const p of sim.players) {
    const t = makeToy("bike", p.color, p.hat); t.scale.setScalar(sim.n > 5 ? 1.6 : 1.35); root.add(t); const mat = plastic(PALETTE[p.color]).clone(), ribbon = new THREE.InstancedMesh(unit, mat, cap); ribbon.castShadow = ribbon.receiveShadow = true; ribbon.frustumCulled = false; ribbon.count = 0; root.add(ribbon); const live = box(1, HIGH, 0.2, mat, 0, HIGH / 2, 0, 0.001); root.add(live); toys.set(p.id, { t, ribbon, live, drawn: 0, n: 0, segs: [], fade: 1, round: 0, yaw: 0, pop: 0 });
  }
  const warn = group(); for (let k = 0; k < 4; k++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: "#ff3b2e", transparent: true, opacity: 0.4, depthWrite: false })); p.rotation.x = -Math.PI / 2; p.position.y = 0.03; warn.add(p); } root.add(warn);
  const sides = (r, put) => { const w = W - 2 * r, h = H - 2 * r; put(0, 0, -h / 2 + 0.5, w, 1); put(1, 0, h / 2 - 0.5, w, 1); put(2, -w / 2 + 0.5, 0, 1, h - 2); put(3, w / 2 - 0.5, 0, 1, h - 2); }; let walls = []; const pal = ["#e76f51", "#5fa8d3", "#f2cc5b", "#8cc063", "#b58ae0"];
  const addSeg = (o, ax, ay, bx, by) => { const len = Math.abs(bx - ax) + Math.abs(by - ay); m4.compose(v.set((X(ax) + X(bx)) / 2, HIGH / 2, (Z(ay) + Z(by)) / 2), q0, s.set(ax === bx ? 0.2 : len + 0.2, HIGH, ay === by ? 0.2 : len + 0.2)); o.segs.push([ax, ay, bx, by]); o.ribbon.setMatrixAt(o.n++, m4); o.ribbon.count = o.n; o.ribbon.instanceMatrix.needsUpdate = true; };
  const hideAt = (o, x, y) => { o.segs.forEach(([ax, ay, bx, by], i) => { if ((ax === x && ay === y) || (bx === x && by === y)) { const far = ax === x && ay === y ? [bx, by] : [ax, ay]; m4.compose(v.set(X(far[0]) + (X(x) - X(far[0])) * 0.22, HIGH / 2, Z(far[1]) + (Z(y) - Z(far[1])) * 0.22), q0, s.set(ax === bx ? 0.2 : 0.5, HIGH, ay === by ? 0.2 : 0.5)); o.ribbon.setMatrixAt(i, m4); } }); o.ribbon.instanceMatrix.needsUpdate = true; };
  stage.scatter(W / 2 + 2.5, H / 2 + 2); stage.shadowArea(W / 2 + 3);
  return {
    update(dt, events) {
      for (const e of events) {
        const x = X(e.x ?? 0), z = Z(e.y ?? 0);
        if (e.type === "round") { for (const w of walls) root.remove(w); walls = []; }
        if (e.type === "crash") { const p = sim.players.find((q) => q.id === e.id); stage.burst(x, 0.5, z, [PALETTE[p.color], "#2c3038", "#ffffff"], 34, 5, 0.19); stage.word("Out!", x, 1.3, z, PALETTE[p.color]); stage.shake(0.25); play("boom"); }
        if (e.type === "boost") { stage.word("Boost!", x, 1.3, z, "#ffd21f"); play("whoosh"); } if (e.type === "jump") { stage.word("Hop!", x, 1.5, z, "#ffffff"); play("pop"); } if (e.type === "bar") { for (const [a, b] of e.cells) stage.burst(X(a), 0.3, Z(b), ["#ffffff"], 3, 2, 0.09); stage.word("Wall!", x, 1.2, z, "#ffffff"); play("knock", 0.9); }
        if (e.type === "cut") { stage.burst(x, 0.4, z, ["#ffffff", "#ffd21f"], 16, 3.5); stage.word("Slice!", x, 1.3, z, "#ffffff"); play("card"); }
        if (e.type === "ring") { sides(e.r, (k, cx, cz, w, h) => { const b = box(w, 0.9, h, wood(pal[e.r % 5]), cx, 5, cz, 0.06); b.userData.v = 0; root.add(b); walls.push(b); }); stage.shake(0.2); play("knock", 1); } if (e.type === "warn") play("warn"); if (e.type === "roundwin") { play("win"); const p = sim.players.find((q) => q.id === e.id); if (p) stage.burst(X(p.x), 1, Z(p.y), [PALETTE[p.color], "#ffd21f", "#ffffff"], 50, 6, 0.18); }
      }
      for (const b of walls) if (b.position.y > 0.45) { b.userData.v += 40 * dt; b.position.y = Math.max(0.45, b.position.y - b.userData.v * dt); }
      const next = sim.closes(sim.rings, sim.rings), hot = !sim.demo && next < 2.2 && sim.rt > 0 && sim.endAt === null; warn.visible = hot && Math.sin(sim.t * 16) > -0.2; if (hot) sides(sim.rings, (k, cx, cz, w, h) => { const p = warn.children[k]; p.position.x = cx; p.position.z = cz; p.scale.set(w, Math.max(0.01, h), 1); });
      const pts = [];
      for (const p of sim.players) {
        const o = toys.get(p.id), tag = stage.tag(p); if (o.round !== sim.round) { Object.assign(o, { round: sim.round, drawn: 1, n: 0, segs: [], fade: 1, holes: 0, bars: 0, yaw: (-p.d * Math.PI) / 2 }); o.ribbon.count = 0; o.ribbon.scale.y = 1; o.ribbon.visible = true; }
        while (o.drawn < p.trail.length) { const a = p.trail[o.drawn - 1], b = p.trail[o.drawn]; if (a && b) addSeg(o, a[0], a[1], b[0], b[1]); o.drawn++; }
        for (const bar of (p.bars || []).filter((k) => k.round === sim.round).slice(o.bars)) { o.bars++; const c = bar.cells, horizontal = c.length > 1 ? c.some(([x]) => x !== c[0][0]) : D(p); for (const [x, y] of c) addSeg(o, x - (horizontal ? 0.45 : 0), y - (horizontal ? 0 : 0.45), x + (horizontal ? 0.45 : 0), y + (horizontal ? 0 : 0.45)); }
        o.t.visible = !p.out; tag.style.visibility = p.out ? "hidden" : ""; if (p.out) { o.live.visible = false; if (!sim.demo) { o.fade = Math.max(0, o.fade - dt * 2); o.ribbon.scale.y = Math.max(0.001, o.fade); o.ribbon.visible = o.fade > 0; } continue; }
        const k = Math.min(1, p.prog), x = X(p.x + (p.nx - p.x) * k), z = Z(p.y + (p.ny - p.y) * k), turn = (-p.d * Math.PI) / 2; let dy = (turn - o.yaw) % (Math.PI * 2); if (dy > Math.PI) dy -= Math.PI * 2; if (dy < -Math.PI) dy += Math.PI * 2; o.yaw += dy * Math.min(1, dt * 18); o.t.position.set(x, p.hop ? Math.sin(k * Math.PI) * 1.15 : 0, z); o.t.rotation.set(dy * 0.35, o.yaw, p.boost > 0 ? 0.16 : 0); liveHat(o.t, dt);
        const ax = X(p.x), az = Z(p.y), len = Math.abs(x - ax) + Math.abs(z - az); o.live.visible = len > 0.35 && !p.hop && sim.rt >= 0; if (o.live.visible) { const L = len - 0.3, hz = p.d % 2 === 0; o.live.position.set(hz ? ax + (Math.sign(x - ax) * L) / 2 : ax, HIGH / 2, hz ? az : az + (Math.sign(z - az) * L) / 2); o.live.scale.set(hz ? L : 0.2, 1, hz ? 1 : L / 0.2); }
        if (p.boost > 0 && Math.random() < 0.5) stage.burst(x, 0.3, z, ["#ffd21f", "#ff8a1f"], 1, 1.5, 0.1); stage.place(tag, x, (sim.n > 5 ? 2.1 : 1.8) + (p.hop ? 0.8 : 0), z); pts.push({ x, y: 0.8, z });
      }
      const holes = (sim.holes || []).filter((h) => h.round === sim.round); for (; (this.cut ||= { round: 0, n: 0 }).round === sim.round ? this.cut.n < holes.length : (this.cut = { round: sim.round, n: 0 }).n < holes.length; this.cut.n++) { const h = holes[this.cut.n], who = sim.players[h.who]; if (who) hideAt(toys.get(who.id), h.x, h.y); }
      const r = sim.demo ? 0 : Math.max(0, sim.rings - 1), a = W / 2 - r, b = H / 2 - r; pts.push({ x: -a, z: -b }, { x: a, z: -b }, { x: -a, z: b }, { x: a, z: b }); stage.frame(pts, { pad: 0.7, pitch: 1.05, min: 12 });
    },
  };
}
const D = (p) => p.d % 2 === 1;
