// Tank Tactics — offline prototype: page controller, input, game loop.

import { createMatch, step, startRound, bulletsOut, minesOut, shellsReady, angleDiff, T, TPS, MAPS, SIM_VERSION } from "./sim.js";
import { TacticsAI } from "./ai.js";
import { PRESETS, PRESET_SOURCES, validate, readable, readableSetup } from "./tactics.js";
import { Renderer } from "./render.js";
import { API_BASE } from "/utils.js";

const $ = (id) => document.getElementById(id);
const els = {
  stage: $("tt-stage"), cv: $("tt-arena"), banner: $("tt-banner"),
  round: $("hud-round"), score: $("hud-score"), time: $("hud-time"), ammo: $("hud-ammo"),
  think: $("tt-think"), opp: $("tt-opp"), blue: $("tt-blue"), blueRow: $("tt-blue-row"),
  map: $("tt-map"), mapBlurb: $("tt-map-blurb"), fight: $("tt-fight"), watch: $("tt-watch"),
  editor: $("tt-editor"), preset: $("tt-preset"), check: $("tt-check"), notes: $("tt-notes"),
  readable: $("tt-readable"), showThink: $("tt-show-think"), record: $("tt-record"),
  verify: $("tt-verify"), exit: $("tt-exit"), touch: $("tt-touch"), mineBtn: $("tt-mine-btn"),
  source: $("tt-source"), dev: $("tt-dev"),
  words1: $("tt-words-1"), words2: $("tt-words-2"), namePreview: $("tt-name-preview"),
  instr: $("tt-instr"), wordCount: $("tt-wordcount"), build: $("tt-build"), buildStatus: $("tt-build-status"),
  myai: $("tt-myai"), myaiName: $("tt-myai-name"), myaiTags: $("tt-myai-tags"),
  stickL: $("tt-stick-l"), stickR: $("tt-stick-r"),
};

const renderer = new Renderer(els.cv);
const LS_MINE = "tt.mine.v1", LS_REC = "tt.record.v1", LS_AI = "tt.myai.v1", LS_DRAFT = "tt.draft.v1";
const params = new URLSearchParams(location.search);
// ?dev shows the raw rule editor. ?api= points the page at another backend, for
// local testing only: production hosts always use their own API.
const DEV = params.has("dev");
const API = (!/(^|\.)(danbotlab\.com|danielmarkjones\.com)$/.test(location.hostname) && params.get("api")) || API_BASE;

// ---------------------------------------------------------------- my tactics editor
let myTactics = null;

function loadEditor() {
  const saved = localStorage.getItem(LS_MINE);
  els.editor.value = saved || JSON.stringify(PRESETS.ambush, null, 2);
  checkEditor();
}

function checkEditor() {
  const { tactics, notes, errors, stats } = validate(els.editor.value);
  myTactics = tactics;
  els.notes.innerHTML = "";
  for (const e of errors) addNote(e, "err");
  for (const n of notes) addNote(n, "note");
  if (!errors.length && !notes.length) addNote("Valid. Saved in this browser.", "ok");
  if (tactics && stats.nodes) addNote(`Expressions: worst case ${stats.cost} of ${stats.budget} work units per decision.`, "ok");
  els.readable.innerHTML = "";
  if (tactics) {
    localStorage.setItem(LS_MINE, els.editor.value);
    for (const line of readableSetup(tactics)) {
      const li = document.createElement("li");
      li.className = "tt-setup";
      li.textContent = line;
      els.readable.appendChild(li);
    }
    for (const line of readable(tactics)) {
      const li = document.createElement("li");
      li.textContent = line;
      els.readable.appendChild(li);
    }
  }
  for (const sel of [els.opp, els.blue]) {
    const opt = sel.querySelector('option[value="mine"]');
    if (!opt) continue;
    opt.textContent = tactics ? `Rule editor: ${tactics.name}` : "Rule editor (fix errors first)";
    opt.disabled = !tactics;
  }
}

// What the player wrote, and what the compiler made of it.
function showSource(key) {
  const src = PRESET_SOURCES[key];
  els.source.hidden = !src;
  if (!src) return;
  els.source.innerHTML = `<p class="tt-src-label">Written as</p><blockquote>${esc(src.text)}</blockquote>` +
    `<p class="tt-src-label">Compiler notes</p><ul>${src.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`;
}

function addNote(text, kind) {
  const li = document.createElement("li");
  li.className = "tt-note-" + kind;
  li.textContent = text;
  els.notes.appendChild(li);
}

// ---------------------------------------------------------------- design your AI
// The player's AI: { name, tags, tactics (as compiled), first, second }.
// Its rules are never shown on the page.
let myAI = null, myAITactics = null, maxWords = 1000;
const draft = Object.assign({ first: "", second: "", instructions: "" }, JSON.parse(localStorage.getItem(LS_DRAFT) || "{}"));

function loadMyAI() {
  try { myAI = JSON.parse(localStorage.getItem(LS_AI) || "null"); } catch { myAI = null; }
  myAITactics = null;
  if (myAI) {
    const { tactics } = validate(myAI.tactics);
    if (tactics) { tactics.name = myAI.name; myAITactics = tactics; }
  }
  els.myai.hidden = !myAITactics;
  if (myAITactics) {
    els.myaiName.textContent = myAI.name;
    els.myaiTags.innerHTML = myAI.tags.map((t) => `<span class="tt-tag">${esc(t)}</span>`).join("");
  }
  for (const sel of [els.opp, els.blue]) {
    const o = sel.querySelector('option[value="myai"]');
    o.textContent = myAITactics ? `My AI: ${myAI.name}` : "My AI (build one first)";
    o.disabled = !myAITactics;
  }
}

const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);
function saveDraft() { localStorage.setItem(LS_DRAFT, JSON.stringify(draft)); }

function updateDesigner() {
  const n = words(els.instr.value);
  els.wordCount.textContent = `${n} / ${maxWords} words`;
  els.wordCount.classList.toggle("tt-over", n > maxWords);
  els.namePreview.textContent = draft.first && draft.second ? `${draft.first} ${draft.second}` : "Pick one word from each row";
  els.namePreview.classList.toggle("tt-muted", !(draft.first && draft.second));
  for (const [box, key] of [[els.words1, "first"], [els.words2, "second"]])
    for (const b of box.children) b.classList.toggle("tt-on", b.dataset.w === draft[key]);
  els.build.disabled = building || !els.words1.children.length || !draft.first || !draft.second || n === 0 || n > maxWords;
}

function fillWords(box, list, key) {
  box.innerHTML = list.map((w) => `<button type="button" data-w="${esc(w)}">${esc(w)}</button>`).join("");
  box.onclick = (e) => {
    const w = e.target.closest("button")?.dataset.w;
    if (!w) return;
    draft[key] = draft[key] === w ? "" : w;
    saveDraft(); updateDesigner();
  };
}

async function loadOptions() {
  try {
    const r = await fetch(`${API}/tank-tactics/options`);
    if (!r.ok) throw new Error(r.status);
    const o = await r.json();
    maxWords = o.maxWords;
    fillWords(els.words1, o.first, "first");
    fillWords(els.words2, o.second, "second");
    if (!o.first.includes(draft.first)) draft.first = "";
    if (!o.second.includes(draft.second)) draft.second = "";
  } catch {
    els.buildStatus.textContent = "The AI workshop is offline right now, so new AIs can't be built. Your saved AI still works.";
  }
  updateDesigner();
}

let building = false;
async function buildAI() {
  if (building) return;
  building = true;
  updateDesigner();
  const t0 = Date.now();
  const tick = () => { els.buildStatus.textContent = `Building ${draft.first} ${draft.second}… ${Math.round((Date.now() - t0) / 1000)} s (this usually takes a minute or two)`; };
  tick();
  const timer = setInterval(tick, 1000);
  try {
    const r = await fetch(`${API}/tank-tactics/build`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ first: draft.first, second: draft.second, instructions: els.instr.value }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || `The workshop answered ${r.status}.`);
    const { tactics } = validate(body.tactics);
    if (!tactics) throw new Error("The AI came back broken. Try building it again.");
    localStorage.setItem(LS_AI, JSON.stringify({ name: body.name, tags: body.tags, tactics: body.tactics, first: draft.first, second: draft.second }));
    loadMyAI();
    els.opp.value = "myai";
    els.buildStatus.textContent = `${body.name} is ready.`;
  } catch (e) {
    els.buildStatus.textContent = e.message === "Failed to fetch" ? "Couldn't reach the AI workshop. Check your connection and try again." : e.message;
  } finally {
    clearInterval(timer);
    building = false;
    updateDesigner();
  }
}

function tacticsFor(key) {
  if (key === "myai") return myAITactics;
  if (key === "mine") return myTactics;
  return validate(PRESETS[key]).tactics;
}

function fillSelects() {
  const presetOpts = Object.entries(PRESETS).map(([k, p]) => `<option value="${k}">${p.name}</option>`).join("");
  const mine = `<option value="myai">My AI</option>${DEV ? '<option value="mine">Rule editor</option>' : ""}`;
  els.opp.innerHTML = mine + presetOpts;
  els.opp.value = "rusher";
  els.blue.innerHTML = mine + presetOpts;
  els.blue.value = "myai";
  els.preset.innerHTML = `<option value="">Load a preset…</option>${presetOpts}`;
  els.map.innerHTML = Object.entries(MAPS).map(([k, m]) => `<option value="${k}">${m.name}</option>`).join("");
  els.map.value = "twin_barriers";
  const blurb = () => (els.mapBlurb.textContent = MAPS[els.map.value].blurb);
  els.map.onchange = blurb;
  blurb();
}

// ---------------------------------------------------------------- human input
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

const GAME_KEYS = new Set(["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", " "]);
addEventListener("keydown", (e) => {
  if (game.phase === "menu" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT") return;
  const k = e.key.toLowerCase();
  if (GAME_KEYS.has(k)) e.preventDefault();
  if (k === " " && !e.repeat) human.mineReq = true;
  if (k === "escape") stopMatch();
  human.keys.add(k);
  human.device = "pc";
});
addEventListener("keyup", (e) => human.keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => human.keys.clear());

els.cv.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  const r = els.cv.getBoundingClientRect();
  human.mouse = renderer.toWorld(e.clientX - r.left, e.clientY - r.top);
});
els.cv.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" || game.phase === "menu") return;
  human.device = "pc";
  if (e.button === 0) human.fireReq = true;
  if (e.button === 2) human.mineReq = true;
});
els.cv.addEventListener("contextmenu", (e) => e.preventDefault());

// Touch: floating left stick moves, right stick aims, releasing fires,
// dragging back to the centre before release cancels.
function stickFrom(e, base) { const dx = e.clientX - base.x, dy = e.clientY - base.y; return { ...base, mag: Math.hypot(dx, dy), ang: Math.atan2(dy, dx), dx, dy }; }
function drawStick(el, st) {
  if (!st) { el.hidden = true; return; }
  el.hidden = false;
  const r = els.touch.getBoundingClientRect();
  el.style.left = st.x - r.left + "px";
  el.style.top = st.y - r.top + "px";
  const m = Math.min(st.mag, 50), k = st.mag ? m / st.mag : 0;
  el.firstElementChild.style.transform = `translate(${st.dx * k}px, ${st.dy * k}px)`;
  el.classList.toggle("tt-cancel", el === els.stickR && st.mag <= 14);
}
els.touch.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse" || e.target === els.mineBtn || e.target === els.exit) return;
  e.preventDefault();
  human.device = "mobile";
  els.touch.setPointerCapture(e.pointerId);
  const r = els.touch.getBoundingClientRect();
  const base = { id: e.pointerId, x: e.clientX, y: e.clientY, mag: 0, ang: 0, dx: 0, dy: 0 };
  if (e.clientX - r.left < r.width / 2) { human.lstick = base; drawStick(els.stickL, base); }
  else { human.rstick = base; drawStick(els.stickR, base); }
});
els.touch.addEventListener("pointermove", (e) => {
  if (human.lstick?.id === e.pointerId) { human.lstick = stickFrom(e, human.lstick); drawStick(els.stickL, human.lstick); }
  if (human.rstick?.id === e.pointerId) { human.rstick = stickFrom(e, human.rstick); drawStick(els.stickR, human.rstick); }
});
function touchEnd(e) {
  if (human.lstick?.id === e.pointerId) { human.lstick = null; drawStick(els.stickL, null); }
  if (human.rstick?.id === e.pointerId) {
    if (human.rstick.mag > 14 && e.type === "pointerup") { human.aim = human.rstick.ang; human.fireReq = true; }
    human.rstick = null; drawStick(els.stickR, null);
  }
}
els.touch.addEventListener("pointerup", touchEnd);
els.touch.addEventListener("pointercancel", touchEnd);
els.mineBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); human.mineReq = true; human.device = "mobile"; });

// ---------------------------------------------------------------- match control
const game = { phase: "menu", s: null, ais: [null, null], keys: [null, null], names: ["", ""], humanSide: false, log: [], wait: 0, seed: 0, oppKey: "" };

function newSeed() { return (crypto.getRandomValues(new Uint32Array(1))[0]) >>> 0; }

function beginMatch(watch) {
  const red = tacticsFor(els.opp.value);
  const blue = watch ? tacticsFor(els.blue.value) : null;
  if (!red || (watch && !blue)) { flash(els.opp.value === "myai" || els.blue.value === "myai" ? "Build your AI first." : "Fix the errors in the rule editor first."); return; }
  game.seed = newSeed(); // the server will issue this in the online version
  game.s = createMatch(els.map.value, game.seed);
  game.humanSide = !watch;
  game.ais = [watch ? new TacticsAI(blue, 0, game.seed) : null, new TacticsAI(red, 1, game.seed)];
  game.tactics = red;
  game.oppKey = els.opp.value;
  game.keys = [watch ? els.blue.value : null, els.opp.value];
  game.names = [watch ? blue.name : "You", red.name];
  game.log = [];
  game.mapId = els.map.value;
  renderer.resize(game.s.map);
  renderer.newRound();
  els.verify.textContent = "";
  els.stage.classList.toggle("tt-human", game.humanSide);
  if (human.device === "mobile" && game.humanSide) document.body.classList.add("tt-full");
  requestAnimationFrame(() => { renderer.resize(game.s.map); });
  ready();
}

function ready() {
  game.phase = "ready";
  game.wait = 50;
  showBanner(`Round ${game.s.round}`, game.humanSide ? `vs ${game.names[1]}` : `${game.names[0]} vs ${game.names[1]}`);
}

function stopMatch() {
  game.phase = "menu";
  document.body.classList.remove("tt-full");
  showBanner("Tank Tactics", "Pick an opponent and a map, then Fight.", true);
}

function showBanner(title, sub, persistent = false) {
  els.banner.hidden = false;
  els.banner.innerHTML = `<strong>${esc(title)}</strong>${sub ? `<span>${esc(sub)}</span>` : ""}`;
  els.banner.dataset.persistent = persistent ? "1" : "";
}
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function flash(msg) { showBanner(msg, "", true); }

function resultText(r) {
  if (r === "draw") return "Draw";
  if (game.humanSide) return r === 0 ? "You win" : `${game.names[1]} wins`;
  return `${game.names[r]} wins`;
}

function tick() {
  const s = game.s;
  if (game.phase === "ready") {
    if (--game.wait <= 0) { game.phase = "play"; els.banner.hidden = true; }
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
  const in0 = game.humanSide ? human.sample(s) : game.ais[0].input(s);
  const in1 = game.ais[1].input(s);
  if (game.humanSide) game.log.push([in0.mx, in0.my, in0.aim, in0.fire ? 1 : 0, in0.mine ? 1 : 0]);
  step(s, [in0, in1]);
  renderer.events(s);
  if (s.roundOver) {
    game.phase = "between";
    game.wait = 110;
    const r = s.roundResult;
    const how = r === "draw" && s.tick >= T.roundTicks ? "Time's up" : "";
    showBanner(r === "draw" ? (how || "Both destroyed") : `Round ${s.round}: ${resultText(r)}`, `${s.wins[0]} – ${s.wins[1]}${s.draws ? ` (${s.draws} drawn)` : ""}`);
  }
}

function finish() {
  const s = game.s;
  game.phase = "done";
  document.body.classList.remove("tt-full");
  const r = s.matchResult;
  showBanner(`Match: ${resultText(r)}`, `${s.wins[0]} – ${s.wins[1]} · press Fight for a rematch`, true);
  if (!game.humanSide) return;
  const rec = JSON.parse(localStorage.getItem(LS_REC) || "{}");
  const key = game.names[1];
  const row = (rec[key] ||= { w: 0, l: 0, d: 0, pc: 0, mobile: 0 });
  if (r === 0) row.w++; else if (r === 1) row.l++; else row.d++;
  row[human.device]++;
  localStorage.setItem(LS_REC, JSON.stringify(rec));
  drawRecord();
  verifyMatch(r);
}

// Same check the server will do: re-simulate from seed + inputs.
function verifyMatch(claimed) {
  const bytes = JSON.stringify(game.log).length;
  els.verify.textContent = `Verifying: re-simulating ${game.log.length} ticks (${(bytes / 1024).toFixed(0)} KB input log)…`;
  const w = new Worker(new URL("./verify-worker.js", import.meta.url), { type: "module" });
  w.onmessage = (ev) => {
    const v = ev.data;
    w.terminate();
    if (!v.ok) { els.verify.textContent = "Verification failed: " + v.reason; return; }
    const same = v.matchResult === claimed && JSON.stringify(v.results) === JSON.stringify(game.s.results);
    els.verify.textContent = same
      ? `Verified: replay agrees (${v.results.join(", ")}) in ${v.ms} ms. Device: ${human.device}.`
      : `Desync: replay says ${v.matchResult} (${v.results.join(", ")}), client said ${claimed}.`;
    els.verify.className = same ? "tt-ok" : "tt-bad";
  };
  w.postMessage({ mapId: game.mapId, seed: game.seed, tactics: game.tactics, inputs: game.log, simVersion: SIM_VERSION });
}

function drawRecord() {
  const rec = JSON.parse(localStorage.getItem(LS_REC) || "{}");
  const rows = Object.entries(rec);
  if (!rows.length) { els.record.innerHTML = `<tr><td colspan="4" class="tt-muted">No matches yet.</td></tr>`; return; }
  els.record.innerHTML = rows.map(([name, r]) => {
    const n = r.w + r.l + r.d;
    return `<tr><td>${esc(name)}</td><td>${r.w}–${r.l}–${r.d}</td><td>${n ? Math.round((100 * r.w) / n) : 0}%</td><td>${r.pc} / ${r.mobile}</td></tr>`;
  }).join("");
}

// ---------------------------------------------------------------- HUD + loop
function hud() {
  const s = game.s;
  if (!s) return;
  els.round.textContent = `Round ${s.round}/${T.rounds}`;
  els.score.innerHTML = `<span class="tt-blue">${esc(game.names[0])} ${s.wins[0]}</span> – <span class="tt-red">${s.wins[1]} ${esc(game.names[1])}</span>`;
  const left = Math.max(0, Math.ceil((T.roundTicks - s.tick) / TPS));
  els.time.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  els.time.classList.toggle("tt-hurry", left <= 10);
  const ready = shellsReady(s, 0), flying = bulletsOut(s, 0), reloading = T.bulletCap - ready - flying;
  const m = T.mineCap - minesOut(s, 0);
  const det = m === 0 ? (s.tanks[0].detonateCooldown ? " tt-det-wait" : " tt-det") : "";
  els.ammo.innerHTML = game.humanSide
    ? `<span title="shells: ready / reloading / in the air">${"<i class='tt-shell'></i>".repeat(ready)}${"<i class='tt-shell tt-reload'></i>".repeat(reloading)}${"<i class='tt-shell tt-used'></i>".repeat(flying)}</span>` +
      `<span class="tt-mines${det}" title="${m ? "mines" : "both mines out: mine button detonates the older one"}">${"<i class='tt-minei'></i>".repeat(m)}${"<i class='tt-minei tt-used'></i>".repeat(T.mineCap - m)}</span>`
    : "";
  if (els.showThink.checked && game.phase === "play") {
    const lines = [];
    game.ais.forEach((ai, i) => {
      if (!ai || ai.lastRule < 0) return;
      if (game.keys[i] === "myai") {
        lines.push(`<div class="${i ? "tt-red" : "tt-blue"}"><b>${esc(game.names[i])}</b> <span class="tt-muted">${esc((myAI?.tags || []).join(" · "))}</span></div>`);
        return;
      }
      const txt = readable(ai.t)[ai.lastRule];
      const mode = ai.mode !== "default" ? ` [${ai.mode} mode]` : "";
      const vars = Object.entries(ai.vars).map(([n, v]) => `${n}=${Math.round(v * 100) / 100}`).join(" ");
      lines.push(`<div class="${i ? "tt-red" : "tt-blue"}"><b>${esc(game.names[i])}</b> rule ${ai.lastRule + 1}${esc(mode)}: ${esc(txt)}${vars ? ` <span class="tt-vars">${esc(vars)}</span>` : ""}</div>`);
    });
    els.think.innerHTML = lines.join("");
  } else if (!els.showThink.checked) els.think.innerHTML = "";
}

let acc = 0, last = performance.now();
const DT = 1000 / TPS;
function frame(now) {
  acc += Math.min(now - last, 100);
  last = now;
  while (acc >= DT) { if (game.s) tick(); acc -= DT; }
  if (game.s) {
    renderer.draw(game.s, { aimFor: game.humanSide && game.phase === "play" ? 0 : null, aimAt: human.aim });
    hud();
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- wire up
fillSelects();
els.dev.hidden = !DEV;
loadEditor();
loadMyAI();
els.instr.value = draft.instructions;
els.instr.addEventListener("input", () => { draft.instructions = els.instr.value; saveDraft(); updateDesigner(); });
els.build.onclick = buildAI;
loadOptions();
drawRecord();
els.check.onclick = checkEditor;
els.editor.addEventListener("input", () => { clearTimeout(els.editor._t); els.editor._t = setTimeout(checkEditor, 400); });
els.preset.onchange = () => {
  const k = els.preset.value;
  if (!k) return;
  els.editor.value = JSON.stringify(PRESETS[k], null, 2);
  els.preset.value = "";
  showSource(k);
  checkEditor();
};
els.fight.onclick = () => beginMatch(false);
els.watch.onclick = () => beginMatch(true);
els.exit.onclick = stopMatch;
els.opp.onchange = () => {};
addEventListener("resize", () => game.s && renderer.resize(game.s.map));

// idle arena behind the menu
game.s = createMatch(els.map.value, 1);
game.names = ["You", "—"];
els.map.addEventListener("change", () => { if (game.phase === "menu" || game.phase === "done") { game.s = createMatch(els.map.value, 1); renderer.resize(game.s.map); renderer.newRound(); } });
renderer.resize(game.s.map);
stopMatch();
requestAnimationFrame(frame);
