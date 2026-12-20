// Phone: pick a look, pick or vote for games, coach in secret, watch your toy think, talk trash. The first person in runs the party from here.
import { joinRoom, stayAwake } from "./net.js";
import { GAMES } from "./engine/registry.js";
import { sideOf, teamName, COLORS } from "./engine/brain.js";
import { PALETTE, COLOR_IDS, inkOn } from "./kit/palette.js";
const app = document.querySelector("#app"), room = location.hash.slice(1).toUpperCase();
const store = { get: (k) => { try { return localStorage.getItem("toyparty-" + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem("toyparty-" + k, v); } catch {} } };
const el = (tag, o = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(o)) k === "style" ? Object.entries(v).forEach(([a, b]) => e.style.setProperty(a, b)) : k in e ? (e[k] = v) : e.setAttribute(k, v); e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e; };
const btn = (o, ...k) => el("button", { type: "button", ...o }, ...k), paint = (c) => ({ "--s": PALETTE[c], "--t": inkOn(c) });
let pid = store.get("pid"); if (!pid) store.set("pid", (pid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("")));
let me = { name: store.get("name") || "", color: store.get("color"), hat: store.get("hat") }, S = null, link = null, drawn = "", ready = false, endAt = 0, total = 1, preview = null, hats = null;
let hostOpen = false, doing = { a: null, label: "" }, talk = store.get("talk") || "", talkSent = null, emoteAt = 0;
const tab = Math.random().toString(36).slice(2); // tells this page from another tab on the same phone
const panel = el("div", { className: "hostpanel" }); // the host's controls live outside the redrawn screen, so they never wipe what's being typed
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
  if (talk && talkSent !== talk) sendTalk();
  if (!slot) return; if (slot.round !== S.round || slot.phase !== S.phase || (slot.phase === "coach" && slot.game !== S.game)) { slot = null; return; } const { k, game, text, target } = slot;
  if (k === "vote" ? S.me.vote !== game : k === "unlock" ? S.me.locked : !S.me.locked && (k === "lock" || S.me.text !== text || S.me.target !== target)) link.send({ k, game, text, target, round: S.round });
}
const save = () => { for (const k of ["name", "color", "hat"]) if (me[k]) store.set(k, me[k]); };
const sendTalk = () => { talkSent = talk; store.set("talk", talk); link.send({ k: "talk", text: talk }); };
const host = (d) => link.send({ k: "host", ...d });

function connect() {
  link = joinRoom(room, () => ({ pid, tab, ...me }), {
    msg(d) {
      if (d.k === "full") { link.close(); return note("This party is full. Ten is the limit.", again("Try again")); }
      if (d.k === "moved") { link.close(); say(""); return note("You're playing in another tab.", again("Play here instead")); }
      if (d.k === "booted") { link.close(); say(""); S = null; return booted(d.ms); }
      if (d.k === "doing") { doing = d; showDoing(); }
      if (d.k === "state") { got(d); if (fresh) { fresh = false; resend(); } }
    },
    status(s) { if (s !== "linked") fresh = true; if (s === "linked") { store.set("room", room); say(""); } else say({ "no-room": S ? "Looking for the party" : `Can't find party ${room}. Check the code on the big screen`, full: "The party is full right now", "no-host": "Waiting for the big screen", offline: "Reconnecting" }[s] || "Trying again"); } });
}
const again = (t) => btn({ className: "go", onclick: () => { S = null; fresh = true; note("Connecting"); connect(); } }, t);
/** Taken out by the host: a short wait, then one press to come back. */
function booted(ms) {
  const b = again("Rejoin"), until = performance.now() + ms; b.disabled = true; note("The host took you out of the party.", el("p", { className: "dim" }, "You can come back in a few seconds."), b);
  const tick = () => { const left = Math.ceil((until - performance.now()) / 1000); if (left > 0) { b.textContent = `Rejoin in ${left}`; setTimeout(tick, 250); } else { b.textContent = "Rejoin"; b.disabled = false; } }; tick();
}
let lastPhase = "";
function got(d) {
  if (d.phase !== lastPhase) { lastPhase = d.phase; if ((d.phase === "choose" && d.mine) || d.phase === "coach") hostOpen = false; } // the host has their own choice to make: get the panel out of the way
  S = d; me = { ...me, color: d.me.color, hat: d.me.hat, name: ready || d.phase !== "lobby" ? d.me.name : me.name || (d.me.name === "Player" ? "" : d.me.name) };
  if (d.ms > 0) { const e = performance.now() + d.ms; if (Math.abs(e - endAt) > 1500) { endAt = e; total = d.ms; } } else endAt = 0;
  if (d.phase !== "play") doing = { a: null, label: "" };
  document.documentElement.style.setProperty("--c", PALETTE[me.color]); document.documentElement.style.setProperty("--on", inkOn(me.color)); draw(); drawPanel();
}
const points = (n) => `${n} point${n === 1 ? "" : "s"}`;
/** Your name, your points, a way to invite people, and the host's controls if they're yours. */
const badge = () => el("div", { className: "topline" }, el("div", { className: "me" }, me.name || "You", el("small", {}, S.phase === "lobby" ? me.color : points(S.me.score || 0))),
  btn({ className: "mini", onclick: share }, "Invite"), S.host && btn({ className: "mini" + (hostOpen ? " on" : ""), "aria-expanded": String(hostOpen), onclick: () => { hostOpen = !hostOpen; drawn = ""; draw(); drawPanel(); } }, "Host"));
async function share() {
  const url = location.origin + location.pathname + "#" + room, data = { title: "Toy Party", text: `Join my Toy Party. Code ${room}`, url };
  try { if (navigator.share) return await navigator.share(data); } catch (e) { if (e?.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(url); toast("Link copied. Paste it to your friends"); } catch { toast(url); }
}
function toast(t) { const e = document.body.appendChild(el("div", { className: "toast", role: "status" }, t)); setTimeout(() => e.remove(), 3000); }

/** Redraw only when the screen really changes, so typing is never interrupted. */
function draw() {
  const key = JSON.stringify([S.phase, S.game, S.round, S.me.locked, S.phase === "lobby" || (!ready && !store.get("name")) ? [ready, S.taken, me.color, me.hat] : 0, S.phase === "choose" ? [S.me.vote, S.mine, S.chooser, S.options] : 0, S.phase === "coach" ? 0 : S.me.score, S.me.summary, S.host, hostOpen]); if (key === drawn) return; drawn = key;
  if (S.phase !== "lobby" || ready) stopPreview(); const bar = () => el("div", { className: "bar" }, el("i"));
  const naming = !ready && S.phase !== "lobby" && !store.get("name"); // new mid-party: make a toy first
  const screens = { lobby: ready ? waiting : dress, choose: chooseScreen, coach: S.me.locked ? lockedScreen : coachScreen, demo: () => [S.game && roleCard(), card("Eyes on the big screen", "Here's how the next game works.")], play: playScreen, results: resultScreen, podium: resultScreen, wait: () => [card("You're in", "You'll join from the next game. Watch the big screen."), talkCard()] };
  app.replaceChildren(...[badge(), S.host && hostOpen ? panel : null, ...(["choose", "coach"].includes(S.phase) && !naming ? [bar()] : []), ...(naming ? dress() : (screens[S.phase] || screens.wait)())].filter(Boolean));
}
const man = () => sideOf(GAMES[S.game].manifest, S.me.team), roleCard = () => { const m = man(); return m.role && el("section", { className: "card role", style: { "--r": m.color } }, el("h2", {}, m.role), el("p", {}, m.job)); };
const card = (h, ...k) => el("section", { className: "card" }, el("h2", {}, h), ...k.map((x) => (typeof x === "string" ? el("p", {}, x) : x)));

/** The host's panel: how games get picked, moving things along, ending, and taking people out. */
function drawPanel() {
  if (!S?.host) return; const ph = S.phase, inParty = !["lobby", "podium"].includes(ph);
  const modes = [["host", "I pick"], ["vote", "Everyone votes"], ["turns", "Take turns"]].map(([k, t]) => btn({ className: "opt slim", "aria-pressed": String(S.pick === k), onclick: () => host({ do: "mode", pick: k }) }, t));
  const people = (S.people || []).filter((p) => p.pid !== pid).map((p) => el("div", { className: "prow" }, el("i", { style: paint(p.color) }, p.name), el("small", {}, p.cpu ? "CPU" : p.online ? "" : "away"), btn({ className: "mini", onclick: (e) => { e.currentTarget.disabled = true; host({ do: "boot", pid: p.pid }); } }, p.cpu ? "Remove" : "Boot")));
  panel.replaceChildren(el("h2", {}, "Host controls"), el("p", { className: "dim" }, "Who picks the next game"), el("div", { className: "modes" }, ...modes),
    el("div", { className: "row" }, ph === "lobby" && btn({ className: "go", disabled: S.count < 2, onclick: () => host({ do: "start" }) }, S.count < 2 ? "Waiting for one more" : "Start the party"),
      ph === "podium" && btn({ className: "go", onclick: () => host({ do: "start" }) }, "New party"),
      ["demo", "coach", "results"].includes(ph) && btn({ className: "soft", onclick: () => host({ do: "skip" }) }, ph === "coach" ? "Start the game now" : "Skip ahead"),
      ph === "play" && btn({ className: "soft", onclick: () => host({ do: "endgame" }) }, "End this game now")),
    inParty && btn({ className: "soft warn", onclick: (e) => { const b = e.currentTarget; if (b.dataset.armed) host({ do: "endparty" }); else { b.dataset.armed = "1"; b.textContent = "Tap again to end the party"; setTimeout(() => { delete b.dataset.armed; b.textContent = "End the party"; }, 3500); } } }, "End the party"),
    people.length ? el("p", { className: "dim" }, "Players") : null, ...people);
}

function dress() {
  const send = () => { save(); link.send({ k: "me", ...me }); }, name = el("input", { type: "text", maxLength: 12, placeholder: "Your name", value: me.name, autocomplete: "off", "aria-label": "Your name" }); name.oninput = () => (me.name = name.value); name.onchange = send;
  const canvas = el("canvas", { "aria-label": "Your toy" }), hatLine = el("p", {}, ""), step = (n) => { if (!hats) return; const i = hats.HATS.indexOf(me.hat); me.hat = hats.HATS[(i + n + hats.HATS.length) % hats.HATS.length]; send(); };
  startPreview(canvas, hatLine);
  return [card("Make your toy", name, el("div", { className: "swatches" }, ...COLOR_IDS.map((c) => btn({ style: paint(c), disabled: S.taken.includes(c), "aria-pressed": String(c === me.color), onclick: () => { me.color = c; send(); } }, c))), el("div", { className: "hat" }, btn({ onclick: () => step(-1) }, "Prev hat"), canvas, btn({ onclick: () => step(1) }, "Next hat"), hatLine)),
    btn({ className: "go", onclick: () => { if (!me.name.trim()) return name.focus(); ready = true; send(); drawn = ""; draw(); } }, "I'm ready"), el("p", { className: "fine" }, "Plans are saved without your name, to help balance the games.")];
}
const waiting = () => [card("You're in the box", S.host ? "You're the host. Start the party when everyone's in." : `Watch the big screen. ${S.hostName || "The host"} starts the party.`), S.host && !hostOpen && btn({ className: "go", disabled: S.count < 2, onclick: () => host({ do: "start" }) }, S.count < 2 ? "Waiting for one more" : "Start the party"), btn({ className: "soft", onclick: share }, "Invite people"), talkCard(), btn({ className: "soft", onclick: () => { ready = false; draw(); } }, "Change my toy")];
function chooseScreen() {
  if (!S.mine) return [card(`${S.chooser || "Someone"} is picking`, "The next game is theirs to choose. Watch the big screen.")];
  return [card(S.pick === "vote" ? "Vote for the next game" : "Your pick", ...S.options.map((id) => { const m = GAMES[id].manifest; return btn({ className: "opt", "aria-pressed": String(S.me.vote === id), onclick: () => tell({ k: "vote", game: id }) }, el("b", {}, m.name), el("span", {}, m.goal)); }))];
}
/** Whom a target chip can name: everyone else in this game, or only the other side in a team game. */
const targets = (m) => S.rivals.filter((r) => !m.teams || r.team !== S.me.team);
/** The example plans name colors. Point them at whoever is in first (on the other side in a team game), so the obvious plan is to go after the leader. */
function leaderColor(m) { const t = [...targets(m)].sort((a, b) => b.score - a.score); return t[0]?.color || null; }
const COLOR_RE = new RegExp(`\\b(${COLORS.join("|")})\\b`, "gi");
const aimAt = (text, c) => (c ? text.replace(COLOR_RE, (w) => (w[0] === w[0].toUpperCase() ? c[0].toUpperCase() + c.slice(1) : c)) : text);
function coachScreen() {
  const m = man(), base = GAMES[S.game].manifest; let timer, target = S.me.target || null;
  const text = el("textarea", { maxLength: 400, value: S.me.text || "", placeholder: "Tell your toy how to play. Plain words are fine.", "aria-label": "Your plan" }), draft = () => { clearTimeout(timer); timer = setTimeout(() => tell({ k: "draft", text: text.value, target }), 350); }; text.oninput = draft;
  const lead = leaderColor(m), first = Math.max(0, ...S.rivals.map((r) => r.score)), pool = targets(m);
  const pick = (c) => { target = c; for (const b of chips) b.setAttribute("aria-pressed", String(b.dataset.c === (c || ""))); draft(); };
  const chips = [btn({ className: "opt slim", "data-c": "", "aria-pressed": String(!target), onclick: () => pick(null) }, "Anyone"), ...pool.map((r) => btn({ className: "tgt", "data-c": r.color, style: paint(r.color), "aria-pressed": String(target === r.color), onclick: () => pick(r.color) }, r.name, el("small", {}, r.score === first && first > 0 ? "in 1st" : r.color)))];
  return [roleCard(), card(m.name, el("p", {}, m.goal), m.teams && !m.role && el("p", {}, `You're on ${teamName(base, S.me.team)}.`)),
    card(m.role ? `Your secret plan as ${m.noun}` : "Your secret plan", text, el("div", { className: "chips" }, ...m.ideas.map((t) => aimAt(t, lead)).map((t) => btn({ onclick: () => { text.value = text.value.trim() ? text.value.trim() + " " + t : t; draft(); } }, t))), el("p", { className: "dim" }, `It knows how to ${Object.values(m.actions).map((a) => a.label).join(", ")}.`)),
    pool.length ? card("Go after", el("div", { className: "targets" }, ...chips), el("p", { className: "dim" }, "One tap. Your toy hunts them down where the game allows it.")) : null,
    talkCard(), btn({ className: "go", onclick: () => { clearTimeout(timer); tell({ k: "lock", text: text.value, target }); } }, "Lock it in")];
}
/** A line your toy says out loud when things go its way. Kept between games. */
function talkCard() {
  const t = el("input", { type: "text", maxLength: 40, value: talk, placeholder: "Too easy!", autocomplete: "off", "aria-label": "Trash talk" });
  t.onchange = () => { talk = t.value.trim(); sendTalk(); };
  return card("Trash talk", el("p", { className: "dim" }, "Your toy shouts this when it scores, takes the lead or knocks someone."), t);
}
const lockedScreen = () => [roleCard(), card("Locked in", S.me.summary ? `Your toy understood: ${S.me.summary}` : "Your toy is reading your plan."), btn({ className: "soft", onclick: () => tell({ k: "unlock" }) }, "Change my plan")];
/** Your own words, with the ones behind what your toy is doing right now lit up. */
function marked(text, quotes, act) {
  const lo = text.toLowerCase(), spans = [];
  for (const q of quotes || []) if (q.action === act) { const i = lo.indexOf(q.text.toLowerCase()); if (i >= 0) spans.push([i, i + q.text.length]); }
  spans.sort((a, b) => a[0] - b[0]); const out = []; let at = 0; for (const [a, b] of spans) { if (a < at) continue; out.push(text.slice(at, a), el("mark", {}, text.slice(a, b))); at = b; } out.push(text.slice(at)); return out;
}
function showDoing() {
  const d = document.querySelector("#doing"), plan = document.querySelector("#plan"); if (!d || !S) return;
  d.textContent = doing.label ? `Right now: ${doing.label}` : "Getting going"; if (plan) plan.replaceChildren(...(S.me.text ? marked(S.me.text, S.me.quotes, doing.a) : [el("i", {}, "No plan. It plays its own game.")]));
}
const EMOTES = ["Ha!", "Oops", "Come on!", "Nooo", "Too easy", "GG"];
function emote(t) { const now = performance.now(); if (!t || now - emoteAt < 3500) return; emoteAt = now; link.send({ k: "emote", text: t }); for (const b of document.querySelectorAll(".emotes button")) { b.disabled = true; setTimeout(() => (b.disabled = false), 3500); } }
const playScreen = () => {
  const own = el("input", { type: "text", maxLength: 40, placeholder: "Say something", autocomplete: "off", "aria-label": "Say something" });
  const out = [roleCard(), card("Your toy", el("p", { id: "doing", className: "doing" }, ""), el("p", { id: "plan", className: "plan" }, ""), S.me.summary && el("p", { className: "dim" }, S.me.summary)),
    card("Shout", el("div", { className: "emotes" }, ...EMOTES.map((t) => btn({ onclick: () => emote(t) }, t))), el("form", { className: "say", onsubmit: (e) => { e.preventDefault(); emote(own.value.trim()); own.value = ""; } }, own, el("button", { type: "submit", className: "soft" }, "Say")))];
  setTimeout(showDoing); return out;
};
const resultScreen = () => [card(S.phase === "podium" ? (S.me.rank === 1 ? "You won the party" : `You finished number ${S.me.rank}`) : S.me.place === 1 ? "You won that one" : `Number ${S.me.place} in that one`, el("p", { className: "huge" }, `+${S.me.gained ?? 0}`), `${points(S.me.score)}, number ${S.me.rank} overall.`),
  card("Shout", el("div", { className: "emotes" }, ...EMOTES.map((t) => btn({ onclick: () => emote(t) }, t))))];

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
