// Capture the Flag: steal theirs, guard yours. Touching a raider on your own half sends them home.
import { DT, TAU, clamp, dist, ramp } from "../engine/core.js";
import { TeamSim, actor, teamUp } from "../engine/arena.js";

export const manifest = {
  id: "flag", name: "Capture the Flag", teams: true, min: 2, max: 10,
  goal: "Carry the other team's flag home more often than they carry yours.",
  rules: ["Cross the line, grab their flag and run it back to your base.", "Get touched on their half and you're sent home.", "Carrying the flag slows you down.", "Captures count double in the last 30 seconds."],
  classes: [
    { id: "runner", name: "Runner", desc: "The fastest legs.", speed: 4.1, reach: 0.72, mass: 0.9 },
    { id: "guard", name: "Guard", desc: "Tags from farther away and is ready again sooner.", speed: 3.4, reach: 0.95, mass: 1, cd: 1.9 },
    { id: "trickster", name: "Trickster", desc: "Hides under a box now and then. Can't be tagged inside it.", speed: 3.82, reach: 0.77, mass: 0.95, cloak: true },
    { id: "blocker", name: "Blocker", desc: "Big and heavy. Slows everyone who runs past it.", speed: 3.1, reach: 0.77, mass: 2, slow: true },
  ],
  dials: {
    aggression: { desc: "goes raiding instead of staying home", up: ["aggress", "attack", "raid", "offense", "steal", "rush"], down: ["stay home", "defens", "passive"] },
    teamwork: { desc: "covers teammates and fills the job nobody is doing", up: ["team", "help", "together", "cover", "protect"], down: ["alone", "selfish", "solo", "ignore teammates"] },
    caution: { desc: "keeps clear of taggers and turns back early", up: ["careful", "cautious", "safe", "don't get caught", "avoid"], down: ["reckless", "yolo", "brave", "no fear"] },
    sneakiness: { desc: "waits for a gap and takes the long way round", up: ["sneak", "wait", "flank", "quiet", "long way", "side"], down: ["straight", "direct", "head on"] },
  },
  actions: {
    steal: { label: "go for the flag", desc: "cross over and grab their flag", dials: { aggression: 1 }, words: ["steal", "grab", "get the flag", "their flag", "attack", "raid"] },
    carry: { label: "run it home", desc: "bring the flag I'm holding back to base", dials: {}, words: ["carry", "run home", "bring it back", "run it back"] },
    escort: { label: "escort", desc: "run beside the teammate who has the flag", dials: { teamwork: 1 }, words: ["escort", "protect the carrier", "cover", "help whoever has"] },
    defend: { label: "guard our flag", desc: "stay near our own flag", dials: { aggression: -1, caution: 0.3 }, words: ["defend", "guard", "stay home", "protect our flag", "goalie"] },
    chase: { label: "chase", desc: "run down a raider on our half", dials: { aggression: 0.2, teamwork: 0.3 }, words: ["chase", "tag", "catch", "hunt", "stop"] },
    recover: { label: "get our flag back", desc: "pick up our flag where it was dropped", dials: { teamwork: 0.5 }, words: ["return", "get our flag back", "recover", "pick up our"] },
    lurk: { label: "lurk", desc: "wait by the line for a gap", dials: { sneakiness: 1 }, words: ["lurk", "wait", "by the line", "middle", "hide"] },
    decoy: { label: "distract", desc: "run around on their half to draw the taggers away", dials: { teamwork: 0.5, aggression: 0.4 }, words: ["decoy", "distract", "draw them", "bait", "lure"] },
  },
  readings: {
    score_gap: { desc: "captures my team is ahead or behind by", lo: 0, hi: 6, mid: 1, high: true, words: ["behind", "losing", "ahead", "winning"] },
    flag_danger: { desc: "raiders on our half", lo: 0, hi: 5, mid: 1, high: true, words: ["raiders", "attackers", "our side", "they attack"] },
    defenders: { desc: "opponents on their own half", lo: 0, hi: 5, mid: 1, high: true, words: ["defenders", "guards", "empty", "nobody home"], lowWords: ["empty", "nobody home"] },
    flag_distance: { desc: "steps to their flag", lo: 0, hi: 30, mid: 8, words: ["close to the flag", "near their flag"] },
    time_left: { desc: "seconds left", lo: 0, hi: 120, mid: 30, words: ["seconds", "end", "late", "last", "double"], lowWords: ["end", "late", "last", "double"] },
  },
  ideas: ["Guard our flag the whole game.", "Wait by the line, then run when they're busy.", "Go for the flag nonstop.", "Run beside whoever has the flag.", "Distract them so someone else can grab it."],
};
export function create(o) { return new Flag(o); }

class Flag extends TeamSim {
  constructor(o) {
    const per = Math.max(2, Math.ceil(o.players.length / 2)); super(manifest, o, teamUp(o.players, per, o.seed || 1, "guard", !o.demo)); this.per = per; this.HL = 7.4 + 0.75 * per; this.HW = 4 + 0.45 * per; this.left = 120; this.bx = this.HL - 1.3;
    const r = this.rng, half = this.demo ? [] : [{ x: this.HL * 0.27, y: this.HW * 0.5 * (r.next() < 0.5 ? 1 : -1), r: 0.62 }, { x: this.HL * 0.52, y: this.HW * r.range(-0.2, 0.2), r: 0.62 }, { x: this.HL * 0.66, y: this.HW * 0.62 * (r.next() < 0.5 ? 1 : -1), r: 0.62 }]; this.walls = half.flatMap((b) => [b, { x: -b.x, y: -b.y, r: b.r }]);
    this.flags = [0, 1].map((s) => ({ s, x: (s ? 1 : -1) * this.bx, y: 0, home: true, by: null, t: 0 })); for (const s of [0, 1]) { const q = this.rng.shuffle(this.all.filter((p) => p.team === s)); q.forEach((p, k) => Object.assign(p, { dir: s ? 1 : -1, x: (s ? 1 : -1) * this.HL * (0.35 + 0.2 * (k % 2)), y: ((k + 0.5) / q.length - 0.5) * this.HW * 1.5, a: s ? Math.PI : 0, cd: 0, waited: 0, back: 0, safe: 0, cloak: 0, ccd: this.rng.range(3, 7), caps: 0, grabs: 0, tags: 0, saves: 0 })); }
  }
  worth(p) { return p.caps * 5 + p.grabs + p.tags * 1.5 + p.saves; }
  homeSide(p) { return p.x * p.dir > 0; }
  mine(p) { return this.flags[p.team]; }
  theirs(p) { return this.flags[1 - p.team]; }
  active(p) { return p.back <= 0; }
  step() {
    if (this.over) return; this.t += DT; this.tick++; const end = this.closing(); if (this.over) return;
    if (!end && !this.demo) { this.left -= DT; if (this.left < 30 && !this.dbl) { this.dbl = true; this.emit("say", { text: "Captures count double" }); } if (this.left <= 0 && !this.golden) { if (this.ahead >= 0) { this.bell(); return; } this.golden = true; this.walls = []; this.emit("golden", { text: "Tied! The walls fold. Next capture wins" }); } if (this.left < -25) { this.bell(); return; } }
    const list = this.rota(); for (const p of list) { if (end) { p.mx = p.my = 0; } else if (p.back > 0) { if ((p.back -= DT) <= 0) { p.x = p.dir * (this.HL - 0.7); p.y = p.rng.range(-0.5, 0.5) * this.HW; p.vx = p.vy = 0; p.safe = 1; } continue; } else if (this.thinks(p)) this.think(p); const drag = this.foes(p).some((q) => q.c.slow && this.active(q) && dist(p, q) < 1.7) ? 0.74 : 1; p.cd -= DT; p.safe -= DT; p.cloak -= DT; p.ccd -= DT; this.walk(p, p.c.speed * (this.homeSide(p) && !p.flag ? 0.94 : 1) * (p.flag ? 0.9 : 1) * drag * (p.cloak > 0 ? 0.8 : 1)); this.blocked(p, this.walls); p.x = clamp(p.x, -this.HL + 0.4, this.HL - 0.4); p.y = clamp(p.y, -this.HW + 0.4, this.HW - 0.4); }
    this.separate(list.filter((p) => this.active(p)), 0.38); if (end) return; for (const p of list) if (this.active(p)) this.touch(p);
    for (const f of this.flags) if (f.by) { f.x = f.by.x; f.y = f.by.y; } else if (!f.home && (f.t -= DT) <= 0) this.sendBack(f, null);
  }
  sendBack(f, p) { f.home = true; f.by = null; f.x = (f.s ? 1 : -1) * this.bx; f.y = 0; if (p) p.saves++; this.emit("return", { s: f.s, id: p?.id, text: p ? `${p.name} brings their flag back` : null }); }
  touch(p) {
    const F = this.theirs(p), M = this.mine(p); if (!F.by && p.back <= 0 && dist(p, F) < 0.75) { F.by = p; F.home = false; p.flag = true; p.grabs++; p.cloak = 0; this.emit("grab", { id: p.id, x: p.x, y: p.y, text: `${p.name} has the flag!` }); }
    if (!M.by && !M.home && dist(p, M) < 0.75) this.sendBack(M, p);
    if (p.flag && this.homeSide(p) && Math.hypot(p.x - p.dir * this.bx, p.y) < 1.5) { const v = this.dbl || this.golden ? 2 : 1; this.score[p.team] += v; p.caps++; p.flag = false; const f = F; f.home = true; f.by = null; f.x = (f.s ? 1 : -1) * this.bx; f.y = 0; this.emit("goal", { id: p.id, team: p.team, x: p.x, y: p.y, text: `${p.name} brings it home!` }); if (this.golden) this.bell(); }
    if (p.cd <= 0 && this.homeSide(p)) for (const q of this.foes(p)) if (this.active(q) && !this.homeSide(q) && q.safe <= 0 && q.cloak <= 0 && dist(p, q) < p.c.reach) { p.cd = p.c.cd || 2.6; p.tags++; q.back = 1.8; this.emit("tag", { id: q.id, by: p.id, x: q.x, y: q.y, text: q.flag ? `${p.name} catches ${q.name}!` : null }); if (q.flag) { q.flag = false; F.x = F.x; const f = this.theirs(q); f.by = null; f.t = 8; f.x = q.x; f.y = q.y; this.emit("dropflag", { s: f.s }); } break; }
  }
  /** Head for a point, bending away from the opponents who could tag me there. */
  run(p, x, y, fear) { let best = -1e9; const foes = this.foes(p).filter((q) => this.active(q) && dist(p, q) < 5), d0 = Math.hypot(x - p.x, y - p.y); if (d0 < 0.25) { p.mx = p.my = 0; return; } const a0 = Math.atan2(y - p.y, x - p.x); for (let k = 0; k < 16; k++) { const a = a0 + (k / 16) * TAU, cx = Math.cos(a), cy = Math.sin(a), nx = p.x + cx * 0.9, ny = p.y + cy * 0.9; let s = (d0 - Math.hypot(x - nx, y - ny)) * 1.2; if (Math.abs(nx) > this.HL - 0.4 || Math.abs(ny) > this.HW - 0.4) s -= 1.6; for (const b of this.walls) s -= 2.5 * ramp(Math.hypot(nx - b.x, ny - b.y), b.r + 0.65, b.r + 0.2); if (fear > 0 && nx * p.dir < 0.2) for (const q of foes) if (this.homeSide(q)) s -= fear * ramp(Math.hypot(nx - q.x - q.vx * 0.2, ny - q.y - q.vy * 0.2), 2.8, 0.7) * (q.cd > 0.8 ? 0.2 : 1.7); if (s > best) { best = s; p.mx = cx; p.my = cy; } } }
  think(p) {
    const d = p.brain.dial, mates = this.mates(p), foes = this.foes(p).filter((q) => this.active(q)), F = this.theirs(p), M = this.mine(p), raid = foes.filter((q) => !this.homeSide(q)), home = foes.filter((q) => this.homeSide(q)), ready = home.filter((q) => q.cd < 0.6), carrier = mates.find((q) => q.flag), doing = (a) => mates.filter((q) => q.intent === a).length, tw = 1 + 0.2 * d.teamwork, n = mates.length + 1, fd = dist(p, F);
    const t = p.brain.pickTarget(raid.filter((q) => q.cloak <= 0).map((q) => ({ p: q, d: dist(p, q) * (q.flag ? 0.4 : 1), lead: q.flag ? 1 : 0.4, power: 1 })), 4)?.p, gap = ready.length ? Math.min(...ready.map((q) => dist(q, F))) : 9; p.target = t;
    const act = this.decide(p, {
      steal: F.by ? 0 : 0.5 + 0.06 * clamp(n - ready.length, -1, 3) + 0.05 * Math.min(2, mates.filter((q) => !this.homeSide(q)).length) + 0.1 * ramp(fd, 5, 1.5) - 0.11 * tw * Math.max(0, doing("steal") + 1 - n * 0.55) + (p.c.id === "runner" ? 0.06 : 0) + 0.05 * Math.min(2, this.behind(p)), carry: p.flag ? 2.5 : 0, escort: carrier ? 0.42 - 0.12 * tw * doing("escort") : 0,
      defend: 0.43 - 0.16 * tw * doing("defend") + (p.c.id === "guard" || p.c.id === "blocker" ? 0.1 : 0) + 0.03 * Math.min(3, this.lead(p)), chase: t ? 0.42 + 0.24 * ramp(dist(p, t), 8, 2) + (t.flag ? 0.3 : 0) - 0.12 * tw * mates.filter((q) => q.intent === "chase" && q.target === t).length : 0, recover: !M.home && !M.by ? 0.75 - 0.03 * dist(p, M) - 0.2 * doing("recover") : 0,
      lurk: F.by ? 0.1 : 0.36 + 0.05 * Math.min(2, ready.length) - 0.09 * p.waited - 0.06 * doing("lurk"), decoy: F.by ? 0.1 : 0.2 + 0.12 * Math.min(1, doing("steal")),
    }, { score_gap: Math.abs(this.score[0] - this.score[1]), flag_danger: raid.length, defenders: home.length, flag_distance: fd, time_left: Math.max(0, this.left) });
    p.waited = act === "lurk" ? p.waited + 0.1 : Math.max(0, p.waited - 0.04); const fear = Math.max(0.15, 1 + 0.28 * d.caution); if (p.c.cloak && p.ccd <= 0 && !this.homeSide(p) && !p.flag && ready.some((q) => dist(p, q) < 2.4)) { p.cloak = 2; p.ccd = 6.5; this.emit("cloak", { id: p.id }); }
    switch (act) {
      case "steal": { const wide = fd > 5 ? (p.phase % 2 ? 1 : -1) * this.HW * (0.25 + 0.15 * Math.max(0, d.sneakiness)) : 0; this.run(p, F.x, F.y + wide, fear * ramp(fd, 0.8, 2.4)); break; }
      case "carry": this.run(p, p.dir * this.bx, 0, fear * 1.2); break;
      case "escort": if (carrier) { const q = ready.sort((a, b) => dist(a, carrier) - dist(b, carrier))[0]; this.run(p, q ? (q.x + carrier.x) / 2 : carrier.x + p.dir, q ? (q.y + carrier.y) / 2 : carrier.y, 0.2); } break;
      case "defend": { const q = [...raid].sort((a, b) => dist(a, M) - dist(b, M))[0], k = q && dist(q, M) < 5.5 ? (p.cd <= 0.4 ? 0.75 : 0.25) : 0.2; this.run(p, q ? M.x + (q.x - M.x) * k : p.dir * (this.bx - 1.6), q ? M.y + (q.y - M.y) * k : Math.sin(this.t + p.phase) * 1.2, 0); break; }
      case "chase": if (t) this.run(p, t.x + t.vx * 0.3, t.y + t.vy * 0.3, 0); break;
      case "recover": this.run(p, M.x, M.y, fear * 0.5); break;
      case "lurk": { let y = 0, top = -1; for (let k = -2; k <= 2; k++) { const c = k * this.HW * 0.4, m = Math.min(9, ...home.map((q) => Math.abs(q.y - c))) - 0.15 * Math.abs(c - p.y) - mates.filter((q) => q.intent === "lurk" && Math.abs(q.y - c) < 1.2).length * 2; if (m > top) { top = m; y = c; } } this.run(p, p.dir * 0.8, y, fear); break; }
      case "decoy": { const q = [...ready].sort((a, b) => dist(a, p) - dist(b, p))[0], s = F.y - p.y < 0 || p.phase % 2 ? 1 : -1; this.run(p, q && dist(q, p) < 2.6 ? p.dir * 0.6 : -p.dir * this.HL * 0.4, s * this.HW * 0.7, fear * 1.2); break; }
    }
  }
  status(p) { return { out: false, value: String(p.caps), unit: p.caps === 1 ? "capture" : "captures", intent: p.back > 0 ? "sent home" : p.cloak > 0 ? "hiding in a box" : this.label(p, ["chase"]) }; }
  clock() { return this.golden ? null : Math.max(0, this.left); }
  clockLabel() { return this.golden ? "Next capture wins" : this.left < 30 ? "Double captures" : "Time left"; }
}
const at = (p, x, y, a = 0) => Object.assign(p, { x, y, a, ccd: 99, safe: 0 }), walkTo = (s, f) => { s.think = (p) => { p.mx = p.my = 0; const g = f(p, s); if (g) s.go(p, g[0], g[1], 0.3); }; };
export const demo = [
  { caption: "Cross the line and grab their flag", secs: 3.4, players: [actor(0, "runner", "steal", 0), actor(1, "guard", "idle", 1)], prep: (s) => { at(s.all[0], -1, 1); at(s.all[1], 3.4, -3, 2); walkTo(s, (p) => (p.team ? null : [s.bx, 0])); } },
  { caption: "Get touched on their half and you're sent home", secs: 3.2, players: [actor(0, "runner", "carry", 0), actor(1, "guard", "chase", 1)], prep: (s) => { at(s.all[0], 6, 0.5, 3.1); at(s.all[1], 3, -2.6, 1); s.flags[1].by = s.all[0]; s.flags[1].home = false; s.all[0].flag = true; walkTo(s, (p) => (p.team ? (s.all[0].back > 0 ? null : [s.all[0].x, s.all[0].y]) : [-6, 0])); } },
  { caption: "Bring it back to your base to score", secs: 3.4, players: [actor(0, "runner", "carry", 0), actor(2, "blocker", "escort", 0), actor(1, "guard", "chase", 1)], prep: (s) => { at(s.all[0], 0.6, 0.4, 3.1); at(s.all[1], 1.4, 1.4, 3.1); at(s.all[2], 3.4, -0.4, 3.1); s.flags[1].by = s.all[0]; s.flags[1].home = false; s.all[0].flag = true; walkTo(s, (p) => (p.team ? [0.6, 0] : p === s.all[0] ? [-s.bx, 0] : [0, 1])); } },
];
