// Tank Tactics — debug view (?debug). Draws what each AI tank intends on the
// arena and shows its compiled Tactics beside it, with the rule that's driving
// it, which conditions held, and its memory.
//
// Reads AI state only (TacticsAI.trace / .intent / .ruleLog). Anything drawn
// that needs working out (shot previews) uses the pure sim helpers here, never
// the AI's own methods, so watching a match can't change how it plays.

import { T, TPS, stepBullet, lineOfSight, bulletsOut, shellsReady } from "./sim.js";
import { AI_LIMITS } from "./ai.js";
import { readable, readableSetup, condEn } from "./tactics.js";
import { describeSpec, considerationEn, habitEn } from "./temperament.js";

const SIDE = [
  { name: "Blue", ink: "#2f6fd6", soft: "rgba(61, 127, 224, 0.85)", pale: "rgba(61, 127, 224, 0.25)" },
  { name: "Red", ink: "#d23b2d", soft: "rgba(239, 75, 60, 0.85)", pale: "rgba(239, 75, 60, 0.25)" },
];
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const DEG = 180 / Math.PI;
const fmt = (v) => (typeof v !== "number" ? String(v) : Number.isInteger(v) ? String(v) : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2));
const secs = (ticks) => `${(ticks / TPS).toFixed(1)} s`;

export const LAYERS = { plan: "Plans", shots: "Shots", sense: "Perception", tags: "Labels" };

// ================================================================ arena overlay

// Called with the renderer's world transform still set (units are tiles).
export function drawOverlay(c, s, ais, layers) {
  for (let i = 0; i < 2; i++) {
    const ai = ais[i], t = s.tanks[i];
    if (!ai || !ai.trace || !t.alive) continue;
    const tr = ai.trace, it = ai.intent || {}, col = SIDE[i];
    if (layers.sense) drawSense(c, s, i, tr, col);
    if (layers.plan) drawPlan(c, t, it, col);
    if (layers.shots) drawShots(c, s, t, tr, it, col);
    if (layers.tags) drawTag(c, s, t, ai, tr, it, col);
  }
}

function drawPlan(c, t, it, col) {
  const mv = it.move;
  c.lineWidth = 0.07;
  c.strokeStyle = col.soft;
  if (mv && mv.dir) {
    const [dx, dy] = mv.dir;
    if (!dx && !dy) { ring(c, t.x, t.y, 0.72, col.soft, [0.1, 0.1]); return; }
    const k = dx && dy ? Math.SQRT1_2 : 1, L = 1.5;
    arrow(c, t.x, t.y, t.x + dx * k * L, t.y + dy * k * L, col.soft);
    return;
  }
  if (!mv || !mv.path) return;
  const p = mv.path;
  if (!p.length) { ring(c, t.x, t.y, 0.72, col.soft, [0.1, 0.1]); return; } // holding still
  c.setLineDash([0.18, 0.12]);
  c.beginPath(); c.moveTo(t.x, t.y);
  for (const q of p) c.lineTo(q.x, q.y);
  c.stroke();
  c.setLineDash([]);
  const end = p[p.length - 1];
  c.fillStyle = col.soft;
  c.beginPath(); c.arc(end.x, end.y, 0.16, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#2b2118"; c.lineWidth = 0.04; c.stroke();
}

function drawShots(c, s, t, tr, it, col) {
  // where it wants the turret
  if (it.aim != null) {
    c.strokeStyle = col.soft; c.lineWidth = 0.05;
    c.beginPath(); c.moveTo(t.x, t.y); c.lineTo(t.x + Math.cos(it.aim) * 2.2, t.y + Math.sin(it.aim) * 2.2); c.stroke();
  }
  // a shot it has decided on: fly it so you can see where it's meant to go
  if (it.fire && it.aim != null) flyShell(c, s.map, t, it.aim, col.ink, 1);
  // the best bank shot it found this decision (only if a rule asked for one)
  if (tr.bank) flyShell(c, s.map, t, tr.bank.angle, col.ink, 0.35);
}

function flyShell(c, map, t, ang, color, alpha) {
  const cx = Math.cos(ang), cy = Math.sin(ang);
  const b = { x: t.x + cx * T.muzzle, y: t.y + cy * T.muzzle, vx: cx * T.bulletSpeed, vy: cy * T.bulletSpeed, bounces: T.bounces };
  if (!lineOfSight(map, t.x, t.y, b.x, b.y, T.bulletWall)) return;
  c.save();
  c.globalAlpha = alpha;
  c.strokeStyle = color; c.lineWidth = 0.045; c.setLineDash([0.08, 0.1]);
  c.beginPath(); c.moveTo(b.x, b.y);
  for (let k = 0; k < AI_LIMITS.traceTicks; k++) {
    const bnc = b.bounces;
    if (!stepBullet(map, b)) break;
    c.lineTo(b.x, b.y);
    if (b.bounces !== bnc) { c.stroke(); c.beginPath(); c.arc(b.x, b.y, 0.1, 0, Math.PI * 2); c.moveTo(b.x, b.y); }
  }
  c.stroke();
  c.restore();
}

function drawSense(c, s, i, tr, col) {
  const foe = s.tanks[1 - i];
  // where it thinks the enemy is (its view runs 200 ms behind)
  if (tr.believed.alive) {
    const lag = Math.hypot(foe.x - tr.believed.x, foe.y - tr.believed.y);
    ring(c, tr.believed.x, tr.believed.y, 0.55, col.soft, [0.12, 0.1]);
    if (lag > 0.15 && foe.alive) {
      c.strokeStyle = col.pale; c.lineWidth = 0.04;
      c.beginPath(); c.moveTo(tr.believed.x, tr.believed.y); c.lineTo(foe.x, foe.y); c.stroke();
    }
  }
  // out of sight: where it last saw them
  // (lastSeen ticks are in its delayed view, so "ago" counts from that)
  const ago = tr.believed.tick - tr.lastSeen.tick;
  if (!tr.sees) {
    const { x, y } = tr.lastSeen, r = 0.3;
    c.strokeStyle = col.soft; c.lineWidth = 0.06;
    c.beginPath(); c.moveTo(x - r, y - r); c.lineTo(x + r, y + r); c.moveTo(x + r, y - r); c.lineTo(x - r, y + r); c.stroke();
    label(c, x, y + 0.75, Number.isFinite(ago) ? `last seen ${secs(ago)} ago` : "never seen: guesses spawn", col.ink, 0.26);
  }
  // shells it reckons will hit it
  if (tr.threats) {
    for (const th of tr.threats) {
      const b = s.bullets.find((x) => x.id === th.id);
      if (b) ring(c, b.x, b.y, 0.38, col.ink, null, 0.07);
    }
  }
}

function drawTag(c, s, t, ai, tr, it, col) {
  if (ai.spec) {
    const st = ai.spec.stances[tr.stance];
    const parts = [st ? st.label : tr.kind];
    if (tr.broken) parts.push("breaking point");
    if (tr.move?.src === "reflex") parts.push("dodging");
    else if (tr.move?.src === "habit") parts.push(tr.move.why);
    label(c, t.x, t.y - 0.95, parts.join(" · "), col.ink, 0.3, true);
    const a = tr.aim;
    if (a?.chosen) label(c, t.x, t.y + 0.95, `${a.chosen} ${a.cands[0].p.toFixed(2)}/${a.need.toFixed(2)}${a.fire ? " fire" : a.veto ? " vetoed" : " hold"}`, col.ink, 0.24);
    if (tr.mines?.mine) label(c, t.x, t.y + 1.3, "mine", col.ink, 0.24);
    return;
  }
  const parts = [`#${tr.chosen + 1}`];
  if (tr.mode !== "default") parts.push(tr.mode);
  if (tr.fallback) parts.push("fallback");
  if (it.held) parts.push(it.held === "turning" ? "aiming" : "no shells");
  label(c, t.x, t.y - 0.95, parts.join(" · "), col.ink, 0.3, true);
}

function ring(c, x, y, r, color, dash, w = 0.05) {
  c.strokeStyle = color; c.lineWidth = w;
  if (dash) c.setLineDash(dash);
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke();
  c.setLineDash([]);
}

function arrow(c, x0, y0, x1, y1, color) {
  const a = Math.atan2(y1 - y0, x1 - x0), h = 0.28;
  c.strokeStyle = color; c.fillStyle = color; c.lineWidth = 0.08;
  c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  c.beginPath(); c.moveTo(x1 + Math.cos(a) * h, y1 + Math.sin(a) * h);
  c.lineTo(x1 + Math.cos(a + 2.4) * h, y1 + Math.sin(a + 2.4) * h);
  c.lineTo(x1 + Math.cos(a - 2.4) * h, y1 + Math.sin(a - 2.4) * h);
  c.closePath(); c.fill();
}

function label(c, x, y, text, color, size, boxed = false) {
  c.font = `800 ${size}px system-ui, sans-serif`;
  c.textAlign = "center"; c.textBaseline = "middle";
  if (boxed) {
    const w = c.measureText(text).width + size * 0.9, h = size * 1.45;
    c.fillStyle = "rgba(255, 250, 238, 0.92)";
    c.strokeStyle = color; c.lineWidth = 0.04;
    c.beginPath(); c.roundRect(x - w / 2, y - h / 2, w, h, h / 2); c.fill(); c.stroke();
  }
  c.fillStyle = color;
  c.fillText(text, x, y + size * 0.04);
}

// ================================================================ side panel

export class DebugPanel {
  constructor(root, { onPause, onStep, onSpeed, onLayers }) {
    this.root = root;
    this.layers = { plan: true, shots: true, sense: true, tags: true };
    this.tab = 0;
    this.sig = "";
    root.innerHTML = `
      <div class="tt-dbg-tools">
        <button type="button" class="tt-pill" data-dbg="pause">Pause</button>
        <button type="button" class="tt-pill" data-dbg="step" title="One decision (${AI_LIMITS.decisionEvery} ticks). Key: .">Step</button>
        <select data-dbg="speed" aria-label="Speed">${[0.25, 0.5, 1, 2, 4].map((v) => `<option value="${v}"${v === 1 ? " selected" : ""}>${v}×</option>`).join("")}</select>
        <span class="tt-dbg-clock" data-dbg="clock"></span>
      </div>
      <div class="tt-dbg-layers">${Object.entries(LAYERS).map(([k, v]) => `<label><input type="checkbox" data-layer="${k}" checked> ${v}</label>`).join("")}</div>
      <div class="tt-dbg-tabs" role="tablist"></div>
      <div class="tt-dbg-body"></div>
      <p class="tt-dbg-key tt-small">Arena: dashed line = planned route, ring = holding still, thin line = turret target, dotted = shot it's taking (faint: best bank shot found), dashed circle = where it thinks the enemy is (200 ms late), cross = last sighting, solid ring on a shell = threat. Keys: P pause, . step.</p>`;
    this.$ = (k) => root.querySelector(`[data-dbg="${k}"]`);
    this.tabs = root.querySelector(".tt-dbg-tabs");
    this.body = root.querySelector(".tt-dbg-body");
    this.$("pause").onclick = onPause;
    this.$("step").onclick = onStep;
    this.$("speed").onchange = (e) => onSpeed(+e.target.value);
    root.querySelector(".tt-dbg-layers").onchange = (e) => {
      const k = e.target.dataset.layer;
      if (k) { this.layers[k] = e.target.checked; onLayers?.(this.layers); }
    };
    this.tabs.onclick = (e) => {
      const b = e.target.closest("[data-tab]");
      if (b) { this.tab = +b.dataset.tab; this.sig = ""; }
    };
  }

  setPaused(p) { this.$("pause").textContent = p ? "Play" : "Pause"; }
  setSpeed(v) { this.$("speed").value = String(v); }

  // New match: cache the readable rule text for each AI side.
  attach(ais, names) {
    this.ais = ais;
    this.names = names;
    this.text = ais.map((ai) => ai && (ai.spec ? { spec: describeSpec(ai.spec) } : {
      rules: readable(ai.t),
      setup: readableSetup(ai.t),
      conds: ai.t.rules.map((r) => r.when.map(condEn)),
    }));
    if (!ais[this.tab]) this.tab = ais[0] ? 0 : 1;
    this.tabs.innerHTML = ais.map((ai, i) => ai
      ? `<button type="button" role="tab" data-tab="${i}" class="tt-dbg-tab tt-dbg-${i}">${esc(names[i])}</button>` : "").join("");
    this.sig = "";
  }

  // Cheap enough per frame: rebuilds only when a new decision or tab arrives.
  update(s, paused) {
    if (!this.ais) return;
    this.$("clock").textContent = `tick ${s.tick} · ${(s.tick / TPS).toFixed(1)} s`;
    for (const b of this.tabs.children) b.classList.toggle("tt-on", +b.dataset.tab === this.tab);
    const ai = this.ais[this.tab];
    if (!ai) { this.body.innerHTML = `<p class="tt-dim">No AI on this side (a person is driving).</p>`; return; }
    const tr = ai.trace;
    const sig = `${this.tab}:${s.round}:${tr ? tr.tick : -1}:${paused}`;
    if (sig === this.sig) return;
    this.sig = sig;
    this.body.innerHTML = this.render(s, ai, tr);
    const strip = this.body.querySelector("canvas");
    if (strip) drawRuleLog(strip, ai, s);
    const act = this.body.querySelector(".tt-dbg-active");
    if (act && !paused) act.scrollIntoView({ block: "nearest" });
  }

  render(s, ai, tr) {
    const tx = this.text[this.tab], me = this.tab;
    if (!tr) return `<p class="tt-dim">Waiting for its first decision…</p>`;
    if (ai.spec) return this.renderSpec(s, ai, tr, tx);
    const self = s.tanks[me];
    const status = [
      `<b>${tr.mode}</b> mode${tr.modeSince > -Infinity ? ` for ${secs(s.tick - tr.modeSince)}` : ""}`,
      `rule <b>#${tr.chosen + 1}</b> for ${secs(s.tick - tr.ruleSince)}${tr.fallback ? ` <span class="tt-dbg-warn">(no rule matched, fell back to the last)</span>` : ""}`,
      `shells ready ${shellsReady(s, me)}/${T.bulletCap}, ${bulletsOut(s, me)} in the air`,
    ];
    const held = ai.intent?.held;
    if (held) status.push(`<span class="tt-dbg-warn">wants to fire, ${held === "turning" ? "turret still turning" : "no shells ready"}</span>`);
    if (tr.overBudget) status.push(`<span class="tt-dbg-warn">over its work budget, kept the last plan</span>`);
    if (!self.alive) status.push(`<span class="tt-dbg-warn">destroyed</span>`);

    const vars = Object.entries(tr.vars);
    const sense = [
      ["sees enemy", tr.sees ? "yes" : Number.isFinite(tr.lastSeen.tick) ? `no, last ${secs(tr.believed.tick - tr.lastSeen.tick)} ago` : "never has"],
      ["threats", tr.threats ? (tr.threats.length ? tr.threats.map((t) => secs(t.t)).join(", ") : "none") : "not checked"],
      ["bank shot", tr.bank === undefined ? "not checked" : tr.bank ? `${fmt(tr.bank.angle * DEG)}°, ${secs(tr.bank.ticks)}` : "none"],
      ["their shots", `${tr.seen.enemyShots} seen`],
    ];
    if (tr.phase && /peek|bait/.test(Object.keys(this.ais[me].t.rules[tr.chosen].do)[0] + Object.keys(this.ais[me].t.rules[tr.chosen].then || {})[0])) {
      sense.push([tr.phase.kind, `${tr.phase.step === "out" ? "out in the open" : "back in cover"}, ${secs(Math.max(0, tr.phase.until - s.tick))} left`]);
    }

    const rules = ai.t.rules.map((r, i) => {
      const st = tr.rules[i];
      let cls = "tt-dbg-unreached", why = "not reached";
      if (i === tr.chosen) { cls = "tt-dbg-active"; why = tr.fallback ? "fallback" : "active"; }
      else if (st?.skip) { cls = "tt-dbg-skip"; why = st.skip === "same_mode" ? "already in that mode" : "mode switched too recently"; }
      else if (st && st.ok && !r.do) { cls = "tt-dbg-set"; why = "set, kept going"; }
      else if (st) { cls = "tt-dbg-fail"; why = "no"; }
      const conds = tx.conds[i].map((en, k) => {
        const v = st?.conds?.[k];
        const c = v === true ? "tt-dbg-yes" : v === false ? "tt-dbg-no" : "tt-dbg-na";
        return `<span class="tt-dbg-cond ${c}" title="${v === undefined ? "not checked" : v ? "true" : "false"}">${esc(en)}</span>`;
      }).join("");
      const doText = tx.rules[i].replace(/^.*?→\s*/, "");
      const out = i === tr.chosen ? fragText(tr) : "";
      return `<li class="${cls}"><div class="tt-dbg-rule-head"><b>#${i + 1}</b><span class="tt-dbg-why">${why}</span></div>
        ${conds ? `<div class="tt-dbg-conds">${conds}</div>` : `<div class="tt-dbg-conds"><span class="tt-dbg-cond tt-dbg-na">always</span></div>`}
        <div class="tt-dbg-do">${esc(doText)}</div>${out}</li>`;
    }).join("");

    return `
      <div class="tt-dbg-status">${status.map((x) => `<p>${x}</p>`).join("")}</div>
      <canvas class="tt-dbg-strip" width="360" height="${Math.max(24, ai.t.rules.length * 6 + 4)}" title="Which rule ran, this round"></canvas>
      <div class="tt-dbg-grid">
        ${sense.map(([k, v]) => `<span>${esc(k)}</span><b>${esc(v)}</b>`).join("")}
        ${vars.map(([k, v]) => `<span>${esc(k)}</span><b class="tt-dbg-var">${esc(fmt(v))}</b>`).join("")}
      </div>
      ${tx.setup.length ? `<div class="tt-dbg-setup">${tx.setup.map((l) => `<p>${esc(l)}</p>`).join("")}</div>` : ""}
      <ol class="tt-dbg-rules">${rules}</ol>`;
  }
}

// Temperament tanks: stance scores, each channel's call, traits and habits.
DebugPanel.prototype.renderSpec = function (s, ai, tr, tx) {
  const sp = ai.spec, me = this.tab, held = s.tick - tr.stanceSince;
  const st = sp.stances[tr.stance];
  const a = tr.aim || {}, m = tr.move || {};
  const status = [
    `<b>${esc(st ? st.label : tr.kind)}</b> (${tr.kind}) for ${secs(held)}${held < tr.minHold ? `, held at least ${secs(tr.minHold)}` : ""}${tr.broken ? ` <span class="tt-dbg-warn">breaking point</span>` : ""}`,
    `<span class="tt-dim">${esc(tr.why)}</span>`,
  ];
  const chan = [
    ["Move", `${m.src || "-"}: ${m.why || ""}${tr.keptRoute ? " (kept route)" : ""}`],
    ["Aim", a.chosen ? `${a.chosen}, hit ${a.cands[0].p.toFixed(2)}${a.why ? ` (${a.why})` : ""}` : (a.why || "no shot")],
    ["Fire", a.chosen ? `${a.fire ? "fire" : "hold"}: need ${a.need.toFixed(2)}, ${a.out}/${T.bulletCap} out${a.veto ? `, ${a.veto}` : ""}` : "-"],
    ["Mines", tr.mines?.mine ? tr.mines.why : "idle"],
  ];
  if (tr.habits?.length) chan.push(["Habits", tr.habits.map((i) => sp.habits[i].label).join(", ")]);
  const cands = (a.cands || []).map((c) => `<span class="tt-dbg-cond ${c.kind === a.chosen ? "tt-dbg-yes" : "tt-dbg-na"}">${c.kind} ${c.p.toFixed(2)} → ${c.v.toFixed(2)}</span>`).join("");
  const rd = tr.readings || {};
  const stances = sp.stances.map((x, i) => {
    const sc = tr.scores[i];
    const active = i === tr.stance;
    const cls = active ? "tt-dbg-active" : sc.forbidden ? "tt-dbg-skip" : sc.score > 0 ? "tt-dbg-set" : "tt-dbg-fail";
    const cons = x.when.map((c, k) => {
      const v = sc.cons[k];
      const raw = rd[c.reading];
      return `<span class="tt-dbg-cond ${v > 0 ? "tt-dbg-yes" : "tt-dbg-no"}" title="reading ${raw === undefined ? "?" : fmt(raw)}">${esc(considerationEn(c))} = ${v === undefined ? "?" : v.toFixed(2)}</span>`;
    }).join("");
    return `<li class="${cls}"><div class="tt-dbg-rule-head"><b>${esc(x.label)}</b><span class="tt-dbg-why">${x.kind} · rank ${x.rank} · ${sc.forbidden ? "forbidden" : `score ${sc.score.toFixed(2)}`}</span></div>
      <div class="tt-dbg-conds">${cons || `<span class="tt-dbg-cond tt-dbg-na">always ${x.weight}</span>`}</div></li>`;
  }).join("");
  const habits = sp.habits.map((h, i) => `<p class="${tr.habits?.includes(i) ? "tt-dbg-do" : "tt-dim"}">${esc(habitEn(h))}</p>`).join("");
  return `
    <div class="tt-dbg-status">${status.map((x) => `<p>${x}</p>`).join("")}</div>
    <canvas class="tt-dbg-strip" width="360" height="${Math.max(24, sp.stances.length * 8 + 4)}" title="Stance over this round"></canvas>
    <div class="tt-dbg-grid">${chan.map(([k, v]) => `<span>${k}</span><b>${esc(v)}</b>`).join("")}</div>
    ${cands ? `<div class="tt-dbg-conds">${cands}</div>` : ""}
    <ol class="tt-dbg-rules">${stances}
      <li class="tt-dbg-setup">${tx.spec.map((l) => `<p>${esc(l)}</p>`).join("")}${habits}</li></ol>`;
};

// What the active rule's actions actually produced this decision.
function fragText(tr) {
  const one = (f, label) => {
    if (!f) return "";
    const bits = [];
    if (f.move) bits.push({ dir: "moving in a direction", path: "following a route", stay: "staying put" }[f.move]);
    if (f.aim != null) bits.push(`aim ${fmt(f.aim * DEG)}°`);
    if (f.fire) bits.push("fire");
    else if (f.aim != null) bits.push("no shot");
    if (f.mine) bits.push("mine");
    if (!bits.length) bits.push("nothing to do");
    return `<span><i>${label}</i> ${esc(bits.join(", "))}</span>`;
  };
  return `<div class="tt-dbg-out">${one(tr.do, "do:")}${one(tr.then, "then:")}${tr.keptPath ? `<span class="tt-dim">kept the previous route (near-identical)</span>` : ""}</div>`;
}

// A step chart of the chosen rule over this round: one row per rule.
function drawRuleLog(cv, ai, s) {
  const c = cv.getContext("2d"), W = cv.width, H = cv.height, n = ai.spec ? ai.spec.stances.length : ai.t.rules.length;
  const span = Math.max(s.tick, 60 * TPS * 0.25);
  const row = (H - 4) / n;
  c.clearRect(0, 0, W, H);
  c.fillStyle = "rgba(43, 33, 24, 0.06)";
  for (let r = 0; r < n; r += 2) c.fillRect(0, 2 + r * row, W, row);
  const col = SIDE[ai.me].ink;
  c.fillStyle = col;
  const log = ai.spec ? ai.stanceLog : ai.ruleLog;
  for (let k = 0; k < log.length; k++) {
    const [t, r] = log[k];
    if (r < 0) continue;
    const t2 = k + 1 < log.length ? log[k + 1][0] : s.tick;
    const x = (t / span) * W, w = Math.max(1, ((t2 - t) / span) * W);
    c.fillRect(x, 2 + r * row, w, Math.max(2, row - 1));
  }
}

