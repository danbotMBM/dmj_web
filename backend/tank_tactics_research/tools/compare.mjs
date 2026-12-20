// Old rule-list engine vs new temperament engine, on the same nine tanks.
// Usage: node compare.mjs [seeds=3] [out.json]
// Tournaments: old vs old, new vs new (every ordered pair, all maps, seeds),
// and cross (each new tank against each old tank, both seats).
// Records per tank: score, draws, round length, shots, mines, behaviour
// switches (rule changes / stance changes), move reversals, range, line of
// sight, speed, and how it died.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
const G = new URL("../../../games/tank-tactics/", import.meta.url).href;

if (!isMainThread) {
  const { createMatch, step, startRound, MAPS, T, lineOfSight } = await import(G + "sim.js");
  const { TacticsAI } = await import(G + "ai.js");
  const { validate } = await import(G + "tactics.js");
  const PRESETS = JSON.parse(readFileSync(new URL("../old-presets.json", import.meta.url)));
  const { TemperamentAI, validateSpec } = await import(G + "temperament.js");
  const { SPECS } = await import(G + "specs.js");
  const wolf = JSON.parse(readFileSync(fileURLToPath(new URL("../clever-wolf.tactics.json", import.meta.url)), "utf8"));
  const OLD = { ...PRESETS, clever_wolf: wolf };
  const make = (eng, name, me, seed) => eng === "new"
    ? new TemperamentAI(validateSpec(SPECS[name]).spec, me, seed)
    : new TacticsAI(validate(OLD[name]).tactics, me, seed);
  const blank = () => ({ shots: 0, mines: 0, switches: 0, reversals: 0, dist: 0, los: 0, samples: 0, speed: 0, ticks: 0, died: { bullet: 0, self: 0, mine: 0 } });
  parentPort.on("message", (jobs) => {
    const out = [];
    for (const j of jobs) {
      const s = createMatch(j.map, j.seed);
      const ais = [make(j.ea, j.a, 0, j.seed), make(j.eb, j.b, 1, j.seed + 7)];
      const st = [blank(), blank()];
      const last = [null, null], lastMove = [null, null];
      let maxId = -1, ticks = 0;
      for (; ticks < 60 * 90 * 8; ticks++) {
        const dec = s.tick % 6 === 0;
        const ins = [ais[0].input(s), ais[1].input(s)];
        for (let i = 0; i < 2; i++) {
          const ai = ais[i], k = st[i];
          if (dec && s.tanks[i].alive) {
            const cur = ai instanceof TemperamentAI ? ai.stance : ai.lastRule;
            if (last[i] !== null && cur !== last[i]) k.switches++;
            last[i] = cur;
            const e = s.tanks[1 - i], t = s.tanks[i];
            k.dist += Math.hypot(e.x - t.x, e.y - t.y);
            k.los += lineOfSight(s.map, t.x, t.y, e.x, e.y, T.bulletWall) ? 1 : 0;
            k.samples++;
          }
          const mv = [ins[i].mx, ins[i].my];
          if (mv[0] || mv[1]) {
            const p = lastMove[i];
            if (p && p[0] * mv[0] + p[1] * mv[1] < 0) k.reversals++;
            lastMove[i] = mv;
          }
          if (s.tanks[i].alive) { k.speed += Math.hypot(s.tanks[i].vx, s.tanks[i].vy); k.ticks++; }
        }
        step(s, ins);
        for (const b of s.bullets) if (b.id > maxId) { maxId = b.id; st[b.owner].shots++; }
        for (const e of s.events) { if (e.type === "kill") st[e.tank].died[e.by]++; if (e.type === "mine") st[e.tank].mines++; }
        if (s.over) break;
        if (s.roundOver) { startRound(s); last[0] = last[1] = null; lastMove[0] = lastMove[1] = null; }
      }
      out.push({ ...j, result: s.over ? s.matchResult : "draw", rounds: s.results, ticks, capped: !s.over, st });
    }
    parentPort.postMessage(out);
  });
} else {
  const seeds = Number(process.argv[2] || 3), outFile = process.argv[3];
  const { MAPS } = await import(G + "sim.js");
  const { SPECS } = await import(G + "specs.js");
  const names = Object.keys(SPECS);
  const jobs = [];
  for (const map of Object.keys(MAPS)) for (let k = 0; k < seeds; k++) {
    const seed = 1000 + 17 * k;
    for (const a of names) for (const b of names) {
      if (a !== b) {
        jobs.push({ t: "old", ea: "old", eb: "old", a, b, map, seed });
        jobs.push({ t: "new", ea: "new", eb: "new", a, b, map, seed });
      }
      jobs.push({ t: "cross", ea: "new", eb: "old", a, b, map, seed });
      jobs.push({ t: "cross", ea: "old", eb: "new", a: b, b: a, map, seed });
    }
  }
  const W = Number(process.env.W || Math.max(1, os.cpus().length - 2));
  const t0 = performance.now();
  const results = [];
  const chunks = [];
  for (let i = 0; i < jobs.length; i += 6) chunks.push(jobs.slice(i, i + 6));
  await new Promise((done) => {
    let next = 0, live = 0;
    for (let w = 0; w < W; w++) {
      const wk = new Worker(fileURLToPath(import.meta.url), { workerData: {} });
      const feed = () => { if (next < chunks.length) { wk.postMessage(chunks[next++]); } else { wk.terminate(); if (--live === 0) done(); } };
      wk.on("message", (r) => { results.push(...r); process.stderr.write(`\r${results.length}/${jobs.length}`); feed(); });
      wk.on("error", (e) => { console.error(e); process.exit(1); });
      live++; feed();
    }
  });
  console.error(`\n${jobs.length} matches in ${((performance.now() - t0) / 1000).toFixed(0)} s on ${W} threads`);
  if (outFile) writeFileSync(outFile, JSON.stringify(results));

  // ---- aggregate per (tournament, engine, tank)
  const agg = {};
  const add = (t, eng, name, seat, r) => {
    const key = `${t}|${eng}|${name}`;
    const g = (agg[key] ??= { t, eng, name, games: 0, pts: 0, draws: 0, capped: 0, rounds: 0, roundTicks: 0, shots: 0, mines: 0, switches: 0, reversals: 0, dist: 0, los: 0, samples: 0, speed: 0, ticks: 0, died: { bullet: 0, self: 0, mine: 0 } });
    const k = r.st[seat];
    g.games++;
    g.pts += r.result === seat ? 1 : r.result === "draw" ? 0.5 : 0;
    g.draws += r.result === "draw" ? 1 : 0;
    g.capped += r.capped ? 1 : 0;
    g.rounds += r.rounds.length;
    g.roundTicks += r.ticks;
    for (const f of ["shots", "mines", "switches", "reversals", "dist", "los", "samples", "speed", "ticks"]) g[f] += k[f];
    for (const d in k.died) g.died[d] += k.died[d];
  };
  for (const r of results) { add(r.t, r.ea, r.a, 0, r); add(r.t, r.eb, r.b, 1, r); }
  const rows = Object.values(agg).map((g) => {
    const min = g.roundTicks / 3600;
    return {
      t: g.t, eng: g.eng, name: g.name, games: g.games,
      score: +(100 * g.pts / g.games).toFixed(1),
      drawPct: +(100 * g.draws / g.games).toFixed(1),
      roundS: +(g.roundTicks / g.rounds / 60).toFixed(1),
      shotsPerMin: +(g.shots / min).toFixed(1),
      minesPerMin: +(g.mines / min).toFixed(2),
      switchPerMin: +(g.switches / min).toFixed(1),
      reversePerMin: +(g.reversals / min).toFixed(1),
      range: +(g.dist / g.samples).toFixed(2),
      losPct: +(100 * g.los / g.samples).toFixed(1),
      speed: +(g.speed / g.ticks * 60).toFixed(2),
      deaths: `${g.died.bullet}/${g.died.self}/${g.died.mine}`,
    };
  });
  for (const t of ["old", "new"]) {
    console.log(`\n== ${t} engine, round robin ==`);
    console.table(rows.filter((r) => r.t === t).sort((x, y) => y.score - x.score).map(({ t, eng, ...r }) => r));
  }
  console.log("\n== cross: each tank's new version against the old field, and old against the new field ==");
  const cross = names.map((n) => {
    const nw = rows.find((r) => r.t === "cross" && r.eng === "new" && r.name === n);
    const od = rows.find((r) => r.t === "cross" && r.eng === "old" && r.name === n);
    return { name: n, newVsOldField: nw.score, oldVsNewField: od.score };
  });
  console.table(cross);
  const head = results.filter((r) => r.t === "cross");
  let newPts = 0;
  for (const r of head) { const ns = r.ea === "new" ? 0 : 1; newPts += r.result === ns ? 1 : r.result === "draw" ? 0.5 : 0; }
  console.log(`new engine overall vs old engine: ${(100 * newPts / head.length).toFixed(1)}% over ${head.length} matches`);

  // ---- distinctness: z-scored behaviour fingerprints, mean pairwise distance within each engine
  const F = ["range", "shotsPerMin", "minesPerMin", "speed", "losPct"];
  const rr = rows.filter((r) => r.t === "old" || r.t === "new");
  const mu = {}, sd = {};
  for (const f of F) {
    const xs = rr.map((r) => r[f]);
    mu[f] = xs.reduce((a, b) => a + b, 0) / xs.length;
    sd[f] = Math.sqrt(xs.reduce((a, b) => a + (b - mu[f]) ** 2, 0) / xs.length) || 1;
  }
  for (const t of ["old", "new"]) {
    const vs = rr.filter((r) => r.t === t).map((r) => F.map((f) => (r[f] - mu[f]) / sd[f]));
    let s = 0, n = 0, minD = Infinity;
    for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) {
      const d = Math.hypot(...vs[i].map((x, k) => x - vs[j][k])); s += d; n++; minD = Math.min(minD, d);
    }
    const m = (f) => (rr.filter((r) => r.t === t).reduce((a, r) => a + r[f], 0) / vs.length).toFixed(1);
    console.log(`${t}: distinctness (mean pairwise fingerprint distance) ${(s / n).toFixed(2)}, closest pair ${minD.toFixed(2)}; avg switches/min ${m("switchPerMin")}, reversals/min ${m("reversePerMin")}, draws ${m("drawPct")}%, round ${m("roundS")} s`);
  }
}
