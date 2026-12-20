// Castle Night: archers on the wall, zombies in the field. One-sided: each team has its own classes, actions and goal.
// Side 0 attacks from -x, side 1 walks along the wall at x = 0. Plain felt zombies fill out the horde.
import { RNG, rotate, DT, THINK_EVERY, TAU, clamp, dist, norm, ramp, angDiff } from "../engine/core.js";
import { Brain, validateSpec, sideOf } from "../engine/brain.js";

const ZOMBIES = {
  key: "zombies", name: "Zombies", color: "#9bd873", noun: "a zombie", role: "You're a ZOMBIE", job: "Get inside the castle.",
  goal: "Get enough zombies inside the castle before time runs out.",
  rules: ["Arrows knock you out. You come back at the far edge of the field.", "Every time you get in, you go around again.", "Side doors break open as the night goes on.", "In the last 10 seconds the gate is broken and every zombie in counts double."],
  classes: [
    { id: "runner", name: "Runner", desc: "Fast. One arrow stops it.", speed: 2.75, hp: 1 },
    { id: "brute", name: "Brute", desc: "Slow. Takes three arrows.", speed: 2.3, hp: 3 },
    { id: "sneak", name: "Sneak", desc: "Hard to aim at from far away.", speed: 2.55, hp: 1, sneak: true },
    { id: "jumper", name: "Jumper", desc: "Dodges often, hops over logs and pits.", speed: 2.4, hp: 1, jump: true },
  ],
  dials: {
    bravery: { desc: "runs straight in instead of waiting for a good moment", up: ["brave", "charge", "rush", "run straight", "all out", "reckless", "fearless", "yolo", "aggress"], down: ["careful", "cautious", "safe", "slow", "wait", "patien"] },
    dodging: { desc: "watches for arrows and jumps aside", up: ["dodge", "weave", "zigzag", "zig zag", "serpentine", "juke"], down: ["ignore the arrows", "ignore arrows", "don't bother dodging"] },
    teamwork: { desc: "moves with the other zombies instead of alone", up: ["together", "team", "group", "pack", "horde", "everyone"], down: ["alone", "solo", "by myself", "away from the others", "split up"] },
    sneaking: { desc: "prefers the side doors, the edges and cover over the main gate", up: ["sneak", "side door", "side", "flank", "around", "stealth"], down: ["main gate", "front door", "up the middle"] },
  },
  actions: {
    rush: { label: "rush the gate", desc: "run straight for the main gate", dials: { bravery: 1, sneaking: -0.8 }, words: ["rush", "charge", "straight", "main gate", "run for"] },
    weave: { label: "weave", desc: "keep coming, zigzagging so arrows miss; slower", dials: { dodging: 1, bravery: 0.1 }, words: ["weave", "zigzag", "zig zag", "dodge", "serpentine"] },
    cover: { label: "use cover", desc: "go from crate to crate, waiting behind each one", dials: { bravery: -0.9, sneaking: 0.5 }, words: ["cover", "hide", "crate", "behind"] },
    side_door: { label: "try the side door", desc: "go for a side door that has broken open, or wait near one about to", dials: { sneaking: 1 }, words: ["side door", "side", "flank", "around", "sneak"] },
    pack: { label: "stay with the pack", desc: "gather with other zombies and go in together", dials: { teamwork: 1, bravery: -0.2 }, words: ["pack", "together", "group", "horde", "with the others", "follow"] },
    bait: { label: "bait a trap", desc: "tease the edge of a ready trap so the archers waste it", dials: { teamwork: 0.5, dodging: 0.3 }, words: ["bait", "trap", "distract", "tease", "lure"] },
  },
  readings: {
    ready_traps: { desc: "how many traps are ready to fire", lo: 0, hi: 5, mid: 0, words: ["trap", "lever"], highWords: ["traps are ready", "trap is ready"] },
    pack_size: { desc: "other zombies within 3 tiles of me", lo: 0, hi: 9, mid: 2, high: true, words: ["group", "others are", "near others", "alone", "zombies near"], lowWords: ["alone"] },
    still_needed: { desc: "how many more zombies must get in for us to win", lo: 0, hi: 40, mid: 3, words: ["still need", "almost won", "more to go", "left to get in"] },
    gate_distance: { desc: "tiles from me to the castle wall", lo: 0, hi: 16, mid: 4, words: ["close to the gate", "near the gate", "close to the castle", "near the castle", "near the wall", "get close", "far"], highWords: ["far"] },
    side_doors_open: { desc: "how many side doors have broken open", lo: 0, hi: 2, mid: 1, high: true, words: ["side door", "door opens", "doors open", "breaks open"] },
    time_left: { desc: "seconds left", lo: 0, hi: 90, mid: 12, words: ["seconds", "end", "last", "late", "time"], lowWords: ["last", "end", "left"] },
    armor: { desc: "arrows I can still take, this one included", lo: 1, hi: 3, mid: 1, words: ["hit", "hurt", "arrow left"] },
  },
  ideas: ["Charge straight for the gate, no stopping.", "Hide behind crates until the traps have been used, then run.", "Stay with the pack and go in together.", "Wait for a side door to open and sneak in there.", "Bait the traps for the others, then rush in the last 12 seconds."],
};
const ARCHERS = {
  key: "archers", name: "Archers", color: "#8fc4ff", noun: "an archer", role: "You're an ARCHER", job: "Keep the zombies out of the castle.",
  goal: "Keep the zombies under their target until time runs out.",
  rules: ["You walk along the top of the wall and shoot.", "Each lever sets off one trap, then takes a while to reset. You can't shoot while you pull it.", "Side doors break open as the night goes on.", "In the last 10 seconds the gate is broken and every zombie in counts double."],
  classes: [
    { id: "longbow", name: "Longbow", desc: "Accurate shots that hit twice as hard.", walk: 2.6, draw: 0.8, spread: 0.45, dmg: 2, v: 19, reset: 1, shove: 1 },
    { id: "quickbow", name: "Quickbow", desc: "Shoots fast, sprays a little.", walk: 3, draw: 0.72, spread: 1.25, dmg: 1, v: 15, reset: 1, shove: 1 },
    { id: "trapper", name: "Trapper", desc: "Runs to levers. Its traps reset twice as fast.", walk: 4.2, draw: 0.82, spread: 1, dmg: 1, v: 15, reset: 0.5, shove: 1 },
    { id: "guard", name: "Guard", desc: "Shoves zombies off the wall, hard.", walk: 3.6, draw: 0.95, spread: 1, dmg: 1, v: 15, reset: 1, shove: 1.35 },
  ],
  dials: {
    patience: { desc: "waits for closer, surer shots and for more zombies before using a trap", up: ["patien", "wait", "careful", "save", "sure shot", "take your time", "calm"], down: ["spam", "fast as", "nonstop", "immediately", "right away", "panic", "quickly"] },
    trap_use: { desc: "runs to the levers more readily", up: ["trap", "lever", "log", "portcullis", "glue", "pit"], down: ["just shoot", "only shoot", "ignore the levers"] },
    teamwork: { desc: "covers places and zombies the other archers aren't covering", up: ["team", "spread out", "cover", "different targets", "coordinate", "split"], down: ["alone", "same target", "focus fire", "myself"] },
    close_defense: { desc: "goes to the threatened entrance and shoves zombies back", up: ["guard", "shove", "push", "block", "defend the gate", "doorway"], down: ["stay away from the door", "from a distance", "long range"] },
  },
  actions: {
    aim: { label: "take aim", desc: "slow, accurate shots that lead a moving zombie", dials: { patience: 0.9 }, words: ["aim", "careful shot", "accurate", "lead", "headshot", "snipe"] },
    rapid: { label: "shoot fast", desc: "quick shots with less accuracy", dials: { patience: -0.9 }, words: ["shoot fast", "rapid", "spam", "shoot", "volley", "fire"] },
    pull_lever: { label: "pull a lever", desc: "run to a ready trap's lever and set it off on the zombies in it", dials: { trap_use: 1, patience: -0.15 }, words: ["lever", "trap", "log", "portcullis", "glue", "pit", "pull"] },
    guard_door: { label: "guard the entrance", desc: "stand over the entrance in most danger and shove zombies back", dials: { close_defense: 1 }, words: ["guard", "shove", "push", "defend the gate", "doorway", "block"] },
    watch_side: { label: "watch the side door", desc: "shoot from above a side door and pick off whoever tries it", dials: { teamwork: 0.7, close_defense: 0.2 }, words: ["side door", "watch the side", "cover the side", "flank", "side"] },
  },
  readings: {
    zombies_close: { desc: "zombies within 4 tiles of the wall", lo: 0, hi: 12, mid: 2, high: true, words: ["close", "near the wall", "near the gate", "at the gate", "zombies are near", "get near", "crowd", "lots of"] },
    ready_traps: { desc: "how many traps are ready", lo: 0, hi: 5, mid: 1, high: true, words: ["trap is ready", "traps are ready", "lever is ready"] },
    can_still_let_in: { desc: "how many more zombies can get in before we lose", lo: 0, hi: 40, mid: 3, words: ["losing", "about to lose", "few left", "almost lost", "let in"] },
    side_doors_open: { desc: "how many side doors have broken open", lo: 0, hi: 2, mid: 1, high: true, words: ["side door", "door opens", "doors open", "breaks open"] },
    nearest_zombie: { desc: "tiles from the closest zombie to the wall", lo: 0, hi: 16, mid: 5, words: ["nearest", "closest", "far"], highWords: ["far"] },
    time_left: { desc: "seconds left", lo: 0, hi: 90, mid: 12, words: ["seconds", "end", "last", "late", "time"], lowWords: ["last", "end", "left"] },
  },
  ideas: ["Wait until they're close, then take sure shots.", "Run the levers. Save each trap for a big group.", "Stand over the gate and shove them back.", "Shoot as fast as you can at whoever is closest.", "Cover the side door the others forget."],
};
export const manifest = {
  id: "castle", name: "Castle Night", teams: true, min: 2, max: 10,
  goal: "Zombies try to get inside the castle. Archers on the wall try to stop them.",
  rules: ["One team is zombies, the other archers. Your phone says which you are.", "Side doors break open as the night goes on.", "In the last 10 seconds the gate is broken and every zombie in counts double."],
  sides: [ZOMBIES, ARCHERS],
};

const SECS = 75, LEN = 15, G = 9, FELT = ["Moss", "Mildew", "Lint", "Sock", "Grub", "Burlap", "Button"], R = 0.34;
export const TRAPS = {
  gate: { name: "portcullis", say: "drops the gate!", cd: 17, wait: 0 },
  log: { name: "log", say: "rolls a log!", cd: 17, wait: 0.15 },
  pit: { name: "trapdoor", say: "opens the trapdoor!", cd: 14, wait: 0 },
  glue: { name: "glue", say: "spills the glue!", cd: 18, wait: 0 },
};
const LEVERS = [["gate", "log"], ["gate", "log", "pit"], ["gate", "log", "pit", "glue"], ["log", "gate", "pit", "glue"], ["log", "gate", "pit", "glue", "log"]];
// break-ins needed, by number of players; measured with test/castle-target.mjs so each side wins about half the time
export const TARGET = [0, 0, 9, 11, 11, 12, 14, 15, 21, 22, 22];

export function create({ players, seed = 1, demo = false, map, target }) { return new Castle(players, seed, demo, map, target); }

class Castle {
  constructor(players, seed, demo, map, target) {
    this.man = manifest; this.demo = demo; this.rng = new RNG(seed); this.t = 0; this.tick = 0; this.left = SECS; this.over = false; this.events = []; this.inside = 0; this.arrows = []; this.seq = 0; this.feed = 0;
    const order = demo ? players.map((_, i) => i) : this.rng.shuffle(players.map((_, i) => i)), team = []; order.forEach((i, k) => (team[i] = players[i].team ?? k % 2));
    const all = players.map((p, i) => ({ ...p, team: team[i] })), A = (this.A = Math.max(1, all.filter((p) => p.team === 1).length)); if (!demo) { const want = 2 * A + 2; let k = 0; while (all.filter((p) => p.team === 0).length < want) { all.push({ id: "felt" + k, name: FELT[k % FELT.length], color: null, hat: null, cls: "felt", cpu: true, team: 0 }); k++; } }
    this.hy = 3.7 + 0.72 * A; this.len = LEN; this.target = target ?? TARGET[players.length] ?? 9; this.score = [0, 0];
    this.sideMen = [0, 1].map((s) => sideOf(manifest, s));
    this.all = all.map((p, i) => { const man = this.sideMen[p.team], c = p.cls === "felt" ? { id: "felt", speed: 2.25, hp: 1 } : man.classes.find((k) => k.id === p.cls) || man.classes[0]; return { ...p, i, man, c, x: 0, y: 0, vx: 0, vy: 0, mx: 0, my: 0, a: p.team ? Math.PI : 0, hp: c.hp, wait: 0, stun: 0, dash: 0, dashCd: 0, draw: 0, cd: 0, ins: 0, hits: 0, kills: 0, traps: 0, shoves: 0, knocked: 0, best: 0, intent: null, brain: new Brain(man, validateSpec(man, p.spec), new RNG(seed * 43 + i * 877 + 1)), rng: new RNG(seed * 47 + i * 383 + 9) }; });
    this.players = this.all.filter((p) => !p.cpu); this.zombies = this.all.filter((p) => p.team === 0); this.archers = this.all.filter((p) => p.team === 1);
    const flip = this.rng.next() < 0.5 ? 1 : -1, far = this.hy - 1.15;
    this.doors = [{ id: 0, name: "gate", y: 0, w: 0.9 + 0.13 * A, at: 0, shut: 0 }, { id: 1, name: "side", y: flip * far, w: 0.75, at: 27, shut: 0 }, { id: 2, name: "side", y: -flip * far, w: 0.75, at: 50, shut: 0 }];
    const kinds = map?.levers || LEVERS[Math.min(5, A) - 1], n = kinds.length, spots = kinds.map((_, k) => (n === 1 ? 2 : ((k + 0.5) / n) * 2 - 1)).map((u) => u * (this.hy - 0.5));
    this.levers = this.rng.shuffle([...kinds.keys()]).map((k, i) => { const kind = kinds[k], side = i % 2 ? 1 : -1; return { kind, y: n === 1 ? 2.2 : spots[i], ready: 0, live: 0, cd: 0, x: 0, zone: this.zone(kind, k, side) }; });
    this.crates = []; const rows = map?.crates ? [] : [-11.2, -8.4, -5.6]; for (const x of rows) { const n2 = 2 + Math.floor(A / 2), off = this.rng.next(); for (let k = 0; k < n2; k++) this.crates.push({ x: x + this.rng.range(-0.5, 0.5), y: (((k + off) / n2) * 2 - 1) * (this.hy - 0.8), hx: 0.4, hy: 0.72 }); } if (map?.crates) this.crates = map.crates.map((c) => ({ hx: 0.4, hy: 0.72, ...c }));
    this.zombies.forEach((p, k) => { p.x = -LEN + 0.5 + this.rng.next() * 1.2; p.y = (((k + 0.5) / this.zombies.length) * 2 - 1) * (this.hy - 0.6); }); const slots = this.rng.shuffle([...this.archers.keys()]); this.archers.forEach((p, k) => { p.x = 0.5; p.y = A === 1 ? 0.8 : (((slots[k] + 0.5) / A) * 2 - 1) * (this.hy - 0.8); p.aimAt = null; });
    this.shuffleThink = this.all.map(() => this.rng.int(THINK_EVERY));
  }
  emit(type, o = {}) { this.events.push({ type, ...o }); }
  zone(kind, k, side) { // where each trap bites: {x0, x1, y, w}
    if (kind === "gate") return { x0: -1.5, x1: 0.9, y: 0, w: 1 }; if (kind === "pit") return { x0: -3.5, x1: -1.9, y: 0, w: 1.15 };
    if (kind === "log") return { x0: -LEN + 1.5, x1: -0.7, y: this.A > 4 ? (k ? 1 : -1) * this.hy * 0.42 : side * this.hy * 0.25, w: 0.85 };
    return { x0: -8, x1: -5.2, y: -side * this.hy * 0.3, w: this.hy * 0.45 };
  }
  open(d) { return this.t >= d.at && this.t >= d.shut; }
  broken() { return this.left <= 10 && !this.demo; }
  up(p) { return p.wait <= 0; }
  at(p, z, pad = 0) { return p.x > z.x0 - pad && p.x < z.x1 + pad && Math.abs(p.y - z.y) < z.w + pad; }

  step() {
    if (this.over) return; this.t += DT; this.tick++;
    if (this.endAt) { if (this.t > this.endAt) { this.over = true; this.emit("over"); } for (const p of this.all) p.mx = p.my = 0; this.move(false); return; }
    if (!this.demo) {
      const was = this.left; this.left -= DT; for (const d of this.doors) if (d.at && this.t >= d.at && !d.told) { d.told = true; this.emit("door", { y: d.y, text: "A side door breaks open!" }); }
      if (was > 10 && this.left <= 10) { this.doors[0].shut = 0; this.emit("broken", { text: "The gate is broken! Zombies count double" }); }
      if (this.left <= 0) return this.finish(1);
    }
    for (const p of this.all) if ((this.tick + this.shuffleThink[p.i]) % THINK_EVERY === 0) (p.team ? this.thinkArcher : this.thinkZombie).call(this, p);
    this.move(true); this.traps(); this.fly();
  }
  finish(w) { this.winner = w; this.endAt = this.t + 2.6; this.emit("whistle", { side: w, text: w ? `The castle holds! Only ${this.inside} of ${this.target} got in` : "The zombies take the castle!" }); }

  move(play) {
    for (const p of rotate(this.archers, this.tick)) {
      p.cd -= DT; p.hold = Math.max(0, (p.hold || 0) - DT);
      const v = p.hold > 0 ? 0 : p.my * p.c.walk * (p.draw > 0 ? 0.35 : 1); p.vy += (v - p.vy) * Math.min(1, DT * 10); p.y = clamp(p.y + p.vy * DT, -this.hy + 0.35, this.hy - 0.35);
      for (const q of this.archers) if (q !== p && Math.abs(p.y - q.y) < 0.62) { const s = p.y > q.y || (p.y === q.y && p.i > q.i) ? 1 : -1; p.y += s * DT * 1.6; }
      if (play && p.draw > 0 && (p.draw -= DT) <= 0) this.loose(p);
      if (play && p.pull > 0 && (p.pull -= DT) <= 0) this.spring(p, p.lever);
    }
    const list = rotate(this.zombies, this.tick);
    for (const p of list) {
      if (p.wait > 0) { if (play && (p.wait -= DT) <= 0) this.respawn(p); continue; }
      p.dashCd -= DT; p.stun -= DT; const slow = this.glued(p) ? 0.36 : 1, sp = p.c.speed * slow;
      if (p.dash > 0) p.dash -= DT; else { const l = Math.hypot(p.mx, p.my), k = p.stun > 0 || !play ? 0 : sp / Math.max(1, l), g = Math.min(1, DT * (p.stun > 0 ? 3 : 9)); p.vx += (p.mx * k - p.vx) * g; p.vy += (p.my * k - p.vy) * g; }
      p.x += p.vx * DT; p.y += p.vy * DT;
      if (Math.hypot(p.vx, p.vy) > 0.3 && p.stun <= 0 && p.dash <= 0) p.a += angDiff(p.a, Math.atan2(p.vy, p.vx)) * Math.min(1, DT * 9);
      this.solid(p); p.best = Math.max(p.best, p.x);
      if (play && p.x > 1.15) this.getIn(p); else if (play && p.stun <= 0 && p.dash <= 0) this.reflex(p);
    }
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const p = list[i], q = list[j]; if (p.wait > 0 || q.wait > 0) continue; const d = dist(p, q); if (d < R * 2 && d > 1e-6) { const k = (R * 2 - d) / 2, nx = (q.x - p.x) / d, ny = (q.y - p.y) / d; p.x -= nx * k; p.y -= ny * k; q.x += nx * k; q.y += ny * k; } }
  }
  solid(p) {
    p.x = Math.max(p.x, -LEN); p.y = clamp(p.y, -this.hy + R, this.hy - R);
    for (const c of this.crates) { const dx = p.x - c.x, dy = p.y - c.y, ox = c.hx + R - Math.abs(dx), oy = c.hy + R - Math.abs(dy); if (ox > 0 && oy > 0) { if (ox < oy) p.x += ox * (dx < 0 ? -1 : 1); else p.y += oy * (dy < 0 ? -1 : 1); } }
    if (p.x > -R) { const d = this.doors.find((k) => this.open(k) && Math.abs(p.y - k.y) < k.w); if (!d && p.x < 0.9) p.x = -R; else if (d && Math.abs(p.y - d.y) > d.w - R) p.y = d.y + Math.sign(p.y - d.y) * (d.w - R); }
  }
  glued(p) { return this.levers.some((l) => l.kind === "glue" && l.live > 0 && this.at(p, l.zone)); }
  getIn(p) { const w = this.broken() ? 2 : 1; this.inside += w; this.score[0] = this.inside; p.ins += w; p.wait = 1.6; p.best = -LEN; this.emit("in", { id: p.id, x: 1.2, y: p.y, w, text: p.cpu ? null : `${p.name} is in${w > 1 ? ", worth two" : ""}!` }); if (!this.demo && this.inside >= this.target) this.finish(0); }
  respawn(p) { Object.assign(p, { x: -LEN + 0.3, y: p.rng.range(-1, 1) * (this.hy - 0.6), vx: 0, vy: 0, hp: p.c.hp, stun: 0, dash: 0, wait: 0, a: 0, cover: null, seen: [], best: -LEN }); this.emit("rise", { x: p.x, y: p.y }); }
  knock(p, by, dmg, vx = 0, vy = 0) {
    p.hp -= dmg; if (by) by.hits++;
    if (p.hp > 0) { p.stun = 0.3; p.vx = vx; p.vy = vy; this.emit("hurt", { id: p.id, x: p.x, y: p.y }); return; }
    p.wait = 1.8; p.knocked++; if (by) by.kills++; this.emit("out", { id: p.id, by: by?.id, x: p.x, y: p.y, text: !p.cpu && by && !by.cpu && p.x > -3 ? `${by.name} stops ${p.name} at the wall` : null });
  }
  /** Last-moment hop away from an arrow about to land, or a rolling log. Everyone has it; the dodging dial and the Jumper use it more. */
  reflex(p) {
    if (p.dashCd > 0) return; const d = p.brain.dial.dodging, k = p.cpu ? 0.18 : 0.42 + 0.12 * d + (p.c.jump ? 0.22 : 0) + (p.intent === "weave" ? 0.15 : 0);
    for (const a of this.arrows) { if (a.land - a.t > 0.42 || a.land - a.t < 0.12 || (a.seen ||= new Set()).has(p.i)) continue; const t = a.land - a.t, lx = a.x + a.vx * t, ly = a.y + a.vy * t; if (Math.hypot(lx - p.x - p.vx * t, ly - p.y - p.vy * t) > 0.75) continue; a.seen.add(p.i); if (p.rng.next() > k) continue; this.hop(p, ly > p.y ? -1 : 1); return; }
    if (!p.c.jump) for (const l of this.levers) if (l.kind === "log" && l.live > 0 && Math.abs(p.y - l.zone.y) < l.zone.w + 0.25 && l.x > p.x && l.x - p.x < 3 && l.saw !== p.i) { l.saw = p.i; if (p.rng.next() < k) { this.hop(p, p.y > l.zone.y ? 1 : -1, 0.34); return; } }
  }
  hop(p, s, secs = 0.22) { if (Math.abs(p.y + s * 1.2) > this.hy - R) s = -s; p.dash = secs; p.dashCd = (p.c.jump ? 1.3 : 2.4) - 0.15 * p.brain.dial.dodging; p.vx = p.c.speed * 0.5; p.vy = s * 5; this.emit("hop", { id: p.id }); }

  // ---- arrows
  loose(p) {
    const t = p.aimAt; p.cd = 0.22; if (!t || t.wait > 0) return; const c = p.c, careful = p.careful, x0 = 0.15, d0 = dist({ x: x0, y: p.y }, t), T = Math.max(0.25, d0 / c.v), lead = careful ? 0.95 : 0.6;
    const err = (careful ? 0.6 : 1.25) * c.spread * (0.15 + d0 / 7.5) * (t.c.sneak && d0 > 5 ? 1.9 : 1), tx = Math.min(-0.2, t.x + t.vx * T * lead + p.rng.bell() * err * 0.8), ty = t.y + t.vy * T * lead + p.rng.bell() * err, T2 = Math.max(0.2, Math.hypot(tx - x0, ty - p.y) / c.v);
    p.a = Math.atan2(ty - p.y, tx - x0); this.arrows.push({ id: ++this.seq, by: p, x: x0, y: p.y, z: 2.2, vx: (tx - x0) / T2, vy: (ty - p.y) / T2, vz: (0.35 - 2.2 + 0.5 * G * T2 * T2) / T2, t: 0, land: T2, dmg: c.dmg }); this.emit("shot", { id: p.id, x: x0, y: p.y });
  }
  fly() {
    this.arrows = this.arrows.filter((a) => {
      a.t += DT; a.x += a.vx * DT; a.y += a.vy * DT; a.vz -= G * DT; a.z += a.vz * DT;
      for (const c of this.crates) if (a.z < 0.95 && Math.abs(a.x - c.x) < c.hx + 0.05 && Math.abs(a.y - c.y) < c.hy + 0.05) { this.emit("stick", { x: a.x, y: a.y, z: a.z, vx: a.vx, vy: a.vy, vz: a.vz }); return false; }
      if (a.z < 1.25) for (const p of this.zombies) if (p.wait <= 0 && Math.hypot(a.x - p.x, a.y - p.y) < R + 0.12) { const n = norm(a.vx, a.vy); this.knock(p, a.by, a.dmg, n.x * 2, n.y * 2); return false; }
      if (a.z <= 0.05) { this.emit("stick", { x: a.x, y: a.y, z: 0.05, vx: a.vx, vy: a.vy, vz: a.vz }); return false; } return true;
    });
  }
  // ---- traps
  spring(p, l) {
    if (!l || l.cd > 0 || (l.kind === "gate" && this.broken())) return; const T = TRAPS[l.kind]; l.cd = l.full = T.cd * (0.8 + 0.1 * this.A) * p.c.reset; l.by = p; p.traps++; l.saw = -1; this.emit("trap", { kind: l.kind, id: p.id, text: `${p.name} ${T.say}`, y: l.zone.y, x: (l.zone.x0 + l.zone.x1) / 2 });
    if (l.kind === "gate") { l.live = 4.5; this.doors[0].shut = this.t + 4.5; for (const z of this.zombies) if (z.wait <= 0 && z.x > -0.75 && z.x < 1.15 && Math.abs(z.y) < this.doors[0].w + 0.2) this.knock(z, p, 9); }
    if (l.kind === "pit") { l.live = 1.5; } if (l.kind === "glue") l.live = 6.5; if (l.kind === "log") { l.live = 3; l.x = -0.7; l.hit = new Set(); }
  }
  traps() {
    for (const l of this.levers) {
      l.cd = Math.max(0, l.cd - DT); if (l.live <= 0) continue; l.live -= DT;
      if (l.kind === "pit") for (const z of this.zombies) if (z.wait <= 0 && !z.c.jump && z.dash <= 0 && this.at(z, l.zone, -0.1)) { this.emit("fell", { id: z.id, x: z.x, y: z.y }); this.knock(z, l.by, 9); }
      if (l.kind === "log") { l.x -= 6.2 * DT; if (l.x < l.zone.x0) l.live = 0; for (const z of this.zombies) if (z.wait <= 0 && !l.hit.has(z.i) && Math.abs(z.x - l.x) < 0.5 && Math.abs(z.y - l.zone.y) < l.zone.w) { l.hit.add(z.i); if (z.c.jump) { this.emit("hop", { id: z.id }); z.dash = 0.2; continue; } this.knock(z, l.by, 2, -5, 0); } }
    }
  }
  caught(l, secs) { let n = 0; for (const z of this.zombies) { if (z.wait > 0) continue; const q = { x: z.x + z.vx * secs, y: z.y + z.vy * secs }; if (l.kind === "gate" ? q.x > -2.4 && q.x < 1.1 && Math.abs(q.y) < 1.2 : l.kind === "log" ? q.x > -9 && this.at(q, l.zone, -0.05) : this.at(q, l.zone, 0.1)) n += z.c.jump && (l.kind === "log" || l.kind === "pit") ? 0.1 : z.cpu ? 0.9 : 1; } return n; }

  // ---- minds
  thinkArcher(p) {
    if (p.hold > 0 || p.pull > 0) return; const B = p.brain, d = B.dial, live = this.zombies.filter((z) => z.wait <= 0 && z.x < 0), mates = this.archers.filter((q) => q !== p), closeBy = live.filter((z) => z.x > -4).length;
    p.my = 0; const cands = live.map((z) => { const dd = -z.x + 0.35 * Math.abs(z.y - p.y) + (z.hp > p.c.dmg ? 1 : 0) + (z.c.sneak && z.x < -6 ? 4 : 0), dup = mates.filter((q) => q.draw > 0 && q.aimAt === z).length; return { p: z, d: dd * (1 + dup * (0.35 + 0.15 * d.teamwork)), lead: ramp(z.ins, 0, 3), power: z.c.hp / 3 }; }), got = B.pickTarget(cands, 4), t = got?.p, near = live.length ? -Math.max(...live.map((z) => z.x)) : 16;
    const range = 11 - 1.6 * d.patience, can = t && -t.x < range;
    // the entrance in most trouble
    let door = this.doors[0], worst = -1; for (const k of this.doors) { if (!this.open(k) && k.at > this.t + 2) continue; let s = 0; for (const z of live) s += ramp(Math.hypot(z.x, z.y - k.y), 5.5, 0.8); s /= 1 + 0.8 * mates.filter((q) => Math.abs(q.y - k.y) < 1).length; if (s > worst) { worst = s; door = k; } }
    // the best lever to run to
    let lever = null, value = 0; const thr = 1.1 + 0.3 * d.patience + 0.16 * this.A; for (const l of this.levers) { if (l.cd > 0 || (l.kind === "gate" && this.broken()) || mates.some((q) => q.lever === l && q.intent === "pull_lever")) continue; const secs = Math.abs(l.y - p.y) / p.c.walk + 0.4, v = (this.caught(l, secs) * (l.kind === "glue" ? 0.5 : 1)) / Math.max(0.5, thr) - secs * 0.11; if (v > value) { value = v; lever = l; } }
    const sides = this.doors.filter((k) => k.id && this.t > k.at - 3), side = sides.map((k) => ({ k, s: mates.filter((q) => Math.abs(q.y - k.y) < 1.6).length + Math.abs(k.y - p.y) * 0.02 })).sort((a, b) => a.s - b.s)[0];
    const scores = { aim: can ? 0.54 - 0.035 * Math.min(5, closeBy) : 0.1, rapid: can ? 0.38 + 0.045 * Math.min(5, closeBy) : 0.08, pull_lever: lever ? clamp(value, 0, 1.1) * 0.72 : 0, guard_door: 0.1 + 0.28 * Math.min(1.6, worst) * p.c.shove ** 0.7, watch_side: side ? 0.34 / (1 + side.s) + 0.1 * live.filter((z) => Math.abs(z.y - side.k.y) < 2 && z.x > -7).length : 0 };
    const read = (k) => ({ zombies_close: closeBy, ready_traps: this.levers.filter((l) => l.cd <= 0).length, can_still_let_in: Math.max(0, this.target - this.inside - 1), side_doors_open: this.doors.filter((k2) => k2.id && this.open(k2)).length, nearest_zombie: near, time_left: Math.max(0, this.left) })[k];
    const act = p.force !== undefined ? (typeof p.force === "function" ? p.force(this.t) : p.force) : B.choose(scores, read, this.t); p.intent = act; p.target = t; p.lever = act === "pull_lever" ? lever || this.levers[0] : null;
    const goY = (y, slack = 0.12) => { const g = y - p.y; p.my = Math.abs(g) < slack ? 0 : clamp(g * 3, -1, 1); return Math.abs(g) < slack; };
    const shoot = (careful, tgt = t) => { if (p.draw > 0 || p.cd > 0 || !tgt || -tgt.x > range + 2) return; p.aimAt = tgt; p.careful = careful; p.draw = p.drawFull = p.c.draw * (careful ? 1.3 : 0.92) * (0.92 + 0.14 * this.A); p.a = Math.atan2(tgt.y - p.y, tgt.x); };
    if (act === "aim" || act === "rapid") { if (t) goY(clamp(t.y * 0.8 + p.y * 0.2, -this.hy + 0.5, this.hy - 0.5), 1.1); shoot(act === "aim"); }
    else if (act === "pull_lever" && p.lever) { p.draw = 0; if (goY(p.lever.y, 0.25) && !(p.pull > 0)) { p.pull = 0.3; p.hold = 0.5; this.emit("lever", { y: p.lever.y }); } }
    else if (act === "guard_door") { goY(door.y, 0.3); const hit = live.filter((z) => z.x > -1.7 && Math.abs(z.y - p.y) < 1.25); if (hit.length && (p.shoveCd || 0) < this.t) { p.draw = 0; p.shoveCd = this.t + 2.7 / Math.sqrt(p.c.shove); p.hold = 0.25; for (const z of hit) { z.stun = 0.45 + 0.25 * p.c.shove; z.dash = 0; z.vx = -6.5 * Math.sqrt(p.c.shove); z.vy = (z.y - p.y) * 2; p.shoves++; if (p.c.shove > 1) this.knock(z, p, 1, z.vx, z.vy); } this.emit("shove", { id: p.id, y: p.y, x: -0.9 }); } else shoot(false, [...live].sort((a, b) => Math.hypot(a.x, a.y - p.y) - Math.hypot(b.x, b.y - p.y))[0]); }
    else if (act === "watch_side" && side) { goY(side.k.y, 0.4); shoot(false, [...live].filter((z) => Math.abs(z.y - side.k.y) < 3.4).sort((a, b) => b.x - a.x)[0] || t); }
  }
  thinkZombie(p) {
    p.mx = p.my = 0; if (p.wait > 0 || p.stun > 0) return; const B = p.brain, d = B.dial, gate = this.doors[0], mates = this.zombies.filter((q) => q !== p && q.wait <= 0 && q.x < 0.2), pack = mates.filter((q) => dist(p, q) < 3).length, ready = this.levers.filter((l) => l.cd <= 0 && !(l.kind === "gate" && this.broken())), D = -p.x;
    const load = (k) => this.archers.filter((a) => Math.abs(a.y - k.y) < 1.5).length, sides = this.doors.filter((k) => k.id && this.t > k.at - 4 && k.at < 900).map((k) => ({ k, c: Math.hypot(p.x, p.y - k.y) + load(k) * 1.4 })).sort((a, b) => a.c - b.c), side = sides[0]?.k;
    if (!p.seen) p.seen = []; let crate = null, cb = 1e9; for (const c of this.crates) { if (p.seen.includes(c) || c.x < p.x - 0.6) continue; const s = Math.hypot(c.x - p.x, c.y - p.y) + 0.25 * Math.abs(c.y); if (s < cb) { cb = s; crate = c; } }
    const bait = ready.filter((l) => l.kind !== "log").map((l) => ({ l, d: Math.hypot(l.zone.x0 - p.x, l.zone.y - p.y) })).sort((a, b) => a.d - b.d)[0], gateShut = !this.open(gate), late = this.left < 16 && !this.demo;
    const scores = { rush: (gateShut && D < 4 ? 0.2 : 0.5) + (late ? 0.35 : 0) + (D < 2.5 && !gateShut ? 0.35 : 0) + 0.05 * Math.max(0, 2 - ready.length), weave: (0.5 - (D < 2 ? 0.25 : 0)) * (p.c.hp > 1 ? 0.6 : 1), cover: crate && D > 4 && p.seen.length < 2 ? 0.36 + 0.04 * ready.length - (late ? 0.3 : 0) : 0, side_door: side ? (this.open(side) ? 0.62 : 0.4) - 0.03 * Math.max(0, Math.hypot(p.x, p.y - side.y) - D) - 0.06 * load(side) + (gateShut ? 0.15 : 0) : 0, pack: mates.length ? 0.22 + 0.07 * Math.min(4, pack) - (late ? 0.15 : 0) : 0, bait: bait ? 0.1 + (D < 6 && mates.filter((q) => q.x < p.x - 0.5 && p.x - q.x < 6).length > 1 ? 0.22 : 0) : 0 };
    const read = (k) => ({ ready_traps: ready.length, pack_size: pack, still_needed: Math.max(0, this.target - this.inside), gate_distance: D, side_doors_open: this.doors.filter((q) => q.id && this.open(q)).length, time_left: Math.max(0, this.left), armor: p.hp })[k];
    const act = p.force !== undefined ? (typeof p.force === "function" ? p.force(this.t) : p.force) : B.choose(scores, read, this.t); p.intent = act; if (act === "idle") return;
    const best = () => { let b = gate, top = 1e9; for (const k of this.doors) { if (!this.open(k)) continue; const c = Math.hypot(p.x, p.y - k.y) + 0.6 * load(k) + (k.id ? 0 : 0.3); if (c < top) { top = c; b = k; } } return b; };
    const through = (k) => (p.x > -1.6 && Math.abs(p.y - k.y) < k.w - R + 0.12 ? { x: 2, y: k.y } : { x: p.x > -1.1 ? -0.5 : -0.75, y: k.y }), enter = (k) => this.open(k) ? through(k) : { x: -2.1 - (p.i % 3) * 0.5, y: k.y + ((p.i % 5) - 2) * 0.35 };
    let to = null, wob = 0;
    if (act === "rush") to = enter(gate); else if (act === "weave") { to = enter(best()); if (D > 1.4) wob = 1; }
    else if (act === "side_door") to = side ? enter(side) : enter(best());
    else if (act === "cover") { if (!crate) to = enter(best()); else { to = { x: crate.x - crate.hx - R - 0.12, y: crate.y }; if (dist(p, to) < 0.35) { p.hide = (p.hide || 0) + DT * THINK_EVERY; if (p.hide > 0.9 + 0.45 * Math.max(0, -d.bravery) + 0.25 * ready.length) { p.seen.push(crate); p.hide = 0; } } } }
    else if (act === "pack") { const c = mates.filter((q) => dist(p, q) < 7), m = c.length ? { x: c.reduce((s, q) => s + q.x, 0) / c.length, y: c.reduce((s, q) => s + q.y, 0) / c.length } : null; const k = best(); to = pack >= Math.min(2, mates.length) || !m ? enter(k) : { x: Math.max(p.x + 0.2, m.x + 0.6), y: m.y }; }
    else if (act === "bait" && bait) { const z = bait.l.zone; to = Math.sin(this.t * 2.6 + p.i) > -0.1 ? { x: z.x0 + 0.5, y: z.y } : { x: z.x0 - 1.2, y: z.y }; }
    if (!to) to = enter(best()); this.steer(p, to, wob);
  }
  /** Context steering: score 20 headings by progress, mask crates and walls, lean away from live traps. */
  steer(p, to, wob) {
    const gx = to.x - p.x, gy = to.y - p.y, l = Math.hypot(gx, gy); if (l < 0.1) return; const ga = Math.atan2(gy, gx) + (wob ? Math.sin(this.t * 4.6 + p.i * 2) * 0.95 : 0); let top = -1e9, ba = ga;
    for (let k = -1; k < 20; k++) { const a = k < 0 ? ga : (k / 20) * TAU, cx = Math.cos(a), cy = Math.sin(a); let s = Math.cos(a - ga) + (p.head !== undefined ? 0.12 * Math.cos(a - p.head) : 0);
      for (const r of [0.45, 0.95]) { if (r > l + 0.3) continue; const x = p.x + cx * r, y = p.y + cy * r; for (const c of this.crates) if (Math.abs(x - c.x) < c.hx + R && Math.abs(y - c.y) < c.hy + R) s -= 1.6; if (Math.abs(y) > this.hy - R) s -= 1; for (const t of this.levers) if (t.live > 0 && ((t.kind === "glue" && this.at({ x, y }, t.zone)) || (t.kind === "pit" && !p.c.jump && this.at({ x, y }, t.zone, 0.2)) || (t.kind === "log" && t.x > p.x && Math.abs(y - t.zone.y) < t.zone.w + 0.2))) s -= p.cpu ? 0.3 : 0.8; }
      if (s > top) { top = s; ba = a; } }
    p.head = ba; const k = Math.min(1, l / 0.35); p.mx = Math.cos(ba) * k; p.my = Math.sin(ba) * k;
  }

  mvp(p) { return p.team ? p.kills * 2 + p.hits + p.traps * 1.5 + p.shoves * 0.2 : p.ins * 6 + p.best / LEN + 0.15 * p.knocked; }
  result() { const w = this.winner ?? (this.inside >= this.target ? 0 : 1), name = (s) => manifest.sides[s].name; return { winner: w, headline: w ? `Archers win: only ${this.inside} of ${this.target} got in` : `Zombies win: ${this.inside} got in`, teams: [0, 1].map((s) => ({ name: name(s), ids: this.players.filter((p) => p.team === s).map((p) => p.id) })) }; }
  board() { return [{ text: `${this.inside} of ${this.target} in`, color: ZOMBIES.color, ink: "#17233a" }]; }
  ranking() { const { winner } = this.result(); return [...this.players].sort((a, b) => (b.team === winner) - (a.team === winner) || this.mvp(b) - this.mvp(a)).map((p) => p.id); }
  tied() { return false; }
  status(p) {
    const label = p.intent && p.man.actions[p.intent]?.label; if (p.team) return { out: false, team: 1, value: `${p.kills}`, unit: "stopped", intent: p.intent === "pull_lever" && p.lever ? `${label}: ${TRAPS[p.lever.kind].name}` : label ? label + (["aim", "rapid"].includes(p.intent) && p.target && !p.target.cpu ? ` at ${p.target.name}` : "") : "" };
    return { out: false, team: 0, value: `${p.ins}`, unit: "in", intent: p.wait > 0 ? "coming back" : p.stun > 0 ? "knocked back" : label || "" };
  }
  clock() { return Math.max(0, this.left); }
  clockLabel() { return this.broken() ? "Zombies count double" : "Time left"; }
}

const Z = (i, cls, force) => ({ id: "d" + i, name: ["Green", "Pink", "Orange"][i], color: ["green", "pink", "orange"][i], hat: ["party", "duck", "propeller"][i], team: 0, cls, force });
const A = (i, cls, force) => ({ id: "a" + i, name: ["Red", "Blue"][i], color: ["red", "blue"][i], hat: ["viking", "crown"][i], team: 1, cls, force });
const at = (p, x, y) => Object.assign(p, { x, y, vx: 0, vy: 0 });
const FIELD = { levers: ["gate"], crates: [{ x: -7, y: 1.6 }, { x: -6, y: -2.4 }] };
export const demo = [
  { caption: "Zombies: dodge the arrows and get through the gate", secs: 6.2, map: FIELD, players: [Z(0, "jumper", "rush"), Z(1, "runner", "rush"), A(0, "quickbow", "rapid")], prep: (s) => { at(s.zombies[0], -8.5, -0.6); at(s.zombies[1], -7.6, 0.7); at(s.archers[0], 0.5, 1.2); s.zombies[0].brain.dial.dodging = 5; s.zombies[0].c = { ...s.zombies[0].c, speed: 2.6 }; s.archers[0].brain.dial = { ...s.archers[0].brain.dial }; } },
  { caption: "Archers: shoot, or leave your spot to pull a lever", secs: 5.6, map: { ...FIELD, levers: ["log"] }, players: [Z(0, "runner", "rush"), Z(1, "runner", "rush"), Z(2, "runner", "rush"), A(1, "trapper", (t) => (t < 1 ? "aim" : t < 2.6 ? "pull_lever" : "aim"))], prep: (s) => { s.levers[0].y = 2.4; s.levers[0].zone = { x0: -13, x1: -0.7, y: 0, w: 1.1 }; at(s.archers[0], 0.5, -0.5); s.zombies.forEach((z, k) => { at(z, -8.6 - k * 0.7, (k - 1) * 0.6); z.dashCd = 99; }); } },
  { caption: "Traps drop the gate, open a pit or spill glue. Then they reset", secs: 4.6, map: FIELD, players: [Z(0, "runner", "rush"), Z(1, "brute", "rush"), A(0, "trapper", (t) => (t < 1.1 ? "idle" : t < 2.6 ? "pull_lever" : "guard_door"))], prep: (s) => { at(s.zombies[0], -4.4, 0.3); at(s.zombies[1], -5.3, -0.4); s.levers[0].y = 1.6; at(s.archers[0], 0.5, 0.2); s.zombies[0].dashCd = 99; } },
  { caption: "Side doors break open later. In the last 10 seconds, zombies count double", secs: 4.8, map: FIELD, players: [Z(0, "runner", "side_door"), Z(1, "sneak", "side_door"), A(0, "longbow", "aim")], prep: (s) => { s.doors[1].at = 0.8; s.doors[1].y = 2.9; at(s.zombies[0], -5, 1.8); at(s.zombies[1], -6.2, 2.8); at(s.archers[0], 0.5, -2.6); s.archers[0].cd = 99; }, during: (s) => { if (!s.did && s.t > 0.8) { s.did = true; s.emit("door", { y: s.doors[1].y }); } } },
];
