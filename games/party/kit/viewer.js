// Shelf of every shared asset. ?show=hats|bodies|props
import { Stage, liveHat } from "./stage.js";
import { HATS, hatName } from "./hats.js";
import { BODIES, PROPS, makeToy, makeProp } from "./toys.js";
import { COLOR_IDS } from "./palette.js";
import { cork } from "./materials.js";
import { box } from "./shapes.js";
const $ = (s) => document.querySelector(s), stage = new Stage($("#stage"), $("#labels")); let items = [], pts = [];
const SETS = {
  hats: ["Hats and colors", () => HATS.map((h, i) => ({ o: makeToy("figure", COLOR_IDS[i % 10], h), name: hatName(h), face: true }))],
  bodies: ["Bodies", () => Object.keys(BODIES).map((b, i) => ({ o: makeToy(b, COLOR_IDS[(i * 3) % 10], HATS[(i * 5) % 12]), name: BODIES[b].name, face: true, y: 1.9 }))],
  props: ["Props", () => Object.keys(PROPS).map((p) => ({ o: makeProp(p), name: PROPS[p][0], y: 2 }))],
};
function show(id) {
  stage.clear(); stage.layer.replaceChildren(); items = SETS[id][1](); const cols = Math.ceil(Math.sqrt(items.length * 2)), rows = Math.ceil(items.length / cols), gap = 2.7; pts = [];
  stage.root.add(box(cols * gap + 0.6, 0.4, rows * gap + 0.6, cork(), 0, -0.2, 0, 0.1)); stage.scatter((cols * gap) / 2 + 2, (rows * gap) / 2 + 2); stage.shadowArea((cols * gap) / 2 + 2);
  items.forEach((it, i) => { const x = ((i % cols) - (cols - 1) / 2) * gap, z = (Math.floor(i / cols) - (rows - 1) / 2) * gap; const holder = it.o; holder.position.x = x; holder.position.z = z; holder.scale.multiplyScalar(id === "props" ? 1 : 1.35); stage.root.add(holder); it.x = x; it.z = z; it.el = document.createElement("div"); it.el.className = "tag plain"; it.el.textContent = it.name; stage.layer.append(it.el); pts.push({ x: x - 1, y: 0, z: z + 1 }, { x: x + 1, y: 1.6, z: z - 1 }); });
  for (const b of $("#nav").children) b.setAttribute("aria-pressed", String(b.dataset.id === id));
}
for (const id in SETS) { const b = document.createElement("button"); b.type = "button"; b.className = "btn pick"; b.dataset.id = id; b.textContent = SETS[id][0]; b.onclick = () => show(id); $("#nav").append(b); }
stage.inset = { left: 0, right: 0, top: 70, bottom: 20 };
await document.fonts.load("600 20px Jost"); show(new URLSearchParams(location.search).get("show") || "hats");
let last = performance.now(), t = 0; requestAnimationFrame(function loop(now) { const dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt; stage.frame(pts, { pad: 0.5, pitch: 0.85 }); for (const it of items) { if (it.face) { it.o.rotation.y = -Math.PI / 2 + Math.sin(t * 0.9 + it.x) * 0.7; liveHat(it.o, dt); } else it.o.rotation.y = -0.6 + Math.sin(t * 0.6) * 0.4; stage.place(it.el, it.x, -0.02, it.z + 1.35); } stage.render(dt); requestAnimationFrame(loop); });
