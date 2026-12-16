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

/** Aurora Flow: large soft color fields drifting on slow, unrelated orbits (a moving mesh gradient). */
export function aurora(): Renderer {
  return {
    scale: low => low ? .28 : .52,
    fps: low => low ? 8 : 20,
    draw(ctx,w,h,t,p,o) {
      fillBase(ctx,w,h,p);
      const sc=o.scene??DEFAULT_SCENE, power=o.intensity;
      const max=Math.max(w,h), min=Math.min(w,h);
      const strength=(p.dark?.42:.24)*(.25+.75*power);
      // Three broad pools, weighted to the right of the reading zone.
      const pools=[p.series[0]!,p.series[2]!,p.line];
      ctx.globalCompositeOperation=p.dark?'screen':'source-over';
      pools.forEach((c,i)=>{
        const x=w*(.65+.20*Math.sin(t*.038+i*2.1));
        const y=h*(.32+.30*Math.cos(t*.031+i*1.9));
        const r=Math.max(1,max*(.42+.06*Math.sin(t*.047+i)));
        const g=ctx.createRadialGradient(x,y,0,x,y,r);
        g.addColorStop(0,rgba(c,strength*(.72+.28*sc.atmosphere)));
        g.addColorStop(.48,rgba(c,strength*.29));
        g.addColorStop(1,rgba(c,0));
        ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
      });
      // Slowly folding ribbons with fine vertical fibres, depth and a concentrated luminous rim.
      const layers=o.low?2:3, steps=o.low?30:60;
      for(let k=layers-1;k>=0;k--){
        const c=pools[k]!, phase=t*(.035+k*.006)+k*1.8;
        const points=Array.from({length:steps+1},(_,i)=>{
          const u=i/steps;
          const x=w*(-.08+1.16*u);
          const y=h*(.22+k*.155+.105*Math.sin(u*6.3+phase)+.045*Math.sin(u*12.8-phase*.7));
          const depth=h*(.16+.085*(.5+.5*Math.sin(u*6+phase+1)));
          return {x,y,depth};
        });
        const a=strength*(k===0?.78:.48);
        const g=ctx.createLinearGradient(0,0,w*.76,h*.65);
        g.addColorStop(0,rgba(c,0));g.addColorStop(.32,rgba(c,a*.24));
        g.addColorStop(.74,rgba(c,a));g.addColorStop(1,rgba(c,a*.48));
        for(let band=0;band<3;band++){
          const top=.22+band*.19,bottom=.89+band*.035;
          ctx.beginPath();
          points.forEach((q,i)=>{const y=q.y-q.depth*(1-top);if(i===0)ctx.moveTo(q.x,y);else ctx.lineTo(q.x,y);});
          for(let j=points.length-1;j>=0;j--){const q=points[j]!;ctx.lineTo(q.x,q.y-q.depth*(1-bottom));}
          ctx.closePath();ctx.fillStyle=g;
          // Narrower inner bands build a soft rim without per-frame blur.
          ctx.fill();
        }
        const fibre=mix(c,p.ink,p.dark?.18:0);
        ctx.beginPath();
        for(let i=0;i<points.length;i+=(o.low?3:2)){
          const q=points[i]!;if(q.x<w*.22)continue;
          ctx.moveTo(q.x,q.y-q.depth*.72);ctx.lineTo(q.x+min*.012,q.y-q.depth*.12);
        }
        ctx.lineWidth=.55;ctx.strokeStyle=rgba(fibre,a*.30);ctx.stroke();
        ctx.beginPath();points.forEach((q,i)=>{if(i===0)ctx.moveTo(q.x,q.y);else ctx.lineTo(q.x,q.y);});
        ctx.lineWidth=Math.max(.65,min*.0016);ctx.strokeStyle=rgba(fibre,a*.68);ctx.stroke();
      }
      ctx.globalCompositeOperation='source-over';
      // A quiet left-hand zone and atmosphere at the bottom.
      const veil=ctx.createLinearGradient(0,0,w,0);
      veil.addColorStop(0,rgba(p.base,.72));veil.addColorStop(.36,rgba(p.base,.30));veil.addColorStop(1,rgba(p.base,0));
      ctx.fillStyle=veil;ctx.fillRect(0,0,w,h);
      const haze=ctx.createLinearGradient(0,h*.48,0,h);
      haze.addColorStop(0,rgba(p.base,0));haze.addColorStop(1,rgba(p.base,sc.atmosphere*.64));
      ctx.fillStyle=haze;ctx.fillRect(0,0,w,h);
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
 * Material Flow: folded satin. Each fold is a filled ribbon shaded from its local slope against the light direction,
 * with a narrow specular sheen; no line strokes, no repeated pattern.
 */
export function material(): Renderer {
  return {
    scale: (low) => (low ? 0.45 : 0.7),
    fps: (low) => (low ? 10 : 20),
    draw(ctx, w, h, t, p, o) {
      fillBase(ctx, w, h, p);
      const sc = o.scene ?? DEFAULT_SCENE;
      const la = ((sc.lightAngle - 90) * Math.PI) / 180;
      // Screen coordinates (y down): light from the side opposite the shadow direction.
      const lx = -Math.cos(la), ly = -Math.sin(la);
      const k = 1 / sc.sceneScale;
      const folds: { c: RGB; y: number; amp: number; f: number; ph: number; v: number; th: number }[] = [
        { c: p.series[0]!, y: 0.24, amp: 0.09, f: 1.3, ph: 0, v: 0.10, th: 0.2 },
        { c: p.line, y: 0.52, amp: 0.12, f: 0.95, ph: 2.1, v: 0.075, th: 0.24 },
        { c: p.series[2]!, y: 0.80, amp: 0.08, f: 1.7, ph: 4.2, v: 0.12, th: 0.18 },
      ];
      const layers = o.low ? 4 : 6;
      const steps = o.low ? 28 : 56;
      const stops = o.low ? 8 : 14;
      const strength = (p.dark ? 0.5 : 0.36) * (0.4 + 0.6 * o.intensity);
      const sheen = 0.15 + 0.85 * sc.reflection;
      const center = (fd: (typeof folds)[number], u: number, layer: number) =>
        fd.y + fd.amp * Math.sin(u * TAU * fd.f * k + t * fd.v + fd.ph + layer * 0.22) + 0.02 * Math.sin(u * TAU * 3.1 * k - t * 0.05 + layer);
      for (const fd of folds) {
        for (let l = 0; l < layers; l++) {
          const off = (l / (layers - 1) - 0.5) * fd.th;
          // Each layer overlaps the next, so the fold reads as one continuous cloth, not separate stripes.
          const thick = (fd.th / (layers - 1)) * (2.3 + 0.5 * Math.sin(t * 0.04 + l));
          const yTop = (u: number) => h * (center(fd, u, l) + off);
          const yBot = (u: number) => h * (center(fd, u, l) + off + thick * (0.8 + 0.4 * Math.cos(u * TAU * 0.9 + t * 0.03 + fd.ph)));
          ctx.beginPath();
          ctx.moveTo(0, yTop(0));
          for (let j = 1; j <= steps; j++) ctx.lineTo((j / steps) * w, yTop(j / steps));
          for (let j = steps; j >= 0; j--) ctx.lineTo((j / steps) * w, yBot(j / steps));
          ctx.closePath();
          const g = ctx.createLinearGradient(0, 0, w, 0);
          const weight = 1 - Math.abs(l / (layers - 1) - 0.5) * 1.2;
          for (let s2 = 0; s2 <= stops; s2++) {
            const u = s2 / stops;
            const e = 0.002;
            const slope = ((center(fd, u + e, l) - center(fd, u - e, l)) / (2 * e)) * (h / w);
            const nx = -slope, ny = -1, len = Math.hypot(nx, ny);
            const shade = Math.max(0, (nx * lx + ny * ly) / len);
            const spec = Math.pow(shade, 24) * sheen;
            let c = mix(p.base, fd.c, strength * (0.12 + 0.88 * shade) * (0.6 + 0.4 * weight));
            c = mix(c, p.dark ? mix(p.ink, fd.c, 0.3) : [255, 255, 255], spec * (p.dark ? 0.45 : 0.6));
            g.addColorStop(u, rgba(c, 0.8 + 0.2 * weight));
          }
          ctx.fillStyle = g;
          ctx.fill();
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
      const count = Math.round(Math.max(12, Math.min(o.low ? 50 : 90, (w * h) / 16000) * (o.scene?.particleDensity ?? 1)));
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

/** Obsidian Flow v2: broad continuous folded surfaces, not repeated wave strokes. */
export function obsidianFlow():Renderer {
  const black:RGB=[5,8,13], silver:RGB=[210,222,239], white:RGB=[255,255,255];
  const folds=[
    {y:.12,slope:-.36,amp:.18,width:.50,phase:.4,velocity:.024,accent:.25},
    {y:.49,slope:-.48,amp:.23,width:.62,phase:2.1,velocity:.019,accent:.65},
    {y:.91,slope:-.42,amp:.19,width:.72,phase:3.7,velocity:.014,accent:.40},
  ];
  const bell=(x:number,c:number,w:number)=>Math.exp(-(((x-c)/w)**2));
  function glow(ctx:CanvasRenderingContext2D,w:number,h:number,x:number,y:number,r:number,c:RGB,a:number){
    const g=ctx.createRadialGradient(x*w,y*h,0,x*w,y*h,Math.max(w,h)*r);
    g.addColorStop(0,rgba(c,a));g.addColorStop(.48,rgba(c,a*.30));g.addColorStop(1,rgba(c,0));
    ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
  }
  return {
    scale:low=>low ? .55 : .9,
    fps:low=>low?8:20,
    draw(ctx,w,h,t,p,o){
      fillBase(ctx,w,h,p);
      const strength=.30+.70*o.intensity;
      const graphite=p.dark?mix(p.base,black,.62):mix(p.base,silver,.13);
      const cool=mix(p.accent,p.line,.24);
      const neutral=p.dark?mix(graphite,silver,.16):mix(p.surface,silver,.30);
      const background=ctx.createLinearGradient(0,h,w,0);
      background.addColorStop(0,rgba(graphite,1));
      background.addColorStop(.55,rgba(mix(graphite,p.base,.6),1));
      background.addColorStop(1,rgba(mix(graphite,cool,p.dark ? .10 : .045),1));
      ctx.fillStyle=background;ctx.fillRect(0,0,w,h);
      glow(ctx,w,h,.13,.15,.57,cool,(p.dark ? .16 : .11)*strength);
      glow(ctx,w,h,.94,.82,.65,mix(cool,silver,.42),(p.dark ? .12 : .09)*strength);
      const count=o.low?18:32, steps=o.low?32:64;
      for(let i=0;i<folds.length;i++){
        const f=folds[i]!,phase=f.phase+t*f.velocity;
        const chroma=mix(cool,p.series[1]??cool,i*.13);
        const base=p.dark?mix(graphite,neutral,.42+i*.08):mix(p.base,neutral,.60);
        const shade=p.dark?mix(base,black,.66):mix(base,[114,131,157],.26);
        const highlight=p.dark?mix(silver,chroma,.40):mix(white,chroma,.08);
        const mid=mix(base,chroma,(p.dark ? .13 : .065)*strength*f.accent);
        const samples=Array.from({length:steps+1},(_,j)=>{
          const u=-.25+1.5*j/steps;
          const center=f.y+f.slope*(u-.5)+f.amp*Math.sin(u*3.8+phase)+.044*Math.sin(u*8.2-phase*.7);
          const thickness=f.width*(.67+.29*Math.sin(u*2.5+phase*.40+1.1));
          return {x:u*w,center,thickness,u};
        });
        const ordinate=(q:typeof samples[number],v:number)=>{
          const bend=.10*Math.sin(v*Math.PI)*Math.sin(q.u*4.1+phase);
          return h*(q.center+q.thickness*(v-.5+bend));
        };
        const strip=(a:number,b:number)=>{
          ctx.beginPath();
          const first=samples[0]!;ctx.moveTo(first.x,ordinate(first,a));
          for(let j=1;j<samples.length;j++){const q=samples[j]!;ctx.lineTo(q.x,ordinate(q,a));}
          for(let j=samples.length-1;j>=0;j--){const q=samples[j]!;ctx.lineTo(q.x,ordinate(q,b));}
          ctx.lineTo(first.x,ordinate(first,a));ctx.fill();
        };
        ctx.fillStyle=rgba(shade,1);strip(0,1);
        for(let k=0;k<count;k++){
          const v=(k+.5)/count;
          const spec=bell(v,.27,.105),edge=bell(v,.055,.036),broad=bell(v,.45,.29);
          const darkBand=bell(v,.76,.17);
          let c=mix(mid,shade,.18+.66*darkBand);
          c=mix(c,highlight,Math.min(.79,(.16*broad+.55*spec+.27*edge)*strength));
          const focus=.52+.20*Math.sin(phase*.67);
          const reflected=ctx.createLinearGradient(0,0,w,h*.12);
          reflected.addColorStop(0,rgba(mix(c,shade,.36),1));
          reflected.addColorStop(Math.max(.12,focus-.23),rgba(c,1));
          reflected.addColorStop(focus,rgba(mix(c,highlight,(.05+.23*spec)*strength),1));
          reflected.addColorStop(Math.min(.96,focus+.25),rgba(c,1));
          reflected.addColorStop(1,rgba(mix(c,shade,.42),1));
          ctx.fillStyle=reflected;
          strip(Math.max(0,(k-.17)/count),Math.min(1,(k+1.17)/count));
        }
      }
      glow(ctx,w,h,.80,.08,.50,cool,(p.dark ? .10 : .06)*strength);
      const vignette=ctx.createRadialGradient(w*.52,h*.46,Math.min(w,h)*.14,w*.52,h*.46,Math.max(w,h)*.74);
      vignette.addColorStop(0,rgba(graphite,0));vignette.addColorStop(.58,rgba(graphite,0));
      vignette.addColorStop(1,rgba(p.dark?black:p.base,p.dark ? .58 : .35));
      ctx.fillStyle=vignette;ctx.fillRect(0,0,w,h);
    },
  };
}

/**
 * Ambient Particles: luminous motes at different depths. Near motes drift faster (parallax); with depth of field on,
 * motes away from the focus plane grow softer and dimmer; atmosphere fades the far ones into the background.
 */
export function ambientParticles(): Renderer {
  let motes: { x: number; y: number; z: number; c: number; ph: number }[] = [];
  let made = -1;
  return {
    scale: (low) => (low ? 0.35 : 0.6),
    fps: (low) => (low ? 8 : 20),
    draw(ctx, w, h, t, p, o) {
      fillBase(ctx, w, h, p);
      const sc = o.scene ?? DEFAULT_SCENE;
      const count = Math.max(6, Math.round((o.low ? 26 : 64) * sc.particleDensity));
      if (count !== made) {
        let seed = 11;
        const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        // Far first, so near motes paint on top.
        motes = Array.from({ length: count }, (_, i) => ({ x: rnd(), y: rnd(), z: rnd(), c: i, ph: rnd() * TAU })).sort((a, b) => a.z - b.z);
        made = count;
      }
      const m = Math.min(w, h);
      // Two broad glows give the motes an atmosphere to sit in.
      for (const [gx, gy, c] of [[0.78, 0.22, p.accent], [0.18, 0.86, p.line]] as const) {
        const g = ctx.createRadialGradient(gx * w, gy * h, 0, gx * w, gy * h, Math.max(w, h) * 0.6);
        g.addColorStop(0, rgba(c, (p.dark ? 0.10 : 0.07) * (0.4 + sc.atmosphere)));
        g.addColorStop(1, rgba(c, 0));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      const focus = 0.55;
      ctx.globalCompositeOperation = p.dark ? 'lighter' : 'source-over';
      for (const q of motes) {
        const x = ((q.x + t * 0.0035 * (0.3 + q.z) + 0.02 * Math.sin(t * 0.05 + q.ph)) % 1) * w;
        const y = ((q.y - t * 0.0022 * (0.3 + q.z) + 0.015 * Math.cos(t * 0.04 + q.ph) + 1) % 1) * h;
        const blur = Math.abs(q.z - focus) * sc.depthOfField * 2;
        const r = Math.max(1.5, m * (0.005 + 0.028 * q.z * q.z) * (1 + blur * 2.2));
        const base = p.series[q.c % p.series.length]!;
        const c = mix(mix(base, p.ink, p.dark ? 0.25 * q.z : 0), p.base, sc.atmosphere * 0.7 * (1 - q.z));
        const a = (0.3 + 0.55 * o.intensity) * (0.4 + 0.6 * q.z) / (1 + blur * 2.2);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, rgba(c, a));
        g.addColorStop(Math.max(0.05, 0.42 - blur * 0.3), rgba(c, a * 0.55));
        g.addColorStop(1, rgba(c, 0));
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      ctx.globalCompositeOperation = 'source-over';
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

/** Engineering grid: anchored geometry, not a moving graph or plant telemetry. */
export function technicalGrid(): Renderer {
  return {
    scale: low => low ? .48 : .8,
    fps: low => low ? 8 : 18,
    draw(ctx,w,h,t,p,o) {
      fillBase(ctx,w,h,p);
      const sc=o.scene??DEFAULT_SCENE;
      const power=o.intensity;
      const min=Math.min(w,h), max=Math.max(w,h);
      const cell=Math.max(9,min*.066*sc.sceneScale);
      const x0=w*.56, y0=h*.38;
      const grid=mix(p.ink,p.line,.52);
      const light=ctx.createRadialGradient(w*.8,h*.22,0,w*.8,h*.22,Math.max(1,max*.67));
      light.addColorStop(0,rgba(p.series[0]!,.15*power*sc.atmosphere));
      light.addColorStop(1,rgba(p.series[0]!,0));
      ctx.fillStyle=light;ctx.fillRect(0,0,w,h);
      const nx=Math.min(100,Math.ceil(w/cell)+2),ny=Math.min(100,Math.ceil(h/cell)+2);
      for (const major of [false,true]) {
        ctx.beginPath();
        for(let i=-nx;i<=nx;i++){
          if((i%5===0)!==major)continue;
          const x=x0+i*cell;if(x<0||x>w)continue;
          ctx.moveTo(x,0);ctx.lineTo(x,h);
        }
        for(let j=-ny;j<=ny;j++){
          if((j%5===0)!==major)continue;
          const y=y0+j*cell;if(y<0||y>h)continue;
          ctx.moveTo(0,y);ctx.lineTo(w,y);
        }
        ctx.lineWidth=major?1:.6;
        ctx.strokeStyle=rgba(grid,power*(major?.18:.065));ctx.stroke();
      }
      // Sparse schematic traces travel along grid coordinates at a slow rate.
      const count=Math.min(24,Math.max(2,Math.round((o.low?6:12)*sc.particleDensity)));
      for(let i=0;i<count;i++){
        const row=Math.floor((i*17)%Math.max(1,Math.floor(h/cell)));
        const col=Math.floor((i*31)%Math.max(1,Math.floor(w/cell)));
        const x=x0+Math.floor((col*cell-x0)/cell)*cell;
        const y=y0+Math.floor((row*cell-y0)/cell)*cell;
        const sign=i%2?1:-1;
        const span=cell*(2+i%4);
        const bend=y+sign*cell;
        const c=p.series[i%2]!;
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+span*.5,y);ctx.lineTo(x+span*.5,bend);ctx.lineTo(x+span,bend);
        ctx.strokeStyle=rgba(c,power*.17);ctx.lineWidth=1;ctx.stroke();
        const phase=.5+.5*Math.sin(t*.24+i*2.4);
        const q=phase*(span+cell);
        const px=q<span*.5?x+q:q<span*.5+cell?x+span*.5:x+q-cell;
        const py=q<span*.5?y:q<span*.5+cell?y+sign*(q-span*.5):bend;
        ctx.fillStyle=rgba(c,power*(.19+.39*phase));ctx.beginPath();ctx.arc(px,py,Math.max(.7,min*.003),0,TAU);ctx.fill();
      }
      // Keep the left/top reading zone quieter without obscuring content.
      const veil=ctx.createLinearGradient(0,0,w,0);
      veil.addColorStop(0,rgba(p.base,.72));veil.addColorStop(.38,rgba(p.base,.30));veil.addColorStop(1,rgba(p.base,0));
      ctx.fillStyle=veil;ctx.fillRect(0,0,w,h);
    },
  };
}

/** Fine wave lattice with bounded particle count and deterministic perspective.
 * All geometry is decorative; no metric values or imported records are used. */
export function particleWave(): Renderer {
  return {
    scale: low => low ? .48 : .78,
    fps: low => low ? 8 : 20,
    draw(ctx,w,h,t,p,o){
      fillBase(ctx,w,h,p);
      const sc=o.scene??DEFAULT_SCENE, power=o.intensity;
      const min=Math.min(w,h),max=Math.max(w,h);
      const cols=Math.max(12,Math.min(72,Math.round((o.low?30:48)*Math.sqrt(sc.particleDensity))));
      const rows=Math.max(5,Math.min(22,Math.round((o.low?9:15)*Math.sqrt(sc.particleDensity))));
      const field=(u:number,v:number,layer:number)=>{
        const x=w*(.5+(u-.5)*(1.05+.26*v)*sc.sceneScale);
        const wave=Math.sin(u*6.6+t*.085+v*2.7+layer*1.9)+.35*Math.cos(u*12-t*.06+v*4.2);
        const y=h*(.29+v*.49+layer*.085)+wave*h*(.09+.035*v)*sc.sceneScale;
        return [x,y] as const;
      };
      const glow=ctx.createRadialGradient(w*.76,h*.61,0,w*.76,h*.61,Math.max(1,max*.64));
      glow.addColorStop(0,rgba(p.series[2]!,power*sc.atmosphere*.19));glow.addColorStop(1,rgba(p.series[2]!,0));
      ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
      // Far sheet first; batch dots by row, one fill per row instead of one per dot.
      for(let layer=1;layer>=0;layer--){
        const tint=layer?p.series[2]!:p.series[0]!;
        for(let j=0;j<rows;j++){
          const v=j/Math.max(1,rows-1);
          const blur=Math.abs(v-.62)*sc.depthOfField;
          const alpha=power*(layer?.19:.46)*(.48+.52*v)*(1-.64*blur);
          const radius=Math.max(.45,min*(.0015+.0017*v)*(1+blur*.5));
          ctx.beginPath();
          for(let i=0;i<cols;i++){
            const u=i/Math.max(1,cols-1);
            const [x,y]=field(u,v,layer);
            if(x<0||x>w||y<0||y>h)continue;
            ctx.moveTo(x+radius,y);ctx.arc(x,y,radius,0,TAU);
          }
          ctx.fillStyle=rgba(tint,alpha);ctx.fill();
          if(j%5===0){
            ctx.beginPath();
            for(let i=0;i<=cols;i++){
              const [x,y]=field(i/cols,v,layer);
              if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
            }
            ctx.strokeStyle=rgba(tint,alpha*.22);ctx.lineWidth=.6;ctx.stroke();
          }
        }
      }
      const veil=ctx.createLinearGradient(0,0,0,h);
      veil.addColorStop(0,rgba(p.base,.65));veil.addColorStop(.28,rgba(p.base,.18));veil.addColorStop(1,rgba(p.base,0));
      ctx.fillStyle=veil;ctx.fillRect(0,0,w,h);
    },
  };
}

export const RENDERERS = { aurora, topography, material, network, 'obsidian-flow':obsidianFlow, 'ambient-particles':ambientParticles, frost, 'industrial-landscape':industrialLandscape, 'technical-grid':technicalGrid, 'particle-wave':particleWave } as const;
export type CanvasBackground = keyof typeof RENDERERS;
export const isCanvasBackground = (b: string): b is CanvasBackground => b in RENDERERS;
