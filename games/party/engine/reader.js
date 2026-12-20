// Offline instruction reader: plain keyword matching, used when the AI compiler
// is unreachable or slow. Cruder than the model, but instant and always there.
import { COLORS, validateSpec, emptySpec } from "./brain.js";

const NEG = /\b(don'?t|do not|never|avoid|no|not|stop|without|less)\b/;
const STRONG = /\b(always|super|very|really|extremely|as .* as possible|all out|only|max(imum)?|insanely|totally)\b/;
const FRIEND = /\b(ally|allies|friend|team up|work with|protect|spare|leave .* alone|don'?t (hit|attack|touch|target|shoot|ram)|avoid|stay away)\b/;
const has = (text, words) => (words || []).some((w) => new RegExp(`\\b${w}`, "i").test(text));

export function readInstructions(man, text) {
  const raw = emptySpec(man);
  const t = String(text || "").toLowerCase().replace(/[’‘]/g, "'");
  const clauses = t.split(/[.;!\n]|,| and then | then | but /).map((c) => c.trim()).filter(Boolean);
  // "if we're losing, tackle everyone": a condition with no action of its own belongs to what follows
  for (let i = clauses.length - 2; i >= 0; i--) if (/^(if|when|whenever|once|while|until|after)\b/.test(clauses[i]) && !Object.values(man.actions).some((a) => has(clauses[i], a.words))) clauses.splice(i, 2, clauses[i] + " " + clauses[i + 1]);
  const noted = new Set();
  for (const c of clauses) {
    const neg = NEG.test(c), k = STRONG.test(c) ? 3 : 2;
    for (const [d, def] of Object.entries(man.dials)) {
      if (has(c, def.up)) raw.dials[d] += neg ? -k : k;
      if (has(c, def.down)) raw.dials[d] += neg ? k : -k;
    }
    for (const col of COLORS) {
      if (!new RegExp(`\\b${col}\\b`).test(c)) continue;
      if (FRIEND.test(c)) raw.ally = col; else raw.rival = col;
    }
    if (/\b(leader|(?<!(when|if|while|we're|we are|i'm|i am) )winning|first place|in the lead|richest)\b/.test(c)) raw.target = "leader";
    else if (/\b(weak\w*|hurt|damaged|smallest|easy)\b/.test(c)) raw.target = "weakest";
    else if (/\b(strong\w*|biggest|toughest)\b/.test(c)) raw.target = "strongest";
    else if (/\b(nearest|closest|whoever is (near|close))\b/.test(c)) raw.target = "nearest";

    const acts = Object.entries(man.actions).filter(([, a]) => has(c, a.words)).map(([id]) => id);
    if (!neg) for (const a of acts) raw.quotes.push({ text: c, action: a });
    const cond = /\b(when|if|once|while|after|near the end|at the end|until)\b/.test(c);
    const reading = cond && Object.entries(man.readings).find(([, r]) => has(c, r.words));
    if (reading && acts.length) {
      const [id, r] = reading, num = c.match(/\d+(\.\d+)?/);
      const high = has(c, r.highWords) ? true : has(c, r.lowWords) ? false : !!r.high;
      raw.orders.push({ reading: id, op: high ? "at_least" : "at_most", value: num ? +num[0] : r.mid, action: acts[acts.length - 1], strength: k });
    } else if (/\b(start|first|begin|early|right away|opening)\b/.test(c) && acts.length && !neg) raw.opening = acts[0];
    else for (const a of acts) { (neg ? raw.avoid : raw.favor).push(a); noted.add(a); }
  }
  const spec = validateSpec(man, raw);
  spec.summary = describe(man, spec);
  return spec;
}

/** A plain sentence for a spec, for the phone. */
export function describe(man, s) {
  const bits = [];
  for (const [d, v] of Object.entries(s.dials)) if (Math.abs(v) >= 1) bits.push(`${v > 0 ? (v > 2 ? "very high" : "high") : v < -2 ? "very low" : "low"} ${d.replace(/_/g, " ")}`);
  if (s.favor.length) bits.push("likes to " + s.favor.map((a) => man.actions[a].label).join(", "));
  if (s.avoid.length) bits.push("avoids: " + s.avoid.map((a) => man.actions[a].label).join(", "));
  if (s.rival) bits.push(`${s.favor?.includes("copy") ? "copying" : "out to get"} ${s.rival}`);
  if (s.ally) bits.push(`goes easy on ${s.ally}`);
  if (s.target !== "any") bits.push(`goes for the ${s.target}`);
  if (s.orders.length) bits.push(`${s.orders.length} special order${s.orders.length > 1 ? "s" : ""}`);
  return bits.length ? (bits.join("; ") + ".").replace(/^./, (c) => c.toUpperCase()) : "Plays it straight.";
}
