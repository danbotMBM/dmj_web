// Tiny Kitchen: two small kitchens side by side. Each toy takes a job, carries things about, and serves.
import { DT, clamp, dist, ramp } from "../engine/core.js";
import { TeamSim, actor, teamUp } from "../engine/arena.js";

export const manifest = {
  id: "kitchen", name: "Tiny Kitchen", teams: true, min: 2, max: 10,
  goal: "Serve more food than the kitchen next door.",
  rules: ["Salad: chop a tomato, plate it, serve it. 1 point.", "Soup: chop two, cook them, plate it, serve it. 3 points.", "Leave a pot too long and it catches fire.", "The dish of the moment counts double. So does everything in the last 30 seconds."],
  classes: [
    { id: "chopper", name: "Chopper", desc: "Chops twice as fast.", speed: 3.1, chop: 2 },
    { id: "cook", name: "Cook", desc: "Pots cook faster and burn later.", speed: 3.1, cook: 1.6 },
    { id: "runner", name: "Runner", desc: "The fastest feet in the kitchen.", speed: 4 },
    { id: "dishwasher", name: "Dishwasher", desc: "Washes plates three times as fast and puts out fires in a blink.", speed: 3.3, wash: 3 },
  ],
  dials: {
    teamwork: { desc: "does whatever job is missing", up: ["team", "help", "whatever is needed", "fill in", "support"], down: ["alone", "selfish", "my own thing", "ignore"] },
    haste: { desc: "rushes. Faster, but sometimes drops things", up: ["fast", "rush", "hurry", "speed", "quick"], down: ["careful", "slow", "don't drop", "steady", "safe"] },
    focus: { desc: "sticks to one job instead of switching", up: ["only", "focus", "stick", "specialize", "just do", "always"], down: ["switch", "a bit of everything", "flexible"] },
    mischief: { desc: "bothers the other kitchen", up: ["mischief", "sabotage", "throw", "annoy", "mess with", "prank"], down: ["fair", "nice", "ignore the other"] },
  },
  actions: {
    chop: { label: "chop", desc: "fetch a tomato and chop it", dials: {}, words: ["chop", "cut", "tomato", "ingredients", "prep"] },
    cook: { label: "fill the pot", desc: "put chopped tomatoes in a pot", dials: {}, words: ["cook", "pot", "stove", "boil"] },
    salad: { label: "serve salad", desc: "plate a chopped tomato and serve it", dials: { haste: 0.3 }, words: ["salad"] },
    soup: { label: "serve soup", desc: "plate soup that is done and serve it", dials: { teamwork: 0.2 }, words: ["soup", "serve", "deliver", "waiter"] },
    wash: { label: "wash up", desc: "wash dirty plates", dials: { teamwork: 0.4 }, words: ["wash", "dishes", "clean", "plates"] },
    fire: { label: "put out the fire", desc: "put out a burning pot", dials: { teamwork: 0.4 }, words: ["fire", "extinguish", "burning", "burn"] },
    throw: { label: "throw a tomato", desc: "throw a tomato at someone in the other kitchen", dials: { mischief: 1 }, words: ["throw", "sabotage", "other kitchen", "other team", "distract"] },
  },
  readings: {
    points_gap: { desc: "points between the two kitchens", lo: 0, hi: 30, mid: 4, high: true, words: ["behind", "losing", "ahead", "winning"] },
    chopped: { desc: "chopped tomatoes waiting on our boards", lo: 0, hi: 4, mid: 1, high: true, words: ["chopped", "on the board"] },
    clean_plates: { desc: "clean plates we have", lo: 0, hi: 5, mid: 1, words: ["plates", "run out", "no plates"], lowWords: ["run out", "no plates"] },
    soups_ready: { desc: "pots with finished soup", lo: 0, hi: 3, mid: 1, high: true, words: ["soup is ready", "ready", "done"] },
    time_left: { desc: "seconds left", lo: 0, hi: 120, mid: 30, words: ["seconds", "end", "late", "last", "double"], lowWords: ["end", "late", "last", "double"] },
  },
  ideas: ["Only chop. Never stop chopping.", "Serve soup as soon as it's done.", "Keep the plates clean and watch for fires.", "Salads only, as fast as you can.", "Throw tomatoes at the other kitchen whenever we're ahead."],
};
const CHOP = 2.4, COOK = 8, BURN = 9, WASH = 1.9, SECS = 120; export const PTS = { salad: 1, soup: 3 };
export function create(o) { return new Kitchen(o); }

class Kitchen extends TeamSim {
  constructor(o) {
    const per = Math.max(2, Math.ceil(o.players.length / 2)); super(manifest, o, teamUp(o.players, per, o.seed || 1, "runner", !o.demo)); this.per = per; this.KW = 5.6 + 0.55 * per; this.KD = 2.5; this.left = SECS; this.special = "soup"; this.specT = 24; this.shots = []; this.ids = 0; this.first = -1;
    const boards = per < 3 ? 2 : 3, pots = per < 3 ? 1 : 2, w = this.KW, back = ["crate", ...Array(boards).fill("board")], front = ["plates", ...Array(pots).fill("pot"), "sink", "hatch"]; this.K = [0, 1].map((s) => { const sg = s ? 1 : -1, X = (u) => sg * (0.9 + w - u), mk = (kind, u, y) => ({ kind, s, x: X(u), y, sx: X(u), sy: y * 0.66 }), st = [...back.map((k, i) => mk(k, 0.6 + ((w - 1.2) * i) / (back.length - 1), -this.KD)), ...front.map((k, i) => mk(k, 0.6 + ((w - 1.2) * i) / (front.length - 1), this.KD))]; for (const q of st) Object.assign(q, q.kind === "board" ? { item: null, k: 0, by: null } : q.kind === "pot" ? { n: 0, t: 0, state: "empty", by: null, boost: 1 } : {}); return { s, st, clean: per < 4 ? 3 : 4, dirty: 0, wash: 0, due: [], served: 0 }; });
    for (const s of [0, 1]) { const q = this.rng.shuffle(this.all.filter((p) => p.team === s)); q.forEach((p, k) => Object.assign(p, { x: (s ? 1 : -1) * (0.9 + w * ((k + 0.7) / (q.length + 0.4))), y: k % 2 ? 0.5 : -0.5, hold: null, job: null, phaseJ: 0, wait: 0, last: null, lastT: 0, served: 0, pts: 0, helped: 0, thrown: 0 })); }
  }
  worth(p) { return p.pts + p.helped; }
  of(s, kind) { return this.K[s].st.filter((q) => q.kind === kind); }
  mult(dish) { return (dish === this.special ? 2 : 1) * (this.left < 30 ? 2 : 1); }
  step() {
    if (this.over) return; this.t += DT; this.tick++; const end = this.closing(); if (this.over) return;
    if (!end && !this.demo) { this.left -= DT; if (this.left < 30 && !this.rush) { this.rush = true; this.emit("say", { text: "Dinner rush! Everything counts double" }); } if ((this.specT -= DT) <= 0) { this.specT = 24; this.special = this.special === "soup" ? "salad" : "soup"; this.emit("special", { dish: this.special, text: `${this.special === "soup" ? "Soup" : "Salad"} counts double now` }); } if (this.left <= 0) { this.bell(); return; } }
    for (const K of this.K) { for (const q of K.st) if (q.kind === "pot" && (q.state === "cooking" || q.state === "ready")) { q.t += DT * (q.state === "cooking" ? q.boost : 1 / q.boost); if (q.state === "cooking" && q.t >= COOK) { q.state = "ready"; q.t = 0; this.emit("ready", { x: q.x, y: q.y }); } else if (q.state === "ready" && q.t >= BURN) { q.state = "fire"; q.n = 0; q.k = 0; this.emit("fire", { x: q.x, y: q.y, text: `${this.teamName(K.s)}'s pot is on fire!` }); } } K.due = K.due.filter((t) => { if (this.t < t) return true; K.dirty++; return false; }); }
    const list = this.rota(); for (const p of list) { if (end) { p.mx = p.my = 0; } else if (p.stun <= 0) this.work(p); this.walk(p, p.c.speed * (1 + 0.04 * p.brain.dial.haste)); const sg = p.team ? 1 : -1; p.x = sg * clamp(sg * p.x, 1.25, 0.9 + this.KW - 0.3); p.y = clamp(p.y, -this.KD * 0.68, this.KD * 0.68); } this.separate(list, 0.26);
    for (const b of this.shots) { b.t += DT; if (b.t >= b.full) { const q = b.on, ok = Math.hypot(q.x - b.x1, q.y - b.y1) < 0.75; this.emit("splat", { x: b.x1, y: b.y1, id: ok ? q.id : null, text: ok ? `${b.by.name} hits ${q.name} with a tomato` : null }); if (ok) { q.stun = 1.9; b.by.helped += 0.5; if (q.hold && q.hold !== "plate") { this.emit("spill", { x: q.x, y: q.y }); if (q.hold === "salad" || q.hold === "soup") this.K[q.team].due.push(this.t + 1); } else if (q.hold === "plate") this.K[q.team].clean++; q.hold = null; this.free(q); } } } this.shots = this.shots.filter((b) => b.t < b.full);
  }
  free(p) { for (const q of this.K[p.team].st) if (q.by === p) q.by = null; p.job = null; p.phaseJ = 0; p.wait = 0; }
  at(p, q) { return this.go(p, q.sx, q.sy, 0.25) < 0.42; }
  take(p, secs, k = 1) { p.mx = p.my = 0; p.wait += DT * k; if (p.wait < secs) return false; p.wait = 0; return true; }
  done(p) { p.last = p.job; this.free(p); }
  work(p) {
    if (!p.job) { p.mx = p.my = 0; if (this.thinks(p)) this.pickJob(p); if (!p.job) return; } const K = this.K[p.team], s = p.team, near = (l) => l.sort((a, b) => dist(p, a) - dist(p, b))[0], slip = () => { if (this.demo || p.rng.next() > Math.max(0, 0.02 + 0.035 * p.brain.dial.haste)) return false; this.emit("spill", { id: p.id, x: p.x, y: p.y, text: `${p.name} drops a ${p.hold === "tomato" ? "tomato" : p.hold}` }); if (p.hold === "salad" || p.hold === "soup") K.due.push(this.t + 1); p.hold = null; p.stun = 0.6; this.free(p); return true; };
    switch (p.job) {
      case "chop": { const b = p.b; if (!p.hold && b.item === null) { const c = this.of(s, "crate")[0]; if (this.at(p, c) && this.take(p, 0.25)) { p.hold = "tomato"; this.emit("pick", { id: p.id }); } } else if (p.hold) { if (this.at(p, b) && this.take(p, 0.15)) { if (slip()) break; p.hold = null; b.item = "tomato"; b.k = 0; } } else if (b.item === "tomato") { if (!this.at(p, b)) break; p.mx = p.my = 0; b.k += (DT * (p.c.chop || 1)) / CHOP; if (this.tick % 14 === 0) this.emit("chop", { id: p.id, x: b.x, y: b.y }); if (b.k >= 1) { b.item = "chopped"; p.helped += 0.4; this.done(p); } } else this.done(p); break; }
      case "cook": { if (!p.hold) { if (p.b.item !== "chopped") { this.done(p); break; } if (this.at(p, p.b) && this.take(p, 0.2)) { p.b.item = null; p.b.by = null; p.hold = "chopped"; } } else { const q = this.of(s, "pot").find((z) => z === p.q && z.state === "empty") || this.of(s, "pot").find((z) => z.state === "empty"); if (!q) { this.go(p, p.q.sx, p.q.sy * 0.4, 0.4); if ((p.giveUp = (p.giveUp || 0) + DT) > 4) { p.giveUp = 0; p.hold = null; this.done(p); } break; } p.giveUp = 0; if (this.at(p, q) && this.take(p, 0.2)) { p.hold = null; q.n++; q.boost = Math.max(q.n > 1 ? q.boost : 1, p.c.cook || 1); p.helped += 0.5; this.emit("plop", { x: q.x, y: q.y }); if (q.n >= 2) { q.state = "cooking"; q.t = 0; } this.done(p); } } break; }
      case "salad": case "soup": { const pl = this.of(s, "plates")[0], src = p.job === "salad" ? p.b : p.q; if (!p.hold) { if (K.clean < 1) { this.done(p); break; } if (this.at(p, pl) && this.take(p, 0.15)) { K.clean--; p.hold = "plate"; } } else if (p.hold === "plate") { const good = p.job === "salad" ? src.item === "chopped" : src.state === "ready", soon = p.job === "soup" && src.state === "cooking"; if (!good && !soon) { K.clean++; p.hold = null; this.done(p); break; } if (this.at(p, src)) { if (good && this.take(p, 0.2)) { if (p.job === "salad") { src.item = null; src.by = null; } else { src.state = "empty"; src.n = 0; src.by = null; } p.hold = p.job; this.emit("plate", { id: p.id }); } } } else { const h = this.of(s, "hatch")[0]; if (this.at(p, h) && this.take(p, 0.15)) { if (slip()) break; const v = PTS[p.hold] * this.mult(p.hold), dish = p.hold; this.score[s] += v; if (this.first < 0) this.first = s; p.served++; p.pts += v; K.served++; K.due.push(this.t + 3); p.hold = null; this.emit("serve", { id: p.id, x: h.x, y: h.y, dish, v, text: `${p.name} serves ${dish}: ${v} ${v === 1 ? "point" : "points"}` }); this.done(p); } } break; }
      case "wash": { const k = this.of(s, "sink")[0]; if (K.dirty < 1) { this.done(p); break; } if (this.at(p, k)) { p.mx = p.my = 0; K.wash += (DT * (p.c.wash || 1)) / WASH; if (K.wash >= 1) { K.wash = 0; K.dirty--; K.clean++; p.helped += 0.4; this.emit("clean", { x: k.x, y: k.y }); if (K.dirty < 1) this.done(p); } } break; }
      case "fire": { const q = near(this.of(s, "pot").filter((z) => z.state === "fire")); if (!q) { this.done(p); break; } if (this.at(p, q)) { p.mx = p.my = 0; q.k += (DT * (p.c.wash || 1)) / 2.6; if (q.k >= 1) { q.state = "empty"; q.n = 0; p.helped++; this.emit("doused", { x: q.x, y: q.y }); this.done(p); } } break; }
      case "throw": { if (!p.hold) { const c = this.of(s, "crate")[0]; if (this.at(p, c) && this.take(p, 0.2)) p.hold = "tomato"; } else { const sg = s ? 1 : -1; if (this.go(p, sg * 1.4, p.y * 0.5, 0.3) < 0.5 || this.t - p.jobT > 4) { const foes = this.foes(p), q = p.brain.pickTarget(foes.map((z) => ({ p: z, d: dist(p, z), lead: z.pts / 30 + (z.hold ? 0.5 : 0), power: 0.5 })), 4).p, full = 0.35 + dist(p, q) * 0.06; this.shots.push({ id: ++this.ids, by: p, on: q, x0: p.x, y0: p.y, x1: q.x + q.vx * full, y1: q.y + q.vy * full, t: 0, full }); p.hold = null; p.thrown = this.t; this.emit("toss", { id: p.id }); this.done(p); } } break; }
    }
  }
  pickJob(p) {
    const s = p.team, K = this.K[s], mates = this.mates(p), on = (j) => mates.filter((q) => q.job === j).length, tw = 1 + 0.22 * p.brain.dial.teamwork, boards = this.of(s, "board"), pots = this.of(s, "pot"), open = boards.filter((b) => b.item !== "chopped" && !b.by), cut = boards.filter((b) => b.item === "chopped" && !b.by), room = pots.filter((q) => q.state === "empty").reduce((a, q) => a + 2 - q.n, 0) - on("cook"), soups = pots.filter((q) => !q.by && (q.state === "ready" || (q.state === "cooking" && q.t > COOK * 0.65))), fires = pots.filter((q) => q.state === "fire"), soupy = this.special === "soup", foes = this.foes(p), stick = (j) => (p.last === j ? 0.05 + 0.05 * Math.max(0, p.brain.dial.focus) : 0), hurry = soups.some((q) => q.state === "ready");
    const act = this.decide(p, {
      chop: open.length ? 0.48 - 0.09 * tw * on("chop") + (p.c.chop ? 0.12 : 0) - 0.04 * cut.length + stick("chop") : 0, cook: cut.length && room > 0 && this.left > 14 ? 0.56 + (soupy ? 0.06 : -0.04) + (p.c.cook ? 0.12 : 0) + stick("cook") : 0, salad: cut.length && K.clean > on("soup") ? 0.42 + (soupy ? 0 : 0.14) + (this.left < 16 ? 0.25 : 0) + (cut.length > 1 ? 0.06 : 0) + stick("salad") : 0,
      soup: soups.length && K.clean > 0 ? 0.66 + (hurry ? 0.12 : 0) + stick("soup") : 0, wash: K.dirty > 0 && !on("wash") ? 0.3 + 0.2 * ramp(K.clean, 2, 0) + 0.04 * K.dirty + (p.c.wash ? 0.16 : 0) + stick("wash") : 0, fire: fires.length > on("fire") ? 0.8 + (p.c.wash ? 0.2 : 0) : 0, throw: !p.thrown || this.t - p.thrown > 7 ? 0.18 + 0.02 * mates.length : 0.02,
    }, { points_gap: Math.abs(this.score[0] - this.score[1]), chopped: cut.length, clean_plates: K.clean, soups_ready: pots.filter((q) => q.state === "ready").length, time_left: this.left });
    const near = (l) => [...l].sort((a, b) => dist(p, a) - dist(p, b))[0], J = (b, q) => { p.job = act; p.jobT = this.t; p.b = b; p.q = q; if (b) b.by = p; if (q && act === "soup") q.by = p; }; p.wait = 0;
    if (act === "chop" && open.length) J(near(open.filter((b) => b.item)) || near(open)); else if (act === "cook" && cut.length) J(near(cut), pots.find((q) => q.state === "empty" && q.n) || pots.find((q) => q.state === "empty") || pots[0]); else if (act === "salad" && cut.length && K.clean > 0) J(near(cut)); else if (act === "soup" && soups.length && K.clean > 0) J(null, soups.sort((a, b) => (b.state === "ready") - (a.state === "ready") || b.t - a.t)[0]); else if ((act === "wash" && K.dirty) || (act === "fire" && fires.length) || (act === "throw" && foes.length)) J();
  }
  get ahead() { return this.score[0] === this.score[1] ? (this.left <= 0 ? this.first : -1) : this.score[0] > this.score[1] ? 0 : 1; }
  status(p) { return { out: false, value: String(p.pts), unit: "pts", intent: p.stun > 0 ? "covered in tomato" : p.job ? this.label({ ...p, intent: p.job }) : "looking for a job" }; }
  clock() { return Math.max(0, this.left); }
  clockLabel() { return this.left < 30 ? "Dinner rush" : `${this.special === "soup" ? "Soup" : "Salad"} counts double`; }
}
const put = (p, q) => Object.assign(p, { x: q.sx, y: q.sy }), kit = (s, k, i = 0) => s.of(0, k)[i];
export const demo = [
  { caption: "Fetch a tomato and chop it", secs: 4.2, players: [actor(0, "chopper", "chop", 0)], prep: (s) => { const c = kit(s, "crate"); s.all[0].x = c.sx + 1.2; s.all[0].y = 0; } },
  { caption: "Plate it and serve it: salad, 1 point", secs: 4.6, players: [actor(0, "runner", "salad", 0)], prep: (s) => { kit(s, "board").item = "chopped"; s.special = "soup"; const c = kit(s, "plates"); s.all[0].x = c.sx + 0.8; s.all[0].y = 0.6; } },
  { caption: "Two in the pot makes soup, 3 points. Don't let it burn", secs: 4.8, players: [actor(1, "cook", "cook", 0), actor(2, "runner", "idle", 0)], prep: (s) => { const q = kit(s, "pot"); q.n = 1; kit(s, "board").item = "chopped"; put(s.all[0], kit(s, "board")); s.all[1].x = kit(s, "hatch").sx; s.all[1].y = 0.5; }, during: (s) => { const q = kit(s, "pot"); if (q.state === "cooking" && q.t < 7) q.t = 7; if (q.state === "ready" && q.t < BURN - 0.9) q.t = BURN - 0.9; s.all[0].force = q.n ? "idle" : "cook"; } },
  { caption: "Throw a tomato at the other kitchen", secs: 3, players: [actor(3, "runner", "throw", 0), actor(4, "cook", "idle", 1)], prep: (s) => { Object.assign(s.all[0], { x: -2.4, y: 0.2, hold: "tomato", job: "throw", jobT: 0 }); Object.assign(s.all[1], { x: 3, y: 0 }); } },
];
