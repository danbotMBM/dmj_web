// AI vs AI headless runs: checks the sim + rule engine run, are deterministic, and how fast.
import { createMatch, step, startRound, MAPS } from "../sim.js";
import { TacticsAI } from "../ai.js";
import { PRESETS, validate, readable } from "../tactics.js";

function play(mapId, a, b, seed) {
  const s = createMatch(mapId, seed);
  const ais = [new TacticsAI(a, 0, seed), new TacticsAI(b, 1, seed)];
  let ticks = 0;
  for (;;) {
    step(s, [ais[0].input(s), ais[1].input(s)]);
    ticks++;
    if (s.over) break;
    if (s.roundOver) startRound(s);
  }
  return { result: s.matchResult, rounds: s.results.join(","), ticks };
}

const names = Object.keys(PRESETS);
for (const n of names) {
  const v = validate(PRESETS[n]);
  if (v.errors.length || v.notes.length) console.log("preset", n, v.errors, v.notes);
}
console.log(readable(validate(PRESETS.ambush).tactics).join("\n"));
const t0 = performance.now();
let total = 0;
const table = {};
for (const m of Object.keys(MAPS)) for (const a of names) for (const b of names) {
  const r = play(m, validate(PRESETS[a]).tactics, validate(PRESETS[b]).tactics, 1234);
  total += r.ticks;
  table[`${m} ${a} v ${b}`] = `${r.result} [${r.rounds}] ${(r.ticks / 60).toFixed(0)}s`;
}
const ms = performance.now() - t0;
console.table(table);
console.log(`sim speed: ${(total / ms * 1000 / 60).toFixed(0)}x realtime (both sides AI)`);
const r1 = play("hallway", PRESETS.rusher, PRESETS.trapper, 99), r2 = play("hallway", PRESETS.rusher, PRESETS.trapper, 99);
console.log("deterministic:", JSON.stringify(r1) === JSON.stringify(r2));
