// Headless checks. node test/run.mjs [game] [matches]
// For every player count: does it finish, how long, is the class and seat choice fair, do instructions matter?
const ids = process.argv[2] && process.argv[2] !== "all" ? [process.argv[2]] : ["sumo", "tanks", "soccer", "poker", "castle", "bikes", "marbles", "stocks", "hill", "snake", "horses", "volcano", "smash", "cars", "flag", "kitchen", "wipeout", "strike"];
const N = +(process.argv[3] || 60), COL = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", "white", "black"];
let bad = 0;
for (const id of ids) {
  const G = await import(`../games/${id}.js`), sides = G.manifest.sides, C = G.manifest.classes || sides.flatMap((x) => x.classes), man = (t) => sides?.[t] || G.manifest, pick = (t, k) => man(t).classes[k % man(t).classes.length].id, cls = {}, cn = {};
  const play = (players, seed) => { const g = G.create({ players, seed }); let k = 0; if (typeof g.then === "function") { bad++; console.log("  a sim must not have a then(): async code would treat it as a promise", id); } while (!g.over && k++ < 60 * 300) { g.step(); g.events.length = 0; }
    if (!g.over) { bad++; console.log("  DID NOT END", id, players.length, seed); }
    for (const p of g.players) if (!Number.isFinite(p.x ?? 0)) { bad++; console.log("  NaN", id, seed); } return g; };
  console.log(`\n${id}`);
  for (const n of [2, 3, 5, 7, 10]) {
    let attack = 0, secs = [], t0 = performance.now(), sim = 0, first = 0;
    for (let s = 0; s < N; s++) {
      const ps = Array.from({ length: n }, (_, i) => ({ id: "p" + i, name: "P" + i, color: COL[i], ...(sides ? { team: i % 2, cls: pick(i % 2, (i >> 1) + s + ((s / 4) | 0)) } : { cls: C[(i * 7 + s * 3 + ((s / C.length) | 0)) % C.length].id }) }));
      const g = play(ps, s * 7919 + n); secs.push(g.t); sim += g.t; const r = g.ranking();
      if (new Set(r).size !== n) { bad++; console.log("  bad ranking", r); }
      if (r[0] === "p0") first++; if (sides && g.result().winner === 0) attack++;
      (sides ? [0, 1].map((t) => r.filter((id) => +id.slice(1) % 2 === t)) : [r]).forEach((r) => r.length > 1 && r.forEach((pid, k) => { const c = ps.find((p) => p.id === pid).cls; cls[c] = (cls[c] || 0) + 1 - k / (r.length - 1); cn[c] = (cn[c] || 0) + 1; }));
    }
    secs.sort((a, b) => a - b);
    console.log(`  n=${n}  secs min ${secs[0].toFixed(0)} med ${secs[N >> 1].toFixed(0)} max ${secs[N - 1].toFixed(0)}  seat 0 wins ${((100 * first) / N).toFixed(0)}% (even ${(100 / n).toFixed(0)}%)  ${(sim * 1000 / (performance.now() - t0)).toFixed(0)}x realtime${sides ? `  ${sides[0].name} win ${((100 * attack) / N).toFixed(0)}%` : ""}`);
  }
  console.log("  class strength (0.5 = fair): " + C.map((c) => `${c.id} ${(cls[c.id] / cn[c.id]).toFixed(2)}`).join("  "));
  for (const side of sides ? [0, 1] : [0]) {
  // each dial at +3 and -3 for one player among five neutral ones: share of time in each action must move
  const acts = Object.keys(man(side).actions), usage = (spec, M = 16) => { const u = Object.fromEntries(acts.map((a) => [a, 0])); let tot = 0, pl = 0;
    for (let s = 0; s < M; s++) { const g = G.create({ players: Array.from({ length: 6 }, (_, i) => ({ id: "p" + i, name: "P" + i, color: COL[i], ...(sides ? { team: (i + side) % 2, cls: pick((i + side) % 2, (i >> 1) + s) } : { cls: C[(i + s) % C.length].id }), spec: i === 0 ? spec : null })), seed: s * 131 + 5 }); let k = 0, last = null;
      while (!g.over && k++ < 60 * 300) { g.step(); g.events.length = 0; const p = g.players[0]; if (id === "poker") { if (p.acts > (last || 0)) { last = p.acts; u[p.intent]++; tot++; } } else if (!p.out && p.intent) { u[p.intent]++; tot++; } }
      pl += g.ranking().indexOf("p0"); } return { u: acts.map((a) => u[a] / (tot || 1)), place: 1 + pl / M }; };
  const base = usage(null); if (base.u.reduce((a, b) => a + b, 0) < 0.99) { bad++; console.log("  NO DECISIONS RECORDED"); } console.log((sides ? `  ${sides[side].name}: ` : "  ") + "neutral  place " + base.place.toFixed(1) + "  " + acts.map((a, i) => `${a} ${(base.u[i] * 100).toFixed(0)}%`).join(", "));
  for (const d of Object.keys(man(side).dials)) for (const v of [3, -3]) { const r = usage({ dials: { [d]: v } }); console.log(`  ${(d + " " + (v > 0 ? "+3" : "-3")).padEnd(17)} place ${r.place.toFixed(1)}  ` + acts.map((a, i) => [a, r.u[i] - base.u[i]]).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 3).map(([a, x]) => `${a} ${x > 0 ? "+" : ""}${(x * 100).toFixed(0)}`).join(", ")); }
  }
}
console.log(bad ? `\n${bad} PROBLEMS` : "\nall matches ended cleanly"); process.exit(bad ? 1 : 0);
