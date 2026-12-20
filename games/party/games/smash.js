// Pocket Smash: a side-on platform fight. x is along the stage, y is up.
import { DT, clamp, dist, ramp } from "../engine/core.js";
import { Sim, actor } from "../engine/arena.js";

export const manifest = {
  id: "smash", name: "Pocket Smash", teams: false, min: 2, max: 10,
  goal: "Knock everyone else off the stage.",
  rules: ["Every hit raises your damage. More damage means you fly farther.", "Fly off the screen and you lose a life.", "You can jump back if you still have a jump left.", "Hit nobody for 6 seconds and your damage climbs. At 200% you pop."],
  classes: [
    { id: "heavy", name: "Heavy", desc: "Hits hard and is hard to launch. Slow.", speed: 4.5, weight: 128, power: 1.08, jumps: 2, reach: 1.15, cd: 1.08 },
    { id: "feather", name: "Feather", desc: "Three jumps and quick feet, but flies far.", speed: 5.9, weight: 81, power: 1, jumps: 3, reach: 1.1, cd: 0.85 },
    { id: "grappler", name: "Grappler", desc: "Grabs and throws. Shields don't stop it.", speed: 5, weight: 106, power: 1, jumps: 2, reach: 1.12, cd: 0.95, grab: true },
    { id: "slugger", name: "Slugger", desc: "Long reach with a slow swing.", speed: 4.7, weight: 102, power: 1.04, jumps: 2, reach: 1.6, cd: 1.15 },
  ],
  dials: {
    aggression: { desc: "goes in and keeps swinging", up: ["aggress", "attack", "fight", "rush", "brutal", "non stop", "all out"], down: ["peaceful", "passive", "run away", "avoid"] },
    caution: { desc: "shields and keeps away from the edge", up: ["careful", "cautious", "shield", "defens", "safe", "surviv", "block"], down: ["reckless", "brave", "yolo", "never shield"] },
    patience: { desc: "charges big smashes and waits for high damage", up: ["patien", "charge", "big hit", "wait", "one hit"], down: ["quick", "spam", "impatient", "small hits"] },
    greed: { desc: "chases people off the edge to finish them", up: ["greed", "chase", "finish", "edge", "off the stage", "kill"], down: ["stay on stage", "stay in the middle", "never leave"] },
  },
  actions: {
    rush: { label: "rush", desc: "run at the target and land quick hits", dials: { aggression: 1, patience: -0.3 }, words: ["rush", "attack", "fight", "go in", "punch", "combo"] },
    poke: { label: "poke", desc: "hit from the edge of reach, then back off", dials: { caution: 0.3, aggression: 0.2 }, words: ["poke", "hit and run", "jab", "keep distance", "back off"] },
    smash: { label: "charge a smash", desc: "charge a heavy hit that sends the target flying", dials: { patience: 0.8, aggression: 0.4 }, words: ["smash", "charge", "heavy hit", "big hit", "launch", "knock off"] },
    shield: { label: "shield", desc: "block hits for a moment", dials: { caution: 1, aggression: -0.5 }, words: ["shield", "block", "guard", "defend"] },
    high_ground: { label: "go up", desc: "jump to a floating platform and fight from there", dials: { caution: 0.4, patience: 0.3 }, words: ["platform", "high ground", "go up", "above", "climb", "top"] },
    edge_guard: { label: "guard the edge", desc: "hit people who are trying to get back on the stage", dials: { greed: 1 }, words: ["edge", "ledge", "getting back", "chase", "off the stage", "finish"] },
    avoid: { label: "keep away", desc: "stay far from everyone", dials: { caution: 0.8, aggression: -1 }, words: ["avoid", "run away", "hide", "keep away", "survive", "let them fight"] },
  },
  readings: {
    my_damage: { desc: "my damage percent. High means I fly far", lo: 0, hi: 200, mid: 80, high: true, words: ["my damage", "hurt", "damaged", "i'm at"] },
    target_damage: { desc: "my target's damage percent", lo: 0, hi: 200, mid: 80, high: true, words: ["their damage", "weak", "they are hurt", "high damage"] },
    my_lives: { desc: "lives I have left", lo: 0, hi: 3, mid: 1, words: ["last life", "lives"], lowWords: ["last life"] },
    players_left: { desc: "players still in, me included", lo: 1, hi: 10, mid: 3, words: ["players left", "one on one", "final two", "last two"], lowWords: ["one on one", "final two", "last two"] },
    enemies_near: { desc: "opponents within three steps", lo: 0, hi: 9, mid: 1, high: true, words: ["crowd", "surrounded", "near me", "close"] },
    edge_distance: { desc: "steps to the nearest edge of the stage", lo: 0, hi: 10, mid: 2, words: ["edge", "ledge"] },
    time: { desc: "seconds since the start", lo: 0, hi: 120, mid: 50, high: true, words: ["late", "early", "start", "end"], lowWords: ["early", "start"] },
  },
  ideas: ["Hide up high until only two are left.", "Charge a smash whenever someone is badly hurt.", "Wait at the edge and stop people getting back.", "Attack Red, then run away.", "Shield a lot, then hit back."],
};
const G = 23, JUMP = 10.2, PW = 0.4; export const FLOOR = -6, ROOF = 10.5, SIDE = 5.5;
export function create(o) { return new Smash(o); }

class Smash extends Sim {
  constructor(o) {
    super(manifest, o, o.players); const n = this.all.length; this.half = this.map.half || 3.7 + 0.48 * Math.max(3, n); this.lives = n >= 7 ? 2 : 3; const h = this.half, m = this.main = { id: 0, x: 0, y: 0, w: h }, f = [{ id: 1, x: -h * 0.55, y: 2, w: 1.25 }, { id: 2, x: h * 0.55, y: 2, w: 1.25 }]; if (n > 3) f.push({ id: 3, x: 0, y: 3.9, w: 1.35 }); if (n > 6) f.push({ id: 4, x: 0, y: 1.9, w: 1.1 }); this.plats = this.demo && this.map.bare ? [m] : [m, ...f];
    const q = this.rng.shuffle([...this.all]); q.forEach((p, k) => Object.assign(p, { x: ((k + 0.5) / n - 0.5) * 2 * (h - 0.8), y: 0, face: 1, on: m, jumps: p.c.jumps, dmg: 0, lives: this.lives, cd: this.rng.range(0.2, 1), swing: null, shield: 0, guard: 1, inv: 0, back: 0, dir: 0, drop: 0, kos: 0, by: null, outT: 0, jcd: 0 })); for (const p of this.all) p.face = p.x > 0 ? -1 : 1;
  }
  off(p) { return Math.abs(p.x) > this.half; }
  here(p) { return !p.out && p.back <= 0; }
  step() {
    if (this.over) return; this.t += DT; this.tick++; const end = this.closing(); if (this.over) return; const t = this.t;
    if (!end && !this.demo) { if (t > 57 && !this.told) { this.told = true; this.emit("warn", { text: "The floating platforms are about to drop" }); } if (t > 60 && this.plats.length > 1) { this.emit("drop", { plats: this.plats.slice(1) }); this.plats = [this.main]; for (const p of this.all) if (p.on && p.on !== this.main) p.on = null; } for (const p of this.all) if (this.here(p)) { p.cold = t - (p.landed || 0) > 6; if (p.cold && (p.dmg = Math.min(300, p.dmg + 13 * DT)) >= 200) { p.by = null; p.landed = t; this.emit("pop", { id: p.id, x: p.x, y: p.y, text: `${p.name} hid for too long` }); p.vy = 22; p.vx = 0; p.on = null; p.stun = 1; } } if (t > 80) { if (!this.fuse) { this.fuse = true; this.emit("warn", { text: "Everyone's damage is climbing" }); } for (const p of this.all) if (this.here(p)) p.dmg = Math.min(300, p.dmg + 3 * DT); } }
    const list = this.rota(); for (const p of list) { if (p.out) continue; if (p.back > 0) { if ((p.back -= DT) <= 0) this.enter(p); continue; } if (!end && this.thinks(p)) this.think(p); if (end) p.dir = 0; this.move(p); } for (const p of list) if (this.here(p)) this.attack(p);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = list[i], b = list[j]; if (!this.here(a) || !this.here(b) || !a.on || a.on !== b.on) continue; const d = b.x - a.x, o = PW * 1.7 - Math.abs(d); if (o > 0) { const k = (d || a.phase - b.phase) > 0 ? 1 : -1; a.x -= k * o * 0.12; b.x += k * o * 0.12; } }
    if (end || this.demo) return; const left = this.all.filter((p) => !p.out); if (left.length < 2 || t >= 120) { const w = this.all.find((p) => p.id === this.ranking()[0]); this.finish(3, `${w.name} wins the stage`, { id: w.id }); }
  }
  enter(p) { p.x = p.rng.range(-0.5, 0.5) * this.half; p.y = 5; p.vx = p.vy = 0; p.on = null; p.jumps = p.c.jumps; p.dmg = 0; p.inv = 2; p.landed = this.t; p.stun = 0; p.swing = null; p.by = null; this.emit("enter", { id: p.id }); }
  move(p) {
    p.cd -= DT; p.inv -= DT; p.jcd -= DT; p.drop -= DT; if (p.shield > 0) { p.shield -= DT; p.guard -= DT * 0.55; } else p.guard = Math.min(1, p.guard + DT * 0.16);
    if (p.stun > 0) { p.stun -= DT; p.vx *= Math.exp(-(p.on ? 4 : 0.75) * DT); } else { const want = p.shield > 0 ? 0 : p.dir * p.c.speed * (p.swing ? (p.swing.big ? 0.25 : 0.7) : 1); p.vx += (want - p.vx) * Math.min(1, DT * (p.on ? 12 : 4.5)); if (Math.abs(p.dir) > 0.2 && !p.swing) p.face = Math.sign(p.dir); }
    p.x += p.vx * DT; if (p.on) { if (Math.abs(p.x - p.on.x) > p.on.w + 0.1 || p.drop > 0) p.on = null; else { p.y = p.on.y; p.vy = 0; } }
    if (!p.on) { const was = p.y; p.vy = Math.max(p.vy - G * DT, -15); p.y += p.vy * DT; if (p.vy <= 0) for (const f of this.plats) if (was >= f.y - 1e-6 && p.y <= f.y && Math.abs(p.x - f.x) <= f.w + 0.1 && !(p.drop > 0 && f !== this.main)) { p.y = f.y; p.vy = 0; p.on = f; p.jumps = p.c.jumps; if (p.stun > 0.25) p.stun = 0.25; this.emit("land", { id: p.id }); break; } if (p.y < 0 && p.y > -1.3 && was > -1.3 && Math.abs(p.x) < this.half + 0.1) p.x = Math.sign(p.x || 1) * (this.half + 0.12); }
    if (p.y < FLOOR || p.y > ROOF || Math.abs(p.x) > this.half + SIDE) this.ko(p);
  }
  ko(p) { if (this.demo) { if (!p.gone) { p.gone = true; this.emit("ko", { id: p.id, x: p.x, y: p.y }); } p.out = true; return; } p.lives--; const by = p.by && p.byT > this.t - 6 ? p.by : null; if (by) by.kos++; if (this.endAt !== null) p.lives++; p.back = 1.6; if (p.lives <= 0) { p.out = true; p.outT = this.t; } this.emit("ko", { id: p.id, x: clamp(p.x, -this.half - SIDE, this.half + SIDE), y: clamp(p.y, FLOOR, ROOF), text: by ? `${by.name} knocks ${p.name} ${p.out ? "out" : "off"}` : `${p.name} falls off` }); p.x = 0; p.y = 8; }
  jump(p) { if (p.jumps <= 0 || p.jcd > 0 || p.stun > 0) return; p.vy = p.on ? JUMP : JUMP * 0.94; p.on = null; p.jumps--; p.jcd = 0.22; this.emit("jump", { id: p.id }); }
  swing(p, big) { if (p.cd > 0 || p.swing || p.stun > 0 || p.shield > 0) return; p.swing = { big, t: big ? 0.4 : 0.13, full: big ? 0.4 : 0.13 }; if (big) this.emit("charge", { id: p.id }); }
  attack(p) {
    if (!p.swing) return; if (p.stun > 0) { p.swing = null; p.cd = 0.3; return; } if ((p.swing.t -= DT) > 0) return; const { big } = p.swing; p.swing = null; p.cd = p.c.cd * (big ? 0.95 : 0.6) * p.rng.range(0.9, 1.2) * (1 - 0.04 * p.brain.dial.aggression); p.hitT = this.t; let any = false;
    for (const q of this.foes(p)) { if (!this.here(q) || q.inv > 0) continue; const dx = (q.x - p.x) * p.face, dy = q.y - p.y; if (dx < -0.35 || dx > p.c.reach + (big ? 0.25 : 0) || Math.abs(dy) > 1.1) continue; any = true; p.landed = this.t; if (q.shield > 0 && !p.c.grab) { q.guard -= big ? 0.45 : 0.18; q.vx = p.face * 3; p.cd += 0.25; this.emit("block", { id: q.id, x: q.x, y: q.y }); if (q.guard <= 0) { q.shield = 0; q.stun = 1.3; this.emit("break", { id: q.id, x: q.x, y: q.y, text: `${q.name}'s shield breaks` }); } continue; }
      const pow = p.c.power, hit = (big ? 14 : 6) * pow; q.dmg += hit; const v = ((big ? 5 : 3.4) + (big ? 0.088 : 0.034) * q.dmg) * (200 / (q.c.weight + 100)) * pow, ang = big ? 0.66 : 0.8; q.vx = p.face * Math.cos(ang) * v; q.vy = Math.sin(ang) * v; q.on = null; q.stun = Math.min(1.1, 0.12 + v * 0.036); q.swing = null; q.shield = 0; q.by = p; q.byT = this.t; this.emit("hit", { id: q.id, by: p.id, x: q.x, y: q.y, power: v / 14, big, dmg: Math.round(q.dmg) }); }
    this.emit("swing", { id: p.id, big, any });
  }
  think(p) {
    p.dir = 0; p.saving = false; if (p.stun > 0 || p.swing) return; const H = this.half, d = p.brain.dial, foes = this.foes(p).filter((q) => this.here(q)), edge = H - Math.abs(p.x);
    if (p.force === undefined || p.force === "recover") if (edge < 0.1 && !p.on) { p.saving = true; p.dir = -Math.sign(p.x); if (p.vy < -1.5 && (p.y < 0.6 || p.vy < -8)) this.jump(p); return; }
    const t = p.brain.pickTarget(foes.map((q) => ({ p: q, d: Math.abs(q.x - p.x) + Math.abs(q.y - p.y) * 1.3 + (q.inv > 0 ? 5 : 0) - (q.cold ? 4 : 0), lead: q.lives / 3 - q.dmg / 400, power: q.c.weight / 130 })), 3)?.p, dt = t ? dist(p, t) : 99, near = foes.filter((q) => dist(p, q) < 3), threat = foes.filter((q) => q.swing && dist(p, q) < q.c.reach + 0.7 && Math.sign(p.x - q.x) === q.face), hang = foes.filter((q) => this.off(q) && q.y > -4 && Math.abs(q.x - p.x) < 7)[0]; p.target = t;
    const up = this.plats.slice(1).sort((a, b) => Math.abs(a.x - p.x) + Math.abs(a.y - p.y) - Math.abs(b.x - p.x) - Math.abs(b.y - p.y))[0];
    const cold = ramp(this.t - (p.landed || 0), 3, 7), act = this.decide(p, {
      rush: t ? 0.46 + 0.14 * cold + 0.08 * ramp(dt, 5, 1) : 0, poke: t ? 0.4 + 0.12 * Math.sin(this.t * 0.5 + p.phase * 2) + (p.dmg > 80 ? 0.06 : 0) : 0, smash: t ? 0.26 + 0.34 * ramp(t.dmg, 35, 110) + (t.stun > 0.3 && dt < 2.5 ? 0.15 : 0) : 0, shield: p.guard > 0.35 && near.length ? 0.1 + (threat.length ? 0.5 : 0) : 0,
      high_ground: up ? 0.22 + 0.08 * (near.length > 2 ? 1 : 0) : 0, edge_guard: hang ? 0.6 : 0.1, avoid: (1 - 0.6 * cold) * 0.16 + 0.16 * ramp(p.dmg, 70, 150) + 0.04 * near.length,
    }, { my_damage: p.dmg, target_damage: t ? t.dmg : 0, my_lives: p.lives, players_left: 1 + this.foes(p).length, enemies_near: near.length, edge_distance: Math.max(0, edge), time: this.t });
    const chase = (q, gap) => { const dx = q.x - p.x, dy = q.y - p.y; if (Math.abs(dx) > gap) p.dir = Math.sign(dx); else if (Math.abs(dx) > 0.1) p.face = Math.sign(dx); if (dy > 1.2 && Math.abs(dx) < 2.2 && p.rng.next() < 0.5) this.jump(p); else if (!p.on && dy > 0.6 && p.vy < 0 && p.jumps > 0 && p.rng.next() < 0.35) this.jump(p); if (dy < -1.2 && p.on && p.on !== this.main && Math.abs(dx) < 1.5) p.drop = 0.25; return Math.abs(dx) < p.c.reach + 0.15 && Math.abs(dy) < 1.1 && Math.sign(dx || p.face) === p.face; };
    const aim = (q) => ({ x: clamp(q.x + q.vx * 0.12, -H - 0.8 * Math.max(0, d.greed), H + 0.8 * Math.max(0, d.greed)), y: q.y });
    switch (act) {
      case "rush": if (t && chase(aim(t), p.c.reach * 0.7)) this.swing(p, false); break;
      case "poke": if (t) { if (p.cd > 0.15 && dt < 2.6) { p.dir = Math.sign(p.x - t.x) || 1; if (edge < 1.4 && p.dir === Math.sign(p.x)) p.dir = 0; } else if (chase(aim(t), p.c.reach * 0.95)) this.swing(p, false); } break;
      case "smash": if (t && chase(aim(t), p.c.reach * 0.75)) this.swing(p, true); break;
      case "shield": if (p.on && p.guard > 0.1) p.shield = 0.2; break;
      case "high_ground": if (up) { const on = p.on && p.on !== this.main; if (!on) { if (Math.abs(up.x - p.x) > up.w * 0.6) p.dir = Math.sign(up.x - p.x); if (Math.abs(up.x - p.x) < up.w + 0.8 && p.y < up.y) if (p.on || p.vy < 1) this.jump(p); } const c = near.find((q) => Math.abs(q.x - p.x) < p.c.reach && Math.abs(q.y - p.y) < 1.1); if (c) { p.face = Math.sign(c.x - p.x) || 1; this.swing(p, c.dmg > 90); } } break;
      case "edge_guard": { const q = hang || t; if (!q) break; const s = Math.sign(q.x) || 1, ex = s * (H - 0.5 + (hang ? 0.35 * d.greed : 0)); if (hang && chase({ x: clamp(q.x, -H - 1.2, H + 1.2), y: q.y }, 0.6)) this.swing(p, q.y > -0.8 && q.dmg > 50); else if (!hang) p.dir = Math.abs(ex - p.x) > 0.5 ? Math.sign(ex - p.x) : 0; break; }
      case "avoid": { let s = 0; for (const q of foes) s += Math.sign(p.x - q.x || 1) / (1 + Math.abs(p.x - q.x)); p.dir = Math.sign(s); if (edge < 1.3 && p.dir === Math.sign(p.x)) { p.dir = -p.dir; if (near.length && p.on) this.jump(p); } if (p.cold) { const c = near.find((q) => dist(p, q) < p.c.reach); if (c) { p.face = Math.sign(c.x - p.x) || 1; this.swing(p, false); } } break; }
    }
    const look = p.x + p.dir * 0.9; if (p.force === undefined && p.on && Math.abs(look) > H - 0.15 && act !== "edge_guard" && Math.sign(p.dir) === Math.sign(p.x)) p.dir = 0;
  }
  ranking() { return [...this.players].sort((a, b) => a.out - b.out || (a.out ? b.outT - a.outT : b.lives - a.lives || a.dmg - b.dmg) || b.kos - a.kos || a.phase - b.phase).map((p) => p.id); }
  tied(a, b) { return a.out && b.out ? a.outT === b.outT && a.kos === b.kos : !a.out && !b.out && a.lives === b.lives && Math.abs(a.dmg - b.dmg) < 0.5; }
  status(p) { return { out: p.out, value: p.out ? "Out" : `${Math.round(p.dmg)}%`, unit: p.out ? "" : p.cold ? "climbing" : p.lives === 1 ? "1 life" : `${p.lives} lives`, intent: p.out ? "" : p.back > 0 ? "coming back" : p.stun > 0 ? "flying" : p.saving ? "getting back" : this.label(p, ["rush", "smash", "poke"]) }; }
  clock() { return Math.max(0, 120 - this.t); }
  clockLabel() { return this.t > 80 ? "Damage climbing" : "Time left"; }
}
const at = (p, x, y = 0, face = 1) => Object.assign(p, { x, y, face, cd: 0, vx: 0, vy: 0 });
const bare = { half: 5, bare: true }, hitter = (when, big) => (p, s) => { p.dir = 0; if (s.t > when && !p.did) { p.did = true; s.swing(p, big); } };
export const demo = [
  { caption: "Every hit raises damage", secs: 3.4, map: bare, players: [actor(0, "slugger", "idle"), actor(1, "heavy", "idle")], prep: (s) => { at(s.all[0], -1, 0, 1); at(s.all[1], 0.2, 0, -1); s.think = (p) => { p.dir = 0; if (p !== s.all[0] || p.stun > 0) return; const q = s.all[1]; if (Math.abs(q.x - p.x) > 1.3) p.dir = 1; else s.swing(p, false); }; } },
  { caption: "More damage means you fly farther", secs: 3.6, map: bare, players: [actor(0, "heavy", "idle"), actor(2, "feather", "idle")], prep: (s) => { at(s.all[0], 0, 0, 1); at(s.all[1], 1, 0, -1); s.all[1].dmg = 135; const go = hitter(0.6, true); s.think = (p) => { p.dir = 0; if (p === s.all[0]) go(p, s); }; } },
  { caption: "Save a jump to get back on", secs: 3.6, map: bare, players: [actor(3, "feather", "recover"), actor(1, "heavy", "idle")], prep: (s) => { at(s.all[0], 7.6, 2.6, -1); s.all[0].on = null; s.all[0].vx = 2; s.all[0].jumps = 2; at(s.all[1], -2, 0, 1); } },
  { caption: "A shield stops everything except a grab", secs: 3.4, map: bare, players: [actor(0, "slugger", "idle"), actor(1, "heavy", "idle"), actor(4, "grappler", "idle")], prep: (s) => { at(s.all[0], -1.2, 0, 1); at(s.all[1], 0, 0, 1); at(s.all[2], 3.4, 0, -1); const go = hitter(0.6, false); s.think = (p) => { p.dir = 0; if (p === s.all[1]) p.shield = 0.2; else if (p === s.all[0]) go(p, s); else if (s.t > 1.2 && !p.did) { if (p.x > 1) p.dir = -1; else { p.did = true; s.swing(p, true); } } }; } },
];
