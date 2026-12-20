// Tiny Poker: two private tiles, one shared tile, rising antes and an all-or-nothing last hand.
import { RNG, DT, clamp, ramp } from "../engine/core.js";
import { Brain, validateSpec } from "../engine/brain.js";

export const manifest = {
  id: "poker", name: "Tiny Poker", teams: false, min: 2, max: 10,
  goal: "Have the most chips after the last hand.",
  rules: ["Two secret tiles each, plus one shared tile.", "Three of a kind beats a pair, a pair beats a high tile.", "Antes rise. On the last hand you go all in or fold."],
  classes: [
    { id: "lookout", name: "Lookout", desc: "Glimpses one tile of a rival every hand." },
    { id: "gambler", name: "Gambler", desc: "Swaps a bad tile for a new one every hand." },
    { id: "miser", name: "Miser", desc: "Pays only half of every ante." },
    { id: "shark", name: "Shark", desc: "Wins an extra chip from everyone who folded." },
  ],
  dials: {
    bluffing: { desc: "bets big with bad tiles", up: ["bluff", "lie", "pretend", "fake", "trick"], down: ["honest", "never bluff", "only bet with good"] },
    looseness: { desc: "stays in with weaker tiles", up: ["loose", "play every hand", "every hand", "stay in", "never fold", "don't fold", "gambl", "call everything"], down: ["tight", "only play good", "only good", "pairs only", "selective", "picky", "fold a lot", "fold most"] },
    aggression: { desc: "raises rather than calls", up: ["aggress", "raise", "bet big", "bully", "pressure", "big bets", "go big"], down: ["passive", "small bets", "check", "quiet"] },
    caution: { desc: "protects its chips, avoids all-ins", up: ["careful", "cautious", "safe", "protect", "conserv", "surviv", "save"], down: ["reckless", "risk", "yolo", "all in", "crazy", "wild", "brave"] },
    suspicion: { desc: "assumes others are bluffing and calls them down", up: ["suspicious", "call their bluff", "call bluffs", "don't trust", "don't believe", "they're lying"], down: ["trust", "believe", "respect raises", "fold to raises", "scared of raises"] },
  },
  actions: {
    fold: { label: "fold", desc: "give up this hand", dials: { caution: 0.5, looseness: -1 }, words: ["fold", "give up", "quit"] },
    call: { label: "call", desc: "match the bet, or check for free", dials: { looseness: 0.7, aggression: -0.3 }, words: ["call", "check", "match", "stay in"] },
    raise: { label: "raise", desc: "bet more", dials: { aggression: 0.9, caution: -0.2 }, words: ["raise", "bet", "pressure"] },
    shove: { label: "go all in", desc: "bet every chip", dials: { aggression: 0.5, caution: -1 }, words: ["all in", "all-in", "shove", "everything"] },
  },
  readings: {
    hand_strength: { desc: "my chance of beating one random hand, 0-100; any pair is 82 or more, three of a kind 99, anything below 82 is no pair", lo: 0, hi: 100, mid: 80, high: true, words: ["pair", "good hand", "good tiles", "strong hand", "high tile", "bad hand", "bad tiles", "weak hand", "nothing"], lowWords: ["bad", "weak", "nothing"] },
    my_chips: { desc: "chips I have", lo: 0, hi: 300, mid: 12, words: ["low on chips", "few chips", "running out", "short", "lots of chips", "rich"], highWords: ["lots", "rich"] },
    chips_rank: { desc: "my place by chips, 1 = leading", lo: 1, hi: 10, mid: 1, words: ["winning", "ahead", "in the lead", "losing", "behind", "last place"], highWords: ["losing", "behind", "last place"] },
    players_in_hand: { desc: "players still in this hand, me included", lo: 2, hi: 10, mid: 2, words: ["one on one", "heads up", "only one", "few players", "many players", "everyone is in"], highWords: ["many", "everyone"] },
    cost_to_call: { desc: "chips needed to stay in", lo: 0, hi: 100, mid: 5, high: true, words: ["someone raises", "they raise", "big bet", "expensive", "cheap", "free"], lowWords: ["cheap", "free"] },
    hands_left: { desc: "hands left, this one included", lo: 1, hi: 8, mid: 2, words: ["last hand", "final hand", "near the end", "at the end", "late"] },
  },
  ideas: ["Bluff big on the first hand, then play honest.", "Only play pairs. If I have a pair, go all in.", "Never fold to Pink.", "Stay quiet until the last hand."],
};

const RANKS = 12, COPIES = 3, START = 30;
const value = (c, s) => { const [a, b] = c[0] >= c[1] ? c : [c[1], c[0]]; if (s === null) return a === b ? 10000 + a * 100 : a * 100 + b;
  if (a === b && b === s) return 20000 + a * 100; if (a === b) return 10000 + a * 100 + s; if (a === s) return 10000 + a * 100 + b; if (b === s) return 10000 + b * 100 + a;
  const t = [a, b, s].sort((x, y) => y - x); return t[0] * 100 + t[1] + t[2] / 20; };
export const describeHand = (c, s) => { const v = value(c, s); return v >= 20000 ? `three ${c[0]}s` : v >= 10000 ? `a pair of ${Math.floor((v - 10000) / 100)}s` : `${Math.max(...c, s ?? 0)} high`; };

/** Exact chance that these tiles beat one random hand. Before the shared tile, averaged over it. */
const memo = new Map();
export function strength(c, shared) {
  const key = `${Math.min(...c)}-${Math.max(...c)}-${shared}`; if (memo.has(key)) return memo.get(key);
  const left = Array(RANKS + 1).fill(COPIES); left[0] = 0; left[c[0]]--; left[c[1]]--; if (shared !== null) left[shared]--;
  let win = 0, tot = 0;
  for (let s = shared ?? 1; s <= (shared ?? RANKS); s++) {
    const ws = shared === null ? left[s] : 1; if (!ws) continue; if (shared === null) left[s]--;
    const mine = value(c, s);
    for (let a = 1; a <= RANKS; a++) for (let b = a; b <= RANKS; b++) { const w = ws * (a === b ? (left[a] * (left[a] - 1)) / 2 : left[a] * left[b]); if (!w) continue; const v = value([a, b], s); win += w * (mine > v ? 1 : mine === v ? 0.5 : 0); tot += w; }
    if (shared === null) left[s]++;
  }
  const r = win / tot; memo.set(key, r); return r;
}

export function create({ players, seed = 1, demo = false }) { return new Poker(players, seed, demo); }

class Poker {
  constructor(players, seed, demo) {
    this.man = manifest; this.demo = demo; this.rng = new RNG(seed); this.n = players.length; this.events = []; this.over = false; this.t = 0; this.hand = 0; this.pot = 0; this.shared = null; this.bustOrder = [];
    this.hands = demo ? 1 : this.n <= 5 ? 6 : 5; this.pace = this.n <= 4 ? 1.05 : this.n <= 7 ? 0.8 : 0.6;
    const seats = this.rng.shuffle(players.map((_, i) => i));
    this.players = players.map((p, i) => ({ ...p, i, seat: seats[i], chips: START, tiles: [], folded: false, out: false, in: 0, bet: 0, acts: 0, raises: 0, intent: null, said: "" }));
    for (const p of this.players) { p.brain = new Brain(manifest, validateSpec(manifest, p.spec), new RNG(seed * 53 + i0(p) * 733 + 1)); p.rng = new RNG(seed * 59 + i0(p) * 419 + 3); }
    this.table = [...this.players].sort((a, b) => a.seat - b.seat); this.dealer = this.rng.int(this.n); this.queue = []; this.wait = demo ? 0.5 : 1.2; this.next = () => this.deal();
  }
  emit(type, o = {}) { this.events.push({ type, ...o }); }
  step() { if (this.over) return; this.t += DT; if ((this.wait -= DT) <= 0) { const f = this.next; this.next = null; f(); } }
  after(secs, f) { this.wait = secs; this.next = f; }
  live() { return this.table.filter((p) => !p.out && !p.folded); }
  get last() { return this.hand >= this.hands; }
  ante() { return [2, 2, 3, 4, 5, 6][Math.min(5, this.hand - 1)]; }
  pay(p, n) { n = Math.min(n, p.chips); p.chips -= n; p.in += n; p.bet += n; this.pot += n; return n; }
  deal() {
    this.hand++; this.pot = 0; this.shared = null; this.raisesThisRound = 0; this.stage = 0;
    this.deck = this.rng.shuffle(Array.from({ length: RANKS * COPIES }, (_, i) => (i % RANKS) + 1));
    for (const p of this.table) { Object.assign(p, { folded: p.out, in: 0, bet: 0, tiles: [], said: "", result: null, glimpse: null, swapped: false, bluffRoll: p.rng.next(), raisedNow: false }); }
    for (const p of this.table) if (!p.out) { p.tiles = this.rig?.[p.id] ? [...this.rig[p.id]] : [this.deck.pop(), this.deck.pop()]; const a = this.ante(); this.pay(p, p.cls === "miser" ? Math.ceil(a / 2) : a); p.bet = 0; }
    this.toCall = 0;
    this.emit("deal", { text: this.demo ? null : this.last ? "Last hand: all in or fold" : `Hand ${this.hand} of ${this.hands}. Ante ${this.ante()}` });
    for (const p of this.live()) {
      if (p.cls === "gambler") { const [a, b] = p.tiles; if (a !== b && Math.min(a, b) < 7) { const k = a < b ? 0 : 1; p.tiles[k] = this.deck.pop(); p.swapped = true; this.emit("swap", { id: p.id }); } }
    }
    for (const p of this.live()) if (p.cls === "lookout") { const o = this.live().filter((q) => q !== p); if (o.length) { const q = p.rng.pick(o); p.glimpse = { q, tile: p.rng.pick(q.tiles) }; } }
    this.dealer = (this.dealer + 1) % this.n;
    this.after(this.last ? 2.2 : 1.6, () => this.bettingRound());
  }
  bettingRound() { for (const p of this.table) p.bet = 0; this.toCall = 0; this.raisesThisRound = 0; this.queue = this.order().filter((p) => p.chips > 0); if (this.queue.length < 2 && !this.last) this.queue = []; this.turn(); }
  order() { return this.table.map((_, k) => this.table[(this.dealer + k) % this.n]).filter((p) => !p.out && !p.folded); }
  turn() {
    this.acting = null;
    if (this.live().length <= 1) return this.after(0.5, () => this.showdown());
    const p = this.queue.shift();
    if (!p) return this.after(0.5, () => (this.stage === 0 ? this.reveal() : this.showdown()));
    if (p.folded || p.chips <= 0) return this.turn();
    this.acting = p; this.emit("turn", { id: p.id });
    this.after(this.pace, () => { this.act(p); this.after(0.12, () => this.turn()); });
  }
  reveal() {
    this.stage = 1; this.shared = this.rig?.shared ?? this.deck.pop(); this.emit("shared", { tile: this.shared });
    this.after(1.3, () => (this.last || this.live().filter((p) => p.chips > 0).length < 2 ? this.showdown() : this.bettingRound()));
  }
  /** One decision: how good are my tiles really, given who is betting and what it costs? */
  act(p) {
    const foes = this.live().filter((q) => q !== p), d = p.brain.dial, need = Math.min(this.toCall - p.bet, p.chips), s1 = strength(p.tiles, this.shared);
    let eq = Math.pow(s1, Math.pow(foes.length, 0.8));
    for (const q of foes) { if (!q.raisedNow) continue; const honest = 1 - clamp(q.raises / Math.max(3, q.acts), 0.1, 0.7), w = clamp(0.3 - 0.085 * d.suspicion, 0, 0.6); eq *= 1 - w * honest; if (q.color === p.brain.spec.rival) eq = Math.min(1, eq * 1.25); }
    if (p.glimpse && !p.glimpse.q.folded) { const { q, tile } = p.glimpse; eq = clamp(eq * (tile === this.shared ? 0.45 : tile > Math.max(...p.tiles) && s1 < 0.7 ? 0.82 : 1.12), 0, 1); }
    const odds = need / (this.pot + need || 1), k = foes.length + 1, edge = (eq - 1 / k) / (1 - 1 / k), risk = need / (p.chips || 1); // edge: 0 = an average hand here, 1 = can't lose
    const raiseTo = need + Math.max(this.ante() * 2, Math.round(this.pot * (0.35 + 0.07 * d.aggression)));
    const bluff = p.bluffRoll < 0.1 + 0.11 * d.bluffing && s1 < 0.55;
    const canRaise = raiseTo < p.chips * 0.6 && this.raisesThisRound < (this.n > 4 ? 1 : 2) && !this.last;
    const scores = this.last
      ? { fold: 0.42 + 0.6 * ramp(eq * k, 1, 0.3), shove: 0.3 + 0.45 * ramp(eq * k, 0.5, 1.6) + (bluff ? 0.35 : 0) }
      : {
        fold: need > 0 ? clamp(0.44 + (odds - eq) * 1.8 + 0.45 * risk * (1 - eq), 0.03, 1.2) : 0,
        call: need > 0 ? clamp(0.52 + (eq - odds) * 0.9 - 0.3 * risk * (1 - eq), 0.05, 0.95) : 0.55,
        raise: canRaise ? clamp(0.32 + 0.75 * edge, 0.04, 1) + (bluff ? 0.5 : 0) : 0,
        shove: p.chips > need ? clamp(0.04 + 2.2 * (edge - 0.62), 0.02, 0.9) + (bluff && d.bluffing > 1 ? 0.25 : 0) : 0,
      };
    const chipsRank = 1 + this.players.filter((q) => q.chips + q.in > p.chips + p.in).length;
    const read = (r) => ({ hand_strength: s1 * 100, my_chips: p.chips, chips_rank: chipsRank, players_in_hand: k, cost_to_call: need, hands_left: this.hands - this.hand + 1 })[r];
    let a = p.force ? p.force(this) : p.brain.choose(scores, read, this.hand === 1 ? 0 : 99) || "call";
    p.intent = a; p.acts++; p.brain.current = null; // each bet is a fresh decision
    if (a === "fold") { p.folded = true; p.said = "folds"; }
    else if (a === "call") { if (need > 0) { this.pay(p, need); p.said = p.chips === 0 ? "calls, all in" : `calls ${need}`; } else p.said = "checks"; }
    else {
      const big = a === "shove" ? p.chips : Math.min(p.chips, raiseTo);
      this.pay(p, big); const up = p.bet > this.toCall; p.raises++; p.raisedNow = true;
      p.said = p.chips === 0 ? "ALL IN" : `raises to ${p.bet}`;
      if (up) { this.toCall = p.bet; this.raisesThisRound++; if (!this.last) { const o = this.order(), at = o.indexOf(p); this.queue = [...o.slice(at + 1), ...o.slice(0, at)].filter((q) => q.chips > 0); } }
    }
    this.emit("act", { id: p.id, action: a, allIn: p.chips === 0 && !p.folded, text: p.chips === 0 && !p.folded ? `${p.name} is all in` : null });
  }
  showdown() {
    this.acting = null; const inn = this.live(), gains = new Map(inn.map((p) => [p, 0]));
    if (this.shared === null && inn.length > 1) return this.reveal();
    // side pots: nobody can win more from a rival than they put in themselves
    const levels = [...new Set(inn.map((p) => p.in))].sort((a, b) => a - b); let prev = 0, split = 0;
    for (const lv of levels) {
      let pot = 0; for (const p of this.table) pot += clamp(p.in - prev, 0, lv - prev);
      const elig = inn.filter((p) => p.in >= lv), top = Math.max(...elig.map((p) => value(p.tiles, this.shared))), win = elig.filter((p) => value(p.tiles, this.shared) === top);
      const each = Math.floor(pot / win.length); win.forEach((p, i) => gains.set(p, gains.get(p) + each + (i < pot - each * win.length ? 1 : 0))); prev = lv; split += pot;
    }
    const dead = this.pot - split; if (dead > 0) { const best = [...gains].sort((a, b) => b[1] - a[1])[0][0]; gains.set(best, gains.get(best) + dead); }
    const winners = [...gains].filter(([, g]) => g > 0).sort((a, b) => b[1] - a[1]); const main = winners[0][0];
    for (const [p, g] of winners) { p.chips += g; p.result = `+${g}`; }
    if (main.cls === "shark") for (const q of this.table) if (!q.out && q.folded && q.chips > 1) { q.chips--; main.chips++; }
    this.pot = 0; this.winner = main;
    this.emit("win", { id: main.id, show: inn.length > 1, text: inn.length > 1 ? `${main.name} wins with ${describeHand(main.tiles, this.shared)}` : `${main.name} takes it unseen` });
    const bust = this.table.filter((p) => !p.out && p.chips <= 0);
    this.after(inn.length > 1 ? 3 : 1.9, () => {
      for (const p of bust) { p.out = true; this.emit("out", { id: p.id, text: `${p.name} is out of chips` }); }
      if (bust.length) this.bustOrder.push(bust);
      if (this.last || this.table.filter((p) => !p.out).length < 2) { this.over = true; this.emit("over"); } else this.deal();
    });
  }
  ranking() { const at = (p) => { const k = this.bustOrder.findIndex((g) => g.includes(p)); return k < 0 ? 99 : k; }; return [...this.players].sort((a, b) => b.chips - a.chips || at(b) - at(a)).map((p) => p.id); }
  tied(a, b) { return a.chips === b.chips && (a.chips > 0 || this.bustOrder.some((g) => g.includes(a) && g.includes(b))); }
  status(p) { return { out: p.out, value: `${p.chips}`, unit: "chips", intent: p.out ? "out" : p.said }; }
  clock() { return null; }
  clockLabel() { return `Hand ${Math.max(1, this.hand)} of ${this.hands}`; }
}
const i0 = (p) => p.i;

const P = (i, cls, force) => ({ id: "d" + i, name: ["Red", "Blue", "Yellow"][i], color: ["red", "blue", "yellow"][i], hat: ["cowboy", "tophat", "fez"][i], cls, force: typeof force === "string" ? () => force : force });
export const demo = [
  { caption: "Two secret tiles each, one shared tile. Best three win the pot", secs: 7.5, players: [P(0, "miser", "call"), P(1, "miser", "call")], prep: (s) => { s.rig = { d0: [9, 4], d1: [11, 6], shared: 9 }; s.pace = 0.5; } },
  { caption: "Bet big and they may fold, even if you have nothing", secs: 6.5, players: [P(0, "miser", "raise"), P(1, "miser", "fold"), P(2, "miser", "fold")], prep: (s) => { s.rig = { d0: [2, 5], d1: [8, 7], d2: [10, 3], shared: 12 }; s.pace = 0.7; s.dealer = s.table.findIndex((p) => p.id === "d0") - 1; if (s.dealer < 0) s.dealer = 2; } },
  { caption: "On the last hand it's all in or fold", secs: 7, players: [P(0, "miser", "shove"), P(1, "miser", "shove")], prep: (s) => { s.hand = s.hands = 5; s.hands = 6; s.rig = { d0: [12, 8], d1: [7, 7], shared: 8 }; s.pace = 0.6; } },
];
