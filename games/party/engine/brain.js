// How a player's words bend a toy's behavior.
//
// Each game scores its actions itself (that is the competent AI). A Brain then
// multiplies those scores using the player's spec and picks the best one. An
// action the game scores 0 is impossible or suicidal and can never be chosen.
//
// spec = {
//   dials:   { name: -3..3 }
//   target:  any | nearest | leader | weakest | strongest
//   rival, ally: color id or null
//   favor, avoid: [action]
//   opening: action or null            favored for the first seconds
//   orders:  [{ reading, op: at_least|at_most, value, action, strength 1..3 }]
//   quotes:  [{ text, action }]          the player's own words behind each action, for the phone
//   talk:    [{ when, line }]            things the toy says out loud, and when (TALK_WHEN)
//   summary: one line shown back to the player
// }
import { clamp } from "./core.js";

/** One-sided games list two `sides`, each with its own classes, actions, dials and goal. This is the manifest one team plays by. */
export const sideOf = (man, team) => (man.sides ? { ...man, ...man.sides[team === 1 ? 1 : 0], name: man.name, id: `${man.id}:${man.sides[team === 1 ? 1 : 0].key}`, sides: undefined } : man);
export const teamName = (man, t) => man.sides?.[t].name || (t ? "Team Moon" : "Team Sun");

export const COLORS = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", "white", "black"];
export const TARGETS = ["any", "nearest", "leader", "weakest", "strongest"];
const OPENING_SECS = 7;
/** Moments a toy can say something. The big screen spots them in any game. */
export const TALK_WHEN = {
  start: "as the game starts", hit: "it hits, tags, shoves or knocks out someone", hurt: "it gets hit, tagged or knocked out",
  lead: "it takes the lead, or its team scores", behind: "someone takes the lead from it, or the other team scores",
  win: "it wins the game", lose: "it loses the game",
};
const MAX_ORDERS = 5;

export function emptySpec(man) {
  return { dials: Object.fromEntries(Object.keys(man.dials).map((k) => [k, 0])), target: "any", rival: null, ally: null,
    favor: [], avoid: [], opening: null, orders: [], quotes: [], talk: [], summary: "Plays it straight." };
}

/** Clamp anything (model output, a saved spec, junk) into a legal spec for this game. */
export function validateSpec(man, raw) {
  const s = emptySpec(man);
  const o = raw && typeof raw === "object" ? raw : {};
  const acts = Object.keys(man.actions);
  for (const k of Object.keys(s.dials)) { const v = Number(o.dials?.[k]); if (Number.isFinite(v)) s.dials[k] = clamp(v, -3, 3); }
  if (TARGETS.includes(o.target)) s.target = o.target;
  if (COLORS.includes(o.rival)) s.rival = o.rival;
  if (COLORS.includes(o.ally) && o.ally !== s.rival) s.ally = o.ally;
  const list = (v) => [...new Set((Array.isArray(v) ? v : []).filter((a) => acts.includes(a)))];
  s.favor = list(o.favor).slice(0, 3);
  s.avoid = list(o.avoid).filter((a) => !s.favor.includes(a)).slice(0, Math.max(1, acts.length - 2));
  if (acts.includes(o.opening)) s.opening = o.opening;
  for (const r of Array.isArray(o.orders) ? o.orders : []) {
    if (s.orders.length >= MAX_ORDERS) break;
    const reading = man.readings[r?.reading];
    const value = Number(r?.value);
    if (!reading || !acts.includes(r.action) || !Number.isFinite(value)) continue;
    if (r.op === "at_most" ? value >= reading.hi : value <= reading.lo) continue; // always true, so not a condition
    s.orders.push({ reading: r.reading, op: r.op === "at_most" ? "at_most" : "at_least", value: clamp(value, reading.lo, reading.hi),
      action: r.action, strength: clamp(Math.round(Number(r.strength) || 2), 1, 3) });
  }
  // which words of the coaching asked for which action, so the phone can light them up while the toy does it
  for (const q of Array.isArray(o.quotes) ? o.quotes : []) if (s.quotes.length < 8 && typeof q?.text === "string" && q.text.trim() && acts.includes(q.action)) s.quotes.push({ text: q.text.trim().slice(0, 120), action: q.action });
  for (const t of Array.isArray(o.talk) ? o.talk : []) { const line = typeof t?.line === "string" ? t.line.replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40) : ""; if (s.talk.length < 2 && line && TALK_WHEN[t.when]) s.talk.push({ when: t.when, line }); }
  if (typeof o.summary === "string" && o.summary.trim()) s.summary = o.summary.trim().slice(0, 140);
  return s;
}

export class Brain {
  constructor(man, spec, rng) {
    this.man = man; this.spec = spec; this.rng = rng;
    this.current = null; this.jitter = {}; this.jitterAt = -Infinity; this.dial = spec.dials;
    this.mult = {};
    for (const [id, a] of Object.entries(man.actions)) {
      let m = 0;
      for (const [d, w] of Object.entries(a.dials || {})) m += (spec.dials[d] || 0) * w;
      this.mult[id] = Math.exp(0.32 * m) * (spec.favor.includes(id) ? 1.8 : 1) * (spec.avoid.includes(id) ? 0.12 : 1);
    }
  }

  /** scores: {action: 0..~1}; read(name) -> number; t: seconds since the start of play. */
  choose(scores, read, t) {
    if (t - this.jitterAt > 1 || t < this.jitterAt) {
      this.jitterAt = t;
      for (const id in this.man.actions) this.jitter[id] = 1 + this.rng.bell() * 0.08;
    }
    let best = null, top = 0;
    for (const id in scores) {
      let s = scores[id];
      if (Number.isNaN(s)) throw new Error(`${this.man.id}: score for ${id} is not a number`);
      if (!(s > 0)) continue;
      s *= this.mult[id] * this.jitter[id];
      if (id === this.current) s *= 1.18;
      if (t < OPENING_SECS && this.spec.opening === id) s = Math.max(s, 0.4) * 2.2;
      for (const o of this.spec.orders) {
        if (o.action !== id) continue;
        const v = read(o.reading);
        if (o.op === "at_least" ? v >= o.value : v <= o.value) s = Math.max(s, 0.35) * (1 + 0.9 * o.strength);
      }
      if (s > top) { top = s; best = id; }
    }
    return (this.current = best);
  }

  /** Choose whom to go for. cands: [{p, d (distance), lead 0..1, power 0..1}]; scale: a "far" distance. */
  pickTarget(cands, scale) {
    let best = null, top = -1;
    for (const c of cands) {
      let s = 1 / (0.25 + c.d / scale);
      const t = this.spec.target;
      if (t === "nearest") s *= s;
      else if (t === "leader") s *= 1 + 3 * c.lead;
      else if (t === "weakest") s *= 1 + 3 * (1 - c.power);
      else if (t === "strongest") s *= 1 + 3 * c.power;
      if (c.p.color === this.spec.rival) s *= 5;
      if (c.p.color === this.spec.ally) s *= 0.1;
      if (c.p.id === this.lastTarget) s *= 1.25;
      if (s > top) { top = s; best = c; }
    }
    this.lastTarget = best?.p.id;
    return best;
  }
}

/** Placings from a list sorted best first -> tournament points (10 down to 1). */
/** Top place gets one point per toy in the game, each place after one fewer: 5, 4, 3, 2, 1. */
export function placePoints(n, place) { return Math.max(1, n - place); }

/** JSON schema the compiler must fill in. Built from the manifest, so it can only name real things. */
export function specSchema(man) {
  const acts = Object.keys(man.actions), str = (e) => ({ type: "string", enum: e });
  const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
  return obj({
    dials: obj(Object.fromEntries(Object.keys(man.dials).map((k) => [k, { type: "integer" }]))),
    target: str(TARGETS), rival: str(["none", ...COLORS]), ally: str(["none", ...COLORS]),
    favor: { type: "array", items: str(acts) }, avoid: { type: "array", items: str(acts) },
    opening: str(["none", ...acts]),
    orders: { type: "array", items: obj({ reading: str(Object.keys(man.readings)), op: str(["at_least", "at_most"]),
      value: { type: "number" }, action: str(acts), strength: { type: "integer", enum: [1, 2, 3] } }) },
    quotes: { type: "array", items: obj({ text: { type: "string" }, action: str(acts) }) },
    talk: { type: "array", items: obj({ when: str(Object.keys(TALK_WHEN)), line: { type: "string" } }) },
    summary: { type: "string" },
  });
}
