// Page-view beacon. Reports which page was opened and how long it stayed
// visible. No cookies and no client-side identity: the session id lives in
// sessionStorage and dies with the tab.
import { API_BASE } from '/utils.js';

const randomID = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, b => chars[b % chars.length]).join('');
};

const sessionID = (() => {
    try {
        let id = sessionStorage.getItem('dmj_sid');
        if (!id) {
            id = randomID();
            sessionStorage.setItem('dmj_sid', id);
        }
        return id;
    } catch {
        // Private mode or storage blocked: the visit still counts, it just
        // reads as a fresh session.
        return randomID();
    }
})();

const viewID = randomID();

// Beacons are sent as text/plain so they stay CORS-simple; a preflight would
// fail outright for sendBeacon during page unload.
const send = (path, payload) => {
    const url = `${API_BASE}${path}`;
    const body = JSON.stringify(payload);
    try {
        if (navigator.sendBeacon) {
            navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }));
            return;
        }
    } catch { /* fall through to fetch */ }
    fetch(url, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } })
        .catch(() => { });
};

// The games keep a shared player id (trivia, holdem) and a separate voice
// token. Only the ids are sent: the server looks the display name up itself,
// so a tampered-with client can't put arbitrary text in the notification.
const stored = key => {
    try {
        return localStorage.getItem(key) || '';
    } catch {
        return '';
    }
};

send('/analytics/pageview', {
    view_id: viewID,
    session_id: sessionID,
    path: location.pathname,
    referrer: document.referrer,
    player_id: stored('dmj-player-id'),
    voice_token: stored('dmj-voice-token'),
});

// Accumulated foreground time. A backgrounded tab shouldn't count as reading.
let visibleMs = 0;
let visibleSince = document.visibilityState === 'visible' ? Date.now() : null;

const flush = () => {
    if (visibleSince !== null) {
        visibleMs += Date.now() - visibleSince;
        visibleSince = Date.now();
    }
    send('/analytics/pageview/end', { view_id: viewID, duration_ms: Math.round(visibleMs) });
};

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
        flush();
        visibleSince = null;
    } else if (visibleSince === null) {
        visibleSince = Date.now();
    }
});

// pagehide covers navigations the visibilitychange handler misses (notably
// Safari). Duplicate sends are harmless: the server overwrites the duration.
window.addEventListener('pagehide', flush);
