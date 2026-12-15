import { addDays, format, parseISO } from 'date-fns';
import { money, num, pct } from '@/utils/format';
import { formatCell } from '../format';
import { splitProgramLabel } from '../program-label';
import type { BarItem, ComboPoint, KpiItem, ProgramDetailModel, Report, ReportKind, ReportSection } from '../model';
import { barMark, columns, compactMoney, dailyTrend, pctText, rankedBars, splitBar, weeklyCombo, type Box, type ChartStyle, type DayPoint, type RankRow, type WeekSlot } from './charts';
import { CONTENT, FOOTER_Y, coverHeader, newPage, pageHeader, type FrameContext } from './frame';
import type { IconName } from './icon-data';
import { distribute, type Draw } from './kit';
import { cardTexture } from './motifs';
import { spacing, type PrintOptions } from './options';
import { mixHex, type ScenePage } from './scene';

/**
 * Workloss reports (Daily, Weekly, Monthly, Rolling 28 Days): designed pages for the executive story, then
 * loss drivers and the priority program deep dive. Values come only from the report model; nothing is computed
 * here except shares of already-reported totals for bar lengths.
 */
type Section<K extends ReportSection['kind']> = Extract<ReportSection, { kind: K }>;

export interface WorklossInput {
  report: Report;
  /** Every section built for the report, including those switched off, for supporting values only. */
  lookup: readonly ReportSection[];
  options: PrintOptions;
}

const periodWord = (k: ReportKind) => (k === 'daily' ? 'Prior day' : k === 'weekly' ? 'Prior week' : k === 'monthly' ? 'Prior period' : 'Prior 28 days');

function find<K extends ReportSection['kind']>(sections: readonly ReportSection[], id: string, kind: K): Section<K> | undefined {
  const s = sections.find((x) => x.id === id);
  return s && s.kind === kind ? (s as Section<K>) : undefined;
}
const item = (s: Section<'kpis'> | undefined, label: string): KpiItem | undefined => s?.items.find((i) => i.label === label);
const val = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Signed difference text in the unit of the metric. */
function delta(cur: number | null, prior: number | null, unit: 'money' | 'pct' | 'rel'): { text: string; dir: 'up' | 'down' | 'flat' } | null {
  if (cur === null || prior === null) return null;
  const d = cur - prior;
  const dir = Math.abs(d) < 1e-9 ? 'flat' : d > 0 ? 'up' : 'down';
  const sign = d > 0 ? '+' : d < 0 ? '−' : '';
  if (unit === 'money') return { text: `${sign}${money(Math.abs(d))}`, dir };
  if (unit === 'pct') return { text: `${sign}${(Math.abs(d) * 100).toFixed(2)} pp`, dir };
  if (prior === 0) return null;
  return { text: `${sign}${pct(Math.abs(d / prior), 1)}`, dir };
}

/** Colour of each defect follows the defect, the same in every panel of the report. */
export class EntityColors {
  private map = new Map<string, string>();
  private next = 0;
  constructor(private palette: string[], private other: string) {}
  get(label: string): string {
    if (/^other\b/i.test(label)) return this.other;
    let c = this.map.get(label);
    if (!c) { c = this.palette[this.next++] ?? this.other; this.map.set(label, c); }
    return c;
  }
}

interface Ctx extends FrameContext { input: WorklossInput; sp: ReturnType<typeof spacing>; chart: ChartStyle; defects: EntityColors }

// KPI card ---------------------------------------------------------------------------------------

interface KpiCard {
  icon: IconName; label: string; value: string; accent: string;
  status?: { text: string; color: string } | null;
  note?: string;
  prior?: { label: string; value: string; delta: ReturnType<typeof delta> } | null;
}
function kpiCard(g: Draw, ctx: Ctx, b: Box, k: KpiCard): void {
  const { c } = ctx.id;
  const pad = ctx.sp.pad;
  g.card(b.x, b.y, b.w, b.h, { accent: k.accent });
  g.chip(k.icon, b.x + pad, b.y + pad - 1, 19, k.accent);
  g.text(b.x + pad + 26, b.y + pad + 12, k.label, 'semibold', 8.8, c.ink2, { maxWidth: b.w - pad * 2 - 26 });
  const numFont = ctx.id.fonts.numeric;
  const size = numFont === 'serif' ? 23 : numFont === 'monoBold' || numFont === 'mono' ? 19 : 21.5;
  const by = b.y + b.h - pad + 1;
  const sepY = by - 12;
  const valueY = Math.min(b.y + pad + 44, sepY - (k.status || k.note ? 17 : 6));
  g.text(b.x + pad, valueY, k.value, numFont, size, c.ink, { maxWidth: b.w - pad * 2, spacing: numFont === 'monoBold' ? -0.6 : numFont === 'grotesk' ? -0.2 : 0 });
  const lineY = valueY + 13;
  if (k.status) {
    g.circle(b.x + pad + 3, lineY - 2.7, 2.8, k.status.color);
    g.text(b.x + pad + 10, lineY, k.status.text, 'body', 7.8, c.ink2, { maxWidth: b.w - pad * 2 - 10 });
  } else if (k.note) {
    g.text(b.x + pad, lineY, k.note, 'body', 7.8, c.ink2, { maxWidth: b.w - pad * 2 });
  }
  g.line(b.x + pad, sepY, b.x + b.w - pad, sepY, c.line, 0.5);
  if (k.prior) {
    const pw = g.text(b.x + pad, by, `${k.prior.label} ${k.prior.value}`, 'body', 7.6, c.ink3, { maxWidth: b.w * 0.62 });
    if (k.prior.delta) {
      const d = k.prior.delta;
      const tw = g.width(d.text, 'semibold', 7.4);
      const px = b.x + b.w - pad - tw - 18;
      if (px > b.x + pad + pw + 4) {
        g.rect(px, by - 8.6, tw + 18, 11.6, mixHex(c.surface2, c.paper, 0.1), 5.8);
        g.icon(d.dir === 'down' ? 'trending-down' : 'trending-up', px + 4, by - 7.2, 8.6, c.ink2, 2.2);
        g.text(px + 14.5, by, d.text, 'semibold', 7.4, c.ink2);
      }
    }
  } else {
    g.text(b.x + pad, by, `${periodWord(ctx.kind)}: no production to compare`, 'body', 7.6, c.ink3, { maxWidth: b.w - pad * 2 });
  }
}

function kpiRow(g: Draw, ctx: Ctx, b: Box): boolean {
  const { input } = ctx;
  const s = find(input.report.sections, 'kpis', 'kpis');
  if (!s) return false;
  const { c } = ctx.id;
  const cmp = find(input.lookup, 'period-comparison', 'table');
  const prior = cmp?.rows[1];
  const priorDays = val(prior?.days) ?? 0;
  const has = prior && priorDays > 0 && val(prior.finished) !== null;
  const word = periodWord(ctx.kind);
  const net = item(s, 'Net Workloss'), rate = item(s, 'Workloss %'), fgc = item(s, 'Finished Goods'), un = item(s, 'Unexplained Cost'), unr = item(s, 'Unexplained %');
  const target = rate?.sub?.startsWith('Target') ? rate.sub : null;
  const cards: KpiCard[] = [
    { icon: 'banknote', label: 'Net Workloss', value: formatCell(net?.value ?? null, 'acct'), accent: c.workloss,
      prior: has ? { label: word, value: formatCell(val(prior!.net), 'acct'), delta: delta(val(net?.value), val(prior!.net), 'money') } : null },
    { icon: 'percent', label: 'Workloss %', value: formatCell(rate?.value ?? null, 'pct'), accent: c.rate,
      status: rate?.tone === 'bad' ? { text: `Above target${target ? ` · ${target}` : ''}`, color: c.over } : rate?.tone === 'good' ? { text: `Within target${target ? ` · ${target}` : ''}`, color: c.good } : { text: rate?.sub ?? 'No target', color: c.neutral },
      prior: has ? { label: word, value: formatCell(val(prior!.rate), 'pct'), delta: delta(val(rate?.value), val(prior!.rate), 'pct') } : null },
    { icon: 'factory', label: 'Finished Goods Cost', value: formatCell(fgc?.value ?? null, 'money'), accent: c.finished,
      prior: has ? { label: word, value: formatCell(val(prior!.finished), 'money'), delta: delta(val(fgc?.value), val(prior!.finished), 'rel') } : null },
    { icon: 'scan-search', label: 'Unexplained Cost', value: formatCell(un?.value ?? null, 'acct'), accent: c.unexplained, note: `${formatCell(unr?.value ?? null, 'pct')} unexplained`,
      prior: has && val(prior!.unexplained) !== null ? { label: word, value: formatCell(val(prior!.unexplained), 'acct'), delta: delta(val(un?.value), val(prior!.unexplained), 'money') } : null },
  ];
  if (ctx.id.kpi === 'ruled') ruledKpis(g, ctx, b, cards);
  else if (ctx.id.kpi === 'focal') focalKpis(g, ctx, b, cards[1]!, [cards[0]!, cards[2]!, cards[3]!]);
  else if (ctx.id.kpi === 'lead') leadKpis(g, ctx, b, cards[1]!, [cards[0]!, cards[2]!, cards[3]!]);
  else {
    const gap = ctx.sp.gap, w = (b.w - gap * 3) / 4;
    cards.forEach((k, i) => kpiCard(g, ctx, { x: b.x + i * (w + gap), y: b.y, w, h: b.h }, k));
  }
  return true;
}

/** Prior-period line of a KPI: "Prior day $1,592" on the left, the change on the right (plain text, no pill). */
function priorLine(g: Draw, ctx: Ctx, x: number, y: number, w: number, k: KpiCard) {
  const { c } = ctx.id;
  if (!k.prior) { g.text(x, y, `${periodWord(ctx.kind)}: no production to compare`, 'body', 7.4, c.ink3, { maxWidth: w }); return; }
  g.text(x, y, `${k.prior.label} ${k.prior.value}`, 'body', 7.4, c.ink3, { maxWidth: w * 0.6 });
  // The change already carries its sign (+ / −); no arrow glyphs, which the PDF fonts may not have.
  if (k.prior.delta) g.text(x + w, y, k.prior.delta.text, 'semibold', 7.4, c.ink2, { anchor: 'end', maxWidth: w * 0.38 });
}

/** Swiss: four columns on one baseline grid, a heavy rule on top, hairline separators, no boxes. */
function ruledKpis(g: Draw, ctx: Ctx, b: Box, cards: KpiCard[]) {
  const { c } = ctx.id;
  const w = b.w / cards.length;
  // A split header already ends on a heavy rule right above; only other headers need the grid's top rule.
  if (ctx.id.header.kind !== 'split') g.line(b.x, b.y, b.x + b.w, b.y, c.ink, 0.7);
  cards.forEach((k, i) => {
    const x = b.x + i * w + (i ? 12 : 0);
    const cw = w - (i ? 12 : 0) - 10;
    if (i) g.line(b.x + i * w, b.y + 12, b.x + i * w, b.y + b.h - 4, c.line, 0.6);
    g.rect(x, b.y + 13, 6, 6, k.accent);
    g.text(x + 11, b.y + 19, k.label, 'semibold', 8.4, c.ink2, { maxWidth: cw - 11 });
    g.text(x, b.y + 50, k.value, ctx.id.fonts.numeric, 25, c.ink, { maxWidth: cw, spacing: -0.6 });
    const sub = k.status?.text ?? k.note;
    if (sub) g.text(x, b.y + 64, sub, 'body', 7.6, k.status ? (k.status.color === c.over ? c.over : c.ink2) : c.ink2, { maxWidth: cw });
    priorLine(g, ctx, x, b.y + b.h - 5, cw, k);
  });
}

/** Studio: one focal metric set large on the left, the others as an editorial list on the right. */
function focalKpis(g: Draw, ctx: Ctx, b: Box, focal: KpiCard, rest: KpiCard[]) {
  const { c } = ctx.id;
  const fw = b.w * 0.38;
  const pad = ctx.sp.pad + 2;
  g.rect(b.x, b.y, fw, b.h, mixHex(c.surface2, c.paper, 0.35), Math.min(6, ctx.id.radius.card));
  g.text(b.x + pad, b.y + pad + 8, focal.label, 'semibold', 8.8, c.ink2);
  g.text(b.x + pad, b.y + pad + 44, focal.value, ctx.id.fonts.numeric === 'serif' ? 'serif' : ctx.id.fonts.numeric, 38, c.ink, { maxWidth: fw * 0.62 });
  if (focal.status) {
    g.circle(b.x + fw - pad - 3, b.y + pad + 5, 3.4, focal.status.color);
    g.text(b.x + fw - pad - 10, b.y + pad + 8, focal.status.text, 'body', 7.8, c.ink2, { anchor: 'end', maxWidth: fw * 0.55 });
  }
  priorLine(g, ctx, b.x + pad, b.y + b.h - pad + 2, fw - pad * 2, focal);
  const x = b.x + fw + ctx.sp.gap * 2;
  const w = b.x + b.w - x;
  const rh = b.h / rest.length;
  rest.forEach((k, i) => {
    const y = b.y + i * rh;
    if (i) g.line(x, y, x + w, y, c.line, 0.5);
    g.rect(x, y + rh / 2 - 7, 2.2, 14, k.accent);
    g.text(x + 10, y + rh / 2 - 1.5, k.label, 'semibold', 8.4, c.ink2, { maxWidth: w * 0.34 });
    const note = k.note ?? (k.prior ? `${k.prior.label} ${k.prior.value}${k.prior.delta ? ` · ${k.prior.delta.text}` : ''}` : '');
    if (note) g.text(x + 10, y + rh / 2 + 8.5, note, 'body', 7.2, c.ink3, { maxWidth: w * 0.5 });
    g.text(x + w, y + rh / 2 + 6, k.value, ctx.id.fonts.numeric === 'serif' ? 'serif' : ctx.id.fonts.numeric, 17, c.ink, { anchor: 'end', maxWidth: w * 0.45 });
  });
}

/** Ember Slate: the headline rate on a graphite slab with copper detail, wider than the three cards beside it. */
function leadKpis(g: Draw, ctx: Ctx, b: Box, lead: KpiCard, rest: KpiCard[]) {
  const { header } = ctx.id;
  const gap = ctx.sp.gap;
  const unit = (b.w - gap * 3) / (rest.length + 1.45);
  const lw = unit * 1.45;
  const pad = ctx.sp.pad + 1;
  const slab = header.stops[0]!.color;
  const copper = header.motifAlt;
  const r = Math.min(8, ctx.id.radius.card);
  // In dark mode the slab sits on dark paper, so a copper hairline keeps it apart from the cards.
  g.rect(b.x, b.y, lw, b.h, { kind: 'linear', x1: b.x, y1: b.y, x2: b.x + lw, y2: b.y + b.h, stops: [{ offset: 0, color: slab }, { offset: 1, color: mixHex(slab, copper, 0.14) }] }, r,
    ctx.id.mode === 'dark' ? { color: mixHex(slab, copper, 0.55), width: 0.7 } : undefined);
  g.rect(b.x + pad, b.y + pad - 2, 3, 13, copper, 1.5);
  g.text(b.x + pad + 9, b.y + pad + 8, lead.label, 'semibold', 8.8, header.subInk, { maxWidth: lw * 0.4 });
  if (lead.status) {
    g.circle(b.x + lw - pad - 3, b.y + pad + 5, 3, lead.status.color);
    g.text(b.x + lw - pad - 10, b.y + pad + 8, lead.status.text, 'body', 7.6, header.subInk, { anchor: 'end', maxWidth: lw * 0.5 });
  }
  g.text(b.x + pad, b.y + pad + 46, lead.value, ctx.id.fonts.numeric, 31, '#ffffff', { maxWidth: lw - pad * 2, spacing: -0.4 });
  const sepY = b.y + b.h - pad - 10;
  g.line(b.x + pad, sepY, b.x + lw - pad, sepY, '#ffffff', 0.5, undefined, 0.22);
  if (lead.prior) {
    g.text(b.x + pad, b.y + b.h - pad + 1, `${lead.prior.label} ${lead.prior.value}`, 'body', 7.6, header.subInk, { maxWidth: lw * 0.6 });
    if (lead.prior.delta) g.text(b.x + lw - pad, b.y + b.h - pad + 1, lead.prior.delta.text, 'semibold', 7.6, copper, { anchor: 'end', maxWidth: lw * 0.35 });
  } else {
    g.text(b.x + pad, b.y + b.h - pad + 1, `${periodWord(ctx.kind)}: no production to compare`, 'body', 7.6, header.subInk, { maxWidth: lw - pad * 2 });
  }
  rest.forEach((k, i) => kpiCard(g, ctx, { x: b.x + lw + gap + i * (unit + gap), y: b.y, w: unit, h: b.h }, k));
}

// Trend panel (rolling 28 days or the period) ----------------------------------------------------

function comboDays(s: Section<'combo'> | undefined): DayPoint[] {
  return (s?.points ?? []).filter((p): p is ComboPoint & { bar: number } => p.bar !== null && /^\d{4}-\d{2}-\d{2}$/.test(p.label))
    .map((p) => ({ date: p.label, net: p.bar, rate: p.line, target: p.target ?? null, partial: p.partial }));
}

function trendPanel(g: Draw, ctx: Ctx, b: Box): boolean {
  const { input, id } = ctx;
  const { c } = id;
  const daily = ctx.kind === 'daily';
  const stats = find(input.report.sections, daily ? 'rolling-28-kpis' : 'kpis', 'kpis');
  const trend = find(input.report.sections, daily ? 'rolling-28-trend' : 'period-trend', 'combo');
  if (!trend && !(daily && stats)) return false;
  const p = input.report.header.period;
  const rolling = daily ? input.report.header.rollingPeriod : undefined;
  const to = rolling?.to ?? p?.to ?? trend?.points.at(-1)?.label ?? '';
  const from = rolling?.from ?? (daily ? format(addDays(parseISO(to), -27), 'yyyy-MM-dd') : p?.from ?? to);
  const days = comboDays(trend);
  const pad = ctx.sp.pad;
  g.card(b.x, b.y, b.w, b.h, { accent: c.workloss });
  cardTexture(g, id.motif, b.x, b.y, b.w, b.h, c.accent);
  const range = `${format(parseISO(from), 'MMM d')} – ${format(parseISO(to), 'MMM d, yyyy')}`;
  const title = daily ? 'Rolling 28 days' : `Daily trend, ${ctx.kind === 'weekly' ? 'week' : 'period'}`;
  g.title(b.x + pad, b.y + pad, b.w * 0.4, title, 'calendar-range', c.workloss);
  const tw = g.width(title, id.fonts.display, id.fonts.display === 'serif' ? 12.5 : id.fonts.display === 'monoBold' ? 10.5 : 11.5);
  g.text(b.x + pad + 24 + tw + 10, b.y + pad + 12, `${range} · ${days.length} days with cost data`, 'body', 7.8, c.ink3, { maxWidth: b.w * 0.32 });
  const statW = daily && stats ? 150 : 0;
  if (statW && stats) {
    const sx = b.x + pad, sy = b.y + pad + 30;
    const rows: { label: string; value: string; sub?: string; color: string }[] = [];
    const n = item(stats, 'Net Workloss'), r = item(stats, 'Workloss %'), f = item(stats, 'Finished Goods'), u = item(stats, 'Unexplained Cost'), ur = item(stats, 'Unexplained %');
    if (n) rows.push({ label: 'Net Workloss', value: formatCell(n.value, 'acct'), color: c.workloss });
    if (r) rows.push({ label: 'Workloss %', value: formatCell(r.value, 'pct'), sub: r.sub, color: r.tone === 'bad' ? c.over : c.rate });
    if (f) rows.push({ label: 'Finished Goods Cost', value: formatCell(f.value, 'money'), color: c.finished });
    if (u) rows.push({ label: 'Unexplained', value: formatCell(u.value, 'acct'), sub: ur ? `${formatCell(ur.value, 'pct')} of base` : undefined, color: c.unexplained });
    const rh = Math.min(30, (b.h - pad - 34) / Math.max(1, rows.length));
    rows.forEach((row, i) => {
      const y = sy + i * rh;
      g.rect(sx, y + 1, 2.4, rh - 6, row.color, 1.2);
      g.text(sx + 8, y + 8, row.label, 'body', 7.6, c.ink3, { maxWidth: statW - 10 });
      const vw = g.text(sx + 8, y + 20.5, row.value, id.fonts.numeric, id.fonts.numeric === 'serif' ? 13 : 12, c.ink, { maxWidth: statW - 12 });
      if (row.sub) g.text(sx + 12 + vw, y + 20, row.sub, 'body', 7, c.ink3, { maxWidth: statW - vw - 14 });
    });
    g.line(sx + statW, b.y + pad + 30, sx + statW, b.y + b.h - pad, c.line, 0.6);
  }
  const cx = b.x + pad + (statW ? statW + 12 : 0);
  const chart: Box = { x: cx, y: b.y + pad + 30, w: b.x + b.w - pad - cx, h: b.h - pad * 2 - 30 };
  if (days.length) dailyTrend(g, chart, days, { from, to }, ctx.chart, { bar: c.workloss, over: c.over, line: c.rate, target: c.target });
  else g.text(chart.x + chart.w / 2, chart.y + chart.h / 2, 'No cost observations in this window', 'body', 8.5, c.ink3, { anchor: 'middle' });
  // Legend in the title row, right-aligned.
  if (days.length) {
    const keys: [Parameters<Draw['key']>[2], string, string][] = [[ctx.chart.trend === 'area' ? 'line' : 'bar', c.workloss, 'Net Workloss'], ['dot', c.over, 'Above target'], ['line', c.rate, 'Workloss %'], ['dash', c.target, 'Target']];
    const widths = keys.map(([k, , l]) => (k === 'bar' || k === 'dot' ? 11 : 15) + g.width(l, 'body', 7.5) + 10);
    let lx = b.x + b.w - pad - widths.reduce((a, v) => a + v, 0) + 10;
    keys.forEach(([k, col, l], i) => { g.key(lx, b.y + pad + 12, k, col, l); lx += widths[i]!; });
  }
  return true;
}

// FGC eight weeks -----------------------------------------------------------------------------------

function weekSlots(s: Section<'combo'>, to: string): WeekSlot[] {
  const byLabel = new Map(s.points.map((p) => [p.label, p]));
  return Array.from({ length: 8 }, (_, i) => {
    const from = format(addDays(parseISO(to), -55 + i * 7), 'yyyy-MM-dd'), end = format(addDays(parseISO(from), 6), 'yyyy-MM-dd');
    const p = byLabel.get(`${from.slice(5)} to ${end.slice(5)}`);
    const label = `${format(parseISO(from), 'MMM d')}\n– ${format(parseISO(end), 'MMM d')}`;
    return { label, bar: p?.bar ?? null, line: p?.line ?? null, partial: p?.partial };
  });
}

function fgcPanel(g: Draw, ctx: Ctx, b: Box): boolean {
  const s = find(ctx.input.report.sections, 'fgc-history', 'combo');
  const to = ctx.input.report.header.period?.to;
  if (!s || !to) return false;
  const { c } = ctx.id;
  const pad = ctx.sp.pad;
  g.card(b.x, b.y, b.w, b.h, { accent: c.finished });
  g.title(b.x + pad, b.y + pad, b.w - pad * 2, 'Production value, 8 weeks', 'chart-column', c.finished, 'Finished Goods Cost and Workloss %');
  const slots = weekSlots(s, to);
  const chart: Box = { x: b.x + pad, y: b.y + pad + 28, w: b.w - pad * 2, h: b.h - pad * 2 - 28 };
  weeklyCombo(g, chart, slots, ctx.chart, { bar: c.finished, line: c.rate });
  return true;
}

// Priority programs ------------------------------------------------------------------------------

interface PriorityRow { label: string; net: number; share: number | null; positive: number | null; cls: string; machine: string; rate: number | null; fgc: number | null; defect: number | null }
function priorityRows(ctx: Ctx): { rows: PriorityRow[]; section: Section<'bars'> | undefined } {
  const { input } = ctx;
  const section = find(input.report.sections, ctx.kind === 'daily' ? 'daily-program-chart' : 'period-program-chart', 'bars');
  const table = find(input.lookup, 'priority-program-data', 'table');
  const details = input.lookup.filter((s): s is Section<'program-detail'> => s.kind === 'program-detail');
  const rows = (section?.items ?? []).map((it: BarItem) => {
    const t = table?.rows.find((r) => r.program === it.label);
    const d = details.find((x) => x.detail.program === it.label)?.detail;
    return {
      label: it.label, net: it.value, share: val(t?.share) ?? val(it.marker) ?? d?.periodShare ?? null,
      positive: val(t?.positive) ?? d?.positiveShare ?? null, cls: String(t?.cls ?? d?.classes ?? ''), machine: String(t?.machine ?? d?.machines ?? ''),
      rate: val(t?.rate) ?? d?.rate ?? null, fgc: val(t?.fgc) ?? d?.finished ?? null, defect: val(t?.defect),
    };
  });
  return { rows, section };
}

function priorityPanel(g: Draw, ctx: Ctx, b: Box): boolean {
  const { rows, section } = priorityRows(ctx);
  if (!section) return false;
  const { c } = ctx.id;
  const pad = ctx.sp.pad;
  const summary = find(ctx.input.lookup, 'priority-summary', 'kpis');
  g.card(b.x, b.y, b.w, b.h, { accent: c.accent });
  g.title(b.x + pad, b.y + pad, b.w - pad * 2, 'Priority programs', 'crosshair', c.accent, rows.length ? `${rows.length} of max 5 · by Net Workloss` : undefined);
  const inner: Box = { x: b.x + pad, y: b.y + pad + 28, w: b.w - pad * 2, h: b.h - pad * 2 - 28 };
  if (!rows.length) {
    g.icon('circle-check', inner.x, inner.y + 4, 16, c.good, 2);
    g.text(inner.x + 24, inner.y + 15, 'No program meets the focus rules', 'semibold', 9.5, c.ink, { maxWidth: inner.w - 24 });
    g.para(inner.x + 24, inner.y + 30, 'Positive Net Workloss below the materiality thresholds set in Report Center. Official totals are unchanged.', inner.w - 24, 'body', 8, c.ink3, 11, 3);
    return true;
  }
  const sel = item(summary, 'Selected Net Workloss');
  let y = inner.y;
  if (sel) { g.text(inner.x, y + 8, `${formatCell(sel.value, 'acct')} Net Workloss in ${rows.length === 1 ? 'this program' : `these ${rows.length} programs`}`, 'body', 7.8, c.ink2, { maxWidth: inner.w }); y += 16; }
  const avail = inner.y + inner.h - y;
  const max = Math.max(...rows.map((r) => r.net), 1);
  if (rows.length <= 2) {
    // Few programs: larger cards with more context instead of a sparse list.
    const gap = 8, h = Math.min(62, (avail - gap * (rows.length - 1)) / rows.length);
    rows.forEach((r, i) => {
      const ry = y + i * (h + gap);
      g.rect(inner.x, ry, inner.w, h, mixHex(c.surface2, c.paper, 0.45), Math.min(8, ctx.id.radius.card));
      g.text(inner.x + 10, ry + 16, `${i + 1}`, ctx.id.fonts.display, 13, c.accent);
      const program=splitProgramLabel(r.label,r.cls);
      g.text(inner.x + 26, ry + 15, program.name, 'semibold', 9.4, c.ink, { maxWidth: inner.w - 120 });
      g.text(inner.x + inner.w - 10, ry + 16, formatCell(r.net, 'acct'), ctx.id.fonts.numeric, 13, c.ink, { anchor: 'end' });
      barMark(g, ctx.chart.bar, inner.x + 26, ry + 24, ((inner.w - 36) * Math.max(0, r.net)) / max, 7, c.workloss, 'right');
      const facts = [r.machine, r.rate !== null ? `WL ${pctText(r.rate)}` : '', r.fgc !== null ? `FGC ${compactMoney(r.fgc)}` : ''].filter(Boolean).join('  ·  ');
      const cw=g.text(inner.x+26,ry+47,program.classLabel,'semibold',9,c.ink,{maxWidth:inner.w-36});
      if(facts&&inner.w-42-cw>12)g.text(inner.x+32+cw,ry+47,facts,'body',7.8,c.ink2,{maxWidth:inner.w-42-cw});
    });
  } else {
    const rowH = Math.min(30, avail / rows.length);
    const ranked: RankRow[] = rows.map((r, i) => ({
      label: `${i + 1}. ${splitProgramLabel(r.label,r.cls).name}`, emphasisSub:splitProgramLabel(r.label,r.cls).classLabel, value: r.net, color: c.workloss, valueText: formatCell(r.net, 'acct'),
      detail: r.rate !== null ? `WL ${pctText(r.rate)}` : undefined,
      sub: r.machine || undefined,
    }));
    rankedBars(g, { x: inner.x, y, w: inner.w, h: avail }, ranked, ctx.chart, { max, rowH, valueW: 72 });
  }
  return true;
}

// Page 1 -----------------------------------------------------------------------------------------

function executivePage(ctx: Ctx): ScenePage | null {
  // Assigned once the page exists; the row closures run after that.
  let g!: Draw;
  const gap = ctx.sp.gap;
  const bottom = FOOTER_Y - 4;
  const has = {
    kpis: !!find(ctx.input.report.sections, 'kpis', 'kpis'),
    trend: !!find(ctx.input.report.sections, ctx.kind === 'daily' ? 'rolling-28-trend' : 'period-trend', 'combo') || (ctx.kind === 'daily' && !!find(ctx.input.report.sections, 'rolling-28-kpis', 'kpis')),
    fgc: !!find(ctx.input.report.sections, 'fgc-history', 'combo'),
    priority: !!find(ctx.input.report.sections, ctx.kind === 'daily' ? 'daily-program-chart' : 'period-program-chart', 'bars'),
  };
  const rows: { min: number; weight: number; draw: (b: Box) => void }[] = [];
  if (has.kpis) rows.push({ min: 92, weight: 0.06, draw: (b) => kpiRow(g, ctx, b) });
  if (has.trend) rows.push({ min: 150, weight: 1, draw: (b) => trendPanel(g, ctx, b) });
  if (has.fgc || has.priority) rows.push({ min: 165, weight: 1, draw: (b) => {
    if (has.fgc && has.priority) {
      const lw = b.w * 0.555;
      fgcPanel(g, ctx, { ...b, w: lw });
      priorityPanel(g, ctx, { x: b.x + lw + gap, y: b.y, w: b.w - lw - gap, h: b.h });
    } else if (has.fgc) fgcPanel(g, ctx, b);
    else priorityPanel(g, ctx, b);
  } });
  if (!rows.length) return null;
  const { page, g: pg } = newPage(ctx, 'Executive performance');
  g = pg;
  const top = coverHeader(g, ctx);
  const heights = distribute(bottom - top, rows, gap);
  let y = top;
  rows.forEach((r, i) => { const h = heights[i]!; r.draw({ x: CONTENT.x, y, w: CONTENT.w, h }); y += h + gap; });
  return page;
}

// Page 2: loss drivers -----------------------------------------------------------------------------

function groupPanel(g: Draw, ctx: Ctx, b: Box, s: Section<'combo'>, icon: IconName, color: string, mode: 'bars' | 'columns'): void {
  const { c } = ctx.id;
  const pad = ctx.sp.pad;
  g.card(b.x, b.y, b.w, b.h, { accent: color });
  const pts = s.points.filter((p) => (p.bar ?? 0) > 0).sort((a, b2) => (b2.bar ?? 0) - (a.bar ?? 0));
  const over = (p: ComboPoint) => p.line !== null && p.target !== undefined && p.target !== null && p.line > p.target;
  g.title(b.x + pad, b.y + pad, b.w - pad * 2, s.title, icon, color, `${pts.length} with positive loss · Net WL and WL % vs target`);
  const inner: Box = { x: b.x + pad, y: b.y + pad + 30, w: b.w - pad * 2, h: b.h - pad * 2 - 44 };
  if (!pts.length) { g.text(inner.x, inner.y + 12, 'No positive Net Workloss in this scope.', 'body', 8.5, c.ink3); return; }
  const detail = (p: ComboPoint) => `${pctText(p.line)}${p.target !== undefined && p.target !== null ? ` · target ${pctText(p.target)}` : ''}`;
  if (mode === 'columns' && pts.length <= 8) {
    columns(g, inner, pts.map((p) => ({ label: p.label, value: p.bar ?? 0, color: over(p) ? c.over : color, valueText: compactMoney(p.bar), detail: detail(p) })), ctx.chart);
  } else {
    const shown = pts.slice(0, Math.max(1, Math.floor(inner.h / 26)));
    rankedBars(g, inner, shown.map((p) => ({ label: p.label, value: p.bar ?? 0, color: over(p) ? c.over : color, valueText: formatCell(p.bar, 'acct'), detail: detail(p) })), ctx.chart, { rowH: Math.min(44, inner.h / shown.length), valueW: 96 });
    if (shown.length < pts.length) g.text(inner.x, b.y + b.h - pad, `${pts.length - shown.length} more in Excel and CSV`, 'body', 7, c.ink3);
  }
  let lx = b.x + pad;
  const ly = b.y + b.h - pad + 2;
  lx += g.key(lx, ly, 'bar', color, 'Within target or no target');
  lx += g.key(lx, ly, 'bar', c.over, 'Above target');
  // Groups in scope without a positive loss are named, never silently dropped.
  if (s.omitted?.length) g.text(b.x + b.w - pad, ly, `Not charted (no positive loss): ${s.omitted.map((o) => `${o.label} ${formatCell(o.value, 'acct')}`).join(', ')}`, 'body', 7, c.ink3, { anchor: 'end', maxWidth: b.x + b.w - pad - lx });
}

function defectPanel(g: Draw, ctx: Ctx, b: Box, s: Section<'bars'>, title: string, icon: IconName, accent: string): void {
  const { c } = ctx.id;
  const pad = ctx.sp.pad;
  g.card(b.x, b.y, b.w, b.h, { accent });
  const total = s.items.reduce((n, i) => n + Math.max(0, i.value), 0);
  // Narrow panels (four in a row) keep the full title and show the total on its own line.
  const narrow = b.w < 230;
  g.title(b.x + pad, b.y + pad, b.w - pad * 2, title, icon, accent, total > 0 && !narrow ? compactMoney(total) : undefined);
  if (narrow && total > 0) g.text(b.x + pad + 24, b.y + pad + 27, `Total ${compactMoney(total)}`, 'body', 7.6, c.ink3);
  const top = narrow ? 40 : 30;
  const inner: Box = { x: b.x + pad, y: b.y + pad + top, w: b.w - pad * 2, h: b.h - pad * 2 - top };
  if (!s.items.length || total <= 0) { g.text(inner.x, inner.y + 12, 'No included positive defect cost.', 'body', 8.5, c.ink3); return; }
  const items = s.items.slice(0, 6);
  const max = Math.max(...items.map((i) => i.value), 1);
  rankedBars(g, inner, items.map((it) => ({ label: it.label, value: it.value, color: ctx.defects.get(it.label), valueText: compactMoney(it.value), detail: it.marker !== undefined && it.marker !== null ? `${pctText(it.marker, 1)} of defects` : undefined })), ctx.chart, { max, rowH: Math.min(40, inner.h / items.length), valueW: 64 });
}

/** Daily-only combined card. Defect costs and program Net WL use distinct headings and scales. */
function machineDailyPanel(g: Draw, ctx: Ctx, b: Box, defects: Section<'bars'> | undefined, programs: Section<'bars'>, title: string, accent: string): void {
  const { c } = ctx.id;
  const pad = ctx.sp.pad;
  g.card(b.x, b.y, b.w, b.h, { accent });
  const x = b.x + pad, w = b.w - 2 * pad, right = x + w, bottom = b.y + b.h - pad;
  g.title(x, b.y + pad, w, title, 'flame', accent);
  const items = defects?.items.slice(0, 6) ?? [];
  const total = defects?.items.reduce((n, i) => n + Math.max(0, i.value), 0) ?? 0;
  const top = b.y + pad + 28;
  // Three rows with room for a two-line program name and a separate class/amount line.
  const programRows = programs.items.slice(0, 3);
  const programH = 16 + Math.max(1, programRows.length) * 29;
  const programY = defects ? bottom - programH : top;
  if (defects) {
    g.text(x, top, 'Included defects', 'semibold', 8.2, c.ink);
    g.text(right, top, compactMoney(total), 'semibold', 8.2, c.ink, { anchor: 'end' });
    const dy = top + 7;
    if (!items.length || total <= 0) {
      g.text(x, dy + 9, 'No positive included defect cost.', 'body', 7.4, c.ink3, { maxWidth: w });
    } else {
      const max = Math.max(1, ...items.map(i => i.value));
      const rowH = Math.min(30, (programY - dy - 8) / items.length);
      const railW = w - 47;
      items.forEach((it, i) => {
        const y = dy + i * rowH;
        const value = compactMoney(it.value);
        const valueW = g.width(value, 'semibold', 8);
        g.text(x, y + 8, it.label, 'semibold', 7.8, c.ink, { maxWidth: w - valueW - 5 });
        g.text(right, y + 8, value, 'semibold', 8, c.ink, { anchor: 'end' });
        const barY = y + 10, barH = Math.min(5, Math.max(2.5, rowH - 11));
        g.rect(x, barY, railW, barH, mixHex(c.surface2, c.paper, 0.2), 2);
        barMark(g, ctx.chart.bar, x, barY, railW * Math.max(0, it.value) / max, barH, ctx.defects.get(it.label), 'right');
        if (it.marker != null) g.text(right, barY + barH, pctText(it.marker, 1), 'body', 6.8, c.ink3, { anchor: 'end', maxWidth: 44 });
      });
    }
    g.line(x, programY - 4, right, programY - 4, c.line, 0.65);
  }
  g.text(x, programY + 9, 'Top 3 programs · Net WL', 'semibold', 8.5, c.ink, { maxWidth: w });
  if (!programRows.length) {
    g.text(x, programY + 24, 'No positive program Net WL.', 'body', 7.4, c.ink3, { maxWidth: w });
    return;
  }
  programRows.forEach((it, i) => {
    const y = programY + 16 + i * 29;
    const p = splitProgramLabel(it.label);
    g.text(x, y + 8, `${i + 1}.`, 'semibold', 8, accent);
    const nameX = x + 12;
    const lines = g.lines(p.name, w - 12, 'semibold', 8.1, 2);
    lines.forEach((line, j) => g.text(nameX, y + 8 + j * 8.4, line, 'semibold', 8.1, c.ink, { maxWidth: w - 12 }));
    const value = formatCell(it.value, 'acct');
    const valueW = g.width(value, 'semibold', 8.2);
    g.text(nameX, y + 25, p.classLabel, 'body', 7.4, c.ink3, { maxWidth: w - 17 - valueW });
    g.text(right, y + 25, value, 'semibold', 8.2, c.ink, { anchor: 'end' });
  });
}

function driversPage(ctx: Ctx, first: boolean): ScenePage | null {
  const { input, kind } = ctx;
  const pre = kind === 'daily' ? 'daily' : 'period';
  const machines = find(input.report.sections, `${pre}-machine-chart`, 'combo');
  const classes = find(input.report.sections, `${pre}-class-chart`, 'combo');
  const overall = find(input.report.sections, `${pre}-defect-chart`, 'bars');
  const flames = input.report.sections.filter((s): s is Section<'bars'> => s.kind === 'bars' && s.id.startsWith('defects-'));
  const programSections = kind === 'daily' ? input.report.sections.filter((s): s is Section<'bars'> => s.kind === 'bars' && s.id.startsWith('machine-programs-')) : [];
  if (!machines && !classes && !overall && !flames.length && !programSections.length) return null;
  const { page, g } = newPage(ctx, 'Loss drivers');
  const top = first ? coverHeader(g, ctx) : pageHeader(g, ctx, 'Where the losses are', 'Loss drivers');
  const { c } = ctx.id;
  const gap = ctx.sp.gap;
  const bottom = FOOTER_Y - 4;
  const groups = [machines, classes].filter((x): x is Section<'combo'> => !!x);
  const machineCodes = [...new Set([...flames.map(s => s.id.slice('defects-'.length)), ...programSections.map(s => s.id.slice('machine-programs-'.length))])].sort();
  const panelCount = machineCodes.length + (overall ? 1 : 0);
  // Reallocate some of the existing page's height to the daily machine cards; no extra page.
  const rows = [...(groups.length ? [{ min: 170, weight: programSections.length ? 0.08 : 0.55 }] : []), ...(panelCount ? [{ min: 220, weight: 1 }] : [])];
  const heights = distribute(bottom - top, rows, gap);
  let y = top, ri = 0;
  if (groups.length) {
    const h = heights[ri++]!, w = (CONTENT.w - gap * (groups.length - 1)) / groups.length;
    groups.forEach((s, i) => groupPanel(g, ctx, { x: CONTENT.x + i * (w + gap), y, w, h }, s, s === machines ? 'cog' : 'layers', s === machines ? c.cat[0]! : c.cat[1]!, s === machines ? 'bars' : 'columns'));
    y += h + gap;
  }
  if (panelCount) {
    const h = heights[ri++]!, w = (CONTENT.w - gap * (panelCount - 1)) / panelCount;
    const box = (i: number): Box => ({ x: CONTENT.x + i * (w + gap), y, w, h });
    if (overall) defectPanel(g, ctx, box(0), overall, 'All included defects', 'triangle-exclamation-point', c.accent);
    machineCodes.forEach((code, i) => {
      const index = i + (overall ? 1 : 0);
      const title = /^SLF0?1$/i.test(code) ? `Flame 1 · ${code}` : /^SLF0?2$/i.test(code) ? `Flame 2 · ${code}` : /^SLO/i.test(code) ? `Bake · ${code}` : `${code} defects`;
      const defects = flames.find(s => s.id === `defects-${code}`);
      const programs = programSections.find(s => s.id === `machine-programs-${code}`);
      const accent = c.cat[2 + index]!;
      if (programs) machineDailyPanel(g, ctx, box(index), defects, programs, title, accent);
      else if (defects) defectPanel(g, ctx, box(index), defects, title, 'flame', accent);
    });
  }
  return page;
}

// Program deep dive ---------------------------------------------------------------------------------

/** Current against prior period for one program: paired bars for Net WL and FGC, rates in text. */
function priorBlock(g: Draw, ctx: Ctx, x: number, y: number, w: number, d: ProgramDetailModel): number {
  const { c } = ctx.id;
  const p = d.previous;
  g.text(x, y + 8, `Compared with ${periodWord(ctx.kind).toLowerCase()}`, 'semibold', 8.4, c.ink);
  if (!p || (p.finished === null && p.net === null)) {
    g.text(x, y + 22, 'No prior cost observations for this program.', 'body', 7.6, c.ink3, { maxWidth: w });
    return 30;
  }
  g.text(x + w, y + 8, `WL % ${pctText(d.rate)} vs ${pctText(p.rate)}`, 'body', 7.4, c.ink2, { anchor: 'end' });
  const rows: [string, number, number | null, string][] = [['Net Workloss', d.net, p.net, c.workloss], ['Finished Goods Cost', d.finished, p.finished, c.finished]];
  let yy = y + 16;
  const labelW = 74, valW = 50, barW = w - labelW - valW - 4;
  for (const [label, cur, prev, color] of rows) {
    const max = Math.max(Math.abs(cur), Math.abs(prev ?? 0), 1);
    g.text(x, yy + 8, label, 'body', 7.2, c.ink2, { maxWidth: labelW - 4 });
    g.rect(x + labelW, yy + 2, Math.max(0.5, (barW * Math.max(0, cur)) / max), 5, color, 1.5);
    g.rect(x + labelW, yy + 9, Math.max(0.5, (barW * Math.max(0, prev ?? 0)) / max), 5, mixHex(color, c.paper, 0.6), 1.5);
    g.text(x + w, yy + 7, compactMoney(cur), 'semibold', 7.2, c.ink, { anchor: 'end' });
    g.text(x + w, yy + 15, prev === null ? '—' : compactMoney(prev), 'body', 7, c.ink3, { anchor: 'end' });
    yy += 20;
  }
  let lx = x;
  lx += g.key(lx, yy + 7, 'bar', c.ink2, 'Current');
  g.key(lx, yy + 7, 'bar', mixHex(c.ink2, c.paper, 0.6), 'Prior');
  return yy + 10 - y;
}

function programCard(g: Draw, ctx: Ctx, b: Box, d: ProgramDetailModel, rank: number): void {
  const { c } = ctx.id;
  const id = ctx.id;
  const pad = ctx.sp.pad + 2;
  g.card(b.x, b.y, b.w, b.h, { accent: c.accent, flat: true });
  const wide = b.w > 360;
  // Header strip: rank, name and class.
  const rt = typeof id.cardRadii === 'number' ? id.cardRadii : id.cardRadii[0];
  const rr = typeof id.cardRadii === 'number' ? id.cardRadii : id.cardRadii[1];
  g.rect(b.x, b.y, b.w, 50, { kind: 'linear', x1: b.x, y1: b.y, x2: b.x + b.w, y2: b.y, stops: [{ offset: 0, color: mixHex(c.accentSoft, c.paper, 0.15) }, { offset: 1, color: mixHex(c.accentSoft, c.paper, 0.65) }] }, [rt, rr, 0, 0]);
  g.text(b.x + pad, b.y + 31, String(rank), id.fonts.display, 22, c.accent);
  const nameX = b.x + pad + 24;
  const nameFont = id.fonts.display === 'serif' ? 'serif' : 'bold';
  const program=splitProgramLabel(d.program,d.classes||'Unclassified');
  const lines = g.lines(program.name, b.w - pad * 2 - 24, nameFont, 11.5, 2);
  lines.forEach((l, i) => g.text(nameX, b.y + (lines.length > 1 ? 19 : 26) + i * 13, l, nameFont, 11.5, c.ink));
  const subtitleW=b.w-pad*2-24;
  const classW=g.text(nameX,b.y+44,program.classLabel,'semibold',9.3,c.ink,{maxWidth:subtitleW});
  if(d.machines&&subtitleW-classW-9>12)g.text(nameX+classW+9,b.y+44,'·  '+d.machines,'body',8,c.ink2,{maxWidth:subtitleW-classW-9});

  const colW = wide ? (b.w - pad * 3) / 2 : b.w - pad * 2;
  const left = b.x + pad, right = wide ? b.x + pad * 2 + colW : left;
  const unH = 40, uy = b.y + b.h - pad - unH;
  // Spread spare height evenly between blocks instead of leaving one empty band.
  const nDef = Math.min(8, d.defects.filter((x) => x.cost > 0).length);
  const hasPrior = !!(d.previous && (d.previous.finished !== null || d.previous.net !== null));
  const natural = 62 + 74 + 42 + 14 + Math.max(1, nDef) * 26 + (hasPrior ? 70 : 30) + unH + pad;
  const flex = wide ? 0 : Math.max(0, Math.min(20, (b.h - natural - 12) / 4));
  let y = b.y + 62 + flex * 0.5;
  // Metrics grid.
  const metrics: [string, string][] = [
    ['Net Workloss', formatCell(d.net, 'acct')],
    ['Workloss %', formatCell(d.rate, 'pct')],
    ['Finished Goods Cost', formatCell(d.finished, 'money')],
    ['Affected quantity', num(Math.max(0, d.affectedQty))],
  ];
  const mw = (colW - 8) / 2, mh = 31, metricRows = Math.ceil(metrics.length / 2);
  metrics.forEach(([label, value], i) => {
    const mx = left + (i % 2) * (mw + 8), my = y + Math.floor(i / 2) * (mh + 4);
    g.text(mx, my + 8, label, 'body', 7.4, c.ink3, { maxWidth: mw });
    const big = i < 2;
    g.text(mx, my + 22, value, big ? id.fonts.numeric : 'semibold', big ? 13.5 : 10, c.ink, { maxWidth: mw });
  });
  y += metricRows * (mh + 4) + 4 + flex;
  // Quantities.
  const good = Math.max(0, d.goodQty), affected = Math.max(0, d.affectedQty);
  g.text(left, y + 8, 'Good vs affected quantity', 'semibold', 8.4, c.ink);
  const share = good + affected > 0 ? affected / (good + affected) : null;
  g.text(left + colW, y + 8, share !== null ? `${pctText(share, 1)} affected` : '', 'body', 7.4, c.ink3, { anchor: 'end' });
  splitBar(g, left, y + 13, colW, 7, good, affected, c.good, c.over);
  g.text(left, y + 30, `Good ${num(good)}`, 'body', 7.6, c.ink2);
  g.text(left + colW, y + 30, `Affected ${num(affected)}`, 'body', 7.6, c.ink2, { anchor: 'end' });
  y += 42 + flex;
  // Defects.
  let dy = wide ? b.y + 62 : y;
  const defects = d.defects.filter((x) => x.cost > 0);
  const total = defects.reduce((n, x) => n + x.cost, 0);
  g.text(right, dy + 8, 'Included defect cost', 'semibold', 8.4, c.ink);
  g.text(right + colW, dy + 8, money(total), 'semibold', 8.4, c.ink, { anchor: 'end' });
  dy += 14;
  const priorH = d.previous && (d.previous.finished !== null || d.previous.net !== null) ? 70 : 30;
  const defBottom = wide ? uy - 10 : uy - 10 - priorH - 8;
  const rowH = 26;
  if (!defects.length) { g.text(right, dy + 10, 'No included positive defect cost.', 'body', 8, c.ink3); dy += 18; }
  else {
    const rows = defects.slice(0, Math.max(1, Math.min(8, Math.floor((defBottom - dy) / rowH))));
    rankedBars(g, { x: right, y: dy, w: colW, h: rows.length * rowH }, rows.map((x) => ({ label: x.code, value: x.cost, color: ctx.defects.get(x.code), valueText: compactMoney(x.cost), detail: `${num(x.quantity)} qty` })), ctx.chart, { rowH, valueW: 54, max: Math.max(...rows.map((x) => x.cost), 1) });
    dy += rows.length * rowH;
    if (rows.length < defects.length) { g.text(right, dy + 6, `${defects.length - rows.length} more defects in Excel and CSV`, 'body', 7, c.ink3); dy += 10; }
  }
  // Prior comparison: under the quantities (wide) or under the defects (narrow).
  priorBlock(g, ctx, left, wide ? y + 4 : Math.min(dy + 12 + flex, uy - priorH - 4), colW, d);
  // Unexplained (salmon).
  const ux = b.x + pad, uw = b.w - pad * 2;
  g.rect(ux, uy, uw, unH, c.unexplainedSoft, Math.min(8, id.radius.card));
  g.rect(ux, uy + 6, 3, unH - 12, c.unexplained, 1.5);
  g.text(ux + 10, uy + 13, 'Unexplained cost', 'semibold', 7.8, c.unexplainedInk);
  g.text(ux + 10, uy + 31, formatCell(d.unexplained, 'acct'), id.fonts.numeric, 13, c.ink, { maxWidth: uw / 2 - 12 });
  g.text(ux + uw - 10, uy + 13, 'Unexplained %', 'semibold', 7.8, c.unexplainedInk, { anchor: 'end' });
  g.text(ux + uw - 10, uy + 31, formatCell(d.unexplainedRate, 'pct'), id.fonts.numeric, 13, c.ink, { anchor: 'end' });
}

/** Full-width program card, used when one or two programs share a page. */
function programRow(g: Draw, ctx: Ctx, b: Box, d: ProgramDetailModel, rank: number): void {
  const { c } = ctx.id;
  const id = ctx.id;
  const pad = ctx.sp.pad + 3;
  g.card(b.x, b.y, b.w, b.h, { accent: c.accent, flat: true });
  const zone = (b.w - pad * 4) / 3.1;
  const lx = b.x + pad, mx = lx + zone + pad, rx = mx + zone + pad, rw = b.x + b.w - pad - rx;
  const top = b.y + pad;
  // Identity zone.
  g.rect(b.x, b.y, zone + pad * 1.5, b.h, { kind: 'linear', x1: b.x, y1: b.y, x2: b.x, y2: b.y + b.h, stops: [{ offset: 0, color: mixHex(c.accentSoft, c.paper, 0.2) }, { offset: 1, color: mixHex(c.accentSoft, c.paper, 0.8) }] }, typeof id.cardRadii === 'number' ? [id.cardRadii, 0, 0, id.cardRadii] : [id.cardRadii[0], 0, 0, id.cardRadii[3]]);
  g.text(lx, top + 22, String(rank), id.fonts.display, 24, c.accent);
  const nameFont = id.fonts.display === 'serif' ? 'serif' : 'bold';
  const program=splitProgramLabel(d.program,d.classes||'Unclassified');
  const lines = g.lines(program.name, zone - 28, nameFont, 13, 2);
  lines.forEach((l, i) => g.text(lx + 26, top + 14 + i * 15, l, nameFont, 13, c.ink));
  const subtitleY=top+18+lines.length*15;
  const classW=g.text(lx+26,subtitleY,program.classLabel,'semibold',9.3,c.ink,{maxWidth:zone-28});
  if(d.machines&&zone-37-classW>12)g.text(lx+35+classW,subtitleY,'·  '+d.machines,'body',8,c.ink2,{maxWidth:zone-37-classW});
  const metrics: [string, string][] = [
    ['Net Workloss', formatCell(d.net, 'acct')], ['Workloss %', formatCell(d.rate, 'pct')],
    ['Finished Goods Cost', formatCell(d.finished, 'money')], ['Affected quantity', num(Math.max(0, d.affectedQty))],
  ];
  const gy = top + 30 + lines.length * 15;
  const mh = Math.max(30, Math.min(48, (b.y + b.h - pad - gy) / 2)), mw = (zone - 8) / 2;
  metrics.forEach(([label, value], i) => {
    const x = lx + (i % 2) * (mw + 8), y = gy + Math.floor(i / 2) * mh;
    g.text(x, y + 9, label, 'body', 7.4, c.ink3, { maxWidth: mw });
    g.text(x, y + 24, value, i < 2 ? id.fonts.numeric : 'semibold', i < 2 ? 14 : 10.5, c.ink, { maxWidth: mw });
  });
  // Middle zone: quantities, prior comparison, unexplained.
  const good = Math.max(0, d.goodQty), affected = Math.max(0, d.affectedQty);
  const share = good + affected > 0 ? affected / (good + affected) : null;
  g.text(mx, top + 8, 'Good vs affected quantity', 'semibold', 8.4, c.ink);
  g.text(mx + zone, top + 8, share !== null ? `${pctText(share, 1)} affected` : '', 'body', 7.4, c.ink3, { anchor: 'end' });
  splitBar(g, mx, top + 14, zone, 8, good, affected, c.good, c.over);
  g.text(mx, top + 32, `Good ${num(good)}`, 'body', 7.6, c.ink2);
  g.text(mx + zone, top + 32, `Affected ${num(affected)}`, 'body', 7.6, c.ink2, { anchor: 'end' });
  const unH = 42, uy = b.y + b.h - pad - unH;
  priorBlock(g, ctx, mx, top + 48 + Math.max(0, (uy - top - 48 - 70 - 10) / 2), zone, d);
  g.rect(mx, uy, zone, unH, c.unexplainedSoft, Math.min(8, id.radius.card));
  g.rect(mx, uy + 6, 3, unH - 12, c.unexplained, 1.5);
  g.text(mx + 10, uy + 14, 'Unexplained cost', 'semibold', 7.8, c.unexplainedInk);
  g.text(mx + 10, uy + 32, formatCell(d.unexplained, 'acct'), id.fonts.numeric, 13.5, c.ink, { maxWidth: zone / 2 - 12 });
  g.text(mx + zone - 10, uy + 14, 'Unexplained %', 'semibold', 7.8, c.unexplainedInk, { anchor: 'end' });
  g.text(mx + zone - 10, uy + 32, formatCell(d.unexplainedRate, 'pct'), id.fonts.numeric, 13.5, c.ink, { anchor: 'end' });
  g.line(rx - pad / 2, top, rx - pad / 2, b.y + b.h - pad, c.line, 0.6);
  // Right zone: defects.
  const defects = d.defects.filter((x) => x.cost > 0);
  const total = defects.reduce((n, x) => n + x.cost, 0);
  g.text(rx, top + 8, 'Included defect cost', 'semibold', 8.4, c.ink);
  g.text(rx + rw, top + 8, money(total), 'semibold', 8.4, c.ink, { anchor: 'end' });
  const avail = b.y + b.h - pad - (top + 18);
  if (!defects.length) g.text(rx, top + 30, 'No included positive defect cost.', 'body', 8, c.ink3);
  else {
    const rows = defects.slice(0, Math.max(1, Math.min(8, Math.floor(avail / 24))));
    const rowH = Math.min(34, avail / rows.length);
    rankedBars(g, { x: rx, y: top + 18, w: rw, h: rows.length * rowH }, rows.map((x) => ({ label: x.code, value: x.cost, color: ctx.defects.get(x.code), valueText: compactMoney(x.cost), detail: `${num(x.quantity)} qty` })), ctx.chart, { rowH, valueW: 58, max: Math.max(...rows.map((x) => x.cost), 1) });
    if (rows.length < defects.length) g.text(rx, b.y + b.h - pad + 4, `${defects.length - rows.length} more defects in Excel and CSV`, 'body', 7, c.ink3);
  }
}

function programPages(ctx: Ctx, first: boolean): ScenePage[] {
  const details = ctx.input.report.sections.filter((s): s is Section<'program-detail'> => s.kind === 'program-detail');
  if (!details.length) return [];
  const pages: ScenePage[] = [];
  // Three per page at most: 1, 2, 3, then 2 + 2 and 3 + 2.
  const groups: Section<'program-detail'>[][] = details.length <= 3 ? [details] : details.length === 4 ? [details.slice(0, 2), details.slice(2)] : [details.slice(0, 3), details.slice(3)];
  let rank = 0;
  groups.forEach((group, gi) => {
    const { page, g } = newPage(ctx, groups.length > 1 ? `Priority programs ${gi + 1}` : 'Priority programs');
    const top = first && gi === 0 ? coverHeader(g, ctx) : pageHeader(g, ctx, 'Program review', `Priority programs ${rank + 1}–${rank + group.length} of ${details.length}`);
    const gap = ctx.sp.gap + 2, n = group.length;
    const h = FOOTER_Y - 8 - top;
    if (n <= 2) {
      // One or two programs: full-width cards stacked, so the page reads left to right without empty columns.
      // A single program takes the height its content needs (defect rows set it), not the whole page.
      const need = (d: ProgramDetailModel) => 70 + Math.min(8, Math.max(3, d.defects.filter((x) => x.cost > 0).length)) * 34;
      const ch = n === 1 ? Math.min(h, Math.max(280, need(group[0]!.detail))) : (h - gap) / 2;
      group.forEach((s, i) => programRow(g, ctx, { x: CONTENT.x, y: top + i * (ch + gap), w: CONTENT.w, h: ch }, s.detail, ++rank));
    } else {
      const w = (CONTENT.w - gap * (n - 1)) / n;
      group.forEach((s, i) => programCard(g, ctx, { x: CONTENT.x + i * (w + gap), y: top, w, h }, s.detail, ++rank));
    }
    pages.push(page);
  });
  return pages;
}

/** Section ids drawn by the designed pages; the rest go to the detail appendix (Detailed profile). */
export const DESIGNED_SECTIONS = new Set(['kpis', 'rolling-28-kpis', 'rolling-28-trend', 'period-trend', 'fgc-history', 'daily-program-chart', 'period-program-chart', 'daily-machine-chart', 'daily-class-chart', 'period-machine-chart', 'period-class-chart', 'daily-defect-chart', 'period-defect-chart']);
export const isDesigned = (s: ReportSection) => DESIGNED_SECTIONS.has(s.id) || s.id.startsWith('defects-') || s.id.startsWith('machine-programs-') || s.kind === 'program-detail';

export function worklossPages(frame: FrameContext, input: WorklossInput): ScenePage[] {
  const ctx: Ctx = { ...frame, input, sp: spacing(input.options.density), chart: input.options.chart, defects: new EntityColors(frame.id.colors.cat.slice(0, 7).concat([mixHex(frame.id.colors.cat[0]!, frame.id.colors.cat[1]!, 0.5)]), frame.id.colors.neutral) };
  // Fix defect colours in ranking order so the same defect keeps its colour on every page.
  const pre = frame.kind === 'daily' ? 'daily' : 'period';
  for (const s of input.lookup) if (s.kind === 'bars' && (s.id === `${pre}-defect-chart` || s.id.startsWith('defects-'))) s.items.forEach((i) => ctx.defects.get(i.label));
  const pages: ScenePage[] = [];
  const exec = executivePage(ctx);
  if (exec) pages.push(exec);
  const drivers = driversPage(ctx, !pages.length);
  if (drivers) pages.push(drivers);
  pages.push(...programPages(ctx, !pages.length));
  return pages;
}
