// Fast parallel arena: plays candidates against a pool on every map, both seats,
// across worker threads. Usage: node arena.mjs pool.json candIds|all poolIds|all out.json [seeds]
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
const G = "/home/danbot/dev/dmj_web-tank-tactics/games/tank-tactics/";

if (!isMainThread) {
  const { createMatch, step, startRound } = await import(G + "sim.js");
  const { TacticsAI } = await import(G + "ai.js");
  const { validate } = await import(G + "tactics.js");
  const pool = workerData.pool;
  const cache = new Map();
  const tac = (id) => { if (!cache.has(id)) cache.set(id, validate(pool[id]).tactics); return cache.get(id); };
  parentPort.on("message", (jobs) => {
    const out = [];
    for (const j of jobs) {
      const a = tac(j.a), b = tac(j.b);
      const t0 = performance.now();
      const s = createMatch(j.map, j.seed);
      const ais = [new TacticsAI(a, 0, j.seed), new TacticsAI(b, 1, j.seed + 7)];
      let ticks = 0;
      for (;;) {
        step(s, [ais[0].input(s), ais[1].input(s)]);
        ticks++;
        if (s.over) break;
        if (s.roundOver) startRound(s);
      }
      out.push({ ...j, result: s.matchResult, rounds: s.results, ticks, ms: performance.now() - t0 });
    }
    parentPort.postMessage(out);
  });
} else {
  const [poolFile, candArg, oppArg, outFile, seedsArg] = process.argv.slice(2);
  const raw = JSON.parse(readFileSync(poolFile, "utf8"));
  const pool = Object.fromEntries(raw.map((e) => [e.id, e.tactics]));
  const ids = raw.map((e) => e.id);
  const cands = candArg === "all" ? ids : candArg.split(",");
  const opps = oppArg === "all" ? ids : oppArg.split(",");
  const seeds = Number(seedsArg || 1);
  const maps = ["open_box", "twin_barriers", "hallway"];
  const jobs = [];
  const seen = new Set();
  let n = 0;
  for (const c of cands) for (const o of opps) {
    if (c === o) continue;
    const key = [c, o].sort().join("|");
    if (seen.has(key)) continue; // one fixture per pair, both seats
    seen.add(key);
    for (const map of maps) for (let k = 0; k < seeds; k++) {
      const seed = 1000 + (n++ % 9973) * 31 + k;
      jobs.push({ a: c, b: o, map, seed }, { a: o, b: c, map, seed });
    }
  }
  const W = Number(process.env.W || 16);
  const t0 = Date.now();
  const results = [];
  let next = 0;
  await new Promise((done) => {
    let live = 0;
    for (let w = 0; w < W; w++) {
      const wk = new Worker(new URL(import.meta.url), { workerData: { pool } });
      live++;
      const feed = () => {
        if (next >= jobs.length) { wk.terminate(); if (--live === 0) done(); return; }
        wk.postMessage(jobs.slice(next, next + 4)); next += 4;
      };
      wk.on("message", (r) => { results.push(...r); feed(); });
      wk.on("error", (e) => { console.error("worker error", e); });
      feed();
    }
  });
  const secs = (Date.now() - t0) / 1000;
  const gameSecs = results.reduce((a, r) => a + r.ticks, 0) / 60;
  // score: win 1, draw 0.5, from each side's view
  const score = {};
  const add = (id, opp, v) => { score[id] ??= { pts: 0, n: 0, vs: {} }; score[id].pts += v; score[id].n++; const x = (score[id].vs[opp] ??= [0, 0]); x[0] += v; x[1]++; };
  for (const r of results) {
    const va = r.result === 0 ? 1 : r.result === "draw" ? 0.5 : 0;
    add(r.a, r.b, va); add(r.b, r.a, 1 - va);
  }
  writeFileSync(outFile, JSON.stringify({ score, results }));
  console.log(`${results.length} matches in ${secs.toFixed(1)}s on ${W} threads = ${(gameSecs / secs).toFixed(0)}x realtime`);
}
