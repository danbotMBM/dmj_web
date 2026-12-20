// Tank Tactics: command-line bridge for the Go backend's compiler.
// The game's own validator and vocabulary are the single source of truth, so
// the backend runs them through Node instead of keeping a second copy.
//
//   node compiler-cli.mjs vocab      -> markdown reference of the whole vocabulary
//   node compiler-cli.mjs examples   -> worked examples (English source + Tactics JSON)
//   node compiler-cli.mjs validate   -> reads Tactics JSON on stdin, prints a JSON report

import { CONDITIONS, ACTIONS, LIMITS, EXAMPLES, EXAMPLE_SOURCES, validate, readable, readableSetup } from "./tactics.js";
import { REFS, ITEM_REFS, COLLECTIONS, OPS, AGGS, EXPR_LIMITS } from "./expr.js";
import { MAPS, T } from "./sim.js";

// Compact on purpose: every line here is read on every build.
const brief = (ps) => {
  if (ps === "expr") return "(expr)";
  const parts = Object.entries(ps).map(([k, p]) =>
    p === "mode" ? `${k}:mode` : Array.isArray(p) ? `${k}:${p.join("|")}` : `${k}:${p.lo}..${p.hi}`);
  return parts.length ? `{${parts.join(", ")}}` : "";
};
const costed = (n, c) => (c > 1 ? `${n}(${c})` : n);

function vocab() {
  const out = [];
  out.push("Conditions: " + Object.entries(CONDITIONS).map(([n, c]) => n + brief(c.params)).join("; "));
  out.push("Actions: " + Object.entries(ACTIONS).map(([n, a]) => n + brief(a.params)).join("; "));
  const groups = {};
  for (const [n, r] of Object.entries(REFS)) {
    const [g, k] = n.split(".");
    (groups[g] ??= []).push(costed(k, r.cost));
  }
  out.push("Readings (group.name; cost in brackets if over 1):");
  for (const [g, ks] of Object.entries(groups)) out.push(`- ${g}: ${ks.join(", ")}`);
  out.push("- it (inside list operators only): " + Object.entries(ITEM_REFS).map(([n, r]) => costed(n.split(".")[1], r.cost)).join(", "));
  out.push("Meanings: peek = step out, shoot if clear, duck back; bait = show yourself then duck out of sight; enemy.approach = closing speed, positive when coming at me; enemy.aim_off = degrees their gun is off me; gaps = openings between walls; rule.last = number of the last rule run.");
  out.push("Lists (max length): " + Object.entries(COLLECTIONS).map(([n, c]) => `${n}(${c.max})`).join(", "));
  const byArity = {};
  for (const [n, o] of Object.entries(OPS)) {
    const k = o.n[0] === o.n[1] ? `${o.n[0]}` : `${o.n[0]}-${o.n[1]}`;
    (byArity[k] ??= []).push(costed(n, o.cost));
  }
  out.push("Operators by arg count: " + Object.entries(byArity).map(([k, ns]) => `${k}: ${ns.join(" ")}`).join("; ") +
    ". Aliases + - * / % < > <= >= == != && || !. Also {\"in_mode\":\"name\"}, {\"is\":{condition}}(300).");
  out.push(`List operators: {"count":{"of":list,"where":expr}}; ${Object.keys(AGGS).join(", ")}. sum/avg/min_of/max_of take value; best takes by, value, optional highest:true; any/all take where; optional default.`);
  out.push(`Limits: ${LIMITS.rules} rules, ${LIMITS.modes} modes, ${EXPR_LIMITS.vars} vars, ${EXPR_LIMITS.nodesPerExpr} parts and depth ${EXPR_LIMITS.depth} per expression, ${EXPR_LIMITS.setsPerRule} assignments per rule, cost ${EXPR_LIMITS.costBudget} per decision (a part costs 1 unless noted; a list operator costs its body times the list's max length).`);
  out.push(`Arena 21x13 tiles, y down, spawns (2,6.5) and (19,6.5). Tank ${T.tankSpeed * 60} tiles/s, shell ${(T.bulletSpeed * 60).toFixed(1)} tiles/s, ${T.bounces} bounce, ${T.bulletCap} shells (0.25 s reload per slot), ${T.mineCap} mines (arm 1 s, trigger within ${T.mineTrigger} tile of an enemy, a shell that reaches one sets it off, blast ${T.mineBlast} hurts every tank including its owner and destroys shells in it; detonate_mine sets off the older one, only when I'm outside its blast). Firing slows the tank toward the shot for 0.25 s (sideways and backward movement unaffected); one shot per 0.2 s. Best of 3 rounds of 90 s. Decides 10x a second, sees the enemy 200 ms late.`);
  return out.join("\n");
}

function examples() {
  return Object.entries(EXAMPLE_SOURCES).map(([k, src]) =>
    `<example>\n<instructions>\n${src.text}\n</instructions>\n<tactics>\n${JSON.stringify(EXAMPLES[k])}\n</tactics>\n</example>`).join("\n\n");
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

const cmd = process.argv[2];
if (cmd === "vocab") process.stdout.write(vocab());
else if (cmd === "examples") process.stdout.write(examples());
else if (cmd === "validate") {
  const r = validate(await readStdin());
  const out = { ok: !!r.tactics, notes: r.notes, errors: r.errors, stats: r.stats ?? null, tactics: r.tactics };
  if (r.tactics) out.readable = [...readableSetup(r.tactics), ...readable(r.tactics).map((l, i) => `${i + 1}. ${l}`)];
  process.stdout.write(JSON.stringify(out));
} else {
  process.stderr.write("usage: node compiler-cli.mjs vocab | examples | validate < tactics.json\n");
  process.exit(2);
}
