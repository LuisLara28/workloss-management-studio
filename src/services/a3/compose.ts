import type { Evidence, EvidencePayload, Unit } from '@/services/evidence/model';
import { Draw } from '@/services/reports/presentation/kit';
import type { Measurer } from '@/services/reports/presentation/fonts';
import type { PrintIdentity } from '@/services/reports/presentation/identity';
import type { SceneDocument, ScenePage } from '@/services/reports/presentation/scene';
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

export const A3_SECTIONS = [
  { key: 'background', title: 'Background', column: 1, step: 1 },
  { key: 'current', title: 'Current condition', column: 1, step: 1 },
  { key: 'statement', title: 'Problem statement', column: 1, step: 1 },
  { key: 'breakdown', title: 'Problem breakdown', column: 1, step: 2 },
  { key: 'target', title: 'Target', column: 1, step: 3 },
  { key: 'rootCause', title: 'Root cause analysis', column: 2, step: 4 },
  { key: 'countermeasures', title: 'Countermeasures', column: 2, step: 5 },
  { key: 'plan', title: 'Implementation plan', column: 2, step: 6 },
  { key: 'results', title: 'Results', column: 2, step: 7 },
  { key: 'standardization', title: 'Standardization', column: 2, step: 8 },
  { key: 'lessons', title: 'Lessons learned', column: 2, step: 8 },
] as const;
export type A3Key = (typeof A3_SECTIONS)[number]['key'];
export const A3_KEYS = A3_SECTIONS.map((s) => s.key) as A3Key[];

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

/** Order of sections: the saved order first (unknown keys dropped), then any section not yet placed. */
export function sectionOrder(doc: TbpData): A3Key[] {
  const saved = doc.a3.order.filter((k): k is A3Key => (A3_KEYS as string[]).includes(k));
  return [...new Set([...saved, ...A3_KEYS])];
}
export const sectionColumn = (doc: TbpData, k: A3Key): 1 | 2 => (doc.a3.columns[k] ?? A3_SECTIONS.find((s) => s.key === k)!.column) as 1 | 2;

/** Evidence shown in a section: the chosen snapshots, else the newest chart captured for the section's step. */
export function sectionEvidence(input: A3Input, k: A3Key): Evidence[] {
  const chosen = input.doc.a3.evidence[k];
  if (chosen) return chosen.map((id) => input.evidence.find((e) => e.id === id)).filter((e): e is Evidence => Boolean(e));
  const step = A3_SECTIONS.find((s) => s.key === k)!.step;
  if (k !== 'current' && k !== 'breakdown' && k !== 'results') return [];
  // Current condition and results read best as a trend over time; the breakdown as a split by category.
  const wantTime = k !== 'breakdown';
  const list = input.evidence.filter((x) => x.tbpStep === step && x.payload.type === 'chart').sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  const e = list.find((x) => x.payload.type === 'chart' && (x.payload.axis === 'time') === wantTime) ?? list[0];
  return e ? [e] : [];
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

function tableBlock(cols: { label: string; w: number; align?: 'end' }[], rows: string[][], w: number): Block | null {
  if (!rows.length) return null;
  const total = cols.reduce((a, c) => a + c.w, 0);
  const ws = cols.map((c) => (c.w / total) * w);
  const make = (rs: string[][], head: boolean): Block => ({
    h: (head ? 14 : 0) + rs.length * 13 + GAP,
    draw: (g, x, y) => {
      let yy = y;
      if (head) {
        let cx = x;
        cols.forEach((c, i) => { g.text(c.align === 'end' ? cx + ws[i]! - 2 : cx, yy + 9, c.label, 'semibold', 7.2, g.id.c.ink3, { anchor: c.align === 'end' ? 'end' : 'start', maxWidth: ws[i]! - 4 }); cx += ws[i]!; });
        g.line(x, yy + 13, x + w, yy + 13, g.id.c.line, 0.6);
        yy += 14;
      }
      rs.forEach((r, ri) => {
        let cx = x;
        r.forEach((cell, i) => { g.text(cols[i]!.align === 'end' ? cx + ws[i]! - 2 : cx, yy + ri * 13 + 9.5, cell, i === 0 ? 'semibold' : 'body', 7.8, g.id.c.ink, { anchor: cols[i]!.align === 'end' ? 'end' : 'start', maxWidth: ws[i]! - 5 }); cx += ws[i]!; });
      });
    },
    split: (avail) => {
      const n = Math.floor((avail - (head ? 14 : 0) - GAP) / 13);
      if (n < 1 || n >= rs.length) return null;
      return [make(rs.slice(0, n), head), make(rs.slice(n), true)];
    },
  });
  return make(rows, true);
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
          g.text(px - 4, py + 2.5, `${cz.isRoot ? '★ ' : ''}${cz.text}`, 'body', 6.6, cz.status === 'rejected' ? c.ink3 : c.ink2, { anchor: 'end', maxWidth: gap * 0.78 });
        });
      });
    },
  };
}

function timelineBlock(items: WorkItem[], w: number, today: string): Block | null {
  const rows = items.filter((i) => i.startDate || i.dueDate || i.baselineStart).slice(0, 14);
  if (!rows.length) return null;
  const all = rows.flatMap((r) => [r.startDate, r.dueDate, r.baselineStart, r.baselineDue, r.completionDate].filter((d): d is string => Boolean(d)));
  all.push(today);
  const lo = all.reduce((a, b) => (b < a ? b : a)), hi = all.reduce((a, b) => (b > a ? b : a));
  const t = (d: string) => (Date.parse(d) - Date.parse(lo)) / Math.max(86400000, Date.parse(hi) - Date.parse(lo));
  const lw = w * 0.38, pw = w - lw;
  return {
    h: 12 + rows.length * 12 + GAP,
    draw: (g, x, y) => {
      const c = g.id.c;
      g.text(x + lw, y + 8, date(lo), 'body', 6.6, c.ink3);
      g.text(x + w, y + 8, date(hi), 'body', 6.6, c.ink3, { anchor: 'end' });
      rows.forEach((r, i) => {
        const yy = y + 12 + i * 12;
        g.text(x, yy + 8, `${r.code} ${r.title}`, 'body', 7.4, c.ink, { maxWidth: lw - 6 });
        const s = r.startDate ?? r.baselineStart ?? r.dueDate!, e = r.dueDate ?? s;
        const late = r.status !== 'completed' && r.status !== 'cancelled' && r.dueDate != null && r.dueDate < today;
        if (r.baselineStart && r.baselineDue) g.rect(x + lw + t(r.baselineStart) * pw, yy + 8.5, Math.max(1.5, (t(r.baselineDue) - t(r.baselineStart)) * pw), 1.6, c.ink3, 0, undefined, 0.5);
        const bx = x + lw + t(s) * pw, bw = Math.max(3, (t(e) - t(s)) * pw);
        if (r.kind === 'milestone') g.path([['M', bx, yy + 2], ['L', bx + 4, yy + 6], ['L', bx, yy + 10], ['L', bx - 4, yy + 6], ['Z']], late ? c.bad : c.accent);
        else { g.rect(bx, yy + 2, bw, 6, late ? c.bad : c.accent, 1.5, undefined, 0.3); g.rect(bx, yy + 2, bw * Math.min(1, (r.status === 'completed' ? 100 : r.progress) / 100), 6, late ? c.bad : c.accent, 1.5); }
      });
      const tx = x + lw + t(today) * pw;
      g.line(tx, y + 10, tx, y + 12 + rows.length * 12, c.bad, 0.7, [2, 2]);
    },
  };
}

// Sections ---------------------------------------------------------------------------------------

const n2 = (v: number) => num(v, Number.isInteger(v) ? 0 : Math.abs(v) < 10 ? 2 : 1);
const present = (b: (Block | null)[]): Block[] => b.filter((x): x is Block => Boolean(x));

function sectionBlocks(g: Draw, k: A3Key, w: number, input: A3Input): Block[] {
  const { doc, causes, categories, work, today } = input;
  const c = doc.clarify, t = doc.target, e = doc.evaluate, s = doc.standardize;
  const unit = t.unit ? ` ${t.unit}` : '';
  const ev = sectionEvidence(input, k).map((x) => chartBlock(x, w));
  switch (k) {
    case 'background':
      return present([textBlock(g, w, c.background ?? ''), textBlock(g, w, c.whyItMatters ?? '', { label: 'Why it matters' }), textBlock(g, w, c.impact ?? '', { label: 'Impact' })]);
    case 'current':
      return present([
        kpiBlock([...(t.baseline != null ? [{ label: 'Baseline', value: `${n2(t.baseline)}${unit}` }] : []), ...(t.target != null ? [{ label: 'Target', value: `${n2(t.target)}${unit}` }] : []), ...(input.header.financialImpact ? [{ label: 'Impact', value: money(input.header.financialImpact) }] : [])], w),
        textBlock(g, w, c.current ?? '', { label: 'Current' }), textBlock(g, w, c.desired ?? '', { label: 'Desired' }), textBlock(g, w, c.gap ?? '', { label: 'Gap' }), ...ev,
      ]);
    case 'statement':
      return present([textBlock(g, w, c.statement ?? input.header.problemDescription ?? '', { font: 'semibold', size: 10.5 })]);
    case 'breakdown': {
      const levels = doc.breakdown.levels;
      return present([
        barsBlock(levels.map((l) => ({ label: `${DIMENSION_LABEL[l.dimension]}: ${l.label}`, value: l.value ?? 0, display: l.value != null ? `${money(l.value, { compact: Math.abs(l.value) >= 10000 })}${l.share != null ? ` · ${pct(l.share, 0)}` : ''}` : '' })), w),
        textBlock(g, w, levels.filter((l) => l.rationale.trim()).map((l) => `${l.label}: ${l.rationale.trim()}`).join('\n'), { label: 'Why these areas' }),
        textBlock(g, w, doc.breakdown.conclusion ?? '', { label: 'Point of cause', font: 'semibold' }), ...ev,
      ]);
    }
    case 'target': {
      const line = t.target != null ? `${t.metric ? `${t.metric}: ` : ''}${t.baseline != null ? `from ${n2(t.baseline)}${unit} ` : ''}to ${n2(t.target)}${unit}${t.due ? ` by ${date(t.due)}` : ''}.` : '';
      return present([
        textBlock(g, w, line, { font: 'semibold', size: 10 }),
        t.baseline != null && t.target != null ? barsBlock([{ label: 'Baseline', value: t.baseline, display: `${n2(t.baseline)}${unit}` }, { label: 'Target', value: t.target, display: `${n2(t.target)}${unit}` }], w) : null,
        textBlock(g, w, t.scope ?? '', { label: 'Scope' }), textBlock(g, w, t.justification ?? '', { label: 'Justification' }),
      ]);
    }
    case 'rootCause': {
      const roots = causes.filter((x) => x.isRoot);
      const chains = roots.map((r) => { const ch: Cause[] = []; let cur: Cause | undefined = r; const seen = new Set<number>(); while (cur && !seen.has(cur.id)) { seen.add(cur.id); ch.unshift(cur); cur = cur.parentId == null ? undefined : causes.find((z) => z.id === cur!.parentId); } return ch; });
      const verified = causes.filter((x) => x.status === 'verified');
      if (!causes.length && input.header.legacy.rootCause) return present([textBlock(g, w, input.header.legacy.rootCause, { label: 'Root cause (recorded before the TBP steps)' })]);
      return present([
        fishboneBlock(causes, categories, c.statement || doc.breakdown.conclusion || input.header.title, w),
        textBlock(g, w, chains.map((ch) => ch.map((z, i) => `Why ${i + 1}: ${z.text}`).join('\n')).join('\n'), { label: roots.length ? '5 Whys to the root cause' : '' }),
        tableBlock([{ label: 'Verified cause', w: 4 }, { label: 'How it was verified', w: 5 }, { label: 'Date', w: 1.6 }], verified.map((v) => [`${v.isRoot ? '★ ' : ''}${v.text}`, v.testResult ?? '', v.verifiedDate ? date(v.verifiedDate) : '']), w),
        !verified.length ? textBlock(g, w, `${causes.length} cause${causes.length === 1 ? '' : 's'} under analysis; none verified yet (${causes.filter((x) => x.status === 'supported').length} supported by data).`, { color: g.id.c.ink2 }) : null,
      ]);
    }
    case 'countermeasures': {
      const cms = work.filter((w2) => w2.kind === 'containment' || w2.kind === 'countermeasure');
      // Investigations from before the TBP steps kept their corrective work as plain actions and text fields.
      const list = cms.length ? cms : work.filter((w2) => w2.kind === 'action');
      const L = input.header.legacy;
      return present([
        ...(!cms.length ? [textBlock(g, w, L.containment ?? '', { label: 'Containment' }), textBlock(g, w, L.corrective ?? '', { label: 'Corrective action' }), textBlock(g, w, L.preventive ?? '', { label: 'Preventive action' })] : []),tableBlock([{ label: 'Countermeasure', w: 5 }, { label: 'Root cause', w: 4 }, { label: 'Owner', w: 2 }, { label: 'Due', w: 1.6 }, { label: 'Status', w: 1.8 }],
        list.map((x) => [`${x.kind === 'containment' ? '(Containment) ' : ''}${x.title}`, causes.find((z) => z.id === x.causeId)?.text ?? '—', x.ownerName ?? '—', x.dueDate ? date(x.dueDate) : '—', x.status.replace('_', ' ')]), w),
      ]);
    }
    case 'plan':
      return present([timelineBlock(work, w, today)]);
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
      b.push(...ev, textBlock(g, w, e.conclusion ?? '', { label: 'Conclusion', font: 'semibold' }), textBlock(g, w, e.causality ?? '', { label: 'Why the countermeasure explains it' }), textBlock(g, w, e.sideEffects ?? '', { label: 'Side effects' }));
      return present(b);
    }
    case 'standardization':
      return present([
        tableBlock([{ label: 'Standard update', w: 6 }, { label: 'Type', w: 2.4 }, { label: 'Owner', w: 2 }, { label: 'Done', w: 1.2 }], s.items.map((i) => [i.text, STANDARD_KIND_LABEL[i.kind], i.owner || '—', i.done ? 'Yes' : 'No']), w),
        textBlock(g, w, [s.ownershipTransfer, s.followUp].filter(Boolean).join('\n'), { label: 'Ownership and follow-up' }),
        s.approvedDate ? textBlock(g, w, `Approved${s.approvedBy ? ` by ${s.approvedBy}` : ''} on ${date(s.approvedDate)}.`, { font: 'semibold' }) : null,
      ]);
    case 'lessons':
      return present([textBlock(g, w, s.lessons ?? ''), textBlock(g, w, s.replication ?? '', { label: 'Replication' })]);
  }
}

// Layout -----------------------------------------------------------------------------------------

const HEAD = 20;
const PAD = 9;

function drawSectionFrame(g: Draw, x: number, y: number, w: number, h: number, n: number, title: string, cont = false) {
  const c = g.id.c;
  g.rect(x, y, w, h, c.paper, Math.min(8, g.id.radius.card), { color: c.line, width: 0.8 });
  g.rect(x, y, 3, h, c.accent, 0);
  g.text(x + PAD + 2, y + 14, `${n}`, g.id.fonts.numeric, 9, c.accent);
  g.text(x + PAD + 16, y + 14, cont ? `${title} (continued)` : title, 'bold', 10, c.ink, { maxWidth: w - 2 * PAD - 16 });
}

function pageHeader(g: Draw, x: number, y: number, w: number, input: A3Input, big: boolean): number {
  const h = input.header;
  const hh = big ? 50 : 32;
  g.rect(x, y, w, hh, { kind: 'linear', x1: x, y1: y, x2: x + w, y2: y, stops: g.id.header.stops }, Math.min(10, g.id.radius.card + 2));
  g.text(x + 16, y + (big ? 22 : 20), `${h.code}  ${h.title}`, g.id.fonts.display, big ? 17 : 12.5, g.id.header.ink, { maxWidth: w * 0.56 });
  if (big) g.text(x + 16, y + 39, [h.programCode, h.machineCode, h.defectName].filter(Boolean).join(' · ') || 'Whole plant', 'body', 8.4, g.id.header.subInk, { maxWidth: w * 0.62 });
  const status = h.status.replace(/_/g, ' ');
  const right = [`Owner: ${h.ownerName ?? '—'}`, `Detected ${date(h.detectionDate)}`, h.closureDate ? `Closed ${date(h.closureDate)}` : h.dueDate ? `Due ${date(h.dueDate)}` : '', status[0]!.toUpperCase() + status.slice(1)].filter(Boolean).join('  ·  ');
  g.text(x + w - 16, y + (big ? 22 : 20), right, 'semibold', 8, g.id.header.ink, { anchor: 'end', maxWidth: w * 0.36 });
  if (big && input.doc.clarify.team) g.text(x + w - 16, y + 39, `Team: ${input.doc.clarify.team}`, 'body', 7.8, g.id.header.subInk, { anchor: 'end', maxWidth: w * 0.36 });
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
  let number = 0;
  const numbers = new Map(order.map((k) => [k, ++number]));
  for (const col of [1, 2] as const) {
    const x = margin + (col - 1) * (colW + gap);
    let y = top;
    for (const k of order.filter((s) => sectionColumn(input.doc, s) === col)) {
      const title = A3_SECTIONS.find((s) => s.key === k)!.title;
      const innerW = colW - 2 * PAD - 4;
      const blocks = sectionBlocks(g, k, innerW, input);
      const content = blocks.length ? blocks : present([textBlock(g, innerW, 'Not written yet.', { color: id.c.ink3 })]);
      const full = HEAD + content.reduce((a, b) => a + b.h, 0) + PAD - GAP;
      const avail = bottom - y;
      if (avail < HEAD + 30) { overflow.push({ section: k, title, message: 'Not shown: no space left in its column.' }); continue; }
      let placed = content;
      let cut = 0;
      if (full > avail) {
        placed = [];
        let room = avail - HEAD - PAD - 12;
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
      const h = HEAD + placed.reduce((a, b) => a + b.h, 0) + PAD - GAP + (cut ? 12 : 0);
      drawSectionFrame(g, x, y, colW, h, numbers.get(k)!, title);
      let yy = y + HEAD + 2;
      for (const b of placed) { b.draw(g, x + PAD + 4, yy); yy += b.h; }
      if (cut) g.text(x + PAD + 4, y + h - 7, 'Continues in the detailed report.', 'body', 7.2, id.c.ink3);
      y += h + 10;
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
  order.forEach((k, idx) => {
    const title = A3_SECTIONS.find((s) => s.key === k)!.title;
    let queue = sectionBlocks(g, k, innerW, input);
    if (!queue.length) queue = present([textBlock(g, innerW, 'Not written yet.', { color: id.c.ink3 })]);
    let cont = false;
    while (queue.length) {
      if (bottom - y < HEAD + 40) nextColumn();
      const x = margin + col * (colW + gap);
      const placed: Block[] = [];
      let room = bottom - y - HEAD - PAD;
      while (queue.length) {
        const b = queue[0]!;
        if (b.h <= room) { placed.push(b); room -= b.h; queue.shift(); continue; }
        const sp = b.split?.(room);
        if (sp) { placed.push(sp[0]); queue[0] = sp[1]; }
        else if (!placed.length && y === top) { placed.push(b); queue.shift(); }
        break;
      }
      if (!placed.length) { nextColumn(); continue; }
      const h = HEAD + placed.reduce((a, b) => a + b.h, 0) + PAD - GAP;
      drawSectionFrame(g, x, y, colW, h, idx + 1, title, cont);
      let yy = y + HEAD + 2;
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

