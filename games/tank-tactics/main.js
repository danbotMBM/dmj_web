// Tank Tactics: home screen, tank workshop, battles and replays.

import { createMatch, step, startRound, bulletsOut, minesOut, shellsReady, angleDiff, T, TPS, MAPS, SIM_VERSION } from "./sim.js";
import { AI_LIMITS } from "./ai.js";
import { makeAI, isSpec, validateSpec } from "./temperament.js";
import { SPECS } from "./specs.js";
import { PRESETS, validate, readable, readableSetup } from "./tactics.js";
import { Renderer } from "./render.js";
import { api, PLAYER_ID } from "./api.js";
import { setPlayerId, bindRevealButton, copyPlayerLink } from "/utils.js";
import { Dial } from "./dial.js";
import { DebugPanel, drawOverlay } from "./debug.js";

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const DEV = new URLSearchParams(location.search).has("dev");
// ?debug: draw what the AI tanks intend and show their compiled tactics live.
const DEBUG = new URLSearchParams(location.search).has("debug");
const LS_DRAFT = "tt.draft.v2", LS_PENDING = "tt.pending.v1";

let me = null;          // GET /me: name, streak, record, active tank
let opts = null;        // GET /options: name words, tags, word limit

const tagsHtml = (tags) => `<span class="tt-tags">${(tags || []).map((t) => `<span class="tt-tag">${esc(t)}</span>`).join("")}</span>`;
const recordText = (r) => {
  const n = r.w + r.l + r.d;
  return n ? `${r.w}W ${r.l}L${r.d ? ` ${r.d}D` : ""} · ${Math.round((100 * r.w) / n)}% wins` : "No battles yet";
};
// A tank's stats lead with defense (how it does when challenged); offense
// (battles its owner sent it into) is a small second line.
const tankStats = (t) => {
  const d = t.defense, o = t.offense, dn = d.w + d.l + d.d, on = o.w + o.l + o.d;
  return `<p class="tt-def"><b>Defense</b> ${dn ? recordText(d) : "not challenged yet"}</p>` +
    (on ? `<p class="tt-small tt-dim">Offense ${recordText(o)}</p>` : "");
};
const pips = (n, goal) => Array.from({ length: goal }, (_, i) => `<i class="${i < n ? "tt-on" : ""}"></i>`).join("");

// ================================================================ home

async function refreshMe() {
  try {
    me = await api("/me");
    $("home-offline").hidden = true;
  } catch (e) {
    $("home-offline").hidden = false;
    $("home-offline").textContent = e.message;
  }
  renderHome();
}

function renderHome() {
  $("home-player").textContent = me ? me.name : "…";
  const body = $("home-active-body");
  if (!me) { body.innerHTML = `<p class="tt-dim">Can't load your tank right now.</p>`; return; }
  const t = me.active;
  body.innerHTML = t
    ? `<p class="tt-tank-name">${esc(t.name)}</p>${tagsHtml(t.tags)}${tankStats(t)}`
    : `<p class="tt-tank-name tt-dim">No tank yet</p><p class="tt-small">Design one to send it into battle, or drive yourself.</p>`;
  $("home-pips").innerHTML = pips(me.streak, me.streakGoal);
  $("home-streak-text").textContent =
    `${me.streak} of ${me.streakGoal} in a row · best ${me.bestStreak}${me.runsWon ? ` · ${me.runsWon} run${me.runsWon > 1 ? "s" : ""} won` : ""}`;
}

// ================================================================ sheets

let openSheet = null;
function showSheet(id) {
  if (openSheet) openSheet.hidden = true;
  openSheet = $(id);
  openSheet.hidden = false;
  document.body.classList.add("tt-noscroll");
}
function closeSheet() {
  if (!openSheet) return;
  openSheet.hidden = true;
  openSheet = null;
  document.body.classList.remove("tt-noscroll");
}
for (const s of document.querySelectorAll(".tt-sheet")) {
  s.addEventListener("click", (e) => { if (e.target === s || e.target.closest("[data-close]")) closeSheet(); });
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && openSheet && !document.activeElement?.classList.contains("tt-dial-input")) closeSheet(); });

// ================================================================ naming

// Two dials, a preview and a button. onSet(first, second) does the work.
function makeNamer(root, { button = "Set my tactics", onSet, extra }) {
  root.innerHTML = `
    <p class="tt-name-preview" aria-live="polite"></p>
    <div class="tt-dials"><div></div><div></div></div>
    <div class="tt-namer-actions">
      ${extra ? `<button type="button" class="tt-link" data-extra>${esc(extra.label)}</button>` : ""}
      <button type="button" class="tt-pill" data-shuffle>Shuffle</button>
      <button type="button" class="tt-go tt-go-big" data-set>${esc(button)}</button>
    </div>
    <p class="tt-small tt-namer-msg"></p>`;
  const preview = root.querySelector(".tt-name-preview");
  const [a, b] = root.querySelectorAll(".tt-dials > div");
  const update = () => { preview.textContent = `${d1.value} ${d2.value}`; };
  const d1 = new Dial(a, opts.first, { label: "First word", onChange: update });
  const d2 = new Dial(b, opts.second, { label: "Second word", onChange: update });
  const setBtn = root.querySelector("[data-set]"), msg = root.querySelector(".tt-namer-msg");
  root.querySelector("[data-shuffle]").onclick = () => { d1.spin(); d2.spin(); };
  if (extra) root.querySelector("[data-extra]").onclick = extra.onClick;
  setBtn.onclick = async () => {
    setBtn.disabled = true;
    msg.textContent = "";
    try { await onSet(d1.value, d2.value); } catch (e) { msg.textContent = e.message; } finally { setBtn.disabled = false; }
  };
  requestAnimationFrame(() => { d1.spin(); d2.spin(); });
  return { d1, d2 };
}

// ================================================================ workshop

const chat = $("chat-log"), input = $("chat-input"), send = $("chat-send");
let building = false, greeted = false;
const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);

function say(html, who = "bot") {
  const el = document.createElement("div");
  el.className = `tt-msg tt-msg-${who}`;
  el.innerHTML = html;
  chat.appendChild(el);
  chat.scrollTop = chat.scrollHeight;
  return el;
}

function updateComposer() {
  const n = words(input.value), max = opts?.maxWords ?? 1000;
  $("chat-count").textContent = `${n} / ${max} words`;
  $("chat-count").classList.toggle("tt-over", n > max);
  send.disabled = building || !opts || n === 0 || n > max;
  localStorage.setItem(LS_DRAFT, input.value);
}

function openWorkshop() {
  showSheet("scr-design");
  if (!opts) { say("The workshop is offline right now, so new tanks can't be built. Try again later."); return; }
  if (!greeted) {
    greeted = true;
    say(`Hi! I'm your crew chief. <b>Tell me how your tank should fight</b>: when to attack, when to hide, how to use its shells and mines. Plain English, up to ${opts.maxWords} words.`);
    if (me?.active) say(`This builds a new tank. <b>${esc(me.active.name)}</b> stays in My tanks.`);
    const pending = JSON.parse(localStorage.getItem(LS_PENDING) || "null");
    if (pending) showBuilt(pending, true);
  }
  setTimeout(() => input.focus({ preventScroll: true }), 50);
}

async function build(e) {
  e.preventDefault();
  if (send.disabled) return;
  const text = input.value.trim();
  building = true;
  updateComposer();
  $("namer").hidden = true;
  say(esc(text).replace(/\n/g, "<br>"), "me");
  const wait = say(`<span class="tt-dots"><i></i><i></i><i></i></span> Building your tank… <span class="tt-dim" data-s>0 s</span>`);
  const t0 = Date.now();
  const timer = setInterval(() => { wait.querySelector("[data-s]").textContent = `${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
  try {
    const r = await api("/build", { method: "POST", body: { instructions: text } });
    if (!validate(r.tactics).tactics) throw new Error("Your tank came back broken. Try building it again.");
    wait.remove();
    const pending = { id: r.id, tags: r.tags };
    localStorage.setItem(LS_PENDING, JSON.stringify(pending));
    input.value = "";
    showBuilt(pending, false);
  } catch (err) {
    wait.remove();
    say(`<span class="tt-bad">${esc(err.message)}</span>`);
  } finally {
    clearInterval(timer);
    building = false;
    updateComposer();
  }
}

function showBuilt(pending, resumed) {
  say(`${resumed ? "Your last tank is still waiting for a name. " : "Done! "}Here's how your tank plays:<div class="tt-big-tags">${pending.tags.map((t) => `<span class="tt-tag">${esc(t)}</span>`).join("")}</div>Now give it a name. Not what you wanted? Describe it again and I'll rebuild.`);
  const box = $("namer");
  box.hidden = false;
  $("composer").hidden = true;
  makeNamer(box, {
    extra: { label: "Describe it again", onClick: () => { box.hidden = true; $("composer").hidden = false; input.focus(); } },
    onSet: async (first, second) => {
      me = await api(`/tanks/${pending.id}/activate`, { method: "POST", body: { first, second } });
      localStorage.removeItem(LS_PENDING);
      box.hidden = true;
      $("composer").hidden = false;
      say(`<b>${esc(me.active.name)}</b> is now your active tank. Other players will meet it in battle.<div class="tt-msg-actions"><button type="button" class="tt-go" data-close>Back to base</button></div>`);
      renderHome();
    },
  });
  requestAnimationFrame(() => box.scrollIntoView({ block: "nearest", behavior: "smooth" }));
}

input.value = localStorage.getItem(LS_DRAFT) || "";
input.addEventListener("input", updateComposer);
input.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) build(e); });
$("composer").addEventListener("submit", build);

// ================================================================ my tanks

async function openTanks() {
  showSheet("scr-tanks");
  const list = $("tanks-list");
  list.innerHTML = `<p class="tt-dim">Loading…</p>`;
  try {
    const { tanks } = await api("/tanks");
    if (!tanks.length) { list.innerHTML = `<p class="tt-dim">No tanks yet. Design one in the workshop.</p>`; return; }
    list.innerHTML = tanks.map((t) => `
      <div class="tt-row-card${t.active ? " tt-row-active" : ""}">
        <div>
          <p class="tt-tank-name">${t.first ? esc(t.name) : '<span class="tt-dim">Unnamed tank</span>'}</p>
          ${tagsHtml(t.tags)}
          ${tankStats(t)}
          <p class="tt-small tt-dim">Built ${new Date(t.created).toLocaleDateString()}</p>
        </div>
        ${t.active ? '<span class="tt-badge">Active</span>'
          : t.first ? `<button type="button" class="tt-pill" data-use="${t.id}">Use</button>`
          : `<button type="button" class="tt-pill" data-name="${t.id}">Name it</button>`}
      </div>`).join("");
    list.onclick = async (e) => {
      const use = e.target.closest("[data-use]"), name = e.target.closest("[data-name]");
      if (use) {
        use.disabled = true;
        try { me = await api(`/tanks/${use.dataset.use}/activate`, { method: "POST", body: {} }); renderHome(); openTanks(); }
        catch (err) { use.disabled = false; alertIn(list, err.message); }
      }
      if (name) nameTank(+name.dataset.name);
    };
  } catch (e) { list.innerHTML = `<p class="tt-bad">${esc(e.message)}</p>`; }
}

function nameTank(id) {
  showSheet("scr-name");
  makeNamer($("namer2"), {
    onSet: async (first, second) => {
      me = await api(`/tanks/${id}/activate`, { method: "POST", body: { first, second } });
      const p = JSON.parse(localStorage.getItem(LS_PENDING) || "null");
      if (p?.id === id) localStorage.removeItem(LS_PENDING);
      renderHome();
      openTanks();
    },
  });
}

function alertIn(el, msg) { const p = document.createElement("p"); p.className = "tt-bad tt-small"; p.textContent = msg; el.prepend(p); }

// ================================================================ past battles

async function openGames() {
  showSheet("scr-games");
  const list = $("games-list");
  list.innerHTML = `<p class="tt-dim">Loading…</p>`;
  try {
    const { games } = await api("/games");
    if (!games.length) { list.innerHTML = `<p class="tt-dim">No battles yet. Hit Battle!</p>`; return; }
    list.innerHTML = games.map((g) => `
      <div class="tt-row-card">
        <span class="tt-result tt-result-${g.result}">${{ win: "Win", loss: "Loss", draw: "Draw" }[g.result]}</span>
        <div>
          <p><b>vs ${esc(g.oppName)}</b> <span class="tt-small tt-dim">on ${esc(MAPS[g.map]?.name || g.map)}</span></p>
          <p class="tt-small tt-dim">${g.mode === "pilot" ? "You drove" : `Your tank ${esc(g.myName)} fought`} · ${when(g.created)}</p>
        </div>
        <button type="button" class="tt-pill" data-watch="${g.id}">Watch</button>
      </div>`).join("");
    list.onclick = (e) => { const w = e.target.closest("[data-watch]"); if (w) watchReplay(+w.dataset.watch); };
  } catch (e) { list.innerHTML = `<p class="tt-bad">${esc(e.message)}</p>`; }
}

// ================================================================ leaderboard

let boardTimer = 0, boardSeq = 0;
function openBoard() {
  showSheet("scr-board");
  loadBoard();
}
async function loadBoard() {
  const list = $("board-list"), q = $("board-q").value.trim(), seq = ++boardSeq;
  if (!list.children.length) list.innerHTML = `<p class="tt-dim">Loading…</p>`;
  try {
    const { tanks } = await api(`/leaderboard${q ? `?q=${encodeURIComponent(q)}` : ""}`);
    if (seq !== boardSeq) return;
    if (!tanks.length) { list.innerHTML = `<p class="tt-dim">${q ? `No players called “${esc(q)}”.` : "No tanks yet. Design one!"}</p>`; return; }
    list.innerHTML = tanks.map((t) => {
      const d = t.defense, n = d.w + d.l + d.d;
      return `
      <div class="tt-row-card${t.mine ? " tt-row-active" : ""}">
        <span class="tt-rank">${t.rank}</span>
        <div>
          <p><b>${esc(t.tank)}</b> <span class="tt-small tt-dim">${esc(t.player)}${t.mine ? " (you)" : ""}</span></p>
          ${tagsHtml(t.tags)}
        </div>
        <div class="tt-board-rec">
          <b>${n ? `${Math.round(t.rate * 100)}%` : "–"}</b>
          <span class="tt-small tt-dim">${n ? `${d.w}W ${d.l}L${d.d ? ` ${d.d}D` : ""}` : "untested"}</span>
        </div>
        ${t.mine ? "" : `<button type="button" class="tt-pill tt-challenge" data-challenge="${esc(t.opp)}" title="Challenge ${esc(t.tank)}">Challenge</button>`}
      </div>`;
    }).join("");
  } catch (e) { if (seq === boardSeq) list.innerHTML = `<p class="tt-bad">${esc(e.message)}</p>`; }
}
$("board-list").addEventListener("click", (e) => {
  const b = e.target.closest("[data-challenge]");
  if (b) startBattle(b.dataset.challenge);
});
$("board-q").addEventListener("input", () => { clearTimeout(boardTimer); boardTimer = setTimeout(loadBoard, 250); });

function when(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

// ================================================================ settings

function openSettings() {
  showSheet("scr-settings");
  $("name-input").value = me?.name || "";
  $("name-msg").textContent = "";
  setPlayerId($("pid"), PLAYER_ID);
  $("pid-input").value = "";
  $("pid-msg").textContent = "";
  $("settings-record").textContent = me ? `${recordText(me.record)} · best streak ${me.bestStreak} · runs won ${me.runsWon}` : "";
  $("dev-rules").hidden = !(DEV && me?.active);
  if (DEV && me?.active) {
    const t = validate(me.active.tactics).tactics;
    $("dev-rules-list").innerHTML = t ? [...readableSetup(t), ...readable(t)].map((l) => `<li>${esc(l)}</li>`).join("") : "";
  }
}
$("name-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    me = await api("/me", { method: "POST", body: { name: $("name-input").value } });
    $("name-input").value = me.name;
    $("name-msg").textContent = "Saved.";
    try { localStorage.setItem("dmj-trivia-name", me.name); } catch { /* storage blocked */ }
    renderHome();
  } catch (err) { $("name-msg").textContent = err.message; }
});

// ================================================================ battle screen

const renderer = new Renderer($("tt-arena"));
const card = $("battle-card"), banner = $("tt-banner");
const game = {
  phase: "idle", // idle | matching | versus | ready | play | between | done | result
  mode: null,    // pilot | tactics | replay
  s: null, ais: [null, null], log: [], replay: null, wait: 0,
  opp: null, names: ["", ""], speed: 1, paused: false, leaveArmed: 0,
};

async function enterBattleScreen() {
  closeSheet();
  $("scr-battle").hidden = false;
  document.body.classList.add("tt-noscroll");
  const el = $("scr-battle");
  try { if (el.requestFullscreen && !document.fullscreenElement) await el.requestFullscreen({ navigationUI: "hide" }); } catch {}
  try { await screen.orientation?.lock?.("landscape"); } catch {}
}

function leaveBattleScreen() {
  game.phase = "idle";
  game.s = null;
  $("scr-battle").hidden = true;
  card.hidden = true;
  banner.hidden = true;
  document.body.classList.remove("tt-noscroll");
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  refreshMe();
}

function showCard(html) {
  card.innerHTML = `<div class="tt-card-pop">${html}</div>`;
  card.hidden = false;
}

// A battle against a random opponent, or a challenge against one picked from
// the leaderboard (`challenge` is its t:<id>; challenges skip the streak).
async function startBattle(challenge) {
  await enterBattleScreen();
  findOpponent(typeof challenge === "string" ? challenge : null);
}

async function findOpponent(challenge = null) {
  game.wanted = challenge;
  game.phase = "matching";
  game.s = null;
  clearBar();
  showCard(`<div class="tt-spinner"></div><p class="tt-card-title">${challenge ? "Getting their tank ready…" : "Finding an opponent…"}</p>`);
  try {
    const q = challenge ? `?opp=${encodeURIComponent(challenge)}` : game.opp ? `?not=${encodeURIComponent(game.opp.opp)}` : "";
    const o = await api(`/opponent${q}`);
    // House tanks are temperament specs; player builds are still rule lists until the compiler moves over.
    o.t = o.preset ? SPECS[o.preset] : validate(o.tactics).tactics;
    if (!o.t) throw new Error("That opponent's tank is broken. Try again.");
    game.opp = o;
    showVersus();
  } catch (e) {
    showCard(`<p class="tt-card-title">Couldn't find an opponent</p><p>${esc(e.message)}</p>
      <div class="tt-card-actions"><button type="button" class="tt-go" data-act="again">Try again</button><button type="button" class="tt-link" data-act="home">Back to base</button></div>`);
  }
}

function showVersus() {
  game.phase = "versus";
  const o = game.opp, mine = me?.active;
  const rate = o.winRate < 0 ? "New challenger" : `Defense: ${recordText(o.defense)}`;
  showCard(`
    ${o.challenge
      ? `<p class="tt-kicker">Challenge</p><p class="tt-small tt-dim">Counts for both tanks' records, not your streak.</p>`
      : `<p class="tt-kicker">Battle ${(me?.streak ?? 0) + 1} of ${me?.streakGoal ?? 5}</p>
    <div class="tt-pips tt-pips-small">${pips(me?.streak ?? 0, me?.streakGoal ?? 5)}</div>`}
    <div class="tt-vs">
      <div class="tt-vs-side tt-vs-me">
        <p class="tt-small">${esc(me?.name || "You")}</p>
        <p class="tt-tank-name">${mine ? esc(mine.name) : "No tank yet"}</p>
        ${mine ? tagsHtml(mine.tags) : ""}
      </div>
      <div class="tt-vs-badge">VS</div>
      <div class="tt-vs-side tt-vs-them">
        <p class="tt-small">${o.preset ? "House tank" : esc(o.owner || "Another player")}</p>
        <p class="tt-tank-name">${esc(o.name)}</p>
        ${tagsHtml(o.tags)}
        <p class="tt-small">${rate}</p>
      </div>
    </div>
    <p class="tt-small tt-dim">Arena: ${esc(MAPS[o.map].name)}. ${esc(MAPS[o.map].blurb)}</p>
    <div class="tt-card-actions">
      <button type="button" class="tt-go tt-go-blue" data-act="pilot">Drive it yourself</button>
      <button type="button" class="tt-go" data-act="tactics" ${mine ? "" : "disabled"}>${mine ? `Send ${esc(mine.name)}` : "Design a tank to send it"}</button>
    </div>
    <button type="button" class="tt-link" data-act="home">Back to base</button>`);
}

card.addEventListener("click", (e) => {
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (!act) return;
  if (act === "pilot" || act === "tactics") beginMatch(act);
  else if (act === "again") findOpponent(game.wanted);
  else if (act === "rematch") findOpponent(game.opp.opp);
  else if (act === "next") findOpponent();
  else if (act === "home") leaveBattleScreen();
});

function beginMatch(mode) {
  const o = game.opp;
  game.mode = mode;
  game.s = createMatch(o.map, o.seed);
  game.log = [];
  game.replay = null;
  game.ais = [mode === "tactics" ? makeAI(me.active.tactics, 0, o.seed) : null, makeAI(o.t, 1, o.seed)];
  game.names = [mode === "tactics" ? me.active.name : (me?.name || "You"), o.name];
  const owner = o.preset ? "House tank" : (o.owner || "");
  $("bar-opp-rate").textContent = [owner, o.winRate < 0 ? "new" : `${Math.round(o.winRate * 100)}% defense`].filter(Boolean).join(" · ");
  startPlaying();
}

function startPlaying() {
  card.hidden = true;
  game.paused = false;
  game.speed = 1;
  const pilot = game.mode === "pilot";
  $("scr-battle").classList.toggle("tt-pilot", pilot && human.device === "mobile");
  $("scr-battle").classList.toggle("tt-aiming", pilot);
  $("replay-bar").hidden = game.mode !== "replay";
  $("replay-pause").textContent = "Pause";
  $("replay-speed").textContent = "1×";
  $("bar-me-name").textContent = game.names[0];
  $("bar-opp-name").textContent = game.names[1];
  if (DEBUG) {
    for (const ai of game.ais) if (ai) ai.debug = true;
    dbg.attach(game.ais, game.names);
    dbg.setPaused(false);
    dbg.setSpeed(1);
  }
  requestAnimationFrame(() => { renderer.resize(game.s.map); renderer.newRound(); });
  ready();
}

function ready() {
  game.phase = "ready";
  game.wait = 60;
  showBanner(`Round ${game.s.round}`, game.mode === "replay" ? "Replay" : "Get ready!");
}

function showBanner(title, sub) {
  banner.hidden = false;
  banner.innerHTML = `<strong>${esc(title)}</strong>${sub ? `<span>${esc(sub)}</span>` : ""}`;
}

function roundText(r) {
  if (r === "draw") return "Draw";
  return r === 0 ? `${game.names[0]} wins` : `${game.names[1]} wins`;
}

function tick() {
  const s = game.s;
  if (game.phase === "ready") {
    if (--game.wait <= 0) { game.phase = "play"; banner.hidden = true; }
    return;
  }
  if (game.phase === "between") {
    if (--game.wait <= 0) {
      if (s.over) return finish();
      startRound(s);
      renderer.newRound();
      ready();
    }
    return;
  }
  if (game.phase !== "play") return;
  let in0;
  if (game.mode === "pilot") {
    in0 = human.sample(s);
    game.log.push([in0.mx, in0.my, in0.aim, in0.fire ? 1 : 0, in0.mine ? 1 : 0]);
  } else if (game.replay?.inputs) {
    const e = game.replay.inputs[game.replay.i++] || [0, 0, 0, 0, 0];
    in0 = { mx: e[0], my: e[1], aim: e[2], fire: !!e[3], mine: !!e[4] };
  } else {
    in0 = game.ais[0].input(s);
  }
  step(s, [in0, game.ais[1].input(s)]);
  renderer.events(s);
  if (s.roundOver) {
    game.phase = "between";
    game.wait = 110;
    const r = s.roundResult;
    const how = r === "draw" && s.tick >= T.roundTicks ? "Time's up" : "Both destroyed";
    showBanner(r === "draw" ? how : roundText(r), `${s.wins[0]} – ${s.wins[1]}`);
  }
}

async function finish() {
  const s = game.s;
  game.phase = "done";
  banner.hidden = true;
  const r = s.matchResult;
  if (game.mode === "replay") {
    showCard(`<p class="tt-card-title">${r === "draw" ? "Draw" : `${esc(game.names[r])} won`}</p><p>${s.wins[0]} – ${s.wins[1]}</p>
      <div class="tt-card-actions"><button type="button" class="tt-go" data-act="home">Close replay</button></div>`);
    return;
  }
  await report(r === 0 ? "win" : r === 1 ? "loss" : "draw");
}

// Send the result; then the result card with the streak.
async function report(result, forfeit = false) {
  const s = game.s;
  game.phase = "result";
  game.leaveArmed = 0;
  $("btn-leave").textContent = "Leave";
  const before = me?.streak ?? 0;
  const title = { win: "Victory!", loss: forfeit ? "Forfeit" : "Defeat", draw: "Draw" }[result];
  showCard(`<p class="tt-card-title tt-result-${result}">${title}</p><p>${s.wins[0]} – ${s.wins[1]}</p><p class="tt-dim tt-small">Saving…</p>`);
  let saved = null, err = "";
  try {
    saved = await api("/games", {
      method: "POST",
      body: {
        opp: game.opp.opp, mode: game.mode, map: game.opp.map, seed: game.opp.seed, simVersion: SIM_VERSION,
        result, rounds: s.results.map(String), inputs: game.mode === "pilot" ? game.log : undefined, device: human.device,
        challenge: !!game.opp.challenge,
      },
    });
    me = saved.me;
  } catch (e) { err = e.message; }
  const goal = me?.streakGoal ?? 5;
  let streakLine;
  if (!saved) streakLine = `<p class="tt-bad tt-small">This battle wasn't saved: ${esc(err)}</p>`;
  else if (game.opp.challenge) streakLine = `<p class="tt-small tt-dim">Challenges don't count toward your streak (${me.streak} of ${goal}).</p>`;
  else if (saved.runComplete) streakLine = `<p class="tt-run">Run complete! ${goal} wins in a row.</p><div class="tt-pips tt-pips-small tt-pips-done">${pips(goal, goal)}</div>`;
  else if (result === "loss" && before > 0) streakLine = `<p>Streak reset. You'd won ${before} in a row.</p><div class="tt-pips tt-pips-small">${pips(0, goal)}</div>`;
  else streakLine = `<p>${me.streak} of ${goal} in a row</p><div class="tt-pips tt-pips-small">${pips(me.streak, goal)}</div>`;
  showCard(`<p class="tt-card-title tt-result-${result}">${title}</p>
    <p>${esc(game.names[0])} ${s.wins[0]} – ${s.wins[1]} ${esc(game.names[1])}</p>
    ${streakLine}
    <div class="tt-card-actions">${game.opp.challenge
      ? `<button type="button" class="tt-go" data-act="rematch">Rematch</button><button type="button" class="tt-go tt-go-blue" data-act="next">Random battle</button>`
      : `<button type="button" class="tt-go" data-act="next">Next battle</button>`}<button type="button" class="tt-link" data-act="home">Back to base</button></div>`);
  if (saved?.runComplete) card.querySelector(".tt-card-pop").classList.add("tt-confetti");
}

// Leave: during a battle the first press arms it, the second forfeits.
$("btn-leave").addEventListener("click", () => {
  if (game.phase === "ready" || game.phase === "play" || game.phase === "between") {
    if (game.mode === "replay") return leaveBattleScreen();
    if (Date.now() - game.leaveArmed < 3000) { report("loss", true); return; }
    game.leaveArmed = Date.now();
    $("btn-leave").textContent = "Tap again to forfeit";
    setTimeout(() => { $("btn-leave").textContent = "Leave"; }, 3000);
    return;
  }
  if (game.phase === "result" || game.phase === "versus" || game.phase === "matching" || game.phase === "done") leaveBattleScreen();
});

// ================================================================ replays

async function watchReplay(id) {
  let g;
  try { g = await api(`/games/${id}`); } catch (e) { alertIn($("games-list"), e.message); return; }
  if (g.simVersion !== SIM_VERSION) { alertIn($("games-list"), "This battle was played on an older version of the game and can't be replayed."); return; }
  const oppP = g.oppTactics ?? SPECS[g.opp.replace(/^p:/, "")];
  const oppT = isSpec(oppP) ? oppP : validate(oppP).tactics;
  const myT = g.mode === "tactics" ? validate(g.myTactics).tactics : null;
  if (!oppT || (g.mode === "tactics" && !myT) || (g.mode === "pilot" && !g.inputs)) { alertIn($("games-list"), "This battle can't be replayed."); return; }
  await enterBattleScreen();
  game.mode = "replay";
  game.opp = { opp: g.opp, map: g.map, seed: g.seed };
  game.s = createMatch(g.map, g.seed);
  game.ais = [myT ? makeAI(myT, 0, g.seed) : null, makeAI(oppT, 1, g.seed)];
  game.replay = g.mode === "pilot" ? { inputs: g.inputs, i: 0 } : {};
  game.names = [g.myName, g.oppName];
  $("bar-opp-rate").textContent = "replay";
  startPlaying();
}
function setPaused(p) {
  game.paused = p;
  $("replay-pause").textContent = p ? "Play" : "Pause";
  if (DEBUG) dbg.setPaused(p);
}
function setSpeed(v) {
  game.speed = v;
  $("replay-speed").textContent = `${v}×`;
  if (DEBUG) dbg.setSpeed(v);
}
$("replay-pause").onclick = () => setPaused(!game.paused);
$("replay-speed").onclick = () => setSpeed(game.speed >= 4 ? 1 : game.speed * 2);

// ================================================================ HUD

function clearBar() {
  for (const id of ["bar-me-name", "bar-opp-name", "bar-me-wins", "bar-opp-wins", "bar-round", "bar-time", "bar-ammo", "bar-opp-rate"]) $(id).textContent = "";
  game.ammoHtml = "";
}

function hud() {
  const s = game.s;
  $("bar-round").textContent = `Round ${s.round}`;
  $("bar-me-wins").innerHTML = pips(s.wins[0], 2);
  $("bar-opp-wins").innerHTML = pips(s.wins[1], 2);
  const left = Math.max(0, Math.ceil((T.roundTicks - s.tick) / TPS));
  $("bar-time").textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  $("bar-time").classList.toggle("tt-hurry", left <= 10);
  // Your shells: ready ones full, spent ones refilling over the reload time,
  // ones still in the air empty. Then your mines.
  const me0 = s.tanks[0], flying = bulletsOut(s, 0);
  const refill = me0.reload.map((until) => 1 - Math.max(0, until - s.tick) / T.bulletReload).sort((x, y) => y - x);
  const rdy = Math.max(0, T.bulletCap - flying - refill.length);
  const m = T.mineCap - minesOut(s, 0);
  const html =
    "<i class='tt-shell'></i>".repeat(rdy) +
    refill.map((p) => `<i class='tt-shell tt-reload' style='--p:${p.toFixed(2)}'></i>`).join("") +
    "<i class='tt-shell tt-empty'></i>".repeat(Math.min(flying, T.bulletCap)) +
    `<span class='tt-ammo-gap'></span>` +
    "<i class='tt-minei'></i>".repeat(m) + "<i class='tt-minei tt-used'></i>".repeat(T.mineCap - m);
  if (html !== game.ammoHtml) $("bar-ammo").innerHTML = game.ammoHtml = html;
}

// ================================================================ human input

const human = {
  keys: new Set(), mouse: null, aim: 0, fireReq: false, mineReq: false, pending: 0,
  device: matchMedia("(pointer: coarse)").matches ? "mobile" : "pc",
  lstick: null, rstick: null,

  sample(s) {
    const t = s.tanks[0];
    let mx = 0, my = 0;
    if (this.lstick && this.lstick.mag > 14) {
      const o = Math.round(this.lstick.ang / (Math.PI / 4)) * (Math.PI / 4);
      mx = Math.round(Math.cos(o)); my = Math.round(Math.sin(o));
    } else {
      const k = this.keys;
      mx = (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0);
      my = (k.has("s") || k.has("arrowdown") ? 1 : 0) - (k.has("w") || k.has("arrowup") ? 1 : 0);
    }
    if (this.rstick && this.rstick.mag > 14) this.aim = this.rstick.ang;
    else if (this.mouse) this.aim = Math.atan2(this.mouse.y - t.y, this.mouse.x - t.x);
    const aim = Math.round(this.aim * 1e4) / 1e4; // exactly what gets logged

    // A shot waits (briefly) for the turret to swing round to where you aimed.
    if (this.fireReq) { this.pending = 20; this.fireReq = false; }
    let fire = false;
    if (this.pending > 0) {
      this.pending--;
      if (Math.abs(angleDiff(t.turret, aim)) < 0.05 || this.pending === 0) { fire = true; this.pending = 0; }
    }
    const mine = this.mineReq; this.mineReq = false;
    return { mx, my, aim, fire, mine };
  },
};

const piloting = () => game.mode === "pilot" && (game.phase === "play" || game.phase === "ready");
const GAME_KEYS = new Set(["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", " "]);
addEventListener("keydown", (e) => {
  if (!piloting()) return;
  const k = e.key.toLowerCase();
  if (GAME_KEYS.has(k)) e.preventDefault();
  if (k === " " && !e.repeat) human.mineReq = true;
  human.keys.add(k);
  human.device = "pc";
});
addEventListener("keyup", (e) => human.keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => human.keys.clear());

const cv = $("tt-arena"), touch = $("tt-touch"), mineBtn = $("tt-mine-btn");
cv.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  const r = cv.getBoundingClientRect();
  human.mouse = renderer.toWorld(e.clientX - r.left, e.clientY - r.top);
});
cv.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" || !piloting()) return;
  human.device = "pc";
  if (e.button === 0) human.fireReq = true;
  if (e.button === 2) human.mineReq = true;
});
cv.addEventListener("contextmenu", (e) => e.preventDefault());

// Touch: floating left stick moves, right stick aims, releasing fires,
// dragging back to the centre before release cancels.
function stickFrom(e, base) { const dx = e.clientX - base.x, dy = e.clientY - base.y; return { ...base, mag: Math.hypot(dx, dy), ang: Math.atan2(dy, dx), dx, dy }; }
function drawStick(el, st) {
  if (!st) { el.hidden = true; return; }
  el.hidden = false;
  const r = touch.getBoundingClientRect();
  el.style.left = st.x - r.left + "px";
  el.style.top = st.y - r.top + "px";
  const m = Math.min(st.mag, 50), k = st.mag ? m / st.mag : 0;
  el.firstElementChild.style.transform = `translate(${st.dx * k}px, ${st.dy * k}px)`;
  el.classList.toggle("tt-cancel", el.id === "tt-stick-r" && st.mag <= 14);
}
touch.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse" || e.target === mineBtn) return;
  e.preventDefault();
  human.device = "mobile";
  touch.setPointerCapture(e.pointerId);
  const r = touch.getBoundingClientRect();
  const base = { id: e.pointerId, x: e.clientX, y: e.clientY, mag: 0, ang: 0, dx: 0, dy: 0 };
  if (e.clientX - r.left < r.width / 2) { human.lstick = base; drawStick($("tt-stick-l"), base); }
  else { human.rstick = base; drawStick($("tt-stick-r"), base); }
});
touch.addEventListener("pointermove", (e) => {
  if (human.lstick?.id === e.pointerId) { human.lstick = stickFrom(e, human.lstick); drawStick($("tt-stick-l"), human.lstick); }
  if (human.rstick?.id === e.pointerId) { human.rstick = stickFrom(e, human.rstick); drawStick($("tt-stick-r"), human.rstick); }
});
function touchEnd(e) {
  if (human.lstick?.id === e.pointerId) { human.lstick = null; drawStick($("tt-stick-l"), null); }
  if (human.rstick?.id === e.pointerId) {
    if (human.rstick.mag > 14 && e.type === "pointerup") { human.aim = human.rstick.ang; human.fireReq = true; }
    human.rstick = null; drawStick($("tt-stick-r"), null);
  }
}
touch.addEventListener("pointerup", touchEnd);
touch.addEventListener("pointercancel", touchEnd);
mineBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); human.mineReq = true; human.device = "mobile"; });

// ================================================================ loop

let acc = 0, last = performance.now();
const DT = 1000 / TPS;
function frame(now) {
  acc += Math.min(now - last, 100) * (game.mode === "replay" || DEBUG ? (game.paused ? 0 : game.speed) : 1);
  last = now;
  while (acc >= DT) { if (game.s) tick(); acc -= DT; }
  if (game.s && game.phase !== "idle") {
    renderer.draw(game.s, {
      aimFor: game.mode === "pilot" && game.phase === "play" ? 0 : null, aimAt: human.aim,
      overlay: DEBUG ? (c) => drawOverlay(c, game.s, game.ais, dbg.layers) : null,
    });
    hud();
    if (DEBUG) dbg.update(game.s, game.paused);
  }
  requestAnimationFrame(frame);
}

// ================================================================ debug view

// Run until the AIs have made their next decision (or the round moves on).
function stepDecision() {
  if (!game.s) return;
  setPaused(true);
  for (let k = 0; k < 600; k++) {
    const was = game.phase;
    tick();
    if (!game.s || game.phase !== was) break;
    if (game.phase === "play" && (game.s.tick - 1) % AI_LIMITS.decisionEvery === 0) break; // step() just ran a decision tick
  }
}

const dbg = DEBUG ? new DebugPanel($("dbg-panel"), {
  onPause: () => setPaused(!game.paused),
  onStep: stepDecision,
  onSpeed: setSpeed,
}) : null;

if (DEBUG) {
  $("dbg-panel").hidden = false;
  $("scr-battle").classList.add("tt-debugging");
  $("btn-debug").hidden = false;
  addEventListener("keydown", (e) => {
    if (!game.s || game.phase === "idle" || e.target.closest?.("input, textarea, select")) return;
    if (e.key === "p" || e.key === "P") setPaused(!game.paused);
    else if (e.key === ".") stepDecision();
  });

  const pick = (selId, jsonId) => {
    const sel = $(selId);
    const opts = [`<option value="json">Paste JSON…</option>`];
    if (me?.active) opts.unshift(`<option value="active">My tank: ${esc(me.active.name)}</option>`);
    sel.innerHTML = opts.concat(
      Object.entries(SPECS).map(([k, t]) => `<option value="s:${k}">${esc(t.name)}</option>`),
      Object.entries(PRESETS).map(([k, t]) => `<option value="p:${k}">${esc(t.name || k)} (old rules)</option>`),
    ).join("");
    sel.onchange = () => { $(jsonId).hidden = sel.value !== "json"; };
  };
  const chosen = (selId, jsonId) => {
    const v = $(selId).value;
    if (v === "active") return { t: me.active.tactics, name: me.active.name };
    if (v.startsWith("s:")) return { t: SPECS[v.slice(2)], name: SPECS[v.slice(2)].name };
    if (v.startsWith("p:")) return { t: PRESETS[v.slice(2)], name: `${PRESETS[v.slice(2)].name || v.slice(2)} (old)` };
    const raw = JSON.parse($(jsonId).value); // throws on bad JSON
    const t = raw.tactics || raw;
    return { t, name: t.name || "Pasted" };
  };
  $("btn-debug").onclick = () => {
    showSheet("scr-debug");
    const keepB = $("dbg-blue").value, keepR = $("dbg-red").value;
    pick("dbg-blue", "dbg-blue-json");
    pick("dbg-red", "dbg-red-json");
    $("dbg-blue").value = keepB || (me?.active ? "active" : "s:clever_wolf");
    $("dbg-red").value = keepR || "s:rusher";
    $("dbg-blue").onchange(); $("dbg-red").onchange();
    if (!$("dbg-map").options.length) $("dbg-map").innerHTML = Object.entries(MAPS).map(([k, m]) => `<option value="${k}">${esc(m.name)}</option>`).join("");
    if (!$("dbg-seed").value) $("dbg-seed").value = String(Math.floor(Math.random() * 1e6));
    $("dbg-msg").textContent = "";
  };
  $("dbg-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    let a, b;
    try { a = chosen("dbg-blue", "dbg-blue-json"); b = chosen("dbg-red", "dbg-red-json"); }
    catch { $("dbg-msg").textContent = "That JSON doesn't parse."; return; }
    const check = (t) => (isSpec(t) ? { tactics: validateSpec(t).spec, errors: [] } : validate(t));
    const va = check(a.t), vb = check(b.t);
    if (!va.tactics || !vb.tactics) { $("dbg-msg").textContent = [...va.errors, ...vb.errors].join(" ") || "Those tactics don't validate."; return; }
    const map = $("dbg-map").value, seed = (+$("dbg-seed").value >>> 0) || 1;
    await enterBattleScreen();
    // Played like a replay of two tactics: same ending card, nothing reported.
    game.mode = "replay";
    game.opp = { opp: "debug", map, seed };
    game.s = createMatch(map, seed);
    game.ais = [makeAI(a.t, 0, seed), makeAI(b.t, 1, seed)];
    game.replay = {};
    game.names = [a.name, b.name];
    $("bar-opp-rate").textContent = `debug · seed ${seed}`;
    startPlaying();
  });
}
addEventListener("resize", () => { if (game.s) renderer.resize(game.s.map); });
document.addEventListener("fullscreenchange", () => { if (game.s) requestAnimationFrame(() => renderer.resize(game.s.map)); });

// ================================================================ wire up

$("btn-design").onclick = openWorkshop;
$("btn-tanks").onclick = openTanks;
$("btn-games").onclick = openGames;
$("btn-board").onclick = openBoard;
// One player ID for the whole site (shared with The Daily Board and Metro List).
bindRevealButton($("pid"), $("pid-reveal"));
$("pid-copy").onclick = async () => {
  try { await navigator.clipboard.writeText(PLAYER_ID); $("pid-msg").textContent = "Copied. Enter it on another device to play as yourself."; }
  catch { $("pid-msg").textContent = "Couldn't copy. Reveal the ID and copy it by hand."; }
};
$("pid-link").onclick = async () => {
  $("pid-msg").textContent = await copyPlayerLink(PLAYER_ID)
    ? "Sign-in link copied. Open it on another device to play as yourself."
    : "Couldn't copy. Your browser blocked the clipboard.";
};
$("pid-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const id = $("pid-input").value.trim();
  const msg = $("pid-msg");
  msg.className = "tt-small";
  if (!/^[A-Za-z0-9]{16}$/.test(id)) { msg.textContent = "An ID is exactly 16 letters and numbers."; msg.classList.add("tt-bad"); return; }
  if (id === PLAYER_ID) { msg.textContent = "That's already your ID."; return; }
  try {
    localStorage.setItem("dmj-player-id", id);
    localStorage.removeItem("dmj-trivia-name");
    localStorage.removeItem(LS_PENDING);
  } catch { msg.textContent = "This browser won't let the page save the ID."; msg.classList.add("tt-bad"); return; }
  location.reload();
});

$("btn-settings").onclick = openSettings;
$("home-player").onclick = openSettings;
$("btn-battle").onclick = startBattle;

(async () => {
  updateComposer();
  refreshMe();
  try { opts = await api("/options"); } catch { opts = null; }
  updateComposer();
})();
requestAnimationFrame(frame);
