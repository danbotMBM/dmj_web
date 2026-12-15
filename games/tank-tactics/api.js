// Tank Tactics: talking to the backend as this browser's anonymous player.

import { API_BASE } from "/utils.js";

const params = new URLSearchParams(location.search);
// ?api= points the page at another backend, for local testing only:
// production hosts always use their own API.
export const API = (!/(^|\.)(danbotlab\.com|danielmarkjones\.com)$/.test(location.hostname) && params.get("api")) || API_BASE;

// The same anonymous ID the rest of the site (trivia) uses.
function playerId() {
  const key = "dmj-player-id";
  let id = localStorage.getItem(key);
  if (!id || !/^[A-Za-z0-9]{16}$/.test(id)) {
    const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const r = crypto.getRandomValues(new Uint8Array(16));
    id = Array.from(r, (b) => abc[b % abc.length]).join("");
    localStorage.setItem(key, id);
  }
  return id;
}
export const PLAYER_ID = playerId();

export async function api(path, { method = "GET", body } = {}) {
  let r;
  try {
    r = await fetch(API + "/tank-tactics" + path, {
      method,
      headers: { "X-Player-ID": PLAYER_ID, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `The server answered ${r.status}.`);
  return data;
}
