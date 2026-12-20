// Little synthesized sounds. No files. Silent until the host's first click.
let ac = null, out = null, muted = false, last = {};
export function wake() { if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; ac = new A(); out = ac.createGain(); out.gain.value = 0.35; out.connect(ac.destination); } ac.resume(); }
export function setMuted(m) { muted = m; }
export const isMuted = () => muted;
function tone(f, f2, t, type = "sine", v = 0.5, at = 0) { const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime + at; o.type = type; o.frequency.setValueAtTime(f, s); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), s + t); g.gain.setValueAtTime(v, s); g.gain.exponentialRampToValueAtTime(0.001, s + t); o.connect(g).connect(out); o.start(s); o.stop(s + t + 0.02); }
let noiseBuf; function noise(t, freq, v = 0.5, type = "lowpass") { if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter(), n = ac.currentTime; s.buffer = noiseBuf; f.type = type; f.frequency.setValueAtTime(freq, n); f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.2), n + t); g.gain.setValueAtTime(v, n); g.gain.exponentialRampToValueAtTime(0.001, n + t); s.connect(f).connect(g).connect(out); s.start(n, Math.random() * 0.5, t + 0.02); }
const S = {
  click: () => tone(900, 600, 0.06, "triangle", 0.4), join: () => { tone(520, 520, 0.12, "triangle", 0.5); tone(780, 780, 0.18, "triangle", 0.5, 0.1); },
  knock: (p = 0.5) => { tone(420 + p * 200, 160, 0.09, "triangle", 0.25 + p * 0.5); noise(0.05, 2400, 0.2 * p); }, pop: () => tone(300, 900, 0.09, "sine", 0.5), whoosh: () => noise(0.22, 1400, 0.22, "bandpass"),
  shot: () => { tone(220, 60, 0.12, "square", 0.16); noise(0.08, 3000, 0.3); }, tick: () => tone(1400, 1200, 0.03, "square", 0.07), boom: () => { noise(0.5, 900, 0.8); tone(110, 35, 0.45, "sine", 0.8); },
  fall: () => tone(700, 120, 0.6, "sine", 0.35), warn: () => { tone(600, 600, 0.12, "square", 0.12); tone(600, 600, 0.12, "square", 0.12, 0.2); }, count: () => tone(520, 520, 0.14, "triangle", 0.6), go: () => tone(1040, 1040, 0.4, "triangle", 0.6),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.28, "triangle", 0.45, i * 0.11)), chip: () => { tone(2200, 1800, 0.04, "triangle", 0.25); tone(2600, 2100, 0.04, "triangle", 0.2, 0.05); }, card: () => noise(0.07, 5000, 0.25, "highpass"), whistle: () => { tone(2300, 2350, 0.3, "sine", 0.25); tone(2300, 2350, 0.45, "sine", 0.25, 0.35); },
};
export function play(name, arg) { if (!ac || muted || ac.state !== "running") return; const now = ac.currentTime; if (now - (last[name] || -1) < 0.045) return; last[name] = now; S[name]?.(arg); }
