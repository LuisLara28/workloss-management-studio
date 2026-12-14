import type { Evidence, EvidencePayload, Unit } from '@/services/evidence/model';
import { Draw } from '@/services/reports/presentation/kit';
import type { Measurer } from '@/services/reports/presentation/fonts';
import type { PrintIdentity } from '@/services/reports/presentation/identity';
import { mixHex, type SceneDocument, type ScenePage } from '@/services/reports/presentation/scene';
import { DIMENSION_LABEL, STANDARD_KIND_LABEL, type Cause, type CauseCategory, type TbpData } from '@/services/tbp/model';
import type { TbpHeader, WorkItem } from '@/repositories/tbp.repo';
import { date, money, num, pct } from '@/utils/format';

/**
 * A3 storyboard (specification section 20): the investigation told as one problem-solving story, assembled from the
 * TBP workspace and its evidence. Two outputs share the same section blocks:
 * - executive: one A3 landscape page, two columns; content that does not fit is cut at a block or line boundary and
 *   reported as overflow (never shrunk until unreadable);
 * - detailed: A4 landscape pages, the same sections flowing in two columns with nothing cut.
 */

/**
 * The classic A3 (one sheet, read left column then right): 1 to 4 tell the problem, 4-x to 6 the response. `n` is the
 * printed number; it stays fixed when sections are moved, as on a paper A3.
 */
export const A3_SECTIONS = [
  { key: 'background', n: '1', title: 'Background', column: 1, step: 1 },
  { key: 'current', n: '2', title: 'Current state', column: 1, step: 1 },
  { key: 'target', n: '3', title: 'Target', column: 1, step: 3 },
  { key: 'analysis', n: '4', title: 'Analysis', column: 1, step: 4 },
  { key: 'hypotheses', n: '4-x', title: 'Hypotheses and go-see', column: 2, step: 4 },
  { key: 'countermeasures', n: '5', title: 'Countermeasures and plan', column: 2, step: 5 },
  { key: 'results', n: '6', title: 'Result and next challenge', column: 2, step: 7 },
] as const;
export type A3Key = (typeof A3_SECTIONS)[number]['key'];
export const A3_KEYS = A3_SECTIONS.map((s) => s.key) as A3Key[];
/** Sections of the earlier eleven-part storyboard and where their content lives now, so a saved order still reads. */
const LEGACY_KEY: Record<string, A3Key> = { statement: 'current', breakdown: 'current', rootCause: 'analysis', plan: 'countermeasures', standardization: 'results', lessons: 'results' };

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
export const sectionColumn = (doc: TbpData, k: A3Key): 1 | 2 => (doc.a3.columns[k] ?? A3_SECTIONS.find((s) => s.key === k)!.column) as 1 | 2;
export const sectionLabel = (k: A3Key): string => A3_SECTIONS.find((s) => s.key === k)!.n;

/**
 * Charts a section can show. Current state carries two (the trend and the split by category, like the data sheet of
 * a paper A3); the result one. Each slot is the chosen snapshot, else the newest chart captured for its step.
 */
export const EVIDENCE_SLOTS: Partial<Record<A3Key, readonly { slot: string; label: string; step: number; time: boolean }[]>> = {
  current: [{ slot: 'current', label: 'Trend', step: 1, time: true }, { slot: 'breakdown', label: 'Breakdown', step: 2, time: false }],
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

function barsBlock(items: { label: string; value: number; display: string; note?: string }[], w: number): Block | null {
  if (!items.length) return null;
  const max = Math.max(1e-9, ...items.map((i) => Math.abs(i.value)));
  const lw = Math.min(150, w * 0.36), vw = 64;
  return {
    h: items.length * 15 + GAP,
    draw: (g, x, y) => items.forEach((it, i) => {
      const yy = y + i * 15;
      g.text(x, yy + 10, it.label, 'semibold', 8, g.id.c.ink, { maxWidth: lw - 6 });
      g.rect(x + lw, yy + 3, Math.max(1, ((w - lw - vw) * Math.abs(it.value)) / max), 9, i === items.length - 1 ? g.id.c.accent : g.id.c.workloss, Math.min(2, g.id.radius.bar), undefined, 0.8);
      g.text(x + w, yy + 10, it.display, g.id.fonts.numeric, 8, g.id.c.ink2, { anchor: 'end' });
    }),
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

/** Blocks side by side (two charts of the current state); each drawn at `step` points from the previous one. */
function sideBySide(blocks: (Block | null)[], step: number): Block | null {
  const list = present(blocks);
  if (!list.length) return null;
  return { h: Math.max(...list.map((b) => b.h)), draw: (g, x, y) => list.forEach((b, i) => b.draw(g, x + i * step, y)) };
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

/** Status shown as a tinted pill with a dot and a word, never colour alone. */
function pill(g: Draw, x: number, y: number, label: string, color: string, maxWidth: number) {
  const w = Math.min(maxWidth, g.width(label, 'semibold', 6.8) + 15);
  g.rect(x, y, w, 11, mixHex(color, g.id.c.paper, 0.86), 5.5);
  g.circle(x + 5.5, y + 5.5, 1.9, color);
  g.text(x + 10, y + 8, label, 'semibold', 6.8, color, { maxWidth: w - 12 });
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
  head?: (g: Draw, x: number, y: number, w: number) => void;
}
/** A table whose rows wrap instead of cutting words; splits between rows and repeats its header. */
function gridBlock(g: Draw, cols: GridCol[], n: number, w: number): Block | null {
  if (!n) return null;
  const total = cols.reduce((a, c) => a + c.w, 0);
  const ws = cols.map((c) => (c.w / total) * w);
  const size = 7.8, lh = 10.2;
  const cells = Array.from({ length: n }, (_, r) => cols.map((c, i) => ({
    lines: c.text ? g.lines(c.text(r) || '—', ws[i]! - 8, c.font ?? 'body', size, 2) : [],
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

/** The why-why chain from the problem to the root cause, as connected steps. */
function whysBlock(g: Draw, chains: Cause[][], w: number): Block | null {
  const rows = chains.flatMap((ch, ci) => ch.map((z, i) => ({ z, label: i === ch.length - 1 && z.isRoot ? 'Root cause' : `Why ${i + 1}`, first: i === 0, chain: ci, last: i === ch.length - 1 })));
  if (!rows.length) return null;
  const tw = w - 62;
  const ls = rows.map((r) => g.lines(r.z.text, tw, r.last && r.z.isRoot ? 'semibold' : 'body', 8.2, 2));
  const hs = ls.map((l, i) => l.length * 10.8 + 5 + (rows[i]!.first && i ? 6 : 0));
  return {
    h: 12 + hs.reduce((a, b) => a + b, 0) + GAP,
    draw: (d, x, y) => {
      const c = d.id.c;
      d.text(x, y + 8, 'Why, why: from the problem to the root cause', 'semibold', 7.6, c.ink3);
      let yy = y + 12;
      rows.forEach((r, i) => {
        if (r.first && i) yy += 6;
        const root = r.last && r.z.isRoot;
        const col = root ? c.good : c.accent;
        if (!r.last) d.line(x + 4, yy + 7, x + 4, yy + hs[i]! + 4, mixHex(c.accent, c.paper, 0.5), 0.9);
        d.circle(x + 4, yy + 6, root ? 3.2 : 2.3, col);
        d.text(x + 12, yy + 8.6, r.label, 'semibold', 7.2, root ? c.good : c.ink3);
        ls[i]!.forEach((l, j) => d.text(x + 62, yy + 8.6 + j * 10.8, l, root ? 'semibold' : 'body', 8.2, c.ink));
        yy += hs[i]!;
      });
    },
  };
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

// Sections ---------------------------------------------------------------------------------------

const n2 = (v: number) => num(v, Number.isInteger(v) ? 0 : Math.abs(v) < 10 ? 2 : 1);
const present = (b: (Block | null)[]): Block[] => b.filter((x): x is Block => Boolean(x));
const CAUSE_TONE = { verified: 'good', supported: 'warn', suspected: 'ink3', rejected: 'bad' } as const;
const CAUSE_WORD = { verified: 'Confirmed', supported: 'Supported', suspected: 'Open', rejected: 'Ruled out' } as const;
const ACTION_WORD: Record<string, string> = { backlog: 'Backlog', pending: 'Planned', in_progress: 'In progress', blocked: 'Blocked', in_validation: 'Checking', completed: 'Done', cancelled: 'Cancelled' };

function sectionBlocks(g: Draw, k: A3Key, w: number, input: A3Input): Block[] {
  const { doc, causes, categories, work, today } = input;
  const c = doc.clarify, t = doc.target, e = doc.evaluate, s = doc.standardize;
  const unit = t.unit ? ` ${t.unit}` : '';
  const evidence = sectionEvidence(input, k);
  // Two charts sit side by side on the A3 sheet; on narrow pages they stack.
  const charts = (): (Block | null)[] => evidence.length > 1 && w >= 460
    ? [sideBySide(evidence.slice(0, 2).map((x) => chartBlock(x, (w - 14) / 2, 96)), (w - 14) / 2 + 14)]
    : evidence.map((x) => chartBlock(x, w, 92));
  switch (k) {
    case 'background':
      return present([textBlock(g, w, c.background ?? ''), textBlock(g, w, c.whyItMatters ?? '', { label: 'Why it matters' }), textBlock(g, w, c.impact ?? '', { label: 'Impact' })]);
    case 'current': {
      const levels = doc.breakdown.levels;
      return present([
        triadBlock(g, w, [{ label: 'Today', text: c.current }, { label: 'Should be', text: c.desired }, { label: 'Gap', text: c.gap }]),
        ...charts(),
        barsBlock(levels.map((l) => ({ label: `${DIMENSION_LABEL[l.dimension]}: ${l.label}`, value: l.value ?? 0, display: l.value != null ? `${money(l.value, { compact: Math.abs(l.value) >= 10000 })}${l.share != null ? ` · ${pct(l.share, 0)}` : ''}` : '' })), w),
        textBlock(g, w, levels.filter((l) => l.rationale.trim()).map((l) => `${l.label}: ${l.rationale.trim()}`).join('\n'), { label: 'Why these areas' }),
        textBlock(g, w, doc.breakdown.conclusion ?? '', { label: 'Point of cause', font: 'semibold' }),
        calloutBlock(g, w, 'Problem statement', c.statement || input.header.problemDescription || ''),
      ]);
    }
    case 'target': {
      const metric = t.metric?.trim() || 'Result';
      return present([
        t.target != null ? kpiBlock([
          ...(t.baseline != null ? [{ label: `${metric} now`, value: `${n2(t.baseline)}${unit}` }] : []),
          { label: 'Target', value: `${n2(t.target)}${unit}` },
          ...(t.due ? [{ label: 'By', value: date(t.due) }] : []),
        ], w) : textBlock(g, w, 'No measurable target yet. Set one in step 3 of the workspace.', { color: g.id.c.ink3 }),
        textBlock(g, w, t.scope ?? '', { label: 'Scope' }), textBlock(g, w, t.justification ?? '', { label: 'Why this target' }),
      ]);
    }
    case 'analysis': {
      const roots = causes.filter((x) => x.isRoot);
      const chains = roots.map((r) => { const ch: Cause[] = []; let cur: Cause | undefined = r; const seen = new Set<number>(); while (cur && !seen.has(cur.id)) { seen.add(cur.id); ch.unshift(cur); cur = cur.parentId == null ? undefined : causes.find((z) => z.id === cur!.parentId); } return ch; });
      if (!causes.length && input.header.legacy.rootCause) return present([textBlock(g, w, input.header.legacy.rootCause, { label: 'Root cause (recorded before the TBP steps)' })]);
      return present([
        fishboneBlock(causes, categories, c.statement || doc.breakdown.conclusion || input.header.title, w),
        whysBlock(g, chains, w),
        !roots.length && causes.length ? textBlock(g, w, `${causes.length} possible cause${causes.length === 1 ? '' : 's'} on the diagram; no root cause confirmed yet.`, { color: g.id.c.ink2 }) : null,
      ]);
    }
    case 'hypotheses': {
      const order = { verified: 0, supported: 1, suspected: 2, rejected: 3 } as const;
      const list = causes.filter((x) => x.kind !== 'question').sort((a, b) => order[a.status] - order[b.status] || a.sortOrder - b.sortOrder);
      return present([
        gridBlock(g, [
          { label: 'Hypothesis', w: 4, text: (r) => list[r]!.text, sub: (r) => [list[r]!.isRoot ? 'Root cause' : '', list[r]!.hypothesis ?? ''].filter(Boolean).join(': '), font: 'semibold' },
          { label: 'How it was checked (go and see)', w: 4.4, text: (r) => [list[r]!.testMethod, list[r]!.testResult].filter(Boolean).join(' → ') || 'Not checked yet' },
          { label: 'Result', w: 1.7, render: (d, r, x, y, cw) => { const z = list[r]!; pill(d, x, y + 2, CAUSE_WORD[z.status], d.id.c[CAUSE_TONE[z.status]], cw - 4); if (z.verifiedDate) d.text(x, y + 21, date(z.verifiedDate), 'body', 6.6, d.id.c.ink3); }, minH: (r) => (list[r]!.verifiedDate ? 26 : 0) },
        ], list.length, w),
        !list.length ? textBlock(g, w, 'No hypotheses recorded yet. Add causes in step 4 of the workspace.', { color: g.id.c.ink3 }) : null,
      ]);
    }
    case 'countermeasures': {
      const rank = { containment: 0, countermeasure: 1, action: 2, activity: 3, milestone: 4 } as const;
      const cms = work.filter((x) => x.kind === 'containment' || x.kind === 'countermeasure');
      // Investigations from before the TBP steps kept their corrective work as plain actions and text fields.
      const rows = [...(cms.length ? work : work.filter((x) => x.kind !== 'activity' && x.kind !== 'milestone'))]
        .sort((a, b) => rank[a.kind] - rank[b.kind] || (a.startDate ?? a.dueDate ?? '9').localeCompare(b.startDate ?? b.dueDate ?? '9'))
        .slice(0, 16);
      const L = input.header.legacy;
      const dated = rows.flatMap((r) => [r.startDate, r.dueDate, r.baselineStart, r.completionDate].filter((d): d is string => Boolean(d)));
      const lo = [...dated, today].reduce((a, b) => (b < a ? b : a)), hi = [...dated, today].reduce((a, b) => (b > a ? b : a));
      const tx = (d: string) => (Date.parse(d) - Date.parse(lo)) / Math.max(86400000, Date.parse(hi) - Date.parse(lo));
      const sub = (r: WorkItem) => {
        const cause = causes.find((z) => z.id === r.causeId);
        return r.kind === 'containment' ? 'Containment' : cause ? `Root cause: ${cause.text}` : r.kind === 'milestone' ? 'Milestone' : r.kind === 'activity' ? 'Activity' : '';
      };
      return present([
        ...(!cms.length ? [textBlock(g, w, L.containment ?? '', { label: 'Containment' }), textBlock(g, w, L.corrective ?? '', { label: 'Corrective action' }), textBlock(g, w, L.preventive ?? '', { label: 'Preventive action' })] : []),
        gridBlock(g, [
          { label: 'What', w: 4.3, text: (r) => rows[r]!.title, sub: (r) => sub(rows[r]!), font: 'semibold' },
          { label: 'Who', w: 1.4, text: (r) => rows[r]!.ownerName ?? '—' },
          {
            label: 'When', w: 2.7,
            head: (d, x, y, cw) => { d.text(x, y + 9, date(lo), 'body', 6.6, d.id.c.ink3); d.text(x + cw - 6, y + 9, date(hi), 'body', 6.6, d.id.c.ink3, { anchor: 'end' }); },
            minH: (r) => (rows[r]!.startDate ?? rows[r]!.baselineStart ?? rows[r]!.dueDate ? 24 : 0),
            render: (d, r, x, y, cw, h) => {
              const it = rows[r]!, pw = cw - 8, c2 = d.id.c;
              const start = it.startDate ?? it.baselineStart ?? it.dueDate, end = it.dueDate ?? start;
              const late = it.status !== 'completed' && it.status !== 'cancelled' && it.dueDate != null && it.dueDate < today;
              const col = it.status === 'completed' ? c2.good : late ? c2.bad : c2.accent;
              d.rect(x, y + 6, pw, 3, c2.surface2, 1.5);
              const nowX = x + tx(today) * pw;
              d.line(nowX, y + 2, nowX, y + h - 3, c2.bad, 0.6, [1.5, 1.5]);
              if (!start) { d.text(x, y + 9.5, 'No date', 'body', 6.8, c2.ink3); return; }
              const bx = x + tx(start) * pw, bw = Math.max(3, (tx(end!) - tx(start)) * pw);
              if (it.kind === 'milestone') d.path([['M', bx, y + 3], ['L', bx + 4, y + 7.5], ['L', bx, y + 12], ['L', bx - 4, y + 7.5], ['Z']], col);
              else { d.rect(bx, y + 4.5, bw, 6, col, 2, undefined, 0.3); d.rect(bx, y + 4.5, bw * Math.min(1, (it.status === 'completed' ? 100 : it.progress) / 100), 6, col, 2); }
              d.text(x, y + 19.5, end ? `due ${date(end)}` : '', 'body', 6.6, late ? c2.bad : c2.ink3, { maxWidth: pw });
            },
          },
          { label: 'Status', w: 1.6, render: (d, r, x, y, cw) => { const it = rows[r]!; const late = it.status !== 'completed' && it.status !== 'cancelled' && it.dueDate != null && it.dueDate < today; pill(d, x, y + 2, late ? 'Late' : ACTION_WORD[it.status] ?? it.status, it.status === 'completed' ? d.id.c.good : late || it.status === 'blocked' ? d.id.c.bad : it.status === 'cancelled' ? d.id.c.ink3 : d.id.c.accent, cw - 2); } },
        ], rows.length, w),
      ]);
    }
    case 'results': {
      const b: (Block | null)[] = [];
      if (e.beforeValue != null || e.afterValue != null) {
        b.push(barsBlock([
          ...(e.beforeValue != null ? [{ label: 'Before', value: e.beforeValue, display: `${n2(e.beforeValue)}${unit}` }] : []),
          ...(t.target != null ? [{ label: 'Target', value: t.target, display: `${n2(t.target)}${unit}` }] : []),
          ...(e.afterValue != null ? [{ label: 'After', value: e.afterValue, display: `${n2(e.afterValue)}${unit}` }] : []),
        ], w));
      }
      b.push(kpiBlock([
        ...(e.projectedSavings != null ? [{ label: 'Projected savings', value: money(e.projectedSavings), note: '/ year' }] : []),
        ...(e.observedSavings != null ? [{ label: 'Observed savings', value: money(e.observedSavings), note: '/ year' }] : []),
        ...(e.verifiedSavings != null && e.verifiedBy && e.verifiedDate ? [{ label: 'Verified savings', value: money(e.verifiedSavings), note: date(e.verifiedDate) }] : []),
      ], w));
      if (!e.conclusion && input.header.legacy.validation) b.push(textBlock(g, w, input.header.legacy.validation, { label: 'Validation results' }));
      b.push(
        ...charts(),
        textBlock(g, w, e.conclusion ?? '', { label: 'What changed', font: 'semibold' }),
        textBlock(g, w, e.sideEffects ?? '', { label: 'Side effects' }),
        checklistBlock(g, w, s.items.map((i) => ({ text: i.text, done: i.done, note: [STANDARD_KIND_LABEL[i.kind], i.owner].filter(Boolean).join(' · ') })), 'Made standard'),
        textBlock(g, w, s.lessons ?? '', { label: 'Lessons learned' }),
        textBlock(g, w, s.replication ?? '', { label: 'Where else to apply it' }),
        calloutBlock(g, w, 'Next challenge', s.nextChallenge ?? '', 'good'),
        s.approvedDate ? textBlock(g, w, `Approved${s.approvedBy ? ` by ${s.approvedBy}` : ''} on ${date(s.approvedDate)}.`, { font: 'semibold', size: 8 }) : null,
      );
      return present(b);
    }
  }
}

// Layout -----------------------------------------------------------------------------------------

const HEAD = 24;
const PAD = 9;

function drawSectionFrame(g: Draw, x: number, y: number, w: number, h: number, n: string, title: string, cont = false) {
  const c = g.id.c;
  const r = Math.min(8, g.id.radius.card);
  g.rect(x, y, w, h, c.paper, r, { color: c.line, width: 0.8 });
  const bw = Math.max(16, g.width(n, 'bold', 8.4) + 10);
  g.rect(x + PAD, y + 6, bw, 14, c.accent, 7);
  g.text(x + PAD + bw / 2, y + 16, n, 'bold', 8.4, readableInk(c.accent), { anchor: 'middle' });
  g.text(x + PAD + bw + 7, y + 16.5, cont ? `${title} (continued)` : title, 'bold', 10.5, c.ink, { maxWidth: w - 2 * PAD - bw - 7 });
  g.line(x + PAD, y + HEAD, x + w - PAD, y + HEAD, c.line, 0.5);
}

/** White or near-black, whichever reads on the badge colour. */
function readableInk(bg: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(bg);
  if (!m) return '#ffffff';
  const v = parseInt(m[1]!, 16);
  const lin = (u: number) => { const x = u / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin((v >> 16) & 255) + 0.7152 * lin((v >> 8) & 255) + 0.0722 * lin(v & 255);
  return L > 0.42 ? '#14181d' : '#ffffff';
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
  const W = 1191, H = 842, margin = 26, gap = 14;
  const g = new Draw(id, m);
  const overflow: A3Overflow[] = [];
  const top = pageHeader(g, margin, margin, W - 2 * margin, input, true);
  const bottom = H - margin - 6;
  const colW = (W - 2 * margin - gap) / 2;
  const order = sectionOrder(input.doc).filter((k) => !input.doc.a3.hidden.includes(k));
  for (const col of [1, 2] as const) {
    const x = margin + (col - 1) * (colW + gap);
    let y = top;
    const laid: { k: A3Key; title: string; y: number; h: number; placed: Block[]; cut: number }[] = [];
    for (const k of order.filter((s) => sectionColumn(input.doc, s) === col)) {
      const title = A3_SECTIONS.find((s) => s.key === k)!.title;
      const innerW = colW - 2 * PAD - 4;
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
      y += h + 10;
    }
    // The last section of each column runs to the foot of the sheet, so both columns end on one line.
    const last = laid[laid.length - 1];
    if (last) last.h = Math.max(last.h, bottom - last.y);
    for (const s of laid) {
      drawSectionFrame(g, x, s.y, colW, s.h, sectionLabel(s.k), s.title);
      let yy = s.y + HEAD + 6;
      for (const b of s.placed) { b.draw(g, x + PAD + 4, yy); yy += b.h; }
      if (s.cut) g.text(x + PAD + 4, s.y + s.h - 7, 'Continues in the detailed report.', 'body', 7.2, id.c.ink3);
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
    const title = A3_SECTIONS.find((s) => s.key === k)!.title;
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
      drawSectionFrame(g, x, y, colW, h, sectionLabel(k), title, cont);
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

