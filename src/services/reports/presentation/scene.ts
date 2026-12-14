/**
 * Report presentation scene: a page is a flat list of vector nodes in points (1/72 in), origin top-left.
 * The same scene is drawn as SVG in the Report Center preview and as vector PDF on export, so both show
 * exactly the same geometry, text positions and colours. Only three node kinds exist on purpose: anything
 * a backend draws is a path, a line of text or a clipped group.
 */
export type FontKey = 'body' | 'semibold' | 'bold' | 'mono' | 'monoBold' | 'rounded' | 'grotesk' | 'serif';

export type Cmd = ['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];
export interface Stop { offset: number; color: string }
export interface LinearGradient { kind: 'linear'; x1: number; y1: number; x2: number; y2: number; stops: Stop[] }
export interface RadialGradient { kind: 'radial'; cx: number; cy: number; r: number; stops: Stop[] }
export type Paint = string | LinearGradient | RadialGradient;
export interface Stroke { color: string; width: number; dash?: number[]; cap?: 'butt' | 'round' | 'square'; join?: 'miter' | 'round' | 'bevel' }

export interface PathNode { t: 'path'; d: Cmd[]; fill?: Paint; stroke?: Stroke; opacity?: number; evenOdd?: boolean }
export interface TextNode { t: 'text'; x: number; y: number; text: string; font: FontKey; size: number; color: string; spacing?: number; opacity?: number }
export interface GroupNode { t: 'group'; clip?: Cmd[]; children: SceneNode[] }
export type SceneNode = PathNode | TextNode | GroupNode;

export interface ScenePage {
  width: number;
  height: number;
  /** Short name for page navigation and thumbnails ("Executive performance"). */
  label: string;
  /** Page colour; reports print on white, gallery miniatures may use a theme surface. */
  background?: string;
  nodes: SceneNode[];
}
export interface SceneDocument {
  title: string;
  pages: ScenePage[];
}

// Geometry helpers ------------------------------------------------------------------------------

/** Cubic approximation constant for a quarter circle. */
const K = 0.5522847498;

export type Radii = number | [number, number, number, number];

/** Rectangle with independent corner radii (top-left, top-right, bottom-right, bottom-left). */
export function rectPath(x: number, y: number, w: number, h: number, r: Radii = 0): Cmd[] {
  if (w <= 0 || h <= 0) return [];
  const lim = Math.min(w, h) / 2;
  const [tl, tr, br, bl] = (typeof r === 'number' ? [r, r, r, r] : r).map((v) => Math.max(0, Math.min(v, lim))) as [number, number, number, number];
  const d: Cmd[] = [['M', x + tl, y], ['L', x + w - tr, y]];
  if (tr) d.push(['C', x + w - tr + tr * K, y, x + w, y + tr - tr * K, x + w, y + tr]);
  d.push(['L', x + w, y + h - br]);
  if (br) d.push(['C', x + w, y + h - br + br * K, x + w - br + br * K, y + h, x + w - br, y + h]);
  d.push(['L', x + bl, y + h]);
  if (bl) d.push(['C', x + bl - bl * K, y + h, x, y + h - bl + bl * K, x, y + h - bl]);
  d.push(['L', x, y + tl]);
  if (tl) d.push(['C', x, y + tl - tl * K, x + tl - tl * K, y, x + tl, y]);
  d.push(['Z']);
  return d;
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number = rx): Cmd[] {
  if (rx <= 0 || ry <= 0) return [];
  const ox = rx * K, oy = ry * K;
  return [
    ['M', cx + rx, cy],
    ['C', cx + rx, cy + oy, cx + ox, cy + ry, cx, cy + ry],
    ['C', cx - ox, cy + ry, cx - rx, cy + oy, cx - rx, cy],
    ['C', cx - rx, cy - oy, cx - ox, cy - ry, cx, cy - ry],
    ['C', cx + ox, cy - ry, cx + rx, cy - oy, cx + rx, cy],
    ['Z'],
  ];
}

export function polyline(points: readonly (readonly [number, number])[], close = false): Cmd[] {
  if (!points.length) return [];
  const d: Cmd[] = points.map(([x, y], i) => (i ? ['L', x, y] : ['M', x, y]));
  if (close) d.push(['Z']);
  return d;
}

/** Steps: each value holds until the next observation (a change that happens at a date, not gradually). */
export function stepPath(points: readonly (readonly [number, number])[]): Cmd[] {
  if (!points.length) return [];
  const d: Cmd[] = [['M', points[0]![0], points[0]![1]]];
  for (let i = 1; i < points.length; i++) d.push(['L', points[i]![0], points[i - 1]![1]], ['L', points[i]![0], points[i]![1]]);
  return d;
}

/** The path of a line in the chosen geometry. */
export function linePath(style: 'straight' | 'smooth' | 'step', points: readonly (readonly [number, number])[]): Cmd[] {
  return style === 'smooth' ? smoothPath(points) : style === 'step' ? stepPath(points) : polyline(points);
}

/** Smooth curve through the points (monotone in x, so it never overshoots between two observations). */
export function smoothPath(points: readonly (readonly [number, number])[]): Cmd[] {
  const n = points.length;
  if (n < 3) return polyline(points);
  const dx: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = points[i]!, b = points[i + 1]!;
    dx.push(b[0] - a[0]);
    m.push(b[0] === a[0] ? 0 : (b[1] - a[1]) / (b[0] - a[0]));
  }
  const t: number[] = [m[0]!];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1]! * m[i]! <= 0 ? 0 : (m[i - 1]! + m[i]!) / 2);
  t.push(m[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i]! / m[i]!, b = t[i + 1]! / m[i]!, s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]!; t[i + 1] = k * b * m[i]!; }
  }
  const d: Cmd[] = [['M', points[0]![0], points[0]![1]]];
  for (let i = 0; i < n - 1; i++) {
    const a = points[i]!, b = points[i + 1]!, h = dx[i]! / 3;
    d.push(['C', a[0] + h, a[1] + t[i]! * h, b[0] - h, b[1] - t[i + 1]! * h, b[0], b[1]]);
  }
  return d;
}

export function translate(d: readonly Cmd[], tx: number, ty: number, s = 1): Cmd[] {
  return d.map((c) => {
    switch (c[0]) {
      case 'M': return ['M', c[1] * s + tx, c[2] * s + ty];
      case 'L': return ['L', c[1] * s + tx, c[2] * s + ty];
      case 'C': return ['C', c[1] * s + tx, c[2] * s + ty, c[3] * s + tx, c[4] * s + ty, c[5] * s + tx, c[6] * s + ty];
      default: return ['Z'];
    }
  });
}

// SVG path data parser (icons and motifs) -------------------------------------------------------

/** Converts an SVG arc segment to cubic curves (W3C SVG implementation notes, F.6). */
function arcToCubics(x1: number, y1: number, rx: number, ry: number, angle: number, large: boolean, sweep: boolean, x2: number, y2: number): Cmd[] {
  if (rx === 0 || ry === 0) return [['L', x2, y2]];
  const phi = (angle * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy;
  rx = Math.abs(rx); ry = Math.abs(ry);
  const lambda = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lambda > 1) { rx *= Math.sqrt(lambda); ry *= Math.sqrt(lambda); }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * yp) / ry, cyp = (-coef * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const segs = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)));
  const delta = dt / segs, alpha = (4 / 3) * Math.tan(delta / 4);
  const out: Cmd[] = [];
  let theta = t1;
  const pt = (t: number): [number, number] => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const der = (t: number): [number, number] => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  for (let i = 0; i < segs; i++) {
    const a = pt(theta), da = der(theta), b = pt(theta + delta), db = der(theta + delta);
    out.push(['C', a[0] + alpha * da[0], a[1] + alpha * da[1], b[0] - alpha * db[0], b[1] - alpha * db[1], b[0], b[1]]);
    theta += delta;
  }
  return out;
}

export function parseSvgPath(src: string): Cmd[] {
  const tokens = src.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const out: Cmd[] = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lcx = 0, lcy = 0, lqx = 0, lqy = 0, prev = '';
  const num = () => Number(tokens[i++]);
  const flag = () => {
    // Arc flags may be written without separators ("a.5.5 0 01 15 10.5").
    const t = tokens[i]!;
    if (t.length > 1 && (t[0] === '0' || t[0] === '1')) { tokens[i] = t.slice(1); return t[0] === '1'; }
    i++;
    return t === '1';
  };
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i]!)) cmd = tokens[i++]!;
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (C) {
      case 'M': {
        x = num() + ox; y = num() + oy; sx = x; sy = y; out.push(['M', x, y]);
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L': x = num() + ox; y = num() + oy; out.push(['L', x, y]); break;
      case 'H': x = num() + ox; out.push(['L', x, y]); break;
      case 'V': y = num() + oy; out.push(['L', x, y]); break;
      case 'C': {
        const x1 = num() + ox, y1 = num() + oy, x2 = num() + ox, y2 = num() + oy;
        x = num() + ox; y = num() + oy; lcx = x2; lcy = y2;
        out.push(['C', x1, y1, x2, y2, x, y]);
        break;
      }
      case 'S': {
        const x1 = 'CS'.includes(prev) ? 2 * x - lcx : x, y1 = 'CS'.includes(prev) ? 2 * y - lcy : y;
        const x2 = num() + ox, y2 = num() + oy;
        x = num() + ox; y = num() + oy; lcx = x2; lcy = y2;
        out.push(['C', x1, y1, x2, y2, x, y]);
        break;
      }
      case 'Q': case 'T': {
        let qx: number, qy: number;
        if (C === 'Q') { qx = num() + ox; qy = num() + oy; }
        else { qx = 'QT'.includes(prev) ? 2 * x - lqx : x; qy = 'QT'.includes(prev) ? 2 * y - lqy : y; }
        const ex = num() + ox, ey = num() + oy;
        out.push(['C', x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey]);
        lqx = qx; lqy = qy; x = ex; y = ey;
        break;
      }
      case 'A': {
        const rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag();
        const ex = num() + ox, ey = num() + oy;
        out.push(...arcToCubics(x, y, rx, ry, rot, large, sweep, ex, ey));
        x = ex; y = ey;
        break;
      }
      case 'Z': out.push(['Z']); x = sx; y = sy; break;
      default: i++;
    }
    prev = C;
  }
  return out;
}

export function pathToSvg(d: readonly Cmd[]): string {
  const f = (n: number) => (Math.round(n * 100) / 100).toString();
  return d.map((c) => (c[0] === 'Z' ? 'Z' : c[0] + c.slice(1).map((v) => f(v as number)).join(' '))).join('');
}

// Colour helpers ----------------------------------------------------------------------------------

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}
export function rgbToHex([r, g, b]: readonly number[]): string {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v ?? 0))).toString(16).padStart(2, '0')).join('');
}
/** Linear blend of two colours in sRGB, t = share of b. */
export function mixHex(a: string, b: string, t: number): string {
  const x = hexToRgb(a), y = hexToRgb(b);
  return rgbToHex(x.map((v, i) => v * (1 - t) + y[i]! * t));
}
/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const c = hexToRgb(hex).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}
/** Darkens a colour until it reaches the contrast ratio against the background. */
export function readableOn(color: string, background: string, ratio = 4.5): string {
  let c = color;
  for (let i = 0; i < 20 && contrast(c, background) < ratio; i++) c = mixHex(c, luminance(background) > 0.5 ? '#000000' : '#ffffff', 0.08);
  return c;
}
