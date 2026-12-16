// Tank Tactics — rule-list vocabulary, validator, readable view, presets.
//
// A Tactics is
//   { name, vars?: { name: start | { start, keep } }, update?: { var: expr },
//     rules: [{ when: [cond...], do?: action, then?: action, set?: { var: expr } }] }
// Each condition / action is a single-key object: { "enemy_closer_than": { "tiles": 5 } }.
// Any number in a condition or action can instead be an expression (see expr.js),
// and { "check": expr } is a condition that holds when the expression isn't 0.
// The validator is the only gate between compiled JSON and the engine: anything
// outside this vocabulary is dropped, numbers are clamped, and a Tactics whose
// worst-case work per decision is over budget is refused.

import { compile, exprEn, hooks, fin, EXPR_LIMITS, OPS, AGGS } from "./expr.js";

export const LIMITS = { rules: 24, modes: 4, nameLen: 40 };

const num = (lo, hi, def) => ({ type: "num", lo, hi, def });

// param spec: name -> num | enum list | "mode"
export const CONDITIONS = {
  can_see_enemy: { params: {}, en: () => "I can see them" },
  can_bank_hit_enemy: { params: {}, en: () => "I can hit them off a wall" },
  enemy_can_see_me: { params: {}, en: () => "they can see me" },
  enemy_closer_than: { params: { tiles: num(1, 25, 5) }, en: (p) => `they're within ${p.tiles} tiles` },
  enemy_farther_than: { params: { tiles: num(1, 25, 8) }, en: (p) => `they're more than ${p.tiles} tiles away` },
  enemy_bullets_out: { params: { at_least: num(0, 5, null), at_most: num(0, 5, null) }, en: (p) => countEn("they have", p, "shots in the air") },
  my_bullets_out: { params: { at_least: num(0, 5, null), at_most: num(0, 5, null) }, en: (p) => countEn("I have", p, "shots in the air") },
  bullet_about_to_hit_me: { params: {}, en: () => "a bullet is about to hit me" },
  i_am_in_cover: { params: {}, en: () => "I'm behind a wall" },
  enemy_in_cover: { params: {}, en: () => "they're hiding" },
  enemy_coming_at_me: { params: {}, en: () => "they rush me" },
  enemy_near_my_mine: { params: {}, en: () => "they're near my mine" },
  can_shoot_mine: { params: { whose: ["theirs", "mine"] }, en: (p) => p.whose === "mine" ? "I can shoot my mine while they're in its blast" : "I can shoot one of their mines" },
  i_can_place_mine: { params: {}, en: () => "I have a mine available" },
  time_left_under: { params: { seconds: num(1, 90, 20) }, en: (p) => `less than ${p.seconds}s are left` },
  round_is: { params: { n: num(1, 3, 1) }, en: (p) => `it's round ${p.n}` },
  i_am_winning: { params: {}, en: () => "I'm winning" },
  i_am_losing: { params: {}, en: () => "I'm losing" },
  tied: { params: {}, en: () => "the score is tied" },
  in_mode: { params: { name: "mode" }, en: (p) => `I'm in ${p.name} mode` },
  check: { params: "expr", en: (e) => exprEn(e) },
};

export const ACTIONS = {
  shoot: { params: {}, en: () => "shoot straight at them" },
  bank_shot: { params: {}, en: () => "fire the best bank shot" },
  lead_shot: { params: {}, en: () => "shoot where they're heading" },
  block_bullet: { params: {}, en: () => "shoot down the incoming bullet" },
  dodge: { params: {}, en: () => "dodge" },
  take_cover: { params: {}, en: () => "take cover" },
  peek: { params: {}, en: () => "peek out, take a shot if it's clear, and duck back" },
  charge: { params: { style: ["direct", "flank_left", "flank_right"] }, en: (p) => p.style === "direct" ? "charge at them" : `flank ${p.style === "flank_left" ? "left" : "right"}` },
  back_off: { params: {}, en: () => "back off" },
  hold: { params: {}, en: () => "hold position" },
  place_mine: { params: { where: ["here", "in_the_gap", "at_cover"] }, en: (p) => `place a mine ${p.where.replace(/_/g, " ")}` },
  bait: { params: {}, en: () => "show myself, then duck out of sight" },
  switch_mode: { params: { name: "mode" }, en: (p) => `switch to ${p.name} mode` },
  move_to: { params: { x: num(0, 21, 10.5), y: num(0, 13, 6.5), within: num(0.3, 5, 0.6) }, en: (p) => `drive to (${p.x}, ${p.y})` },
  move_dir: { params: { angle: num(-360, 360, 0) }, en: (p) => `drive toward ${p.angle}°` },
  keep_distance: { params: { tiles: num(1, 20, 6) }, en: (p) => `keep ${p.tiles} tiles from them` },
  strafe: { params: { dir: ["left", "right"] }, en: (p) => `circle ${p.dir} around them` },
  aim: { params: { angle: num(-360, 360, 0) }, en: (p) => `aim at ${p.angle}°` },
  fire: { params: { angle: num(-360, 360, 0) }, en: (p) => `fire at ${p.angle}°` },
  fire_at: { params: { x: num(0, 21, 10.5), y: num(0, 13, 6.5) }, en: (p) => `fire at (${p.x}, ${p.y})` },
  detonate_mine: { params: {}, en: () => "detonate my older mine" },
  shoot_mine: { params: { whose: ["theirs", "mine"] }, en: (p) => p.whose === "mine" ? "shoot my mine to blow them up" : "shoot their mine out of the way" },
};

// Numbers stored as expressions are shown as their English.
const show = (p) => {
  if (!p || typeof p !== "object") return p;
  const o = {};
  for (const [k, v] of Object.entries(p)) o[k] = typeof v === "object" && v !== null ? exprEn(v) : v;
  return o;
};
export const condEn = (c) => { const [n, p] = entry(c); return n === "check" ? exprEn(p) : CONDITIONS[n].en(show(p)); };
const actEn = (a) => { const [n, p] = entry(a); return ACTIONS[n].en(show(p)); };
hooks.condEn = condEn;

function countEn(who, p, what) {
  const n = (k) => `${k} ${k === 1 ? what.replace("shots", "shot") : what}`;
  if (p.at_least != null && p.at_most != null) return `${who} ${p.at_least}–${p.at_most} ${what}`;
  if (p.at_most === 0) return `${who} no ${what}`;
  if (p.at_least != null) return `${who} at least ${n(p.at_least)}`;
  if (p.at_most != null) return `${who} at most ${n(p.at_most)}`;
  return `${who} any ${what}`;
}

// Accept "in the gap" / "flank left" etc. as well as snake_case.
const norm = (v) => String(v).trim().toLowerCase().replace(/[\s-]+/g, "_");

function single(obj) {
  if (typeof obj === "string") return [norm(obj), {}];
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return [null, null];
  const keys = Object.keys(obj);
  if (keys.length !== 1) return [null, null];
  return [norm(keys[0]), obj[keys[0]]];
}

function cleanParams(kind, name, spec, raw, notes, modes, cx) {
  const out = {};
  const keys = Object.keys(spec.params);
  // `{ "in_mode": "attack" }` / `{ "charge": "direct" }`: bare value fills the only param
  if (raw != null && typeof raw !== "object" && keys.length === 1) raw = { [keys[0]]: raw };
  if (raw == null || typeof raw !== "object") raw = {};
  for (const k of keys) {
    const ps = spec.params[k];
    let v = raw[k];
    if (ps === "mode") {
      v = norm(v ?? "default").slice(0, 20) || "default";
      modes.add(v);
      out[k] = v;
    } else if (Array.isArray(ps)) {
      v = v == null ? ps[0] : norm(v);
      if (!ps.includes(v)) { notes.push(`${name}: unknown ${k} "${raw[k]}", used "${ps[0]}"`); v = ps[0]; }
      out[k] = v;
    } else {
      if (v == null || v === "") { if (ps.def != null) out[k] = ps.def; continue; }
      if (typeof v !== "number" && !(typeof v === "string" && v.trim() !== "" && isFinite(Number(v)))) {
        // an expression: checked here, worked out (and clamped to the range) each decision
        const e = cx.expr(v, `${name} ${k}`);
        out[k] = typeof e === "number" ? Math.max(ps.lo, Math.min(ps.hi, e)) : e;
        continue;
      }
      let n = Number(v);
      if (!isFinite(n)) { notes.push(`${name}: ${k} isn't a number`); if (ps.def != null) out[k] = ps.def; continue; }
      const c = Math.max(ps.lo, Math.min(ps.hi, Math.round(n * 10) / 10));
      if (c !== n) notes.push(`${name}: ${k} clamped to ${c}`);
      out[k] = c;
    }
  }
  for (const k of Object.keys(raw)) if (!keys.includes(k)) notes.push(`${name}: ignored "${k}"`);
  return out;
}

function cleanAction(raw, notes, modes, cx) {
  const [name, params] = single(raw);
  if (!name || !ACTIONS[name]) { notes.push(`dropped unknown action ${JSON.stringify(raw)}`); return null; }
  return { [name]: cleanParams("action", name, ACTIONS[name], params, notes, modes, cx) };
}

const isExprKey = (k) => { const n = norm(k); return !!(OPS[n] || AGGS[n] || /^[<>=!&|+\-*\/%]+$/.test(k.trim())); };

// A condition: a named one, { check: expr }, or a bare operator object (treated as a check).
function cleanCond(c, notes, modes, cx, where, allowCheck = true) {
  if (c && typeof c === "object" && !Array.isArray(c) && Object.keys(c).length === 1) {
    const k = Object.keys(c)[0];
    if (allowCheck && norm(k) === "check") return { check: cx.expr(c[k], where) };
    if (allowCheck && !CONDITIONS[norm(k)] && isExprKey(k)) return { check: cx.expr(c, where) };
  }
  const [name, params] = single(c);
  if (!name || !CONDITIONS[name] || name === "check") { notes.push(`${where}: dropped unknown condition ${JSON.stringify(c)}`); return null; }
  return { [name]: cleanParams("condition", name, CONDITIONS[name], params, notes, modes, cx) };
}

const VAR_RE = /^[a-z_][a-z0-9_]*$/;

// { var: expr } -> [[var, compiled], ...] in the order written
function cleanSets(raw, cx, where, max) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) { if (raw != null) cx.notes.push(`${where}: "set" must be an object of variable: expression`); return []; }
  const out = [];
  for (const [k, v] of Object.entries(raw)) {
    const n = norm(k);
    if (!cx.vars.has(n)) { cx.notes.push(`${where}: unknown variable "${k}" ignored`); continue; }
    if (out.length >= max) { cx.notes.push(`${where}: at most ${max} assignments, the rest ignored`); break; }
    out.push([n, cx.expr(v, `${where} ${n}`)]);
  }
  return out;
}

// Returns { tactics, notes, errors, stats }. errors non-empty => unusable.
export function validate(input) {
  const notes = [], errors = [];
  let obj = input;
  if (typeof input === "string") {
    try { obj = JSON.parse(input); } catch (e) { return { tactics: null, notes, errors: ["Not valid JSON: " + e.message] }; }
  }
  if (!obj || typeof obj !== "object") return { tactics: null, notes, errors: ["Tactics must be a JSON object"] };
  const rawRules = Array.isArray(obj.rules) ? obj.rules : [];
  if (!rawRules.length) errors.push("Tactics needs at least one rule");
  const modes = new Set();

  // variables: declared ones, plus any a "set"/"update" writes to
  const vars = {};
  const declare = (k, v, why) => {
    const n = norm(k);
    if (vars[n]) return;
    if (!VAR_RE.test(n) || n.length > EXPR_LIMITS.nameLen) { notes.push(`variable name "${k}" not allowed (letters, digits, _; max ${EXPR_LIMITS.nameLen})`); return; }
    if (Object.keys(vars).length >= EXPR_LIMITS.vars) { notes.push(`at most ${EXPR_LIMITS.vars} variables, "${k}" ignored`); return; }
    let start = 0, keep = "round";
    if (v && typeof v === "object") { start = Number(v.start ?? v.value ?? 0); keep = norm(v.keep ?? "round") === "match" ? "match" : "round"; }
    else if (v != null) start = Number(v);
    if (!Number.isFinite(start)) { notes.push(`variable ${n}: start isn't a number, used 0`); start = 0; }
    vars[n] = { start: fin(start), keep };
    if (why) notes.push(`variable "${n}" wasn't declared, added (starts at 0)`);
  };
  if (obj.vars && typeof obj.vars === "object" && !Array.isArray(obj.vars)) for (const [k, v] of Object.entries(obj.vars)) declare(k, v);
  for (const src of [obj.update, ...rawRules.map((r) => r && r.set)]) {
    if (src && typeof src === "object" && !Array.isArray(src)) for (const k of Object.keys(src)) declare(k, null, true);
  }

  let cost = 0, nodes = 0;
  const cx = {
    notes, vars: new Set(Object.keys(vars)),
    expr(raw, where) {
      const r = compile(raw, { vars: this.vars, notes, modes, checkCond: (c) => cleanCond(c, notes, modes, cx, where, false) }, where);
      cost += r.cost; nodes += r.nodes;
      return r.e;
    },
  };

  const update = cleanSets(obj.update, cx, "update", EXPR_LIMITS.updates);
  const rules = [];
  for (const [i, r] of rawRules.entries()) {
    if (rules.length >= LIMITS.rules) { notes.push(`only the first ${LIMITS.rules} rules are kept`); break; }
    if (!r || typeof r !== "object") { notes.push(`rule ${i + 1} isn't an object, dropped`); continue; }
    const where = `rule ${i + 1}`;
    const when = [];
    for (const c of Array.isArray(r.when) ? r.when : r.when ? [r.when] : []) {
      const cc = cleanCond(c, notes, modes, cx, where);
      if (cc) when.push(cc);
    }
    const set = cleanSets(r.set, cx, where, EXPR_LIMITS.setsPerRule);
    const rule = { when };
    if (r.do != null) {
      const act = cleanAction(r.do, notes, modes, cx);
      if (act) rule.do = act;
    }
    if (!rule.do && !set.length) { notes.push(`${where} has no usable action or "set", dropped`); continue; }
    if (rule.do && r.then) { const th = cleanAction(r.then, notes, modes, cx); if (th) rule.then = th; }
    if (set.length) rule.set = set;
    rules.push(rule);
  }
  if (modes.size > LIMITS.modes) errors.push(`At most ${LIMITS.modes} modes (found ${modes.size})`);
  const acting = rules.filter((r) => r.do);
  if (rules.length && (!acting.length || acting[acting.length - 1].when.length)) {
    rules.push({ when: [], do: { hold: {} } });
    notes.push("added a fallback rule: hold position");
  }
  if (nodes > EXPR_LIMITS.totalNodes) errors.push(`Expressions too big: ${nodes} parts in all (max ${EXPR_LIMITS.totalNodes})`);
  if (cost > EXPR_LIMITS.costBudget) errors.push(`Too much work per decision: worst case ${cost} units (budget ${EXPR_LIMITS.costBudget}). Path distances, bank shots and list operators are the expensive parts.`);
  const name = String(obj.name || "Untitled").slice(0, LIMITS.nameLen);
  const stats = { cost, budget: EXPR_LIMITS.costBudget, nodes, vars: Object.keys(vars).length };
  const tactics = errors.length ? null : { version: 2, name, vars, update, rules, cost };
  return { tactics, notes, errors, stats };
}

const entry = (o) => { const k = Object.keys(o)[0]; return [k, o[k]]; };

const setsEn = (sets) => sets.map(([n, e]) => `${n} = ${exprEn(e)}`).join(", ");

// One line per rule (index-aligned with tactics.rules).
export function readable(tactics) {
  return tactics.rules.map((r) => {
    const conds = r.when.map(condEn);
    const lead = conds.length ? `If ${conds.join(" and ")}` : "Otherwise";
    if (!r.do) return `${conds.length ? lead : "Always"} → set ${setsEn(r.set)}, and keep checking.`;
    let act = actEn(r.do);
    if (r.then) act += `, then ${actEn(r.then)}`;
    if (r.set) act += `; set ${setsEn(r.set)}`;
    return `${lead} → ${act}.`;
  });
}

// What the Tactics remembers and works out before the rules run.
export function readableSetup(tactics) {
  const out = [];
  const v = Object.entries(tactics.vars || {});
  if (v.length) out.push("Remembers: " + v.map(([n, d]) => `${n} (starts at ${d.start}${d.keep === "match" ? ", kept all match" : ""})`).join(", ") + ".");
  if (tactics.update && tactics.update.length) out.push(`Every decision: ${setsEn(tactics.update)}.`);
  return out;
}

// ---------------------------------------------------------------- presets
// Built-in practice Tactics, loosely modelled on the original game's tank
// personalities. All of them run under the same engine limits.
export const PRESETS = {
  ambush: {
    version: 1, name: "Patient Ambush",
    rules: [
      { when: [{ bullet_about_to_hit_me: {} }], do: { dodge: {} } },
      { when: [{ enemy_coming_at_me: {} }, { i_can_place_mine: {} }], do: { place_mine: { where: "here" } }, then: { back_off: {} } },
      { when: [{ enemy_bullets_out: { at_least: 3 } }], do: { switch_mode: { name: "attack" } } },
      { when: [{ in_mode: { name: "attack" } }, { can_see_enemy: {} }], do: { shoot: {} } },
      { when: [{ in_mode: { name: "attack" } }, { can_bank_hit_enemy: {} }], do: { bank_shot: {} } },
      { when: [{ in_mode: { name: "attack" } }], do: { charge: { style: "direct" } } },
      { when: [], do: { take_cover: {} } },
    ],
  },
  turtle: {
    version: 1, name: "Turtle",
    rules: [
      { when: [{ bullet_about_to_hit_me: {} }], do: { block_bullet: {} } },
      { when: [{ can_bank_hit_enemy: {} }, { my_bullets_out: { at_most: 1 } }], do: { bank_shot: {} } },
      { when: [{ i_am_in_cover: {} }], do: { hold: {} } },
      { when: [], do: { take_cover: {} } },
    ],
  },
  rusher: {
    version: 1, name: "Rusher",
    rules: [
      { when: [{ bullet_about_to_hit_me: {} }], do: { dodge: {} } },
      { when: [{ can_shoot_mine: { whose: "theirs" } }], do: { shoot_mine: { whose: "theirs" } }, then: { charge: { style: "direct" } } },
      { when: [{ can_see_enemy: {} }, { enemy_closer_than: { tiles: 8 } }], do: { lead_shot: {} }, then: { charge: { style: "direct" } } },
      { when: [{ can_see_enemy: {} }], do: { shoot: {} }, then: { charge: { style: "flank_left" } } },
      { when: [], do: { charge: { style: "flank_left" } } },
    ],
  },
  trapper: {
    version: 1, name: "Mine Trapper",
    rules: [
      { when: [{ bullet_about_to_hit_me: {} }], do: { dodge: {} } },
      { when: [{ enemy_coming_at_me: {} }, { i_can_place_mine: {} }], do: { place_mine: { where: "here" } }, then: { back_off: {} } },
      { when: [{ round_is: { n: 1 } }, { i_can_place_mine: {} }, { enemy_farther_than: { tiles: 7 } }], do: { place_mine: { where: "in_the_gap" } } },
      { when: [{ can_shoot_mine: { whose: "mine" } }], do: { shoot_mine: { whose: "mine" } } },
      { when: [{ enemy_closer_than: { tiles: 5 } }], do: { back_off: {} } },
      { when: [{ can_see_enemy: {} }], do: { shoot: {} } },
      { when: [], do: { hold: {} } },
    ],
  },
  baiter: {
    version: 1, name: "Baiter",
    rules: [
      { when: [{ bullet_about_to_hit_me: {} }], do: { dodge: {} } },
      { when: [{ enemy_bullets_out: { at_least: 3 } }, { can_see_enemy: {} }], do: { shoot: {} }, then: { charge: { style: "direct" } } },
      { when: [{ enemy_bullets_out: { at_least: 3 } }], do: { charge: { style: "flank_right" } } },
      { when: [], do: { bait: {} } },
    ],
  },
  sniper: {
    version: 1, name: "Sniper",
    rules: [
      { when: [{ bullet_about_to_hit_me: {} }], do: { dodge: {} } },
      { when: [{ enemy_closer_than: { tiles: 6 } }], do: { back_off: {} } },
      { when: [{ can_see_enemy: {} }], do: { lead_shot: {} } },
      { when: [{ can_bank_hit_enemy: {} }], do: { bank_shot: {} } },
      { when: [], do: { peek: {} } },
    ],
  },
};

// Hand-compiled stand-ins for the stage-2 LLM compiler: what it should produce
// for a given English text, plus the notes it should return about anything it
// had to approximate or drop.
PRESETS.mood_reader = {
  version: 1, name: "Mood Reader",
  rules: [
    // defence first: spend the reserve shells on incoming fire, and get out of the way
    { when: [{ bullet_about_to_hit_me: {} }], do: { block_bullet: {} }, then: { dodge: {} } },
    // start aggressive
    { when: [{ in_mode: { name: "default" } }], do: { switch_mode: { name: "aggressive" } } },
    // read the enemy: rushing or shooting a lot = aggressive -> I defend
    { when: [{ in_mode: { name: "aggressive" } }, { enemy_coming_at_me: {} }], do: { switch_mode: { name: "defensive" } } },
    { when: [{ in_mode: { name: "aggressive" } }, { enemy_bullets_out: { at_least: 3 } }], do: { switch_mode: { name: "defensive" } } },
    // hiding, or quiet and far away = passive -> I attack
    { when: [{ in_mode: { name: "defensive" } }, { enemy_in_cover: {} }], do: { switch_mode: { name: "aggressive" } } },
    { when: [{ in_mode: { name: "defensive" } }, { enemy_bullets_out: { at_most: 0 } }, { enemy_farther_than: { tiles: 8 } }], do: { switch_mode: { name: "aggressive" } } },
    // defensive: retreat, laying a mine as I go
    { when: [{ in_mode: { name: "defensive" } }, { enemy_closer_than: { tiles: 6 } }, { i_can_place_mine: {} }], do: { place_mine: { where: "here" } }, then: { back_off: {} } },
    { when: [{ in_mode: { name: "defensive" } }, { enemy_closer_than: { tiles: 6 } }], do: { back_off: {} } },
    { when: [{ in_mode: { name: "defensive" } }, { can_see_enemy: {} }, { my_bullets_out: { at_most: 1 } }], do: { shoot: {} }, then: { take_cover: {} } },
    { when: [{ in_mode: { name: "defensive" } }], do: { take_cover: {} } },
    // aggressive: only 2 shells in the air on offence
    { when: [{ can_see_enemy: {} }, { my_bullets_out: { at_most: 1 } }], do: { lead_shot: {} }, then: { charge: { style: "direct" } } },
    { when: [{ can_bank_hit_enemy: {} }, { my_bullets_out: { at_most: 1 } }], do: { bank_shot: {} }, then: { charge: { style: "flank_left" } } },
    { when: [], do: { charge: { style: "direct" } } },
  ],
};

// Uses variables and expressions: keeps a running "aggro" score of the enemy
// from what it sees, and a match-long average of it, and reacts to both.
PRESETS.grudge = {
  name: "Grudge Keeper",
  vars: { aggro: 0, style: { start: 2, keep: "match" } },
  update: {
    aggro: { clamp: [{ add: [
      { mul: ["aggro", 0.97] },
      { if: [{ "<": ["enemy.last_shot_ago", 0.15] }, 1.5, 0] },
      { if: [{ ">": ["enemy.approach", 1.2] }, 0.4, 0] },
      { if: [{ "<": ["enemy.aim_off", 12] }, 0.2, 0] },
    ] }, 0, 10] },
    style: { add: [{ mul: ["style", 0.998] }, { mul: ["aggro", 0.002] }] },
  },
  rules: [
    { when: [{ check: { "<": ["threat.soonest", 0.8] } }], do: { block_bullet: {} }, then: { dodge: {} } },
    // they're next to my older mine: set it off before they drive past
    { when: [{ check: { and: ["me.can_detonate",
        { "<": [{ best: { of: "my_mines", by: "it.age", highest: true, value: "it.enemy_distance" } }, 1.7] }] } }],
      do: { detonate_mine: {} } },
    { when: [{ check: { ">": ["aggro", { add: [3, "style"] }] } }, { enemy_closer_than: { tiles: 6 } }, { i_can_place_mine: {} }],
      do: { place_mine: { where: "here" } }, then: { keep_distance: { tiles: 8 } } },
    { when: [{ check: { ">": ["aggro", { add: [3, "style"] }] } }, { can_see_enemy: {} }, { my_bullets_out: { at_most: 1 } }],
      do: { lead_shot: {} }, then: { keep_distance: { tiles: { clamp: [{ add: [4, "aggro"] }, 5, 10] } } } },
    { when: [{ check: { ">": ["aggro", { add: [3, "style"] }] } }], do: { keep_distance: { tiles: { clamp: [{ add: [4, "aggro"] }, 5, 10] } } } },
    // calm enemy: hunt them down from where I last saw them
    { when: [{ check: { ">": ["enemy.seen_ago", 1.5] } }],
      do: { move_to: { x: "enemy.last_seen_x", y: "enemy.last_seen_y", within: 1.5 } } },
    { when: [{ can_see_enemy: {} }], do: { lead_shot: {} }, then: { strafe: { dir: "left" } } },
    { when: [{ can_bank_hit_enemy: {} }], do: { bank_shot: {} } },
    { when: [], do: { charge: { style: "flank_right" } } },
  ],
};

export const PRESET_SOURCES = {
  grudge: {
    text: "Keep a running score of how aggressive they are: it jumps when they fire, rises when they drive at me or point their gun at me, and fades over time. Also remember their average across the whole match. When the score is above their usual, keep my distance (further the angrier they are), drop mines when they get close, and blow up my mine if they come near it. When they're calm, hunt them from where I last saw them, strafing while I shoot.",
    notes: [
      "\"aggro\" is updated every decision (10 times a second): ×0.97 fade, +1.5 for a shot seen in the last 0.15 s, +0.4 while they close in faster than 1.2 tiles/s, +0.2 while their gun points within 12° of me; kept between 0 and 10.",
      "\"Their usual\" is \"style\", a slow average of aggro that is kept across rounds; the trigger is aggro > 3 + style.",
      "Remote detonation only sets off the older mine, so the check looks at the oldest of my mines.",
    ],
  },
  mood_reader: {
    text: "Switch between aggressive and defensive modes depending on the perceived aggression of the enemy. When shooting only use 2 bullets offensively and use the other 3 as defense. Also when retreating lay a mine.",
    notes: [
      "\"Perceived aggression\" has no direct condition. Read as: they rush me, or have 3+ shells out → aggressive enemy, so I go defensive; they hide, or are far away with no shells out → passive, so I go aggressive.",
      "Took \"depending on\" to mean the opposite of the enemy (they attack, I defend). Say \"match their aggression\" for the other reading.",
      "Bullets aren't tagged offence/defence, so \"2 offensive\" became: only fire at them while I have at most 1 shell out. Blocking incoming shells can use all 5.",
      "\"Retreating\" = backing off when they're within 6 tiles in defensive mode; a mine is dropped as it starts backing off if one is available.",
    ],
  },
};
