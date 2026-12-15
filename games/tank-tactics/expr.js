// Tank Tactics — the expression language inside a Tactics.
//
// An expression is JSON data, never code:
//   - a number (or true / false, which are 1 / 0)
//   - a name: one of the Tactics' own variables ("aggro"), or a game reading
//     ("enemy.distance", "me.shots_ready"); inside a list operator, "it.x" etc.
//   - a single-key object applying an operator: {"add": ["aggro", 1]},
//     {"<": ["enemy.distance", 5]}, {"count": {"of": "enemy_bullets", "where": ...}}
//
// There are no loops, user functions, recursion or string building. The only
// iteration is over the engine's own short lists (bullets, mines, gaps), whose
// lengths are capped, and list operators can't be nested. The validator works
// out the worst-case cost of every expression in a Tactics and refuses one that
// could go over the per-decision budget, so a decision always finishes in a
// bounded number of steps. Results are clamped and NaN becomes 0, so maths
// can't blow up either.
//
// Units: distances in tiles, speeds in tiles/s, times in seconds, angles in
// degrees (0 = right, 90 = down the screen, range -180..180).

export const EXPR_LIMITS = {
  vars: 16,             // variables per Tactics
  nameLen: 24,
  depth: 12,            // nesting depth of one expression
  nodesPerExpr: 80,
  totalNodes: 2000,     // across the whole Tactics
  costBudget: 6000,     // worst-case work units per decision, across the whole Tactics
  maxAbs: 1e6,          // every result is clamped to ±this
  setsPerRule: 6,
  updates: 16,
};

// Game readings. cost = work units (1 = trivial lookup); the engine caches the
// expensive ones per decision, but the validator charges them every time.
const R = (en, cost = 1) => ({ en, cost });
export const REFS = {
  "me.x": R("my x"), "me.y": R("my y"),
  "me.vx": R("my x speed"), "me.vy": R("my y speed"), "me.speed": R("my speed"),
  "me.heading": R("the way my hull faces"), "me.turret": R("the way my gun points"),
  "me.home_x": R("my spawn x"), "me.home_y": R("my spawn y"),
  "me.shots_ready": R("shells I can fire now"), "me.bullets_out": R("my shells in the air"),
  "me.reloading": R("my shells reloading"),
  "me.mines_out": R("my mines down"), "me.mines_left": R("mines I can lay"),
  "me.can_detonate": R("I can detonate a mine"),
  "me.in_cover": R("I'm in cover", 30), "me.visible": R("they can see me", 10),
  "me.shots_fired": R("shells I've fired this round"), "me.last_shot_ago": R("seconds since I fired"),
  "enemy.x": R("their x"), "enemy.y": R("their y"),
  "enemy.vx": R("their x speed"), "enemy.vy": R("their y speed"), "enemy.speed": R("their speed"),
  "enemy.heading": R("the way they're moving"), "enemy.turret": R("the way their gun points"),
  "enemy.alive": R("they're alive"),
  "enemy.distance": R("their distance"), "enemy.bearing": R("the direction to them"),
  "enemy.approach": R("how fast they're closing in"),
  "enemy.aim_off": R("how far their gun is off me (degrees)"),
  "enemy.visible": R("I can see them", 10), "enemy.in_cover": R("they're in cover", 30),
  "enemy.bullets_out": R("their shells in the air"), "enemy.mines_out": R("their mines down"),
  "enemy.shots_fired": R("shells they've fired this round"), "enemy.last_shot_ago": R("seconds since they fired"),
  "enemy.seen_ago": R("seconds since I last saw them"),
  "enemy.last_seen_x": R("where I last saw them (x)"), "enemy.last_seen_y": R("where I last saw them (y)"),
  "threat.count": R("shells about to hit me", 60), "threat.soonest": R("seconds until a shell hits me", 60),
  "bank.possible": R("a bank shot can hit them", 300), "bank.angle": R("the bank-shot angle", 300),
  "bank.time": R("the bank shot's flight time", 300),
  "round.n": R("the round"), "round.time": R("seconds into the round"), "round.time_left": R("seconds left"),
  "score.me": R("my round wins"), "score.enemy": R("their round wins"),
  "map.w": R("the arena width"), "map.h": R("the arena height"),
  "mode.time": R("seconds in this mode"), "rule.last": R("the last rule I ran"),
  "rule.time": R("seconds on that rule"),
};

// Readings about one item inside a list operator ("it").
export const ITEM_REFS = {
  "it.x": R("its x"), "it.y": R("its y"), "it.vx": R("its x speed"), "it.vy": R("its y speed"),
  "it.distance": R("its distance from me"), "it.enemy_distance": R("its distance from them"),
  "it.bearing": R("the direction to it"), "it.heading": R("the way it's moving"),
  "it.mine": R("it's mine"), "it.age": R("its age (s)"), "it.armed": R("it's armed"),
  "it.visible": R("I can see it", 10), "it.time_to_hit_me": R("seconds until it hits me", 30),
};

// Lists the engine exposes. max = hard cap on items visited.
export const COLLECTIONS = {
  bullets: { max: 10, en: "shells" }, my_bullets: { max: 5, en: "my shells" }, enemy_bullets: { max: 5, en: "their shells" },
  mines: { max: 4, en: "mines" }, my_mines: { max: 2, en: "my mines" }, enemy_mines: { max: 2, en: "their mines" },
  gaps: { max: 4, en: "gaps" },
};

const sym = (s) => (a) => a.join(` ${s} `);
const fn = (name) => Object.assign((a) => `${name}(${a.join(", ")})`, { isCall: true });
// n = [min args, max args]; cost = work units on top of the arguments
export const OPS = {
  add: { n: [2, 8], en: sym("+") }, sub: { n: [2, 2], en: sym("−") },
  mul: { n: [2, 8], en: sym("×") }, div: { n: [2, 2], en: sym("÷") }, mod: { n: [2, 2], en: sym("mod") },
  neg: { n: [1, 1], en: (a) => `−${a[0]}` }, abs: { n: [1, 1], en: fn("abs") },
  min: { n: [2, 8], en: fn("min") }, max: { n: [2, 8], en: fn("max") }, clamp: { n: [3, 3], en: fn("clamp") },
  round: { n: [1, 1], en: fn("round") }, floor: { n: [1, 1], en: fn("floor") }, ceil: { n: [1, 1], en: fn("ceil") },
  sqrt: { n: [1, 1], en: fn("sqrt") }, sin: { n: [1, 1], en: fn("sin") }, cos: { n: [1, 1], en: fn("cos") },
  atan2: { n: [2, 2], en: fn("atan2") }, angle_diff: { n: [2, 2], en: fn("angle between") },
  dist: { n: [4, 4], en: fn("distance") }, angle_to: { n: [4, 4], en: fn("direction") },
  lt: { n: [2, 2], en: sym("<") }, gt: { n: [2, 2], en: sym(">") }, le: { n: [2, 2], en: sym("≤") },
  ge: { n: [2, 2], en: sym("≥") }, eq: { n: [2, 2], en: sym("=") }, ne: { n: [2, 2], en: sym("≠") },
  and: { n: [2, 8], en: sym("and") }, or: { n: [2, 8], en: sym("or") }, not: { n: [1, 1], en: (a) => `not ${a[0]}` },
  if: { n: [3, 3], en: Object.assign((a) => `(if ${a[0]} then ${a[1]} else ${a[2]})`, { isCall: true }) },
  between: { n: [3, 3], en: (a) => `${a[0]} is between ${a[1]} and ${a[2]}` },
  random: { n: [2, 2], en: fn("random"), cost: 1 },
  los: { n: [4, 4], en: fn("clear line"), cost: 10 },
  wall_near: { n: [3, 3], en: fn("wall within"), cost: 4 },
  hidden_from_enemy: { n: [2, 2], en: fn("hidden from them at"), cost: 30 },
  path_dist: { n: [2, 2], en: fn("driving distance to"), cost: 400 },
  shot_hits: { n: [1, 1], en: fn("shot at angle hits them in"), cost: 120 },
};
const ALIAS = {
  "+": "add", "-": "sub", "*": "mul", "/": "div", "%": "mod", "<": "lt", ">": "gt", "<=": "le", ">=": "ge",
  "==": "eq", "=": "eq", "!=": "ne", "&&": "and", "||": "or", "!": "not", minus: "sub", plus: "add",
  times: "mul", divide: "div", less_than: "lt", greater_than: "gt", equals: "eq", angle_between: "angle_diff",
  distance: "dist", line_of_sight: "los",
};
export const AGGS = {
  count: { en: "how many" }, any: { en: "any" }, all: { en: "all" },
  sum: { en: "total" }, min_of: { en: "smallest" }, max_of: { en: "largest" }, avg: { en: "average" },
  best: { en: "best" },
};
const COND_COST = 300; // an embedded {"is": <condition>}: the bank search is the worst case
// tactics.js plugs in the English for an embedded condition
export const hooks = { condEn: () => "condition" };

export const fin = (x) => (Number.isFinite(x) ? Math.max(-EXPR_LIMITS.maxAbs, Math.min(EXPR_LIMITS.maxAbs, x)) : 0);
const norm = (v) => String(v).trim().toLowerCase().replace(/[\s-]+/g, "_");

// ---------------------------------------------------------------- compile
// env: { vars: Set, notes: [], checkCond(raw) -> cleaned | null, modes: Set }
// Returns { e, nodes, cost }. Problems become notes and the bad part becomes 0.
export function compile(raw, env, where = "") {
  const st = { nodes: 0, maxDepth: 0, env, where, item: null };
  const e = walk(raw, st, 0);
  if (st.nodes > EXPR_LIMITS.nodesPerExpr) {
    env.notes.push(`${where}: expression too big (${st.nodes} parts, max ${EXPR_LIMITS.nodesPerExpr}), used 0`);
    return { e: 0, nodes: 1, cost: 1 };
  }
  return { e, nodes: st.nodes, cost: costOf(e) };
}

function bad(st, msg) { st.env.notes.push(`${st.where}: ${msg}, used 0`); return 0; }

function walk(raw, st, depth) {
  st.nodes++;
  if (depth > EXPR_LIMITS.depth) return bad(st, `nested deeper than ${EXPR_LIMITS.depth}`);
  if (typeof raw === "number") return fin(raw);
  if (typeof raw === "boolean") return raw ? 1 : 0;
  if (typeof raw === "string") {
    const s = raw.trim();
    if (s !== "" && Number.isFinite(Number(s))) return fin(Number(s));
    if (s === "true" || s === "false") return s === "true" ? 1 : 0;
    const n = s.replace(/^\$/, "");
    if (st.env.vars.has(n)) return { k: "var", n };
    const r = norm(n).replace(/^var\./, "");
    if (st.env.vars.has(r)) return { k: "var", n: r };
    if (REFS[r]) return { k: "ref", n: r };
    if (ITEM_REFS[r]) return st.item ? { k: "it", n: r } : bad(st, `"${s}" only works inside a list operator`);
    return bad(st, `unknown name "${s}"`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad(st, `can't read ${JSON.stringify(raw)}`);
  const keys = Object.keys(raw);
  if (keys.length !== 1) return bad(st, `an operator object needs exactly one key, got ${JSON.stringify(keys)}`);
  let op = keys[0].trim();
  op = ALIAS[op] || ALIAS[norm(op)] || norm(op);
  const arg = raw[keys[0]];

  if (op === "var") return walk(String(arg), st, depth);
  if (op === "in_mode" || op === "mode_is") {
    // Accept "name" and the condition's own shape {"name": "..."}; anything else is an error.
    const raw = arg && typeof arg === "object" && !Array.isArray(arg) ? arg.name : arg ?? "default";
    if (typeof raw !== "string") return bad(st, `${op} needs a mode name`);
    const n = norm(raw).slice(0, 20) || "default";
    st.env.modes.add(n);
    return { k: "mode", n };
  }
  if (op === "is") {
    const c = st.env.checkCond(arg);
    return c ? { k: "is", c } : bad(st, `unknown condition in "is"`);
  }
  if (AGGS[op]) {
    if (st.item) return bad(st, "list operators can't be nested");
    const a = arg && typeof arg === "object" && !Array.isArray(arg) ? arg : { of: arg };
    const of = norm(a.of ?? "");
    if (!COLLECTIONS[of]) return bad(st, `${op}: unknown list "${a.of}" (try ${Object.keys(COLLECTIONS).join(", ")})`);
    st.item = of;
    const node = { k: "agg", op, of };
    if (a.where != null && op !== "any" && op !== "all") node.where = walk(a.where, st, depth + 1);
    if (op !== "count" && op !== "any" && op !== "all") node.value = walk(a.value ?? (op === "best" ? "it.distance" : 1), st, depth + 1);
    if (op === "any" || op === "all") node.where = walk(a.where ?? a.value ?? 1, st, depth + 1);
    if (op === "best") { node.by = walk(a.by ?? "it.distance", st, depth + 1); node.highest = !!a.highest; }
    st.item = null;
    node.dflt = fin(Number(a.default ?? (op === "min_of" || op === "best" ? 999 : 0)) || 0);
    return node;
  }
  const spec = OPS[op];
  if (!spec) return bad(st, `unknown operator "${keys[0]}"`);
  let args = Array.isArray(arg) ? arg : [arg];
  if (args.length < spec.n[0]) return bad(st, `${op} needs ${spec.n[0]} values, got ${args.length}`);
  if (args.length > spec.n[1]) { st.env.notes.push(`${st.where}: ${op} takes at most ${spec.n[1]} values, extra ignored`); args = args.slice(0, spec.n[1]); }
  return { k: "op", op, a: args.map((x) => walk(x, st, depth + 1)) };
}

export function costOf(e) {
  if (typeof e === "number") return 1;
  switch (e.k) {
    case "var": case "mode": return 1;
    case "ref": return REFS[e.n].cost;
    case "it": return ITEM_REFS[e.n].cost;
    case "is": return COND_COST;
    case "agg": {
      const per = 1 + (e.where != null ? costOf(e.where) : 0) + (e.value != null ? costOf(e.value) : 0) + (e.by != null ? costOf(e.by) : 0);
      return 2 + per * COLLECTIONS[e.of].max;
    }
    case "op": return 1 + (OPS[e.op].cost || 0) + e.a.reduce((s, x) => s + costOf(x), 0);
  }
  return 1;
}

export function countNodes(e) {
  if (typeof e === "number" || e.k !== "op" && e.k !== "agg") return 1;
  if (e.k === "op") return 1 + e.a.reduce((s, x) => s + countNodes(x), 0);
  return 1 + [e.where, e.value, e.by].reduce((s, x) => s + (x != null ? countNodes(x) : 0), 0);
}

// ---------------------------------------------------------------- evaluate
// rt: { vars, ref(name), item(name, it), list(name), query(op, args), inMode(n), is(cond), spend(cost) }
export function evaluate(e, rt, it = null) {
  if (typeof e === "number") return e;
  switch (e.k) {
    case "var": return rt.vars[e.n] ?? 0;
    case "ref": return fin(rt.ref(e.n));
    case "it": return it ? fin(rt.item(e.n, it)) : 0;
    case "mode": return rt.inMode(e.n) ? 1 : 0;
    case "is": rt.spend(COND_COST); return rt.is(e.c) ? 1 : 0;
    case "agg": return fin(aggregate(e, rt));
    case "op": return fin(applyOp(e, rt, it));
  }
  return 0;
}

const DEG = 180 / Math.PI;
const wrapDeg = (d) => { d = ((d + 180) % 360 + 360) % 360 - 180; return d; };
const truthy = (x) => x !== 0;

function applyOp(e, rt, it) {
  const a = e.a, ev = (i) => evaluate(a[i], rt, it), all = () => a.map((x) => evaluate(x, rt, it));
  rt.spend(1 + (OPS[e.op].cost || 0));
  switch (e.op) {
    case "add": return all().reduce((s, x) => s + x, 0);
    case "sub": return ev(0) - ev(1);
    case "mul": return all().reduce((s, x) => s * x, 1);
    case "div": { const d = ev(1); return d === 0 ? 0 : ev(0) / d; }
    case "mod": { const d = ev(1); return d === 0 ? 0 : ((ev(0) % d) + d) % d; }
    case "neg": return -ev(0);
    case "abs": return Math.abs(ev(0));
    case "min": return Math.min(...all());
    case "max": return Math.max(...all());
    case "clamp": { const [x, lo, hi] = all(); return Math.max(Math.min(lo, hi), Math.min(Math.max(lo, hi), x)); }
    case "round": return Math.round(ev(0));
    case "floor": return Math.floor(ev(0));
    case "ceil": return Math.ceil(ev(0));
    case "sqrt": return Math.sqrt(Math.max(0, ev(0)));
    case "sin": return Math.sin(ev(0) / DEG);
    case "cos": return Math.cos(ev(0) / DEG);
    case "atan2": return Math.atan2(ev(0), ev(1)) * DEG;
    case "angle_diff": return wrapDeg(ev(1) - ev(0));
    case "dist": { const [x1, y1, x2, y2] = all(); return Math.hypot(x2 - x1, y2 - y1); }
    case "angle_to": { const [x1, y1, x2, y2] = all(); return Math.atan2(y2 - y1, x2 - x1) * DEG; }
    case "lt": return ev(0) < ev(1) ? 1 : 0;
    case "gt": return ev(0) > ev(1) ? 1 : 0;
    case "le": return ev(0) <= ev(1) ? 1 : 0;
    case "ge": return ev(0) >= ev(1) ? 1 : 0;
    case "eq": return Math.abs(ev(0) - ev(1)) < 1e-9 ? 1 : 0;
    case "ne": return Math.abs(ev(0) - ev(1)) < 1e-9 ? 0 : 1;
    case "and": for (let i = 0; i < a.length; i++) if (!truthy(ev(i))) return 0; return 1;
    case "or": for (let i = 0; i < a.length; i++) if (truthy(ev(i))) return 1; return 0;
    case "not": return truthy(ev(0)) ? 0 : 1;
    case "if": return truthy(ev(0)) ? ev(1) : ev(2);
    case "between": { const [x, lo, hi] = all(); return x >= Math.min(lo, hi) && x <= Math.max(lo, hi) ? 1 : 0; }
    default: return rt.query(e.op, all());
  }
}

function aggregate(e, rt) {
  const items = rt.list(e.of).slice(0, COLLECTIONS[e.of].max);
  rt.spend(2);
  let n = 0, acc = 0, best = null, bestKey = 0;
  for (const it of items) {
    rt.spend(1);
    if (e.where != null && !truthy(evaluate(e.where, rt, it))) {
      if (e.op === "all") return 0;
      continue;
    }
    n++;
    if (e.op === "any") return 1;
    if (e.op === "count" || e.op === "all") continue;
    if (e.op === "best") {
      const key = evaluate(e.by, rt, it);
      if (best === null || (e.highest ? key > bestKey : key < bestKey)) { best = it; bestKey = key; }
      continue;
    }
    const v = evaluate(e.value, rt, it);
    if (e.op === "sum" || e.op === "avg") acc += v;
    else if (e.op === "min_of") acc = n === 1 ? v : Math.min(acc, v);
    else if (e.op === "max_of") acc = n === 1 ? v : Math.max(acc, v);
  }
  switch (e.op) {
    case "count": return n;
    case "any": return 0;
    case "all": return 1;
    case "sum": return acc;
    case "avg": return n ? acc / n : e.dflt;
    case "min_of": case "max_of": return n ? acc : e.dflt;
    case "best": return best ? evaluate(e.value, rt, best) : e.dflt;
  }
  return 0;
}

// ---------------------------------------------------------------- English
export function exprEn(e, top = true) {
  if (typeof e === "number") return String(Math.round(e * 1000) / 1000);
  switch (e.k) {
    case "var": return e.n;
    case "ref": case "it": return e.n;
    case "mode": return `in ${e.n} mode`;
    case "is": return `(${hooks.condEn(e.c)})`;
    case "agg": {
      const where = e.where != null && e.op !== "any" && e.op !== "all" ? ` where ${exprEn(e.where, false)}` : "";
      const col = COLLECTIONS[e.of].en;
      if (e.op === "count") return `count of ${col}${where}`;
      if (e.op === "any") return `any of ${col} has ${exprEn(e.where, false)}`;
      if (e.op === "all") return `all of ${col} have ${exprEn(e.where, false)}`;
      if (e.op === "best") return `${exprEn(e.value, false)} for the one of ${col}${where} with the ${e.highest ? "highest" : "lowest"} ${exprEn(e.by, false)}`;
      return `${AGGS[e.op].en} ${exprEn(e.value, false)} over ${col}${where}`;
    }
    case "op": {
      // arguments of a function-style op are already separated by commas
      const call = !!OPS[e.op].en.isCall;
      const s = OPS[e.op].en(e.a.map((x) => exprEn(x, call)));
      return top || call ? s : `(${s})`;
    }
  }
  return "?";
}
