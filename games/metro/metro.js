import { API_BASE, setPlayerId, bindRevealButton } from "/utils.js";
import { PAGE, MAP_AREA, LINES, STATIONS } from "./stations.js";

// A browser can still have the previous version of this page cached while
// fetching this newer script. That old page lacks the elements this script
// needs, so reload once to get the current page instead of breaking.
const STALE_KEY = "dmj-metro-stale-reload";
if (!document.getElementById("map") || !document.getElementById("share")) {
    if (!sessionStorage.getItem(STALE_KEY)) {
        sessionStorage.setItem(STALE_KEY, "1");
        location.reload();
    }
    throw new Error("Metro List: cached page is out of date");
}
sessionStorage.removeItem(STALE_KEY);

const SVG_NS = "http://www.w3.org/2000/svg";
const VISITED_KEY = "dmj-metro-visited";
const PLAYER_KEY = "dmj-player-id"; // shared with The Daily Board
const TOTAL = Object.keys(STATIONS).length;

// ===================================================================
// Persistence: localStorage first, mirrored to the backend by player ID
// ===================================================================

function generatePlayerId() {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return Array.from(arr, b => chars[b % chars.length]).join("");
}

function getOrCreatePlayerId() {
    let id = null;
    try { id = localStorage.getItem(PLAYER_KEY); } catch (e) { /* storage blocked */ }
    if (!id || !/^[A-Za-z0-9]{16}$/.test(id)) {
        id = generatePlayerId();
        try { localStorage.setItem(PLAYER_KEY, id); } catch (e) { /* storage blocked */ }
    }
    return id;
}

function cleanIds(list) {
    return Array.isArray(list) ? list.filter(id => typeof id === "string" && STATIONS[id]) : [];
}

function loadLocal() {
    try {
        const raw = JSON.parse(localStorage.getItem(VISITED_KEY) || "null");
        if (raw && Array.isArray(raw.visited)) {
            return { visited: new Set(cleanIds(raw.visited)), lastUpdated: String(raw.last_updated || "") };
        }
    } catch (e) { /* corrupt or blocked: start fresh */ }
    return { visited: new Set(), lastUpdated: "" };
}

function saveLocal() {
    try {
        localStorage.setItem(VISITED_KEY, JSON.stringify({
            visited: [...state.visited],
            last_updated: state.lastUpdated,
        }));
    } catch (e) { /* storage blocked: backend copy still works */ }
}

let playerId = getOrCreatePlayerId();
const state = loadLocal();
let pushTimer = null;

async function pushRemote(keepalive = false) {
    clearTimeout(pushTimer);
    pushTimer = null;
    if (!state.lastUpdated) return;
    try {
        await fetch(API_BASE + "/metro/visited", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                player_id: playerId,
                visited: [...state.visited],
                last_updated: state.lastUpdated,
            }),
            keepalive,
        });
    } catch (e) { /* best-effort */ }
}

function schedulePush() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pushRemote, 700);
}

function adoptRemote(remote) {
    state.visited = new Set(cleanIds(remote.visited));
    state.lastUpdated = remote.last_updated || "";
    saveLocal();
    refreshAll();
}

// Last-write-wins against the server copy, like the Daily Board stats sync.
async function syncRemote() {
    try {
        const resp = await fetch(API_BASE + "/metro/visited/" + playerId);
        if (resp.ok) {
            const remote = await resp.json();
            if ((remote.last_updated || "") > state.lastUpdated) adoptRemote(remote);
            else if (state.lastUpdated > (remote.last_updated || "")) pushRemote();
        } else if (resp.status === 404) {
            pushRemote();
        }
    } catch (e) { /* offline: local copy is still authoritative */ }
}

function toggleVisited(id) {
    if (state.visited.has(id)) state.visited.delete(id);
    else state.visited.add(id);
    state.lastUpdated = new Date().toISOString();
    saveLocal();
    refreshStation(id);
    refreshCounts();
    refreshSearchResults();
    schedulePush();
}

window.addEventListener("pagehide", () => { if (pushTimer) pushRemote(true); });
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && pushTimer) pushRemote(true);
    else if (document.visibilityState === "visible") syncRemote();
});

// ===================================================================
// Map (SVG adapted from WMATA's official map) + station overlay
// ===================================================================

const viewportEl = document.getElementById("viewport");
const stage = document.getElementById("stage");
const mapImg = document.getElementById("map");
const overlay = document.getElementById("overlay");
const loadingEl = document.getElementById("loading");

for (const el of [stage, mapImg, overlay]) {
    el.style.width = PAGE.w + "px";
    el.style.height = PAGE.h + "px";
}
overlay.setAttribute("viewBox", `0 0 ${PAGE.w} ${PAGE.h}`);

function svgEl(tag, attrs, parent) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (parent) parent.appendChild(node);
    return node;
}

const stationEls = {};
const fxLayer = svgEl("g", { class: "fx" });
const overlayDefs = svgEl("defs", {}, overlay);

// ---- Gleam: a white bar sweeps across each visited station's gold dot now
// and then. Every station keeps its own steady rhythm, a different one from
// its neighbours (like Christmas lights whose bulbs blink at different rates),
// so the gleams wander across the map instead of flashing together.
// Each station's period and sweep time come from a wide, flat normal
// distribution (mean, spread), clamped so no station is absurdly fast or slow.
const GLEAM_PERIOD = { mean: 6000, sd: 1800, min: 3000, max: 10000 };
const GLEAM_SWEEP = { mean: 1200, sd: 250, min: 700, max: 1800 };
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const gleams = {}; // id -> { bar, dist, anim }

// Stable pseudo-random numbers per station (FNV-1a), so a station's rhythm
// is the same on every visit.
function stationRandom(id, salt) {
    let h = 2166136261;
    for (const ch of salt + id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return (h >>> 0) / 4294967296;
}

// Ray sets, in units of the dot's radius: a wide ray, then thinner ones
// trailing it. About 40% of stations get 1 ray, 50% get 2 and 10% get 3.
const GLEAM_RAYS = [
    [{ w: 0.5, gap: 0 }],
    [{ w: 0.5, gap: 0 }, { w: 0.2, gap: 0.28 }],
    [{ w: 0.45, gap: 0 }, { w: 0.2, gap: 0.24 }, { w: 0.12, gap: 0.2 }],
];
const GLEAM_RAY_ODDS = [0.4, 0.5, 0.1];
const GLEAM_GAP_SCALE = { mean: 1, sd: 0.35, min: 0.4, max: 1.9 };
function gleamRayCount(id) {
    let u = stationRandom(id, "rays");
    for (let i = 0; i < GLEAM_RAY_ODDS.length; i++) {
        if ((u -= GLEAM_RAY_ODDS[i]) < 0) return i + 1;
    }
    return 1;
}

// Normally distributed value per station (Box-Muller over two stable hashes).
function stationNormal(id, salt, { mean, sd, min, max }) {
    const u1 = Math.max(stationRandom(id, salt + "-a"), 1e-9), u2 = stationRandom(id, salt + "-b");
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return Math.min(max, Math.max(min, mean + z * sd));
}

function addGleam(g, id, s) {
    const R = s.d / 2 + 0.6;
    const clipId = "gleam-clip-" + id;
    const clip = svgEl("clipPath", { id: clipId }, overlayDefs);
    svgEl("circle", { cx: s.x, cy: s.y, r: R }, clip);
    const slant = R * 0.9;
    const wrap = svgEl("g", { class: "gleam", "clip-path": `url(#${clipId})` }, g);
    // Slanted rays of light that start just left of the dot (clipped away, so
    // invisible) and sweep right. Each station gets its own number of rays.
    // The gaps between rays vary too, each scaled by its own factor.
    const rays = GLEAM_RAYS[gleamRayCount(id) - 1].map((r, i) => ({
        w: R * r.w,
        gap: R * r.gap * stationNormal(id, "gap" + i, GLEAM_GAP_SCALE),
    }));
    const total = rays.reduce((t, r) => t + r.gap + r.w, 0);
    const bar = svgEl("g", { class: "gleam-bar" }, wrap);
    let x = s.x - R - total - slant;
    const top = s.y - R, bottom = s.y + R;
    for (const r of rays) {
        x += r.gap;
        svgEl("polygon", { points: `${x},${bottom} ${x + slant},${top} ${x + slant + r.w},${top} ${x + r.w},${bottom}` }, bar);
        x += r.w;
    }
    gleams[id] = { bar, dist: R * 2 + total + slant, anim: null };
}

function setGleam(id, on) {
    const gl = gleams[id];
    if (!gl) return;
    on = on && !reduceMotion.matches;
    if (on && !gl.anim) {
        const period = stationNormal(id, "period", GLEAM_PERIOD);
        // Each station's bar also crosses at its own speed.
        const sweepMs = stationNormal(id, "sweep", GLEAM_SWEEP);
        const sweep = sweepMs / period;
        const done = `translateX(${gl.dist}px)`;
        gl.anim = gl.bar.animate([
            { transform: "translateX(0)", offset: 0, easing: "cubic-bezier(.45,0,.55,1)" },
            { transform: done, offset: sweep },
            { transform: done, offset: 1 },
        ], { duration: period, iterations: Infinity, iterationStart: stationRandom(id, "phase") });
    } else if (!on && gl.anim) {
        gl.anim.cancel();
        gl.anim = null;
    }
}
reduceMotion.addEventListener?.("change", () => {
    for (const id of Object.keys(gleams)) {
        setGleam(id, false);
        setGleam(id, state.visited.has(id));
    }
});

function renderOverlay() {
    for (const [id, s] of Object.entries(STATIONS)) {
        const g = svgEl("g", { class: "station", "data-id": id }, overlay);
        svgEl("circle", { cx: s.x, cy: s.y, r: Math.max(10, s.d / 2 + 4), class: "hit" }, g);
        svgEl("circle", { cx: s.x, cy: s.y, r: s.d / 2 + 0.6, class: "mark" }, g);
        addGleam(g, id, s);
        svgEl("title", {}, g).textContent = s.name;
        stationEls[id] = g;
    }
    overlay.appendChild(fxLayer);
}

// The map is a static SVG (games/metro/map.svg, built from WMATA's PDF by
// utils/metro_map_svg.py). Being vector, the browser re-rasterizes it crisply
// at whatever zoom it settles on; its own prefers-color-scheme block
// switches it between light and dark.
async function loadMap() {
    try {
        if (!mapImg.complete) {
            await new Promise((res, rej) => {
                mapImg.addEventListener("load", res, { once: true });
                mapImg.addEventListener("error", rej, { once: true });
            });
        }
        if (!mapImg.naturalWidth) throw new Error("map image is empty");
        await mapImg.decode().catch(() => {});
        loadingEl.classList.add("hidden");
    } catch (e) {
        console.error("Metro map failed to load", e);
        loadingEl.innerHTML = "";
        const msg = document.createElement("p");
        msg.textContent = "Couldn't load the map. Check your connection and refresh.";
        loadingEl.append(msg);
    }
}

// The stage is always its own GPU layer (.layer → will-change), so moving it
// only re-composites the already-drawn map. Redrawing the map is the slow
// part (~12 ms on a phone, a whole frame), so it only happens once the map
// has come to rest after the zoom changed by more than RERASTER_RATIO since
// the last redraw: smaller zooms keep the slightly stretched or shrunk copy.
// Benchmarked on a phone against redrawing on every stop (the hitch) and
// never redrawing (much worse): this was the smoothest.
const RERASTER_RATIO = 1.5;
let rasterScale = null; // zoom the layer was last drawn at
let settleTimer = null;
function markMoving() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 160);
}

function settle() {
    if (pointers.size || motion) {
        settleTimer = setTimeout(settle, 160);
        return;
    }
    if (rasterScale === null) {
        rasterScale = cam.s;
        return;
    }
    const ratio = cam.s / rasterScale;
    if (ratio > RERASTER_RATIO || ratio < 1 / RERASTER_RATIO) {
        // Drop the layer for a couple of frames so it's redrawn sharp at the
        // current zoom, then promote it again.
        rasterScale = cam.s;
        stage.classList.remove("layer");
        requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.add("layer")));
    }
}

function refreshStation(id) {
    const on = state.visited.has(id);
    stationEls[id].classList.toggle("visited", on);
    setGleam(id, on);
}

function refreshCounts() {
    document.getElementById("count").textContent = `${state.visited.size}/${TOTAL}`;
    if (isPanelOpen()) renderProgress();
}

function refreshAll() {
    for (const id of Object.keys(STATIONS)) refreshStation(id);
    refreshCounts();
    refreshSearchResults();
}

// ===================================================================
// Camera: CSS transform on the stage (screen = map * s + t)
// ===================================================================

const cam = { s: 1, tx: 0, ty: 0 };
let minS = 0.2, maxS = 14;

function viewSize() {
    return { w: viewportEl.clientWidth || innerWidth, h: viewportEl.clientHeight || innerHeight };
}

// Allowed translation range at scale s: keep at least half the screen
// covered by the map.
function bounds(s = cam.s) {
    const { w, h } = viewSize();
    return { minX: w / 2 - PAGE.w * s, maxX: w / 2, minY: h / 2 - PAGE.h * s, maxY: h / 2, w, h };
}

function clampCam() {
    cam.s = Math.min(maxS, Math.max(minS, cam.s));
    const b = bounds();
    cam.tx = Math.min(b.maxX, Math.max(b.minX, cam.tx));
    cam.ty = Math.min(b.maxY, Math.max(b.minY, cam.ty));
}

// clamp = false lets touch gestures and momentum go past the edges (they
// rubber-band and spring back themselves).
function applyCamera(clamp = true) {
    if (clamp) clampCam();
    stage.style.transform = `translate(${cam.tx}px, ${cam.ty}px) scale(${cam.s})`;
    markMoving();
}

function fitAll() {
    const { w, h } = viewSize();
    const aw = MAP_AREA.x1 - MAP_AREA.x0, ah = MAP_AREA.y1 - MAP_AREA.y0;
    const s = Math.min(w / aw, h / ah);
    minS = s * 0.6;
    cam.s = s;
    cam.tx = w / 2 - ((MAP_AREA.x0 + MAP_AREA.x1) / 2) * s;
    cam.ty = h / 2 - ((MAP_AREA.y0 + MAP_AREA.y1) / 2) * s;
    applyCamera();
}

function zoomAt(sx, sy, factor) {
    stopMotion();
    const px = (sx - cam.tx) / cam.s, py = (sy - cam.ty) / cam.s;
    cam.s = Math.min(maxS, Math.max(minS, cam.s * factor));
    cam.tx = sx - px * cam.s;
    cam.ty = sy - py * cam.s;
    applyCamera();
}

let anim = null;
function flyTo(x, y, s) {
    stopMotion();
    cancelAnimationFrame(anim);
    const { w, h } = viewSize();
    const from = { s: cam.s, cx: (w / 2 - cam.tx) / cam.s, cy: (h / 2 - cam.ty) / cam.s };
    const start = performance.now(), dur = 550;
    const step = now => {
        const t = Math.min(1, (now - start) / dur);
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        cam.s = Math.exp(Math.log(from.s) + (Math.log(s) - Math.log(from.s)) * e);
        const cx = from.cx + (x - from.cx) * e, cy = from.cy + (y - from.cy) * e;
        cam.tx = w / 2 - cx * cam.s;
        cam.ty = h / 2 - cy * cam.s;
        applyCamera();
        if (t < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
}

function pulse(id) {
    const s = STATIONS[id];
    const ring = svgEl("circle", { cx: s.x, cy: s.y, r: s.d / 2, class: "pulse" }, fxLayer);
    setTimeout(() => ring.remove(), 1800);
}

function focusStation(id) {
    const s = STATIONS[id];
    flyTo(s.x, s.y, Math.max(cam.s, 3.2));
    setTimeout(() => pulse(id), 400);
}

// Stations near a screen point, nearest first. `slop` is the forgiveness
// radius in screen pixels, so fingers can hit markers only a few px wide.
function stationsNear(sx, sy, slop) {
    const px = (sx - cam.tx) / cam.s, py = (sy - cam.ty) / cam.s;
    const r = slop / cam.s;
    const hits = [];
    for (const [id, s] of Object.entries(STATIONS)) {
        const dist = Math.hypot(s.x - px, s.y - py);
        if (dist <= Math.max(r, s.d / 2 + 2)) hits.push({ id, dist, onMarker: dist <= s.d / 2 + 2 });
    }
    return hits.sort((a, b) => a.dist - b.dist);
}

// A tap toggles the station under it. If a fat-finger tap lands between
// several stations, zoom in on that spot instead of guessing.
function handleTap(sx, sy, pointerType) {
    const touch = pointerType !== "mouse";
    const hits = stationsNear(sx, sy, touch ? 22 : 10);
    if (!hits.length) {
        if (touch) handleDoubleTap(sx, sy);
        return;
    }
    lastTap = null;
    const best = hits[0];
    const ambiguous = hits.length > 1 && !best.onMarker && hits[1].dist < best.dist * 1.8;
    if (ambiguous) {
        const px = (sx - cam.tx) / cam.s, py = (sy - cam.ty) / cam.s;
        flyTo(px, py, Math.min(maxS, cam.s * 2.5));
        return;
    }
    toggleVisited(best.id);
    if (state.visited.has(best.id)) pulse(best.id);
}

// Touch double-tap on empty map zooms in (mobile browsers don't send
// dblclick with touch-action: none).
let lastTap = null;
let lastTouchAt = 0;
function handleDoubleTap(sx, sy) {
    const now = performance.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(sx - lastTap.x, sy - lastTap.y) < 30) {
        lastTap = null;
        const px = (sx - cam.tx) / cam.s, py = (sy - cam.ty) / cam.s;
        flyTo(px, py, Math.min(maxS, cam.s * 2));
    } else {
        lastTap = { x: sx, y: sy, t: now };
    }
}

// ===================================================================
// Touch physics, iOS style: drags follow the finger 1:1, resist past the
// edges (rubber band), and a flick keeps gliding at the speed it was
// released, decelerating like a UIScrollView. Overshoot springs back.
// ===================================================================

const DECEL = 0.998;         // velocity kept per ms (UIScrollView "normal")
const SPRING_W = 0.014;      // bounce-back spring, rad/ms (critically damped)
const MAX_V = 8;             // px/ms cap on fling speed
let motion = null;           // { vx, vy, fx, fy, sTarget }
let motionRaf = null;
let motionLast = 0;

function stopMotion() {
    cancelAnimationFrame(motionRaf);
    motionRaf = null;
    motion = null;
}

// Move x by d inside [min, max]; whatever goes past the edge is damped,
// harder the further out it already is (k sets how stiff).
function resistMove(x, d, min, max, k) {
    if (d > 0 && x + d > max) {
        const inside = Math.max(0, max - x);
        const base = x + inside;
        return base + (d - inside) * 0.55 / (1 + (base - max) / k);
    }
    if (d < 0 && x + d < min) {
        const inside = Math.min(0, min - x);
        const base = x + inside;
        return base + (d - inside) * 0.55 / (1 + (min - base) / k);
    }
    return x + d;
}

function panBy(dx, dy) {
    const b = bounds();
    cam.tx = resistMove(cam.tx, dx, b.minX, b.maxX, b.w * 0.12);
    cam.ty = resistMove(cam.ty, dy, b.minY, b.maxY, b.h * 0.12);
}

// Pinch zoom about a screen point, rubber-banding past min/max zoom.
function scaleAt(sx, sy, factor) {
    const px = (sx - cam.tx) / cam.s, py = (sy - cam.ty) / cam.s;
    const ls = resistMove(Math.log(cam.s), Math.log(factor), Math.log(minS), Math.log(maxS), 0.12);
    cam.s = Math.exp(ls);
    cam.tx = sx - px * cam.s;
    cam.ty = sy - py * cam.s;
}

// One axis of the glide: friction inside the bounds, a critically damped
// spring once outside. Returns true while still moving.
function stepAxis(pos, v, min, max, dt) {
    const out = pos > max ? pos - max : pos < min ? pos - min : 0;
    if (out) {
        v += (-SPRING_W * SPRING_W * out - 2 * SPRING_W * v) * dt;
        pos += v * dt;
        const nowOut = pos > max ? pos - max : pos < min ? pos - min : 0;
        if (Math.abs(nowOut) < 0.3 && Math.abs(v) < 0.02) return { pos: out > 0 ? max : min, v: 0, moving: false };
        // Crossing back inside the edge ends the bounce rather than sailing on.
        if (!nowOut || Math.sign(nowOut) !== Math.sign(out)) return { pos: out > 0 ? max : min, v: 0, moving: false };
        return { pos, v, moving: true };
    }
    v *= Math.pow(DECEL, dt);
    pos += v * dt;
    return { pos, v, moving: Math.abs(v) > 0.01 || pos > max || pos < min };
}

function motionFrame(now) {
    // A frame's timestamp is when the frame began, which can be earlier than
    // the performance.now() taken when the motion started (e.g. wheel events
    // are delivered at the start of a frame). Count the first frame as one
    // 60Hz frame rather than as zero or negative time, which used to end the
    // glide/zoom before it moved.
    let left = motionLast === null ? 1000 / 60 : Math.min(64, now - motionLast);
    motionLast = now;
    if (left <= 0) {
        motionRaf = requestAnimationFrame(motionFrame);
        return;
    }
    let moving = false;
    while (left > 0) {
        const dt = Math.min(4, left);
        left -= dt;
        moving = false;
        if (motion.sTarget) {
            // Ease an over/under-zoom back into range about the pinch focus.
            const ls = Math.log(cam.s), lt = Math.log(motion.sTarget);
            const next = Math.abs(lt - ls) < 0.0005 ? lt : ls + (lt - ls) * (1 - Math.exp(-dt / 70));
            const px = (motion.fx - cam.tx) / cam.s, py = (motion.fy - cam.ty) / cam.s;
            cam.s = Math.exp(next);
            cam.tx = motion.fx - px * cam.s;
            cam.ty = motion.fy - py * cam.s;
            if (next === lt) motion.sTarget = null;
            else moving = true;
        }
        const b = bounds();
        const x = stepAxis(cam.tx, motion.vx, b.minX, b.maxX, dt);
        const y = stepAxis(cam.ty, motion.vy, b.minY, b.maxY, dt);
        cam.tx = x.pos; motion.vx = x.v;
        cam.ty = y.pos; motion.vy = y.v;
        moving = moving || x.moving || y.moving;
    }
    applyCamera(false);
    if (moving) motionRaf = requestAnimationFrame(motionFrame);
    else { motion = null; motionRaf = null; applyCamera(); }
}

function startMotion(vx, vy, fx, fy, zoomTo = null) {
    stopMotion();
    const sp = Math.hypot(vx, vy);
    if (sp > MAX_V) { vx *= MAX_V / sp; vy *= MAX_V / sp; }
    const sTarget = zoomTo ?? (cam.s > maxS ? maxS : cam.s < minS ? minS : null);
    motion = { vx, vy, fx, fy, sTarget };
    motionLast = null;
    motionRaf = requestAnimationFrame(motionFrame);
}

// Recent positions of the gesture's centroid, for the release velocity.
let samples = [];
function sample(x, y) {
    const t = performance.now();
    samples.push({ t, x, y });
    while (samples.length > 2 && t - samples[0].t > 100) samples.shift();
}
function releaseVelocity() {
    const now = performance.now();
    const recent = samples.filter(p => now - p.t <= 100);
    if (recent.length < 2) return { vx: 0, vy: 0 };
    const a = recent[0], b = recent[recent.length - 1];
    // Finger held still before lifting: no fling.
    if (now - b.t > 60 || b.t - a.t < 8) return { vx: 0, vy: 0 };
    return { vx: (b.x - a.x) / (b.t - a.t), vy: (b.y - a.y) / (b.t - a.t) };
}

function centroid() {
    let x = 0, y = 0;
    for (const p of pointers.values()) { x += p.x; y += p.y; }
    return { x: x / pointers.size, y: y / pointers.size };
}

// Pointer handling: one finger pans, two pinch-zoom, a still tap toggles.
const pointers = new Map();
let tap = null;
let pinch = null;

viewportEl.addEventListener("pointerdown", e => {
    cancelAnimationFrame(anim);
    // A touch that catches a gliding map just stops it (like iOS): it
    // shouldn't also count as a tap on a station.
    const caught = !!motion && Math.hypot(motion.vx, motion.vy) > 0.05;
    if (motion) {
        stopMotion();
        applyCamera(false);
    }
    if (e.pointerType !== "mouse") lastTouchAt = performance.now();
    viewportEl.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    samples = [];
    if (pointers.size === 1) {
        tap = { x: e.clientX, y: e.clientY, moved: false, caught };
    } else {
        tap = null;
        pinch = null;
    }
    const c = centroid();
    sample(c.x, c.y);
});

viewportEl.addEventListener("pointermove", e => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };

    if (pointers.size === 1) {
        pointers.set(e.pointerId, cur);
        if (tap && Math.hypot(cur.x - tap.x, cur.y - tap.y) > (e.pointerType === "mouse" ? 6 : 10)) tap.moved = true;
        if (!tap || tap.moved) {
            panBy(cur.x - prev.x, cur.y - prev.y);
            applyCamera(false);
        }
        sample(cur.x, cur.y);
        viewportEl.classList.toggle("dragging", !!(tap && tap.moved));
    } else if (pointers.size === 2) {
        pointers.set(e.pointerId, cur);
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (pinch) {
            panBy(mid.x - pinch.mid.x, mid.y - pinch.mid.y);
            scaleAt(mid.x, mid.y, dist / pinch.dist);
            applyCamera(false);
        }
        pinch = { dist, mid };
        sample(mid.x, mid.y);
    } else {
        pointers.set(e.pointerId, cur);
    }
});

function endPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    const wasPinch = pointers.size >= 2;
    const focus = centroid();
    const v = releaseVelocity();
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    samples = [];
    if (pointers.size) {
        // Finger count changed: restart velocity tracking from here.
        const c = centroid();
        sample(c.x, c.y);
        return;
    }
    if (e.type === "pointerup" && tap && !tap.moved && !tap.caught) {
        handleTap(tap.x, tap.y, e.pointerType);
    }
    // Glide on (or spring back if past an edge / zoom limit).
    const flung = tap ? tap.moved : true;
    startMotion(flung && !wasPinch ? v.vx : flung ? v.vx * 0.6 : 0,
                flung && !wasPinch ? v.vy : flung ? v.vy * 0.6 : 0,
                focus.x, focus.y);
    tap = null;
    viewportEl.classList.remove("dragging");
}
viewportEl.addEventListener("pointerup", endPointer);
viewportEl.addEventListener("pointercancel", endPointer);

viewportEl.addEventListener("wheel", e => {
    e.preventDefault();
    const k = e.deltaMode === 1 ? 0.05 : 0.0015;
    const factor = Math.exp(-e.deltaY * k);
    // Trackpad pinch (ctrlKey) is already continuous: follow it directly.
    if (e.ctrlKey) {
        zoomAt(e.clientX, e.clientY, factor);
        return;
    }
    // Mouse wheel notches: glide toward the new zoom instead of jumping,
    // stacking quick notches onto the zoom already in flight.
    const from = motion && motion.sTarget ? motion.sTarget : cam.s;
    const target = Math.min(maxS, Math.max(minS, from * factor));
    startMotion(0, 0, e.clientX, e.clientY, target);
}, { passive: false });

viewportEl.addEventListener("dblclick", e => {
    if (performance.now() - lastTouchAt < 800) return; // touch handled above
    if (stationsNear(e.clientX, e.clientY, 10).length) return;
    zoomAt(e.clientX, e.clientY, 2);
});

addEventListener("resize", applyCamera);
// iOS Safari: stop pinches on the buttons/panel from zooming the whole page.
document.addEventListener("gesturestart", e => e.preventDefault());

// ===================================================================
// Search
// ===================================================================

const search = document.getElementById("search");
const searchInput = document.getElementById("search-input");
const resultsEl = document.getElementById("search-results");
let results = [];
let activeIdx = 0;

const norm = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const searchIndex = Object.entries(STATIONS).map(([id, s]) => ({
    id, text: norm(`${s.name} ${s.short || ""}`),
}));

function openSearch() {
    search.classList.add("open");
    searchInput.focus();
    refreshSearchResults();
}

function closeSearch() {
    search.classList.remove("open");
    searchInput.value = "";
    searchInput.blur();
    refreshSearchResults();
}

function refreshSearchResults() {
    const q = norm(searchInput.value);
    resultsEl.replaceChildren();
    if (!q || !search.classList.contains("open")) {
        results = [];
        return;
    }
    const words = q.split(" ");
    results = searchIndex
        .filter(e => words.every(w => e.text.includes(w)))
        .sort((a, b) => (b.text.startsWith(q) - a.text.startsWith(q)) || a.text.localeCompare(b.text))
        .slice(0, 8)
        .map(e => e.id);
    activeIdx = Math.min(activeIdx, Math.max(0, results.length - 1));

    if (!results.length) {
        const li = document.createElement("li");
        li.className = "empty";
        li.textContent = "No stations found";
        resultsEl.appendChild(li);
        return;
    }

    results.forEach((id, i) => {
        const li = document.createElement("li");
        li.className = "result" + (i === activeIdx ? " active" : "") + (state.visited.has(id) ? " visited" : "");
        li.setAttribute("role", "option");

        const dots = document.createElement("span");
        dots.className = "dots";
        for (const code of STATIONS[id].lines) {
            const d = document.createElement("span");
            d.className = "line-dot";
            d.style.background = LINES[code].color;
            d.title = LINES[code].name;
            dots.appendChild(d);
        }

        const name = document.createElement("span");
        name.className = "name";
        name.textContent = STATIONS[id].name;

        const check = document.createElement("button");
        check.className = "check";
        check.type = "button";
        check.setAttribute("aria-label", (state.visited.has(id) ? "Unmark " : "Mark ") + STATIONS[id].name);
        check.addEventListener("click", ev => {
            ev.stopPropagation();
            toggleVisited(id);
        });

        li.append(dots, name, check);
        li.addEventListener("click", () => {
            // On touch screens, drop the keyboard so the map is visible.
            if (matchMedia("(pointer: coarse)").matches) searchInput.blur();
            focusStation(id);
        });
        li.addEventListener("mouseenter", () => setActive(i));
        resultsEl.appendChild(li);
    });
}

function setActive(i) {
    activeIdx = i;
    [...resultsEl.children].forEach((li, j) => li.classList.toggle("active", j === i));
}

document.getElementById("search-btn").addEventListener("click", () => {
    if (search.classList.contains("open")) closeSearch();
    else openSearch();
});

searchInput.addEventListener("input", () => { activeIdx = 0; refreshSearchResults(); });
searchInput.addEventListener("keydown", e => {
    if (e.key === "Escape") closeSearch();
    else if (e.key === "ArrowDown" && results.length) { e.preventDefault(); setActive((activeIdx + 1) % results.length); }
    else if (e.key === "ArrowUp" && results.length) { e.preventDefault(); setActive((activeIdx - 1 + results.length) % results.length); }
    else if (e.key === "Enter" && results.length) {
        const id = results[activeIdx];
        if (e.shiftKey || e.metaKey || e.ctrlKey) toggleVisited(id);
        else focusStation(id);
    }
});

document.addEventListener("keydown", e => {
    if (e.key === "/" && document.activeElement !== searchInput && !isPanelOpen()) {
        e.preventDefault();
        openSearch();
    }
});

viewportEl.addEventListener("pointerdown", () => {
    if (search.classList.contains("open") && !searchInput.value) closeSearch();
});

// ===================================================================
// Progress / sync panel
// ===================================================================

const panel = document.getElementById("panel");
function isPanelOpen() { return !panel.classList.contains("hidden"); }

const LINE_ORDER = ["RD", "OR", "SV", "BL", "YL", "GR"];

function lineProgress() {
    return LINE_ORDER.map(code => {
        const ids = Object.keys(STATIONS).filter(id => STATIONS[id].lines.includes(code));
        const done = ids.filter(id => state.visited.has(id)).length;
        return { code, name: LINES[code].name, color: LINES[code].color, done, total: ids.length };
    });
}

function renderProgress() {
    document.getElementById("panel-total").textContent =
        `${state.visited.size} of ${TOTAL} stations visited`;
    const wrap = document.getElementById("line-progress");
    wrap.replaceChildren();
    for (const { code, done, total } of lineProgress()) {
        const row = document.createElement("div");
        row.className = "line-row";
        const name = document.createElement("span");
        name.className = "line-name";
        name.textContent = LINES[code].name;
        const bar = document.createElement("span");
        bar.className = "bar";
        const fill = document.createElement("span");
        fill.className = "fill";
        fill.style.width = `${(100 * done) / total}%`;
        fill.style.background = LINES[code].color;
        bar.appendChild(fill);
        const num = document.createElement("span");
        num.className = "line-num";
        num.textContent = `${done}/${total}`;
        row.append(name, bar, num);
        wrap.appendChild(row);
    }
}

function setStatus(msg, kind = "") {
    const s = document.getElementById("sync-status");
    s.textContent = msg;
    s.className = "status " + kind;
}

function openPanel() {
    renderProgress();
    setPlayerId(document.getElementById("player-id"), playerId);
    document.getElementById("sync-input").value = "";
    setStatus("");
    panel.classList.remove("hidden");
}

function closePanel() {
    panel.classList.add("hidden");
}

document.getElementById("count").addEventListener("click", openPanel);
document.getElementById("panel-close").addEventListener("click", closePanel);
panel.addEventListener("click", e => { if (e.target === panel) closePanel(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && isPanelOpen()) closePanel(); });

bindRevealButton(document.getElementById("player-id"), document.getElementById("reveal-id"));

document.getElementById("copy-id").addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(playerId);
        setStatus("ID copied. Enter it on another device to sync.", "ok");
    } catch (e) {
        setStatus("Couldn't copy. Select the ID and copy it manually.", "err");
    }
});

function adoptId(id) {
    playerId = id;
    try { localStorage.setItem(PLAYER_KEY, id); } catch (e) { /* ignore */ }
    setPlayerId(document.getElementById("player-id"), playerId);
}

document.getElementById("sync-btn").addEventListener("click", async () => {
    const input = document.getElementById("sync-input").value.trim();
    if (!/^[A-Za-z0-9]{16}$/.test(input)) {
        setStatus("Invalid ID: must be exactly 16 letters/numbers.", "err");
        return;
    }
    if (input === playerId) {
        setStatus("That's already your current ID.");
        return;
    }
    setStatus("Syncing…");
    try {
        const resp = await fetch(API_BASE + "/metro/visited/" + input);
        if (resp.ok) {
            const remote = await resp.json();
            adoptId(input);
            adoptRemote(remote);
            setStatus(`Synced! Loaded ${state.visited.size} stations from that ID.`, "ok");
        } else if (resp.status === 404) {
            adoptId(input);
            if (!state.lastUpdated) state.lastUpdated = new Date().toISOString();
            saveLocal();
            pushRemote();
            setStatus("ID adopted. Your stations will now sync to it.", "ok");
        } else {
            setStatus("Couldn't fetch that ID. Try again.", "err");
        }
    } catch (e) {
        setStatus("Network error. Please try again.", "err");
    }
});

document.getElementById("clear-btn").addEventListener("click", () => {
    if (!state.visited.size) return;
    if (!confirm(`Clear all ${state.visited.size} visited stations?`)) return;
    state.visited.clear();
    state.lastUpdated = new Date().toISOString();
    saveLocal();
    refreshAll();
    schedulePush();
});

document.getElementById("fit-btn").addEventListener("click", () => {
    closePanel();
    fitAll();
});

// ===================================================================
// Share: a PNG card, the network map (no legend) on top with your visited
// stations in gold, and the per-line progress + total underneath.
// ===================================================================

const toastEl = document.getElementById("toast");
let toastTimer = null;
function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2600);
}

// map.svg switches theme with prefers-color-scheme; for the card, pin it
// to the theme the page is showing right now so it's deterministic.
async function themedMapImage(dark) {
    const text = await (await fetch(mapImg.src)).text();
    const media = text.match(/@media \(prefers-color-scheme: dark\) \{\s*(:root \{[^}]*\})\s*\}/);
    const svg = media ? text.replace(media[0], dark ? media[1] : "") : text;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        return img;
    } finally {
        // Safe once decoded: drawImage uses the decoded image.
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

async function buildShareCard() {
    const css = getComputedStyle(document.documentElement);
    const v = name => css.getPropertyValue(name).trim();
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    const col = {
        paper: v("--paper"), fg: v("--fg"), muted: v("--muted"),
        gold: v("--gold"), goldDeep: v("--gold-deep"), goldText: v("--gold-text"),
        track: dark ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.08)",
        rule: dark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.1)",
    };
    const FONT = '"Helvetica Neue", Helvetica, Arial, system-ui, sans-serif';

    const W = 1600, PAD = 80;
    const crop = { x0: MAP_AREA.x0 - 10, y0: MAP_AREA.y0 - 10, x1: Math.min(PAGE.w, MAP_AREA.x1 + 10), y1: MAP_AREA.y1 };
    const k = W / (crop.x1 - crop.x0);
    const TOP = 50; // breathing room above the map (cropping higher would catch the legend bar)
    const mapH = TOP + Math.round((crop.y1 - crop.y0) * k);
    const ROW = 84, statsTop = mapH + 70;
    const rowsTop = statsTop + 230;
    const H = rowsTop + LINE_ORDER.length * ROW + 130;

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = col.paper;
    ctx.fillRect(0, 0, W, H);

    // Map, cropped below the title/legend block.
    const img = await themedMapImage(dark);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, TOP, W, mapH - TOP);
    ctx.clip();
    ctx.drawImage(img, -crop.x0 * k, TOP - crop.y0 * k, PAGE.w * k, PAGE.h * k);
    for (const id of state.visited) {
        const s = STATIONS[id];
        const x = (s.x - crop.x0) * k, y = TOP + (s.y - crop.y0) * k;
        ctx.beginPath();
        ctx.arc(x, y, (s.d / 2 + 0.6) * k, 0, Math.PI * 2);
        ctx.shadowColor = "rgba(230, 180, 34, 0.9)";
        ctx.shadowBlur = 3 * k;
        ctx.fillStyle = col.gold;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.lineWidth = 1.6 * k;
        ctx.strokeStyle = col.goldDeep;
        ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = col.rule;
    ctx.fillRect(PAD, mapH + 10, W - PAD * 2, 2);

    // Totals.
    const visited = state.visited.size;
    const pct = Math.round((100 * visited) / TOTAL);
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = col.fg;
    ctx.font = `700 68px ${FONT}`;
    ctx.fillText("My Metro List", PAD, statsTop + 70);
    ctx.fillStyle = col.muted;
    ctx.font = `400 38px ${FONT}`;
    ctx.fillText(`${visited} of ${TOTAL} stations visited`, PAD, statsTop + 130);
    ctx.textAlign = "right";
    ctx.fillStyle = col.goldText;
    ctx.font = `800 150px ${FONT}`;
    ctx.fillText(`${pct}%`, W - PAD, statsTop + 140);
    ctx.textAlign = "left";

    // Per-line rows: name, bar, count + percent.
    const nameW = 220, numW = 250;
    const barX = PAD + nameW, barW = W - PAD * 2 - nameW - numW;
    lineProgress().forEach((line, i) => {
        const cy = rowsTop + i * ROW + ROW / 2;
        ctx.beginPath();
        ctx.arc(PAD + 14, cy, 14, 0, Math.PI * 2);
        ctx.fillStyle = line.color;
        ctx.fill();
        ctx.fillStyle = col.fg;
        ctx.font = `600 36px ${FONT}`;
        ctx.textBaseline = "middle";
        ctx.fillText(line.name, PAD + 44, cy + 1);

        roundRect(ctx, barX, cy - 12, barW, 24, 12);
        ctx.fillStyle = col.track;
        ctx.fill();
        if (line.done) {
            roundRect(ctx, barX, cy - 12, Math.max(24, (barW * line.done) / line.total), 24, 12);
            ctx.fillStyle = line.color;
            ctx.fill();
        }

        ctx.textAlign = "right";
        ctx.fillStyle = col.fg;
        ctx.font = `600 34px ${FONT}`;
        const linePct = Math.round((100 * line.done) / line.total);
        ctx.fillText(`${linePct}%`, W - PAD, cy + 1);
        ctx.fillStyle = col.muted;
        ctx.font = `400 32px ${FONT}`;
        ctx.fillText(`${line.done}/${line.total}`, W - PAD - 100, cy + 1);
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
    });

    // Footer.
    const fy = H - 55;
    ctx.fillStyle = col.muted;
    ctx.font = `500 28px ${FONT}`;
    ctx.fillText(`${location.host}/games/metro`, PAD, fy);
    ctx.textAlign = "right";
    ctx.fillText("Map © WMATA", W - PAD, fy);
    ctx.textAlign = "left";

    return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error("toBlob failed"))), "image/png"));
}

const shareBtn = document.getElementById("share");
shareBtn.addEventListener("click", async () => {
    if (shareBtn.disabled) return;
    shareBtn.disabled = true;
    try {
        const blob = await buildShareCard();
        const file = new File([blob], "metro-list.png", { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            try {
                // Just the image and a link back to the page: no message text.
                await navigator.share({ files: [file], url: `${location.origin}/games/metro/` });
            } catch (e) {
                if (e.name !== "AbortError") throw e;
            }
        } else {
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = "metro-list.png";
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 5000);
            toast("Image saved");
        }
    } catch (e) {
        console.error("Share failed", e);
        toast("Couldn't make the image. Try again.");
    } finally {
        shareBtn.disabled = false;
    }
});

// ===================================================================
// Boot
// ===================================================================

renderOverlay();
fitAll();
stage.classList.add("layer");
rasterScale = cam.s;
refreshAll();
loadMap();
syncRemote();
