// AI vs AI headless runs: checks the sim and the AI engine run (on the compiler's example specs), are deterministic, and how fast.
import { createMatch, step, startRound, MAPS } from "../sim.js";
import { makeAI, validateSpec } from "../temperament.js";
import { EXAMPLE_SPECS } from "../spec-examples.js";

const SPECS = Object.fromEntries(EXAMPLE_SPECS.map((x) => [x.name, x.spec]));

const CAP = 60 * 90 * 8; // a match can't legitimately run past this many ticks

function play(mapId, a, b, seed) {
  const s = createMatch(mapId, seed);
  const ais = [makeAI(a, 0, seed), makeAI(b, 1, seed)];
  let ticks = 0;
  for (;;) {
    step(s, [ais[0].input(s), ais[1].input(s)]);
    ticks++;
    if (s.over) break;
    if (ticks > CAP) throw new Error(`${mapId} ${a.name} v ${b.name}: no result after ${CAP} ticks`);
    if (s.roundOver) startRound(s);
  }
  return { result: s.matchResult, rounds: s.results.join(","), ticks };
}

const names = Object.keys(SPECS);
for (const n of names) {
  const v = validateSpec(SPECS[n]);
  if (v.errors?.length || v.notes?.length) console.log("spec", n, v.errors, v.notes);
}
const t0 = performance.now();
let total = 0;
const table = {};
for (const m of Object.keys(MAPS)) for (const a of names) for (const b of names) {
  const r = play(m, SPECS[a], SPECS[b], 1234);
  total += r.ticks;
  table[`${m} ${a} v ${b}`] = `${r.result} [${r.rounds}] ${(r.ticks / 60).toFixed(0)}s`;
}
const ms = performance.now() - t0;
console.table(table);
console.log(`sim speed: ${(total / ms * 1000 / 60).toFixed(0)}x realtime (both sides AI)`);
const r1 = play("hallway", SPECS.Rusher, SPECS["Mine Trapper"], 99), r2 = play("hallway", SPECS.Rusher, SPECS["Mine Trapper"], 99);
console.log("deterministic:", JSON.stringify(r1) === JSON.stringify(r2));
