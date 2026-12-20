// Texas Tile Tussle table.
//
// Every tile and chip is one object on screen that is only ever in one place.
// The server owns the game; sync() compares each polled state with the pieces on
// the table and moves the difference, and place() gives every piece a position.
import { API_BASE } from "/utils.js";

const $ = s => document.querySelector(s);
const stage = $("#stage");
const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const sum = chips => chips.reduce((n, c) => n + c.v, 0);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = {
    get(k) { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

/* ---------- pieces: moved by springs, with shadows that fall away from the light ---------- */
const pieces = new Set();
function piece(kind, at, data) {
    const el = document.createElement("div");
    const p = { el, kind, ...data, x: at.x, y: at.y, s: .3, r: rnd(-40, 40), vx: 0, vy: 0, tx: at.x, ty: at.y, ts: .5, tr: 0, z: 1, until: 0, base: kind === "tile" ? 60 : 52, jit: rnd(-1, 1) };
    el.className = `pc ${kind}`;
    if (kind === "tile") el.innerHTML = `<div class="sh"></div><div class="in"><b></b><u></u></div>`;
    else { el.classList.add("c" + p.v); el.innerHTML = `<div class="sh"></div><b>${p.v}</b>`; }
    p.shadow = el.firstChild;
    el._p = p;
    $("#pieces").append(el);
    pieces.add(p);
    return p;
}
function to(p, x, y, size, z, rot = 0, delay = 0) {
    if (p.tx !== x || p.ty !== y) p.until = Math.max(p.until, performance.now() + delay);
    Object.assign(p, { tx: x, ty: y, ts: size / p.base, z, tr: rot, awake: true });
}
let last = performance.now();
function frame(now) {
    const dt = Math.min(.033, (now - last) / 1000) / 2;
    last = now;
    if (strip.scrollLeft !== slid) scrolled(); // scroll events can trail a smooth scroll
    for (const p of pieces) {
        if (!p.awake || (now < p.until && !still)) continue;
        if (still) Object.assign(p, { x: p.tx, y: p.ty, s: p.ts, r: p.tr, vx: 0, vy: 0 });
        else for (let i = 0; i < 2; i++) {
            const k = p.drag ? 900 : 150, c = p.drag ? 58 : 23;
            p.vx += ((p.tx - p.x) * k - p.vx * c) * dt;
            p.vy += ((p.ty - p.y) * k - p.vy * c) * dt;
            p.x += p.vx * dt; p.y += p.vy * dt;
            p.s += (p.ts - p.s) * 10 * dt; p.r += (p.tr - p.r) * 10 * dt;
        }
        const d = Math.hypot(p.tx - p.x, p.ty - p.y), v = Math.hypot(p.vx, p.vy);
        const lift = p.drag ? 1 : Math.min(1, d / 90) * (p.kind === "tile" ? 1 : .35);
        if (d < .3 && v < 3 && Math.abs(p.s - p.ts) < .004 && Math.abs(p.r - p.tr) < .2) {
            Object.assign(p, { x: p.tx, y: p.ty, s: p.ts, r: p.tr, awake: !!p.drag });
            if (p.retire) { p.el.remove(); pieces.delete(p); continue; }
        }
        if (p.flying && d < 6) { p.flying = false; knock(p.kind); }
        if (d > 40) p.flying = true;
        p.el.style.transform = `translate3d(${p.x - p.base / 2}px,${p.y - p.base / 2}px,0) rotate(${p.r}deg) scale(${p.s * (1 + lift * .16)})`;
        p.el.style.zIndex = p.z + (lift > .1 ? 1000 : 0);
        const h = 5 + lift * 26;
        p.shadow.style.transform = `translate(${(p.x / W - .5) * h}px,${3 + Math.max(.1, p.y / H) * h}px)`;
        p.shadow.style.opacity = .45 - lift * .2;
    }
    requestAnimationFrame(frame);
}

/* ---------- sound ---------- */
let audio, muted = store.get("dmj-holdem-muted") === "1", lastKnock = 0;
for (const type of ["pointerdown", "touchend"]) addEventListener(type, () => {
    try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { /* no audio */ }
}, { capture: true });
function blip(freq, dur, gain, type = "sine") {
    if (!audio || muted) return;
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * .7, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(t + dur);
}
function knock(kind) {
    const now = performance.now();
    if (now - lastKnock < 35) return;
    lastKnock = now;
    if (kind === "tile") blip(rnd(330, 430), .05, .16, "triangle"); else blip(rnd(2300, 2900), .05, .05);
}

/* ---------- what's on the table ---------- */
let st = null;                  // latest server state
const people = new Map();       // player key -> { chips, bet, hole }
let pot = [], comm = [];
let pile = [], rack = [], sheet = []; // yours: chips pushed but not yet bet, tiles in your word, words found
const called = new Set();       // chips in your pile that only match the bet, so they stay put
let handSeq = null, hidCheck = null;
let words = new Set();
const points = {};

const mySeat = () => st?.seats?.find(s => s.isYou);
const mine = () => people.get(mySeat()?.key) || { chips: [], bet: [], hole: [] };
const score = w => [...w].reduce((n, c) => n + (points[c] || 0), 0);
const rackWord = () => rack.map(t => t.letter).join("");
const canSpell = () => !!st?.canSubmitWord;
const myTurn = () => !!st?.yourTurn && !sending;
const lastCall = () => !!st?.submitOpen && !st.wordDone;
const between = () => ["WAITING", "READY", "SHOWDOWN"].includes(st?.phase);
const shortName = s => s.name.replace(/ \((easy|med|hard)\)$/, "");

/* ---------- chips ---------- */
const mint = (v, at = L.bank) => piece("chip", at, { v });
function toBank(chips) { for (const c of chips) { c.retire = true; to(c, L.bank.x, L.bank.y, 20, 5); } }
// A comfortable mix of chips worth `amount`, fresh from the bank.
function fresh(amount) {
    const ones = amount % 5 + (amount >= 15 ? 5 : 0) + (amount >= 40 ? 5 : 0);
    const fives = (amount - ones) / 5, big = Math.max(0, Math.floor((fives - 4) / 5));
    return [[25, big], [5, fives - big * 5], [1, ones]].flatMap(([v, n]) => Array.from({ length: n }, () => mint(v)));
}
function breakChip(from, c) {
    from.splice(from.indexOf(c), 1);
    toBank([c]);
    for (const v of c.v === 25 ? [5, 5, 5, 5, 1, 1, 1, 1, 1] : [1, 1, 1, 1, 1]) from.push(mint(v));
}
// Take an exact amount from a pile, getting change at the bank if needed.
function take(from, amount) {
    const out = [];
    while (amount > 0 && from.length) {
        const c = [...from].sort((a, b) => b.v - a.v).find(c => c.v <= amount);
        if (c) { from.splice(from.indexOf(c), 1); out.push(c); amount -= c.v; }
        else breakChip(from, [...from].sort((a, b) => a.v - b.v)[0]);
    }
    return out;
}
// Trade a heap of small chips for bigger ones of the same total.
function tradeUp(heap) {
    for (const [v, up] of [[1, 5], [5, 25]]) {
        while (heap.filter(c => c.v === v).length >= 15) {
            const five = heap.filter(c => c.v === v).slice(-5);
            for (const c of five) heap.splice(heap.indexOf(c), 1);
            toBank(five);
            heap.push(mint(up));
        }
    }
}

function unpile() { mine().chips.push(...pile); pile = []; called.clear(); }

// Move chips until every pile matches the server: stack to bet, bet to pot, pot
// to winner. Only money that appears or leaves the table touches the bank.
function syncChips() {
    const gains = [];
    for (const s of st.seats) {
        const p = people.get(s.key), pushed = s.isYou ? pile : [];
        const paid = sum(p.chips) + sum(pushed) - s.chips;
        if (paid > 0) {
            if (s.isYou && sum(pile) !== paid) unpile();
            const out = s.isYou && pile.length ? pile : take(p.chips, paid);
            if (s.isYou) { pile = []; called.clear(); }
            if (["WAITING", "READY"].includes(st.phase)) toBank(out); else p.bet.push(...out);
        } else if (paid < 0) gains.push([p, -paid]);
        if (s.isYou && !st.yourTurn) unpile();
    }
    for (const s of st.seats) {
        const p = people.get(s.key), extra = sum(p.bet) - s.bet;
        if (extra > 0) pot.push(...take(p.bet, extra));
        if (extra < 0) p.bet.push(...fresh(-extra));
    }
    for (const [p, amount] of gains) {
        const fromPot = Math.min(amount, sum(pot));
        p.chips.push(...take(pot, fromPot), ...fresh(amount - fromPot));
        tradeUp(p.chips);
    }
    const off = sum(pot) - (st.pot - st.seats.reduce((n, s) => n + s.bet, 0));
    if (off > 0) toBank(take(pot, off));
    if (off < 0) pot.push(...fresh(-off));
    tradeUp(pot);
    if (st.yourTurn) { // put in the call for them, so every tap on a stack is a raise
        const chips = mine().chips;
        for (const c of take(chips, Math.min(st.toCall, sum(chips) + sum(pile)) - sum(pile))) { pile.push(c); called.add(c); }
    }
}

/* ---------- tiles ---------- */
function toBag(tiles) {
    for (const t of tiles) { t.retire = true; t.drag = false; t.el.classList.remove("hot"); t.el.classList.add("down"); to(t, L.bag.x, L.bag.y, 20, 5); }
}
function print(t, tile) {
    Object.assign(t, { letter: tile.letter, pts: tile.points });
    t.el.querySelector("b").innerHTML = `${esc(tile.letter)}<i>${+tile.points}</i>`;
    t.el.classList.remove("down");
}
function drawTile(tile, i) {
    const t = piece("tile", L.bag, { letter: "", order: i });
    if (tile) print(t, tile); else t.el.classList.add("down");
    return t;
}
function syncTiles() {
    if (st.handSeq !== handSeq) {
        toBag([...comm, ...[...people.values()].flatMap(p => p.hole)]);
        for (const p of people.values()) p.hole = [];
        comm = []; rack = []; sheet = []; grab = null;
        clearTimeout(pen);
        handSeq = st.handSeq;
    }
    toBag(comm.splice(st.community.length));
    st.community.slice(comm.length).forEach((tile, i) => comm.push(drawTile(tile, i)));
    for (const s of st.seats) {
        const p = people.get(s.key), shown = s.hole || [], want = s.inHand ? st.handTiles : 0;
        toBag(p.hole.splice(want));
        while (p.hole.length < want) p.hole.push(drawTile(shown[p.hole.length], p.hole.length));
        shown.forEach((tile, i) => { if (p.hole[i] && !p.hole[i].letter) print(p.hole[i], tile); });
    }
    if (!canSpell()) { rack = []; if (grab) { grab.p.drag = false; grab = null; } }
    if (st.yourWord && !sheet.includes(st.yourWord)) addWord(st.yourWord);
}

function sync(next) {
    const wasTurn = myTurn(), wasLast = lastCall();
    st = next;
    st.seats ||= [];
    const keys = new Set(st.seats.map(s => s.key));
    for (const [key, p] of people) if (!keys.has(key)) { toBank([...p.chips, ...p.bet]); toBag(p.hole); people.delete(key); }
    for (const s of st.seats) if (!people.has(s.key)) people.set(s.key, { chips: [], bet: [], hole: [] });
    if (seatCount() !== L.seats.length) layout();
    syncTiles();
    syncChips();
    const left = st.yourTurn ? st.timeLeftMs : st.submitOpen ? st.submitMsLeft : 0, ends = performance.now() + left;
    if (Math.abs(ends - deadline) > 600) deadline = ends;
    if ((myTurn() && !wasTurn) || (lastCall() && !wasLast)) { blip(660, .25, .1); navigator.vibrate?.([60, 50, 60]); }
    pushWord();
    place();
    follow();
    stage.classList.add("live");
}

/* ---------- the row of players, which scrolls when there are too many to fit ---------- */
const strip = $("#strip");
let slid = 0, swiped = -1e9, shownTurn = "";
function scrolled() {
    const d = strip.scrollLeft - slid;
    slid = strip.scrollLeft;
    $("#seats").style.transform = `translateX(${-slid}px)`;
    if (d) for (const s of others()) {
        const p = people.get(s.key);
        for (const c of p ? [...p.chips, ...p.bet, ...p.hole] : []) { c.x -= d; c.tx -= d; c.awake = true; }
    }
    paintMore();
}
strip.addEventListener("scroll", scrolled);
for (const t of ["pointerdown", "wheel", "touchmove"]) strip.addEventListener(t, () => { swiped = performance.now(); }, { passive: true });
function paintMore() {
    const seen = around(), half = L.sw / 2, off = side => seen.filter((s, i) => s && (side < 0 ? L.seats[i].x - slid < half * .4 : L.seats[i].x - slid > W - half * .4)).length;
    for (const [id, side] of [["#moreleft", -1], ["#moreright", 1]]) { const n = off(side); $(id).hidden = !n; if (n) $(id).textContent = `${n} more`; }
}
for (const [id, side] of [["#moreleft", -1], ["#moreright", 1]]) $(id).onclick = () => { swiped = performance.now(); strip.scrollBy({ left: side * W * .7, behavior: still ? "auto" : "smooth" }); };
// Bring whoever is betting, or won, into view unless you are looking around.
function follow() {
    const star = st.phase === "SHOWDOWN" ? st.result?.entries.find(e => e.won)?.key : st.seats.find(s => s.isTurn)?.key;
    const key = star && `${st.handSeq} ${st.phase} ${star}`;
    if (!key || key === shownTurn || performance.now() - swiped < 4000) return;
    shownTurn = key;
    const i = around().findIndex(s => s?.key === star);
    if (i < 0 || L.span <= W + 1) return;
    const x = L.seats[i].x - slid;
    if (x < L.sw || x > W - L.sw) strip.scrollTo({ left: L.seats[i].x - W / 2, behavior: still ? "auto" : "smooth" });
}

/* ---------- layout ---------- */
let W = 1, H = 1, ph = false;
let L = { seats: [], bag: { x: 0, y: 0 }, bank: { x: 0, y: 0 } };
const others = () => st?.seats?.filter(s => !s.isYou) || [];
// Five places, or more at a bigger table, with a spare to fill between hands.
const seatCount = () => Math.max(5, others().length + (mySeat() && between() && st.seats.length < st.maxSeats ? 1 : 0));
function layout() {
    W = stage.clientWidth; H = stage.clientHeight; ph = W < 820;
    const pt = (x, y) => ({ x: x * W, y: y * H }), n = seatCount();
    if (ph) {
        const tile = Math.min(58, (W - 44) / 6 - 4), hand = Math.min(56, H * .084, (W * .53 - 12) / 4 - 5);
        L = { tile, gap: tile + 4, split: 7, hand, handGap: hand + 5, chip: 46, step: 4.5, mini: 14, pchip: 24, sw: Math.min(96, (W - 12) / (n > 5 ? 4.6 : n) - 3),
            comm: pt(.5, .33), pot: pt(.31, .448), bet: pt(.53, .448), add: pt(.74, .448), heap: W * .2, bag: pt(.91, .452), bank: pt(.1, .452),
            rack: { ...pt(.5, .585), w: W - 14 }, handAt: { x: 10 + (hand * 4 + 15) / 2, y: H * .71 }, sheet: { x: W * .56, y: H * .638, w: W * .42, h: H * .148 },
            stacks: [.11, .27, .43].map(x => pt(x, .9)), mine: pt(.27, .955),
            go: { x: W * .555, y: H * .8, w: W * .42, h: H * .092 }, fold: { x: W * .555, y: H * .91, w: W * .42, h: H * .07 } };
        const cw = (W - 12) / (n > 5 ? 4.6 : n), y = H * .022;
        L.seats = Array.from({ length: n }, (_, i) => { const x = 6 + cw * (i + .5); return { x, y, tiles: { x, y: y + 75 }, chips: { x: x - cw * .24, y: y + 102 }, bet: { x: x + cw * .22, y: y + 102 }, pill: { x, y: y + 113 } }; });
        L.span = 12 + cw * n;
    } else {
        const tile = Math.min(64, H * .088), hand = tile * 1.05;
        L = { tile, gap: tile + 7, split: 14, hand, handGap: hand + 10, chip: 52, step: 6, mini: 18, pchip: 28, sw: 118,
            comm: pt(.5, .375), pot: pt(.4, .58), bet: pt(.53, .58), add: pt(.65, .58), heap: W * .11, bag: pt(.75, .56), bank: pt(.27, .56),
            rack: { ...pt(.5, .735), w: Math.min(W * .46, 720) }, handAt: pt(.5, .9), sheet: { x: W * .05, y: H * .64, w: W * .18, h: H * .33 },
            stacks: [.81, .87, .93].map(x => pt(x, .775)), mine: { x: W * .87, y: H * .775 + 30 },
            go: { x: W * .76, y: H * .89, w: W * .125, h: 54 }, fold: { x: W * .895, y: H * .89, w: W * .07, h: 54 } };
        const gap = Math.max(190, W * .76 / (n - 1)), side = Math.max(90, W * .12 - Math.max(0, gap * (n - 1) - W * .76) / 2);
        L.span = side + gap * (n - 1) + Math.max(120, W * .12 - Math.max(0, gap * (n - 1) - W * .76) / 2);
        L.seats = Array.from({ length: n }, (_, i) => {
            const a = { x: side + gap * i, y: H * .035 };
            return { ...a, tiles: { x: a.x - 42, y: a.y + 86 }, chips: { x: a.x + 38, y: a.y + 92 }, bet: { x: a.x + 94, y: a.y + 38 }, pill: { x: a.x + 94, y: a.y + 54 } };
        });
    }
    strip.style.height = L.seats[0].y + (ph ? 134 : 116) + "px";
    $("#span").style.width = (L.span > W + 1 ? L.span : W) + "px";
    for (const b of document.querySelectorAll(".more")) b.style.top = L.seats[0].y + (ph ? 80 : 66) + "px";
    stage.classList.toggle("flat", H < 430);
    stage.style.setProperty("--sw", L.sw + "px");
    dress();
    place();
}
const commX = i => L.comm.x + (i - 2.5) * L.gap + (Math.floor(i / 2) - 1) * L.split; // three pairs
const handX = i => L.handAt.x + (i - 1.5) * L.handGap;
const cw = () => ph ? W - 8 : Math.min(W * .62, L.gap * 6 + 270); // width of the glass case
const css = o => Object.entries(o).map(([k, v]) => `${k}:${v}px`).join(";");
const SPECKS = `url('data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120">${Array.from({ length: 70 }, (_, i) => `<circle cx="${i * 47 % 120}" cy="${i * 83 % 119}" r="${.6 + i % 3 * .4}" fill="${i % 2 ? "#e8b9a0" : "#5e1014"}"/>`).join("")}</svg>`)}')`;
const PIE = `<svg viewBox="0 0 120 60"><ellipse cx="60" cy="50" rx="56" ry="8" fill="#cfd6da"/><path d="M12 44Q16 12 60 12Q104 12 108 44Z" fill="#d99445"/><path d="M8 42Q14 36 20 42T32 42T44 42T56 42T68 42T80 42T92 42T104 42T113 43L106 51H14Z" fill="#b87030"/><path d="M44 24l6 10M60 20v12M76 24l-6 10" stroke="#8a3328" stroke-width="4" stroke-linecap="round"/></svg>`;
function dress() { // the room, redrawn only when the window changes
    const counter = L.comm.y + L.tile / 2 + (ph ? 20 : 24), wide = cw(), ch = L.tile + (ph ? 34 : 60);
    $("#decor").innerHTML = `<div class="wall" style="height:${counter}px"></div><div class="rail" style="top:${L.seats[0].y - 6}px"></div>
        <div class="case" style="${css({ left: W / 2 - wide / 2, top: L.comm.y + L.tile / 2 + 18 - ch, width: wide, height: ch })}"><div class="tube"></div>${ph ? "" : `<div class="pie" style="left:12px">${PIE}</div><div class="pie" style="right:12px">${PIE}</div>`}<div class="shelf"></div></div>
        <div class="top" style="top:${counter}px;background-image:linear-gradient(#0000,#1a0506b0),${SPECKS}"></div><div class="edge" style="top:${counter - 4}px"></div><div class="tubing" style="top:${counter + 4}px"></div><div class="cast"></div>`;
    const slot = (x, y, s) => `<div class="slot" style="${css({ left: x, top: y, width: s, height: s })}"></div>`;
    $("#slots").innerHTML = [0, 1, 2, 3, 4, 5].map(i => slot(commX(i), L.comm.y, L.tile)).join("") + [0, 1, 2, 3].map(i => slot(handX(i), L.handAt.y, L.hand)).join("")
        + `<div class="rack" style="${css({ left: L.rack.x - L.rack.w / 2, top: L.rack.y + L.tile * .28, width: L.rack.w, height: L.tile * .42 })}"></div>
        <div class="bag" style="${css({ left: L.bag.x, top: L.bag.y })}"></div><div class="bank" style="${css({ left: L.bank.x, top: L.bank.y })}"></div>`;
    const put = (sel, r) => Object.assign($(sel).style, { left: r.x + "px", top: r.y + "px", ...(r.w && { width: r.w + "px" }), ...(r.h && { height: r.h + "px" }) });
    put("#go", L.go); put("#fold", L.fold); put("#sheet", L.sheet); put("#mine", L.mine);
    put("#potl", { x: L.pot.x, y: L.pot.y + L.pchip * .7 }); put("#betl", { x: L.bet.x, y: L.bet.y + L.pchip * .7 }); put("#addl", { x: L.add.x, y: L.add.y + L.pchip * .7 });
    put("#wordl", { x: L.rack.x, y: L.rack.y - L.tile / 2 - 20 }); put("#clear", { x: L.rack.x + L.rack.w / 2 - 58, y: L.rack.y - L.tile / 2 - 35 });
    // Neon and egg timer: in the top bar on a phone, else on the wall either side of the case.
    const side = (W - cw()) / 2, neon = ph ? 34 : Math.min(72, side * .2), egg = ph ? 54 : Math.min(104, side * .7);
    $("#sign").classList.toggle("bar", ph);
    put(".words", ph ? { x: 78, y: -22 } : { x: side / 2, y: L.comm.y - 4, w: side - 16 }); $(".words").style.fontSize = neon + "px";
    if (ph) $(".words").style.width = "auto";
    put("#egg", { x: ph ? 186 : W - side / 2, y: ph ? -13 : L.comm.y, w: egg, h: egg }); $("#egg").style.fontSize = egg + "px";
    stage.style.setProperty("--at", ph ? "50% 0" : `${side / 2}px ${L.comm.y}px`);
    // The result sits between the shared tiles and your own, covering neither.
    const top = L.comm.y + L.tile / 2 + 12, bottom = L.handAt.y - L.hand / 2 - 12;
    put("#check", { x: W / 2, y: (top + bottom) / 2 });
    $("#check").style.maxHeight = bottom - top + "px";
    fitCheck();
}

/* ---------- place(): where every piece belongs right now ---------- */
function stack(chips, at, size, per = 8, room = Infinity) {
    const cols = [];
    for (const v of [25, 5, 1]) { const a = chips.filter(c => c.v === v); for (let i = 0; i < a.length; i += per) cols.push(a.slice(i, i + per)); }
    const gap = Math.min(size * 1.08, (room - size) / Math.max(1, cols.length - 1));
    cols.forEach((col, n) => col.forEach((c, i) =>
        to(c, at.x + (n - (cols.length - 1) / 2) * gap + c.jit, at.y - i * size * .13, size, 10 + i, c.jit * 22, (n * 3 + i) * 18)));
}
// Opponents in seat order, starting on your left. null is an open seat.
function around() {
    const me = mySeat(), from = me ? me.seat + 1 : 0, turn = s => (s.seat - from + st.maxSeats) % st.maxSeats;
    const row = others().sort((a, b) => turn(a) - turn(b));
    return L.seats.map((_, i) => row[i] || null);
}
function place() {
    if (!st) return paint();
    around().forEach((s, i) => {
        if (!s) return;
        const p = people.get(s.key), slide = a => ({ x: a.x - slid, y: a.y });
        const at = { chips: slide(L.seats[i].chips), bet: slide(L.seats[i].bet), tiles: slide(L.seats[i].tiles) };
        stack(p.chips, at.chips, ph ? 12 : L.mini, 15, ph ? 33 : Infinity); // tradeUp() keeps this to three columns
        stack(p.bet, at.bet, ph ? 15 : 24, 8, ph ? 36 : 64);
        p.hole.forEach((t, n) => to(t, at.tiles.x + (n - 1.5) * (L.mini + 2), at.tiles.y, L.mini + (ph ? 1 : 0), 5, t.jit * 4, n * 90));
    });
    const me = mine(), turn = myTurn(), spell = canSpell();
    [25, 5, 1].forEach((v, n) => me.chips.filter(c => c.v === v).forEach((c, i) => {
        const row = Math.floor(i / 12);
        to(c, L.stacks[n].x + c.jit + row * 7, L.stacks[n].y - (i % 12) * L.step, L.chip, 20 + i, c.jit * 14, i * 14);
    }));
    stack(me.bet, L.bet, L.pchip, 10, L.heap);
    stack(pile, L.add, L.pchip + 2, 8, L.heap);
    stack(pot, L.pot, L.pchip, 10, L.heap);
    comm.forEach((t, i) => rack.includes(t) || t.drag || to(t, commX(i), L.comm.y, L.tile, 8, t.jit * 1.5, t.order * 130));
    me.hole.forEach((t, i) => rack.includes(t) || t.drag || to(t, handX(i), L.handAt.y, L.hand, 8, t.jit * 2, t.order * 130));
    const gap = Math.min(L.tile + 3, (L.rack.w - 12) / Math.max(1, rack.length));
    rack.forEach((t, i) => t.drag || to(t, L.rack.x + (i - (rack.length - 1) / 2) * gap, L.rack.y, Math.min(L.tile, gap - 2), 12));
    for (const t of [...comm, ...me.hole]) { t.order = 0; t.el.classList.toggle("hot", spell); } // only the deal is staggered
    for (const c of [...me.chips, ...pile]) c.el.classList.toggle("hot", turn && !called.has(c));
    for (const c of [...me.bet, ...pot]) c.el.classList.remove("hot");
    paint();
}

// Replace markup only when it changed, so a poll never swallows a tap.
const shown = new Map();
function html(sel, markup) { if (shown.get(sel) !== markup) { shown.set(sel, markup); $(sel).innerHTML = markup; } }

function ticket(s, i) {
    const at = `style="left:${L.seats[i].x}px;top:${L.seats[i].y}px"`;
    if (!s) return `<button type="button" class="seat open" data-add ${at} ${between() && mySeat() ? "" : "disabled"}><b>Open</b><em>Add player</em></button>`;
    const note = s.isCpu && between() && st.phase !== "SHOWDOWN" && mySeat()
        ? `<button type="button" class="drop" data-drop="${s.seat}" aria-label="Remove ${esc(shortName(s))}">Remove</button>`
        : `<em>${esc(s.folded ? "Folded" : s.action.replace(/ (to )?\d+$/, "") || (!s.chips && !s.inHand ? "No chips" : s.isButton ? "Dealer" : ""))}</em>`;
    const spot = L.seats[i].pill;
    const pill = s.inHand && !between() && (s.bet || !s.folded) ? `<div class="stake${s.bet ? " some" : ""}${s.folded ? " out" : ""}" style="left:${spot.x}px;top:${spot.y}px">In for ${s.bet}</div>` : "";
    return `<div class="seat${s.isTurn ? " on" : ""}${s.folded ? " out" : ""}" ${at}><b>${esc(shortName(s))}</b><span>${s.chips} chips</span>${note}</div>${pill}`;
}
function goLabel() { // [label, enabled]
    if (!st) return ["Finding a seat", false];
    const me = mySeat();
    if (!me) return [st.queuePos ? `Number ${st.queuePos} in line` : "Finding a seat", false];
    if (myTurn()) {
        const put = sum(pile), total = me.bet + put, rest = sum(mine().chips);
        if (put <= st.toCall) return [st.toCall <= 0 ? "Check" : rest + put <= st.toCall ? "Call all in" : `Call ${st.toCall}`, true];
        if (!rest) return [`All in, ${total}`, true];
        const short = st.currentBet + st.minRaise - total;
        return short > 0 ? [`${short} more to raise`, false] : [st.currentBet ? `Raise to ${total}` : `Bet ${total}`, true];
    }
    if (lastCall()) return ["Finish word", !sending];
    if (st.phase === "WAITING" || st.phase === "READY") {
        if (!me.chips) return ["Get fresh chips", !sending];
        return st.canStart ? ["Deal the tiles", !sending] : ["Waiting for players", false];
    }
    if (st.phase === "SHOWDOWN") return ["Next hand soon", false];
    if (!me.inHand) return ["You're in next hand", false];
    if (me.folded) return ["You folded", false];
    const actor = st.seats.find(s => s.isTurn && !s.isYou);
    return [actor ? `${shortName(actor)}'s turn` : "Waiting for others", false];
}
function paint() {
    const me = mySeat(), turn = myTurn(), final = lastCall();
    html("#seats", st ? around().map(ticket).join("") : "");
    paintMore();
    $("#potl").textContent = pot.length ? `Pot ${sum(pot)}` : "";
    $("#betl").textContent = turn || me?.bet ? `In for ${me.bet}` : "";
    $("#addl").textContent = turn || pile.length ? `Add ${sum(pile)}` : "";
    $("#mine").textContent = me ? `${sum(mine().chips)} chips` : "";
    const [label, enabled] = goLabel();
    $("#go").textContent = label; $("#go").disabled = !enabled; $("#fold").disabled = !turn;
    document.body.classList.toggle("turn", turn); document.body.classList.toggle("last", final);
    if (!turn && !final) $(".words span").textContent = "";
    else {
        const raiser = st.seats.find(s => !s.isYou && s.bet === st.currentBet && /^(Bets|Raises|All in)/.test(s.action));
        $(".words strong").textContent = final ? "Last word" : "Your bet";
        $(".words span").textContent = final ? "Best word on your sheet counts" : st.toCall > 0 ? `${raiser ? `${shortName(raiser)} is in for ${raiser.bet}, ` : ""}${st.toCall} to call` : "Check, or tap chips to bet";
    }
    const w = rackWord();
    $("#wordl").textContent = w ? (words.has(w) ? `${w}, ${score(w)} points` : w.length > 1 ? "Not a word yet" : "") : canSpell() && comm.length ? "Tap tiles to spell" : "";
    $("#clear").hidden = !w;
    html("#sheet ol", sheet.length ? sheet.map(w => `<li><button type="button" data-w="${w}"><span>${w.toLowerCase()}</span><span>${score(w)}</span></button></li>`).join("") : "<p>Words you spell get written here. Best one counts.</p>");
    paintCheck();
}
function paintCheck() {
    const r = st?.result, show = !!r && (st.phase === "SHOWDOWN" || st.phase === "READY" || st.phase === "WAITING") && hidCheck !== st.handSeq;
    $("#check").hidden = !show;
    if (!show) return;
    const me = mySeat()?.key, who = e => e.key === me ? "You" : shortName(e), winners = r.entries.filter(e => e.amount > 0), alone = r.entries.filter(e => !e.folded).length < 2;
    const rows = [...r.entries].sort((a, b) => a.folded - b.folded || b.score - a.score);
    html("#check", `<h2>${winners.map(e => `${esc(who(e))} ${e.key === me ? "win" : "wins"} ${e.amount}`).join(", ")}</h2>` + rows.map(e =>
        `<div class="${e.won ? "win" : e.folded ? "f" : ""}"><span>${esc(who(e))}</span><span>${e.folded ? (e.word ? `${e.word}, folded` : "folded") : alone ? "everyone else folded" : e.word || "no word"}</span><span>${e.word ? e.score : ""}</span></div>`).join(""));
    fitCheck();
}
let fitted = "";
function fitCheck() { // tighten the lines until every player fits
    const el = $("#check"), key = `${W}x${H}${shown.get("#check")}`;
    if (el.hidden || key === fitted) return;
    fitted = key;
    for (const many of [false, true]) {
        el.classList.toggle("many", many);
        for (let line = 30; line >= (many ? 14 : 20); line--) { el.style.setProperty("--line", line + "px"); if (el.scrollHeight <= el.clientHeight) return; }
    }
}

/* ---------- spelling ---------- */
let pen = 0, grab = null, pushing = false;
function addWord(w) { sheet.push(w); sheet.sort((a, b) => score(b) - score(a)); }
function jot() { clearTimeout(pen); const w = rackWord(); if (canSpell() && words.has(w) && !sheet.includes(w)) addWord(w); return pushWord(); }
// Lock in your best word. Runs again on every poll, so a lost request is resent.
async function pushWord() {
    const best = sheet[0];
    if (pushing || !best || !canSpell() || score(best) <= st.yourWordScore) return;
    pushing = true;
    try {
        const r = await api("/holdem/word", { word: best });
        if (r.ok) { const d = await r.json(); st.yourWord = d.word; st.yourWordScore = d.score; }
        else if (r.status === 400) { sheet = sheet.filter(w => w !== best); paint(); }
    } catch { /* retried on the next poll */ } finally { pushing = false; }
}
function rearranged() { clearTimeout(pen); pen = setTimeout(() => { jot(); paint(); }, 450); place(); }
function toggle(t) { const i = rack.indexOf(t); if (i < 0) rack.push(t); else rack.splice(i, 1); rearranged(); }
function spell(w) {
    const free = [...mine().hole, ...comm], next = [];
    for (const c of w) { const i = free.findIndex(t => t.letter === c); if (i < 0) return; next.push(free.splice(i, 1)[0]); }
    rack = next;
    rearranged();
}
// The piece under a press. One lying at rest beats one flying past above it, so
// tapping quickly never catches the tile you tapped a moment ago.
function pieceAt(e) {
    const r = stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const resting = [...pieces].filter(p => {
        const half = p.ts * p.base / 2;
        return p.el.classList.contains("hot") && Math.hypot(p.x - p.tx, p.y - p.ty) < half / 2 && Math.abs(x - p.tx) <= half && Math.abs(y - p.ty) <= half;
    });
    return resting.sort((a, b) => b.z - a.z)[0] || e.target.closest(".pc.hot")?._p;
}
$("#pieces").addEventListener("pointerdown", e => {
    const p = pieceAt(e);
    if (!p || grab) return;
    e.preventDefault();
    if (p.kind === "chip") tapChip(p); else grab = { p, x: e.clientX, y: e.clientY, id: e.pointerId };
});
addEventListener("pointermove", e => {
    if (!grab || e.pointerId !== grab.id) return;
    if (!grab.p.drag && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < 8) return;
    const r = stage.getBoundingClientRect();
    grab.p.drag = true;
    to(grab.p, e.clientX - r.left, e.clientY - r.top, L.tile, 60);
});
function letGo(e) {
    if (!grab || e.pointerId !== grab.id) return;
    const p = grab.p;
    grab = null;
    if (!p.drag) { if (e.type === "pointerup") toggle(p); return; }
    p.drag = false;
    rack = rack.filter(t => t !== p);
    if (Math.abs(p.ty - L.rack.y) < L.tile) { const i = rack.findIndex(t => t.tx > p.tx); rack.splice(i < 0 ? rack.length : i, 0, p); }
    rearranged();
}
addEventListener("pointerup", letGo);
// Safari can zoom on a double tap despite touch-action, so the browser never gets
// to see a tap here: we cancel the touch and press the button ourselves. Text
// boxes, links and the scrolling word list keep their normal handling.
const touches = new Map();
document.addEventListener("touchstart", e => {
    for (const t of e.changedTouches) {
        const tap = t.target.closest("button, #check");
        tap?.classList.add("press");
        touches.set(t.identifier, { x: t.clientX, y: t.clientY, tap });
    }
    if (e.cancelable && e.target.closest("#stage") && !e.target.closest("#sheet ol, #strip")) e.preventDefault();
}, { passive: false });
for (const type of ["touchend", "touchcancel"]) document.addEventListener(type, e => {
    for (const t of e.changedTouches) {
        const from = touches.get(t.identifier);
        touches.delete(t.identifier);
        from?.tap?.classList.remove("press");
        if (!from || !e.cancelable || type === "touchcancel" || Math.hypot(t.clientX - from.x, t.clientY - from.y) > 12) continue;
        if (t.target.closest("a, input, textarea, select, label")) continue;
        e.preventDefault();
        from.tap?.click();
    }
}, { passive: false });
document.addEventListener("dblclick", e => { if (!e.target.closest("input, textarea")) e.preventDefault(); });
addEventListener("pointercancel", letGo);
addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
    const chip = { 1: 1, 5: 5, 2: 25 }[e.key];
    if (chip && myTurn()) { const c = mine().chips.find(c => c.v === chip); if (c) tapChip(c); return; }
    if (!canSpell()) return;
    if (e.key === "Backspace") { rack.pop(); rearranged(); }
    else if (e.key === "Escape") { rack = []; rearranged(); }
    else if (/^[a-z]$/i.test(e.key)) { const t = [...mine().hole, ...comm].find(t => t.letter === e.key.toUpperCase() && !rack.includes(t)); if (t) toggle(t); }
});
$("#sheet").addEventListener("click", e => { const b = e.target.closest("[data-w]"); if (b && canSpell()) spell(b.dataset.w); });
$("#clear").onclick = () => { rack = []; rearranged(); };

/* ---------- betting ---------- */
let sending = false;
function tapChip(c) {
    if (!myTurn() || called.has(c)) return;
    const chips = mine().chips, i = pile.indexOf(c);
    if (i >= 0) { pile.splice(i, 1); chips.push(c); }
    else { const top = chips.filter(k => k.v === c.v).pop(); chips.splice(chips.indexOf(top), 1); pile.push(top); }
    place();
}
// Tapping the empty spot of a size you've run out of breaks a bigger chip.
stage.addEventListener("pointerdown", e => {
    if (!myTurn() || e.target.closest(".pc,button")) return;
    const r = stage.getBoundingClientRect(), chips = mine().chips;
    [25, 5, 1].forEach((v, n) => {
        if (Math.hypot(e.clientX - r.left - L.stacks[n].x, e.clientY - r.top - L.stacks[n].y) > L.chip * .6 || chips.some(c => c.v === v)) return;
        const big = [...chips].sort((a, b) => a.v - b.v).find(c => c.v > v);
        if (big) { breakChip(chips, big); place(); }
    });
});
// Send something that changes the table, then fetch the result.
async function send(path, body) {
    if (sending) return false;
    sending = true; epoch++;
    place();
    let ok = false;
    try {
        const r = await api(path, body);
        ok = r.ok;
        if (!ok) note((await r.text()).trim() || "That didn't go through. Try again.");
    } catch { note("Couldn't reach the table. Check your connection and try again."); }
    epoch++;
    await poll();
    sending = false;
    place();
    return ok;
}
$("#go").onclick = async () => {
    if (myTurn()) {
        const put = sum(pile), total = mySeat().bet + put;
        if (put > st.toCall) return send("/holdem/action", { action: st.currentBet ? "raise" : "bet", amount: total });
        return send("/holdem/action", { action: st.toCall > 0 ? "call" : "check" });
    }
    if (lastCall()) { await jot(); return send("/holdem/done", {}); }
    if (!mySeat()?.chips) return send("/holdem/redeal", {});
    if (st.canStart) return send("/holdem/start", {});
};
$("#fold").onclick = () => { if (myTurn()) send("/holdem/action", { action: "fold" }); };

/* ---------- egg timer: the dial clicks toward the pointer once a second ---------- */
$("#egg svg").innerHTML = `<defs><radialGradient id="en" cx=".35" cy=".28"><stop offset="0" stop-color="#ff8a80"/><stop offset=".45" stop-color="#c9282f"/><stop offset="1" stop-color="#7c1016"/></radialGradient><radialGradient id="cr" cx=".4" cy=".3"><stop offset="0" stop-color="#fffdf3"/><stop offset="1" stop-color="#e2d3ac"/></radialGradient></defs>
<circle r="59" fill="#c7ced3"/><circle r="56" fill="url(#en)"/><g class="dial"><circle r="48" fill="url(#cr)" stroke="#8d7a4e"/>${Array.from({ length: 60 }, (_, i) => `<path d="M0-47V${i % 5 ? -43 : -40}" stroke="#2a1d16" stroke-width="${i % 5 ? .8 : 1.8}" transform="rotate(${i * 6})"/>`).join("")}${[0, 10, 20, 30, 40, 50].map(n => `<text y="-29" text-anchor="middle" font-size="11" font-weight="700" fill="${n ? "#2a1d16" : "#c0202a"}" transform="rotate(${n * 6})">${n}</text>`).join("")}
<circle r="24" fill="url(#en)" stroke="#6a0d12"/>${Array.from({ length: 16 }, (_, i) => `<path d="M0-23.5V-20" stroke="#5f0b10" stroke-width="1.6" transform="rotate(${i * 22.5})"/>`).join("")}</g><path d="M-6-60H6L0-46Z" fill="#fff" stroke="#3a3f43" stroke-width="1.2"/>`;
let deadline = 0, ticked = -1;
setInterval(() => {
    const egg = $("#egg"), on = myTurn() || lastCall(), ms = deadline - performance.now(), left = Math.max(0, Math.ceil(ms / 1000));
    egg.classList.toggle("hurry", on && left <= 5);
    if (on && ms < 1500 && lastCall()) jot(); // don't lose a word finished at the buzzer
    if (!on) { if (ticked >= 0) egg.querySelector("b").textContent = ""; ticked = -1; return; }
    if (left === ticked) return;
    egg.classList.toggle("wind", ticked < 0);
    if (ticked >= 0) blip(left % 2 ? 1500 : 1250, .025, left <= 10 ? .12 : .035, "square");
    ticked = left;
    egg.querySelector(".dial").style.transform = `rotate(${-left * 6}deg)`;
    egg.querySelector("b").textContent = left;
    if (!left) { blip(2100, 1.2, .16); blip(3150, .9, .07); }
}, 100);

/* ---------- server ---------- */
let playerId = store.get("dmj-player-id");
if (!playerId) {
    playerId = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random()).replace(/\W/g, "").slice(0, 16);
    store.set("dmj-player-id", playerId);
}
let playerName = store.get("dmj-holdem-name");
function api(path, body, cache = "default") {
    return fetch(API_BASE + path, { cache, method: body ? "POST" : "GET", headers: { "X-Player-ID": playerId, ...(body && { "Content-Type": "application/json" }) }, body: body && JSON.stringify(body) });
}
let epoch = 0, polling = null, offline = false;
async function join() { await api("/holdem/join", { name: playerName }); }
function poll() { return polling ||= fetchState().finally(() => { polling = null; }); }
async function fetchState() {
    for (;;) {
        const asked = epoch;
        try {
            const r = await api("/holdem/state");
            if (!r.ok) throw new Error(r.status);
            const next = await r.json();
            if (asked !== epoch) continue; // we acted meanwhile, so this is out of date
            if (offline) { offline = false; $("#note").hidden = true; }
            sync(next);
            if (!next.joined) await join(); // dropped for being away: sit back down
        } catch (e) {
            if (e instanceof TypeError || /^\d+$/.test(e.message)) { offline = true; note("Lost the table. Reconnecting.", true); }
            else console.error(e);
        }
        return;
    }
}
let noteTimer = 0;
function note(text, stay) {
    clearTimeout(noteTimer);
    $("#note").textContent = text; $("#note").hidden = false;
    if (!stay) noteTimer = setTimeout(() => { $("#note").hidden = true; }, 4000);
}

/* ---------- dialogs and top bar ---------- */
for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => b.closest("dialog").close();
$("#menu-open").onclick = () => { $("#menu-msg").textContent = ""; $("#menu").showModal(); $("#menu").scrollTop = 0; };
$("#mute").setAttribute("aria-pressed", muted);
$("#mute").onclick = () => { muted = !muted; store.set("dmj-holdem-muted", muted ? "1" : ""); $("#mute").setAttribute("aria-pressed", muted); };
$("#redeal").onclick = async () => {
    const r = await api("/holdem/redeal", {}).catch(() => null);
    $("#menu-msg").textContent = r?.ok ? "You have fresh chips." : r?.status === 409 ? "Finish this hand first." : "That didn't go through. Try again.";
    epoch++; poll();
};
$("#check").onclick = () => { hidCheck = st.handSeq; paint(); };
$("#seats").addEventListener("click", e => {
    const drop = e.target.closest("[data-drop]");
    if (drop) send("/holdem/removecpu", { seat: +drop.dataset.drop });
    else if (e.target.closest("[data-add]")) $("#add-dialog").showModal();
});
$("#add-dialog").addEventListener("click", e => {
    const b = e.target.closest("[data-diff]");
    if (b) { $("#add-dialog").close(); send("/holdem/addcpu", { difficulty: b.dataset.diff }); }
});
const nameDialog = $("#name-dialog");
function askName(renaming) {
    return new Promise(done => {
        $("#name-title").textContent = renaming ? "Change your name" : "Take a seat";
        nameDialog.querySelector("[type=submit]").textContent = renaming ? "Save name" : "Sit down";
        $("#name-cancel").hidden = !renaming;
        $("#name-error").textContent = "";
        $("#name-input").value = playerName;
        nameDialog.oncancel = e => { if (!renaming) e.preventDefault(); };
        $("#name-cancel").onclick = () => nameDialog.close();
        nameDialog.onclose = done;
        nameDialog.querySelector("form").onsubmit = async e => {
            e.preventDefault();
            const name = $("#name-input").value.trim();
            if (!name) { $("#name-error").textContent = "Type a name first."; return; }
            if (renaming) {
                const r = await api("/holdem/rename", { name }).catch(() => null);
                if (!r?.ok) { $("#name-error").textContent = "Couldn't change your name. Try again."; return; }
            }
            playerName = name;
            store.set("dmj-holdem-name", name);
            nameDialog.close();
        };
        nameDialog.showModal();
        $("#name-input").select();
    });
}
$("#rename").onclick = async () => { $("#menu").close(); await askName(true); poll(); };
$("#admin-link").hidden = !store.get("dmj-auth-token"); // the server still checks

/* ---------- start ---------- */
async function loadWords() {
    // An earlier visit may have cached old letter values for a day, so skip the cache.
    const [w, l] = await Promise.all([api("/holdem/words"), api("/holdem/letters", null, "no-store")]);
    for (const s of await l.json()) {
        points[s.letter] = s.points;
        $("#letters").insertAdjacentHTML("beforeend", `<li><b>${esc(s.letter)}</b>${+s.points} <span>(${+s.count})</span></li>`);
    }
    words = new Set((await w.text()).split(/\s+/).filter(Boolean));
}
new ResizeObserver(layout).observe(stage);
layout();
requestAnimationFrame(frame);
if (!playerName) await askName(false);
const retry = async f => { for (;;) try { return await f(); } catch { note("Can't reach the table. Trying again.", true); await new Promise(r => setTimeout(r, 2000)); } };
await Promise.all([retry(join), retry(loadWords)]);
$("#note").hidden = true;
poll();
setInterval(poll, 1000);
