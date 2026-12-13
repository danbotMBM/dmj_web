// Paper confetti on a 2D canvas: little cut-paper rectangles that flutter down.
// const c = new Confetti(canvas); c.burst(); each frame: c.draw(dt) (returns true while any are falling).

const COLORS = ['#c8402e', '#e0a43a', '#4f8a4b', '#5f8fb4', '#f6f1e4', '#b98a54', '#d76f93'];

export class Confetti {
  constructor(canvas) { this.cv = canvas; this.ctx = canvas.getContext('2d'); this.bits = []; }

  burst(n = 160) {
    const W = this.cv.clientWidth, H = this.cv.clientHeight;
    for (let i = 0; i < n; i++) {
      const fromLeft = i % 2 === 0;                       // two cannons, bottom corners, aimed inward and up
      const ang = (fromLeft ? -60 : -120) + (Math.random() - 0.5) * 40;
      const sp = (0.9 + Math.random() * 0.7) * H * 1.35;
      this.bits.push({
        x: fromLeft ? W * 0.04 : W * 0.96, y: H * 1.02,
        vx: Math.cos(ang * Math.PI / 180) * sp, vy: Math.sin(ang * Math.PI / 180) * sp,
        w: 6 + Math.random() * 7, h: 3 + Math.random() * 4,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 14,
        flip: Math.random() * 6.28, vf: 6 + Math.random() * 8,
        c: COLORS[(Math.random() * COLORS.length) | 0], life: 0,
      });
    }
  }

  draw(dt) {
    const cv = this.cv, ctx = this.ctx, dpr = Math.min(devicePixelRatio, 2);
    const W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    if (!this.bits.length) return false;
    const g = H * 0.9;
    for (const b of this.bits) {
      b.life += dt;
      b.vy += g * dt;
      const drag = b.vy > 0 ? 3.2 : 1.2;                  // paper: falls slowly, flutters sideways
      b.vx -= b.vx * drag * dt; b.vy -= b.vy * drag * 0.9 * dt;
      b.x += (b.vx + Math.sin(b.life * 3 + b.flip) * 30) * dt; b.y += b.vy * dt;
      b.rot += b.vr * dt; b.flip += b.vf * dt;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot); ctx.scale(1, Math.cos(b.flip));
      ctx.fillStyle = b.c; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      ctx.restore();
    }
    this.bits = this.bits.filter(b => b.y < H + 30 && b.life < 7);
    return true;
  }
}
