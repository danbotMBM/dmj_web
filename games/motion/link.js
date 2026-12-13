// Phone <-> desktop link, ported from the motionlab repo.
//
// Signaling and a fallback data path both go through the motion relay
// (backend/motion_relay.go, /motion/ws on the API host). Fast packets prefer a
// WebRTC data channel (unordered, no retransmits: a late sample is worthless)
// and fall back to the relay whenever peer-to-peer is not up, so the stream
// never stops while WebRTC negotiates or if it never connects (strict NATs,
// no TURN). Control messages (sendCtl / send(..., true)) always take the relay,
// which is a single ordered TCP stream.
//
// Motion packet (array, sent by the pad ~60 Hz):
//   [seq, tPhone, interval, ax, ay, az, lx, ly, lz, ra, rb, rg, oa, ob, og, buttons, screenAngle, ratesRemapped]
//   a* = accelerationIncludingGravity (m/s^2), l* = acceleration without gravity,
//   r* = rotationRate alpha/beta/gamma (deg/s, about device z/x/y; the pad converts WebKit's
//        x/y/z order to this and sets ratesRemapped = 1),
//   o* = deviceorientation alpha/beta/gamma (deg).
// Anything that is not an array is a control object {k: ...}.

import { API_BASE } from '/utils.js';

export const BTN = { A: 1, RECENTER: 2 };
const ICE = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
const STORE = 'dmj-motion-room';

export function relayUrl() {
  return API_BASE.replace(/^http/, 'ws') + '/motion/ws';
}

/** The phone page for a room. `page` is the pad's path, e.g. '/games/paper-plane/pad.html'. */
export function padUrl(page, room) {
  return new URL(page + '#' + room, location.href).href;
}

/** Upload a recorded take. Only the page that owns `room` (proved by key) may. */
export function saveRecording(rec) {
  return fetch(API_BASE + '/motion/rec', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rec),
  }).then(r => r.json());
}

/** Auto-reconnecting JSON WebSocket. */
class Socket {
  constructor(onMessage, onOpen, onClose) {
    this.onMessage = onMessage; this.onOpen = onOpen; this.onClose = onClose;
    this.delay = 500; this.closed = false; this.open();
  }
  open() {
    const ws = this.ws = new WebSocket(relayUrl());
    ws.onopen = () => { this.delay = 500; this.onOpen?.(); };
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } this.onMessage(m); };
    ws.onclose = () => {
      this.onClose?.();
      if (!this.closed) { setTimeout(() => this.open(), this.delay); this.delay = Math.min(this.delay * 2, 8000); }
    };
    ws.onerror = () => {};
  }
  send(obj) { if (this.ws.readyState === 1) { this.ws.send(JSON.stringify(obj)); return true; } return false; }
  get ready() { return this.ws.readyState === 1; }
  close() { this.closed = true; this.ws.close(); }
}

export function decodeFrame(a, recv) {
  return {
    seq: a[0], t: a[1], iv: a[2],
    acc: [a[3], a[4], a[5]], lin: [a[6], a[7], a[8]],
    rot: [a[9], a[10], a[11]], ori: [a[12], a[13], a[14]],
    btn: a[15] | 0, scr: a[16] || 0, remap: a[17] | 0, recv,
  };
}

// ------------------------------------------------------------------ HOST

/**
 * Desktop side. Keeps its room code in localStorage so a reload, or moving
 * between pages of the site, keeps the same code and the phone reconnects
 * by itself.
 *
 * opts: { page, hint, buttons: [{ b, label }] (extra pad buttons), onStatus(state, detail), onPeer(peer), onPeerGone(peer),
 *         onFrame(peer, frame), onMessage(peer, msg), onTransport(peer) }
 */
export function createHost(opts = {}) {
  const peers = new Map();
  const host = { room: null, peers, status: 'connecting' };
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch {}

  const status = (s, d) => { host.status = s; opts.onStatus?.(s, d); };
  const sock = new Socket(onRelay, () => sock.send({ t: 'host', room: saved.room, key: saved.key }), () => status('connecting'));

  function hello(p) {
    send(p.id, { k: 'hello', page: opts.page || '', hint: opts.hint || '', buttons: opts.buttons || [] }, true);
  }

  function onRelay(m) {
    switch (m.t) {
      case 'room':
        host.room = m.room; saved = { room: m.room, key: m.key };
        try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch {}
        status('ready', m.room);
        break;
      case 'replaced': status('replaced'); sock.close(); break;
      case 'peer': {
        const old = peers.get(m.id); if (old) closeRtc(old);
        const p = { id: m.id, info: m.info || {}, transport: 'relay', pc: null, dc: null, chain: Promise.resolve(),
          lastSeq: -1, packets: 0, dropped: 0, rtt: null, last: null };
        peers.set(m.id, p); opts.onPeer?.(p); hello(p);
        break;
      }
      case 'peer-gone': {
        const p = peers.get(m.id); if (!p) return;
        closeRtc(p); peers.delete(m.id); opts.onPeerGone?.(p);
        break;
      }
      case 'from': {
        const p = peers.get(m.id); if (!p) return;
        if (m.d && m.d.sig) p.chain = p.chain.then(() => onSignal(p, m.d.sig)).catch(e => console.warn('signal', e));
        else onData(p, m.d);
        break;
      }
    }
  }

  async function onSignal(p, sig) {
    if (sig.type === 'offer') {
      closeRtc(p);
      const pc = p.pc = new RTCPeerConnection({ iceServers: ICE });
      pc.onicecandidate = e => e.candidate && sock.send({ t: 'to', id: p.id, d: { sig: { type: 'cand', c: e.candidate } } });
      pc.ondatachannel = e => {
        const dc = p.dc = e.channel;
        dc.onopen = () => { p.transport = 'p2p'; opts.onTransport?.(p); };
        dc.onclose = () => { if (p.dc === dc) { p.dc = null; p.transport = 'relay'; opts.onTransport?.(p); } };
        dc.onmessage = ev => { let d; try { d = JSON.parse(ev.data); } catch { return; } onData(p, d); };
      };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && p.pc === pc) closeRtc(p); };
      await pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      sock.send({ t: 'to', id: p.id, d: { sig: { type: 'answer', sdp: pc.localDescription.sdp } } });
    } else if (sig.type === 'cand' && p.pc) {
      await p.pc.addIceCandidate(sig.c).catch(() => {});
    }
  }

  function closeRtc(p) {
    try { p.dc?.close(); } catch {} try { p.pc?.close(); } catch {}
    p.dc = null; p.pc = null;
    if (p.transport !== 'relay') { p.transport = 'relay'; opts.onTransport?.(p); }
  }

  function onData(p, d) {
    if (Array.isArray(d)) {
      const f = decodeFrame(d, performance.now());
      if (p.lastSeq >= 0 && f.seq < p.lastSeq - 500) p.lastSeq = -1;   // pad restarted its counter
      if (f.seq <= p.lastSeq) return;                                  // stale: discard
      if (p.lastSeq >= 0) p.dropped += f.seq - p.lastSeq - 1;
      p.lastSeq = f.seq; p.packets++; p.last = f;
      opts.onFrame?.(p, f);
    } else if (d && typeof d === 'object') {
      if (d.k === 'pong') { p.rtt = performance.now() - d.t; return; }
      opts.onMessage?.(p, d);
    }
  }

  /** Send a control message to one pad. Reliable (relay) unless fast=true and P2P is up. */
  function send(id, obj, reliable = false) {
    const p = peers.get(id);
    if (!reliable && p?.dc?.readyState === 'open') { p.dc.send(JSON.stringify(obj)); return; }
    sock.send({ t: 'to', id, d: obj });
  }
  host.send = send;
  host.sendAll = (obj) => { for (const id of peers.keys()) send(id, obj); };
  host.vibrate = (ms = 40) => host.sendAll({ k: 'vibe', ms });
  host.setHint = (hint) => { opts.hint = hint; for (const p of peers.values()) hello(p); };
  host.key = () => saved.key;
  host.newRoom = () => { try { localStorage.removeItem(STORE); } catch {} location.reload(); };
  host.reclaim = () => location.reload();

  setInterval(() => { for (const p of peers.values()) send(p.id, { k: 'ping', t: performance.now() }); }, 1000);
  return host;
}

// ------------------------------------------------------------------ PAD

/**
 * Phone side.
 * opts: { info, onStatus(state, detail), onMessage(msg), onTransport(t) }
 * states: connecting | waiting-host | linked | error
 */
export function createPad(room, opts = {}) {
  const pad = { room, transport: 'relay', state: 'connecting' };
  let pc = null, dc = null, chain = Promise.resolve();
  const status = (s, d) => { pad.state = s; opts.onStatus?.(s, d); };
  const setTransport = t => { if (pad.transport !== t) { pad.transport = t; opts.onTransport?.(t); } };

  const sock = new Socket(onRelay, () => sock.send({ t: 'join', room, info: opts.info || {} }), () => { closeRtc(); status('connecting'); });

  function onRelay(m) {
    switch (m.t) {
      case 'joined': pad.id = m.id; if (m.host) { status('linked'); startRtc(); } else status('waiting-host'); break;
      case 'host-back': status('linked'); startRtc(); break;
      case 'host-gone': closeRtc(); status('waiting-host'); break;
      case 'err': status('error', m.code); if (m.code === 'no-room') { sock.close(); } break;
      case 'down':
        if (m.d && m.d.sig) chain = chain.then(() => onSignal(m.d.sig)).catch(e => console.warn('signal', e));
        else onCtl(m.d);
        break;
    }
  }

  function onCtl(d) {
    if (!d || typeof d !== 'object') return;
    if (d.k === 'ping') return sendFast({ k: 'pong', t: d.t });
    opts.onMessage?.(d);
  }

  function startRtc() {
    closeRtc();
    if (typeof RTCPeerConnection === 'undefined') return;
    pc = new RTCPeerConnection({ iceServers: ICE });
    dc = pc.createDataChannel('m', { ordered: false, maxRetransmits: 0 });
    dc.onopen = () => setTransport('p2p');
    dc.onclose = () => setTransport('relay');
    dc.onmessage = e => { let d; try { d = JSON.parse(e.data); } catch { return; } onCtl(d); };
    pc.onicecandidate = e => e.candidate && sock.send({ t: 'up', d: { sig: { type: 'cand', c: e.candidate } } });
    pc.onconnectionstatechange = () => { if (pc && pc.connectionState === 'failed') closeRtc(); };
    const mine = pc;
    pc.createOffer().then(o => mine.setLocalDescription(o)).then(() => {
      if (pc === mine) sock.send({ t: 'up', d: { sig: { type: 'offer', sdp: mine.localDescription.sdp } } });
    }).catch(e => console.warn('offer', e));
  }

  async function onSignal(sig) {
    if (!pc) return;
    if (sig.type === 'answer') await pc.setRemoteDescription({ type: 'answer', sdp: sig.sdp });
    else if (sig.type === 'cand') await pc.addIceCandidate(sig.c).catch(() => {});
  }

  function closeRtc() {
    try { dc?.close(); } catch {} try { pc?.close(); } catch {}
    dc = null; pc = null; setTransport('relay');
  }

  function sendFast(obj) {
    if (dc && dc.readyState === 'open') {
      if (dc.bufferedAmount < 8192) dc.send(JSON.stringify(obj));   // congested: drop, newer sample is coming
      return;
    }
    sock.send({ t: 'up', d: obj });
  }

  pad.sendFrame = sendFast;
  pad.sendCtl = obj => sock.send({ t: 'up', d: obj });
  return pad;
}
