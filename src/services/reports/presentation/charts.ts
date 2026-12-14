import { format, parseISO } from 'date-fns';
import { money, pct } from '@/utils/format';
import type { Draw } from './kit';
import type { BarStyle, LineStyle, TrendStyle } from './identity';
import { ellipsePath, linePath, mixHex, polyline, rectPath, type Cmd, type Radii } from './scene';

/**
 * Report charts drawn as scene geometry. Rules shared with the app: one value axis per plot (rates live in their own
 * aligned strip, never on a second axis), missing observations are gaps (never zeros, never connected), bars above
 * target take the theme's "over" colour on the mark itself, and every label uses neutral ink.
 */
export interface ChartStyle { bar: BarStyle; line: LineStyle; trend: TrendStyle; labels: 'smart' | 'all' | 'none' }
export interface Box { x: number; y: number; w: number; h: number }

export const compactMoney = (v: number | null | undefined) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  // Negative amounts use the accounting parentheses of the rest of the report.
  const a = Math.abs(v);
  const text = a >= 1e6 ? `$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M` : a >= 1e4 ? `$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k` : money(a);
  return v < 0 ? `(${text})` : text;
};
export const pctText = (v: number | null | undefined, d = 2) => pct(v, d);

/** Nice rounded maximum for an axis. */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), n = v / p;
  return (n <= 1 ? 1 : n <= 1.5 ? 1.5 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 3 ? 3 : n <= 4 ? 4 : n <= 5 ? 5 : n <= 6 ? 6 : n <= 8 ? 8 : 10) * p;
}

// Bar marks ---------------------------------------------------------------------------------------

type Dir = 'up' | 'down' | 'right' | 'left';
/**
 * One bar in the selected treatment. (x, y, w, h) is the exact extent of the value; only the data end is rounded.
 */
export function barMark(g: Draw, style: BarStyle, x: number, y: number, w: number, h: number, color: string, dir: Dir = 'up', opacity?: number, rail?: number): void {
  if (style === 'track' && rail && rail > 0) {
    // The full track from the baseline to the end of the scale, then the value inside it with both ends rounded.
    const vert = dir === 'up' || dir === 'down', thick = vert ? w : h;
    const r = Math.min(thick / 2, 6);
    const tx = dir === 'left' ? x + w - rail : x, ty = dir === 'up' ? y + h - rail : y;
    g.rect(tx, ty, vert ? w : rail, vert ? rail : h, mixHex(color, g.c.paper, 0.84), r, undefined, opacity);
  }
  if (w <= 0.05 || h <= 0.05) return;
  const vertical = dir === 'up' || dir === 'down';
  const thick = vertical ? w : h, len = vertical ? h : w;
  const rr = Math.min(g.id.radius.bar + 1, thick / 2, len);
  const radii: Radii = dir === 'up' ? [rr, rr, 0, 0] : dir === 'down' ? [0, 0, rr, rr] : dir === 'right' ? [0, rr, rr, 0] : [rr, 0, 0, rr];
  const paper = g.c.paper;
  // Along-axis helpers: t in [0,1] from baseline to data end.
  const at = (t: number, s: number, sThick: number, tLen: number): [number, number, number, number] => {
    // Returns a rect (x,y,w,h) covering [t, t+tLen] along length and [s, s+sThick] across thickness.
    if (dir === 'up') return [x + s, y + h - (t + tLen) * h, sThick, tLen * h];
    if (dir === 'down') return [x + s, y + t * h, sThick, tLen * h];
    if (dir === 'right') return [x + t * w, y + s, tLen * w, sThick];
    return [x + w - (t + tLen) * w, y + s, tLen * w, sThick];
  };
  const point = (t: number, s: number): [number, number] => dir === 'up' ? [x + s, y + h - t * h] : dir === 'down' ? [x + s, y + t * h] : dir === 'right' ? [x + t * w, y + s] : [x + w - t * w, y + s];
  const shape = rectPath(x, y, w, h, radii);
  const along = (c0: string, c1: string) => {
    const [bx, by] = point(0, thick / 2), [ex, ey] = point(1, thick / 2);
    return { kind: 'linear' as const, x1: bx, y1: by, x2: ex, y2: ey, stops: [{ offset: 0, color: c0 }, { offset: 1, color: c1 }] };
  };
  switch (style) {
    case 'solid':
      g.path(shape, color, undefined, opacity);
      break;
    case 'track':
      g.rect(x, y, w, h, color, Math.min(thick / 2, 6), undefined, opacity);
      break;
    case 'gradient':
      g.path(shape, along(mixHex(color, paper, 0.42), color), undefined, opacity);
      break;
    case 'glass': {
      // Soft cross-light only; no specular streaks.
      const [ax, ay] = point(0.5, 0), [bx2, by2] = point(0.5, thick);
      g.path(shape, { kind: 'linear', x1: ax, y1: ay, x2: bx2, y2: by2, stops: [{ offset: 0, color: mixHex(color, '#ffffff', 0.3) }, { offset: 0.5, color }, { offset: 1, color: mixHex(color, '#000000', 0.08) }] }, undefined, opacity);
      break;
    }
    case 'striped':
      g.path(shape, mixHex(color, paper, 0.5), undefined, opacity);
      g.clip(shape, (c) => {
        const span = Math.max(w, h) + Math.min(w, h);
        for (let i = -span; i < span; i += 4.2) c.line(x + i, y + h, x + i + h, y, color, Math.max(0.9, 1.5), undefined, opacity);
      });
      break;
    case 'segmented': {
      const seg = Math.max(2.6, Math.min(6, len / 4, thick * 0.55)), gap = Math.min(1.6, seg * 0.35);
      const step = (seg + gap) / len;
      for (let t = 0; t < 1 - 1e-6; t += step) {
        const tl = Math.min(seg / len, 1 - t);
        const [rx, ry, rw, rh] = at(t, 0, thick, tl);
        g.rect(rx, ry, rw, rh, color, Math.min(1, rr), undefined, opacity);
      }
      break;
    }
    case 'dots': {
      const d = Math.min(thick, 5.4), stepPx = d + 1.3, n = Math.max(1, Math.floor((len + 1.3) / stepPx));
      const [gx1, gy1] = point(0, thick / 2), [gx2, gy2] = point(1, thick / 2);
      g.line(gx1, gy1, gx2, gy2, color, Math.max(0.6, thick * 0.12), undefined, 0.35 * (opacity ?? 1), 'round');
      for (let i = 0; i < n; i++) {
        const [cx, cy] = point((i * stepPx + d / 2) / len, thick / 2);
        g.circle(cx, cy, d / 2, color, undefined, opacity);
      }
      break;
    }
    case 'lollipop': {
      const r = Math.min(thick / 2, 3.6, len / 2);
      const stem = Math.max(1.1, Math.min(2, thick * 0.3));
      const [sx1, sy1] = point(0, thick / 2), [sx2, sy2] = point(Math.max(0, (len - r) / len), thick / 2);
      g.line(sx1, sy1, sx2, sy2, color, stem, undefined, opacity, 'butt');
      const [hx, hy] = point((len - r) / len, thick / 2);
      g.circle(hx, hy, r, color, undefined, opacity);
      break;
    }
  }
}

// Daily trend ---------------------------------------------------------------------------------------

export interface DayPoint { date: string; net: number; rate: number | null; target: number | null; partial?: boolean }

/** Splits consecutive slots into runs, so lines and areas never bridge a missing observation. */
function runs<T>(slots: readonly (T | null)[]): { start: number; items: T[] }[] {
  const out: { start: number; items: T[] }[] = [];
  slots.forEach((s, i) => {
    if (s === null) return;
    const last = out[out.length - 1];
    if (last && last.start + last.items.length === i) last.items.push(s);
    else out.push({ start: i, items: [s] });
  });
  return out;
}

export interface StripColors { bar: string; over: string; line: string; target: string }

/**
 * Daily Net Workloss with the Workloss % strip above it, one slot per production day with cost data in the range
 * (days without production are left out, never drawn as zeros).
 */
export function dailyTrend(g: Draw, b: Box, days: readonly DayPoint[], range: { from: string; to: string }, st: ChartStyle, col: StripColors): void {
  const { c } = g;
  // One slot per production day with cost data: the line is continuous and a day without production is never a zero.
  const cal = [...new Set(days.map((d) => d.date))].filter((d) => d >= range.from && d <= range.to).sort();
  const byDate = new Map(days.map((d) => [d.date, d]));
  const slots = cal.map((d) => byDate.get(d) ?? null);
  const axisW = 38, rightW = 32;
  const px0 = b.x + axisW, px1 = b.x + b.w - rightW, slot = (px1 - px0) / Math.max(1, cal.length);
  const xc = (i: number) => px0 + slot * (i + 0.5);
  const stripH = Math.max(28, Math.min(52, b.h * 0.3)), gap = 9, labelH = 12;
  const sy0 = b.y, sy1 = b.y + stripH;
  const by0 = sy1 + gap, by1 = b.y + b.h - labelH;

  // Rate strip.
  const rates = days.flatMap((d) => [d.rate, d.target]).filter((v): v is number => v !== null && Number.isFinite(v));
  const rLo = Math.min(0, ...rates), rHi = Math.max(...rates, 0.001) * 1.12;
  const ry = (v: number) => sy1 - 3 - ((v - rLo) / (rHi - rLo || 1)) * (stripH - 9);
  g.rect(px0 - 4, sy0, px1 - px0 + 8, stripH, mixHex(c.surface2, c.paper, 0.55), 3);
  g.text(b.x, sy0 + 10, 'WL %', 'semibold', 7.5, c.ink3, { maxWidth: axisW - 2 });
  if (rLo < 0) g.line(px0, ry(0), px1, ry(0), c.lineStrong, 0.5);
  // Target reference: dashed steps between observed days.
  const targets = slots.map((s) => (s && s.target !== null ? s.target : null));
  const tRuns = runs(targets.map((t, i) => (t === null ? null : { i, t })));
  const filledTargets: { i: number; t: number }[] = tRuns.flatMap((r) => r.items);
  if (filledTargets.length) {
    const pts: [number, number][] = [];
    filledTargets.forEach((p, k) => {
      const prev = filledTargets[k - 1];
      const xLeft = k === 0 ? px0 : xc(p.i) - slot / 2;
      if (prev && prev.t !== p.t) pts.push([xLeft, ry(prev.t)]);
      pts.push([xLeft, ry(p.t)]);
      if (k === filledTargets.length - 1) pts.push([px1, ry(p.t)]);
    });
    g.path(polyline(pts), undefined, { color: col.target, width: 0.9, dash: [3, 2.2] }, 0.85);
    const lastT = filledTargets[filledTargets.length - 1]!.t;
    g.text(px1 + 4, ry(lastT) + 2.6, pctText(lastT), 'body', 6.8, c.ink3);
  }
  const rateSlots = slots.map((s) => (s && s.rate !== null && Number.isFinite(s.rate) ? s : null));
  for (const run of runs(rateSlots.map((s, i) => (s ? { i, s } : null)))) {
    const pts = run.items.map((p) => [xc(p.i), ry(p.s.rate!)] as [number, number]);
    if (pts.length > 1) g.path(linePath(st.line, pts), undefined, { color: col.line, width: 1.6, join: 'round', cap: 'round' });
  }
  const over = (s: DayPoint) => s.rate !== null && s.target !== null && s.rate > s.target;
  rateSlots.forEach((s, i) => {
    if (!s) return;
    const o = over(s);
    g.circle(xc(i), ry(s.rate!), o ? 2.5 : 1.9, o ? col.over : col.line, { color: c.paper, width: 0.8 });
  });
  const lastRate = [...rateSlots.entries()].reverse().find(([, s]) => s);
  if (lastRate && st.labels !== 'none') {
    const [i, s] = lastRate;
    g.text(xc(i) + 5, ry(s!.rate!) - 3, pctText(s!.rate), 'semibold', 7, c.ink2);
  }

  // Net Workloss plot.
  const nets = days.map((d) => d.net);
  const hi = niceMax(Math.max(0, ...nets)), lo = Math.min(0, ...nets) < 0 ? -niceMax(-Math.min(0, ...nets)) : 0;
  const top = by0 + 9;
  const yv = (v: number) => top + ((hi - v) / (hi - lo || 1)) * (by1 - top);
  for (const t of lo < 0 ? [hi, 0, lo] : [hi, hi / 2, 0]) {
    g.line(px0 - 3, yv(t), px1, yv(t), t === 0 ? c.lineStrong : c.line, t === 0 ? 0.75 : 0.45, t === 0 ? undefined : [1.5, 2.5]);
    g.text(px0 - 6, yv(t) + 2.6, compactMoney(t), 'body', 6.8, c.ink3, { anchor: 'end' });
  }
  const bw = Math.max(2, Math.min(slot * 0.64, 16));
  const color = (s: DayPoint) => (over(s) ? col.over : col.bar);
  if (st.trend === 'area') {
    for (const run of runs(slots.map((s, i) => (s ? { i, s } : null)))) {
      const pts = run.items.map((p) => [xc(p.i), yv(p.s.net)] as [number, number]);
      if (pts.length > 1) {
        const line = linePath(st.line, pts);
        const area: Cmd[] = [...line, ['L', pts[pts.length - 1]![0], yv(0)], ['L', pts[0]![0], yv(0)], ['Z']];
        g.path(area, { kind: 'linear', x1: 0, y1: top, x2: 0, y2: yv(0), stops: [{ offset: 0, color: mixHex(col.bar, c.paper, 0.55) }, { offset: 1, color: mixHex(col.bar, c.paper, 0.9) }] });
        g.path(line, undefined, { color: col.bar, width: 1.5, join: 'round' });
      }
    }
    slots.forEach((s, i) => { if (s) g.circle(xc(i), yv(s.net), over(s) ? 2.7 : 2, color(s), { color: c.paper, width: 0.8 }, s.partial ? 0.5 : undefined); });
  } else {
    slots.forEach((s, i) => {
      if (!s) return;
      const v = s.net, y0 = yv(0), y1 = yv(v);
      const op = s.partial ? 0.45 : undefined;
      if (st.trend === 'points') {
        g.line(xc(i), y0, xc(i), y1, mixHex(color(s), c.paper, 0.55), 0.7);
        g.circle(xc(i), y1, Math.min(3.2, bw / 2), color(s), { color: c.paper, width: 0.8 }, op);
      } else {
        const style: BarStyle = st.trend === 'lollipop' ? 'lollipop' : st.bar;
        if (v >= 0) barMark(g, style, xc(i) - bw / 2, y1, bw, y0 - y1, color(s), 'up', op, y0 - yv(hi));
        else barMark(g, style, xc(i) - bw / 2, y0, bw, y1 - y0, color(s), 'down', op, yv(lo) - y0);
      }
    });
  }
  // Value labels: the largest and the latest day (smart), or every day with room.
  if (st.labels !== 'none' && days.length) {
    const observed = slots.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
    const maxI = observed.reduce((m, i) => (slots[i]!.net > slots[m]!.net ? i : m), observed[0]!);
    const lastI = observed[observed.length - 1]!;
    const chosen = st.labels === 'all' ? observed.filter((i, k) => slot >= 22 || k % 2 === observed.length % 2 || i === lastI) : [...new Set([maxI, lastI])];
    for (const i of chosen) {
      const s = slots[i]!;
      const yy = s.net >= 0 ? yv(s.net) - 3.5 : yv(s.net) + 8;
      g.text(xc(i), Math.max(by0 + 6, yy), compactMoney(s.net), 'semibold', 6.6, c.ink2, { anchor: 'middle' });
    }
  }
  // Calendar labels every seven days, ending on the report date.
  const every = cal.length <= 14 ? 1 : Math.ceil(cal.length / 6);
  for (let i = cal.length - 1; i >= 0; i -= every) g.text(xc(i), b.y + b.h - 2, format(parseISO(cal[i]!), every === 1 ? 'EEE d' : 'MMM d'), 'body', 6.8, c.ink3, { anchor: 'middle', maxWidth: slot * every - 2 });
}

// Categorical combo (weekly windows, months, groups) ------------------------------------------------

export interface WeekSlot { label: string; bar: number | null; line: number | null; target?: number | null; partial?: boolean }

/**
 * Amount columns per category with the rate strip above. Categories without an amount stay empty ("No data");
 * columns whose rate is above its target take the over colour.
 */
export function weeklyCombo(g: Draw, b: Box, slots: readonly WeekSlot[], st: ChartStyle, col: { bar: string; line: string; over?: string; target?: string; strip?: string }, fmt: (v: number) => string = compactMoney): void {
  const { c } = g;
  const axisW = 38, rightW = 8;
  const px0 = b.x + axisW, px1 = b.x + b.w - rightW, slot = (px1 - px0) / Math.max(1, slots.length);
  const xc = (i: number) => px0 + slot * (i + 0.5);
  const twoLine = slots.some((s) => s.label.includes('\n'));
  const stripH = Math.max(26, Math.min(44, b.h * 0.28)), gap = 8, labelH = twoLine ? 20 : 12;
  const sy0 = b.y, sy1 = b.y + stripH, by0 = sy1 + gap, by1 = b.y + b.h - labelH;
  const rates = slots.flatMap((s) => [s.line, s.target ?? null]).filter((v): v is number => v !== null && Number.isFinite(v));
  const rLo = Math.min(0, ...rates), rHi = Math.max(...rates, 0.001) * 1.18;
  const ry = (v: number) => sy1 - 4 - ((v - rLo) / (rHi - rLo || 1)) * (stripH - 13);
  g.rect(px0 - 4, sy0, px1 - px0 + 8, stripH, mixHex(c.surface2, c.paper, 0.55), 3);
  g.text(b.x, sy0 + 10, col.strip ?? 'WL %', 'semibold', 7.5, c.ink3, { maxWidth: axisW - 2 });
  if (rLo < 0) g.line(px0, ry(0), px1, ry(0), c.lineStrong, 0.5);
  const tgt = slots.map((s, i) => (s.target !== undefined && s.target !== null ? { i, t: s.target } : null));
  for (const t of tgt) if (t) g.line(xc(t.i) - slot / 2 + 2, ry(t.t), xc(t.i) + slot / 2 - 2, ry(t.t), col.target ?? c.target, 0.9, [3, 2.2], 0.85);
  for (const run of runs(slots.map((s, i) => (s.line !== null ? { i, v: s.line } : null)))) {
    const pts = run.items.map((p) => [xc(p.i), ry(p.v)] as [number, number]);
    if (pts.length > 1) g.path(linePath(st.line, pts), undefined, { color: col.line, width: 1.6, join: 'round', cap: 'round' });
  }
  const over = (s: WeekSlot) => s.line !== null && s.target !== undefined && s.target !== null && s.line > s.target;
  slots.forEach((s, i) => {
    if (s.line === null) return;
    g.circle(xc(i), ry(s.line), over(s) ? 2.5 : 2.1, over(s) ? col.over ?? c.over : col.line, { color: c.paper, width: 0.8 });
    if (st.labels !== 'none' && slot >= 26) g.text(xc(i), ry(s.line) - 4.5, pctText(s.line), 'semibold', 6.6, c.ink2, { anchor: 'middle' });
  });
  const vals = slots.map((s) => s.bar ?? 0);
  const hi = niceMax(Math.max(0, ...vals)), lo = Math.min(0, ...vals) < 0 ? -niceMax(-Math.min(0, ...vals)) : 0;
  const top = by0 + 10;
  const yv = (v: number) => top + ((hi - v) / (hi - lo || 1)) * (by1 - top);
  for (const t of lo < 0 ? [hi, 0, lo] : [hi, hi / 2, 0]) {
    g.line(px0 - 3, yv(t), px1, yv(t), t === 0 ? c.lineStrong : c.line, t === 0 ? 0.75 : 0.45, t === 0 ? undefined : [1.5, 2.5]);
    g.text(px0 - 6, yv(t) + 2.6, compactMoney(t), 'body', 6.8, c.ink3, { anchor: 'end' });
  }
  const bw = Math.min(slot * 0.56, 30);
  slots.forEach((s, i) => {
    const color = over(s) ? col.over ?? c.over : col.bar;
    if (s.bar === null) {
      g.text(xc(i), yv(0) - 4, 'No data', 'body', 6.2, c.ink3, { anchor: 'middle' });
    } else if (s.bar > 0) {
      barMark(g, st.bar, xc(i) - bw / 2, yv(s.bar), bw, yv(0) - yv(s.bar), color, 'up', s.partial ? 0.5 : undefined);
      if (st.labels !== 'none') g.text(xc(i), yv(s.bar) - 3.5, fmt(s.bar), 'semibold', 6.6, c.ink2, { anchor: 'middle', maxWidth: slot });
    } else if (s.bar < 0) {
      barMark(g, st.bar, xc(i) - bw / 2, yv(0), bw, yv(s.bar) - yv(0), color, 'down', s.partial ? 0.5 : undefined);
      if (st.labels !== 'none') g.text(xc(i), yv(s.bar) + 8, fmt(s.bar), 'semibold', 6.6, c.ink2, { anchor: 'middle', maxWidth: slot });
    }
    const [l1, l2] = s.label.split('\n');
    g.text(xc(i), by1 + 9, l1 ?? '', 'body', 6.6, c.ink3, { anchor: 'middle', maxWidth: slot - 2 });
    if (l2) g.text(xc(i), by1 + 17, l2, 'body', 6.2, c.ink3, { anchor: 'middle', maxWidth: slot - 2 });
  });
}

// Ranked horizontal bars -----------------------------------------------------------------------------

export interface RankRow { label: string; value: number; color: string; valueText: string; detail?: string; sub?: string; emphasisSub?: string; partial?: boolean }

/**
 * Ranked bars: label and value on the first line, the bar on the second with its detail (share, quantity) in the
 * value column, so text never overlaps a mark.
 */
export function rankedBars(g: Draw, b: Box, rows: readonly RankRow[], st: ChartStyle, o: { max?: number; rowH?: number; valueW?: number } = {}): number {
  const { c } = g;
  const valueW = o.valueW ?? 64;
  const rowH = o.rowH ?? Math.min(30, b.h / Math.max(1, rows.length));
  const max = o.max ?? Math.max(...rows.map((r) => Math.max(0, r.value)), 1);
  const barW = b.w - valueW - 8;
  const thick = Math.max(4.5, Math.min(11, rowH * 0.28));
  const numFont = g.id.fonts.numeric === 'monoBold' || g.id.fonts.numeric === 'mono' ? 'mono' : 'semibold';
  rows.forEach((r, i) => {
    const y = b.y + i * rowH + Math.max(0, (rowH - 24 - thick) / 2);
    const labelY = y + 9.5;
    const valW = g.width(r.valueText, numFont, 8.4);
    const labelRoom=b.w-valW-10;
    const classRoom=r.emphasisSub?Math.min(labelRoom*.4,g.width(r.emphasisSub,'semibold',8.1)+8):0;
    const lw=g.text(b.x,labelY,r.label,'semibold',8.2,c.ink,{maxWidth:Math.max(12,labelRoom-classRoom-(r.sub&&!classRoom?40:0))});
    let used=lw;
    if(r.emphasisSub)used+=6+g.text(b.x+used+6,labelY,r.emphasisSub,'semibold',8.1,c.ink,{maxWidth:Math.max(0,labelRoom-used-6)});
    if(r.sub&&labelRoom-used-8>12)g.text(b.x+used+6,labelY,r.sub,'body',7.2,c.ink2,{maxWidth:labelRoom-used-8});
    g.text(b.x + b.w, labelY, r.valueText, numFont, 8.4, c.ink, { anchor: 'end' });
    const by = labelY + 4.5;
    g.rect(b.x, by, barW, thick, mixHex(c.surface2, c.paper, 0.2), Math.min(thick / 2, g.id.radius.bar + 1));
    const len = (barW * Math.max(0, r.value)) / max;
    barMark(g, st.bar, b.x, by, len, thick, r.color, 'right', r.partial ? 0.5 : undefined);
    if (r.detail) g.text(b.x + b.w, by + thick / 2 + 2.4, r.detail, 'body', 6.8, c.ink3, { anchor: 'end', maxWidth: valueW });
  });
  return rows.length * rowH;
}

/** Small vertical columns for a handful of groups, with Workloss % and target written under each column. */
export function columns(g: Draw, b: Box, rows: readonly { label: string; value: number; color: string; valueText: string; detail: string }[], st: ChartStyle): void {
  const { c } = g;
  const n = Math.max(1, rows.length), slot = b.w / n;
  const labelH = 28, top = b.y + 12, base = b.y + b.h - labelH;
  const max = Math.max(...rows.map((r) => r.value), 1);
  const bw = Math.min(slot * 0.5, 34);
  g.line(b.x, base, b.x + b.w, base, c.lineStrong, 0.75);
  rows.forEach((r, i) => {
    const cx = b.x + slot * (i + 0.5);
    const h = ((base - top) * Math.max(0, r.value)) / max;
    barMark(g, st.bar, cx - bw / 2, base - h, bw, h, r.color, 'up');
    if (st.labels !== 'none') g.text(cx, base - h - 4, r.valueText, 'semibold', 7.4, c.ink2, { anchor: 'middle', maxWidth: slot - 2 });
    g.text(cx, base + 10, r.label, 'semibold', 7.8, c.ink, { anchor: 'middle', maxWidth: slot - 4 });
    g.text(cx, base + 20, r.detail, 'body', 6.8, c.ink3, { anchor: 'middle', maxWidth: slot - 2 });
  });
}

/** Two-part proportion bar (for example good vs affected quantities). */
export function splitBar(g: Draw, x: number, y: number, w: number, h: number, a: number, b: number, ca: string, cb: string): void {
  const total = a + b;
  g.rect(x, y, w, h, mixHex(g.c.surface2, g.c.paper, 0.2), h / 2);
  if (total <= 0) return;
  const wa = (w * a) / total;
  g.clip(rectPath(x, y, w, h, h / 2), (cl) => {
    if (wa > 0) cl.rect(x, y, wa, h, ca);
    if (w - wa > 0) cl.rect(x + wa + (wa > 0 ? 1 : 0), y, Math.max(0, w - wa - (wa > 0 ? 1 : 0)), h, cb);
  });
}

export const ellipse = ellipsePath;
