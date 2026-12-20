// Plays every preset pair on every map and prints a fingerprint of every outcome (results, ticks, final positions).
const G = process.argv[2];
const { createMatch, step, startRound, MAPS } = await import(G + "/sim.js");
const { TacticsAI } = await import(G + "/ai.js");
const { validate } = await import(G + "/tactics.js");
const PRESETS = JSON.parse((await import("node:fs")).readFileSync(new URL("../old-presets.json", import.meta.url)));
import { createHash } from "node:crypto";
const names = Object.keys(PRESETS);
const h = createHash("sha256"); const t0 = performance.now(); let n = 0;
for (const m of Object.keys(MAPS)) for (const a of names) for (const b of names) {
  const s = createMatch(m, 1234 + n);
  const ais = [new TacticsAI(validate(PRESETS[a]).tactics, 0, 1234 + n), new TacticsAI(validate(PRESETS[b]).tactics, 1, 99 + n)];
  for (;;) { step(s, [ais[0].input(s), ais[1].input(s)]); if (s.over) break; if (s.roundOver) startRound(s); }
  h.update(JSON.stringify([m, a, b, s.results, s.tick, s.tanks.map((t) => [t.x, t.y, t.turret])]));
  n++;
}
console.log(n, "matches", h.digest("hex").slice(0, 16), ((performance.now() - t0) / 1000).toFixed(1) + "s");
