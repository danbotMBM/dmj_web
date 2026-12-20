// The toy box's materials. Everything in every game is one of these.
import * as THREE from "three";
const cache = new Map();
const keep = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
export { canvasTex };
// fixed sequence, so textures look the same every load
function rand(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

const grain = () => keep("t:grain", () => canvasTex(256, 256, (g, w, h) => {
  const r = rand(7); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) { const y = r() * h; g.strokeStyle = `rgba(90,50,20,${0.05 + r() * 0.12})`; g.lineWidth = 0.6 + r() * 2.4; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x / 40 + i) * 3); g.stroke(); }
}, [1, 1]));
const fuzz = () => keep("t:fuzz", () => canvasTex(256, 256, (g, w, h) => {
  const r = rand(11); g.fillStyle = "#e9e9e9"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 5200; i++) { const x = r() * w, y = r() * h, a = r() * 6.3, l = 2 + r() * 5; g.strokeStyle = r() < 0.5 ? "rgba(255,255,255,.5)" : "rgba(0,0,0,.13)"; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
}, [3, 3]));
const speckle = () => keep("t:cork", () => canvasTex(256, 256, (g, w, h) => {
  const r = rand(5); g.fillStyle = "#d6a468"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1500; i++) { g.fillStyle = ["#b87f45", "#e6bd86", "#9c6836", "#f0cf9f"][(r() * 4) | 0]; g.globalAlpha = 0.5; g.beginPath(); g.ellipse(r() * w, r() * h, 1 + r() * 4, 1 + r() * 2.5, r() * 3, 0, 7); g.fill(); }
}, [4, 4]));

export const plastic = (c) => keep("p" + c, () => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.18 }));
export const wood = (c = "#e2b67e") => keep("w" + c, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.62, map: grain() }));
export const felt = (c) => keep("f" + c, () => new THREE.MeshPhysicalMaterial({ color: c, roughness: 1, map: fuzz(), sheen: 0.6, sheenRoughness: 0.7, sheenColor: new THREE.Color(c).lerp(new THREE.Color("#fff"), 0.5) }));
export const cork = () => keep("cork", () => new THREE.MeshStandardMaterial({ map: speckle(), roughness: 0.95 }));
export const card = (c = "#c99b66") => keep("c" + c, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92 }));
export const paper = (c = "#ffffff") => keep("pa" + c, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, side: THREE.DoubleSide }));
export const metal = (c = "#c9ced6") => keep("m" + c, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.45 }));
export const glow = (c, k = 1.4) => keep("g" + c + k, () => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k, roughness: 0.5 }));
export const marbleGlass = (c) => keep("mg" + c, () => {
  const base = new THREE.Color(c), light = base.clone().lerp(new THREE.Color("#fff"), 0.72).getStyle(), deep = base.clone().multiplyScalar(0.62).getStyle();
  const map = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = base.getStyle(); g.fillRect(0, 0, w, h);
    for (let k = 0; k < 3; k++) for (const [st, lw, off] of [[deep, 30, 0], [light, 20, 24]]) { g.strokeStyle = st; g.lineWidth = lw; g.beginPath(); for (let y = -10; y <= h + 10; y += 8) { const x = (k / 3) * w + off + Math.sin(y / 34 + k) * 34 + y * 0.35; y < 0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); }
  });
  return new THREE.MeshPhysicalMaterial({ map, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 });
});
/** Text or a number painted on a small label. */
export const label = (text, { bg = "#fffdf6", ink = "#17233a", w = 128, h = 128, size = 84 } = {}) => keep(`l${text}|${bg}|${ink}|${w}|${h}|${size}`, () => new THREE.MeshStandardMaterial({ roughness: 0.6, map: canvasTex(w, h, (g) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = ink; g.font = `600 ${size}px Jost, Futura, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, w / 2, h / 2 + size * 0.04); }) }));
