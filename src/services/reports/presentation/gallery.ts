import type { Report } from '../model';
import { barMark, weeklyCombo, type ChartStyle } from './charts';
import type { Measurer } from './fonts';
import { printIdentity, type Mode, type PrintIdentity, type PrintStyle } from './identity';
import { Draw } from './kit';
import { drawMotif } from './motifs';
import { ellipsePath, mixHex, polyline, rectPath, smoothPath, type ScenePage } from './scene';

/**
 * Theme gallery artwork, drawn with the report engine: a cover for each theme card (its gradient, motif and a
 * miniature of the workspace) and a larger showcase of the interface. Values are illustrative sample data only.
 */
const SAMPLE_BARS = [42, 61, 48, 77, 55, 88, 64, 70, 52, 81];
const SAMPLE_RATE = [2.4, 2.9, 2.5, 3.1, 2.6, 3.4, 2.7, 2.8, 2.5, 3.2];
const SAMPLE_TARGET = 2.9;

type Nav = 'rail' | 'sidebar' | 'top' | 'floating';
const NAV: Record<PrintStyle, Nav> = {
  glass: 'rail', studio: 'sidebar', field: 'rail', swiss: 'sidebar', bento: 'top', command: 'rail',
  verdant: 'floating', aurora: 'top', blueprint: 'sidebar', 'ember-slate': 'floating', dune: 'sidebar', 'immersive-industrial':'floating',
  'data-flow': 'top', frosted: 'floating', carbon: 'rail', 'midnight-neon': 'floating',
  obsidian: 'rail', nordic: 'sidebar', ultraviolet: 'floating', porcelain: 'sidebar', 'deep-ocean': 'rail', eucalyptus: 'floating', cobalt: 'sidebar', ember: 'rail',
};
type Widget = 'donut' | 'gauge' | 'table' | 'ranking';
/** Arrangement of the miniature: KPI row on top, chart beside stacked KPIs, or a hero chart above the cards. */
type Layout = 'row' | 'stack' | 'hero';
const LAYOUT: Record<PrintStyle, Layout> = {
  glass: 'row', studio: 'hero', field: 'stack', swiss: 'row', bento: 'stack', command: 'stack',
  verdant: 'hero', aurora: 'hero', blueprint: 'row', 'ember-slate': 'stack', dune: 'hero', 'immersive-industrial':'stack',
  'data-flow': 'hero', frosted: 'row', carbon: 'stack', 'midnight-neon': 'row',
  obsidian: 'stack', nordic: 'hero', ultraviolet: 'hero', porcelain: 'row', 'deep-ocean': 'stack', eucalyptus: 'hero', cobalt: 'row', ember: 'stack',
};
const WIDGET: Record<PrintStyle, Widget> = {
  glass: 'gauge', studio: 'table', field: 'gauge', swiss: 'table', bento: 'donut', command: 'gauge',
  verdant: 'ranking', aurora: 'donut', blueprint: 'table', 'ember-slate': 'ranking', dune: 'donut', 'immersive-industrial':'ranking',
  'data-flow': 'donut', frosted: 'ranking', carbon: 'table', 'midnight-neon': 'gauge',
  obsidian: 'gauge', nordic: 'ranking', ultraviolet: 'donut', porcelain: 'table', 'deep-ocean': 'gauge', eucalyptus: 'ranking', cobalt: 'donut', ember: 'ranking',
};

function canvasColor(id: PrintIdentity): string {
  return id.mode === 'light' ? mixHex(id.colors.surface2, '#ffffff', 0.25) : mixHex(id.colors.surface, '#000000', 0.25);
}

function chartStyle(id: PrintIdentity): ChartStyle {
  return { ...id.chart, labels: 'none' };
}

/** Columns with the rate line and target, sized to the box (sample values). */
function miniChart(g: Draw, x: number, y: number, w: number, h: number, id: PrintIdentity, bars = 8): void {
  const { c } = id;
  const n = bars, slot = w / n, bw = Math.max(3, slot * 0.52), base = y + h;
  const max = 100;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const v = SAMPLE_BARS[i % SAMPLE_BARS.length]!, r = SAMPLE_RATE[i % SAMPLE_RATE.length]!;
    const bh = (h * 0.72 * v) / max;
    const color = r > SAMPLE_TARGET ? c.over : c.workloss;
    if (id.chart.trend === 'area') pts.push([x + slot * (i + 0.5), base - bh]);
    else barMark(g, id.chart.bar, x + slot * (i + 0.5) - bw / 2, base - bh, bw, bh, color, 'up');
  }
  if (pts.length) {
    const line = id.chart.line === 'smooth' ? smoothPath(pts) : polyline(pts);
    g.path([...line, ['L', pts[pts.length - 1]![0], base], ['L', pts[0]![0], base], ['Z']], mixHex(c.workloss, c.paper, 0.72));
    g.path(line, undefined, { color: c.workloss, width: 1.4, join: 'round' });
    pts.forEach((p, i) => g.circle(p[0], p[1], 1.8, SAMPLE_RATE[i % SAMPLE_RATE.length]! > SAMPLE_TARGET ? c.over : c.workloss));
  }
  const ry = (r: number) => y + h * 0.3 - ((r - 2.2) / 1.4) * h * 0.26;
  const rp = Array.from({ length: n }, (_, i) => [x + slot * (i + 0.5), ry(SAMPLE_RATE[i % SAMPLE_RATE.length]!)] as [number, number]);
  g.line(x, ry(SAMPLE_TARGET), x + w, ry(SAMPLE_TARGET), c.target, 0.7, [2.5, 2], 0.8);
  g.path(id.chart.line === 'smooth' ? smoothPath(rp) : polyline(rp), undefined, { color: c.rate, width: 1.3, join: 'round', cap: 'round' });
  g.line(x, base, x + w, base, c.lineStrong, 0.6);
}

function widget(g: Draw, kind: Widget, x: number, y: number, w: number, h: number, id: PrintIdentity): void {
  const { c } = id;
  if (kind === 'donut') {
    const r = Math.min(w, h) * 0.36, cx = x + w / 2, cy = y + h / 2 + 2;
    const shares = [0.42, 0.26, 0.18, 0.14];
    let a0 = -Math.PI / 2;
    shares.forEach((s, i) => {
      const a1 = a0 + s * Math.PI * 2 - 0.06;
      const pts: [number, number][] = Array.from({ length: 12 }, (_, k) => { const t = a0 + ((a1 - a0) * k) / 11; return [cx + Math.cos(t) * r, cy + Math.sin(t) * r]; });
      g.path(smoothPath(pts), undefined, { color: c.cat[i]!, width: r * 0.42, cap: 'butt' });
      a0 = a1 + 0.06;
    });
  } else if (kind === 'gauge') {
    const r = Math.min(w / 2, h) * 0.78, cx = x + w / 2, cy = y + h * 0.86;
    const arc = (from: number, to: number): [number, number][] => Array.from({ length: 16 }, (_, k) => { const t = Math.PI + (Math.PI * (from + ((to - from) * k) / 15)); return [cx + Math.cos(t) * r, cy + Math.sin(t) * r]; });
    g.path(smoothPath(arc(0, 1)), undefined, { color: c.line, width: r * 0.22, cap: 'round' });
    g.path(smoothPath(arc(0, 0.68)), undefined, { color: c.rate, width: r * 0.22, cap: 'round' });
    g.circle(cx, cy, 2.4, c.ink);
  } else if (kind === 'table') {
    const rows = 5, rh = h / (rows + 1);
    g.rect(x, y, w, rh, mixHex(c.surface2, c.paper, 0.2), 2);
    for (let i = 0; i < rows; i++) {
      const yy = y + rh * (i + 1);
      if (i % 2) g.rect(x, yy, w, rh, mixHex(c.surface2, c.paper, 0.6));
      g.rect(x + 4, yy + rh / 2 - 1.2, w * 0.32, 2.4, c.ink3, 1, undefined, 0.55);
      g.rect(x + w - 4 - w * 0.2, yy + rh / 2 - 1.2, w * 0.2, 2.4, c.ink, 1, undefined, 0.75);
      if (i === 1 || i === 3) g.circle(x + w * 0.5, yy + rh / 2, 1.8, i === 1 ? c.over : c.good);
    }
  } else {
    const vals = [0.92, 0.64, 0.45, 0.3];
    const rh = h / vals.length;
    vals.forEach((v, i) => {
      const yy = y + i * rh;
      g.rect(x, yy + rh * 0.18, w * 0.4, 2.2, c.ink3, 1, undefined, 0.6);
      g.rect(x, yy + rh * 0.48, w, Math.max(3, rh * 0.26), mixHex(c.surface2, c.paper, 0.2), 2);
      barMark(g, id.chart.bar, x, yy + rh * 0.48, w * v, Math.max(3, rh * 0.26), c.cat[i]!, 'right');
    });
  }
}

/** Workspace miniature: navigation frame, KPI cards, trend chart and one theme-specific widget. */
function miniDashboard(g: Draw, x: number, y: number, w: number, h: number, id: PrintIdentity, scale = 1): void {
  const { c } = id;
  const nav = NAV[id.style];
  const r = Math.min(id.radius.card, 12) * scale;
  const win = { x, y, w, h };
  g.rect(win.x, win.y, win.w, win.h, canvasColor(id), r + 2, { color: mixHex(c.line, c.lineStrong, 0.3), width: 0.6 });
  let cx = win.x + 6 * scale, cy = win.y + 6 * scale, cw = win.w - 12 * scale, ch = win.h - 12 * scale;
  const navInk = (i: number) => (i === 1 ? c.accent : mixHex(c.ink3, c.paper, 0.35));
  if (nav === 'rail') {
    const rw = 14 * scale;
    const dark = id.style === 'command' || id.style === 'field';
    g.rect(cx, cy, rw, ch, dark ? mixHex(c.ink, '#000000', 0.1) : mixHex(c.paper, c.surface2, 0.3), Math.min(r, rw / 2));
    for (let i = 0; i < 5; i++) g.rect(cx + rw * 0.28, cy + 8 * scale + i * 11 * scale, rw * 0.44, rw * 0.44, i === 1 ? c.accent : dark ? mixHex(c.paper, c.ink, 0.5) : navInk(i), 2 * scale);
    cx += rw + 5 * scale; cw -= rw + 5 * scale;
  } else if (nav === 'sidebar') {
    const sw = cw * 0.2;
    g.rect(cx, cy, sw, ch, id.style === 'swiss' ? c.paper : mixHex(c.paper, c.surface2, 0.4), Math.min(r, 6 * scale));
    g.rect(cx + 6 * scale, cy + 7 * scale, sw * 0.45, 3 * scale, c.ink, 1.5 * scale);
    for (let i = 0; i < 6; i++) g.rect(cx + 6 * scale, cy + 18 * scale + i * 9 * scale, sw * (i === 1 ? 0.62 : 0.5), 2.6 * scale, navInk(i), 1.3 * scale);
    cx += sw + 5 * scale; cw -= sw + 5 * scale;
  } else if (nav === 'top') {
    const th = 13 * scale;
    g.rect(cx, cy, cw, th, mixHex(c.paper, c.surface2, 0.3), Math.min(r, th / 2));
    g.rect(cx + 6 * scale, cy + th / 2 - 1.5 * scale, 18 * scale, 3 * scale, c.ink, 1.5 * scale);
    for (let i = 0; i < 4; i++) g.rect(cx + 32 * scale + i * 22 * scale, cy + th / 2 - 1.3 * scale, 15 * scale, 2.6 * scale, navInk(i), 1.3 * scale);
    cy += th + 5 * scale; ch -= th + 5 * scale;
  } else {
    const rw = 13 * scale;
    g.rect(cx, cy + ch * 0.18, rw, ch * 0.64, c.paper, rw / 2, { color: c.line, width: 0.5 });
    for (let i = 0; i < 4; i++) g.circle(cx + rw / 2, cy + ch * 0.26 + i * ch * 0.14, rw * 0.2, i === 1 ? c.accent : navInk(i));
    cx += rw + 6 * scale; cw -= rw + 6 * scale;
  }
  const kpi = (kx: number, ky: number, kw: number, kh: number, accent: string) => {
    const sub = new Draw(id, g.m);
    sub.card(kx, ky, kw, kh, { accent });
    g.nodes.push(...sub.nodes);
    g.rect(kx + 5 * scale, ky + kh * 0.28, kw * 0.36, 2.2 * scale, c.ink3, 1, undefined, 0.6);
    g.rect(kx + 5 * scale, ky + kh * 0.55, kw * 0.55, 4.2 * scale, c.ink, 2 * scale, undefined, 0.85);
    g.circle(kx + kw - 7 * scale, ky + kh * 0.32, 2.6 * scale, accent);
  };
  const panel = (px: number, py: number, pw: number, ph: number, accent: string) => {
    const sub = new Draw(id, g.m);
    sub.card(px, py, pw, ph, { accent });
    g.nodes.push(...sub.nodes);
  };
  const accents = [c.workloss, c.rate, c.unexplained];
  const gap = 5 * scale;
  const layout = LAYOUT[id.style];
  if (layout === 'row') {
    const kh = ch * 0.24, kw = (cw - 2 * gap) / 3;
    accents.forEach((a, i) => kpi(cx + i * (kw + gap), cy, kw, kh, a));
    const by = cy + kh + gap, bh = ch - kh - gap, chartW = cw * 0.64;
    panel(cx, by, chartW, bh, c.workloss);
    panel(cx + chartW + gap, by, cw - chartW - gap, bh, c.accent);
    miniChart(g, cx + 7 * scale, by + 8 * scale, chartW - 14 * scale, bh - 14 * scale, id, 9);
    widget(g, WIDGET[id.style], cx + chartW + gap + 6 * scale, by + 8 * scale, cw - chartW - gap - 12 * scale, bh - 14 * scale, id);
  } else if (layout === 'stack') {
    const sw = cw * 0.28, kh = (ch * 0.62 - 2 * gap) / 3;
    accents.forEach((a, i) => kpi(cx, cy + i * (kh + gap), sw, kh, a));
    const wy = cy + 3 * (kh + gap);
    panel(cx, wy, sw, ch - (wy - cy), c.accent);
    widget(g, WIDGET[id.style], cx + 6 * scale, wy + 6 * scale, sw - 12 * scale, ch - (wy - cy) - 12 * scale, id);
    panel(cx + sw + gap, cy, cw - sw - gap, ch, c.workloss);
    miniChart(g, cx + sw + gap + 8 * scale, cy + 10 * scale, cw - sw - gap - 16 * scale, ch - 18 * scale, id, 10);
  } else {
    const hh = ch * 0.56;
    panel(cx, cy, cw, hh, c.workloss);
    miniChart(g, cx + 8 * scale, cy + 8 * scale, cw - 16 * scale, hh - 14 * scale, id, 12);
    const by = cy + hh + gap, bh = ch - hh - gap, kw = (cw * 0.7 - 2 * gap) / 3;
    accents.forEach((a, i) => kpi(cx + i * (kw + gap), by, kw, bh, a));
    const wx = cx + 3 * (kw + gap);
    panel(wx, by, cx + cw - wx, bh, c.accent);
    widget(g, WIDGET[id.style], wx + 5 * scale, by + 4 * scale, cx + cw - wx - 10 * scale, bh - 8 * scale, id);
  }
}

/** Card cover: theme gradient and motif with a floating workspace miniature. */
export function coverScene(style: PrintStyle, mode: Mode, m: Measurer, w = 320, h = 184): ScenePage {
  const id = printIdentity(style, mode);
  const g = new Draw(id, m);
  const bg = canvasColor(id);
  g.rect(0, 0, w, h, bg);
  const bandH = h * 0.58;
  const stops = mode === 'light' ? id.header.stops : id.header.stops.map((s) => ({ ...s, color: mixHex(s.color, '#000000', 0.35) }));
  if (id.header.kind === 'editorial') {
    g.rect(0, 0, w, bandH, mixHex(id.colors.paper, id.colors.surface2, 0.5));
    g.rect(0, bandH - 3, w, 3, id.colors.ink);
  } else if (id.header.kind === 'split') {
    g.rect(0, 0, w * 0.44, bandH, stops[0]!.color);
    g.rect(w * 0.44, 0, w * 0.56, bandH, mixHex(id.colors.paper, id.colors.surface2, 0.4));
    g.rect(w * 0.44 + 12, 10, 18, 3, stops[0]!.color);
  } else {
    g.rect(0, 0, w, bandH, { kind: 'linear', x1: 0, y1: 0, x2: w, y2: bandH * 0.6, stops });
    g.clip(rectPath(0, 0, w, bandH), (cl) => drawMotif(cl, id.motif, w * 0.3, 0, w * 0.7, bandH, { ink: id.header.motifInk, alt: id.header.motifAlt }));
  }
  miniDashboard(g, w * 0.12, h * 0.26, w * 0.76, h * 0.7, id, 0.95);
  return { width: w, height: h, label: `${id.name} theme cover`, background: bg, nodes: g.nodes };
}

/** Larger view of the interface in a theme: navigation, KPI cards, chart, table and ranking (sample data). */
export function showcaseScene(style: PrintStyle, mode: Mode, m: Measurer, w = 860, h = 500): ScenePage {
  const id = printIdentity(style, mode);
  const { c } = id;
  const g = new Draw(id, m);
  const bg = canvasColor(id);
  g.rect(0, 0, w, h, bg);
  const stops = mode === 'light' ? id.header.stops : id.header.stops.map((s) => ({ ...s, color: mixHex(s.color, '#000000', 0.3) }));
  // Atmosphere wash behind the workspace.
  g.path(ellipsePath(w * 0.85, -20, w * 0.45, h * 0.5), { kind: 'radial', cx: w * 0.85, cy: -20, r: w * 0.45, stops: [{ offset: 0, color: mixHex(stops[1]?.color ?? stops[0]!.color, bg, 0.75) }, { offset: 1, color: bg }] });
  const nav = NAV[style];
  const pad = 14;
  let x = pad, y = pad, cw = w - pad * 2, ch = h - pad * 2;
  const items = ['Overview', 'Analytics', 'Report Center', 'Programs', 'Data', 'Settings'];
  if (nav === 'top') {
    g.rect(x, y, cw, 34, c.paper, Math.min(id.radius.card, 17), { color: c.line, width: 0.6 });
    g.text(x + 16, y + 21, 'Workloss Studio', id.fonts.display, 11, c.ink);
    items.forEach((t, i) => g.text(x + 140 + i * 88, y + 21, t, i === 0 ? 'semibold' : 'body', 9, i === 0 ? c.accent : c.ink2));
    y += 44; ch -= 44;
  } else {
    const nw = nav === 'sidebar' ? 150 : 46;
    const dark = style === 'command' || style === 'field';
    const navBg = dark ? mixHex(c.ink, '#000000', mode === 'light' ? 0.1 : 0.4) : c.paper;
    g.rect(x, nav === 'floating' ? y + 40 : y, nw, nav === 'floating' ? ch - 80 : ch, navBg, nav === 'floating' ? nw / 2 : Math.min(id.radius.card, 14), { color: c.line, width: 0.6 });
    if (nav === 'sidebar') {
      g.text(x + 14, y + 24, 'Workloss Studio', id.fonts.display, 11, c.ink, { maxWidth: nw - 20 });
      items.forEach((t, i) => {
        if (i === 0) g.rect(x + 8, y + 42 + i * 26, nw - 16, 21, mixHex(c.accentSoft, c.paper, 0.2), 6);
        g.text(x + 16, y + 56 + i * 26, t, i === 0 ? 'semibold' : 'body', 9, i === 0 ? c.accent : c.ink2);
      });
    } else {
      const icons = ['gauge', 'chart-column', 'file-text', 'boxes', 'layers', 'cog'] as const;
      icons.forEach((ic, i) => {
        const iy = (nav === 'floating' ? y + 60 : y + 20) + i * 34;
        if (i === 0) g.rect(x + 8, iy - 6, nw - 16, 28, dark ? mixHex(c.accent, navBg, 0.5) : mixHex(c.accentSoft, c.paper, 0.1), 8);
        g.icon(ic, x + nw / 2 - 8, iy, 16, i === 0 ? (dark ? '#ffffff' : c.accent) : dark ? mixHex('#ffffff', navBg, 0.4) : c.ink3, 2);
      });
    }
    x += nw + 12; cw -= nw + 12;
  }
  // Title row.
  g.text(x + 2, y + 20, 'Overview', id.fonts.display, id.fonts.display === 'serif' ? 19 : 17, c.ink);
  g.text(x + cw, y + 19, 'Sample data · appearance only', 'body', 8.5, c.ink3, { anchor: 'end' });
  y += 34; ch -= 34;
  // KPI cards.
  const kpis: [string, string, string, string][] = [['Net Workloss', '$2,228', '+$636 vs prior day', c.workloss], ['Workloss %', '2.81%', 'Target 2.70%', c.rate], ['Finished Goods Cost', '$85,786', '+94.7% vs prior day', c.finished], ['Unexplained Cost', '$440', '0.55% unexplained', c.unexplained]];
  const kh = 74, kw = (cw - 30) / 4;
  kpis.forEach(([label, value, sub, accent], i) => {
    const kx = x + i * (kw + 10);
    g.card(kx, y, kw, kh, { accent });
    g.chip((['banknote', 'percent', 'factory', 'scan-search'] as const)[i]!, kx + 12, y + 11, 18, accent);
    g.text(kx + 36, y + 23, label, 'semibold', 8.6, c.ink2, { maxWidth: kw - 44 });
    g.text(kx + 12, y + 52, value, id.fonts.numeric, id.fonts.numeric === 'serif' ? 20 : 18, c.ink);
    g.text(kx + 12, y + 66, sub, 'body', 7.8, c.ink3, { maxWidth: kw - 20 });
  });
  y += kh + 10; ch -= kh + 10;
  // Chart, table and ranking.
  const lw = cw * 0.62;
  const chartH = ch * 0.58;
  g.card(x, y, lw, chartH, { accent: c.workloss });
  g.title(x + 12, y + 12, lw - 24, 'Workloss trend', 'calendar-range', c.workloss);
  weeklyCombo(g, { x: x + 12, y: y + 38, w: lw - 24, h: chartH - 48 }, SAMPLE_BARS.map((v, i) => ({ label: `D${i + 1}`, bar: v * 40, line: SAMPLE_RATE[i]! / 100, target: SAMPLE_TARGET / 100 })), { ...chartStyle(id), labels: 'smart' }, { bar: c.workloss, line: c.rate, over: c.over, target: c.target });
  const ty = y + chartH + 10, th = ch - chartH - 10;
  g.card(x, ty, lw, th, { accent: c.accent });
  g.title(x + 12, ty + 10, lw - 24, 'Machines', 'cog', c.cat[0]!);
  const cols = ['Machine', 'Net Workloss', 'Workloss %', 'Target', 'Status'];
  const colX = [0, 0.3, 0.52, 0.7, 0.84].map((f) => x + 14 + f * (lw - 28));
  const hy = ty + 38;
  g.rect(x + 8, hy - 11, lw - 16, 16, mixHex(c.surface2, c.paper, 0.2), 4);
  cols.forEach((t, i) => g.text(colX[i]!, hy, t, 'semibold', 8, c.ink2));
  const machines: [string, string, string, boolean][] = [['SLF02', '$1,386', '2.81%', true], ['SLF01', '$803', '2.55%', false], ['SLO01', '$38', '4.56%', true]];
  const rowH = Math.min(18, (ty + th - hy - 10) / machines.length);
  machines.forEach(([m2, net, rate, over], i) => {
    const ry = hy + (i + 1) * rowH;
    if (i % 2) g.rect(x + 8, ry - rowH + 5, lw - 16, rowH, mixHex(c.surface2, c.paper, 0.6));
    [m2, net, rate, '2.70%'].forEach((t, k) => g.text(colX[k]!, ry, t, k === 0 ? 'semibold' : 'body', 8.4, c.ink));
    g.circle(colX[4]! + 3, ry - 3, 2.8, over ? c.over : c.good);
    g.text(colX[4]! + 10, ry, over ? 'Above' : 'Within', 'body', 8.4, c.ink2);
  });
  const tx = x + lw + 10, tw = cw - lw - 10;
  g.card(tx, y, tw, ch, { accent: c.accent });
  g.title(tx + 12, y + 12, tw - 24, 'Top programs', 'boxes', c.accent);
  const rows: [string, string, number, boolean][] = [['BR44-HEADLINER', '$932', 0.92, true], ['HM23-PACKAGE-TRAY', '$594', 0.6, false], ['EK77-PILLAR-TRIM', '$225', 0.32, true], ['FL12-ARMREST', '$215', 0.3, false], ['JR05-LIFTGATE', '$174', 0.24, false]];
  const rh = Math.min(34, (ch - 48) / rows.length);
  rows.forEach(([name, val, share, over], i) => {
    const ry = y + 44 + i * rh;
    g.text(tx + 12, ry + 9, name, 'semibold', 8.4, c.ink, { maxWidth: tw - 80 });
    g.text(tx + tw - 12, ry + 9, val, 'semibold', 8.4, c.ink, { anchor: 'end' });
    g.rect(tx + 12, ry + 14, tw - 24, 5, mixHex(c.surface2, c.paper, 0.2), 2.5);
    barMark(g, id.chart.bar, tx + 12, ry + 14, (tw - 24) * share, 5, over ? c.over : c.cat[0]!, 'right');
  });
  return { width: w, height: h, label: `${id.name} workspace preview`, background: bg, nodes: g.nodes };
}

/** Illustrative Daily report used only to show the print appearance of a theme in the gallery. */
export function sampleReport(): Report {
  const days = Array.from({ length: 28 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 10, 3 + i)).toISOString().slice(0, 10);
    const v = SAMPLE_BARS[i % SAMPLE_BARS.length]! * 45, r = SAMPLE_RATE[i % SAMPLE_RATE.length]! / 100;
    return { label: d, bar: v, line: r, target: SAMPLE_TARGET / 100 };
  });
  return {
    kind: 'daily',
    header: { title: 'Daily Workloss (sample)', plant: 'Sample data', author: 'Appearance preview', notes: '', period: { from: '2026-11-30', to: '2026-11-30' }, filters: 'Illustrative values', generatedAt: '2026-12-01T08:00:00Z' },
    sections: [
      { id: 'kpis', title: 'Daily Performance', kind: 'kpis', items: [{ label: 'Net Workloss', value: 2228, format: 'acct' }, { label: 'Workloss %', value: 0.0281, format: 'pct', tone: 'bad', sub: 'Target 2.90%' }, { label: 'Finished Goods', value: 85786, format: 'money' }, { label: 'Unexplained Cost', value: 440, format: 'acct' }, { label: 'Unexplained %', value: 0.0055, format: 'pct' }] },
      { id: 'rolling-28-kpis', title: '28-Day', kind: 'kpis', items: [{ label: 'Net Workloss', value: 70062, format: 'acct' }, { label: 'Workloss %', value: 0.0268, format: 'pct', sub: 'Target 2.90%' }, { label: 'Finished Goods', value: 2829388, format: 'money' }] },
      { id: 'rolling-28-trend', title: 'Trend', kind: 'combo', bar: { label: 'Net Workloss $', format: 'acct' }, line: { label: 'Workloss %', format: 'pct' }, points: days },
      { id: 'fgc-history', title: 'FGC', kind: 'combo', bar: { label: 'FGC', format: 'money' }, line: { label: 'WL %', format: 'pct' }, points: Array.from({ length: 8 }, (_, i) => { const from = new Date(Date.UTC(2026, 9, 6 + i * 7)).toISOString().slice(5, 10); const to = new Date(Date.UTC(2026, 9, 12 + i * 7)).toISOString().slice(5, 10); return { label: `${from} to ${to}`, bar: 600000 + SAMPLE_BARS[i]! * 3000, line: SAMPLE_RATE[i]! / 100 }; }) },
      { id: 'daily-program-chart', title: 'Priority programs', kind: 'bars', format: 'acct', items: [{ label: 'BR44-HEADLINER', value: 932, marker: 0.418 }, { label: 'HM23-PACKAGE-TRAY', value: 594, marker: 0.267 }, { label: 'EK77-PILLAR-TRIM', value: 225, marker: 0.101 }] },
    ],
  };
}

