import { mix, rgba, type MotionPalette, type RGB } from './palette';

/**
 * Procedural backgrounds drawn on a 2D canvas. Each one is a small, deterministic function of time: no images, no
 * network, no WebGL. They paint below the content at reduced resolution (the browser scales the canvas up), so even a
 * full-window background costs a few milliseconds per frame at the low frame rates used here.
 */
/** Scene parameters from Background Studio (see SCENE_PARAMS for which background uses which). */
export interface SceneOptions {
  sceneScale: number;
  lightAngle: number;
  reflection: number;
  atmosphere: number;
  particleDensity: number;
  depthOfField: number;
}
export const DEFAULT_SCENE: SceneOptions = { sceneScale: 1, lightAngle: 135, reflection: 0.5, atmosphere: 0.35, particleDensity: 1, depthOfField: 0 };
export interface DrawOptions {
  /** 0–1: strength of color and motion. */
  intensity: number;
  low: boolean;
  scene?: SceneOptions;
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
      // Scene scale zooms the terrain around the centre.
      const S = o.scene?.sceneScale ?? 1;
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
        const v = ((j * cell) / h - 0.5) / S + 0.5;
        for (let i = 0; i < cols; i++) {
          const u = ((i * cell) / w - 0.5) / S + 0.5;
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



/**
 * Frost: frosted conifers seen from above, the look of a winter forest photographed by drone, drawn from code (no image
 * files). Each tree is a whorl of branches with needles that thin toward the tips; far trees are smaller, dimmer and
 * blurred, near ones sharp. The field is drawn once per size and palette into an offscreen canvas; frames only drift it
 * slowly and let a few ice crystals glint, so it costs almost nothing while the app runs.
 */
export function frost(): Renderer {
  type Spark = { x: number; y: number; r: number; phase: number };
  let cache: { key: string; canvas: HTMLCanvasElement | OffscreenCanvas | null; sparks: Spark[] } | null = null;
  const surface = (w: number, h: number): HTMLCanvasElement | OffscreenCanvas | null => {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined') return Object.assign(document.createElement('canvas'), { width: w, height: h });
    return null; // No canvas to cache in (tests): draw straight into the frame.
  };
  const seeded = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  function paint(g: CanvasRenderingContext2D, W: number, H: number, p: MotionPalette, o: DrawOptions): Spark[] {
    const rnd = seeded(20261214);
    const sc = o.scene ?? DEFAULT_SCENE;
    // Cold slate base: lighter where the light comes from (top left), deep where the panels sit (right).
    const base = p.dark ? mix(p.base, [34, 50, 66], 0.65) : mix(p.base, [196, 212, 224], 0.5);
    const lit = p.dark ? mix(base, [128, 156, 180], 0.62) : mix(base, [236, 243, 248], 0.7);
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, rgba(lit, 1));
    bg.addColorStop(0.55, rgba(base, 1));
    bg.addColorStop(1, rgba(mix(base, [0, 0, 0], p.dark ? 0.35 : 0.08), 1));
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    const frostInk: RGB = p.dark ? [236, 244, 252] : [255, 255, 255];
    const needleShadow: RGB = p.dark ? mix(base, [6, 14, 20], 0.6) : mix(base, [70, 92, 110], 0.55);
    const strength = 0.55 + 0.45 * o.intensity;

    // One spray: a curved stem, side shoots one level deep, short needles on both sides. Built as three paths (needle
    // shadow, frost, stem) and stroked once each, so a full field stays a single, fast paint.
    function spray(t: CanvasRenderingContext2D, x: number, y: number, ang: number, len: number, alpha: number, width: number) {
      // Segments as flat arrays (x0, y0, x1, y1, ...), drawn with one path each.
      const shadow: number[] = [], frostSegs: number[] = [], stems: number[] = [];
      const walk = (x0: number, y0: number, a0: number, l: number, shoots: boolean) => {
        const steps = Math.max(6, Math.round(l / 4));
        const bend = (rnd() - 0.5) * 0.5;
        let px = x0, py = y0;
        for (let i = 1; i <= steps; i++) {
          const k = i / steps;
          const a = a0 + bend * k * k;
          const nx = px + Math.cos(a) * (l / steps), ny = py + Math.sin(a) * (l / steps);
          stems.push(px, py, nx, ny);
          const nl = l * (0.11 - 0.07 * k) * (0.8 + 0.4 * rnd());
          for (const side of [-1, 1]) {
            const na = a + side * (1.05 - 0.35 * k) + (rnd() - 0.5) * 0.2;
            const ex = nx + Math.cos(na) * nl, ey = ny + Math.sin(na) * nl;
            shadow.push(nx, ny, ex, ey);
            frostSegs.push(nx, ny, nx + (ex - nx) * 0.9, ny + (ey - ny) * 0.9);
          }
          if (shoots && i % 5 === 3 && k < 0.85) walk(nx, ny, a + (i % 10 === 3 ? -1 : 1) * (0.55 + 0.3 * rnd()), l * (0.5 - 0.35 * k), false);
          px = nx; py = ny;
        }
      };
      walk(x, y, ang, len, true);
      const draw = (segs: number[], color: string, lw: number) => {
        t.strokeStyle = color;
        t.lineWidth = lw;
        t.beginPath();
        for (let i = 0; i < segs.length; i += 4) { t.moveTo(segs[i]!, segs[i + 1]!); t.lineTo(segs[i + 2]!, segs[i + 3]!); }
        t.stroke();
      };
      t.lineCap = 'round';
      draw(shadow, rgba(needleShadow, alpha * 0.6), width * 1.7);
      draw(frostSegs, rgba(frostInk, alpha * 0.82 * strength), width);
      draw(stems, rgba(frostInk, alpha * 0.7 * strength), width * 1.2);
    }
    // Fir sprays at three depths, far to near; the near ones large, as if the camera hovered just above the canopy.
    const layers = [
      { count: 46, size: 0.36, alpha: 0.34, width: 0.7, blur: 2.6 },
      { count: 26, size: 0.52, alpha: 0.58, width: 0.95, blur: 1 },
      { count: 12, size: 0.72, alpha: 0.95, width: 1.3, blur: 0 },
    ];
    // Counts follow the shape of the window, not the canvas resolution (low-performance mode draws at half size).
    const aspect = W / H / (16 / 9);
    for (const L of layers) {
      // Each depth is drawn sharp on its own canvas and blurred once when it is laid down.
      const layerCanvas = L.blur > 0 ? surface(W, H) : null;
      const t = (layerCanvas?.getContext('2d') as CanvasRenderingContext2D | null) ?? g;
      const count = Math.max(4, Math.round(L.count * aspect * sc.sceneScale));
      for (let i = 0; i < count; i++) {
        // Denser on the left two thirds (where the light falls), thinner under the panels on the right.
        const x = W * (Math.pow(rnd(), 1.2) * 1.15 - 0.08);
        const y = H * (rnd() * 1.2 - 0.1);
        spray(t, x, y, rnd() * TAU, (H * L.size * (0.75 + 0.5 * rnd())) / Math.max(0.6, sc.sceneScale), L.alpha, L.width * (W / 1600 + 0.4));
      }
      if (layerCanvas && t !== g) {
        g.filter = `blur(${(L.blur * Math.min(W, H)) / 900}px)`;
        g.drawImage(layerCanvas as CanvasImageSource, 0, 0);
        g.filter = 'none';
      }
    }
    g.filter = 'none';
    // Cold fog over the right side and the lower edge, so panels stay readable.
    const fog = g.createLinearGradient(W * 0.35, 0, W, 0);
    fog.addColorStop(0, rgba(base, 0));
    fog.addColorStop(1, rgba(mix(base, p.dark ? [8, 14, 20] : [220, 230, 238], 0.4), 0.2 + 0.45 * sc.atmosphere));
    g.fillStyle = fog;
    g.fillRect(0, 0, W, H);
    return Array.from({ length: Math.round(60 * aspect * (0.3 + sc.particleDensity)) }, () => ({ x: rnd() * W, y: rnd() * H, r: 0.6 + rnd() * 1.4, phase: rnd() * TAU }));
  }
  return {
    scale: (low) => (low ? 0.5 : 0.75),
    fps: (low) => (low ? 4 : 10),
    draw(ctx, w, h, t, p, o) {
      const sc = o.scene ?? DEFAULT_SCENE;
      const key = `${w}x${h}|${p.key}|${o.intensity.toFixed(2)}|${sc.sceneScale}|${sc.atmosphere}|${sc.particleDensity}`;
      const W = Math.ceil(w * 1.06), H = Math.ceil(h * 1.06);
      if (!cache || cache.key !== key) {
        const canvas = surface(W, H);
        const g = canvas ? (canvas.getContext('2d') as CanvasRenderingContext2D | null) : null;
        cache = { key, canvas: g ? canvas : null, sparks: g ? paint(g, W, H, p, o) : [] };
      }
      // A slow drift, like a drone hovering.
      const dx = -w * 0.03 * (0.5 + 0.5 * Math.sin(t * 0.021));
      const dy = -h * 0.03 * (0.5 + 0.5 * Math.cos(t * 0.017));
      if (cache.canvas) ctx.drawImage(cache.canvas as CanvasImageSource, dx, dy);
      else cache.sparks = paint(ctx, W, H, p, o);
      if (!o.low) {
        for (const s of cache.sparks) {
          const a = Math.max(0, Math.sin(t * 0.9 + s.phase)) ** 6 * 0.8 * (0.4 + 0.6 * o.intensity);
          if (a < 0.02) continue;
          ctx.fillStyle = rgba(p.dark ? [240, 248, 255] : [255, 255, 255], a);
          ctx.beginPath(); ctx.arc(s.x + dx, s.y + dy, s.r, 0, TAU); ctx.fill();
        }
      }
    },
  };
}

/** Low-power isometric illustration. */
export function industrialLandscape():Renderer {
 return {scale:low=>low ? .55 : .85,fps:low=>low?8:16,draw(ctx,w,h,t,p,o){
  fillBase(ctx,w,h,p);
  const unit=Math.min(w*.10,h*.18), ox=w*.68, oy=h*.43;
  const project=(x:number,y:number,z:number):[number,number]=>[ox+(x-z)*unit*.76,oy+(x+z)*unit*.36-y*unit];
  const poly=(v:[number,number][],color:RGB)=>{ctx.beginPath();ctx.moveTo(v[0]![0],v[0]![1]);for(const q of v.slice(1))ctx.lineTo(q[0],q[1]);ctx.lineTo(v[0]![0],v[0]![1]);ctx.fillStyle=rgba(color,1);ctx.fill();};
  const cuboid=(x:number,z:number,y:number,dx:number,dz:number,dy:number,c:RGB)=>{const b=project(x+dx,y,z),d=project(x,y,z+dz),e=project(x+dx,y,z+dz),A=project(x,y+dy,z),B=project(x+dx,y+dy,z),D=project(x,y+dy,z+dz),E=project(x+dx,y+dy,z+dz);poly([b,e,E,B],mix(c,[0,0,0],.28));poly([d,e,E,D],mix(c,[0,0,0],.13));poly([A,B,E,D],mix(c,[255,255,255],.16));};
  const steel=mix(p.surface,p.ink,p.dark ? .16 : .10),amber=mix(p.accent,[235,174,100],.3+.2*o.intensity);
  cuboid(-3,-2,-.45,6,4.6,.45,mix(p.surface,p.base,.4));
  cuboid(-2.6,-1.6,0,2.2,1.6,1.35,steel);cuboid(-2.7,-1.7,1.35,2.4,1.8,.10,mix(steel,p.ink,.18));
  cuboid(.2,-1.6,0,2.1,1.45,.95,steel);cuboid(.1,-1.7,.95,2.3,1.65,.10,mix(steel,p.ink,.18));
  for(let i=0;i<3;i++)cuboid(-2.4+i*.73,-1.35,1.45,.35,1.05,.06,mix(steel,p.line,.36));
  cuboid(-2.3,.55,0,1.75,1.10,.62,steel);cuboid(1.35,.48,0,.75,.75,1.35,mix(steel,p.ink,.22));
  cuboid(-.10,-1.85,0,.17,.17,2.1,steel);
  cuboid(2.15*Math.sin(t*.14)-.25,2.1,0,.5,.26,.23,amber);
  cuboid(-2.8,2.48,0,5.6,.035,.035,amber);
 }};
}
export const RENDERERS = { topography, frost, 'industrial-landscape': industrialLandscape } as const;
export type CanvasBackground = keyof typeof RENDERERS;
export const isCanvasBackground = (b: string): b is CanvasBackground => b in RENDERERS;
