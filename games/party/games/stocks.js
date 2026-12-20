// Stock Pit: three toy companies, ten bells. Everyone trades at the same moment, and the crowd itself moves the prices.
import { RNG, DT, clamp, ramp } from "../engine/core.js";
import { Brain, validateSpec } from "../engine/brain.js";

export const COMPANIES = [{ id: "ducks", name: "Ducks", color: "#ffd21f" }, { id: "blocks", name: "Blocks", color: "#4aa3df" }, { id: "rockets", name: "Rockets", color: "#f0563f" }];
export const manifest = {
  id: "stocks", name: "Stock Pit", teams: false, min: 2, max: 10,
  goal: "Be the richest when the last bell rings.",
  rules: ["Everyone starts with $100. At each bell, everyone trades at once.", "Buying pushes a price up. Selling pushes it down.", "Headlines move prices too. One in four is false.", "The last 3 bells swing harder. Then everything left is sold off, which pushes prices down."],
  classes: [
    { id: "insider", name: "Insider", desc: "Knows which headlines are true, one bell early.", push: 1, fee: 0.02, size: 1.3 },
    { id: "whale", name: "Whale", desc: "Trades big. Its orders move prices twice as much.", push: 2, fee: 0.02, size: 1.35 },
    { id: "scalper", name: "Scalper", desc: "Pays no fees and trades twice at every bell.", push: 1, fee: 0, twice: true, size: 0.5 },
    { id: "rumor", name: "Rumor Mill", desc: "Plants a fake headline every third bell.", push: 1, fee: 0.02, plant: true, size: 1.15 },
  ],
  dials: {
    risk: { desc: "puts more of its money into each trade and sits on less cash", up: ["risk", "all in", "big bets", "go big", "yolo", "reckless", "gambl", "aggress"], down: ["safe", "careful", "cautious", "small bets", "steady", "conservative"] },
    herding: { desc: "follows the crowd and whatever is rising", up: ["trend", "follow the crowd", "hype", "momentum", "popular", "rising"], down: ["ignore the crowd", "independent", "ignore the hype"] },
    patience: { desc: "holds on for longer and trades less often", up: ["patien", "hold", "long term", "diamond hands", "wait", "never sell"], down: ["quick", "flip", "trade a lot", "impatient", "sell fast", "paper hands"] },
    contrarian: { desc: "buys what others dump and bets against what others love", up: ["contrarian", "opposite", "against the crowd", "cheap", "bargain", "crash"], down: ["with the crowd"] },
    like_ducks: { desc: "wants to own Ducks; negative means it stays out of Ducks or bets against them", up: ["duck"], down: ["sell ducks", "hate ducks", "against ducks"] },
    like_blocks: { desc: "wants to own Blocks; negative means it stays out of Blocks or bets against them", up: ["block"], down: ["sell blocks", "hate blocks", "against blocks"] },
    like_rockets: { desc: "wants to own Rockets; negative means it stays out of Rockets or bets against them", up: ["rocket"], down: ["sell rockets", "hate rockets", "against rockets"] },
  },
  actions: {
    buy_dip: { label: "buy the dip", desc: "buy a company that looks cheap", dials: { contrarian: 1, risk: 0.3 }, words: ["buy low", "dip", "cheap", "bargain", "buy"] },
    ride_trend: { label: "ride the trend", desc: "buy whatever is rising or in the good news", dials: { herding: 1, risk: 0.3, contrarian: -0.5 }, words: ["trend", "rising", "going up", "hype", "momentum", "good news", "winner"] },
    cash_out: { label: "cash out", desc: "sell its best holding and take the profit", dials: { patience: -0.8, risk: -0.3 }, words: ["cash out", "take profit", "take the profit", "sell high", "sell"] },
    dump: { label: "panic sell", desc: "sell everything in a company that is falling", dials: { patience: -0.8, herding: 0.5 }, words: ["dump", "panic", "sell everything", "bail", "get out"] },
    short: { label: "bet against", desc: "bet that an overpriced company falls: earns when it drops, loses when it rises", dials: { contrarian: 0.8, risk: 0.5 }, words: ["short", "bet against", "bet it falls", "crash"] },
    copy: { label: "copy", desc: "make the same trade the target made at the last bell. To copy one player, set `rival` to their color", dials: { herding: 0.8 }, words: ["copy", "follow", "same as", "do what"] },
    attack: { label: "go after", desc: "sell or bet against whatever the target owns most, to hurt it. To go after one player, set `rival` to their color and favor this", dials: { risk: 0.3, herding: -0.2 }, words: ["attack", "ruin", "sabotage", "hurt", "go after", "bankrupt"] },
    hold: { label: "sit tight", desc: "no trade this bell", dials: { patience: 1, risk: -0.5 }, words: ["hold", "wait", "sit", "do nothing", "keep"] },
  },
  readings: {
    bells_left: { desc: "bells still to come, this one included", lo: 1, hi: 10, mid: 3, words: ["bells", "left", "end", "last", "late", "final"], lowWords: ["left", "last", "end", "final"] },
    my_place: { desc: "my place by money, 1 is richest", lo: 1, hi: 10, mid: 1, words: ["first", "richest", "winning", "in the lead", "last", "poorest", "losing"], highWords: ["last", "poorest", "losing"] },
    my_profit: { desc: "percent I am up since the start, 0 when I am down", lo: 0, hi: 300, mid: 30, high: true, words: ["profit", "i'm up", "i am up", "made money", "ahead"] },
    my_loss: { desc: "percent I am down since the start, 0 when I am up", lo: 0, hi: 100, mid: 20, high: true, words: ["loss", "i'm down", "i am down", "lost"] },
    cash: { desc: "percent of my money that is in cash", lo: 0, hi: 100, mid: 30, words: ["cash", "out of money", "broke"], highWords: ["lots of", "plenty"] },
    biggest_jump: { desc: "percent the best company rose at the last bell", lo: 0, hi: 100, mid: 20, high: true, words: ["jumps", "jumped", "goes up", "shoots up", "rises", "spikes"] },
    biggest_drop: { desc: "percent the worst company fell at the last bell", lo: 0, hi: 100, mid: 15, high: true, words: ["drops", "dropped", "goes down", "falls", "crashes", "tanks"] },
  },
  ideas: ["Buy Ducks early and never sell until the last two bells.", "Always do the opposite of the crowd.", "Copy whoever is winning, then cash out before the end.", "Go big on whatever is rising. Sell the second it drops.", "Bet against anything that jumps more than 25 percent."],
};

const BELLS = 10, SECS = 7, RING = 4.1, MOVE = 1.7, PIGEONS = ["Coo", "Pidge", "Crumb", "Wing"];
const NEWS = [
  [["Ducks are in fashion again", "Ducks break the bath-time record", "Royal baby seen with a duck"], ["Ducks found to sink", "Duck factory out of yellow", "Bath time canceled, ducks worried"]],
  [["Every school orders more blocks", "Blocks win toy of the year", "Tallest block tower thrills crowd"], ["Parents keep stepping on blocks", "Blocks recalled: too square", "Block warehouse topples over"]],
  [["Rockets reach the neighbor's yard", "Rockets cleared for indoor use", "Space camp buys every rocket"], ["Rockets stuck on roofs everywhere", "Rocket fizzles at big show", "Cats declare war on rockets"]],
];
export function create({ players, seed = 1, demo = false, map }) { return new Stocks(players, seed, demo, map); }

class Stocks {
  constructor(players, seed, demo, map) {
    const n = players.length; this.man = manifest; this.demo = demo; this.rng = new RNG(seed); this.n = n; this.t = 0; this.tick = 0; this.over = false; this.events = []; this.bells = map?.bells || BELLS; this.bell = 0; this.script = map?.script || null;
    const extra = demo ? 0 : Math.max(0, 5 - n), all = [...players, ...Array.from({ length: extra }, (_, k) => ({ id: "pigeon" + k, name: PIGEONS[k], color: "wood", hat: null, cls: "pigeon", cpu: true }))];
    this.all = all.map((p, i) => ({ ...p, i, c: manifest.classes.find((k) => k.id === p.cls) || { id: "pigeon", push: 1, fee: 0.02 }, cash: 100, own: [0, 0, 0], cost: [0, 0, 0], worth: 100, intent: null, orders: [], last: [], think: 0, brain: new Brain(manifest, validateSpec(manifest, p.spec), new RNG(seed * 41 + i * 877 + 1)), rng: new RNG(seed * 53 + i * 383 + 9) }));
    this.players = this.all.filter((p) => !p.cpu); this.stock = COMPANIES.map((c, j) => ({ ...c, j, price: 10, shown: 10, from: 10, fair: 10 * Math.exp(this.rng.range(-0.35, 0.35)), change: 0, flow: 0, hist: [10] })); this.news = null; this.next = this.write(); this.startBell();
  }
  emit(type, o = {}) { this.events.push({ type, ...o }); }
  write() { if (this.rng.next() > 0.8) return null; const j = this.rng.int(3), good = this.rng.next() < 0.5; return { j, good, true: this.rng.next() < 0.75, text: this.rng.pick(NEWS[j][good ? 0 : 1]) }; }
  startBell() {
    this.bell++; this.clockT = 0; this.rung = false; this.news = this.demo ? this.script?.news?.[this.bell - 1] || null : this.next; this.next = this.write(); const planter = this.demo ? null : this.rng.shuffle(this.players.filter((p) => p.c.plant && (this.bell + p.i) % 3 === 0))[0];
    if (planter) { const j = this.favorite(planter), good = planter.own[j] >= 0; this.news = { j, good, true: false, by: planter.id, text: this.rng.pick(NEWS[j][good ? 0 : 1]) }; }
    if (this.news?.true) this.stock[this.news.j].fair *= Math.exp(this.news.good ? 0.34 : -0.34); for (const s of this.stock) s.fair *= Math.exp(0.05 + this.rng.bell() * 0.12); // toys are a growing business: idle cash falls behind
    for (const p of this.all) { p.think = 0.9 + p.rng.next() * 2.3; p.orders = []; p.intent = null; p.shown = null; }
    this.emit("bellstart", { text: this.bell === this.bells - 2 && !this.demo ? "Last 3 bells: bigger swings" : null }); if (this.bell === this.bells - 2 && !this.demo) this.emit("late", {});
  }
  late() { return this.bell > this.bells - 3 && !this.demo; }
  favorite(p) { let j = 0, top = -1e9; for (let k = 0; k < 3; k++) { const v = Math.abs(p.own[k]) * this.stock[k].price + p.brain.dial[`like_${COMPANIES[k].id}`] * 10 + p.rng.next(); if (v > top) { top = v; j = k; } } return j; }
  value(p) { return p.cash + p.own.reduce((s, h, j) => s + h * this.stock[j].price, 0); }
  step() {
    if (this.over) return; this.t += DT; this.tick++; this.clockT += DT;
    if (this.endAt) { this.glide(); if (this.t > this.endAt) { this.over = true; this.emit("over"); } return; }
    if (!this.rung) { for (const p of this.all) if (p.think > 0 && (p.think -= DT) <= 0) this.decide(p); if (this.clockT >= RING) this.ring(); } this.glide();
    if (this.rung && this.clockT >= SECS) { if (this.bell < this.bells) this.startBell(); else if (this.demo) this.clockT = 0; else this.close(); }
  }
  glide() { const k = clamp((this.clockT - RING) / MOVE, 0, 1), e = 1 - (1 - k) ** 3; for (const s of this.stock) s.shown = this.rung ? s.from + (s.price - s.from) * e : s.price; for (const p of this.all) p.seen = p.cash + p.own.reduce((v, h, j) => v + h * this.stock[j].shown, 0); }

  decide(p) {
    const B = p.brain, d = B.dial, W = Math.max(5, this.value(p)), left = this.bells - this.bell + 1, like = (j) => d[`like_${COMPANIES[j].id}`], taste = (j) => (like(j) < -1.5 ? -5 : 0.42 * like(j)), others = this.players.filter((q) => q !== p), place = 1 + others.filter((q) => q.worth > p.worth + 0.005).length, best = p.rng.shuffle([...others]).sort((a, b) => b.worth - a.worth)[0];
    if (p.cpu) { const j = this.stock.map((s) => s.change + p.rng.bell() * 0.35).reduce((m, v, k, a) => (v > a[m] ? k : m), 0), r = p.rng.next(); p.intent = r < 0.5 ? "ride_trend" : r < 0.8 && p.own[j] > 0 ? "cash_out" : "hold"; p.orders = p.intent === "hold" ? [] : [{ j, usd: p.intent === "ride_trend" ? Math.min(p.cash, 25) : -p.own[j] * this.stock[j].price }]; return; }
    for (let round = 0; round < (p.c.twice ? 2 : 1); round++) {
      // what it thinks of each company: how cheap it looks, where it's heading, what the news says
      const tip = p.c.id === "insider" ? this.next : null, view = this.stock.map((s, j) => { const seen = Math.log(s.fair / s.price) * 0.75 + p.rng.bell() * (p.c.id === "insider" ? 0.16 : 0.3), news = this.news?.j === j ? (p.c.id === "insider" || this.news.by === p.id ? (this.news.true ? 1.5 : this.news.by === p.id ? 0.2 : 0.3) : 0.6) * (this.news.good ? 1 : -1) : 0, early = tip && tip.j === j && tip.true ? (tip.good ? 1 : -1) : 0; return { j, cheap: seen + 0.7 * early, trend: s.change, news: news + early * 1.5, val: p.own[j] * s.price + p.orders.filter((o) => o.j === j).reduce((a, o) => a + o.usd, 0), gain: p.own[j] > 0 && p.cost[j] > 0 ? (p.own[j] * s.price) / p.cost[j] - 1 : 0 }; });
      const pick = (f) => view.map((v) => ({ v, s: f(v) })).sort((a, b) => b.s - a.s)[0], spent = p.orders.reduce((a, o) => a + Math.max(0, o.usd), 0), cash = p.cash - spent, cashK = cash / W, size = clamp(0.34 * (1 + 0.24 * d.risk) * (p.c.size || 1), 0.08, 0.95) * W, held = view.filter((v) => v.val > 4), shorts = view.reduce((a, v) => a + Math.max(0, -v.val), 0);
      const dip = pick((v) => v.cheap + taste(v.j) - 0.1 * ramp(v.val, 0, W)), up = pick((v) => 1.1 * v.trend + 0.3 * v.news + taste(v.j) - (v.trend < 0 && v.news <= 0 ? 0.2 : 0)), rich = pick((v) => (v.val > 4 ? v.gain - 0.6 * v.cheap - 0.1 * like(v.j) : -9)), bad = pick((v) => (v.val > 4 ? -v.trend - 0.4 * v.news - 0.08 * like(v.j) : -9)), over = pick((v) => -v.cheap - 0.35 * like(v.j) - 0.25 * v.news);
      const got = B.pickTarget(others.map((q) => ({ p: q, d: 1 + p.rng.next() * 0.2, lead: q === best ? 1 : ramp(q.worth, 60, 200), power: ramp(q.worth, 50, 200) })), 1), t = B.spec.rival || B.spec.target !== "any" ? got?.p : best, copied = t?.last?.[0], theirs = t ? [0, 1, 2].sort((a, b) => t.own[b] * this.stock[b].price - t.own[a] * this.stock[a].price)[0] : 0, canBuy = cashK > 0.07, room = shorts < 0.55 * W, fans = Math.max(...[0, 1, 2].map(like)), shy = (v) => (like(v.j) < -1.5 ? 0 : 1), late = left <= 1 ? 0.75 : left === 2 ? 0.35 : 0;
      const scores = { buy_dip: canBuy ? (0.3 + 0.85 * Math.max(0, dip.v.cheap) + 0.08 * Math.max(0, fans)) * (1 - late) * shy(dip.v) : 0, ride_trend: canBuy ? (0.26 + 0.9 * Math.max(0, up.v.trend) + 0.28 * Math.max(0, up.v.news) + 0.06 * Math.max(0, fans)) * (1 - 0.7 * late) * shy(up.v) : 0, cash_out: held.length ? 0.1 + 0.5 * Math.max(0, rich.v.gain) + 0.35 * Math.max(0, -rich.v.cheap) + 0.8 * late : 0, dump: held.length ? 0.06 + 1.1 * Math.max(0, -bad.v.trend) + 0.3 * Math.max(0, -bad.v.news) + 0.4 * late : 0, short: room ? 0.08 + 0.75 * Math.max(0, -over.v.cheap) + 0.2 * Math.max(0, -over.v.news) + 0.2 * late + 0.1 * Math.max(0, -like(over.v.j)) : 0, copy: copied ? 0.29 + 0.12 * ramp(place, 1, this.n + 1) : 0, attack: t && t.own[theirs] > 0 ? 0.22 + (t.color === B.spec.rival ? 0.08 : 0) : 0, hold: 0.17 + 0.2 * (1 - cashK) + (cashK > 0.8 ? late : 0) };
      const read = (k) => ({ bells_left: left, my_place: place, my_profit: Math.max(0, W - 100), my_loss: Math.max(0, 100 - W), cash: cashK * 100, biggest_jump: 100 * Math.max(0, ...this.stock.map((s) => s.change)), biggest_drop: 100 * Math.max(0, ...this.stock.map((s) => -s.change)) })[k];
      const act = p.force !== undefined ? (typeof p.force === "function" ? p.force(this.bell) : p.force) : B.choose(scores, read, this.bell === 1 ? 1 : 8 + this.bell * SECS), buy = (j) => ({ j, usd: Math.min(size, cash) }), sell = (j, k = 1) => ({ j, usd: -Math.max(0, view[j].val) * k }), against = (j) => ({ j, usd: -(Math.max(0, view[j].val) + Math.min(size * 0.8, 0.6 * W - shorts)) });
      let o = null; if (act === "buy_dip") o = buy(dip.v.j); else if (act === "ride_trend") o = buy(up.v.j); else if (act === "cash_out") o = held.length ? sell(rich.v.j) : null; else if (act === "dump") o = held.length ? sell(bad.v.j) : null; else if (act === "short") o = against(over.v.j); else if (act === "attack") o = against(theirs); else if (act === "copy" && copied) o = copied.usd > 0 ? (canBuy ? buy(copied.j) : null) : view[copied.j].val > 4 ? sell(copied.j) : room ? against(copied.j) : null;
      if (p.pick !== undefined && o) o.j = p.pick; if (round === 0 || o) { p.intent = act; p.target = t; } if (o && Math.abs(o.usd) > 1) p.orders.push(o); if (!o) break;
    }
  }
  /** The bell: everyone's orders hit at once. Trades settle halfway through the move. */
  ring() {
    this.rung = true; this.clockT = RING; const N = this.all.length, big = this.late() ? 1.6 : 1, trades = []; for (const p of this.all) if (p.think > 0) { p.think = 0; this.decide(p); }
    for (const s of this.stock) {
      s.from = s.price; s.flow = 0; for (const p of this.all) for (const o of p.orders) if (o.j === s.j) s.flow += o.usd * p.c.push; const hit = clamp((1.35 * big * s.flow) / (N * 100), -0.5, 0.6), push = s.price * Math.exp(hit); s.deal = s.price * Math.exp(hit / 2);
      const n = this.news?.j === s.j ? (this.news.good ? 1 : -1) * (this.news.true ? 0.17 : this.news.by ? 0.14 : 0.04) : 0, off = Math.log(s.fair / push), after = this.demo ? 0 : big * (0.24 * off + 0.12 * s.change + n + this.rng.bell() * 0.06); s.price = clamp(push * Math.exp(clamp(after, -0.6, 0.6)), 0.5, 400);
    }
    for (const p of this.all) { for (const o of p.orders) { const s = this.stock[o.j], q = o.usd / s.from, qty = o.usd > 0 ? Math.min(q, Math.max(0, p.cash) / (s.deal * (1 + p.c.fee))) : q, usd = qty * s.deal; p.cash -= usd + Math.abs(usd) * p.c.fee; if (qty > 0) p.cost[o.j] = Math.max(0, p.own[o.j]) > 0 ? p.cost[o.j] + usd : usd; else if (p.own[o.j] > 0) p.cost[o.j] *= Math.max(0, 1 + qty / p.own[o.j]); p.own[o.j] += qty; if (Math.abs(p.own[o.j]) < 1e-6) p.own[o.j] = 0; trades.push({ id: p.id, j: o.j, buy: o.usd > 0, usd: Math.abs(usd), short: p.own[o.j] < -1e-6 }); } p.last = p.orders; }
    for (const s of this.stock) { s.change = s.price / s.from - 1; s.hist.push(s.price); } this.settle(); const top = [...this.stock].sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0]; this.emit("ring", { trades, text: Math.abs(top.change) > 0.22 ? `${top.name} ${top.change > 0 ? "jump" : "crash"} ${Math.round(Math.abs(top.change) * 100)} percent` : null });
  }
  settle() { for (const p of this.all) { p.worth = this.value(p); if (p.worth < 5) { p.cash = 5; p.own = [0, 0, 0]; p.cost = [0, 0, 0]; p.worth = 5; if (!p.broke) { p.broke = true; this.emit("broke", { id: p.id, text: `${p.name} is wiped out` }); } } } }
  /** Whatever is still held gets sold off together, so a crowded company sinks at the very end. */
  close() {
    const N = this.all.length, N100 = N * 100; for (const s of this.stock) { const net = this.all.reduce((a, p) => a + p.own[s.j] * s.price, 0); s.from = s.price; s.price *= Math.exp(clamp((-0.45 * net) / N100, -0.6, 0.6)); s.change = s.price / s.from - 1; s.hist.push(s.price); } this.clockT = RING; this.settle(); for (const p of this.all) { p.cash = p.worth; p.was = p.own; p.own = [0, 0, 0]; } this.closed = true; this.endAt = this.t + 4.5; const w = this.all.find((p) => p.id === this.ranking()[0]); this.emit("close", { id: w.id, text: "Closing bell! Everything is sold off" });
  }

  ranking() { return [...this.players].sort((a, b) => b.worth - a.worth || a.i - b.i).map((p) => p.id); }
  tied(a, b) { return Math.abs(a.worth - b.worth) < 0.005; }
  status(p) { const own = p.own.map((h, j) => [h * this.stock[j].price, j]).filter(([v]) => Math.abs(v) > 3).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]))[0]; return { out: false, value: `$${Math.round(p.seen ?? p.worth)}`, unit: "", intent: this.closed ? "sold up" : p.intent ? manifest.actions[p.intent].label + (["copy", "attack"].includes(p.intent) && p.target ? ` ${p.target.name}` : "") : own ? `${own[0] > 0 ? "owns" : "betting against"} ${COMPANIES[own[1]].name}` : "all in cash" }; }
  clock() { return this.closed ? null : this.rung ? 0 : Math.max(0, RING - this.clockT); }
  clockLabel() { return this.closed ? "The pit is closed" : `Bell ${this.bell} of ${this.bells}${this.late() ? ", big swings" : ""}`; }
}

const P = (i, cls, force, pick) => ({ id: "d" + i, name: ["Red", "Yellow", "Blue", "Green"][i], color: ["red", "yellow", "blue", "green"][i], hat: ["tophat", "party", "cowboy", "crown"][i], cls, force, pick });
const soon = (s) => { for (const p of s.all) p.think = 0.5 + p.i * 0.25; s.clockT = RING - 2.2; }, hold = (p, j, usd) => { p.own[j] = usd / 10; p.cost[j] = usd; p.cash = 100 - usd; };
export const demo = [
  { caption: "When everyone buys, the price jumps", secs: 4.6, map: { bells: 1 }, players: [P(0, "scalper", "ride_trend", 0), P(1, "insider", "ride_trend", 0), P(2, "insider", "ride_trend", 0)], prep: soon },
  { caption: "When everyone sells, it crashes. Sell first", secs: 4.6, map: { bells: 1 }, players: [P(0, "insider", "dump", 2), P(1, "insider", "dump", 2), P(3, "insider", "hold")], prep: (s) => { soon(s); for (const p of s.all) hold(p, 2, 80); for (const x of s.stock) { x.price = x.j === 2 ? 16 : 10; x.change = x.j === 2 ? -0.1 : 0; } } },
  { caption: "You can also bet that a price will fall", secs: 4.6, map: { bells: 1 }, players: [P(1, "whale", "short", 1), P(2, "insider", "dump", 1)], prep: (s) => { soon(s); hold(s.all[1], 1, 90); s.stock[1].price = 14; } },
  { caption: "Headlines move prices. One in four is false", secs: 4.8, map: { bells: 1, script: { news: [{ j: 0, good: true, true: true, text: "Ducks are in fashion again" }] } }, players: [P(0, "insider", "ride_trend", 0), P(3, "rumor", "ride_trend", 0)], prep: soon },
];
