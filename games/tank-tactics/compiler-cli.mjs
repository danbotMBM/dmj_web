// Tank Tactics: command-line bridge for the Go backend's compiler.
// The game's own validator and vocabulary are the single source of truth, so
// the backend runs them through Node instead of keeping a second copy.
//
//   node compiler-cli.mjs vocab      -> reference of the whole spec vocabulary
//   node compiler-cli.mjs examples   -> worked examples (English source + spec JSON)
//   node compiler-cli.mjs validate   -> reads a spec on stdin, prints a JSON report

import {
  SPEC_VERSION, STANCES, READINGS, CURVES, SIGNATURES, MINE_STYLES, MOVE_STYLES, HABIT_RESPONSES, BREAKING,
  validateSpec, describeFull,
} from "./temperament.js";
import { EXAMPLE_SPECS } from "./spec-examples.js";
import { T, TPS } from "./sim.js";

// Compact on purpose: every line here is read on every build.
function vocab() {
  const out = [];
  out.push("Stance kinds (what the tank is trying to do):");
  for (const [k, d] of Object.entries(STANCES)) out.push(`- ${k}: ${d}`);
  out.push("Readings (for stance `when` and habit triggers; the tank sees the enemy 200 ms late):");
  for (const [k, d] of Object.entries(READINGS)) out.push(`- ${k}: ${d}`);
  out.push(`Curves: ${CURVES.join(", ")}.`);
  out.push(`Signatures: ${SIGNATURES.join(", ")}. Mine styles: ${MINE_STYLES.join(", ")}. Movement styles: ${MOVE_STYLES.join(", ")}.`);
  out.push("Habit channels and responses: " + Object.entries(HABIT_RESPONSES).map(([c, rs]) => `${c}: ${rs.join(", ")}`).join("; ") + ".");
  out.push(`Breaking point triggers: ${BREAKING.join(", ")}.`);
  out.push("Limits: 6 stances, 3 `when` entries per stance, 6 habits; traits -3..3 except preferred_range 2..14 tiles; habit duration_s 0.2..3; rank and priority 1..3; weight 0..3.");
  out.push(`Arena 21x13 tiles. Tank ${T.tankSpeed * 60} tiles/s, shell ${(T.bulletSpeed * 60).toFixed(1)} tiles/s, ${T.bounces} bounce, one shot per 0.2 s. Each shot adds ${T.heatPerShot * 100}% heat (cools ${Math.round(T.heatCool * TPS * 100)}%/s); at 100% the tank overheats: no firing and ${T.overheatSpeed * 100}% speed until heat is back to 0 (${(1 / (T.overheatCool * TPS)).toFixed(1)} s). ${T.mineCap} mines (arm 1 s, blast ${T.mineBlast} tiles hurts every tank including its owner). Firing slows the tank toward the shot for 0.25 s. Best of 3 rounds of 90 s.`);
  return out.join("\n");
}

function examples() {
  return EXAMPLE_SPECS.map(({ text, spec }) =>
    `<example>\n<instructions>\n${text}\n</instructions>\n<spec>\n${JSON.stringify(spec)}\n</spec>\n</example>`).join("\n\n");
}

const KNOWN = new Set(["spec_version", "name", "traits", "signature", "style", "stances", "habits", "breaking_point"]);

function validate(text) {
  let o;
  try { o = JSON.parse(text); } catch (e) { return { ok: false, notes: [], errors: [`not valid JSON: ${e.message}`] }; }
  if (!o || typeof o !== "object" || Array.isArray(o)) return { ok: false, notes: [], errors: ["the spec must be one JSON object"] };
  const notes = [];
  for (const k of Object.keys(o)) if (!KNOWN.has(k)) notes.push(`unknown field ${k} ignored`);
  if (!Array.isArray(o.stances) || !o.stances.length) notes.push("no stances given");
  for (const k of ["aggression", "patience", "risk_tolerance", "fire_discipline", "ammo_reserve", "erraticness", "preferred_range", "mine_style", "movement_style"])
    if (o.traits?.[k] === undefined) notes.push(`trait ${k} missing (default used)`);
  const r = validateSpec({ ...o, spec_version: SPEC_VERSION });
  const spec = { ...r.spec };
  delete spec.name;
  // signature null is fine; the rest of validateSpec's notes say what it dropped
  return { ok: true, notes: [...notes, ...r.notes], errors: [], tactics: spec, readable: describeFull(r.spec) };
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

const cmd = process.argv[2];
if (cmd === "vocab") process.stdout.write(vocab());
else if (cmd === "examples") process.stdout.write(examples());
else if (cmd === "validate") process.stdout.write(JSON.stringify(validate(await readStdin())));
else {
  process.stderr.write("usage: node compiler-cli.mjs vocab | examples | validate < spec.json\n");
  process.exit(2);
}
