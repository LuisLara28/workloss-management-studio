import { mix, rgba, type MotionPalette, type RGB } from './palette';

/**
 * Procedural backgrounds drawn on a 2D canvas. Each one is a small, deterministic function of time: no images, no
 * network, no WebGL. They paint below the content at reduced resolution (the browser scales the canvas up), so even a
 * full-window background costs a few milliseconds per frame at the low frame rates used here.
 */
export interface DrawOptions {
  /** 0–1: strength of color and motion. */
  intensity: number;
  low: boolean;
}
export interface Renderer {
  /** Canvas resolution relative to CSS pixels. */
  scale: (low: boolean) => number;
  /** Frames per second at normal speed. */
  fps: (low: boolean) => number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number, t: number, p: MotionPalette, o: DrawOptions) => void;
}

const TAU = Math.PI * 2;

function fillBase(ctx: CanvasRenderingContext2D, w: number, h: number, p: MotionPalette) {
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = rgba(p.base, 1);
  ctx.fillRect(0, 0, w, h);
}

/** Aurora Flow: large soft color fields drifting on slow, unrelated orbits (a moving mesh gradient). */
export function aurora(): Renderer {
  return {
    scale: (low) => (low ? 0.16 : 0.25),
    fps: (low) => (low ? 12 : 24),
    draw(ctx, w, h, t, p, o) {
      fillBase(ctx, w, h, p);
      const colors: RGB[] = [p.series[0]!, p.line, p.series[2]!, p.accent, p.series[1]!];
      const strength = (p.dark ? 0.62 : 0.38) * (0.35 + 0.65 * o.intensity);
      ctx.globalCompositeOperation = p.dark ? 'screen' : 'source-over';
      const m = Math.max(w, h);
      colors.forEach((c, i) => {
        const x = w * (0.5 + 0.42 * Math.sin(t * 0.061 * (1 + i * 0.17) + i * 1.9));
        const y = h * (0.5 + 0.38 * Math.cos(t * 0.047 * (1 + i * 0.13) + i * 2.6));
        const r = m * (0.42 + 0.1 * Math.sin(t * 0.083 + i * 1.3));
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, rgba(c, strength));
        g.addColorStop(0.55, rgba(c, strength * 0.35));
        g.addColorStop(1, rgba(c, 0));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      });
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}

/** Industrial Topography: iso-lines of a slowly changing height field (marching squares), every fifth line stronger. */
export function topography(): Renderer {
  return {
    scale: (low) => (low ? 0.5 : 0.75),
    fps: (low) => (low ? 8 : 15),
    draw(ctx, w, h, t, p, o) {
      fillBase(ctx, w, h, p);
      const cell = Math.max(8, Math.round((o.low ? 22 : 15) * (w / 1200 + 0.5)));
      const cols = Math.ceil(w / cell) + 1;
      const rows = Math.ceil(h / cell) + 1;
      const hills = [0, 1, 2, 3, 4].map((i) => ({
        x: 0.5 + 0.45 * Math.sin(t * 0.021 * (1 + i * 0.2) + i * 2.1),
        y: 0.5 + 0.42 * Math.cos(t * 0.017 * (1 + i * 0.15) + i * 1.4),
        s: 0.16 + 0.07 * ((i * 37) % 5) / 4,
        a: i % 2 ? -0.8 : 1,
      }));
      const f = new Float32Array(cols * rows);
      let lo = Infinity;
      let hi = -Infinity;
      const aspect = w / h;
      for (let j = 0; j < rows; j++) {
        const v = (j * cell) / h;
        for (let i = 0; i < cols; i++) {
          const u = (i * cell) / w;
          let z = 0.18 * Math.sin(u * 5.1 + t * 0.03) * Math.cos(v * 4.3 - t * 0.025);
          for (const k of hills) {
            const dx = (u - k.x) * aspect;
            const dy = v - k.y;
            z += k.a * Math.exp(-(dx * dx + dy * dy) / (k.s * k.s));
          }
          f[j * cols + i] = z;
          if (z < lo) lo = z;
          if (z > hi) hi = z;
        }
      }
      const levels = o.low ? 9 : 14;
      const line: RGB = p.dark ? mix(p.ink, p.line, 0.35) : mix(p.ink, p.series[0]!, 0.25);
      const baseAlpha = (p.dark ? 0.1 : 0.12) + 0.16 * o.intensity;
      for (let l = 1; l < levels; l++) {
        const iso = lo + ((hi - lo) * l) / levels;
        const major = l % 5 === 0;
        ctx.beginPath();
        for (let j = 0; j < rows - 1; j++) {
          for (let i = 0; i < cols - 1; i++) {
            const a = f[j * cols + i]!;
            const b = f[j * cols + i + 1]!;
            const c = f[(j + 1) * cols + i + 1]!;
            const d = f[(j + 1) * cols + i]!;
            const idx = (a > iso ? 8 : 0) | (b > iso ? 4 : 0) | (c > iso ? 2 : 0) | (d > iso ? 1 : 0);
            if (idx === 0 || idx === 15) continue;
            const x = i * cell;
            const y = j * cell;
            const top = (): [number, number] => [x + cell * ((iso - a) / (b - a)), y];
            const right = (): [number, number] => [x + cell, y + cell * ((iso - b) / (c - b))];
            const bottom = (): [number, number] => [x + cell * ((iso - d) / (c - d)), y + cell];
            const left = (): [number, number] => [x, y + cell * ((iso - a) / (d - a))];
            const seg = (p1: [number, number], p2: [number, number]) => {
              ctx.moveTo(p1[0], p1[1]);
              ctx.lineTo(p2[0], p2[1]);
            };
            switch (idx) {
              case 1: case 14: seg(left(), bottom()); break;
              case 2: case 13: seg(bottom(), right()); break;
              case 3: case 12: seg(left(), right()); break;
              case 4: case 11: seg(top(), right()); break;
              case 5: seg(left(), top()); seg(bottom(), right()); break;
              case 6: case 9: seg(top(), bottom()); break;
              case 7: case 8: seg(left(), top()); break;
              case 10: seg(left(), bottom()); seg(top(), right()); break;
            }
          }
        }
        ctx.strokeStyle = rgba(major ? mix(line, p.accent, 0.5) : line, major ? baseAlpha * 1.7 : baseAlpha);
        ctx.lineWidth = major ? 1.4 : 0.9;
        ctx.stroke();
      }
    },
  };
}

/** Material Flow: bundles of fine parallel strands folding slowly, like fabric under light. */
export function material(): Renderer {
  return {
    scale: (low) => (low ? 0.5 : 0.75),
    fps: (low) => (low ? 10 : 20),
    draw(ctx, w, h, t, p, o) {
      fillBase(ctx, w, h, p);
      const bands: { c: RGB; y: number; amp: number; k: number; w: number; ph: number }[] = [
        { c: p.series[0]!, y: 0.28, amp: 0.1, k: 1.6, w: 0.11, ph: 0 },
        { c: p.line, y: 0.55, amp: 0.13, k: 1.15, w: 0.08, ph: 2.1 },
        { c: p.series[2]!, y: 0.78, amp: 0.09, k: 2.1, w: 0.13, ph: 4.2 },
      ];
      const strands = o.low ? 10 : 18;
      const step = Math.max(6, Math.round(w / 140));
      const strength = (p.dark ? 0.34 : 0.26) * (0.4 + 0.6 * o.intensity);
      ctx.lineWidth = 1;
      for (const b of bands) {
        for (let s = 0; s < strands; s++) {
          const off = (s / (strands - 1) - 0.5) * h * 0.16;
          const center = 1 - Math.abs(s / (strands - 1) - 0.5) * 2;
          ctx.beginPath();
          for (let x = -step; x <= w + step; x += step) {
            const u = x / w;
            const fold = Math.sin(u * TAU * b.k + t * b.w + b.ph);
            const weave = Math.sin(u * TAU * 7 + s * 0.6 + t * 0.15) * 0.004;
            const y = h * (b.y + b.amp * fold + weave) + off * (0.55 + 0.45 * Math.cos(u * TAU * 0.8 + t * 0.05 + b.ph));
            if (x === -step) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = rgba(mix(b.c, p.ink, p.dark ? 0.12 : 0), strength * (0.25 + 0.75 * center));
          ctx.stroke();
        }
      }
    },
  };
}

/** Data Network: sparse drifting points joined when close; few, slow and faint by design. */
export function network(): Renderer {
  let pts: { x: number; y: number; vx: number; vy: number }[] = [];
  let lastT = 0;
  let lastCount = 0;
  return {
    scale: () => 1,
    fps: (low) => (low ? 12 : 24),
    draw(ctx, w, h, t, p, o) {
      fillBase(ctx, w, h, p);
      const count = Math.round(Math.max(24, Math.min(o.low ? 50 : 90, (w * h) / 16000)));
      if (count !== lastCount) {
        let seed = 7;
        const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        pts = Array.from({ length: count }, () => ({ x: rnd(), y: rnd(), vx: (rnd() - 0.5) * 0.012, vy: (rnd() - 0.5) * 0.012 }));
        lastCount = count;
      }
      const dt = Math.min(0.2, Math.max(0, t - lastT));
      lastT = t;
      for (const q of pts) {
        q.x = (q.x + q.vx * dt + 1) % 1;
        q.y = (q.y + q.vy * dt + 1) % 1;
      }
      const reach = Math.min(200, Math.max(130, Math.min(w, h) * 0.22));
      const lineColor = mix(p.line, p.ink, p.dark ? 0.2 : 0.1);
      const strength = (p.dark ? 0.55 : 0.42) * (0.4 + 0.6 * o.intensity);
      ctx.lineWidth = 1;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!;
        const ax = a.x * w;
        const ay = a.y * h;
        for (let j = i + 1; j < pts.length; j++) {
          const b = pts[j]!;
          const dx = ax - b.x * w;
          const dy = ay - b.y * h;
          const d2 = dx * dx + dy * dy;
          if (d2 > reach * reach) continue;
          const k = 1 - Math.sqrt(d2) / reach;
          ctx.strokeStyle = rgba(lineColor, strength * k * k);
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(b.x * w, b.y * h);
          ctx.stroke();
        }
      }
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!;
        ctx.fillStyle = rgba(i % 7 === 0 ? p.accent : lineColor, strength * 1.8);
        ctx.beginPath();
        ctx.arc(a.x * w, a.y * h, i % 7 === 0 ? 2 : 1.4, 0, TAU);
        ctx.fill();
      }
    },
  };
}

/** Slow folded ribbons; no assets or network. */
export function obsidianFlow():Renderer{
  return {scale:low=>low ? 0.35 : 0.6,fps:low=>low?8:16,draw(ctx,w,h,t,p,o){
    fillBase(ctx,w,h,p);
    const bands=o.low?5:8;
    for(let i=0;i<bands;i++){
      const y=h*(i/(bands-1)),amp=h*(.09+.05*o.intensity),phase=i*.63+t*.045;
      ctx.beginPath();
      for(let x=-12;x<=w+12;x+=8){const yy=y+amp*Math.sin(x/w*TAU*.85+phase)+h*.045*Math.sin(x/w*TAU*2.1-phase);if(x===-12)ctx.moveTo(x,yy);else ctx.lineTo(x,yy);}
      const grad=ctx.createLinearGradient(0,0,w,h);
      grad.addColorStop(0,rgba(p.base,.1));grad.addColorStop(.38,rgba(p.series[i%p.series.length]!, .12+.22*o.intensity));grad.addColorStop(.62,rgba(p.ink,.07+.1*o.intensity));grad.addColorStop(1,rgba(p.base,.05));
      ctx.lineWidth=h*.115;ctx.strokeStyle=grad;ctx.stroke();
      ctx.lineWidth=Math.max(1,h*.003);ctx.strokeStyle=rgba(p.accent,.15+.2*o.intensity);ctx.stroke();
    }
  }};
}
export function ambientParticles():Renderer{
  return {scale:low=>low ? 0.35 : 0.6,fps:low=>low?8:16,draw(ctx,w,h,t,p,o){
    fillBase(ctx,w,h,p);
    const count=o.low?22:48;
    for(let i=0;i<count;i++){
      const x=((i*.618033+t*.002*(1+i%3))%1)*w,y=((i*.414214+t*.0015*(1+i%5))%1)*h;
      const radius=Math.max(3,Math.min(w,h)*(.012+(i%5)*.004));
      const g=ctx.createRadialGradient(x,y,0,x,y,radius);
      const c=p.series[i%p.series.length]!;
      g.addColorStop(0,rgba(c,.2+.35*o.intensity));g.addColorStop(1,rgba(c,0));
      ctx.fillStyle=g;ctx.fillRect(x-radius,y-radius,radius*2,radius*2);
    }
  }};
}
export const RENDERERS = { aurora, topography, material, network, 'obsidian-flow':obsidianFlow, 'ambient-particles':ambientParticles } as const;
export type CanvasBackground = keyof typeof RENDERERS;
export const isCanvasBackground = (b: string): b is CanvasBackground => b in RENDERERS;
