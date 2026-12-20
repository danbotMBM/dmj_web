import * as THREE from "three";
import { makeToy, makeProp } from "../kit/toys.js";
import { wood, felt, plastic } from "../kit/materials.js";
import { cyl, ring, group } from "../kit/shapes.js";
import { PALETTE } from "../kit/palette.js";
import { liveHat } from "../kit/stage.js";
import { play } from "../kit/sound.js";
import { strength, describeHand } from "./poker.js";

export function createView(stage, sim) {
  const root = stage.root, n = sim.n, rx = 3.1 + n * 0.36, rz = 2.3 + n * 0.17, seats = new Map(), chipPool = [];
  const top = cyl(1, 1, 0.3, felt("#2f8f5b"), 0, -0.15, 0, 72), rim = cyl(1.06, 1.03, 0.4, wood("#b9783f"), 0, -0.24, 0, 72); top.scale.set(rx, 1, rz); rim.scale.set(rx, 1, rz); root.add(rim, top, cyl(0.7, 0.9, 2, wood("#8f5a2c"), 0, -1.5, 0)); stage.scatter(rx + 3, rz + 2.6); stage.shadowArea(rx + 3);
  sim.table.forEach((p, k) => {
    const gap = n === 2 ? Math.PI / 2 : n === 3 ? 1.15 : 0.62, a = Math.PI / 2 + gap + (k / (n - 1)) * (Math.PI * 2 - gap * 2), // nobody sits with their back to the camera
      x = Math.cos(a), z = Math.sin(a), t = makeToy("figure", p.color, p.hat); t.scale.setScalar(1.35); t.position.set(x * (rx + 0.75), -0.1, z * (rz + 0.7)); t.rotation.y = Math.atan2(z * rz, -x * rx); root.add(t); root.add(cyl(0.6, 0.5, 2.4, wood("#d8914a"), x * (rx + 0.75), -1.32, z * (rz + 0.7)));
    seats.set(p.id, { p, t, x, z, cards: [], sig: "", lean: 0, info: null });
  });
  const pot = group(); root.add(pot); let potN = -1, shared = null, sharedV = null, time = 0;
  const stack = (g, count, color, per = 10) => { g.clear(); const shown = Math.min(40, count), mid = (Math.ceil(shown / per) - 1) / 2; for (let k = 0; k < shown; k++) { const c = makeProp("chip", color); c.position.set((Math.floor(k / per) - mid) * 0.43, (k % per) * 0.058, 0); c.rotation.y = k * 1.7; g.add(c); } };
  for (const s of seats.values()) { s.chips = group(); s.chips.position.set(s.x * (rx - 0.75) - s.z * 1.45, 0, s.z * (rz - 0.68) + s.x * 1.25); root.add(s.chips); s.bet = group(); s.bet.position.set(s.x * (rx - 1.75), 0, s.z * (rz - 1.45)); root.add(s.bet); }
  return {
    update(dt, events) {
      time += dt;
      for (const e of events) {
        const s = seats.get(e.id);
        if (e.type === "deal") { for (const q of seats.values()) { q.sig = ""; } play("card"); } if (e.type === "shared") play("card"); if (e.type === "swap") stage.word("Swaps a tile", s.t.position.x, 2.75, s.t.position.z, "#fff");
        if (e.type === "act") { stage.word(s.p.said, s.t.position.x, 2.75, s.t.position.z, e.action === "fold" ? "#c9d6d6" : "#ffffff"); e.action === "fold" ? play("tick") : play("chip"); s.lean = e.action === "raise" || e.action === "shove" ? 0.4 : 0; if (e.allIn) { stage.shake(0.12); play("warn"); } }
        if (e.type === "win") { stage.burst(s.t.position.x, 1.6, s.t.position.z, ["#ffd21f", PALETTE[s.p.color], "#ffffff"], 46, 5); play("win"); } if (e.type === "out") play("fall");
      }
      for (const s of seats.values()) {
        const { p, t } = s, sig = p.tiles.join() + p.folded; if (sig !== s.sig) { s.sig = sig; for (const c of s.cards) root.remove(c); s.cards = p.tiles.map((v, i) => { const c = makeProp("tile", v); c.position.set(s.x * (rx - 0.75) + (i - 0.5) * 0.56, p.folded ? -0.05 : 0.02, s.z * (rz - 0.68)); c.scale.setScalar(p.folded ? 0.6 : 1.1); c.rotation.x = p.folded ? 0 : 0.2; c.visible = !p.out; root.add(c); return c; }); }
        if (s.nc !== p.chips) { s.nc = p.chips; stack(s.chips, p.chips, PALETTE[p.color]); } if (s.nb !== p.bet) { s.nb = p.bet; stack(s.bet, p.bet, PALETTE[p.color], 10); }
        s.lean *= 0.96; const act = sim.acting === p; t.userData.parts.tilt.rotation.z = -s.lean - (p.folded ? -0.25 : 0); t.position.y = -0.1 + (act ? Math.abs(Math.sin(time * 7)) * 0.16 : 0) - (p.out ? 1.2 : 0); liveHat(t, dt);
        const tag = stage.tag(p), small = tag.lastChild, show = !p.out && !p.folded && p.tiles.length && sim.live().length > 1 ? `${describeHand(p.tiles, sim.shared)}` : p.out ? "busted" : p.folded ? "folded" : ""; if (small.textContent !== show) small.textContent = show; tag.classList.toggle("dim", p.folded || p.out); tag.classList.toggle("on", act); stage.place(tag, t.position.x, 2.15, t.position.z);
      }
      if (potN !== sim.pot) { potN = sim.pot; stack(pot, potN, "#ffd21f"); pot.position.set(-0.9, 0, 0); }
      if (sharedV !== sim.shared) { sharedV = sim.shared; if (shared) root.remove(shared); shared = null; if (sharedV) { shared = makeProp("tile", sharedV); shared.scale.setScalar(1.9); shared.position.set(1.1, 1.6, 0); shared.rotation.x = 0.35; root.add(shared); } } if (shared) shared.position.y += (0.14 - shared.position.y) * 0.14;
      const pts = []; for (const s of seats.values()) pts.push({ x: s.t.position.x, y: 1.9, z: s.t.position.z }, { x: s.t.position.x, y: 0, z: s.t.position.z }); stage.frame(pts, { pad: 0.7, pitch: 0.95, min: 10 });
    },
  };
}
