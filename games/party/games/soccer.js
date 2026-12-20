// Tabletop Strikers: tiny soccer with boards and tackles. Two even teams; wooden pegs fill the gaps.
import { RNG, rotate, DT, THINK_EVERY, TAU, clamp, dist, norm, ramp, angDiff } from "../engine/core.js";
import { Brain, validateSpec } from "../engine/brain.js";

export const manifest = {
  id: "soccer", name: "Tabletop Strikers", teams: true, min: 2, max: 10,
  goal: "Score more goals than the other team.",
  rules: ["Tackles are allowed, ball or no ball.", "Goals count double in the last 20 seconds.", "Tied? The goals grow until somebody scores."],
  classes: [
    { id: "striker", name: "Striker", desc: "Hardest shot.", speed: 3.9, shot: 13.5, tackle: 1, control: 1, pass: 1 },
    { id: "winger", name: "Winger", desc: "Fastest runner.", speed: 4.5, shot: 11, tackle: 0.85, control: 1, pass: 1 },
    { id: "enforcer", name: "Enforcer", desc: "Flattens people.", speed: 3.75, shot: 11, tackle: 1.6, control: 0.9, pass: 0.9 },
    { id: "playmaker", name: "Playmaker", desc: "Crisp passes, hard to rob.", speed: 4, shot: 11, tackle: 0.9, control: 1.6, pass: 1.7 },
  ],
  dials: {
    aggression: { desc: "tackles more and chases harder", up: ["aggress", "tackle", "rough", "flatten", "hit", "physical", "brutal", "hurt", "smash"], down: ["clean", "gentle", "fair", "peaceful"] },
    teamwork: { desc: "passes and makes space instead of going alone", up: ["pass", "team", "share", "assist", "together", "support", "unselfish"], down: ["selfish", "ball hog", "alone", "solo", "myself", "never pass"] },
    attack: { desc: "plays up the field rather than protecting the goal", up: ["attack", "forward", "score", "offens", "goal hang", "striker"], down: ["defen", "protect our goal", "stay back", "guard", "sweeper"] },
    shooting_range: { desc: "shoots from farther away and sooner", up: ["shoot from anywhere", "long shot", "from far", "shoot a lot", "shoot on sight", "shoot early"], down: ["up close", "walk it in", "sure shot", "close range"] },
  },
  actions: {
    shoot: { label: "shoot", desc: "with the ball: shot on goal", dials: { shooting_range: 1, teamwork: -0.3 }, words: ["shoot", "shot", "score"] },
    pass: { label: "pass", desc: "with the ball: to an open teammate", dials: { teamwork: 1 }, words: ["pass", "assist", "share"] },
    dribble: { label: "dribble", desc: "with the ball: run it at the goal", dials: { teamwork: -0.7, attack: 0.2 }, words: ["dribble", "run with", "solo", "hold the ball", "keep the ball"] },
    chase: { label: "chase the ball", desc: "go and win the ball", dials: { aggression: 0.4 }, words: ["chase", "get the ball", "press", "win the ball", "go for the ball"] },
    tackle: { label: "tackle", desc: "slide into an opponent", dials: { aggression: 1 }, words: ["tackle", "slide", "flatten", "hit", "smash", "take out", "hurt"] },
    get_open: { label: "get open", desc: "find space up the field for a pass", dials: { teamwork: 0.4, attack: 0.8 }, words: ["get open", "open space", "goal hang", "up the field", "wait near their goal", "run forward"] },
    mark: { label: "mark", desc: "stay tight on an opponent", dials: { aggression: 0.3, attack: -0.5 }, words: ["mark", "cover", "stick to", "follow"] },
    defend_goal: { label: "defend the goal", desc: "stand between the ball and our goal", dials: { attack: -1 }, words: ["defend", "guard", "protect", "stay back", "goalie", "block"] },
  },
  readings: {
    goals_behind: { desc: "how many goals we are losing by, 0 when level or winning", lo: 0, hi: 6, mid: 1, high: true, words: ["losing", "behind", "down by"] },
    goals_ahead: { desc: "how many goals we are winning by, 0 when level or losing", lo: 0, hi: 6, mid: 1, high: true, words: ["winning", "ahead", "in the lead", "up by"] },
    ball_distance: { desc: "tiles to the ball", lo: 0, hi: 22, mid: 3, words: ["ball is near", "ball is close", "near the ball", "ball is far"], highWords: ["far"] },
    goal_distance: { desc: "tiles to the goal we attack", lo: 0, hi: 22, mid: 6, words: ["near the goal", "near their goal", "close to the goal", "in front of goal", "close to goal"] },
    our_goal_danger: { desc: "tiles from the ball to our own goal", lo: 0, hi: 22, mid: 6, words: ["near our goal", "our goal"] },
    time_left: { desc: "seconds left", lo: 0, hi: 90, mid: 20, words: ["seconds", "end", "last", "double", "late"], lowWords: ["last", "end", "double", "left"] },
    has_ball_pressure: { desc: "opponents within 2 tiles of me", lo: 0, hi: 5, mid: 1, high: true, words: ["pressure", "surrounded", "crowded"] },
  },
  ideas: ["Stay back and protect our goal, boot it forward when pressured.", "Shoot from anywhere.", "Flatten Blue every chance you get.", "Pass first, get open near their goal."],
};

const PR = 0.42, BR = 0.24, SECS = 90;
const PEGS = ["Peg", "Dowel", "Knot", "Twig", "Plank"];

export function create({ players, seed = 1, demo = false }) { return new Soccer(players, seed, demo); }

class Soccer {
  constructor(players, seed, demo) {
    this.man = manifest; this.demo = demo; this.rng = new RNG(seed);
    const real = players.length, per = (this.per = demo ? 2 : Math.max(2, Math.ceil(real / 2)));
    this.hx = (12 + 2.2 * per) / 2; this.hy = (7.6 + 1.25 * per) / 2; this.gw0 = this.gw = 1.3 + 0.12 * per; // half sizes
    this.t = 0; this.tick = 0; this.left = SECS; this.over = false; this.events = []; this.score = [0, 0]; this.golden = false;
    const order = demo ? players.map((_, i) => i) : this.rng.shuffle(players.map((_, i) => i)), team = [];
    order.forEach((i, k) => (team[i] = players[i].team ?? k % 2));
    const all = players.map((p, i) => ({ ...p, team: team[i] }));
    for (const side of [0, 1]) { let k = 0; while (!demo && all.filter((p) => p.team === side).length < per) { all.push({ id: `cpu${side}${k}`, name: PEGS[(side * 2 + k) % 5], color: "wood", hat: null, cls: "playmaker", cpu: true, team: side }); k++; } }
    this.all = all.map((p, i) => ({ ...p, i, c: manifest.classes.find((k) => k.id === p.cls) || manifest.classes[0], x: 0, y: 0, vx: 0, vy: 0, mx: 0, my: 0, a: 0, stun: 0, slide: 0, slideCd: 0, kickCd: 0, charge: 0, goals: 0, assists: 0, tackles: 0, touches: 0, intent: null }));
    for (const p of this.all) { p.brain = new Brain(manifest, validateSpec(manifest, p.spec), new RNG(seed * 43 + p.i * 877 + 1)); p.rng = new RNG(seed * 47 + p.i * 383 + 9); }
    this.players = this.all.filter((p) => !p.cpu);
    this.keepers = [0, 1].map((s) => ({ side: s, x: (s ? 1 : -1) * (this.hx - 0.45), y: 0, vy: 0, hold: 0 }));
    this.ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, owner: null, keeper: null, lastTouch: null, prevTouch: null };
    this.kickoff(this.rng.int(2));
  }
  emit(type, o = {}) { this.events.push({ type, ...o }); }
  dir(team) { return team === 0 ? 1 : -1; }         // team 0 attacks +x
  kickoff(team) {
    Object.assign(this.ball, { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, owner: null, keeper: null, lastTouch: null, prevTouch: null });
    for (const side of [0, 1]) {
      const list = this.all.filter((p) => p.team === side);
      list.forEach((p, k) => { const first = k === 0 && side === team; Object.assign(p, { x: -this.dir(side) * (first ? 0.9 : 2.4 + (k % 3) * 1.5), y: first ? 0 : (((k + 0.5) / list.length) * 2 - 1) * this.hy * 0.7, vx: 0, vy: 0, mx: 0, my: 0, stun: 0, slide: 0, charge: 0, a: side ? Math.PI : 0 }); });
    }
    for (const k of this.keepers) { k.y = 0; k.hold = 0; }
    this.wait = 1.4;
  }
  step() {
    if (this.over) return;
    this.t += DT; this.tick++;
    if (this.endAt) { if (this.t > this.endAt) { this.over = true; this.emit("over"); } this.move(false); return; }
    if (this.wait > 0) { this.wait -= DT; if (this.wait <= 0 && this.nextKick !== undefined) { const k = this.nextKick; this.nextKick = undefined; this.kickoff(k); } if (this.celebrate) this.move(false); return; }
    this.celebrate = false;
    if (!this.demo) {
      const was = this.left; this.left -= DT;
      if (was > 20 && this.left <= 20) { this.double = true; this.emit("say", { text: "Goals now count double!" }); }
      if (!this.golden && this.left <= 0) {
        if (this.score[0] !== this.score[1]) return this.finish();
        this.golden = true; this.emit("say", { text: "Tied! Next goal wins, and the goals are growing" });
      }
      if (this.golden) { this.gw = Math.min(this.hy - 0.3, this.gw0 - this.left * 0.12); if (this.left < -12) this.noKeepers = true; if (this.left < -50) return this.finish(); }
    }
    for (const p of this.all) if ((this.tick + p.i) % THINK_EVERY === 0) this.think(p);
    this.move(true);
  }
  finish() { this.endAt = this.t + 2.5; this.emit("whistle", { text: this.score[0] === this.score[1] ? "It's a draw" : `${this.teamName(this.score[0] > this.score[1] ? 0 : 1)} win!` }); }
  teamName(s) { return s === 0 ? "Team Sun" : "Team Moon"; }

  move(play) {
    const b = this.ball, list = rotate(this.all, this.tick);
    for (const p of list) {
      p.kickCd -= DT; p.slideCd -= DT; p.stun -= DT;
      const sp = p.c.speed * (p === b.owner ? 0.88 : 1) * (p.charge > 0 ? 0.35 : 1), down = p.stun > 0;
      if (p.slide > 0) { p.slide -= DT; if (p.slide <= 0) p.stun = Math.max(p.stun, 0.22); }
      else { const l = Math.hypot(p.mx, p.my), k = down || !play ? 0 : sp / Math.max(1, l), g = Math.min(1, DT * (down ? 4 : 8)); p.vx += (p.mx * k - p.vx) * g; p.vy += (p.my * k - p.vy) * g; }
      p.x = clamp(p.x + p.vx * DT, -this.hx + PR, this.hx - PR); p.y = clamp(p.y + p.vy * DT, -this.hy + PR, this.hy - PR);
      if (Math.hypot(p.vx, p.vy) > 0.4 && !down && p.charge <= 0) p.a += angDiff(p.a, Math.atan2(p.vy, p.vx)) * Math.min(1, DT * 10);
    }
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const p = list[i], q = list[j], d = dist(p, q);
      if (d > PR * 2 || d < 1e-6) continue;
      const s = p.slide > 0 && p.team !== q.team && q.stun <= 0 ? [p, q] : q.slide > 0 && q.team !== p.team && p.stun <= 0 ? [q, p] : null;
      if (s && play) this.flatten(...s);
      const k = (PR * 2 - d) / 2, nx = (q.x - p.x) / d, ny = (q.y - p.y) / d; p.x -= nx * k; p.y -= ny * k; q.x += nx * k; q.y += ny * k;
    }
    if (play) for (const p of list) if (p.charge > 0) { if (p !== b.owner || p.stun > 0) p.charge = 0; else if ((p.charge -= DT) <= 0) this.shoot(p); }
    this.moveKeepers(play); this.moveBall(play, list);
  }
  flatten(p, q) {
    const n = norm(p.vx, p.vy), steady = 0.75 + 0.25 * (q.c.control + q.c.tackle) / 2, had = this.ball.owner === q;
    if (had && q.c.control > 1.2 && p.rng.next() < 0.28) { p.slide = 0.01; return; }   // rode the tackle
    q.stun = (0.9 * p.c.tackle) / steady; q.vx = n.x * 4.2 * p.c.tackle; q.vy = n.y * 4.2 * p.c.tackle; q.charge = 0; p.tackles++;
    if (had) { this.loose(); const a = Math.atan2(n.y, n.x) + p.rng.bell() * 0.7; this.ball.vx = Math.cos(a) * 4; this.ball.vy = Math.sin(a) * 4; this.ball.vz = 2.5; q.kickCd = 0.8; this.touch(p); }
    this.emit("tackle", { id: p.id, on: q.id, x: q.x, y: q.y });
  }
  touch(p) { const b = this.ball; if (b.lastTouch !== p) { b.prevTouch = b.lastTouch; b.lastTouch = p; } }
  loose() { this.ball.owner = null; }
  kick(p, a, v, up) { const b = this.ball; this.loose(); p.kickCd = 0.35; b.vx = Math.cos(a) * v; b.vy = Math.sin(a) * v; b.vz = up; b.x = p.x + Math.cos(a) * 0.6; b.y = p.y + Math.sin(a) * 0.6; this.touch(p); }
  shoot(p) {
    const gx = this.dir(p.team) * this.hx, k = this.keepers[1 - p.team], side = k.y > p.y * 0.2 ? -1 : 1, press = this.near(p, 1.6);
    const ty = side * (this.gw - 0.45), a = Math.atan2(ty - p.y, gx - p.x) + p.rng.bell() * (0.1 + 0.05 * press);
    p.a = a; this.kick(p, a, p.c.shot * (press ? 0.88 : 1), 1.6 + p.rng.next()); this.emit("shot", { id: p.id, x: p.x, y: p.y, a });
  }
  near(p, r) { return this.all.filter((q) => q.team !== p.team && q.stun <= 0 && dist(p, q) < r).length; }
  moveKeepers(play) {
    const b = this.ball;
    for (const k of this.keepers) {
      if (this.noKeepers) continue;
      const own = k.x; let aim = clamp(b.y, -this.gw, this.gw) * 0.8;
      const coming = Math.sign(b.vx) === Math.sign(own) && Math.abs(b.vx) > 3;
      if (coming && !b.owner) { const t = (own - b.x) / b.vx; aim = clamp(b.y + b.vy * t, -this.gw, this.gw); }
      const v = clamp((aim - k.y) * 7, -2.7, 2.7); k.vy += (v - k.vy) * Math.min(1, DT * 7); k.y += k.vy * DT;
      if (!play) continue;
      if (b.keeper === k) {
        b.x = k.x - Math.sign(k.x) * 0.5; b.y = k.y; b.z = 0.3; b.vx = b.vy = b.vz = 0;
        if ((k.hold -= DT) <= 0) {
          const mates = this.all.filter((p) => p.team === k.side && p.stun <= 0).sort((p, q) => this.open(q) - this.open(p) + (dist(p, k) - dist(q, k)) * 0.06), to = mates[0] || { x: 0, y: 0 };
          const n = norm(to.x - b.x, to.y - b.y), v2 = clamp(dist(to, b) * 1.1 + 3.5, 5, 11); b.keeper = null; b.vx = n.x * v2; b.vy = n.y * v2; b.vz = 3; k.cd = 1; b.lastTouch = b.prevTouch = null; this.emit("throw", { x: b.x, y: b.y });
        }
      } else if ((k.cd = (k.cd || 0) - DT) <= 0 && !b.owner && Math.hypot(b.x - k.x, b.y - k.y) < 0.62 && b.z < 1.3) { b.keeper = k; k.hold = 0.9; this.emit("save", { x: k.x, y: k.y, text: Math.hypot(b.vx, b.vy) > 8 ? "Saved!" : null }); }
    }
  }
  open(p) { let m = 9; for (const q of this.all) if (q.team !== p.team) m = Math.min(m, dist(p, q)); return m; }
  moveBall(play, list) {
    const b = this.ball;
    if (b.keeper) return;
    if (b.owner) { const p = b.owner, r = PR + BR + 0.06, tx = p.x + Math.cos(p.a) * r, ty = p.y + Math.sin(p.a) * r; b.x += (tx - b.x) * 0.35; b.y += (ty - b.y) * 0.35; b.z = 0; b.vx = p.vx; b.vy = p.vy; }
    else {
      b.x += b.vx * DT; b.y += b.vy * DT; b.vz -= 15 * DT; b.z += b.vz * DT; if (b.z < 0) { b.z = 0; b.vz = Math.abs(b.vz) > 1.2 ? -b.vz * 0.5 : 0; }
      const f = Math.exp(-DT * (b.z > 0.05 ? 0.25 : 0.95)); b.vx *= f; b.vy *= f;
    }
    if (Math.abs(b.y) > this.hy - BR) { b.y = Math.sign(b.y) * (this.hy - BR); if (b.vy * b.y > 0) { b.vy *= -0.75; if (Math.abs(b.vy) > 1.5) this.emit("board", { x: b.x, y: b.y }); } }
    if (Math.abs(b.x) > this.hx - BR) {
      if (Math.abs(b.y) < this.gw && b.z < 1.7) { if (Math.abs(b.x) > this.hx + BR && play) this.goal(b.x > 0 ? 0 : 1); if (Math.abs(b.x) > this.hx + 0.9) { b.x = Math.sign(b.x) * (this.hx + 0.9); b.vx *= -0.2; b.vy *= 0.4; } }
      else { b.x = Math.sign(b.x) * (this.hx - BR); if (b.vx * b.x > 0) { b.vx *= -0.75; if (Math.abs(b.vx) > 1.5) this.emit("board", { x: b.x, y: b.y }); } }
    }
    if (!play || b.owner || b.keeper || b.z > 0.9) return;
    let got = null, best = PR + BR + 0.12;
    for (const p of list) { const d = dist(p, b); if (p.stun <= 0 && p.kickCd <= 0 && p.slide <= 0 && d < best) { best = d; got = p; } }
    if (got) { if (b.lastTouch !== got) got.touches++; b.owner = got; this.touch(got); }
  }
  goal(team) {
    const w = this.double || this.golden ? 2 : 1, b = this.ball, p = b.lastTouch; this.score[team] += w;
    let text = "Goal!";
    if (p && p.team === team) { p.goals += w; text = `${p.name} scores${w > 1 ? ", worth double" : ""}!`; if (b.prevTouch && b.prevTouch.team === team && b.prevTouch !== p) { b.prevTouch.assists += w; } }
    else if (p) text = `Own goal by ${p.name}!`;
    this.emit("goal", { team, x: b.x, y: b.y, id: p?.team === team ? p?.id : null, text });
    if (this.demo) { this.wait = 99; this.celebrate = true; return; }
    if (this.golden) return this.finish();
    this.wait = 2.2; this.celebrate = true; this.nextKick = 1 - team; b.owner = null;
  }

  passOptions(p) {
    return this.all.filter((q) => q.team === p.team && q !== p && q.stun <= 0).map((q) => {
      const t = { x: q.x + q.vx * 0.35, y: q.y + q.vy * 0.35 }, d = dist(p, t), n = norm(t.x - p.x, t.y - p.y); let safe = 1;
      for (const f of this.all) if (f.team !== p.team && f.stun <= 0) { const along = (f.x - p.x) * n.x + (f.y - p.y) * n.y; if (along > 0 && along < d + 0.5) safe = Math.min(safe, ramp(Math.abs((f.x - p.x) * -n.y + (f.y - p.y) * n.x), 0.35, 1.3 + along * 0.08)); }
      const gain = (t.x - p.x) * this.dir(p.team);
      return { q, t, d, s: safe * ramp(d, 1.2, 2.5) * ramp(d, 13, 8) * (0.5 + 0.35 * ramp(gain, -4, 5) + 0.25 * ramp(this.open(q), 0.8, 3)) };
    }).sort((x, y) => y.s - x.s)[0];
  }
  spot(p, score) { let best = null, top = -1e9; for (let k = 0; k < 16; k++) { const c = k === 0 && p.goTo ? p.goTo : { x: p.rng.range(-1, 1) * (this.hx - 0.9), y: p.rng.range(-1, 1) * (this.hy - 0.7) }, s = score(c) - 0.12 * dist(p, c) + (k === 0 ? 0.3 : 0); if (s > top) { top = s; best = c; } } return (p.goTo = best); }

  think(p) {
    p.mx = p.my = 0;
    if (p.stun > 0 || p.slide > 0) { p.intent = p.slide > 0 ? "tackle" : null; return; }
    const b = this.ball, B = p.brain, d = B.dial, dir = this.dir(p.team), goal = { x: dir * this.hx, y: 0 }, home = { x: -dir * this.hx, y: 0 };
    const mates = this.all.filter((q) => q.team === p.team && q !== p), foes = this.all.filter((q) => q.team !== p.team), mine = b.owner === p;
    const ours = b.owner ? b.owner.team === p.team : b.keeper ? b.keeper.side === p.team : false, theirs = b.owner ? !ours : b.keeper ? !ours : false;
    const ahead = { x: b.x + b.vx * 0.35, y: b.y + b.vy * 0.35 }, dBall = dist(p, ahead), rank = mates.filter((q) => q.stun <= 0 && dist(q, ahead) < dBall).length;
    const dg = dist(p, goal), danger = dist(b, home), press = this.near(p, 2);
    const pickT = B.pickTarget(foes.filter((q) => q.stun <= 0).map((q) => ({ p: q, d: dist(p, q) * (q === b.owner ? 0.5 : 1), lead: ramp(q.goals, 0, 2), power: q.c.tackle / 1.6 })), 3), t = pickT?.p, dt = t ? dist(p, t) : 99;
    const scores = {};
    let opt = null;
    if (mine) {
      const a = Math.atan2(-p.y, goal.x - p.x); let lane = 1;
      for (const f of foes) { const n = { x: Math.cos(a), y: Math.sin(a) }, al = (f.x - p.x) * n.x + (f.y - p.y) * n.y; if (al > 0 && al < 3) lane = Math.min(lane, ramp(Math.abs((f.x - p.x) * -n.y + (f.y - p.y) * n.x), 0.2, 0.9)); }
      opt = this.passOptions(p);
      scores.shoot = Math.max(0.02, ramp(dg, 10 + d.shooting_range, 3.5) * (0.35 + 0.65 * lane)) * ramp(Math.abs(p.y) / Math.max(0.5, Math.abs(goal.x - p.x)), 2.4, 0.9);
      scores.pass = opt ? opt.s * (0.5 + 0.12 * press) : 0;
      scores.dribble = 0.4 - 0.06 * press;
    } else {
      scores.chase = b.keeper ? 0 : ours ? 0 : [0.8, 0.42, 0.2, 0.1, 0.08][rank] ?? 0.05;
      scores.tackle = t && p.slideCd <= 0 && dt < 3 ? (t === b.owner ? 0.9 : 0.2 + 0.04 * d.aggression + (t.color === B.spec.rival ? 0.3 : 0)) * ramp(dt, 3, 1.2) : 0;
      scores.get_open = ours ? 0.62 : 0.2;
      scores.mark = theirs ? 0.42 : 0.16;
      const back = mates.filter((q) => q.intent === "defend_goal").length;
      scores.defend_goal = (ours ? 0.18 : 0.3 + 0.3 * ramp(danger, 9, 4)) / (1 + back * 1.2);
    }
    const read = (k) => ({ ball_distance: dBall, goal_distance: dg, our_goal_danger: danger, goals_behind: Math.max(0, this.score[1 - p.team] - this.score[p.team]), goals_ahead: Math.max(0, this.score[p.team] - this.score[1 - p.team]), time_left: Math.max(0, this.left), has_ball_pressure: press })[k];
    const act = p.force !== undefined ? (typeof p.force === "function" ? p.force(this.t) : p.force) : B.choose(scores, read, this.t);
    p.intent = act; p.target = t;
    const go = (c, arrive = 0.4) => { const x = c.x - p.x, y = c.y - p.y, l = Math.hypot(x, y), k = Math.min(1, l / arrive); if (l > 0.08) { p.mx = (x / l) * k; p.my = (y / l) * k; } };
    switch (act) {
      case "shoot": if (mine && p.charge <= 0) { p.charge = 0.3; p.a = Math.atan2(-p.y, goal.x - p.x); this.emit("charge", { id: p.id }); } break;
      case "pass": if (mine && opt && p.charge <= 0) { const a = Math.atan2(opt.t.y - p.y, opt.t.x - p.x) + (p.rng.bell() * 0.13) / p.c.pass; p.a = a; this.kick(p, a, clamp(opt.d * 1.15 + 3.4, 5, 12), 0.8); this.emit("pass", { id: p.id, to: opt.q.id, x: p.x, y: p.y }); } break;
      case "dribble": {
        // context steering: score each heading for progress, mask the ones into defenders
        let top = -1e9, ba = 0;
        for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU, x = p.x + Math.cos(a) * 1.5, y = p.y + Math.sin(a) * 1.5; if (Math.abs(x) > this.hx - 0.5 || Math.abs(y) > this.hy - 0.5) continue; let s = (dist(p, goal) - Math.hypot(goal.x - x, goal.y - y)) * 0.8; for (const f of foes) if (f.stun <= 0) s -= 1.5 * ramp(Math.hypot(x - f.x - f.vx * 0.3, y - f.y - f.vy * 0.3), 1.9, 0.5); if (s > top) { top = s; ba = a; } }
        p.mx = Math.cos(ba); p.my = Math.sin(ba); break;
      }
      case "chase": { const tt = clamp(dist(p, b) / p.c.speed, 0, 0.9); go({ x: clamp(b.x + b.vx * tt * 0.8, -this.hx, this.hx), y: clamp(b.y + b.vy * tt * 0.8, -this.hy, this.hy) }, 0.2); if (b.owner && theirs && dist(p, b.owner) < 1.5 && p.slideCd <= 0 && p.rng.next() < 0.12 + 0.03 * d.aggression) this.slide(p, b.owner); break; }
      case "tackle": if (t) { go({ x: t.x + t.vx * 0.3, y: t.y + t.vy * 0.3 }, 0.1); if (dt < 1.9 && p.slideCd <= 0) this.slide(p, t); } break;
      case "get_open": go(this.spot(p, (c) => { let o = 9, m = 9; for (const f of foes) o = Math.min(o, dist(c, f)); for (const q of mates) m = Math.min(m, dist(c, q)); const db = dist(c, b); return 0.5 * Math.min(3, o) + 0.45 * Math.min(4, m) - 0.3 * Math.abs(db - 5) + 0.22 * (c.x - b.x) * dir - 0.1 * Math.abs(c.y); })); break;
      case "mark": if (t) { const n = norm(b.x - t.x, b.y - t.y); go({ x: t.x + n.x * 0.9, y: t.y + n.y * 0.9 }); } break;
      case "defend_goal": { const n = norm(b.x - home.x, b.y - home.y), r = Math.min(3, danger * 0.55); go({ x: home.x + n.x * r, y: home.y + n.y * r }); break; }
    }
    if (act !== "chase" && act !== "tackle" && !mine) for (const q of mates) { const dd = dist(p, q); if (dd < 1.5 && dd > 1e-6) { p.mx += ((p.x - q.x) / dd) * 0.5; p.my += ((p.y - q.y) / dd) * 0.5; } }
  }
  slide(p, t) { const n = norm(t.x + t.vx * 0.2 - p.x, t.y + t.vy * 0.2 - p.y), v = 7; p.slide = 0.32; p.slideCd = 2.4 - 0.2 * p.brain.dial.aggression; p.vx = n.x * v; p.vy = n.y * v; p.a = Math.atan2(n.y, n.x); this.emit("slide", { id: p.id, x: p.x, y: p.y }); }

  mvp(p) { return p.goals * 5 + p.assists * 3 + p.tackles * 0.6 + p.touches * 0.15; }
  result() { const w = this.score[0] === this.score[1] ? -1 : this.score[0] > this.score[1] ? 0 : 1; return { winner: w, teams: [0, 1].map((s) => ({ name: this.teamName(s), score: this.score[s], ids: this.players.filter((p) => p.team === s).map((p) => p.id) })) }; }
  ranking() { const { winner } = this.result(); return [...this.players].sort((a, b) => (b.team === winner) - (a.team === winner) || this.mvp(b) - this.mvp(a)).map((p) => p.id); }
  tied() { return false; }
  status(p) { return { out: false, team: p.team, value: `${p.goals}`, unit: p.goals === 1 ? "goal" : "goals", intent: p.stun > 0 ? "flat on the felt" : p.intent ? manifest.actions[p.intent]?.label + (["tackle", "mark"].includes(p.intent) && p.target ? ` ${p.target.name}` : "") : "" }; }
  clock() { return Math.max(0, this.left); }
  clockLabel() { return this.golden ? "Next goal wins" : this.double ? "Double goals" : "Time left"; }
}

const P = (i, team, cls, force) => ({ id: "d" + i, name: ["Red", "Yellow", "Blue"][i], color: ["red", "yellow", "blue"][i], hat: ["beanie", "party", "viking"][i], team, cls, force });
const at = (p, x, y, a = 0) => Object.assign(p, { x, y, a, vx: 0, vy: 0 });
const give = (s, p) => { s.ball.owner = p; s.ball.x = p.x + 0.6; s.ball.y = p.y; s.wait = 0; };
export const demo = [
  { caption: "Pass to teammates and shoot past the keeper", secs: 4.6, players: [P(0, 0, "playmaker", "idle"), P(1, 0, "striker", "idle")], prep: (s) => { at(s.players[0], -1, -2); at(s.players[1], 3, 1.6); give(s, s.players[0]); s.noKeepers = false; }, during: (s) => { const [a, b] = s.players; if (!s.p1 && s.t > 0.7) { s.p1 = true; s.kick(a, Math.atan2(b.y - a.y, b.x - a.x), 8, 0.8); } if (!s.p2 && s.ball.owner === b && s.t > 1.9) { s.p2 = true; s.keepers[1].y = -0.9; b.c = { ...b.c, shot: 15 }; b.charge = 0.3; s.emit("charge", { id: b.id }); } } },
  { caption: "Tackle to knock the ball loose", secs: 3.8, players: [P(0, 0, "winger", "idle"), P(2, 1, "enforcer", "idle")], prep: (s) => { at(s.players[0], -3, 0); at(s.players[1], 2.4, 0.2, Math.PI); give(s, s.players[0]); }, during: (s) => { const [a, b] = s.players; a.mx = a.stun > 0 ? 0 : 0.6; a.my = 0; if (!s.did && b.x - a.x < 2.3) { s.did = true; s.slide(b, a); } else if (!s.did) { b.mx = -0.7; b.my = 0; } } },
  { caption: "Tied at the end? The goals grow until someone scores", secs: 4, players: [P(0, 0, "striker", "dribble"), P(2, 1, "enforcer", "defend_goal")], prep: (s) => { at(s.players[0], -2, 0); at(s.players[1], 5, 2, Math.PI); give(s, s.players[0]); s.noKeepers = true; }, during: (s) => { s.gw = Math.min(s.hy - 0.3, s.gw0 + s.t * 0.6); const a = s.players[0]; if (s.t > 2 && a.force === "dribble") a.force = "shoot"; if (s.t > 2.5) a.force = "idle"; } },
];
