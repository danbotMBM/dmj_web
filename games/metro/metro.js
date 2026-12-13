import { API_BASE } from "/utils.js";
import { MAP_URL, PAGE, MAP_AREA, LINES, STATIONS } from "./stations.js";

const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build";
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
// Official map (rendered from WMATA's PDF) + station overlay
// ===================================================================

const viewportEl = document.getElementById("viewport");
const stage = document.getElementById("stage");
const baseCanvas = document.getElementById("base");
const detailCanvas = document.getElementById("detail");
const overlay = document.getElementById("overlay");
const loadingEl = document.getElementById("loading");

for (const el of [stage, baseCanvas, overlay]) {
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

function renderOverlay() {
    for (const [id, s] of Object.entries(STATIONS)) {
        const g = svgEl("g", { class: "station", "data-id": id }, overlay);
        svgEl("circle", { cx: s.x, cy: s.y, r: Math.max(10, s.d / 2 + 4), class: "hit" }, g);
        svgEl("circle", { cx: s.x, cy: s.y, r: s.d / 2 + 0.6, class: "mark" }, g);
        svgEl("title", {}, g).textContent = s.name;
        stationEls[id] = g;
    }
    overlay.appendChild(fxLayer);
}

let pdfPage = null;
let detailTask = null;
let detailTimer = null;
const BASE_SCALE = Math.min(3, Math.max(2, devicePixelRatio || 1));

async function loadMap() {
    try {
        const pdfjs = await import(`${PDFJS}/pdf.min.mjs`);
        pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.mjs`;
        const doc = await pdfjs.getDocument({ url: MAP_URL }).promise;
        pdfPage = await doc.getPage(1);

        const vp = pdfPage.getViewport({ scale: BASE_SCALE });
        baseCanvas.width = Math.round(vp.width);
        baseCanvas.height = Math.round(vp.height);
        await pdfPage.render({ canvasContext: baseCanvas.getContext("2d"), viewport: vp }).promise;
        loadingEl.classList.add("hidden");
        scheduleDetail();
    } catch (e) {
        console.error("Metro map failed to load", e);
        loadingEl.innerHTML = "";
        const msg = document.createElement("p");
        msg.textContent = "Couldn't load the official WMATA map. Check your connection and refresh.";
        const link = document.createElement("a");
        link.href = MAP_URL;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = "Open the map on wmata.com";
        loadingEl.append(msg, link);
    }
}

// When zoomed past the base render's resolution, re-render just the visible
// part of the PDF at full screen resolution so the map stays crisp.
function scheduleDetail() {
    clearTimeout(detailTimer);
    detailTimer = setTimeout(renderDetail, 160);
}

async function renderDetail() {
    if (!pdfPage) return;
    const dpr = devicePixelRatio || 1;
    const scale = cam.s * dpr;
    if (scale <= BASE_SCALE * 1.05) {
        detailCanvas.classList.add("hidden");
        return;
    }
    const { w, h } = viewSize();
    const x0 = Math.max(0, -cam.tx / cam.s), y0 = Math.max(0, -cam.ty / cam.s);
    const x1 = Math.min(PAGE.w, (w - cam.tx) / cam.s), y1 = Math.min(PAGE.h, (h - cam.ty) / cam.s);
    if (x1 <= x0 || y1 <= y0) return;

    const pw = Math.ceil((x1 - x0) * scale), ph = Math.ceil((y1 - y0) * scale);
    if (pw * ph > 5e7) return; // safety cap

    if (detailTask) detailTask.cancel();
    const off = document.createElement("canvas");
    off.width = pw;
    off.height = ph;
    const vp = pdfPage.getViewport({ scale, offsetX: -x0 * scale, offsetY: -y0 * scale });
    detailTask = pdfPage.render({ canvasContext: off.getContext("2d"), viewport: vp });
    try {
        await detailTask.promise;
    } catch (e) {
        return; // cancelled by a newer render
    }
    detailTask = null;
    detailCanvas.width = pw;
    detailCanvas.height = ph;
    detailCanvas.getContext("2d").drawImage(off, 0, 0);
    Object.assign(detailCanvas.style, {
        left: x0 + "px", top: y0 + "px",
        width: (x1 - x0) + "px", height: (y1 - y0) + "px",
    });
    detailCanvas.classList.remove("hidden");
}

function refreshStation(id) {
    const on = state.visited.has(id);
    stationEls[id].classList.toggle("visited", on);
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
// Camera: CSS transform on the stage (screen = pdf * s + t)
// ===================================================================

const cam = { s: 1, tx: 0, ty: 0 };
let minS = 0.2, maxS = 14;

function viewSize() {
    return { w: viewportEl.clientWidth || innerWidth, h: viewportEl.clientHeight || innerHeight };
}

function clampCam() {
    const { w, h } = viewSize();
    cam.s = Math.min(maxS, Math.max(minS, cam.s));
    // Keep at least half the screen covered by the map.
    cam.tx = Math.min(w / 2, Math.max(w / 2 - PAGE.w * cam.s, cam.tx));
    cam.ty = Math.min(h / 2, Math.max(h / 2 - PAGE.h * cam.s, cam.ty));
}

function applyCamera() {
    clampCam();
    stage.style.transform = `translate(${cam.tx}px, ${cam.ty}px) scale(${cam.s})`;
    scheduleDetail();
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
    const px = (sx - cam.tx) / cam.s, py = (sy - cam.ty) / cam.s;
    cam.s = Math.min(maxS, Math.max(minS, cam.s * factor));
    cam.tx = sx - px * cam.s;
    cam.ty = sy - py * cam.s;
    applyCamera();
}

let anim = null;
function flyTo(x, y, s) {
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

// Pointer handling: one finger pans, two pinch-zoom, a still tap toggles.
const pointers = new Map();
let tap = null;
let pinch = null;

viewportEl.addEventListener("pointerdown", e => {
    cancelAnimationFrame(anim);
    viewportEl.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
        const hit = e.target.closest && e.target.closest("[data-id]");
        tap = { id: hit ? hit.dataset.id : null, x: e.clientX, y: e.clientY, moved: false };
    } else {
        tap = null;
        pinch = null;
    }
});

viewportEl.addEventListener("pointermove", e => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };

    if (pointers.size === 1) {
        if (tap && Math.hypot(cur.x - tap.x, cur.y - tap.y) > 6) tap.moved = true;
        if (!tap || tap.moved) {
            cam.tx += cur.x - prev.x;
            cam.ty += cur.y - prev.y;
            applyCamera();
        }
        viewportEl.classList.toggle("dragging", !!(tap && tap.moved));
    } else if (pointers.size === 2) {
        pointers.set(e.pointerId, cur);
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (pinch) {
            cam.tx += mid.x - pinch.mid.x;
            cam.ty += mid.y - pinch.mid.y;
            zoomAt(mid.x, mid.y, dist / pinch.dist);
        }
        pinch = { dist, mid };
        return;
    }
    pointers.set(e.pointerId, cur);
});

function endPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (e.type === "pointerup" && tap && !tap.moved && tap.id && pointers.size === 0) {
        toggleVisited(tap.id);
        if (state.visited.has(tap.id)) pulse(tap.id);
    }
    if (pointers.size === 0) {
        tap = null;
        viewportEl.classList.remove("dragging");
    }
}
viewportEl.addEventListener("pointerup", endPointer);
viewportEl.addEventListener("pointercancel", endPointer);

viewportEl.addEventListener("wheel", e => {
    e.preventDefault();
    const k = e.deltaMode === 1 ? 0.05 : 0.0015;
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * k));
}, { passive: false });

viewportEl.addEventListener("dblclick", e => {
    if (e.target.closest && e.target.closest("[data-id]")) return;
    zoomAt(e.clientX, e.clientY, 2);
});

addEventListener("resize", applyCamera);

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
        li.addEventListener("click", () => focusStation(id));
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

function renderProgress() {
    document.getElementById("panel-total").textContent =
        `${state.visited.size} of ${TOTAL} stations visited`;
    const wrap = document.getElementById("line-progress");
    wrap.replaceChildren();
    for (const code of ["RD", "OR", "SV", "BL", "YL", "GR"]) {
        const ids = Object.keys(STATIONS).filter(id => STATIONS[id].lines.includes(code));
        const done = ids.filter(id => state.visited.has(id)).length;
        const row = document.createElement("div");
        row.className = "line-row";
        const name = document.createElement("span");
        name.className = "line-name";
        name.textContent = LINES[code].name;
        const bar = document.createElement("span");
        bar.className = "bar";
        const fill = document.createElement("span");
        fill.className = "fill";
        fill.style.width = `${(100 * done) / ids.length}%`;
        fill.style.background = LINES[code].color;
        bar.appendChild(fill);
        const num = document.createElement("span");
        num.className = "line-num";
        num.textContent = `${done}/${ids.length}`;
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
    document.getElementById("player-id").textContent = playerId;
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
    document.getElementById("player-id").textContent = playerId;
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
// Boot
// ===================================================================

renderOverlay();
fitAll();
refreshAll();
loadMap();
syncRemote();
