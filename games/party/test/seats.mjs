// Is any seat luckier than another? Identical toys, mean placing per seat. node test/seats.mjs <game> <players> <matches>
const [id, n, N] = [process.argv[2], +process.argv[3], +process.argv[4]];
const G = await import(`../games/${id}.js`), COL = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", "white", "black"];
const sum = Array(n).fill(0), win = Array(n).fill(0);
for (let s = 0; s < N; s++) { const g = G.create({ players: COL.slice(0, n).map((c, i) => ({ id: "p" + i, name: c, color: c, ...((c) => ({ cls: c[s % c.length].id }))(G.manifest.classes || G.manifest.sides[0].classes) })), seed: s * 104729 + 11 });
  let k = 0; while (!g.over && k++ < 18000) { g.step(); g.events.length = 0; } const r = g.ranking(); const at = (id) => g.players.find((p) => p.id === id);
  // tied players share the average place, as they share points in the real game
  for (let i = 0; i < n; ) { let j = i; while (j + 1 < n && g.tied?.(at(r[j + 1]), at(r[j]))) j++; for (let q = i; q <= j; q++) { const k = +r[q].slice(1); sum[k] += (i + j) / 2 + 1; if (!i) win[k] += 1 / (j + 1); } i = j + 1; } }
console.log(id, "mean place by seat (fair", (n + 1) / 2 + "):", sum.map((x) => (x / N).toFixed(2)).join(" "), " se", (Math.sqrt((n * n - 1) / 12 / N)).toFixed(2), " wins", win.map((x) => x.toFixed(0)).join(" "));
