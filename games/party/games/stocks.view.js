import * as THREE from "three";
import { makeToy } from "../kit/toys.js";
import { wood, cork, felt, plastic, metal, card } from "../kit/materials.js";
import { box, ball, cyl, ring, group, turned, cut } from "../kit/shapes.js";
import { makeHat } from "../kit/hats.js";
import { PALETTE } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";

const LOGO = {
  ducks: () => { const g = makeHat("duck"); g.scale.setScalar(0.62); return group(g); },
  blocks: () => group(box(0.62, 0.62, 0.62, wood("#4aa3df"), 0, 0.31, 0, 0.06), box(0.5, 0.5, 0.5, wood("#f2cc5b"), 0.1, 0.86, 0.04, 0.05)),
  rockets: () => { const g = group(turned([[0.01, 1.5], [0.16, 1.2], [0.27, 0.8], [0.27, 0.35], [0.18, 0.15], [0.01, 0.15]], plastic("#ffffff")), turned([[0.01, 1.52], [0.1, 1.34], [0.18, 1.14], [0.01, 1.13]], plastic("#f0563f")), ring(0.11, 0.035, plastic("#4aa3df"), 0, 0.82, 0.25)); g.children[2].rotation.x = 0; for (let k = 0; k < 3; k++) { const a = (k / 3) * 6.283 + 0.5, f = box(0.28, 0.42, 0.06, plastic("#f0563f"), Math.cos(a) * 0.3, 0.26, Math.sin(a) * 0.3, 0.02); f.rotation.y = -a; g.add(f); } return g; },
};
const UNIT = 0.3, tall = (p) => 0.35 + 0.95 * Math.sqrt(p); // a price of 10 stands about 3.4 high; square root keeps bubbles on screen

export function createView(stage, sim) {
  const root = stage.root, n = sim.all.length, gap = n > 6 ? 1.78 : 2.15, W = Math.max(9.5, n * gap + 0.8), toys = new Map(), backZ = -3.6, spread = Math.min(4.6, W * 0.32);
  root.add(box(W + 1, 0.5, 7.3, cork(), 0, -0.25, -1.6, 0.1), box(W + 0.6, 0.24, 2.7, felt("#2f6f64"), 0, 0.1, backZ, 0.06));
  const towers = sim.stock.map((s, j) => { // a stack of painted discs, one per dollar-ish, with the company's toy on top
    const x = (j - 1) * spread, g = group(), discs = []; for (let k = 0; k < 46; k++) { const d = cyl(0.62, 0.62, UNIT * 0.9, k % 2 ? wood(s.color) : wood("#fff3d8"), 0, UNIT * (k + 0.5), 0, 30); g.add(d); discs.push(d); } const logo = LOGO[s.id](); g.add(logo, cyl(0.85, 0.95, 0.2, wood("#a9713c"), 0, 0, 0)); g.position.set(x, 0.3, backZ); root.add(g); return { s, x, g, discs, logo, bars: [], drawn: 0 };
  });
  const seat = (i) => ({ x: (i - (n - 1) / 2) * gap - 0.2, z: 0.55 });
  const coinGeo = metal("#f5c02b"); for (const p of sim.all) { const i = p.i, { x, z } = seat(i), t = makeToy("figure", p.cpu ? "#cfa06a" : p.color, p.hat); t.scale.setScalar(p.cpu ? 0.95 : 1.15); t.position.set(x, 0, z); t.rotation.y = -Math.PI / 2; root.add(t, box(Math.min(1.5, gap - 0.14), 0.06, 1.3, card(p.cpu ? "#a98a62" : "#e9d2a6"), x, 0.03, z, 0.02)); const coins = []; for (let k = 0; k < 34; k++) { const c = cyl(0.2, 0.2, 0.075, coinGeo, x + 0.62 + (k > 16 ? 0.0 : 0), 0.1 + (k % 17) * 0.085, z + 0.15 + (k > 16 ? 0.42 : 0), 18); root.add(c); coins.push(c); } toys.set(p.id, { t, x, z, coins, jump: 0, arm: 0 }); }
  const bellToy = group(turned([[0.5, 0], [0.42, 0.12], [0.32, 0.5], [0.2, 0.72], [0.01, 0.78]], metal("#f5c02b")), ball(0.1, metal("#8a5a34"), 0, 0.02, 0, 12)); const post = group(box(0.14, 2.3, 0.14, wood("#8a5a34"), 0, 1.15, 0, 0.03), box(0.9, 0.12, 0.12, wood("#8a5a34"), -0.35, 2.25, 0, 0.03)); post.position.set(W / 2 - 0.15, 0, backZ + 0.2); bellToy.position.set(W / 2 - 0.8, 1.42, backZ + 0.2); root.add(post, bellToy);
  const news = { id: "news", name: " ", color: "white" }, find = (id) => sim.all.find((p) => p.id === id); let ringT = 0, newsY = 7.4; stage.scatter(W / 2 + 2.5, 5.5); stage.shadowArea(W / 2 + 4);
  const flying = [];
  return {
    update(dt, events) {
      for (const e of events) {
        if (e.type === "bellstart") { if (sim.news) play("card"); } if (e.type === "late") play("warn");
        if (e.type === "ring") {
          ringT = 1.4; play("whistle"); for (const o of toys.values()) o.said = null; for (const tr of [...e.trades].sort((x, y) => x.usd - y.usd)) { const o = toys.get(tr.id), p = find(tr.id), T = towers[tr.j]; o.jump = 0.5; if (!p.cpu) Object.assign(o, { said: `${tr.buy ? "buys" : tr.short ? "against" : "sells"} ${sim.stock[tr.j].name}`, saidT: 2.4 }); // the biggest trade is the one shown
            const a = new THREE.Vector3(o.x + 0.6, 1.2, o.z), b = new THREE.Vector3(T.x, 1 + tall(T.s.from) * 0.6, backZ + 0.7), count = Math.min(5, 1 + Math.round(tr.usd / 18)); for (let k = 0; k < count; k++) { const c = cyl(0.17, 0.17, 0.06, coinGeo, 0, -9, 0, 14); root.add(c); flying.push({ c, a: tr.buy ? a : b, b: tr.buy ? b : a, t: -k * 0.07 }); } } if (e.trades.length) play("chip");
        }
        if (e.type === "broke") { const o = toys.get(e.id); stage.word("Wiped out!", o.x, 2.4, o.z, "#ff8a7a"); play("fall"); }
        if (e.type === "close") { ringT = 2; const o = toys.get(e.id); stage.burst(o.x, 2, o.z, [PALETTE[find(e.id).color], "#ffd21f", "#ffffff"], 90, 6, 0.18); play("win"); stage.shake(0.2); }
      }
      ringT = Math.max(0, ringT - dt); bellToy.rotation.z = Math.sin(sim.t * 26) * 0.5 * Math.min(1, ringT); if (sim.rung && sim.clockT - 4.1 < 0.25 && ringT > 1.3) stage.shake(0.03);
      newsY += (Math.max(7, Math.max(...towers.map((T) => tall(T.s.shown))) + 4) - newsY) * Math.min(1, dt * 4);
      for (const T of towers) {
        const h = tall(T.s.shown), k = h / UNIT; T.discs.forEach((d, i) => { d.visible = i < Math.ceil(k); d.scale.y = i < Math.floor(k) ? 1 : Math.max(0.05, k % 1); d.position.y = 0.1 + UNIT * (i + d.scale.y / 2); }); T.logo.position.y = 0.1 + h; const move = sim.rung && sim.clockT < 5.9 ? Math.sign(T.s.change) * Math.min(1, Math.abs(T.s.change) * 3) : 0; T.g.rotation.z = move < 0 ? Math.sin(sim.t * 30) * 0.02 * -move : 0; T.logo.rotation.y = -0.5 + Math.sin(sim.t * 1.2 + T.x) * 0.35;
        const tag = stage.tag({ id: "co" + T.s.id, name: T.s.name, color: "white" }); tag.style.setProperty("--c", T.s.color); tag.style.setProperty("--ink", "#17233a"); const pct = Math.round(T.s.change * 100); tag.lastChild.textContent = `$${T.s.shown.toFixed(2)}${sim.rung && T.s.hist.length > 1 ? (pct ? `  ${pct > 0 ? "up" : "down"} ${Math.abs(pct)}%` : "") : ""}`; stage.place(tag, T.x, 0.3 + h + 2.05, backZ);
        // a little bar for each past price, oldest at the left
        while (T.drawn < T.s.hist.length && !(sim.rung && T.drawn === T.s.hist.length - 1 && sim.clockT < 5.8 && !sim.closed)) { const p = T.s.hist[T.drawn], was = T.s.hist[T.drawn - 1] ?? p, bh = tall(p) * 0.28, b = box(0.1, 1, 0.1, plastic(p >= was ? "#5fcf6a" : "#f0563f"), T.x - 0.72 + T.drawn * 0.132, 0.22 + bh / 2, backZ + 1.12, 0.02); b.scale.y = bh; root.add(b); T.drawn++; }
      }
      if (sim.news && !sim.closed) { const tag = stage.tag(news); tag.style.visibility = ""; tag.classList.add("headline"); tag.firstChild.textContent = sim.news.text; tag.lastChild.textContent = sim.rung ? (sim.news.true ? "It was true" : "It was false") : "Headline"; stage.place(tag, 0, newsY, backZ); } else if (stage.tags.has("news")) stage.tags.get("news").style.visibility = "hidden";
      for (const p of sim.all) {
        const o = toys.get(p.id); o.jump = Math.max(0, o.jump - dt); const { tilt } = o.t.userData.parts; o.t.position.y = Math.sin((o.jump / 0.5) * Math.PI) * 0.45; tilt.rotation.x = Math.sin(sim.t * 2 + p.i) * 0.05; const money = p.seen ?? p.worth, stack = Math.min(34, Math.max(1, Math.round(money / 8))); o.coins.forEach((c, k) => (c.visible = k < stack)); liveHat(o.t, dt);
        if (!p.cpu) { const tag = stage.tag(p); o.saidT = (o.saidT || 0) - dt; tag.lastChild.textContent = o.said && o.saidT > 0 ? o.said : `$${Math.round(money)}`; stage.place(tag, o.x, 2, o.z); }
      }
      for (let i = flying.length - 1; i >= 0; i--) { const f = flying[i]; f.t += dt * 1.5; if (f.t >= 1) { root.remove(f.c); flying.splice(i, 1); continue; } if (f.t > 0) { f.c.position.lerpVectors(f.a, f.b, f.t); f.c.position.y += Math.sin(f.t * Math.PI) * 1.6; f.c.rotation.x = f.t * 9; } }
stage.frame([{ x: -W / 2, y: 0, z: 1.6 }, { x: W / 2, y: 0, z: 1.6 }, { x: -spread, y: newsY + (sim.demo ? 1.5 : 0.5), z: backZ }, { x: spread, y: newsY + (sim.demo ? 1.5 : 0.5), z: backZ }], { pad: 0.4, pitch: 0.42, min: 12 });
    },
  };
}
