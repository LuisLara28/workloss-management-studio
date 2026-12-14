import type { Evidence, EvidencePayload, Unit } from '@/services/evidence/model';
import { Draw } from '@/services/reports/presentation/kit';
import type { Measurer } from '@/services/reports/presentation/fonts';
import type { PrintIdentity } from '@/services/reports/presentation/identity';
import { mixHex, type SceneDocument, type ScenePage } from '@/services/reports/presentation/scene';
import { DIMENSION_LABEL, EVAL_CRITERIA, STANDARD_KIND_LABEL, type Cause, type CauseCategory, type Mark, type TbpData } from '@/services/tbp/model';
import type { TbpHeader, WorkItem } from '@/repositories/tbp.repo';
import { date, money, num, pct } from '@/utils/format';

/**
 * A3 storyboard: the investigation told as one problem-solving story, assembled from the TBP workspace and its
 * evidence, drawn to be read at a glance (charts, tables and symbols before text). Two outputs share the sections:
 * - executive: one A3 landscape sheet in four columns, the layout of the plant's TBP A3 (background and steps 1 to 3,
 *   root cause, countermeasures and plan, results and standardization); content that does not fit is cut at a block
 *   or row boundary and reported (never shrunk until unreadable);
 * - detailed: A4 landscape pages, the same sections flowing in two columns with nothing cut.
 */

/** Sections in TBP order. `n` is the printed step; `phase` gives the header colour (problem, analysis, response, result). */
export const A3_SECTIONS = [
  { key: 'background', n: '', title: 'Background', column: 1, step: 1, phase: 'context' },
  { key: 'clarify', n: '1', title: 'Clarify the problem', column: 1, step: 1, phase: 'problem' },
  { key: 'breakdown', n: '2', title: 'Break down the problem', column: 1, step: 2, phase: 'problem' },
  { key: 'target', n: '3', title: 'Set the target', column: 1, step: 3, phase: 'problem' },
  { key: 'analysis', n: '4', title: 'Root cause analysis', column: 2, step: 4, phase: 'analysis' },
  { key: 'countermeasures', n: '5', title: 'Develop countermeasures', column: 3, step: 5, phase: 'response' },
  { key: 'plan', n: '6', title: 'Implement countermeasures', column: 3, step: 6, phase: 'response' },
  { key: 'results', n: '7', title: 'Monitor results', column: 4, step: 7, phase: 'result' },
  { key: 'standardization', n: '8', title: 'Standardize', column: 4, step: 8, phase: 'result' },
] as const;
export type A3Key = (typeof A3_SECTIONS)[number]['key'];
export type A3Column = 1 | 2 | 3 | 4;
export const A3_KEYS = A3_SECTIONS.map((s) => s.key) as A3Key[];
/** Section names of earlier storyboards and where their content lives now, so a saved order still reads. */
const LEGACY_KEY: Record<string, A3Key> = { current: 'clarify', statement: 'clarify', rootCause: 'analysis', hypotheses: 'analysis', lessons: 'standardization' };

export interface A3Input {
  header: TbpHeader;
  doc: TbpData;
  causes: Cause[];
  categories: CauseCategory[];
  work: WorkItem[];
  evidence: Evidence[];
  today: string;
}
export interface A3Overflow { section: A3Key; title: string; message: string }
export interface A3Result { scene: SceneDocument; overflow: A3Overflow[] }

/** Order of sections: the saved order first (earlier section names mapped, unknown ones dropped), then the rest. */
export function sectionOrder(doc: TbpData): A3Key[] {
  const saved = doc.a3.order.map((k) => LEGACY_KEY[k] ?? k).filter((k): k is A3Key => (A3_KEYS as string[]).includes(k));
  return [...new Set([...saved, ...A3_KEYS])];
}
export const sectionColumn = (doc: TbpData, k: A3Key): A3Column =>
  ((doc.a3.grid === 4 ? doc.a3.columns[k] : undefined) ?? A3_SECTIONS.find((s) => s.key === k)!.column) as A3Column;
export const sectionLabel = (k: A3Key): string => A3_SECTIONS.find((s) => s.key === k)!.n;

/**
 * Charts a section can show: the trend that started it all (background), the split by category (breakdown) and the
 * result over time. Each slot is the chosen snapshot, else the newest chart captured for its step.
 */
export const EVIDENCE_SLOTS: Partial<Record<A3Key, readonly { slot: string; label: string; step: number; time: boolean }[]>> = {
  background: [{ slot: 'current', label: 'Trend', step: 1, time: true }],
  breakdown: [{ slot: 'breakdown', label: 'Breakdown', step: 2, time: false }],
  results: [{ slot: 'results', label: 'Result', step: 7, time: true }],
};
export function slotEvidence(input: A3Input, slot: { slot: string; step: number; time: boolean }): Evidence[] {
  const chosen = input.doc.a3.evidence[slot.slot];
  if (chosen) return chosen.map((id) => input.evidence.find((e) => e.id === id)).filter((e): e is Evidence => Boolean(e));
  const list = input.evidence.filter((x) => x.tbpStep === slot.step && x.payload.type === 'chart').sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  const e = list.find((x) => x.payload.type === 'chart' && (x.payload.axis === 'time') === slot.time) ?? list[0];
  return e ? [e] : [];
}
export function sectionEvidence(input: A3Input, k: A3Key): Evidence[] {
  const seen = new Set<number>();
  return (EVIDENCE_SLOTS[k] ?? []).flatMap((s) => slotEvidence(input, s)).filter((e) => !seen.has(e.id) && Boolean(seen.add(e.id)));
}

// Blocks -----------------------------------------------------------------------------------------

interface Block {
  h: number;
  draw(g: Draw, x: number, y: number): void;
  /** Splits so the first part fits in `avail` points; null when nothing useful fits. */
  split?(avail: number): [Block, Block] | null;
}

const BODY = 8.8;
const GAP = 6;

function textBlock(g: Draw, w: number, text: string, o: { label?: string; font?: 'body' | 'semibold' | 'bold'; size?: number; color?: string } = {}): Block | null {
  const t = (text ?? '').trim();
  if (!t) return null;
  const size = o.size ?? BODY;
  const lh = size * 1.38;
  const labelH = o.label ? 11 : 0;
  const lines = t.split(/\n+/).flatMap((p) => g.lines(p, w, o.font ?? 'body', size));
  const make = (ls: string[], withLabel: boolean): Block => ({
    h: (withLabel ? labelH : 0) + ls.length * lh + GAP,
    draw: (d, x, y) => {
      if (withLabel && o.label) d.text(x, y + 8, o.label, 'semibold', 7.6, d.id.c.ink3);
      ls.forEach((l, i) => d.text(x, y + (withLabel ? labelH : 0) + size + i * lh - 1.5, l, o.font ?? 'body', size, o.color ?? d.id.c.ink));
    },
    split: (avail) => {
      const n = Math.floor((avail - (withLabel ? labelH : 0) - GAP) / lh);
      if (n < 2 || n >= ls.length) return null;
      return [make(ls.slice(0, n), withLabel), make(ls.slice(n), false)];
    },
  });
  return make(lines, true);
}

function kpiBlock(items: { label: string; value: string; note?: string }[], w: number): Block | null {
  const list = items.filter((i) => i.value);
  if (!list.length) return null;
  const n = Math.min(4, list.length);
  const cw = (w - (n - 1) * 6) / n;
  return {
    h: 40 + GAP,
    draw: (g, x, y) => list.slice(0, 4).forEach((it, i) => {
      const cx = x + i * (cw + 6);
      g.rect(cx, y, cw, 38, g.id.c.surface2, Math.min(6, g.id.radius.card));
      g.text(cx + 8, y + 12, it.label, 'semibold', 7.4, g.id.c.ink3, { maxWidth: cw - 16 });
      g.text(cx + 8, y + 28, it.value, g.id.fonts.numeric, 13, g.id.c.ink, { maxWidth: cw - 16 });
      if (it.note) g.text(cx + cw - 8, y + 12, it.note, 'body', 7, g.id.c.ink3, { anchor: 'end', maxWidth: cw * 0.4 });
    }),
  };
}

function fmt(v: number | null | undefined, unit: Unit): string {
  if (v == null) return '—';
  if (unit === 'money') return money(v, { compact: Math.abs(v) >= 10000 });
  if (unit === 'pct') return pct(v, 1);
  if (unit === 'hours') return `${num(v, v < 10 ? 1 : 0)} h`;
  return num(v, Number.isInteger(v) ? 0 : 2);
}

/** A captured chart drawn again from its stored data: bars of the first bar series, lines on a right scale. */
function chartBlock(e: Evidence, w: number, h = 118): Block | null {
  const p: EvidencePayload = e.payload;
  if (p.type !== 'chart' || !p.categories.length) return null;
  return {
    h: h + 24 + GAP,
    draw: (g, x, y) => {
      const c = g.id.c;
      g.text(x, y + 8, e.title, 'semibold', 7.8, c.ink2, { maxWidth: w - 90 });
      g.text(x + w, y + 8, `captured ${date(e.capturedAt.slice(0, 10))}`, 'body', 7, c.ink3, { anchor: 'end' });
      const top = y + 16, ph = h - 18, left = x + 34, pw = w - 34 - (p.series.some((s) => s.axis === 'right') ? 30 : 4);
      const bars = p.series.find((s) => s.kind === 'bar');
      const lines = p.series.filter((s) => s.kind === 'line');
      const n = p.categories.length;
      const step = pw / n;
      const range = (vals: (number | null)[]) => { const v = vals.filter((x): x is number => x != null); return { lo: Math.min(0, ...v), hi: Math.max(1e-9, ...v) }; };
      g.line(left, top + ph, left + pw, top + ph, c.lineStrong, 0.6);
      if (bars) {
        const r = range(bars.values);
        const yv = (v: number) => top + ph - ((v - r.lo) / (r.hi - r.lo)) * ph;
        g.text(left - 4, top + 4, fmt(r.hi, bars.unit), 'body', 6.6, c.ink3, { anchor: 'end' });
        bars.values.forEach((v, i) => { if (v == null) return; const bw = Math.min(18, step * 0.66); const y0 = yv(Math.max(0, v)), y1 = yv(Math.min(0, v)); g.rect(left + i * step + (step - bw) / 2, y0, bw, Math.max(0.5, y1 - y0), v < 0 ? c.good : c.workloss, Math.min(2, g.id.radius.bar), undefined, 0.85); });
      }
      lines.forEach((s, j) => {
        const r = range([...s.values, ...(p.reference && p.reference.unit === s.unit ? [p.reference.value] : [])]);
        const yv = (v: number) => top + ph - ((v - r.lo) / (r.hi - r.lo)) * ph;
        const color = [c.rate, c.cat[2] ?? c.accent, c.cat[3] ?? c.ink2, c.cat[4] ?? c.ink3][j] ?? c.ink2;
        let prev: [number, number] | null = null;
        s.values.forEach((v, i) => {
          if (v == null) { prev = null; return; }
          const pt: [number, number] = [left + i * step + step / 2, yv(v)];
          if (prev) g.line(prev[0], prev[1], pt[0], pt[1], color, 1.4);
          g.circle(pt[0], pt[1], 1.6, color);
          prev = pt;
        });
        if (j === 0) g.text(left + pw + 4, top + 4, fmt(r.hi, s.unit), 'body', 6.6, c.ink3);
        if (j === 0 && p.reference && p.reference.unit === s.unit) { const ry = yv(p.reference.value); g.line(left, ry, left + pw, ry, c.ink3, 0.7, [3, 2]); g.text(left + pw - 2, ry - 2, p.reference.label, 'body', 6.6, c.ink3, { anchor: 'end' }); }
      });
      const every = Math.max(1, Math.ceil(n / 8));
      p.categories.forEach((cat, i) => { if (i % every) return; g.text(left + i * step + step / 2, top + ph + 9, p.axis === 'time' ? cat.slice(5) : cat, 'body', 6.6, c.ink3, { anchor: 'middle', maxWidth: step * every - 2 }); });
      let lx = x;
      p.series.forEach((s) => { const col = s.kind === 'bar' ? c.workloss : [c.rate, c.cat[2] ?? c.accent, c.cat[3] ?? c.ink2, c.cat[4] ?? c.ink3][p.series.filter((t) => t.kind === 'line').indexOf(s)] ?? c.ink2; g.rect(lx, y + h + 12, 8, 4, col); g.text(lx + 11, y + h + 16, s.name, 'body', 6.8, c.ink2); lx += 16 + g.width(s.name, 'body', 6.8) + 8; });
    },
  };
}

function fishboneBlock(causes: Cause[], categories: CauseCategory[], problem: string, w: number): Block | null {
  const used = categories.filter((c) => causes.some((x) => x.parentId === null && x.category === c.key && x.kind !== 'question'));
  if (!used.length) return null;
  const H = 128;
  return {
    h: H + GAP,
    draw: (g, x, y) => {
      const c = g.id.c;
      const spineY = y + H / 2, headW = Math.min(120, w * 0.26), spineEnd = x + w - headW - 6;
      g.line(x + 4, spineY, spineEnd, spineY, c.ink2, 1.6);
      g.rect(spineEnd + 4, spineY - 26, headW - 4, 52, c.surface2, 4);
      g.para(spineEnd + 9, spineY - 14, problem, headW - 14, 'semibold', 7.4, c.ink, 9, 4);
      const slots = Math.ceil(used.length / 2), left = x + w * 0.2, gap = (spineEnd - left) / Math.max(1, slots);
      used.forEach((cat, i) => {
        const above = i % 2 === 0, slot = Math.floor(i / 2);
        const bx = left + slot * gap + gap * 0.62, tipY = above ? y + 12 : y + H - 6, tipX = bx - (H / 2 - 12) * 0.45;
        g.line(tipX, tipY, bx, spineY, c.ink3, 0.9);
        g.text(tipX, above ? tipY - 3 : tipY + 4, cat.label, 'semibold', 7.4, c.ink, { anchor: 'middle' });
        const list = causes.filter((x) => x.parentId === null && x.category === cat.key && x.kind !== 'question').slice(0, 3);
        list.forEach((cz, j) => {
          const t = (j + 1) / (list.length + 1), px = tipX + (bx - tipX) * t, py = tipY + (spineY - tipY) * t;
          const col = cz.status === 'verified' ? c.good : cz.status === 'supported' ? c.warn : cz.status === 'rejected' ? c.lineStrong : c.ink3;
          g.circle(px, py, cz.isRoot ? 2.6 : 1.8, col);
          g.text(px - 4, py + 2.5, cz.text, 'body', 6.6, cz.status === 'rejected' ? c.ink3 : c.ink2, { anchor: 'end', maxWidth: gap * 0.78 });
        });
      });
    },
  };
}

/** Short labelled texts in columns (current, desired, gap), so the condition reads in one line of sight. */
function triadBlock(g: Draw, w: number, items: { label: string; text: string | undefined }[]): Block | null {
  const list = items.filter((i) => i.text?.trim());
  if (!list.length) return null;
  const cw = (w - (list.length - 1) * 10) / list.length;
  const ls = list.map((i) => g.lines(i.text!.trim(), cw, 'body', BODY, 4));
  const lh = BODY * 1.38;
  return {
    h: 11 + Math.max(...ls.map((l) => l.length)) * lh + GAP,
    draw: (d, x, y) => list.forEach((it, i) => {
      const cx = x + i * (cw + 10);
      if (i) d.line(cx - 5, y + 2, cx - 5, y + 11 + ls[i]!.length * lh - 2, d.id.c.line, 0.6);
      d.text(cx, y + 8, it.label, 'semibold', 7.6, d.id.c.ink3);
      ls[i]!.forEach((l, j) => d.text(cx, y + 11 + BODY + j * lh - 1.5, l, 'body', BODY, d.id.c.ink));
    }),
  };
}

/** The one sentence the A3 is about, on a tinted band. */
function calloutBlock(g: Draw, w: number, label: string, text: string, tone: 'accent' | 'good' = 'accent'): Block | null {
  const t = text.trim();
  if (!t) return null;
  const ls = g.lines(t, w - 22, 'semibold', 9.8, 5);
  return {
    h: 16 + ls.length * 13.2 + 8 + GAP,
    draw: (d, x, y) => {
      const col = tone === 'good' ? d.id.c.good : d.id.c.accent;
      const h = 16 + ls.length * 13.2 + 8;
      d.rect(x, y, w, h, mixHex(col, d.id.c.paper, 0.88), Math.min(6, d.id.radius.card));
      d.rect(x, y, 3, h, col, [Math.min(6, d.id.radius.card), 0, 0, Math.min(6, d.id.radius.card)]);
      d.text(x + 12, y + 11, label, 'semibold', 7.6, col);
      ls.forEach((l, i) => d.text(x + 12, y + 25 + i * 13.2, l, 'semibold', 9.8, d.id.c.ink));
    },
  };
}

interface GridCol {
  label: string;
  w: number;
  /** Text of the cell (wrapped to two lines) and its muted second line. */
  text?: (r: number) => string;
  sub?: (r: number) => string;
  font?: 'body' | 'semibold';
  /** Draws the cell itself (pills, bars) in a box of width w and height h. */
  render?: (g: Draw, r: number, x: number, y: number, w: number, h: number) => void;
  /** Height the rendered cell needs in row r. */
  minH?: (r: number) => number;
  /** Leave an empty cell empty instead of a dash (a group label shown only on its first row). */
  keepEmpty?: boolean;
  head?: (g: Draw, x: number, y: number, w: number) => void;
}
/** A table whose rows wrap instead of cutting words; splits between rows and repeats its header. */
function gridBlock(g: Draw, cols: GridCol[], n: number, w: number): Block | null {
  if (!n) return null;
  const total = cols.reduce((a, c) => a + c.w, 0);
  const ws = cols.map((c) => (c.w / total) * w);
  const size = 7.8, lh = 10.2;
  const cells = Array.from({ length: n }, (_, r) => cols.map((c, i) => ({
    lines: c.text ? g.lines(c.text(r) || (c.keepEmpty ? '' : '—'), ws[i]! - 8, c.font ?? 'body', size, 2) : [],
    sub: c.sub ? g.lines(c.sub(r), ws[i]! - 8, 'body', 6.9, 1) : [],
  })));
  const rowH = cells.map((row, r) => Math.max(15, ...row.map((c) => c.lines.length * lh + c.sub.length * 9 + 5), ...cols.map((c) => c.minH?.(r) ?? 0)));
  const make = (from: number, to: number): Block => ({
    h: 15 + rowH.slice(from, to).reduce((a, b) => a + b, 0) + GAP,
    draw: (d, x, y) => {
      const c = d.id.c;
      let cx = x;
      cols.forEach((col, i) => { if (col.head) col.head(d, cx, y, ws[i]!); else d.text(cx, y + 9, col.label, 'semibold', 7.2, c.ink3, { maxWidth: ws[i]! - 4 }); cx += ws[i]!; });
      d.line(x, y + 13, x + w, y + 13, c.lineStrong, 0.6);
      let yy = y + 15;
      for (let r = from; r < to; r++) {
        const h = rowH[r]!;
        let px = x;
        cols.forEach((col, i) => {
          const cell = cells[r]![i]!;
          if (col.render) col.render(d, r, px, yy, ws[i]!, h);
          cell.lines.forEach((l, j) => d.text(px, yy + 9.5 + j * lh, l, col.font ?? 'body', size, c.ink));
          cell.sub.forEach((l, j) => d.text(px, yy + 9.5 + cell.lines.length * lh - 1 + j * 9, l, 'body', 6.9, c.ink3));
          px += ws[i]!;
        });
        if (r < to - 1) d.line(x, yy + h - 1, x + w, yy + h - 1, c.line, 0.4);
        yy += h;
      }
    },
    split: (avail) => {
      let room = avail - 15 - GAP, k = from;
      while (k < to && rowH[k]! <= room) room -= rowH[k++]!;
      if (k === from || k >= to) return null;
      return [make(from, k), make(k, to)];
    },
  });
  return make(0, n);
}

/** Standard updates with a check for each one done. */
function checklistBlock(g: Draw, w: number, items: { text: string; done: boolean; note: string }[], label: string): Block | null {
  if (!items.length) return null;
  const ls = items.map((i) => g.lines(i.text, w - 18 - Math.min(110, g.width(i.note, 'body', 7) + 8), 'body', 8, 2));
  return {
    h: 11 + ls.reduce((a, l) => a + l.length * 10.4 + 3, 0) + GAP,
    draw: (d, x, y) => {
      const c = d.id.c;
      d.text(x, y + 8, label, 'semibold', 7.6, c.ink3);
      let yy = y + 11;
      items.forEach((it, i) => {
        if (it.done) d.icon('circle-check', x, yy + 1, 10, c.good, 2.2);
        else d.circle(x + 5, yy + 6, 3.6, undefined, { color: c.ink3, width: 0.8 });
        ls[i]!.forEach((l, j) => d.text(x + 15, yy + 8.6 + j * 10.4, l, 'body', 8, c.ink));
        if (it.note) d.text(x + w, yy + 8.6, it.note, 'body', 7, c.ink3, { anchor: 'end', maxWidth: 110 });
        yy += ls[i]!.length * 10.4 + 3;
      });
    },
  };
}

// Visual blocks of the A3 ----------------------------------------------------------------------------

/** ○ meets the standard / good, △ partly / fair, ✕ deviation / not viable, ? not checked yet: drawn, never colour alone. */
function mark(g: Draw, cx: number, cy: number, m: Mark | 'open' | undefined, r = 4) {
  const c = g.id.c;
  if (m === 'good') g.circle(cx, cy, r, undefined, { color: c.good, width: 1.5 });
  else if (m === 'fair') g.path([['M', cx, cy - r], ['L', cx + r * 1.1, cy + r * 0.85], ['L', cx - r * 1.1, cy + r * 0.85], ['Z']], undefined, { color: c.warn, width: 1.4, join: 'round' });
  else if (m === 'poor') {
    g.line(cx - r * 0.85, cy - r * 0.85, cx + r * 0.85, cy + r * 0.85, c.bad, 1.8, undefined, undefined, 'round');
    g.line(cx - r * 0.85, cy + r * 0.85, cx + r * 0.85, cy - r * 0.85, c.bad, 1.8, undefined, undefined, 'round');
  } else if (m === 'open') g.text(cx, cy + 2.6, '?', 'semibold', 7.6, c.ink3, { anchor: 'middle' });
  else g.text(cx, cy + 2.4, '–', 'body', 7.6, c.ink3, { anchor: 'middle' });
}
function legendBlock(items: { m: Mark | 'open'; label: string }[], w: number): Block {
  return {
    h: 13 + GAP - 2,
    draw: (g, x, y) => {
      let lx = x;
      for (const it of items) {
        if (lx > x + w - 30) break;
        mark(g, lx + 4, y + 6, it.m, 3.2);
        g.text(lx + 11, y + 8.5, it.label, 'body', 6.7, g.id.c.ink3);
        lx += 16 + g.width(it.label, 'body', 6.7);
      }
    },
  };
}

/** Today and the target side by side, with the gap between them: the first picture of a TBP. */
function gapBlock(g: Draw, w: number, now: number, goal: number, unit: string, labels: [string, string], side: { label: string; text: string }[]): Block {
  const cw = Math.min(150, w * 0.52), sw = w - cw - 10;
  const sideLines = side.filter((s) => s.text.trim()).map((s) => ({ label: s.label, lines: g.lines(s.text.trim(), sw, 'body', 7.4, 5) }));
  const sideH = sideLines.reduce((a, s) => a + 10 + s.lines.length * 9.6 + 4, 0);
  const H = Math.max(96, sideH);
  return {
    h: H + GAP,
    draw: (d, x, y) => {
      const c = d.id.c;
      const base = y + 82, top = y + 14, max = Math.max(Math.abs(now), Math.abs(goal), 1e-9) * 1.12;
      const yv = (v: number) => base - (Math.max(0, v) / max) * (base - top);
      const bw = 24, x1 = x + 8, x2 = x1 + bw + 34;
      d.line(x, base, x + cw - 8, base, c.lineStrong, 0.7);
      d.rect(x1, yv(now), bw, Math.max(1, base - yv(now)), c.workloss, [3, 3, 0, 0]);
      d.rect(x2, yv(goal), bw, Math.max(1, base - yv(goal)), mixHex(c.good, c.paper, 0.15), [3, 3, 0, 0]);
      d.text(x1 + bw / 2, yv(now) - 3, `${n2(now)}${unit}`, d.id.fonts.numeric, 8.4, c.ink, { anchor: 'middle' });
      d.text(x2 + bw / 2, yv(goal) - 3, `${n2(goal)}${unit}`, d.id.fonts.numeric, 8.4, c.ink, { anchor: 'middle' });
      d.text(x1 + bw / 2, base + 9, labels[0], 'body', 6.8, c.ink2, { anchor: 'middle', maxWidth: bw + 30 });
      d.text(x2 + bw / 2, base + 9, labels[1], 'body', 6.8, c.ink2, { anchor: 'middle', maxWidth: bw + 30 });
      // Gap arrow between the two tops.
      const ax = x2 + bw + 12, ya = yv(Math.max(now, goal)), yb = yv(Math.min(now, goal));
      if (Math.abs(now - goal) > 1e-9 && yb - ya > 8) {
        d.line(ax, ya + 2, ax, yb - 2, c.accent, 1.6);
        d.path([['M', ax - 3.5, ya + 6], ['L', ax, ya], ['L', ax + 3.5, ya + 6], ['Z']], c.accent);
        d.path([['M', ax - 3.5, yb - 6], ['L', ax, yb], ['L', ax + 3.5, yb - 6], ['Z']], c.accent);
        d.text(ax + 6, (ya + yb) / 2 - 1, 'Gap', 'semibold', 7, c.accent);
        d.text(ax + 6, (ya + yb) / 2 + 8, `${n2(Math.abs(now - goal))}${unit}`, d.id.fonts.numeric, 8, c.accent, { maxWidth: cw - (ax - x) - 6 });
      }
      let sy = y + 2;
      for (const s of sideLines) {
        d.text(x + cw + 10, sy + 8, s.label, 'semibold', 7.2, c.accent);
        s.lines.forEach((l, i) => d.text(x + cw + 10, sy + 18 + i * 9.6, l, 'body', 7.4, c.ink));
        sy += 10 + s.lines.length * 9.6 + 4;
      }
    },
  };
}

/** From today to the target by its date: two bars and a falling (or rising) dashed path. */
function targetPathBlock(w: number, from: number, to: number, unit: string, due: string | undefined, metric: string): Block {
  const H = 92;
  return {
    h: H + GAP,
    draw: (d, x, y) => {
      const c = d.id.c;
      const cw = Math.min(w, 220);
      const base = y + 76, top = y + 12, max = Math.max(Math.abs(from), Math.abs(to), 1e-9) * 1.15;
      const yv = (v: number) => base - (Math.max(0, v) / max) * (base - top);
      const bw = 26, x1 = x + 10, x2 = x + cw - bw - 10;
      d.line(x, base, x + cw, base, c.lineStrong, 0.7);
      d.rect(x1, yv(from), bw, base - yv(from), c.workloss, [3, 3, 0, 0]);
      d.rect(x2, yv(to), bw, Math.max(1, base - yv(to)), undefined, [3, 3, 0, 0], { color: c.good, width: 1.4, dash: [3, 2] });
      d.line(x1 + bw, yv(from), x2, yv(to), c.accent, 1.3, [4, 3]);
      d.path([['M', x2 - 6, yv(to) - (from > to ? 5 : -5)], ['L', x2, yv(to)], ['L', x2 - 7, yv(to) + (from > to ? 1 : -1)], ['Z']], c.accent);
      d.text(x1 + bw / 2, yv(from) - 3, `${n2(from)}${unit}`, d.id.fonts.numeric, 8.4, c.ink, { anchor: 'middle' });
      d.text(x2 + bw / 2, yv(to) - 3, `${n2(to)}${unit}`, d.id.fonts.numeric, 8.4, c.good, { anchor: 'middle' });
      d.text(x1 + bw / 2, base + 9, 'Now', 'body', 6.8, c.ink2, { anchor: 'middle' });
      d.text(x2 + bw / 2, base + 9, due ? `By ${date(due)}` : 'Target', 'body', 6.8, c.ink2, { anchor: 'middle', maxWidth: 80 });
      if (from) d.text(x + cw / 2, y + 8, `${metric} ${from > to ? '−' : '+'}${pct(Math.abs(to - from) / Math.abs(from), 0)}`, 'semibold', 7.4, c.ink2, { anchor: 'middle', maxWidth: cw });
    },
  };
}

/** The breakdown as a funnel of boxes from the whole problem down to the point of cause. */
function chainBlock(g: Draw, w: number, top: string, levels: { title: string; value: string }[], conclusion: string): Block | null {
  if (!levels.length) return null;
  const bw = Math.min(w, 230), bh = 24, gap = 10;
  const concl = conclusion.trim() ? g.lines(conclusion.trim(), bw - 14, 'semibold', 7.6, 2) : [];
  const n = levels.length + 1;
  return {
    h: n * bh + (n - 1) * gap + (concl.length ? concl.length * 9.6 + 6 : 0) + GAP,
    draw: (d, x, y) => {
      const c = d.id.c;
      const bx = x + (w - bw) / 2;
      const rows = [{ title: top, value: '' }, ...levels];
      rows.forEach((r, i) => {
        const yy = y + i * (bh + gap);
        const last = i === rows.length - 1;
        // Each level narrower than the one above: a funnel toward the point of occurrence.
        const inset = Math.min(i * 10, bw * 0.18);
        d.rect(bx + inset, yy, bw - 2 * inset, bh, last ? mixHex(c.accent, c.paper, 0.85) : c.surface2, 5, last ? { color: c.accent, width: 1.3 } : { color: c.line, width: 0.7 });
        d.text(bx + bw / 2, yy + 10, r.title, last ? 'semibold' : 'body', 7.4, c.ink, { anchor: 'middle', maxWidth: bw - 2 * inset - 10 });
        if (r.value) d.text(bx + bw / 2, yy + 19.5, r.value, d.id.fonts.numeric, 7.2, last ? c.accent : c.ink2, { anchor: 'middle', maxWidth: bw - 2 * inset - 10 });
        if (i < rows.length - 1) {
          const ax = bx + bw / 2, ay = yy + bh;
          d.line(ax, ay + 1, ax, ay + gap - 2, c.ink3, 0.9);
          d.path([['M', ax - 3, ay + gap - 4], ['L', ax, ay + gap - 0.5], ['L', ax + 3, ay + gap - 4], ['Z']], c.ink3);
        }
      });
      const cy = y + n * bh + (n - 1) * gap + 4;
      concl.forEach((l, i) => d.text(bx + bw / 2, cy + 8 + i * 9.6, l, 'semibold', 7.6, c.accent, { anchor: 'middle' }));
    },
  };
}

/** Problem, then each why down to the root cause, as the paper A3 writes it. */
function whyChainBlock(g: Draw, problem: string, chains: Cause[][], w: number): Block | null {
  const rows = [
    ...(problem.trim() ? [{ label: 'Problem', text: problem.trim(), tone: 'problem' as const, gapBefore: false }] : []),
    ...chains.flatMap((ch, ci) => ch.map((z, i) => ({ label: i === ch.length - 1 && z.isRoot ? 'Root cause' : 'Why', text: z.text, tone: (i === ch.length - 1 && z.isRoot ? 'root' : 'why') as 'root' | 'why', gapBefore: ci > 0 && i === 0 }))),
  ];
  if (rows.length < 2) return null;
  const lw = 52, tw = w - lw - 6;
  const ls = rows.map((r) => g.lines(r.text, tw, r.tone === 'why' ? 'body' : 'semibold', 7.6, 3));
  const hs = ls.map((l, i) => l.length * 9.8 + 7 + (rows[i]!.gapBefore ? 6 : 0));
  return {
    h: hs.reduce((a, b) => a + b, 0) + GAP,
    draw: (d, x, y) => {
      const c = d.id.c;
      let yy = y;
      rows.forEach((r, i) => {
        if (r.gapBefore) yy += 6;
        const col = r.tone === 'problem' ? c.bad : r.tone === 'root' ? c.good : c.accent;
        d.text(x + lw - 4, yy + 8.6, `${r.label}:`, 'bold', 7.4, col, { anchor: 'end' });
        ls[i]!.forEach((l, j) => d.text(x + lw + 4, yy + 8.6 + j * 9.8, l, r.tone === 'why' ? 'body' : 'semibold', 7.6, c.ink));
        const h = hs[i]! - (r.gapBefore ? 6 : 0);
        if (i < rows.length - 1) d.line(x, yy + h - 1.5, x + w, yy + h - 1.5, c.line, 0.4, [2, 2]);
        yy += h;
      });
    },
  };
}

interface WeekCol { monday: string; month: string; idx: number }
/** Mondays from `from` to `to` (at most `max`), each with its month and number within the month (W1, W2…). */
function weeks(from: string, to: string, max = 14): WeekCol[] {
  const mon = (d: string) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); };
  const out: WeekCol[] = [];
  const cur = new Date(`${mon(from)}T00:00:00Z`);
  const end = mon(to);
  while (out.length < max) {
    const iso = cur.toISOString().slice(0, 10);
    const month = iso.slice(0, 7);
    const prev = out[out.length - 1];
    out.push({ monday: iso, month, idx: prev && prev.month === month ? prev.idx + 1 : 1 });
    if (iso >= end) break;
    cur.setUTCDate(cur.getUTCDate() + 7);
  }
  return out;
}
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The implementation plan as on paper: activity, responsible, date, and the weeks with a diamond on each due date. */
function ganttBlock(items: WorkItem[], w: number, today: string): Block | null {
  const rows = items.filter((r) => r.dueDate || r.startDate).sort((a, b) => (a.dueDate ?? a.startDate ?? '').localeCompare(b.dueDate ?? b.startDate ?? '')).slice(0, 18);
  if (!rows.length) return null;
  const dates = rows.flatMap((r) => [r.startDate, r.dueDate, r.completionDate].filter((d): d is string => Boolean(d)));
  const lo = [...dates, today].reduce((a, b) => (b < a ? b : a)), hi = [...dates].reduce((a, b) => (b > a ? b : a));
  const wk = weeks(lo, hi > today ? hi : today);
  const nw = w >= 420 ? 0.46 : 0.5, numW = 12, respW = Math.min(46, w * 0.15), dateW = 30;
  const actW = w * nw - numW;
  const gridX = numW + actW + respW + dateW, gridW = w - gridX;
  const cellW = gridW / wk.length;
  const rowH = 14, headH = 22;
  const idx = (d: string) => { let k = wk.findIndex((x, i) => d >= x.monday && (i === wk.length - 1 || d < wk[i + 1]!.monday)); if (k < 0) k = d < wk[0]!.monday ? 0 : wk.length - 1; return k; };
  const make = (from: number, to: number): Block => ({
    h: headH + (to - from) * rowH + GAP,
    draw: (d, x, y) => {
      const c = d.id.c;
      // Header: months over their weeks, then W1…W5.
      let mx = 0;
      while (mx < wk.length) {
        let me = mx;
        while (me + 1 < wk.length && wk[me + 1]!.month === wk[mx]!.month) me++;
        const sx = x + gridX + mx * cellW, ex = x + gridX + (me + 1) * cellW;
        d.text((sx + ex) / 2, y + 8, MONTH[Number(wk[mx]!.month.slice(5)) - 1]!, 'semibold', 6.9, c.ink2, { anchor: 'middle', maxWidth: ex - sx });
        if (mx) d.line(sx, y + 1, sx, y + headH + (to - from) * rowH, c.line, 0.5);
        mx = me + 1;
      }
      wk.forEach((k, i) => d.text(x + gridX + i * cellW + cellW / 2, y + 18, `W${k.idx}`, 'body', 6.6, c.ink3, { anchor: 'middle', maxWidth: cellW }));
      d.text(x, y + 18, '#', 'semibold', 6.8, c.ink3);
      d.text(x + numW, y + 18, 'Activity', 'semibold', 6.8, c.ink3);
      d.text(x + numW + actW, y + 18, 'Resp.', 'semibold', 6.8, c.ink3);
      d.text(x + numW + actW + respW, y + 18, 'Date', 'semibold', 6.8, c.ink3);
      d.line(x, y + headH - 1, x + w, y + headH - 1, c.lineStrong, 0.6);
      const ti = idx(today);
      const tx = x + gridX + ti * cellW + ((Date.parse(today) - Date.parse(wk[ti]!.monday)) / (7 * 86400000)) * cellW;
      for (let r = from; r < to; r++) {
        const it = rows[r]!, yy = y + headH + (r - from) * rowH;
        if ((r - from) % 2) d.rect(x, yy, w, rowH, mixHex(c.surface2, c.paper, 0.4), 0);
        const done = it.status === 'completed';
        const late = !done && it.status !== 'cancelled' && it.dueDate != null && it.dueDate < today;
        d.text(x, yy + 9.8, String(r + 1), 'body', 6.9, c.ink3);
        d.text(x + numW, yy + 9.8, it.title, 'body', 6.9, c.ink, { maxWidth: actW - 4 });
        d.text(x + numW + actW, yy + 9.8, (it.ownerName ?? '—').split(' ').slice(0, 2).join(' '), 'body', 6.6, c.ink2, { maxWidth: respW - 3 });
        d.text(x + numW + actW + respW, yy + 9.8, it.dueDate ? `${Number(it.dueDate.slice(8))}-${MONTH[Number(it.dueDate.slice(5, 7)) - 1]!.toLowerCase()}` : '—', 'body', 6.6, late ? c.bad : c.ink2, { maxWidth: dateW - 2 });
        const s = it.startDate ?? it.dueDate!, e = it.dueDate ?? s;
        const si = idx(s), ei = idx(e);
        const col = done ? c.good : late ? c.bad : c.accent;
        if (ei > si) d.rect(x + gridX + si * cellW + 2, yy + 5.5, (ei - si) * cellW, 3, col, 1.5, undefined, 0.35);
        // Diamond on the due date: filled when done, open while pending.
        const cx = x + gridX + ei * cellW + cellW / 2, cy = yy + rowH / 2;
        const dm: Parameters<Draw['path']>[0] = [['M', cx, cy - 4.2], ['L', cx + 4.2, cy], ['L', cx, cy + 4.2], ['L', cx - 4.2, cy], ['Z']];
        if (done) d.path(dm, col); else d.path(dm, c.paper, { color: col, width: 1.2 });
      }
      d.line(tx, y + headH, tx, y + headH + (to - from) * rowH, c.bad, 0.7, [2, 2]);
    },
    split: (avail) => {
      const n = Math.floor((avail - headH - GAP) / rowH);
      if (n < 1 || from + n >= to) return null;
      return [make(from, from + n), make(from + n, to)];
    },
  });
  return make(0, rows.length);
}

/** Before, target and after as bars: the result in one look. */
function resultBarsBlock(w: number, before: number | null | undefined, target: number | null | undefined, after: number | null | undefined, unit: string, decrease: boolean): Block | null {
  const items = [
    ...(before != null ? [{ label: 'Before', v: before, kind: 'before' as const }] : []),
    ...(target != null ? [{ label: 'Target', v: target, kind: 'target' as const }] : []),
    ...(after != null ? [{ label: 'After', v: after, kind: 'after' as const }] : []),
  ];
  if (items.length < 2) return null;
  const H = target != null && after != null ? 100 : 86;
  return {
    h: H + GAP,
    draw: (d, x, y) => {
      const c = d.id.c;
      const base = y + 72, top = y + 12, max = Math.max(...items.map((i) => Math.abs(i.v)), 1e-9) * 1.15;
      const yv = (v: number) => base - (Math.max(0, v) / max) * (base - top);
      const slot = Math.min(70, w / items.length), bw = Math.min(28, slot * 0.5);
      const met = after != null && target != null && (decrease ? after <= target : after >= target);
      d.line(x, base, x + slot * items.length, base, c.lineStrong, 0.7);
      items.forEach((it, i) => {
        const bx = x + i * slot + (slot - bw) / 2;
        const col = it.kind === 'before' ? c.workloss : it.kind === 'after' ? (met ? c.good : c.warn) : c.good;
        if (it.kind === 'target') d.rect(bx, yv(it.v), bw, Math.max(1, base - yv(it.v)), undefined, [3, 3, 0, 0], { color: col, width: 1.4, dash: [3, 2] });
        else d.rect(bx, yv(it.v), bw, Math.max(1, base - yv(it.v)), col, [3, 3, 0, 0]);
        d.text(bx + bw / 2, yv(it.v) - 3, `${n2(it.v)}${unit}`, d.id.fonts.numeric, 8.2, it.kind === 'after' ? col : c.ink, { anchor: 'middle' });
        d.text(bx + bw / 2, base + 9, it.label, 'body', 6.8, c.ink2, { anchor: 'middle' });
      });
      if (after != null && target != null) {
        mark(d, x + 5, y + H - 3, met ? 'good' : 'fair', 4);
        d.text(x + 13, y + H, met ? 'Target met' : 'Not yet at target', 'semibold', 7.6, met ? c.good : c.warn, { maxWidth: w - 14 });
      }
    },
  };
}

// Sections ---------------------------------------------------------------------------------------

const n2 = (v: number) => num(v, Number.isInteger(v) ? 0 : Math.abs(v) < 10 ? 2 : 1);
const present = (b: (Block | null)[]): Block[] => b.filter((x): x is Block => Boolean(x));
const JUDGE: Record<Cause['status'], Mark | 'open'> = { rejected: 'good', supported: 'fair', verified: 'poor', suspected: 'open' };
/** A column of drawn marks, its header centred over them. */
const markCol = (label: string, w: number, m: (r: number) => Mark | 'open' | undefined): GridCol => ({
  label, w, minH: () => 16,
  head: (d, x, y, cw) => d.text(x + cw / 2, y + 9, label, 'semibold', 7, d.id.c.ink3, { anchor: 'middle', maxWidth: cw }),
  render: (d, r, x, y, cw) => mark(d, x + cw / 2, y + 7.5, m(r)),
});

function sectionBlocks(g: Draw, k: A3Key, w: number, input: A3Input): Block[] {
  const { doc, causes, categories, work, today } = input;
  const c = doc.clarify, t = doc.target, e = doc.evaluate, s = doc.standardize;
  const unit = t.unit ? (t.unit.trim() === '%' ? ' %' : ` ${t.unit.trim()}`) : '';
  const evidence = sectionEvidence(input, k);
  const charts = (h: number): (Block | null)[] => evidence.map((x) => chartBlock(x, w, h));
  const short = (v: string | undefined, n: number) => { const t = (v ?? '').trim().split(/\n+/).join(' '); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
  switch (k) {
    case 'background':
      return present([...charts(78), textBlock(g, w, c.background ?? '', { size: 7.8 })]);
    case 'clarify': {
      const statement = c.statement || input.header.problemDescription || '';
      const side = [{ label: 'Why it matters', text: short(c.whyItMatters || c.impact, 180) }, { label: 'Today', text: short(c.current, 120) }];
      return present([
        t.baseline != null && t.target != null
          ? gapBlock(g, w, t.baseline, t.target, unit, ['Today', 'Target'], side)
          : triadBlock(g, w, [{ label: 'Today', text: c.current }, { label: 'Should be', text: c.desired }]),
        calloutBlock(g, w, 'Problem statement', statement),
      ]);
    }
    case 'breakdown': {
      const levels = doc.breakdown.levels;
      const scope = [input.header.programCode, input.header.machineCode].filter(Boolean).join(' · ') || 'Whole plant';
      return present([
        chainBlock(g, w, `${t.metric?.trim() || 'Net Workloss'} · ${scope}`, levels.map((l) => ({ title: `${DIMENSION_LABEL[l.dimension]}: ${l.label}`, value: [l.value != null ? money(l.value, { compact: Math.abs(l.value) >= 10000 }) : '', l.share != null ? `${pct(l.share, 0)} of the level above` : ''].filter(Boolean).join(' · ') })), doc.breakdown.conclusion ?? ''),
        ...charts(70),
        !levels.length ? textBlock(g, w, 'Not broken down yet (step 2).', { color: g.id.c.ink3 }) : null,
      ]);
    }
    case 'target': {
      const metric = t.metric?.trim() || 'Result';
      const line = t.target != null ? `${metric}: ${t.baseline != null ? `from ${n2(t.baseline)}${unit} ` : ''}to ${n2(t.target)}${unit}${t.due ? ` by ${date(t.due)}` : ''}.` : '';
      return present([
        t.baseline != null && t.target != null ? targetPathBlock(w, t.baseline, t.target, unit, t.due, metric) : null,
        line ? calloutBlock(g, w, 'Objective', line) : textBlock(g, w, 'No measurable target yet (step 3).', { color: g.id.c.ink3 }),
        textBlock(g, w, short(t.justification, 160), { label: 'Why this target', size: 7.6 }),
      ]);
    }
    case 'analysis': {
      const catLabel = new Map(categories.map((x) => [x.key, x.label]));
      const catOrder = new Map(categories.map((x, i) => [x.key, i]));
      const list = causes.filter((x) => x.kind !== 'question').sort((a, b) => (catOrder.get(a.category ?? '') ?? 99) - (catOrder.get(b.category ?? '') ?? 99) || a.sortOrder - b.sortOrder).slice(0, 18);
      const roots = causes.filter((x) => x.isRoot);
      const chains = roots.map((r) => { const ch: Cause[] = []; let cur: Cause | undefined = r; const seen = new Set<number>(); while (cur && !seen.has(cur.id)) { seen.add(cur.id); ch.unshift(cur); cur = cur.parentId == null ? undefined : causes.find((z) => z.id === cur!.parentId); } return ch; });
      if (!causes.length && input.header.legacy.rootCause) return present([textBlock(g, w, input.header.legacy.rootCause, { label: 'Root cause (recorded before the TBP steps)' })]);
      const first = (r: number) => r === 0 || list[r - 1]!.category !== list[r]!.category;
      return present([
        w >= 340 ? fishboneBlock(causes, categories, c.statement || doc.breakdown.conclusion || input.header.title, w) : null,
        gridBlock(g, [
          { label: 'Element', w: 1.25, text: (r) => (first(r) ? (catLabel.get(list[r]!.category ?? '') ?? 'Other') : ''), font: 'semibold', keepEmpty: true },
          { label: 'Checked', w: 2.6, text: (r) => list[r]!.text, sub: (r) => list[r]!.testMethod ?? '' },
          { label: 'Finding', w: 2.4, text: (r) => list[r]!.testResult ?? (list[r]!.status === 'suspected' ? 'Not checked yet' : '—') },
          markCol('Judg.', 0.8, (r) => JUDGE[list[r]!.status]),
        ], list.length, w),
        list.length ? legendBlock([{ m: 'good', label: 'Meets standard' }, { m: 'fair', label: 'Partly' }, { m: 'poor', label: 'Deviation' }, { m: 'open', label: 'Not checked' }], w) : null,
        whyChainBlock(g, c.statement || input.header.problemDescription || input.header.title, chains, w),
        !list.length ? textBlock(g, w, 'No causes recorded yet (step 4).', { color: g.id.c.ink3 }) : null,
      ]);
    }
    case 'countermeasures': {
      const list = work.filter((x) => x.kind === 'containment' || x.kind === 'countermeasure').slice(0, 12);
      const L = input.header.legacy;
      if (!list.length) return present([textBlock(g, w, L.corrective ?? L.containment ?? 'No countermeasures yet (step 5).', { color: L.corrective || L.containment ? g.id.c.ink : g.id.c.ink3 })]);
      const ev = (r: number) => doc.evaluation[String(list[r]!.id)] ?? {};
      const crit = (key: (typeof EVAL_CRITERIA)[number] | 'judgment'): GridCol => markCol(key === 'productivity' ? 'Prod.' : key === 'judgment' ? 'Judg.' : key[0]!.toUpperCase() + key.slice(1), 0.9, (r) => ev(r)[key]);
      return present([
        gridBlock(g, [
          { label: 'Proposal', w: 2.6, text: (r) => `${String.fromCharCode(65 + r)}. ${list[r]!.title}`, sub: (r) => (list[r]!.kind === 'containment' ? 'Containment' : causes.find((z) => z.id === list[r]!.causeId)?.text ? `Cause: ${causes.find((z) => z.id === list[r]!.causeId)!.text}` : ''), font: 'semibold' },
          ...EVAL_CRITERIA.map((k2) => crit(k2)), crit('judgment'),
        ], list.length, w),
        legendBlock([{ m: 'good', label: 'Good' }, { m: 'fair', label: 'Fair' }, { m: 'poor', label: 'Not viable' }], w),
      ]);
    }
    case 'plan':
      return present([ganttBlock(work.filter((x) => x.kind !== 'containment' || x.dueDate), w, today) ?? textBlock(g, w, 'No dated activities yet (step 6).', { color: g.id.c.ink3 })]);
    case 'results': {
      const b: (Block | null)[] = [
        resultBarsBlock(w, e.beforeValue, t.target, e.afterValue, unit, t.direction !== 'increase'),
        kpiBlock([
          ...(e.observedSavings != null ? [{ label: 'Observed savings', value: money(e.observedSavings, { compact: Math.abs(e.observedSavings) >= 100000 }), note: '/ yr' }] : []),
          ...(e.verifiedSavings != null && e.verifiedBy && e.verifiedDate ? [{ label: 'Verified', value: money(e.verifiedSavings, { compact: Math.abs(e.verifiedSavings) >= 100000 }), note: date(e.verifiedDate) }] : []),
        ], w),
        ...charts(78),
      ];
      if (!e.conclusion && input.header.legacy.validation) b.push(textBlock(g, w, short(input.header.legacy.validation, 220), { label: 'Validation', size: 7.6 }));
      b.push(textBlock(g, w, short(e.conclusion, 220), { label: 'What changed', font: 'semibold', size: 7.8 }));
      if (!b.some(Boolean)) b.push(textBlock(g, w, 'No result recorded yet (step 7).', { color: g.id.c.ink3 }));
      return present(b);
    }
    case 'standardization':
      return present([
        checklistBlock(g, w, s.items.map((i) => ({ text: i.text, done: i.done, note: i.owner || STANDARD_KIND_LABEL[i.kind] })), 'New standard'),
        textBlock(g, w, short(s.replication, 200), { label: 'Share across (yokoten)', size: 7.6 }),
        textBlock(g, w, short(s.lessons, 200), { label: 'Reflection (hansei)', size: 7.6 }),
        calloutBlock(g, w, 'Next challenge', s.nextChallenge ?? '', 'good'),
        s.approvedDate ? textBlock(g, w, `Approved${s.approvedBy ? ` by ${s.approvedBy}` : ''} on ${date(s.approvedDate)}.`, { font: 'semibold', size: 7.6 }) : null,
        !s.items.length && !s.lessons && !s.replication ? textBlock(g, w, 'Nothing standardized yet (step 8).', { color: g.id.c.ink3 }) : null,
      ]);
  }
}

// Layout -----------------------------------------------------------------------------------------

const HEAD = 24;
const PAD = 9;

/** Header colours by TBP phase, dark enough for white type (4.5:1) in both report modes. */
const PHASE_COLOR = { context: '#55626f', problem: '#a83a5c', analysis: '#3c5fa8', response: '#1b7472', result: '#2c7340' } as const;

function drawSectionFrame(g: Draw, x: number, y: number, w: number, h: number, k: A3Key, cont = false) {
  const c = g.id.c;
  const sec = A3_SECTIONS.find((s) => s.key === k)!;
  const col = PHASE_COLOR[sec.phase];
  const r = Math.min(7, g.id.radius.card);
  g.rect(x, y, w, h, c.paper, r, { color: c.line, width: 0.8 });
  // A coloured header band per phase, as on the paper A3: the eye finds the step before reading it.
  g.rect(x, y, w, HEAD - 3, col, [r, r, 0, 0]);
  let tx = x + PAD;
  if (sec.n) {
    const bw = Math.max(15, g.width(sec.n, 'bold', 8.4) + 9);
    g.rect(tx, y + 4.5, bw, 12, '#ffffff', 6, undefined, 0.92);
    g.text(tx + bw / 2, y + 13.5, sec.n, 'bold', 8.4, col, { anchor: 'middle' });
    tx += bw + 6;
  }
  g.text(tx, y + 14, cont ? `${sec.title} (continued)` : sec.title, 'bold', 9.4, '#ffffff', { maxWidth: x + w - PAD - tx });
}

/** Title band: what the A3 is about on the left, who answers for it and how fresh it is on the right. */
function pageHeader(g: Draw, x: number, y: number, w: number, input: A3Input, big: boolean): number {
  const h = input.header;
  const hh = big ? 58 : 34;
  const ink = g.id.header.ink, sub = g.id.header.subInk;
  g.rect(x, y, w, hh, { kind: 'linear', x1: x, y1: y, x2: x + w, y2: y, stops: g.id.header.stops }, Math.min(10, g.id.radius.card + 2));
  const status = h.status.replace(/_/g, ' ');
  const fields = [
    { label: 'Owner', value: h.ownerName ?? '—' },
    { label: 'Manager', value: input.doc.clarify.manager?.trim() || '—' },
    { label: 'Supervisor', value: input.doc.clarify.supervisor?.trim() || '—' },
    { label: 'Updated', value: date(h.updatedAt ?? input.today) },
    { label: 'Status', value: status[0]!.toUpperCase() + status.slice(1) },
  ];
  if (!big) {
    g.text(x + 14, y + 21, `${h.code}  ${h.title}`, g.id.fonts.display, 12, ink, { maxWidth: w * 0.6 });
    g.text(x + w - 14, y + 21, fields.filter((f) => f.value !== '—' && f.label !== 'Manager' && f.label !== 'Supervisor').map((f) => `${f.label}: ${f.value}`).join('  ·  '), 'semibold', 7.6, ink, { anchor: 'end', maxWidth: w * 0.36 });
    return y + hh + 10;
  }
  const fw = Math.min(92, (w * 0.46) / fields.length);
  const fx = x + w - 14 - fields.length * fw;
  g.text(x + 16, y + 17, h.code, 'semibold', 7.8, sub);
  g.text(x + 16, y + 36, h.title, g.id.fonts.display, 17, ink, { maxWidth: fx - x - 30 });
  const scope = [h.programCode, h.machineCode, h.defectName].filter(Boolean).join(' · ') || 'Whole plant';
  const pieces = [scope, h.financialImpact ? `Impact ${money(h.financialImpact)}` : '', input.doc.clarify.team ? `Team: ${input.doc.clarify.team.replace(/\s*\n\s*/g, ', ')}` : ''].filter(Boolean);
  let px = x + 16;
  for (const [i, p] of pieces.entries()) {
    const room = fx - 20 - px;
    if (room < 40) break;
    if (i) g.circle(px - 7, y + 47.3, 1.1, sub);
    px += Math.min(room, g.width(p, 'body', 7.8)) + 14;
    g.text(px - 14 - Math.min(room, g.width(p, 'body', 7.8)), y + 50, p, 'body', 7.8, sub, { maxWidth: room });
  }
  fields.forEach((f, i) => {
    const cx = fx + i * fw;
    g.line(cx, y + 14, cx, y + hh - 14, sub, 0.5, undefined, 0.5);
    g.text(cx + 8, y + 24, f.label, 'body', 7, sub);
    g.text(cx + 8, y + 38, f.value, 'semibold', 8.6, ink, { maxWidth: fw - 12 });
  });
  return y + hh + 12;
}

function footer(g: Draw, W: number, H: number, margin: number, input: A3Input, page: number, pages: string) {
  g.text(margin, H - margin + 8, `Workloss Management Studio · ${input.header.code} · A3 printed ${date(input.today)}`, 'body', 7, g.id.c.ink3);
  g.text(W - margin, H - margin + 8, pages ? `Page ${page} of ${pages}` : '', 'body', 7, g.id.c.ink3, { anchor: 'end' });
}

export function composeA3(input: A3Input, id: PrintIdentity, m: Measurer, mode: 'executive' | 'detailed'): A3Result {
  return mode === 'executive' ? executive(input, id, m) : detailed(input, id, m);
}

function executive(input: A3Input, id: PrintIdentity, m: Measurer): A3Result {
  const W = 1191, H = 842, margin = 22, gap = 10, cols = 4;
  const g = new Draw(id, m);
  const overflow: A3Overflow[] = [];
  const top = pageHeader(g, margin, margin, W - 2 * margin, input, true);
  const bottom = H - margin - 6;
  const colW = (W - 2 * margin - (cols - 1) * gap) / cols;
  const order = sectionOrder(input.doc).filter((k) => !input.doc.a3.hidden.includes(k));
  for (const col of [1, 2, 3, 4] as const) {
    const x = margin + (col - 1) * (colW + gap);
    let y = top;
    const laid: { k: A3Key; title: string; y: number; h: number; placed: Block[]; cut: number }[] = [];
    for (const k of order.filter((s) => sectionColumn(input.doc, s) === col)) {
      const title = A3_SECTIONS.find((s) => s.key === k)!.title;
      const innerW = colW - 2 * PAD;
      const blocks = sectionBlocks(g, k, innerW, input);
      const content = blocks.length ? blocks : present([textBlock(g, innerW, 'Not written yet.', { color: id.c.ink3 })]);
      const full = HEAD + 4 + content.reduce((a, b) => a + b.h, 0) + PAD - GAP;
      const avail = bottom - y;
      if (avail < HEAD + 30) { overflow.push({ section: k, title, message: 'Not shown: no space left in its column.' }); continue; }
      let placed = content;
      let cut = 0;
      if (full > avail) {
        placed = [];
        let room = avail - HEAD - 4 - PAD - 12;
        for (let bi = 0; bi < content.length; bi++) {
          const b = content[bi]!;
          if (b.h <= room) { placed.push(b); room -= b.h; continue; }
          const sp = b.split?.(room);
          if (sp) { placed.push(sp[0]); cut += 1; }
          cut += content.length - bi - (sp ? 1 : 0);
          break;
        }
        overflow.push({ section: k, title, message: placed.length ? 'Cut to fit the page; the detailed report shows all of it.' : 'Not shown: too long for the space left.' });
        if (!placed.length) continue;
      }
      const h = HEAD + 4 + placed.reduce((a, b) => a + b.h, 0) + PAD - GAP + (cut ? 12 : 0);
      laid.push({ k, title, y, h, placed, cut });
      y += h + 8;
    }
    // The last section of each column runs to the foot of the sheet, so both columns end on one line.
    const last = laid[laid.length - 1];
    if (last) last.h = Math.max(last.h, bottom - last.y);
    for (const s of laid) {
      drawSectionFrame(g, x, s.y, colW, s.h, s.k);
      let yy = s.y + HEAD + 4;
      for (const b of s.placed) { b.draw(g, x + PAD, yy); yy += b.h; }
      if (s.cut) g.text(x + PAD, s.y + s.h - 7, 'Continues in the detailed report.', 'body', 7.2, id.c.ink3);
    }
  }
  footer(g, W, H, margin - 8, input, 1, '');
  const page: ScenePage = { width: W, height: H, label: 'A3', background: id.c.paper, nodes: g.nodes };
  return { scene: { title: `${input.header.code} A3`, pages: [page] }, overflow };
}

function detailed(input: A3Input, id: PrintIdentity, m: Measurer): A3Result {
  const W = 842, H = 595, margin = 26, gap = 14;
  const colW = (W - 2 * margin - gap) / 2;
  const innerW = colW - 2 * PAD - 4;
  const pages: { g: Draw }[] = [];
  let g!: Draw;
  let col = 0;
  let y = 0;
  let top = 0;
  const bottom = H - margin - 10;
  const newPage = () => {
    g = new Draw(id, m);
    pages.push({ g });
    top = pageHeader(g, margin, margin, W - 2 * margin, input, pages.length === 1);
    col = 0;
    y = top;
  };
  const nextColumn = () => { if (col === 0) { col = 1; y = top; } else newPage(); };
  newPage();
  const order = sectionOrder(input.doc).filter((k) => !input.doc.a3.hidden.includes(k));
  order.forEach((k) => {
    let queue = sectionBlocks(g, k, innerW, input);
    if (!queue.length) queue = present([textBlock(g, innerW, 'Not written yet.', { color: id.c.ink3 })]);
    let cont = false;
    while (queue.length) {
      if (bottom - y < HEAD + 40) nextColumn();
      const x = margin + col * (colW + gap);
      const placed: Block[] = [];
      let room = bottom - y - HEAD - 4 - PAD;
      while (queue.length) {
        const b = queue[0]!;
        if (b.h <= room) { placed.push(b); room -= b.h; queue.shift(); continue; }
        const sp = b.split?.(room);
        if (sp) { placed.push(sp[0]); queue[0] = sp[1]; }
        else if (!placed.length && y === top) { placed.push(b); queue.shift(); }
        break;
      }
      if (!placed.length) { nextColumn(); continue; }
      const h = HEAD + 4 + placed.reduce((a, b) => a + b.h, 0) + PAD - GAP;
      drawSectionFrame(g, x, y, colW, h, k, cont);
      let yy = y + HEAD + 6;
      for (const b of placed) { b.draw(g, x + PAD + 4, yy); yy += b.h; }
      y += h + 10;
      cont = true;
      if (queue.length) nextColumn();
    }
  });
  const total = String(pages.length);
  pages.forEach((p, i) => footer(p.g, W, H, margin - 8, input, i + 1, total));
  return { scene: { title: `${input.header.code} investigation report`, pages: pages.map((p, i) => ({ width: W, height: H, label: `Page ${i + 1}`, background: id.c.paper, nodes: p.g.nodes })) }, overflow: [] };
}

