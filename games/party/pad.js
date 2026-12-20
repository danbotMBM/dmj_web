// Phone: pick a look, vote, coach in secret.
import { joinRoom, stayAwake } from "./net.js";
import { GAMES } from "./engine/registry.js";
import { sideOf, teamName } from "./engine/brain.js";
import { PALETTE, COLOR_IDS, inkOn } from "./kit/palette.js";
const app = document.querySelector("#app"), room = location.hash.slice(1).toUpperCase();
const store = { get: (k) => { try { return localStorage.getItem("toyparty-" + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem("toyparty-" + k, v); } catch {} } };
const el = (tag, o = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(o)) k === "style" ? Object.entries(v).forEach(([a, b]) => e.style.setProperty(a, b)) : k in e ? (e[k] = v) : e.setAttribute(k, v); e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e; };
const btn = (o, ...k) => el("button", { type: "button", ...o }, ...k), paint = (c) => ({ "--s": PALETTE[c], "--t": inkOn(c) });
let pid = store.get("pid"); if (!pid) store.set("pid", (pid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("")));
let me = { name: store.get("name") || "", color: store.get("color"), hat: store.get("hat") }, S = null, link = null, drawn = "", ready = false, endAt = 0, total = 1, preview = null, hats = null;
const tab = Math.random().toString(36).slice(2); // tells this page from another tab on the same phone
const note = (t, ...more) => { drawn = ""; stopPreview(); app.replaceChildren(el("div", { className: "note" }, el("p", {}, t), ...more)); };

function codeForm() {
  const last = room ? null : store.get("room"), code = el("input", { type: "text", maxLength: 8, placeholder: "Code", autocapitalize: "characters", autocomplete: "off", "aria-label": "Party code" });
  return el("form", { className: "card", onsubmit: (e) => { e.preventDefault(); const c = code.value.trim().toUpperCase(); if (c === room) link?.poke(); else location.hash = c; } }, el("h2", {}, room ? "Another code" : "Join a party"), last && btn({ className: "go", onclick: () => (location.hash = last) }, `Back to party ${last}`), el("p", {}, "Type the code on the big screen."), code, el("button", { className: last ? "soft" : "go", type: "submit" }, "Join"));
}
// Trouble shows as a strip on top of the screen, so nothing typed is ever wiped by a dropped connection.
let trouble = "", strip = null, stripT = 0, fresh = true, slot = null;
function say(t) { if (t === trouble) return; trouble = t; clearTimeout(stripT); if (!t) { strip?.remove(); strip = null; return; } const show = () => { if (!S) return note(t, btn({ className: "go", onclick: () => link.poke() }, "Try again"), codeForm()); strip ||= document.body.appendChild(btn({ className: "strip", onclick: () => link.poke() })); strip.textContent = `${t}. Tap to try now`; }; if (strip || !S) show(); else stripT = setTimeout(show, 1200); }
/** Votes and plans are remembered until the round moves on, and sent again if the connection dropped under them. */
function tell(d) { slot = { ...d, game: d.game ?? S.game, round: S.round, phase: S.phase }; link.send({ ...d, round: S.round }); }
function resend() {
  if (!slot) return; if (slot.round !== S.round || slot.phase !== S.phase || (slot.phase === "coach" && slot.game !== S.game)) { slot = null; return; } const { k, game, text, cls } = slot;
  if (k === "vote" ? S.me.vote !== game : k === "unlock" ? S.me.locked : !S.me.locked && (k === "lock" || S.me.text !== text || S.me.cls !== cls)) link.send({ k, game, text, cls, round: S.round });
}
const save = () => { for (const k of ["name", "color", "hat"]) if (me[k]) store.set(k, me[k]); };

function connect() {
  link = joinRoom(room, () => ({ pid, tab, ...me }), {
    msg(d) { if (d.k === "full") { link.close(); return note("This party is full. Ten is the limit.", again("Try again")); } if (d.k === "moved") { link.close(); say(""); return note("You're playing in another tab.", again("Play here instead")); } if (d.k === "state") { got(d); if (fresh) { fresh = false; resend(); } } },
    status(s) { if (s !== "linked") fresh = true; if (s === "linked") { store.set("room", room); say(""); } else say({ "no-room": S ? "Looking for the party" : `Can't find party ${room}. Check the code on the big screen`, full: "The party is full right now", "no-host": "Waiting for the big screen", offline: "Reconnecting" }[s] || "Trying again"); } });
}
const again = (t) => btn({ className: "go", onclick: () => { S = null; fresh = true; note("Connecting"); connect(); } }, t);
function got(d) {
  S = d; me = { ...me, color: d.me.color, hat: d.me.hat, name: ready || d.phase !== "lobby" ? d.me.name : me.name || (d.me.name === "Player" ? "" : d.me.name) };
  if (d.ms > 0) { const e = performance.now() + d.ms; if (Math.abs(e - endAt) > 1500) { endAt = e; total = d.ms; } } else endAt = 0;
  document.documentElement.style.setProperty("--c", PALETTE[me.color]); document.documentElement.style.setProperty("--on", inkOn(me.color)); draw();
}
const points = (n) => `${n} point${n === 1 ? "" : "s"}`;
const badge = () => el("div", { className: "me" }, me.name || "You", el("small", {}, S.phase === "lobby" ? me.color : points(S.me.score || 0)));
/** Redraw only when the screen really changes, so typing is never interrupted. */
function draw() {
  const key = JSON.stringify([S.phase, S.game, S.round, S.me.locked, S.phase === "lobby" ? [ready, S.taken, me.color, me.hat] : 0, S.phase === "vote" ? S.me.vote : 0, S.phase === "coach" ? 0 : S.me.score, S.me.summary]); if (key === drawn) return; drawn = key;
  if (S.phase !== "lobby" || ready) stopPreview(); const bar = () => el("div", { className: "bar" }, el("i"));
  const screens = { lobby: ready ? waiting : dress, vote: voteScreen, coach: S.me.locked ? lockedScreen : coachScreen, demo: () => [S.game && roleCard(), card("Eyes on the big screen", "Here's how the next game works.")], play: playScreen, results: resultScreen, podium: resultScreen, wait: () => [card("You're in", "You'll join from the next game.")] };
  app.replaceChildren(...[badge(), ...(["vote", "coach"].includes(S.phase) ? [bar()] : []), ...(screens[S.phase] || screens.wait)()].filter(Boolean));
}
const man = () => sideOf(GAMES[S.game].manifest, S.me.team), roleCard = () => { const m = man(); return m.role && el("section", { className: "card role", style: { "--r": m.color } }, el("h2", {}, m.role), el("p", {}, m.job)); };
const card = (h, ...k) => el("section", { className: "card" }, el("h2", {}, h), ...k.map((x) => (typeof x === "string" ? el("p", {}, x) : x)));

function dress() {
  const send = () => { save(); link.send({ k: "me", ...me }); }, name = el("input", { type: "text", maxLength: 12, placeholder: "Your name", value: me.name, autocomplete: "off", "aria-label": "Your name" }); name.oninput = () => (me.name = name.value); name.onchange = send;
  const canvas = el("canvas", { "aria-label": "Your toy" }), hatLine = el("p", {}, ""), step = (n) => { if (!hats) return; const i = hats.HATS.indexOf(me.hat); me.hat = hats.HATS[(i + n + hats.HATS.length) % hats.HATS.length]; send(); };
  startPreview(canvas, hatLine);
  return [card("Make your toy", name, el("div", { className: "swatches" }, ...COLOR_IDS.map((c) => btn({ style: paint(c), disabled: S.taken.includes(c), "aria-pressed": String(c === me.color), onclick: () => { me.color = c; send(); } }, c))), el("div", { className: "hat" }, btn({ onclick: () => step(-1) }, "Prev hat"), canvas, btn({ onclick: () => step(1) }, "Next hat"), hatLine)),
    btn({ className: "go", onclick: () => { if (!me.name.trim()) return name.focus(); ready = true; send(); draw(); } }, "I'm ready"), el("p", { className: "fine" }, "Plans are saved without your name, to help balance the games.")];
}
const waiting = () => [card("You're in the box", "Watch the big screen. The host starts the party."), btn({ className: "soft", onclick: () => { ready = false; draw(); } }, "Change my toy")];
const voteScreen = () => [card("What next?", ...S.options.map((id) => { const m = GAMES[id].manifest; return btn({ className: "opt", "aria-pressed": String(S.me.vote === id), onclick: () => tell({ k: "vote", game: id }) }, el("b", {}, m.name), el("span", {}, m.goal)); }))];
function coachScreen() {
  const m = man(), base = GAMES[S.game].manifest; let cls = S.me.cls, timer; const text = el("textarea", { maxLength: 400, value: S.me.text || "", placeholder: "Tell your toy how to play. Plain words are fine.", "aria-label": "Your plan" }), draft = () => { clearTimeout(timer); timer = setTimeout(() => tell({ k: "draft", text: text.value, cls }), 350); }; text.oninput = draft;
  const classes = m.classes.map((c) => btn({ className: "opt", "aria-pressed": String(c.id === cls), onclick: (e) => { cls = c.id; for (const b of classes) b.setAttribute("aria-pressed", String(b === e.currentTarget)); draft(); } }, el("b", {}, c.name), el("span", {}, c.desc)));
  const who = el("p", { className: "people chips" }, ...S.rivals.map((r) => el("i", { style: paint(r.color) }, `${r.color}${m.teams ? (r.team === S.me.team ? " (your side)" : "") : ""}`)));
  return [roleCard(), card(m.name, el("p", {}, m.goal), m.teams && !m.role && el("p", {}, `You're on ${teamName(base, S.me.team)}.`), el("div", { className: "classes" }, ...classes)),
    card(m.role ? `Your secret plan as ${m.noun}` : "Your secret plan", text, el("div", { className: "chips" }, ...m.ideas.map((t) => btn({ onclick: () => { text.value = text.value.trim() ? text.value.trim() + " " + t : t; draft(); } }, t))), el("p", { className: "dim" }, `It knows how to ${Object.values(m.actions).map((a) => a.label).join(", ")}. Call people by color:`), who),
    btn({ className: "go", onclick: () => { clearTimeout(timer); tell({ k: "lock", text: text.value, cls }); } }, "Lock it in")];
}
const lockedScreen = () => [roleCard(), card("Locked in", S.me.summary ? `Your toy understood: ${S.me.summary}` : "Your toy is reading your plan."), btn({ className: "soft", onclick: () => tell({ k: "unlock" }) }, "Change my plan")];
const playScreen = () => { const m = man(); return [roleCard(), card("It's out of your hands now", `You're the ${m.classes.find((c) => c.id === S.me.cls)?.name}.`, S.me.summary || "")]; };
const resultScreen = () => [card(S.phase === "podium" ? (S.me.rank === 1 ? "You won the party" : `You finished number ${S.me.rank}`) : S.me.place === 1 ? "You won that one" : `Number ${S.me.place} in that one`, el("p", { className: "huge" }, `+${S.me.gained ?? 0}`), `${points(S.me.score)}, number ${S.me.rank} overall.`)];

// A little 3D preview. The page works without it if three.js can't load.
async function startPreview(canvas, line) {
  stopPreview(); const mine = (preview = { on: true });
  try {
    hats ||= await import("./kit/hats.js"); const THREE = await import("three"), { makeToy } = await import("./kit/toys.js"), { liveHat } = await import("./kit/stage.js"); if (!mine.on) return; if (!hats.HATS.includes(me.hat)) me.hat = hats.HATS[0]; line.textContent = hats.hatName(me.hat);
    const r = (mine.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })), s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20), key = new THREE.DirectionalLight("#fff4e0", 3); key.position.set(2, 4, 3); s.add(key, new THREE.HemisphereLight("#ffffff", "#8fb5ab", 2.2)); const t = makeToy("figure", me.color, me.hat); s.add(t); cam.position.set(0, 1.35, 4); cam.lookAt(0, 0.82, 0);
    const w = canvas.clientWidth, h = canvas.clientHeight; r.setPixelRatio(Math.min(2, devicePixelRatio)); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); let last = performance.now();
    requestAnimationFrame(function loop(now) { if (!mine.on) return; const dt = Math.min(0.1, (now - last) / 1000); last = now; t.rotation.y = -Math.PI / 2 + Math.sin(now / 900) * 0.7; liveHat(t, dt); r.render(s, cam); requestAnimationFrame(loop); });
  } catch (e) { console.warn("no preview", e); line.textContent = me.hat || ""; }
}
function stopPreview() { if (preview) { preview.on = false; preview.r?.dispose(); preview.r?.forceContextLoss(); preview = null; } }
setInterval(() => { const b = document.querySelector(".bar"); if (!b) return; const k = endAt ? Math.max(0, (endAt - performance.now()) / total) : 0; b.firstChild.style.width = k * 100 + "%"; b.classList.toggle("hot", endAt - performance.now() < 10000); }, 200);
stayAwake();
if (/^[A-Z2-9]{4,8}$/.test(room)) connect(); else app.replaceChildren(codeForm());
addEventListener("hashchange", () => location.reload());
