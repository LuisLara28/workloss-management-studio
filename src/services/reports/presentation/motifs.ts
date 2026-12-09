import type { Draw } from './kit';
import type { MotifKind } from './identity';
import { ellipsePath, polyline, rectPath, smoothPath, type Cmd } from './scene';

/**
 * Theme motifs, drawn as vector geometry (no images). Each motif is deterministic so the preview, the PDF and the
 * theme gallery always show the same artwork. The caller clips the region.
 */
export interface MotifInk { ink: string; alt: string; strength?: number }

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function rotate(d: Cmd[], cx: number, cy: number, deg: number): Cmd[] {
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const p = (x: number, y: number): [number, number] => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos];
  return d.map((c) => {
    if (c[0] === 'Z') return c;
    if (c[0] === 'C') { const [a1, b1] = p(c[1], c[2]), [a2, b2] = p(c[3], c[4]), [a3, b3] = p(c[5], c[6]); return ['C', a1, b1, a2, b2, a3, b3]; }
    const [x, y] = p(c[1], c[2]);
    return [c[0], x, y];
  });
}

function leaf(cx: number, cy: number, len: number, width: number, deg: number): { body: Cmd[]; rib: Cmd[] } {
  const body: Cmd[] = [['M', cx, cy], ['C', cx + len * 0.3, cy - width, cx + len * 0.75, cy - width * 0.9, cx + len, cy], ['C', cx + len * 0.75, cy + width * 0.9, cx + len * 0.3, cy + width, cx, cy], ['Z']];
  const rib: Cmd[] = [['M', cx, cy], ['C', cx + len * 0.35, cy - width * 0.12, cx + len * 0.7, cy - width * 0.1, cx + len * 0.96, cy]];
  return { body: rotate(body, cx, cy, deg), rib: rotate(rib, cx, cy, deg) };
}

export function drawMotif(g: Draw, kind: MotifKind, x: number, y: number, w: number, h: number, ink: MotifInk, seed = 7): void {
  const k = ink.strength ?? 1;
  const r = rng(seed);
  const { ink: a, alt: b } = ink;
  switch (kind) {
    case 'pearl': {
      // Translucent pearl curves: overlapping glass lenses with fine highlight arcs.
      for (let i = 0; i < 5; i++) {
        const cx = x + w * (0.45 + i * 0.13), cy = y + h * (i % 2 ? 0.95 : 0.15), rx = w * (0.22 + 0.05 * (i % 3)), ry = h * (0.9 + 0.2 * (i % 2));
        g.path(ellipsePath(cx, cy, rx, ry), a, undefined, 0.07 * k);
      }
      for (let i = 0; i < 4; i++) {
        const y0 = y + h * (0.25 + i * 0.2);
        g.path(smoothPath([[x + w * 0.35, y0 + h * 0.3], [x + w * 0.55, y0 - h * 0.15], [x + w * 0.78, y0 + h * 0.08], [x + w * 1.02, y0 - h * 0.25]]), undefined, { color: i % 2 ? b : a, width: 0.9, cap: 'round' }, 0.42 * k);
      }
      for (let i = 0; i < 7; i++) g.circle(x + w * (0.5 + r() * 0.48), y + h * (0.15 + r() * 0.7), 1.2 + r() * 2.2, a, undefined, 0.35 * k);
      break;
    }
    case 'editorial': {
      for (let i = 0; i < 7; i++) g.line(x + w * 0.58, y + 8 + i * ((h - 16) / 6), x + w, y + 8 + i * ((h - 16) / 6), a, i === 0 ? 1.6 : 0.5, undefined, (i === 0 ? 0.9 : 0.35) * k);
      g.rect(x + w * 0.58, y + h * 0.42, w * 0.16, 5, b, 0, undefined, 0.85 * k);
      break;
    }
    case 'gauge': {
      const cx = x + w * 0.78, cy = y + h * 1.05, rad = h * 0.82;
      for (let i = 0; i <= 40; i++) {
        const t = Math.PI * (1.02 + (i / 40) * 0.96), major = i % 5 === 0;
        const r1 = rad - (major ? 10 : 5);
        g.line(cx + Math.cos(t) * r1, cy + Math.sin(t) * r1, cx + Math.cos(t) * rad, cy + Math.sin(t) * rad, major ? b : a, major ? 1.3 : 0.7, undefined, (major ? 0.85 : 0.4) * k);
      }
      g.path(smoothPath(Array.from({ length: 30 }, (_, i) => { const t = Math.PI * (1.02 + (i / 29) * 0.96); return [cx + Math.cos(t) * (rad - 16), cy + Math.sin(t) * (rad - 16)] as [number, number]; })), undefined, { color: a, width: 0.8 }, 0.35 * k);
      const t = Math.PI * 1.68;
      g.line(cx, cy, cx + Math.cos(t) * (rad - 6), cy + Math.sin(t) * (rad - 6), b, 1.6, undefined, 0.9 * k, 'round');
      for (let i = 0; i < 18; i++) g.rect(x + w * 0.38 + i * 7, y + h - 9, 4, 3 + (i % 4) * 1.5, i % 6 === 2 ? b : a, 0.6, undefined, 0.45 * k);
      break;
    }
    case 'network': {
      const pts = Array.from({ length: 26 }, () => [x + w * (0.4 + r() * 0.6), y + h * (0.08 + r() * 0.84)] as [number, number]);
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const [p, q] = [pts[i]!, pts[j]!];
        if (Math.hypot(p[0] - q[0], p[1] - q[1]) < Math.min(w, h * 2.4) * 0.22) g.line(p[0], p[1], q[0], q[1], a, 0.6, undefined, 0.3 * k);
      }
      pts.forEach((p, i) => g.circle(p[0], p[1], i % 5 === 0 ? 2.6 : 1.4, i % 5 === 0 ? b : a, undefined, (i % 5 === 0 ? 0.95 : 0.6) * k));
      for (let i = 0; i < 60; i++) g.circle(x + w * 0.4 + (i % 15) * (w * 0.04), y + 6 + Math.floor(i / 15) * 6, 0.6, a, undefined, 0.25 * k);
      break;
    }
    case 'swiss': {
      const s = h * 0.78;
      g.path(ellipsePath(x + w * 0.82, y + h * 0.5, s / 2), undefined, { color: b, width: 1.2 }, 0.9 * k);
      g.rect(x + w * 0.62, y + h * 0.18, w * 0.12, h * 0.64, a, 0, undefined, 0.9 * k);
      for (let i = 0; i < 6; i++) g.line(x + w * 0.55 + i * w * 0.075, y + 4, x + w * 0.55 + i * w * 0.075, y + h - 4, b, 0.4, undefined, 0.3 * k);
      break;
    }
    case 'tiles': {
      const s = Math.min(h * 0.36, 26), gap = 5;
      for (let row = 0; row < 3; row++) for (let col = 0; col < 9; col++) {
        const tx = x + w * 0.42 + col * (s + gap) + (row % 2) * (s / 2), ty = y + 6 + row * (s + gap);
        const big = (row * 9 + col) % 7 === 3;
        g.rect(tx, ty, big ? s * 2 + gap : s, s, (row + col) % 3 ? a : b, s * 0.3, undefined, (0.1 + ((row * 3 + col) % 4) * 0.05) * k);
      }
      break;
    }
    case 'scanlines': {
      for (let yy = y + 1; yy < y + h; yy += 2.6) g.line(x, yy, x + w, yy, a, 0.4, undefined, 0.07 * k);
      const bx = x + w * 0.62;
      g.path(polyline([[bx + 10, y + 10], [bx, y + 10], [bx, y + h - 10], [bx + 10, y + h - 10]]), undefined, { color: b, width: 1 }, 0.8 * k);
      g.path(polyline([[x + w - 20, y + 10], [x + w - 10, y + 10], [x + w - 10, y + h - 10], [x + w - 20, y + h - 10]]), undefined, { color: b, width: 1 }, 0.8 * k);
      for (let i = 0; i < 16; i++) {
        const level = 0.25 + ((i * 37) % 11) / 14;
        for (let j = 0; j < 6; j++) g.rect(bx + 16 + i * ((w * 0.38 - 40) / 16), y + h - 16 - j * 6, (w * 0.38 - 40) / 16 - 2, 4, j / 6 < level ? b : a, 0.5, undefined, (j / 6 < level ? 0.75 : 0.12) * k);
      }
      break;
    }
    case 'weave': {
      for (let i = -h; i < w; i += 7) {
        g.line(x + i, y + h, x + i + h, y, a, 0.6, undefined, 0.12 * k);
        g.line(x + i, y, x + i + h, y + h, a, 0.6, undefined, 0.08 * k);
      }
      for (let i = 0; i < 6; i++) {
        const yy = y + h * (0.2 + i * 0.13);
        for (let s = 0; s < 14; s++) if ((s + i) % 2) g.rect(x + w * 0.5 + s * (w * 0.035), yy - 2, w * 0.03, 4, i % 3 ? a : b, 1, undefined, 0.3 * k);
      }
      break;
    }
    case 'canopy': {
      for (let i = 0; i < 5; i++) {
        const yy = y + h * (0.15 + i * 0.2);
        g.path(smoothPath([[x + w * 0.3, yy + 10], [x + w * 0.5, yy - 6], [x + w * 0.72, yy + 8], [x + w, yy - 10]]), undefined, { color: a, width: 0.6 }, 0.22 * k);
      }
      for (let i = 0; i < 13; i++) {
        const cx = x + w * (0.48 + r() * 0.5), cy = y + h * (0.1 + r() * 0.95), len = h * (0.35 + r() * 0.45);
        const lf = leaf(cx, cy, len, len * 0.32, -160 + r() * 140);
        g.path(lf.body, i % 4 === 0 ? b : a, undefined, (i % 4 === 0 ? 0.3 : 0.13) * k);
        g.path(lf.rib, undefined, { color: a, width: 0.6, cap: 'round' }, 0.35 * k);
      }
      break;
    }
    case 'twill': {
      const s = 5;
      for (let row = 0; row * s < h; row++) for (let col = 0; col * s < w * 0.6; col++) {
        if ((col + row) % 4 < 2) g.rect(x + w * 0.4 + col * s, y + row * s, s * 2 - 1, s - 1, a, 0.4, undefined, 0.07 * k);
      }
      for (let i = 0; i < 9; i++) {
        const segs = 2 + ((i * 5) % 6);
        for (let j = 0; j < segs; j++) g.rect(x + w * 0.62 + i * 12, y + h - 10 - j * 6.5, 8, 4.5, j === segs - 1 ? b : a, 0.5, undefined, (j === segs - 1 ? 0.95 : 0.4) * k);
      }
      break;
    }
    case 'ribbons': {
      for (let i = 0; i < 4; i++) {
        const top: [number, number][] = [], bot: [number, number][] = [];
        for (let j = 0; j <= 8; j++) {
          const px = x + w * (0.25 + (j / 8) * 0.8);
          const base = y + h * (0.2 + i * 0.18) + Math.sin(j * 0.9 + i) * h * 0.18;
          top.push([px, base]);
          bot.push([px, base + h * (0.1 + 0.06 * Math.cos(j + i))]);
        }
        const d: Cmd[] = [...smoothPath(top), ...smoothPath(bot.slice().reverse()).map((c, idx) => (idx === 0 && c[0] === 'M' ? (['L', c[1], c[2]] as Cmd) : c)), ['Z']];
        g.path(d, i % 2 ? b : a, undefined, (i % 2 ? 0.28 : 0.13) * k);
      }
      for (let i = 0; i < 20; i++) g.circle(x + w * (0.4 + r() * 0.6), y + h * r(), 0.5 + r(), a, undefined, 0.6 * k);
      break;
    }
    case 'grid': {
      for (let gx = x; gx <= x + w; gx += 8) g.line(gx, y, gx, y + h, a, 0.35, undefined, ((gx - x) % 40 < 1 ? 0.26 : 0.1) * k);
      for (let gy = y; gy <= y + h; gy += 8) g.line(x, gy, x + w, gy, a, 0.35, undefined, ((gy - y) % 40 < 1 ? 0.26 : 0.1) * k);
      const cx = x + w * 0.82, cy = y + h * 0.5, cr = h * 0.32;
      g.path(ellipsePath(cx, cy, cr), undefined, { color: a, width: 0.9 }, 0.75 * k);
      g.path(ellipsePath(cx, cy, cr * 0.45), undefined, { color: b, width: 0.9 }, 0.8 * k);
      g.line(cx - cr * 1.5, cy, cx + cr * 1.5, cy, a, 0.6, [4, 2, 1, 2], 0.7 * k);
      g.line(cx, cy - cr * 1.4, cx, cy + cr * 1.4, a, 0.6, [4, 2, 1, 2], 0.7 * k);
      const dy = y + h - 9, x1 = x + w * 0.48, x2 = x + w * 0.68;
      g.line(x1, dy, x2, dy, a, 0.7, undefined, 0.8 * k);
      g.path([['M', x1 + 5, dy - 2.5], ['L', x1, dy], ['L', x1 + 5, dy + 2.5]], undefined, { color: a, width: 0.7 }, 0.8 * k);
      g.path([['M', x2 - 5, dy - 2.5], ['L', x2, dy], ['L', x2 - 5, dy + 2.5]], undefined, { color: a, width: 0.7 }, 0.8 * k);
      g.line(x1, dy - 6, x1, dy + 4, a, 0.6, undefined, 0.8 * k);
      g.line(x2, dy - 6, x2, dy + 4, a, 0.6, undefined, 0.8 * k);
      break;
    }
    case 'facets': {
      g.path(ellipsePath(x + w * 0.9, y + h * 1.1, w * 0.4, h * 1.1), { kind: 'radial', cx: x + w * 0.9, cy: y + h * 1.1, r: w * 0.4, stops: [{ offset: 0, color: b }, { offset: 1, color: b }] }, undefined, 0.22 * k);
      const cols = 9, rows = 3, pts: [number, number][][] = [];
      for (let i = 0; i <= rows; i++) { pts.push([]); for (let j = 0; j <= cols; j++) pts[i]!.push([x + w * 0.35 + (j / cols) * w * 0.68 + (r() - 0.5) * 10, y + (i / rows) * h + (r() - 0.5) * 8]); }
      for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
        const p = pts[i]![j]!, q = pts[i]![j + 1]!, s = pts[i + 1]![j]!, t = pts[i + 1]![j + 1]!;
        const glow = (i + j) % 5 === 1;
        g.path(polyline([p, q, t], true), glow ? b : a, { color: a, width: 0.4 }, (glow ? 0.32 : 0.05 + r() * 0.08) * k);
        g.path(polyline([p, t, s], true), a, { color: a, width: 0.4 }, (0.04 + r() * 0.06) * k);
      }
      break;
    }
    case 'contours': {
      for (const [cx, cy, n, sx] of [[x + w * 0.78, y + h * 0.62, 7, 1], [x + w * 0.48, y + h * 0.05, 4, 0.8]] as const) {
        for (let i = 1; i <= n; i++) {
          const rr = i * h * 0.13 * sx;
          const pts: [number, number][] = Array.from({ length: 25 }, (_, j) => {
            const t = (j / 24) * Math.PI * 2;
            const wob = 1 + 0.12 * Math.sin(t * 3 + i * 0.7) + 0.06 * Math.cos(t * 5 + i);
            return [cx + Math.cos(t) * rr * 1.9 * wob, cy + Math.sin(t) * rr * wob];
          });
          g.path(smoothPath(pts), undefined, { color: i % 3 === 0 ? b : a, width: i % 3 === 0 ? 0.9 : 0.6 }, (i % 3 === 0 ? 0.55 : 0.3) * k);
        }
      }
      break;
    }
    case 'circuit': {
      for (let i = 0; i < 9; i++) {
        let px = x + w * (0.42 + r() * 0.1), py = y + h * (0.1 + (i / 9) * 0.85);
        const pts: [number, number][] = [[px, py]];
        for (let s = 0; s < 3; s++) {
          px += w * (0.06 + r() * 0.12); pts.push([px, py]);
          const dy = (r() - 0.5) * h * 0.35; px += Math.abs(dy); py += dy; pts.push([px, py]);
        }
        g.path(polyline(pts), undefined, { color: i % 3 === 0 ? b : a, width: 0.8, join: 'round' }, (i % 3 === 0 ? 0.85 : 0.4) * k);
        g.circle(px, py, 2, i % 3 === 0 ? b : a, undefined, 0.9 * k);
        g.path(ellipsePath(pts[0]![0], pts[0]![1], 1.6), undefined, { color: a, width: 0.6 }, 0.6 * k);
      }
      for (let i = 0; i < 48; i++) g.circle(x + w * 0.4 + (i % 16) * (w * 0.037), y + h - 8 - Math.floor(i / 16) * 5, 0.7, a, undefined, 0.3 * k);
      break;
    }
  }
}

/** Corner flourish used in report cards for themes whose identity carries texture into content (subtle). */
export function cardTexture(g: Draw, kind: MotifKind, x: number, y: number, w: number, h: number, color: string): void {
  if (!['weave', 'grid', 'twill', 'contours', 'canopy'].includes(kind)) return;
  g.clip(rectPath(x, y, w, h, g.id.cardRadii), (c) => drawMotif(c, kind, x + w * 0.45, y, w * 0.55, h, { ink: color, alt: color, strength: 0.35 }, 3));
}
