import * as THREE from "three";
import { makeToy, makeProp, PROPS } from "../kit/toys.js";
import { wood, cork, felt, plastic, card } from "../kit/materials.js";
import { box, mesh, boxGeo, cyl } from "../kit/shapes.js";
import { PALETTE } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";

export function createView(stage, sim) {
  const root = stage.root, { W, H } = sim, X = (x) => x - W / 2, Z = (y) => y - H / 2, toys = new Map(), shells = new Map(), mines = new Map();
  const floor = box(W + 0.02, 0.5, H + 0.02, cork(), 0, -0.25, 0, 0.04); root.add(floor, box(W + 1, 0.9, H + 1, wood("#a9713c"), 0, -0.62, 0, 0.1));
  const edge = (w, d, x, z) => root.add(box(w, 0.62, d, wood("#d8914a"), x, 0.2, z, 0.08)); edge(W + 1, 0.5, 0, -H / 2 - 0.25); edge(W + 1, 0.5, 0, H / 2 + 0.25); edge(0.5, H, -W / 2 - 0.25, 0); edge(0.5, H, W / 2 + 0.25, 0);
  const cells = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (sim.wall[y][x]) cells.push([x, y]);
  if (cells.length) { const im = new THREE.InstancedMesh(boxGeo(0.97, 0.8, 0.97, 0.07), wood("#ffffff"), cells.length), m = new THREE.Matrix4(), c = new THREE.Color(), pal = ["#e9a94f", "#5fa8d3", "#e76f51", "#8cc063", "#f2cc5b"]; im.castShadow = im.receiveShadow = true; cells.forEach(([x, y], i) => { im.setMatrixAt(i, m.makeTranslation(X(x + 0.5), 0.4, Z(y + 0.5))); im.setColorAt(i, c.set(pal[(x * 7 + y * 13) % 5])); }); root.add(im); }
  // the tape: everything outside the line is tinted, the line itself is a strip of red tape
  const uni = { k: { value: 9 }, half: { value: new THREE.Vector2(W / 2, H / 2) }, t: { value: 0 } };
  const zone = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: uni, vertexShader: "varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }", fragmentShader: "varying vec2 p; uniform float k, t; uniform vec2 half; void main(){ float d = length(p / half) / 1.41421, w = (d - k) * (half.x + half.y) * .7; float line = smoothstep(-.02,.0,w) * (1. - smoothstep(.2,.22,w)); float ang = atan(p.y * half.x, p.x * half.y); float dash = step(.5, fract(ang * 14. + t * .3)); vec3 c = mix(vec3(.9,.16,.12), vec3(1.), line * dash); float a = max(line, step(.2, w) * .34); if (a < .01) discard; gl_FragColor = vec4(c, a); }".replaceAll("half", "hsz") }));
  zone.material.uniforms = { k: uni.k, hsz: uni.half, t: uni.t }; zone.rotation.x = -Math.PI / 2; zone.position.y = 0.02; root.add(zone);
  stage.scatter(W / 2 + 1.5, H / 2 + 1.5); stage.shadowArea(W / 2 + 3);
  for (const p of sim.players) { const t = makeToy("tank", p.color, p.hat); t.scale.setScalar(1.12); root.add(t); toys.set(p.id, t); t.userData.pips = []; for (let k = 0; k < p.hpMax; k++) { const c = cyl(0.055, 0.055, 0.05, plastic("#fffdf0"), -0.36 + (k % 4) * 0.1, 0.43, k < 4 ? -0.19 : 0.19, 10); t.userData.parts.hull.add(c); t.userData.pips.push(c); } }
  const kick = new Map();
  return {
    update(dt, events) {
      uni.k.value = sim.zoneK; uni.t.value += dt;
      for (const e of events) {
        const x = X(e.x ?? 0), z = Z(e.y ?? 0);
        if (e.type === "fire") { kick.set(e.id, 0.16); stage.burst(x, 0.55, z, ["#ffffff", "#ffd9a0"], 5, 1.6, 0.09); play("shot"); }
        if (e.type === "bounce") { stage.burst(x, 0.5, z, ["#ffe9a8"], 3, 1.5, 0.06); play("tick"); }
        if (e.type === "spark") stage.burst(x, 0.5, z, ["#cfcfcf", "#ffd9a0"], 6, 2, 0.08);
        if (e.type === "hurt") { const p = sim.players.find((q) => q.id === e.id); stage.burst(x, 0.6, z, [PALETTE[p.color], "#fffdf0"], 12, 3); stage.shake(0.1); play("knock", 0.9); }
        if (e.type === "mine") play("pop");
        if (e.type === "boom") { stage.burst(x, 0.3, z, ["#ff8a1f", "#ffd21f", "#e5322d", "#ffffff"], 34, 5.5, 0.2); stage.shake(0.3); play("boom"); }
        if (e.type === "out") { const p = sim.players.find((q) => q.id === e.id); stage.burst(x, 0.5, z, [PALETTE[p.color], "#2c3038", "#ffd21f"], 34, 5, 0.2); stage.word("Out!", x, 1.2, z, PALETTE[p.color]); stage.shake(0.28); play("boom"); }
      }
      for (const p of sim.players) {
        const t = toys.get(p.id), { turret, gun, hull } = t.userData.parts; t.visible = !p.out; const tag = stage.tag(p); tag.style.visibility = p.out ? "hidden" : ""; if (p.out) continue;
        t.position.set(X(p.x), 0, Z(p.y)); hull.rotation.y = -p.body; turret.rotation.y = -p.turret; const safe = sim.t - p.hurtAt < 1.1; t.visible = !safe || Math.sin(sim.t * 34) > -0.35;
        let k = kick.get(p.id) || 0; if (k > 0) kick.set(p.id, k - dt); gun.position.x = -Math.max(0, k) * 0.9; p.hpMax && t.userData.pips.forEach((c, i) => (c.visible = i < p.hp)); liveHat(t, dt); stage.place(tag, X(p.x), 1.55, Z(p.y));
      }
      const live = new Set(); for (const s of sim.shells) { live.add(s.id); let m = shells.get(s.id); if (!m) { m = makeProp("shell"); m.scale.setScalar(1.25); root.add(m); shells.set(s.id, m); } m.position.set(X(s.x), 0.5, Z(s.y)); m.rotation.y = -Math.atan2(s.vy, s.vx); } for (const [id, m] of shells) if (!live.has(id)) { root.remove(m); shells.delete(id); }
      const lm = new Set(sim.mines); for (const m of sim.mines) { let o = mines.get(m); if (!o) { o = makeProp("mine"); root.add(o); mines.set(m, o); } o.position.set(X(m.x), 0, Z(m.y)); o.scale.setScalar(m.fuse < 0.5 ? 1.25 : 1); } for (const [m, o] of mines) if (!lm.has(m)) { root.remove(o); mines.delete(m); }
      const k = Math.min(1, sim.zoneK * 1.25 + 0.18), a = (W / 2) * k, b = (H / 2) * k, pts = [{ x: -a, y: 0, z: -b }, { x: a, y: 0, z: -b }, { x: -a, y: 0, z: b }, { x: a, y: 0, z: b }]; for (const p of sim.players) if (!p.out) pts.push({ x: X(p.x), y: 0.6, z: Z(p.y) }); stage.frame(pts, { pad: 0.8, pitch: 1.02, min: 11 });
    },
  };
}
