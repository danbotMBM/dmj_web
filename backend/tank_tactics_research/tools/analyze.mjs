// Replays one tank against every opponent in a pool and tallies how it wins.
// node analyze.mjs pool.json tankId [seeds]
import { readFileSync } from "node:fs";
const G = "/home/danbot/dev/dmj_web-tank-tactics/games/tank-tactics/";
const { createMatch, step, startRound, MAPS } = await import(G + "sim.js");
const { TacticsAI } = await import(G + "ai.js");
const { validate, readable } = await import(G + "tactics.js");
const [poolFile, id, seedsArg] = process.argv.slice(2);
const pool = JSON.parse(readFileSync(poolFile, "utf8"));
const me = pool.find((e) => e.id === id);
const mt = validate(me.tactics).tactics;
const seeds = Number(seedsArg || 2);
const tot = { rounds: 0, won: 0, lost: 0, drawn: 0, ticks: 0, myShots: 0, oppShots: 0, clashMine: 0,
  kill: { bullet: 0, mine: 0, self: 0 }, death: { bullet: 0, mine: 0, self: 0 }, ruleHits: {}, dist: 0, distN: 0 };
const perOpp = {};
for (const opp of pool) {
  if (opp.id === id || opp.id.startsWith("g")) continue; // vs the existing tanks
  const ot = validate(opp.tactics).tactics;
  const rec = (perOpp[opp.name] = { w: 0, l: 0, d: 0 });
  for (const map of Object.keys(MAPS)) for (let k = 0; k < seeds; k++) for (const seat of [0, 1]) {
    const seed = 7000 + k * 13;
    const s = createMatch(map, seed);
    const ais = seat === 0 ? [new TacticsAI(mt, 0, seed), new TacticsAI(ot, 1, seed + 7)] : [new TacticsAI(ot, 0, seed), new TacticsAI(mt, 1, seed + 7)];
    const mine = ais[seat];
    for (;;) {
      step(s, [ais[0].input(s), ais[1].input(s)]);
      for (const e of s.events) {
        if (e.type === "fire") e.tank === seat ? tot.myShots++ : tot.oppShots++;
        if (e.type === "kill") {
          const victimMe = e.tank === seat;
          const how = e.by === "self" ? "self" : e.by === "mine" ? "mine" : "bullet";
          (victimMe ? tot.death : tot.kill)[how]++;
        }
      }
      if (s.tick % 6 === 0) {
        const r = mine.lastRule ?? mine.rule ?? mine.current ?? null;
        if (r != null) tot.ruleHits[r] = (tot.ruleHits[r] || 0) + 1;
        const a = s.tanks[0], b = s.tanks[1];
        if (a.alive && b.alive) { tot.dist += Math.hypot(a.x - b.x, a.y - b.y); tot.distN++; }
      }
      if (s.roundOver) {
        tot.rounds++; tot.ticks += s.tick;
        if (s.roundResult === "draw") tot.drawn++; else if (s.roundResult === seat) tot.won++; else tot.lost++;
        if (s.over) break;
        startRound(s);
      }
    }
    if (s.matchResult === "draw") rec.d++; else if (s.matchResult === seat) rec.w++; else rec.l++;
  }
}
console.log("==", me.name, id);
console.log(readable(mt).join("\n"));
console.log("\nper opponent (W-L-D over", 3 * seeds * 2, "battles each):");
for (const [n, r] of Object.entries(perOpp).sort((a, b) => (a[1].w - a[1].l) - (b[1].w - b[1].l))) console.log(`  ${n.padEnd(20)} ${r.w}-${r.l}-${r.d}`);
const f = (x) => x.toFixed(1);
console.log(`\nrounds ${tot.rounds}: won ${tot.won}, lost ${tot.lost}, drawn ${tot.drawn}; avg round ${f(tot.ticks / tot.rounds / 60)}s`);
console.log(`shots per round: mine ${f(tot.myShots / tot.rounds)}, theirs ${f(tot.oppShots / tot.rounds)}; avg distance ${f(tot.dist / tot.distN)} tiles`);
console.log("my kills:", JSON.stringify(tot.kill), " my deaths:", JSON.stringify(tot.death));
if (Object.keys(tot.ruleHits).length) console.log("rule use:", JSON.stringify(tot.ruleHits));
