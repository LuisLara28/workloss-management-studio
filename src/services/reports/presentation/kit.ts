import { ICON_DATA, type IconName } from './icon-data';
import type { Measurer } from './fonts';
import type { PrintIdentity } from './identity';
import { ellipsePath, mixHex, parseSvgPath, polyline, rectPath, translate, type Cmd, type FontKey, type Paint, type Radii, type SceneNode, type Stroke } from './scene';

/**
 * Drawing kit shared by every report page and the theme gallery: text fitted with the real font metrics, Lucide
 * icons, theme cards and section titles. Everything returns scene nodes; nothing here knows about PDF or SVG.
 */
export class Draw {
  readonly nodes: SceneNode[] = [];
  constructor(readonly id: PrintIdentity, readonly m: Measurer) {}

  get c() { return this.id.colors; }

  path(d: Cmd[], fill?: Paint, stroke?: Stroke, opacity?: number, evenOdd?: boolean): void {
    if (!d.length) return;
    this.nodes.push({ t: 'path', d, ...(fill ? { fill } : {}), ...(stroke ? { stroke } : {}), ...(opacity !== undefined && opacity < 1 ? { opacity } : {}), ...(evenOdd ? { evenOdd } : {}) });
  }
  rect(x: number, y: number, w: number, h: number, fill?: Paint, r: Radii = 0, stroke?: Stroke, opacity?: number): void {
    this.path(rectPath(x, y, w, h, r), fill, stroke, opacity);
  }
  circle(cx: number, cy: number, r: number, fill?: Paint, stroke?: Stroke, opacity?: number): void {
    this.path(ellipsePath(cx, cy, r), fill, stroke, opacity);
  }
  line(x1: number, y1: number, x2: number, y2: number, color: string, width = 0.75, dash?: number[], opacity?: number, cap: Stroke['cap'] = 'butt'): void {
    this.path(polyline([[x1, y1], [x2, y2]]), undefined, { color, width, ...(dash ? { dash } : {}), cap }, opacity);
  }
  /** Draws into a clipped group. */
  clip(d: Cmd[], fn: (g: Draw) => void): void {
    const g = new Draw(this.id, this.m);
    fn(g);
    if (g.nodes.length) this.nodes.push({ t: 'group', clip: d, children: g.nodes });
  }

  // Text -----------------------------------------------------------------------------------------

  width(text: string, font: FontKey, size: number, spacing = 0): number {
    return this.m.width(text, font, size, spacing);
  }
  /** Shortens text with an ellipsis so it fits the width. */
  fit(text: string, maxWidth: number, font: FontKey, size: number, spacing = 0): string {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (maxWidth <= 0) return '';
    if (this.width(clean, font, size, spacing) <= maxWidth) return clean;
    let lo = 0, hi = clean.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (this.width(clean.slice(0, mid).trimEnd() + '…', font, size, spacing) <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    return lo ? clean.slice(0, lo).trimEnd() + '…' : '';
  }
  /** Writes one line; anchor end/middle are resolved here so both backends place text identically. */
  text(x: number, y: number, text: string, font: FontKey, size: number, color: string, o: { anchor?: 'start' | 'middle' | 'end'; maxWidth?: number; spacing?: number; opacity?: number } = {}): number {
    const spacing = o.spacing ?? 0;
    const s = o.maxWidth !== undefined ? this.fit(text, o.maxWidth, font, size, spacing) : text.replace(/\s+/g, ' ').trim();
    if (!s) return 0;
    const w = this.width(s, font, size, spacing);
    const left = o.anchor === 'end' ? x - w : o.anchor === 'middle' ? x - w / 2 : x;
    this.nodes.push({ t: 'text', x: left, y, text: s, font, size, color, ...(spacing ? { spacing } : {}), ...(o.opacity !== undefined && o.opacity < 1 ? { opacity: o.opacity } : {}) });
    return w;
  }
  /**
   * Breaks text into lines of the width. Long names without spaces (codes joined by hyphens, slashes or underscores)
   * break after those characters, and any piece still wider than the line is split by characters, so no line is ever
   * wider than maxWidth. The last allowed line ends with an ellipsis when text remains.
   */
  lines(text: string, maxWidth: number, font: FontKey, size: number, maxLines = Infinity): string[] {
    const w = (t: string) => this.width(t, font, size);
    const out: string[] = [];
    for (const para of text.split(/\n/)) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const pieces = word.match(/[^-/_]+[-/_]*|[-/_]+/g) ?? [word];
        pieces.forEach((piece, k) => {
          const next = line + (k === 0 && line ? ' ' : '') + piece;
          if (w(next) <= maxWidth) { line = next; return; }
          if (line) out.push(line);
          let rest = piece;
          while (rest.length > 1 && w(rest) > maxWidth) {
            let n = rest.length - 1;
            while (n > 1 && w(rest.slice(0, n)) > maxWidth) n--;
            out.push(rest.slice(0, n));
            rest = rest.slice(n);
          }
          line = rest;
        });
      }
      out.push(line);
    }
    const lines = out.filter((l, i) => l || i < out.length - 1);
    if (lines.length > maxLines) {
      const kept = lines.slice(0, maxLines);
      const last = kept[maxLines - 1]!;
      const joiner = /[-/_]$/.test(last) ? '' : ' ';
      const shortened = this.fit(`${last}${joiner}${lines[maxLines]}`, maxWidth, font, size);
      kept[maxLines - 1] = shortened.endsWith('…') ? shortened : this.fit(`${last}…`, maxWidth, font, size);
      return kept;
    }
    return lines;
  }
  /** Writes wrapped text and returns the height used. */
  para(x: number, y: number, text: string, width: number, font: FontKey, size: number, color: string, lineHeight = size * 1.35, maxLines = Infinity): number {
    const ls = this.lines(text, width, font, size, maxLines);
    ls.forEach((l, i) => this.text(x, y + i * lineHeight, l, font, size, color));
    return ls.length * lineHeight;
  }

  // Icons ----------------------------------------------------------------------------------------

  icon(name: IconName, x: number, y: number, size: number, color: string, weight = 2): void {
    const s = size / 24;
    for (const d of iconPaths(name)) this.path(translate(d, x, y, s), undefined, { color, width: weight * s, cap: 'round', join: 'round' });
  }

  /** Icon on a small tinted chip in the theme's chip shape. */
  chip(name: IconName, x: number, y: number, size: number, color: string): void {
    const { chip } = this.id;
    if (chip === 'none') { this.icon(name, x + size * 0.12, y + size * 0.12, size * 0.76, color, 2); return; }
    const fill = mixHex(color, this.c.paper, 0.86);
    const r: Radii = chip === 'circle' ? size / 2 : chip === 'square' ? Math.min(3, size * 0.15) : chip === 'leaf' ? [size * 0.5, size * 0.12, size * 0.5, size * 0.12] : size * 0.32;
    this.rect(x, y, size, size, fill, r);
    this.icon(name, x + size * 0.22, y + size * 0.22, size * 0.56, color, 2.1);
  }

  // Cards and titles -----------------------------------------------------------------------------

  /** Theme card behind a block of content. */
  card(x: number, y: number, w: number, h: number, o: { accent?: string; tint?: string; flat?: boolean } = {}): void {
    const { c, id } = this;
    const r = id.cardRadii;
    const accent = o.accent ?? c.accent;
    switch (id.card) {
      case 'glass': {
        const dark = id.mode === 'dark';
        const rim = mixHex(c.lineStrong, accent, dark ? 0.32 : 0.16);
        const base = o.tint ?? c.surface;
        const hi = mixHex(base, dark ? '#ffffff' : accent, dark ? 0.14 : 0.055);
        const low = mixHex(base, dark ? '#000000' : c.paper, dark ? 0.15 : 0.35);
        if (!o.flat) this.rect(x, y + 2, w, h, '#000000', r, undefined, dark ? 0.18 : 0.045);
        this.rect(x, y, w, h, { kind: 'linear', x1: x, y1: y, x2: x + w * 0.55, y2: y + h, stops: [{ offset: 0, color: hi }, { offset: 0.48, color: base }, { offset: 1, color: low }] }, r, { color: rim, width: 0.65 });
        const inset = typeof r === 'number' ? Math.min(r, w / 4) : 8;
        this.line(x + inset, y + 1.1, x + w - inset, y + 1.1, '#ffffff', 0.8, undefined, dark ? 0.24 : 0.86);
        break;
      }
      case 'neumorphism': {
        const base = o.tint ?? c.paper;
        const shade = mixHex(base, '#000000', id.mode === 'dark' ? 0.55 : 0.18);
        const light = mixHex(base, '#ffffff', id.mode === 'dark' ? 0.16 : 0.85);
        if (!o.flat) for (let i = 3; i >= 1; i--) {
          this.rect(x + i * 0.85, y + i * 0.85, w, h, shade, r, undefined, 0.13);
          this.rect(x - i * 0.65, y - i * 0.65, w, h, light, r, undefined, 0.20);
        }
        this.rect(x, y, w, h, { kind: 'linear', x1: x, y1: y, x2: x + w, y2: y + h, stops: [{ offset: 0, color: mixHex(base, light, 0.24) }, { offset: 1, color: base }] }, r, { color: mixHex(c.line, base, 0.35), width: 0.55 });
        break;
      }
      case 'outline':
        this.rect(x, y, w, h, o.tint ?? c.paper, r, { color: c.lineStrong, width: 0.75 });
        break;
      case 'soft':
        this.rect(x, y, w, h, o.tint ?? mixHex(c.surface2, c.paper, 0.35), r);
        break;
      case 'tile':
        this.rect(x, y, w, h, o.tint ?? mixHex(c.accentSoft, c.paper, 0.55), r);
        break;
      case 'leaf':
        this.rect(x, y, w, h, o.tint ?? mixHex(c.surface2, c.paper, 0.3), r, { color: mixHex(c.line, c.paper, 0.2), width: 0.75 });
        break;
      case 'console':
        this.rect(x, y, w, h, o.tint ?? c.paper, r, { color: c.lineStrong, width: 0.75 });
        if (!o.flat) this.rect(x, y, w, 3, accent, [r as number, r as number, 0, 0]);
        break;
      case 'notch': {
        this.rect(x, y, w, h, o.tint ?? mixHex(c.surface, c.paper, 0.4), r, { color: mixHex(c.line, c.lineStrong, 0.4), width: 0.6 });
        const k = 7, col = c.accent;
        for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]] as const) {
          this.path(polyline([[cx, cy + dy * k], [cx, cy], [cx + dx * k, cy]]), undefined, { color: col, width: 1.1 });
        }
        break;
      }
      case 'rule':
        this.rect(x, y, w, h, o.tint ?? c.paper, r);
        if (!o.flat) this.rect(x, y, w, id.style === 'swiss' ? 2.2 : 1.4, c.ink);
        break;
      case 'frame': {
        // Technical frame: a thin steel outline, amber corner ticks top-left and bottom-right, like a drawing border.
        const steel = mixHex(c.lineStrong, c.accent, 0.25);
        this.rect(x, y, w, h, o.tint ?? mixHex(c.surface, c.paper, 0.35), r, { color: mixHex(c.line, steel, 0.5), width: 0.55 });
        if (!o.flat) {
          const amber = id.header.motifAlt;
          const k = Math.min(16, w * 0.12, h * 0.3);
          this.path(polyline([[x, y + k], [x, y], [x + k, y]]), undefined, { color: amber, width: 1.5 });
          this.path(polyline([[x + w, y + h - k], [x + w, y + h], [x + w - k, y + h]]), undefined, { color: amber, width: 1.5 });
          this.rect(x + k + 4, y - 0.4, Math.min(26, w * 0.18), 0.9, steel);
        }
        break;
      }
      case 'ember': {
        // Ember Slate: a flat warm surface with a graphite hairline and one short copper stroke on the top edge.
        const graphite = mixHex(c.lineStrong, this.id.header.stops[0]!.color, 0.3);
        this.rect(x, y, w, h, o.tint ?? mixHex(c.surface, c.paper, 0.25), r, { color: mixHex(c.line, graphite, 0.35), width: 0.6 });
        if (!o.flat) {
          const inset = typeof r === 'number' ? Math.max(r, 10) : 10;
          this.rect(x + inset, y - 0.6, Math.min(34, w * 0.2), 1.8, this.id.header.motifAlt, 0.9);
        }
        break;
      }
      case 'metal': {
        // Brushed metal in vector: broad reflection bands across the card (no stripe pattern), a lit top edge.
        const base = o.tint ?? mixHex(c.surface2, c.paper, 0.4);
        const dark = id.mode === 'dark';
        const lift = (t: number) => mixHex(base, '#ffffff', dark ? t * 0.4 : t);
        const sink = (t: number) => mixHex(base, '#000000', dark ? t * 1.6 : t);
        if (!o.flat) this.rect(x, y + 1.5, w, h, '#000000', r, undefined, dark ? 0.2 : 0.06);
        this.rect(x, y, w, h, { kind: 'linear', x1: x, y1: y, x2: x + w, y2: y + h * 0.6, stops: [
          { offset: 0, color: lift(0.5) }, { offset: 0.24, color: base }, { offset: 0.47, color: sink(0.05) },
          { offset: 0.63, color: lift(0.3) }, { offset: 0.8, color: base }, { offset: 1, color: sink(0.04) }] }, r,
          { color: mixHex(c.lineStrong, base, 0.35), width: 0.6 });
        const inset = typeof r === 'number' ? Math.min(r, w / 4) : 6;
        this.line(x + inset, y + 0.9, x + w - inset, y + 0.9, '#ffffff', 0.7, undefined, dark ? 0.2 : 0.8);
        break;
      }
      case 'slab':
        this.rect(x, y, w, h, o.tint ?? mixHex(c.surface2, c.paper, 0.45), r, { color: mixHex(c.line, c.paper, 0.1), width: 0.6 });
        if (!o.flat) this.rect(x, y + 8, 2.6, Math.max(0, h - 16), accent, 1.3);
        break;
    }
  }

  /** Section title row inside a card: icon chip, title and an optional note at the right. Returns the baseline. */
  title(x: number, y: number, w: number, text: string, icon: IconName | null, color: string, note?: string): number {
    const size = 17;
    let tx = x;
    if (icon) { this.chip(icon, x, y, size, color); tx = x + size + 7; }
    const font = this.id.fonts.display;
    const noteW = note ? Math.min(w * 0.5, this.width(note, 'body', 8) + 2) : 0;
    const room = w - (tx - x) - noteW - 8;
    // Titles step down a little (never below 9.5 pt) before they are shortened with an ellipsis.
    let fsz = font === 'serif' ? 12.5 : font === 'monoBold' ? 10.5 : 11.5;
    while (fsz > 9.5 && this.width(text, font, fsz) > room) fsz -= 0.5;
    this.text(tx, y + 12.2, text, font, fsz, this.c.ink, { maxWidth: room, spacing: font === 'monoBold' ? -0.2 : 0 });
    if (note) this.text(x + w, y + 12, note, 'body', 8, this.c.ink3, { anchor: 'end', maxWidth: noteW });
    return y + size;
  }

  /** Small coloured key used in chart legends. */
  key(x: number, y: number, kind: 'bar' | 'line' | 'dash' | 'dot', color: string, label: string): number {
    if (kind === 'bar') this.rect(x, y - 6, 8, 7, color, 1.5);
    else if (kind === 'dot') this.circle(x + 4, y - 2.5, 3, color);
    else this.line(x, y - 2.5, x + 12, y - 2.5, color, kind === 'dash' ? 1.2 : 1.8, kind === 'dash' ? [3, 2] : undefined, undefined, 'round');
    const off = kind === 'bar' || kind === 'dot' ? 11 : 15;
    return off + this.text(x + off, y, label, 'body', 7.5, this.c.ink2) + 10;
  }
}

const ICON_CACHE = new Map<string, Cmd[][]>();
export function iconPaths(name: IconName): Cmd[][] {
  const hit = ICON_CACHE.get(name);
  if (hit) return hit;
  const num = (v: string | number | undefined) => Number(v ?? 0);
  const out: Cmd[][] = [];
  for (const [tag, a] of ICON_DATA[name] as unknown as [string, Record<string, string | number>][]) {
    if (tag === 'path') out.push(parseSvgPath(String(a.d)));
    else if (tag === 'circle') out.push(ellipsePath(num(a.cx), num(a.cy), num(a.r)));
    else if (tag === 'ellipse') out.push(ellipsePath(num(a.cx), num(a.cy), num(a.rx), num(a.ry)));
    else if (tag === 'rect') out.push(rectPath(num(a.x), num(a.y), num(a.width), num(a.height), num(a.rx)));
    else if (tag === 'line') out.push(polyline([[num(a.x1), num(a.y1)], [num(a.x2), num(a.y2)]]));
    else if (tag === 'polyline' || tag === 'polygon') {
      const pts = String(a.points).trim().split(/[\s,]+/).map(Number);
      const pairs: [number, number][] = [];
      for (let i = 0; i + 1 < pts.length; i += 2) pairs.push([pts[i]!, pts[i + 1]!]);
      out.push(polyline(pairs, tag === 'polygon'));
    }
  }
  ICON_CACHE.set(name, out);
  return out;
}

/** Splits an available length among rows with minimum sizes and growth weights. */
export function distribute(total: number, rows: readonly { min: number; weight: number }[], gap: number): number[] {
  const free = total - gap * Math.max(0, rows.length - 1) - rows.reduce((s, r) => s + r.min, 0);
  const weights = rows.reduce((s, r) => s + r.weight, 0) || 1;
  return rows.map((r) => r.min + Math.max(0, free) * (r.weight / weights));
}
