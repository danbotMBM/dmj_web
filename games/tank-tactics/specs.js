// Tank Tactics — house tanks as temperament specs (see temperament.js).
// Hand-written translations of the old rule-list presets (now in backend/tank_tactics_research/old-presets.json)
// plus Clever Wolf, the winner of the evolution study. Each keeps the old
// tank's character but expresses it as traits, held stances and habits.

const V = "tt-temperament-1";
const when = (reading, curve, lo, hi = lo) => ({ reading, curve, lo, hi });

export const SPECS = {
  // Hides in cover; once they've wasted shells, comes out to punish. Mines a rusher.
  ambush: {
    spec_version: V, name: "Patient Ambush",
    traits: {
      aggression: -1, preferred_range: 7, patience: 2, risk_tolerance: 0,
      fire_discipline: 1, ammo_reserve: 1, erraticness: -2,
      shot_style: { direct: 1, lead: 0, bank: 0, block: 0 },
      mine_style: "wall", movement_style: "anchor",
    },
    signature: "direct_shot",
    style: { forbid: [], prefer: ["ambush"] },
    stances: [
      { kind: "ambush", rank: 1, weight: 1, when: [], label: "Waiting in cover" },
      { kind: "press", rank: 2, weight: 1, when: [when("enemy_shells_out", "step", 3)], label: "They've emptied: attack" },
    ],
    habits: [],
    breaking_point: { trigger: "low_time", param: 15, becomes: "press" },
  },

  // Never leaves cover. Banks shots and shoots down what comes back.
  turtle: {
    spec_version: V, name: "Turtle",
    traits: {
      aggression: -3, preferred_range: 9, patience: 3, risk_tolerance: 1,
      fire_discipline: 1, ammo_reserve: 3, erraticness: -3,
      shot_style: { direct: -1, lead: -1, bank: 3, block: 3 },
      mine_style: "none", movement_style: "anchor",
    },
    signature: "block_bullet",
    style: { forbid: ["press", "all_in", "hunt"], prefer: ["hold_cover"] },
    stances: [{ kind: "hold_cover", rank: 1, weight: 1, when: [], label: "Dug in" }],
    habits: [],
    breaking_point: null,
  },

  // Straight at them, leading its shots, clearing mines in the way.
  rusher: {
    spec_version: V, name: "Rusher",
    traits: {
      aggression: 3, preferred_range: 3, patience: 0, risk_tolerance: 1,
      fire_discipline: -2, ammo_reserve: -2, erraticness: 0,
      shot_style: { direct: 1, lead: 2, bank: -1, block: -2 },
      mine_style: "none", movement_style: "charge",
    },
    signature: "lead_shot",
    style: { forbid: ["hold_cover", "ambush", "retreat"], prefer: ["press"] },
    stances: [
      { kind: "press", rank: 1, weight: 1, when: [], label: "Closing in" },
      { kind: "all_in", rank: 2, weight: 1, when: [when("enemy_distance", "below", 4)], label: "Point blank" },
    ],
    habits: [
      { trigger: { reading: "can_shoot_their_mine", op: "gt", value: 0 }, channel: "aim", response: "shoot_their_mine", duration_s: 0.5, priority: 2, label: "clear their mine" },
    ],
    breaking_point: null,
  },

  // Mines the gap early, backs off, sets its own mines off under them.
  trapper: {
    spec_version: V, name: "Mine Trapper",
    traits: {
      aggression: -2, preferred_range: 7, patience: 1, risk_tolerance: 0,
      fire_discipline: 0, ammo_reserve: 0, erraticness: -1,
      shot_style: { direct: 1, lead: 0, bank: -1, block: 0 },
      mine_style: "trap", movement_style: "anchor",
    },
    signature: "mines",
    style: { forbid: ["press", "all_in"], prefer: ["trap"] },
    stances: [
      { kind: "trap", rank: 1, weight: 1.2, when: [when("mines_left", "step", 1), when("enemy_distance", "rising", 6, 9)], label: "Mining the gap" },
      { kind: "kite", rank: 1, weight: 1, when: [], label: "Holding back" },
      { kind: "retreat", rank: 2, weight: 1, when: [when("enemy_distance", "below", 5)], label: "Too close: back off" },
    ],
    habits: [
      { trigger: { reading: "enemy_approach", op: "gt", value: 1.2 }, channel: "mines", response: "place_mine", duration_s: 0.3, priority: 2, label: "mine the rusher" },
    ],
    breaking_point: null,
  },

  // Shows itself to draw fire, then punishes when they're out of shells.
  baiter: {
    spec_version: V, name: "Baiter",
    traits: {
      aggression: 1, preferred_range: 6, patience: -1, risk_tolerance: 2,
      fire_discipline: 0, ammo_reserve: 0, erraticness: 1,
      shot_style: { direct: 1, lead: 0, bank: 0, block: 0 },
      mine_style: "none", movement_style: "weave",
    },
    signature: "direct_shot",
    style: { forbid: [], prefer: ["peek"] },
    stances: [
      { kind: "peek", rank: 1, weight: 1, when: [], label: "Drawing fire" },
      { kind: "press", rank: 2, weight: 1, when: [when("enemy_shells_out", "step", 3)], label: "They're empty: punish" },
    ],
    habits: [],
    breaking_point: null,
  },

  // Keeps far back, leads its shots, banks when hidden, backs off when approached.
  sniper: {
    spec_version: V, name: "Sniper",
    traits: {
      aggression: -2, preferred_range: 11, patience: 1, risk_tolerance: -1,
      fire_discipline: 1, ammo_reserve: 0, erraticness: -1,
      shot_style: { direct: 0, lead: 3, bank: 1, block: 0 },
      mine_style: "none", movement_style: "anchor",
    },
    signature: "lead_shot",
    style: { forbid: ["press", "all_in"], prefer: ["kite"] },
    stances: [
      { kind: "kite", rank: 1, weight: 1, when: [], label: "At range" },
      { kind: "peek", rank: 1, weight: 1.1, when: [when("enemy_visible", "below", 1), when("seen_ago", "rising", 0.5, 2)], label: "Peeking for a shot" },
      { kind: "retreat", rank: 2, weight: 1, when: [when("enemy_distance", "below", 5)], label: "Too close: back off" },
    ],
    habits: [],
    breaking_point: null,
  },

  // Reads them: rushing or shooting a lot -> it defends; passive -> it attacks.
  // Keeps shells back for shooting down theirs, and mines as it retreats.
  mood_reader: {
    spec_version: V, name: "Mood Reader",
    traits: {
      aggression: 0, preferred_range: 7, patience: 1, risk_tolerance: 0,
      fire_discipline: 0, ammo_reserve: 2, erraticness: 0,
      shot_style: { direct: 0, lead: 1, bank: 1, block: 2 },
      mine_style: "wall", movement_style: "orbit",
    },
    signature: "block_bullet",
    style: { forbid: [], prefer: [] },
    stances: [
      { kind: "press", rank: 1, weight: 1, when: [when("enemy_shells_out", "below", 2), when("enemy_approach", "below", 0.8)], label: "They're passive: attack" },
      { kind: "kite", rank: 1, weight: 1.1, when: [when("enemy_approach", "step", 1.2)], label: "They're rushing: defend" },
      { kind: "hold_cover", rank: 1, weight: 1.1, when: [when("enemy_shells_out", "step", 3)], label: "They're shooting: defend" },
    ],
    habits: [],
    breaking_point: null,
  },

  // Holds a grudge: keeps its distance when they're angry, hunts them when they go quiet.
  grudge: {
    spec_version: V, name: "Grudge Keeper",
    traits: {
      aggression: 0, preferred_range: 8, patience: 2, risk_tolerance: 0,
      fire_discipline: 0, ammo_reserve: 0, erraticness: -1,
      shot_style: { direct: 0, lead: 2, bank: 1, block: 1 },
      mine_style: "wall", movement_style: "orbit",
    },
    signature: "mines",
    style: { forbid: [], prefer: [] },
    stances: [
      { kind: "kite", rank: 1, weight: 1.2, when: [when("enemy_shells_out", "step", 2)], label: "They're angry: keep away" },
      { kind: "kite", rank: 1, weight: 1.2, when: [when("enemy_approach", "step", 1.2)], label: "They're coming: keep away" },
      { kind: "hunt", rank: 2, weight: 1, when: [when("seen_ago", "step", 1.5)], label: "Hunting them down" },
      { kind: "press", rank: 1, weight: 1, when: [], label: "Calm: go after them" },
    ],
    habits: [],
    breaking_point: null,
  },

  // The evolution winner: dodge first, constant fire from a 4-10 tile band,
  // straight shots at still targets, banks when there's no line, hunts the
  // last sighting, never lets a round stall.
  clever_wolf: {
    spec_version: V, name: "Clever Wolf",
    traits: {
      aggression: 1, preferred_range: 7, patience: 0, risk_tolerance: -1,
      fire_discipline: -2, ammo_reserve: -3, erraticness: -1,
      shot_style: { direct: 2, lead: 1, bank: 2, block: -1 },
      mine_style: "wall", movement_style: "orbit",
    },
    signature: "direct_shot",
    style: { forbid: [], prefer: ["kite"] },
    stances: [
      { kind: "kite", rank: 1, weight: 1, when: [when("enemy_distance", "below", 10)], label: "Holding 7 tiles" },
      { kind: "press", rank: 1, weight: 1, when: [when("enemy_distance", "step", 10)], label: "Too far: close in" },
      { kind: "peek", rank: 1, weight: 1.1, when: [when("enemy_hidden", "step", 1), when("seen_ago", "below", 1.5)], label: "They're hiding: peek" },
      { kind: "hunt", rank: 2, weight: 1, when: [when("seen_ago", "step", 1.5)], label: "Hunting the last sighting" },
    ],
    habits: [
      { trigger: { reading: "enemy_distance", op: "lt", value: 4 }, channel: "movement", response: "retreat", duration_s: 0.8, priority: 2, label: "too close: back off" },
    ],
    breaking_point: null,
  },
};
