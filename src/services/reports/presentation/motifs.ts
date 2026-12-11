import type { Draw } from './kit';
import type { MotifKind } from './identity';
import { ellipsePath, polyline, rectPath, smoothPath, type Cmd } from './scene';

/**
 * Theme motifs, drawn as vector geometry (no images). Each motif is deterministic so the preview, the PDF and the
 * theme gallery always show the same artwork. The caller clips the region.
 *
 * Design rules (1.11.0 header redesign): every motif is a single composition of a few large shapes anchored to the
 * right edge of its zone and bleeding off the band, never a tiled pattern. Opacity tapers to zero toward the left
 * edge of the zone so the artwork dissolves into the band before the text column. The zone never holds text.
 */
export interface MotifInk { ink: string; alt: string; strength?: number }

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

export function drawMotif(g: Draw, kind: MotifKind, x: number, y: number, w: number, h: number, ink: MotifInk): void {
  const k = ink.strength ?? 1;
  const { ink: a, alt: b } = ink;
  const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  /** Opacity factor at px: 0 at the zone's left edge, full from 45% of the zone onwards. */
  const fade = (px: number) => ease((px - x) / (w * 0.45));
  const X = (u: number) => x + w * u, Y = (v: number) => y + h * v;
  /** Open polyline drawn as short segments so it can fade along x. */
  const trail = (pts: readonly (readonly [number, number])[], color: string, width: number, op: number, dash?: number[]) => {
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1]!, [x2, y2] = pts[i]!;
      const f = fade((x1 + x2) / 2);
      if (f > 0.01) g.line(x1, y1, x2, y2, color, width, dash, op * k * f);
    }
  };
  const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 36): [number, number][] =>
    Array.from({ length: n + 1 }, (_, i) => { const t = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry]; });
  const line = (x1: number, y1: number, x2: number, y2: number, n = 12): [number, number][] =>
    Array.from({ length: n + 1 }, (_, i) => [x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);

  switch (kind) {
    // Typographic themes carry no artwork: their headers are built from type, rules and solid blocks.
    case 'editorial':
    case 'swiss':
      break;
    case 'pearl': {
      // Three overlapping glass lenses bleeding off the edge, with two fine highlight arcs.
      for (const [u, v, rx, ry, op] of [[0.98, -0.18, 0.5, 1.0, 0.1], [0.72, 1.22, 0.42, 0.86, 0.08], [1.08, 0.64, 0.3, 0.74, 0.13]] as const)
        g.path(ellipsePath(X(u), Y(v), w * rx, h * ry), a, undefined, op * k * fade(X(u)));
      trail(arc(X(1.02), Y(1.32), w * 0.6, h * 1.16, 192, 262), a, 0.8, 0.5);
      trail(arc(X(1.02), Y(1.32), w * 0.68, h * 1.32, 196, 258), b, 1.1, 0.7);
      break;
    }
    case 'gauge': {
      // One large instrument arc rising from the bottom edge: fine ticks, a track and a value sweep.
      const cx = X(0.78), cy = Y(1.62), R = h * 1.32;
      for (let i = 0; i <= 56; i++) {
        const t = ((200 + (140 * i) / 56) * Math.PI) / 180, major = i % 8 === 0;
        const r1 = R - (major ? 9 : 4.5), px = cx + Math.cos(t) * R;
        g.line(cx + Math.cos(t) * r1, cy + Math.sin(t) * r1, px, cy + Math.sin(t) * R, major ? b : a, major ? 1.2 : 0.6, undefined, (major ? 0.85 : 0.38) * k * fade(px));
      }
      trail(arc(cx, cy, R - 16, R - 16, 200, 340, 48), a, 2.6, 0.18);
      const sweep = arc(cx, cy, R - 16, R - 16, 200, 200 + 140 * 0.72, 36);
      trail(sweep, b, 2.6, 0.9);
      const [ex, ey] = sweep[sweep.length - 1]!;
      g.circle(ex, ey, 3.2, b, undefined, k * fade(ex));
      g.circle(ex, ey, 6.5, undefined, { color: b, width: 0.8 }, 0.45 * k * fade(ex));
      break;
    }
    case 'trace': {
      // Console readout: one signal trace over three quiet reference lines, ending in a live marker.
      for (const v of [0.3, 0.54, 0.78]) trail(line(x, Y(v), X(1), Y(v), 24), a, 0.5, 0.22, [2, 3]);
      const val = (t: number) => 0.6 + 0.12 * Math.sin(t * 7.4 + 0.6) + 0.07 * Math.sin(t * 17 + 1.3) - 0.3 * t;
      const pts = Array.from({ length: 49 }, (_, i) => { const t = i / 48; return [X(0.04 + 0.86 * t), Y(0.12 + 0.76 * val(t))] as [number, number]; });
      trail(pts.map(([px, py]) => [px, py + h * 0.1] as [number, number]), a, 0.8, 0.3, [3, 2]);
      trail(pts, b, 1.5, 0.95);
      const [ex, ey] = pts[pts.length - 1]!;
      g.circle(ex, ey, 2.6, b, undefined, k);
      g.circle(ex, ey, 6, undefined, { color: b, width: 0.8 }, 0.45 * k);
      break;
    }
    case 'canopy': {
      // A branch hanging from the top-right corner and a shorter one rising from the bottom, leaves growing toward the edge.
      const branches = [
        { stem: [[X(1.03), Y(-0.06)], [X(0.84), Y(0.24)], [X(0.64), Y(0.36)], [X(0.44), Y(0.3)]] as [number, number][], leaves: 7, size: 0.6 },
        { stem: [[X(1.03), Y(1.08)], [X(0.88), Y(0.8)], [X(0.72), Y(0.78)]] as [number, number][], leaves: 4, size: 0.46 },
      ];
      for (const br of branches) {
        const seg = br.stem.slice(1).map((p, i) => Math.hypot(p[0] - br.stem[i]![0], p[1] - br.stem[i]![1]));
        const total = seg.reduce((s1, v) => s1 + v, 0);
        const at = (t: number): { p: [number, number]; deg: number } => {
          let d = t * total, i = 0;
          while (i < seg.length - 1 && d > seg[i]!) { d -= seg[i]!; i++; }
          const p0 = br.stem[i]!, p1 = br.stem[i + 1]!, f = d / seg[i]!;
          return { p: [p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f], deg: (Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180) / Math.PI };
        };
        g.path(smoothPath(br.stem), undefined, { color: a, width: 0.9, cap: 'round' }, 0.35 * k * fade(br.stem[br.stem.length - 1]![0] + w * 0.25));
        for (let i = 0; i < br.leaves; i++) {
          const t = 0.12 + (0.82 * i) / (br.leaves - 1), { p, deg } = at(t);
          const len = h * br.size * (1 - 0.45 * t), side = i % 2 ? 1 : -1;
          const lf = leaf(p[0], p[1], len, len * 0.34, deg + side * 52);
          const accent = i % 3 === 1, f = fade(p[0]);
          g.path(lf.body, accent ? b : a, undefined, (accent ? 0.34 : 0.15) * k * f);
          g.path(lf.rib, undefined, { color: a, width: 0.6, cap: 'round' }, 0.4 * k * f);
        }
      }
      break;
    }
    case 'ribbons': {
      // Three luminous ribbons that are born thin at the left and widen as they leave the band.
      for (let i = 0; i < 3; i++) {
        const top: [number, number][] = [], bot: [number, number][] = [];
        for (let j = 0; j <= 16; j++) {
          const t = j / 16, px = X(0.02 + 1.04 * t);
          const cy = Y(0.3 + i * 0.22) + Math.sin(t * 3.1 + i * 1.2) * h * 0.16;
          const th = h * (0.1 + 0.06 * i) * ease(t * 1.5);
          top.push([px, cy - th / 2]);
          bot.push([px, cy + th / 2]);
        }
        const d: Cmd[] = [...smoothPath(top), ...smoothPath(bot.slice().reverse()).map((c, idx) => (idx === 0 && c[0] === 'M' ? (['L', c[1], c[2]] as Cmd) : c)), ['Z']];
        g.path(d, i === 1 ? b : a, undefined, (i === 1 ? 0.34 : 0.14) * k);
      }
      break;
    }
    case 'drafting': {
      // A flange drawn as in an engineering drawing: concentric outlines, a bolt circle and centre lines.
      const cx = X(0.8), cy = Y(0.52), R1 = h * 0.66, R2 = h * 0.46, R3 = h * 0.17;
      const f = fade(cx - R1);
      g.path(ellipsePath(cx, cy, R1), undefined, { color: a, width: 1 }, 0.7 * k * f);
      g.path(ellipsePath(cx, cy, R2), undefined, { color: a, width: 0.7 }, 0.45 * k * f);
      g.path(ellipsePath(cx, cy, R3), undefined, { color: b, width: 1.2 }, 0.95 * k * f);
      for (let i = 0; i < 8; i++) {
        const t = (i * Math.PI) / 4 + Math.PI / 8;
        g.path(ellipsePath(cx + Math.cos(t) * h * 0.56, cy + Math.sin(t) * h * 0.56, h * 0.045), undefined, { color: a, width: 0.6 }, 0.6 * k * f);
      }
      trail(line(cx - R1 * 1.9, cy, X(1.06), cy, 16), a, 0.5, 0.5, [7, 2, 1.5, 2]);
      g.line(cx, y - 2, cx, y + h + 2, a, 0.5, [7, 2, 1.5, 2], 0.5 * k * f);
      break;
    }
    case 'shards': {
      // An ember glow behind a cluster of large slate shards rising from the bottom edge.
      // Glow built from stacked faint ellipses: no hard edge without needing transparent gradient stops.
      for (let i = 0; i < 9; i++) { const f = 1 - i / 9; g.path(ellipsePath(X(0.92), Y(1.1), w * 0.46 * f, h * 1.05 * f), b, undefined, 0.035 * k); }
      const shards: [number, number, number, number, number, string, number][] = [
        [0.48, 0.55, 0.7, 0.62, 0.06, a, 0.05], [0.58, 0.69, 0.42, 0.77, 0.1, a, 0.08], [0.7, 0.83, 0.08, 0.93, 0.25, a, 0.12],
        [0.8, 0.95, -0.06, 1.05, 0.12, a, 0.15], [0.86, 0.99, 0.34, 1.09, 0.15, b, 0.32],
      ];
      for (const [u0, ua, va, u1, lean, color, op] of shards) {
        const p: [number, number][] = [[X(u0), Y(1.04)], [X(ua), Y(va)], [X(u1), Y(1.04)]];
        const f = fade(X(ua));
        g.path(polyline(p, true), color, { color: a, width: 0.5, join: 'round' }, op * k * f);
        g.line(X(ua), Y(va), X(u0 + (u1 - u0) * (0.5 + lean)), Y(1.04), a, 0.5, undefined, 0.28 * k * f);
      }
      break;
    }
    case 'contours': {
      // One topographic summit anchored at the lower right; outer rings dissolve toward the text.
      const cx = X(0.88), cy = Y(0.8);
      for (let i = 1; i <= 9; i++) {
        const rr = i * h * 0.15;
        const pts: [number, number][] = Array.from({ length: 33 }, (_, j) => {
          const t = (j / 32) * Math.PI * 2;
          const wob = 1 + 0.1 * Math.sin(t * 3 + i * 0.7) + 0.05 * Math.cos(t * 5 + i);
          return [cx + Math.cos(t) * rr * 1.8 * wob, cy + Math.sin(t) * rr * wob];
        });
        const major = i % 3 === 0;
        g.path(smoothPath(pts), undefined, { color: major ? b : a, width: major ? 0.9 : 0.55 }, (major ? 0.6 : 0.32) * k * fade(cx - rr * 1.8));
      }
      break;
    }
    case 'modules': {
      // A few large rounded modules overlapping the edge (the bento grid seen up close).
      for (const [u, v, size, color, op] of [[0.56, 0.32, 0.74, a, 0.1], [0.78, -0.32, 1.0, b, 0.3], [0.84, 0.56, 0.9, a, 0.15], [1.0, 0.06, 0.7, a, 0.09]] as const) {
        const s = h * size;
        g.rect(X(u), Y(v), s, s, color, s * 0.28, undefined, op * k * fade(X(u) + s / 2));
      }
      break;
    }
    case 'beams': {
      // Architectural planes leaning into the light, one edge lit in amber and a floor line.
      for (let i = 0; i < 4; i++) {
        const bx = X(0.44 + 0.15 * i), wd = w * 0.09, s = h * 0.62;
        const p: [number, number][] = [[bx, y + h + 2], [bx + wd, y + h + 2], [bx + wd + s, y - 2], [bx + s, y - 2]];
        g.path(polyline(p, true), a, undefined, (0.05 + 0.025 * i) * k * fade(bx));
        if (i === 2) {
          g.line(bx + wd, y + h + 2, bx + wd + s, y - 2, b, 5, undefined, 0.14 * k * fade(bx));
          g.line(bx + wd, y + h + 2, bx + wd + s, y - 2, b, 1.3, undefined, 0.95 * k * fade(bx));
        }
      }
      trail(line(X(0.3), Y(0.86), X(1.04), Y(0.86), 16), a, 0.6, 0.35);
      break;
    }
  }
}

/** Corner flourish used in report cards for themes whose identity carries texture into content (subtle, never tiled). */
export function cardTexture(g: Draw, kind: MotifKind, x: number, y: number, w: number, h: number, color: string): void {
  if (kind !== 'contours') return;
  g.clip(rectPath(x, y, w, h, g.id.cardRadii), (c) => drawMotif(c, kind, x + w * 0.45, y, w * 0.55, h, { ink: color, alt: color, strength: 0.35 }));
}
