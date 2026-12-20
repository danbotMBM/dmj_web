// Tank Tactics — Canvas 2D renderer. Reads sim state, never writes it.

import { T } from "./sim.js";

const INK = "#2b2118";
const COL = {
  floor: "#f3dfb4", floorLine: "rgba(150, 110, 60, 0.12)",
  wall: "#d9924a", wallTop: "#f2b66d", wallEdge: "#a4612a",
  tank: [
    { body: "#3d7fe0", dark: "#2455a6", turret: "#6aa3f5" },
    { body: "#ef4b3c", dark: "#b42b1f", turret: "#ff7a6b" },
  ],
  bullet: "#f8f4ea", bulletEdge: "#3a3128",
  mine: "#e8c547", mineArmed: "#d6452f",
  blast: "255, 160, 60",
};

export class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext("2d");
    this.trails = new Map();   // bullet id -> [{x,y}]
    this.fx = [];              // short-lived puffs
    this.scorch = [];
    this.frame = 0;
  }

  resize(map) {
    const pad = 1; // one tile of outer wall drawn
    const cssW = this.cv.clientWidth, cssH = this.cv.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cv.width = Math.round(cssW * dpr);
    this.cv.height = Math.round(cssH * dpr);
    const tilesW = map.W + 2 * pad, tilesH = map.H + 2 * pad;
    this.scale = Math.min(this.cv.width / tilesW, this.cv.height / tilesH);
    this.ox = (this.cv.width - tilesW * this.scale) / 2 + pad * this.scale;
    this.oy = (this.cv.height - tilesH * this.scale) / 2 + pad * this.scale;
    this.dpr = dpr;
  }

  // canvas CSS pixel -> world tile coords
  toWorld(px, py) {
    return { x: (px * this.dpr - this.ox) / this.scale, y: (py * this.dpr - this.oy) / this.scale };
  }

  newRound() { this.trails.clear(); this.fx = []; this.scorch = []; }

  events(s) {
    for (const e of s.events) {
      if (e.type === "pop" || e.type === "clash") this.fx.push({ x: e.x, y: e.y, t: 0, life: 14, r: 0.35 });
      if (e.type === "overheat") {
        const t = s.tanks[e.tank];
        this.fx.push({ x: t.x, y: t.y, t: 0, life: 24, r: 0.8, hot: true });
      }
      if (e.type === "kill") {
        const t = s.tanks[e.tank];
        this.scorch.push({ x: t.x, y: t.y });
        this.fx.push({ x: t.x, y: t.y, t: 0, life: 30, r: 1.1 });
      }
    }
  }

  draw(s, opts = {}) {
    const c = this.ctx, k = this.scale, map = s.map;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    c.setTransform(k, 0, 0, k, this.ox, this.oy);

    // floor
    c.fillStyle = COL.floor;
    c.fillRect(0, 0, map.W, map.H);
    c.strokeStyle = COL.floorLine;
    c.lineWidth = 0.03;
    c.beginPath();
    for (let x = 1; x < map.W; x++) { c.moveTo(x, 0); c.lineTo(x, map.H); }
    for (let y = 1; y < map.H; y++) { c.moveTo(0, y); c.lineTo(map.W, y); }
    c.stroke();

    // scorch marks
    c.fillStyle = "rgba(40, 30, 20, 0.25)";
    for (const sc of this.scorch) { c.beginPath(); c.arc(sc.x, sc.y, 0.7, 0, Math.PI * 2); c.fill(); }

    // walls (outer walls clipped to one visible tile)
    for (const w of map.walls) {
      let { x, y, w: ww, h } = w;
      if (w.outer) {
        x = Math.max(x, -1); y = Math.max(y, -1);
        ww = Math.min(w.x + w.w, map.W + 1) - x; h = Math.min(w.y + w.h, map.H + 1) - y;
      }
      // toy blocks: a dark base for depth, a lighter top face, a thick outline
      c.fillStyle = INK;
      c.fillRect(x - 0.03, y - 0.03, ww + 0.06, h + 0.2);
      c.fillStyle = COL.wallEdge;
      c.fillRect(x, y + 0.14, ww, h);
      c.fillStyle = COL.wall;
      c.fillRect(x, y, ww, h - 0.02);
      c.fillStyle = COL.wallTop;
      c.fillRect(x + 0.08, y + 0.07, ww - 0.16, Math.min(0.22, h * 0.32));
    }

    // mines
    for (const m of s.mines) {
      const armed = m.age >= T.mineArm;
      const blink = armed && Math.floor(m.age / 30) % 4 === 0; // slow idle pulse once armed
      // With both of a tank's mines down, ring the older one: it's the next to remote-detonate.
      const own = s.mines.filter((o) => o.owner === m.owner);
      if (own.length >= T.mineCap && own[0] === m) {
        c.strokeStyle = COL.tank[m.owner].body;
        c.lineWidth = 0.06;
        c.setLineDash([0.12, 0.1]);
        c.beginPath(); c.arc(m.x, m.y, 0.48, 0, Math.PI * 2); c.stroke();
        c.setLineDash([]);
      }
      c.fillStyle = "rgba(0,0,0,0.25)";
      c.beginPath(); c.arc(m.x + 0.04, m.y + 0.06, 0.3, 0, Math.PI * 2); c.fill();
      c.fillStyle = COL.mine;
      c.globalAlpha = armed ? 1 : 0.55;
      c.beginPath(); c.arc(m.x, m.y, 0.3, 0, Math.PI * 2); c.fill();
      c.globalAlpha = 1;
      c.fillStyle = blink ? "#fff" : armed ? COL.mineArmed : "#8a7a40";
      c.beginPath(); c.arc(m.x, m.y, 0.11, 0, Math.PI * 2); c.fill();
      c.strokeStyle = COL.tank[m.owner].dark;
      c.lineWidth = 0.05;
      c.beginPath(); c.arc(m.x, m.y, 0.3, 0, Math.PI * 2); c.stroke();
    }

    // bullet trails + bullets
    const live = new Set();
    for (const b of s.bullets) {
      live.add(b.id);
      let tr = this.trails.get(b.id);
      if (!tr) { tr = []; this.trails.set(b.id, tr); }
      tr.push({ x: b.x, y: b.y });
      if (tr.length > 14) tr.shift();
    }
    for (const id of this.trails.keys()) if (!live.has(id)) this.trails.delete(id);
    for (const tr of this.trails.values()) {
      for (let i = 0; i < tr.length; i += 2) {
        c.fillStyle = `rgba(250, 245, 235, ${0.05 + (i / tr.length) * 0.35})`;
        c.beginPath(); c.arc(tr[i].x, tr[i].y, 0.06 + (i / tr.length) * 0.08, 0, Math.PI * 2); c.fill();
      }
    }
    for (const b of s.bullets) {
      const a = Math.atan2(b.vy, b.vx);
      c.save();
      c.translate(b.x, b.y); c.rotate(a);
      c.fillStyle = COL.bullet; c.strokeStyle = COL.bulletEdge; c.lineWidth = 0.04;
      c.beginPath();
      c.moveTo(0.2, 0); c.lineTo(0.04, -0.1); c.lineTo(-0.16, -0.1); c.lineTo(-0.16, 0.1); c.lineTo(0.04, 0.1); c.closePath();
      c.fill(); c.stroke();
      c.restore();
    }

    // tanks
    for (const t of s.tanks) {
      if (!t.alive) continue;
      const pal = COL.tank[t.id];
      c.save();
      c.translate(t.x, t.y);
      c.fillStyle = "rgba(0,0,0,0.22)";
      c.beginPath(); c.ellipse(0.06, 0.1, 0.52, 0.46, 0, 0, Math.PI * 2); c.fill();
      c.save();
      c.rotate(t.body);
      c.strokeStyle = INK; c.lineWidth = 0.07; c.lineJoin = "round";
      c.fillStyle = pal.dark;
      rrect(c, -0.5, -0.48, 1.0, 0.22, 0.08); c.fill(); c.stroke();   // treads
      rrect(c, -0.5, 0.26, 1.0, 0.22, 0.08); c.fill(); c.stroke();
      c.fillStyle = pal.body;
      rrect(c, -0.42, -0.32, 0.84, 0.64, 0.12); c.fill(); c.stroke();
      c.fillStyle = "rgba(255,255,255,0.28)";
      rrect(c, -0.34, -0.26, 0.5, 0.14, 0.06); c.fill();
      c.restore();
      // overheated: a pulsing glow round the hull
      if (t.overheated) {
        const pulse = 0.5 + 0.5 * Math.sin(this.frame * 0.25);
        c.fillStyle = `rgba(255, 90, 30, ${0.18 + 0.22 * pulse})`;
        c.beginPath(); c.arc(0, 0, 0.78 + 0.06 * pulse, 0, Math.PI * 2); c.fill();
      }
      c.rotate(t.turret);
      c.strokeStyle = INK; c.lineWidth = 0.07;
      // the barrel glows as it heats up
      c.fillStyle = t.heat > 0.05 ? mix(pal.dark, "#ff5a1f", Math.min(1, t.heat)) : pal.dark;
      rrect(c, 0.05, -0.09, 0.62, 0.18, 0.05); c.fill(); c.stroke();
      c.fillStyle = pal.turret;
      c.beginPath(); c.arc(0, 0, 0.26, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = "rgba(255,255,255,0.35)";
      c.beginPath(); c.arc(-0.07, -0.08, 0.08, 0, Math.PI * 2); c.fill();
      c.restore();
      // heat bar under the tank while there's any heat
      if (t.heat > 0) {
        const w = 0.9, y = t.y + 0.66;
        c.fillStyle = "rgba(43, 33, 24, 0.35)";
        rrect(c, t.x - w / 2, y, w, 0.12, 0.05); c.fill();
        c.fillStyle = t.overheated ? "#e8401c" : mix("#f2c14e", "#e8401c", t.heat);
        rrect(c, t.x - w / 2, y, w * t.heat, 0.12, 0.05); c.fill();
      }
      // steam while overheated
      if (t.overheated && this.frame % 7 === 0) this.fx.push({ x: t.x + (Math.random() - 0.5) * 0.5, y: t.y - 0.2, t: 0, life: 26, r: 0.22, rise: true });
    }
    this.frame++;

    // aim line for the human (direction only, no bounce preview)
    if (opts.aimFor != null && s.tanks[opts.aimFor].alive && opts.aimAt) {
      const t = s.tanks[opts.aimFor];
      c.strokeStyle = "rgba(62, 111, 181, 0.35)";
      c.lineWidth = 0.05;
      c.setLineDash([0.15, 0.15]);
      c.beginPath(); c.moveTo(t.x, t.y);
      c.lineTo(t.x + Math.cos(opts.aimAt) * 1.6, t.y + Math.sin(opts.aimAt) * 1.6);
      c.stroke();
      c.setLineDash([]);
    }

    // blasts
    for (const bl of s.blasts) {
      const p = 1 - bl.ttl / 30;
      c.fillStyle = `rgba(${COL.blast}, ${0.7 * (1 - p)})`;
      c.beginPath(); c.arc(bl.x, bl.y, T.mineBlast * (0.5 + 0.5 * Math.sqrt(p)), 0, Math.PI * 2); c.fill();
      c.fillStyle = `rgba(255, 240, 200, ${0.8 * (1 - p)})`;
      c.beginPath(); c.arc(bl.x, bl.y, T.mineBlast * 0.4 * (1 - p), 0, Math.PI * 2); c.fill();
    }

    // puffs
    this.fx = this.fx.filter((f) => ++f.t < f.life);
    for (const f of this.fx) {
      const p = f.t / f.life;
      c.fillStyle = f.hot ? `rgba(255, 110, 40, ${0.5 * (1 - p)})` : f.rise ? `rgba(235, 230, 220, ${0.6 * (1 - p)})` : `rgba(90, 80, 70, ${0.45 * (1 - p)})`;
      c.beginPath(); c.arc(f.x, f.rise ? f.y - p * 0.8 : f.y, f.r * (0.4 + p), 0, Math.PI * 2); c.fill();
    }

    // extra layer drawn in world units (the ?debug view)
    if (opts.overlay) { c.save(); opts.overlay(c); c.restore(); }
  }
}

// blend two #rrggbb colours
function mix(a, b, t) {
  const p = (h, i) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t)).join(",")})`;
}

// rounded rectangle path
function rrect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
