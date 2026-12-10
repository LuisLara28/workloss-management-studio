import { formatCell } from '../format';
import { splitProgramLabel } from '../program-label';
import type { BarItem, KpiItem, ReportSection, Tone } from '../model';
import { compactMoney, pctText, rankedBars, weeklyCombo, type Box, type ChartStyle, type RankRow, type WeekSlot } from './charts';
import { CONTENT, FOOTER_Y, coverHeader, newPage, pageHeader, type FrameContext } from './frame';
import type { IconName } from './icon-data';
import { distribute, type Draw } from './kit';
import { spacing, type PrintOptions } from './options';
import { mixHex, polyline, type ScenePage } from './scene';
import type { EntityColors } from './workloss';

/**
 * Executive Summary: two designed pages. Performance (closed month and week, month and week to date, the monthly and
 * weekly Net Workloss and Finished Goods Cost charts) and the drill-down from plant loss to recurrent defects. Focus
 * cards and appendices follow in the flow layout. Values come only from the report model.
 */
type Section<K extends ReportSection['kind']> = Extract<ReportSection, { kind: K }>;

export interface ExecutiveInput {
  sections: readonly ReportSection[];
  options: PrintOptions;
  /** Defect colours shared with the focus cards. */
  defects: EntityColors;
}

interface Ctx extends FrameContext { input: ExecutiveInput; sp: ReturnType<typeof spacing>; chart: ChartStyle }

export const EXECUTIVE_DESIGNED = new Set(['closed', 'monthly', 'weekly', 'executive-fgc-monthly', 'executive-fgc-weekly', 'drill-kpis', 'machines', 'classes', 'recurrent', 'executive-program-contribution']);

function find<K extends ReportSection['kind']>(sections: readonly ReportSection[], id: string, kind: K): Section<K> | undefined {
  const s = sections.find((x) => x.id === id);
  return s && s.kind === kind ? (s as Section<K>) : undefined;
}
const toneColor = (ctx: Ctx, t: Tone | null | undefined) => (t === 'bad' ? ctx.id.colors.over : t === 'good' ? ctx.id.colors.good : ctx.id.colors.neutral);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// Page 1: performance ----------------------------------------------------------------------------------------

function periodCard(g: Draw, ctx: Ctx, b: Box, k: KpiItem, accent: string, icon: IconName): void {
  const { c } = ctx.id;
  const pad = ctx.sp.pad;
  g.card(b.x, b.y, b.w, b.h, { accent });
  g.chip(icon, b.x + pad, b.y + pad - 1, 18, accent);
  g.text(b.x + pad + 25, b.y + pad + 11.5, k.label, 'semibold', 8.4, c.ink2, { maxWidth: b.w - pad * 2 - 25 });
  const numFont = ctx.id.fonts.numeric;
  const size = numFont === 'serif' ? 22 : numFont === 'monoBold' || numFont === 'mono' ? 18 : 20.5;
  const valueY = b.y + pad + 36;
  const vw = g.text(b.x + pad, valueY, formatCell(k.value, k.format), numFont, size, c.ink, { maxWidth: b.w * 0.55 });
  // The builder writes "Net Workloss $x" or "$x; vs <reference period> <rate>": amount first, comparison second.
  const [amount, versus] = (k.sub ?? '').split('; ');
  if (amount) g.text(b.x + pad + vw + 8, valueY - 1, amount.startsWith('$') || amount.startsWith('-$') ? `Net WL ${amount}` : amount.replace('Net Workloss', 'Net WL'), 'body', 7.6, c.ink2, { maxWidth: b.w - pad * 2 - vw - 8 });
  const by = b.y + b.h - pad + 1;
  g.line(b.x + pad, valueY + 8, b.x + b.w - pad, valueY + 8, c.line, 0.5);
  if (versus) {
    g.circle(b.x + pad + 3, by - 2.8, 2.8, toneColor(ctx, k.subTone));
    g.text(b.x + pad + 10, by, versus, 'body', 7.4, c.ink2, { maxWidth: b.w - pad * 2 - 10 });
  } else {
    g.text(b.x + pad, by, 'Complete period', 'body', 7.4, c.ink3, { maxWidth: b.w - pad * 2 });
  }
}

function comboPanel(g: Draw, ctx: Ctx, b: Box, s: Section<'combo'>, color: string, icon: IconName): void {
  const { c } = ctx.id;
  const pad = ctx.sp.pad;
  g.card(b.x, b.y, b.w, b.h, { accent: color });
  const fgc = s.bar.label.startsWith('Finished');
  const keys: [Parameters<Draw['key']>[2], string, string][] = [['bar', color, fgc ? 'FGC' : 'Net Workloss'], ['line', c.rate, 'Workloss %']];
  const kw = keys.map(([k, , l]) => (k === 'bar' ? 11 : 15) + g.width(l, 'body', 7.5) + 10);
  const title = `${s.title.split(':')[0]} ${fgc ? 'Finished Goods Cost' : 'Net Workloss'}`;
  g.title(b.x + pad, b.y + pad, b.w - pad * 2 - kw.reduce((a, v) => a + v, 0), title, icon, color);
  let kx = b.x + b.w - pad - kw.reduce((a, v) => a + v, 0) + 10;
  keys.forEach(([k, col, l], i) => { g.key(kx, b.y + pad + 12, k, col, l); kx += kw[i]!; });
  const verdictH = s.verdict ? 16 : 0;
  const slots: WeekSlot[] = s.points.map((p) => ({ label: p.label.replace(/ (MTD|WTD)$/, '\n$1'), bar: p.bar, line: p.line, target: p.target, partial: p.partial }));
  const chart: Box = { x: b.x + pad, y: b.y + pad + 28, w: b.w - pad * 2, h: b.h - pad * 2 - 28 - verdictH };
  if (slots.length) weeklyCombo(g, chart, slots, ctx.chart, { bar: color, line: c.rate, over: c.over, target: c.target }, s.bar.format === 'money' ? compactMoney : compactMoney);
  else g.text(chart.x + chart.w / 2, chart.y + chart.h / 2, 'No production in these periods', 'body', 8.5, c.ink3, { anchor: 'middle' });
  if (s.verdict) {
    const y = b.y + b.h - pad;
    const tc = toneColor(ctx, s.verdict.tone);
    g.rect(b.x + pad, y - 10.5, b.w - pad * 2, 15, mixHex(tc, c.paper, 0.9), 4);
    g.circle(b.x + pad + 8, y - 3, 2.8, tc);
    // "Last 2 closed months: Oct 3.93% > Nov 3.17%. Improving: Workloss % lower -0.76 pp" in a shorter form.
    const text = s.verdict.text.replace(/^Last 2 closed \w+: /, '').replace(/ > /g, ' → ').replace(/\. (Improving|Worsening): Workloss % (lower|higher) /, '  ·  $1 ').replace(/\.$/, '');
    g.text(b.x + pad + 15, y, text, 'semibold', 7.5, c.ink2, { maxWidth: b.w - pad * 2 - 22 });
  }
}

function performancePage(ctx: Ctx): ScenePage | null {
  const s = ctx.input.sections;
  const closed = find(s, 'closed', 'kpis');
  const pairs: [Section<'combo'> | undefined, Section<'combo'> | undefined, string, IconName][] = [
    [find(s, 'monthly', 'combo'), find(s, 'weekly', 'combo'), ctx.id.colors.workloss, 'banknote'],
    [find(s, 'executive-fgc-monthly', 'combo'), find(s, 'executive-fgc-weekly', 'combo'), ctx.id.colors.finished, 'factory'],
  ];
  const rowsWanted = pairs.filter(([a, b]) => a || b);
  if (!closed && !rowsWanted.length) return null;
  const { page, g } = newPage(ctx, 'Performance');
  const top = coverHeader(g, ctx);
  const gap = ctx.sp.gap;
  const rows: { min: number; weight: number; draw: (b: Box) => void }[] = [];
  if (closed) {
    const { c } = ctx.id;
    const accents = [c.cat[0]!, c.cat[1]!, c.cat[2]!, c.cat[3] ?? c.accent];
    const icons: IconName[] = ['calendar-range', 'calendar-range', 'activity', 'activity'];
    rows.push({ min: 80, weight: 0.02, draw: (b) => {
      const n = closed.items.length, w = (b.w - gap * (n - 1)) / Math.max(1, n);
      closed.items.forEach((k, i) => periodCard(g, ctx, { x: b.x + i * (w + gap), y: b.y, w, h: b.h }, k, accents[i % 4]!, icons[i % 4]!));
    } });
  }
  for (const [a, b2, color, icon] of rowsWanted) {
    rows.push({ min: 150, weight: 1, draw: (b) => {
      const list = [a, b2].filter((x): x is Section<'combo'> => !!x);
      const w = (b.w - gap * (list.length - 1)) / list.length;
      list.forEach((sec, i) => comboPanel(g, ctx, { x: b.x + i * (w + gap), y: b.y, w, h: b.h }, sec, color, icon));
    } });
  }
  const heights = distribute(FOOTER_Y - 4 - top, rows, gap);
  let y = top;
  rows.forEach((r, i) => { r.draw({ x: CONTENT.x, y, w: CONTENT.w, h: heights[i]! }); y += heights[i]! + gap; });
  return page;
}

// Page 2: drill-down -----------------------------------------------------------------------------------------

function chevron(g: Draw, x: number, y: number, color: string): void {
  g.path(polyline([[x, y - 7], [x + 7, y], [x, y + 7]]), undefined, { color, width: 1.8, join: 'round', cap: 'round' });
}

function drillChain(g: Draw, ctx: Ctx, b: Box, k: Section<'kpis'>): void {
  const { c } = ctx.id;
  const steps: { word: string; icon: IconName; color: string }[] = [
    { word: 'Plant', icon: 'factory', color: c.ink2 },
    { word: 'Machine', icon: 'cog', color: c.cat[0]! },
    { word: 'Class', icon: 'layers', color: c.cat[1]! },
    { word: 'Recurrent defects', icon: 'triangle-exclamation-point', color: c.cat[3] ?? c.accent },
  ];
  const items = k.items.slice(0, 4);
  const arrow = 20, n = items.length;
  const w = (b.w - arrow * (n - 1)) / Math.max(1, n);
  const pad = ctx.sp.pad;
  items.forEach((it, i) => {
    const x = b.x + i * (w + arrow);
    const st = steps[i]!;
    g.card(x, b.y, w, b.h, { accent: st.color, tint: i === n - 1 ? mixHex(st.color, c.paper, 0.93) : undefined });
    g.chip(st.icon, x + pad, b.y + pad - 1, 17, st.color);
    g.text(x + pad + 23, b.y + pad + 11, st.word, 'semibold', 7.6, c.ink3, { maxWidth: w - pad * 2 - 23 });
    g.text(x + pad, b.y + pad + 27, it.label, 'semibold', 8.4, c.ink2, { maxWidth: w - pad * 2 });
    const numFont = ctx.id.fonts.numeric;
    const vy = b.y + pad + 46;
    g.text(x + pad, vy, formatCell(it.value, it.format), numFont, numFont === 'serif' ? 18 : 16.5, c.ink, { maxWidth: w - pad * 2 });
    // Share of the previous step as a bar (machine of plant, classes of machine); the defect step has its own base.
    const parent = i > 0 && i < 3 ? num(items[i - 1]!.value) : 0;
    const share = parent > 0 ? Math.max(0, Math.min(1, num(it.value) / parent)) : null;
    const by = b.y + b.h - pad + 1;
    if (share !== null) {
      const bw = w - pad * 2;
      g.rect(x + pad, vy + 6, bw, 4, mixHex(c.surface2, c.paper, 0.2), 2);
      g.rect(x + pad, vy + 6, Math.max(2, bw * share), 4, st.color, 2);
    }
    if (it.sub) g.text(x + pad, by, it.sub, 'body', 7.2, c.ink3, { maxWidth: w - pad * 2 });
    if (i < n - 1) chevron(g, x + w + arrow / 2 - 3, b.y + b.h / 2, c.ink3);
  });
}

function barsPanel(g: Draw, ctx: Ctx, b: Box, s: Section<'bars'>, icon: IconName, color: (it: BarItem, i: number) => string, maxRows: number): void {
  const { c } = ctx.id;
  const pad = ctx.sp.pad;
  g.card(b.x, b.y, b.w, b.h, { accent: color(s.items[0] ?? { label: '', value: 0 }, 0) });
  const title = s.title.replace(/^0\d /, '');
  g.title(b.x + pad, b.y + pad, b.w - pad * 2, title, icon, color(s.items[0] ?? { label: '', value: 0 }, 0));
  let y = b.y + pad + 26;
  if (s.headline) { g.text(b.x + pad, y + 6, s.headline, 'body', 7.8, c.ink2, { maxWidth: b.w - pad * 2 }); y += 16; }
  const avail = b.y + b.h - pad - y;
  if (!s.items.length) { g.text(b.x + pad, y + 14, 'No data in the 28 days', 'body', 8.5, c.ink3); return; }
  const rowH = Math.min(30, Math.max(22, avail / Math.min(s.items.length, maxRows)));
  const fit = Math.min(s.items.length, maxRows, Math.floor(avail / rowH));
  const fmt = s.format;
  const rows: RankRow[] = s.items.slice(0, fit).map((it, i) => ({
    label: it.label, value: it.value, color: color(it, i), valueText: formatCell(it.value, fmt),
    detail: it.marker === null || it.marker === undefined ? undefined : `${s.markerLabel === 'WL %' ? 'WL ' : ''}${pctText(it.marker, s.markerFormat === 'pct1' ? 1 : 2)}${s.markerLabel && s.markerLabel !== 'WL %' ? ` ${s.markerLabel.toLowerCase()}` : ''}`,
    sub: it.sub,
  }));
  rankedBars(g, { x: b.x + pad, y, w: b.w - pad * 2, h: avail }, rows, ctx.chart, { rowH, valueW: 70, max: Math.max(...s.items.map((x) => Math.max(0, x.value)), 1) });
  if (s.items.length > fit) g.text(b.x + b.w - pad, b.y + b.h - pad + 2, `+${s.items.length - fit} more in Excel and CSV`, 'body', 7, c.ink3, { anchor: 'end' });
}

function programsRow(g: Draw, ctx: Ctx, b: Box, t: Section<'table'>): void {
  const { c } = ctx.id;
  const pad = ctx.sp.pad;
  g.card(b.x, b.y, b.w, b.h, { accent: c.accent });
  g.title(b.x + pad, b.y + pad, b.w - pad * 2, 'Focused programs', 'crosshair', c.accent, 'Contribution to the 28-day Net Workloss of the scope');
  const rows = t.rows.slice(0, 5);
  const gap = 8, y = b.y + pad + 26, h = b.y + b.h - pad - y;
  const w = (b.w - pad * 2 - gap * (rows.length - 1)) / Math.max(1, rows.length);
  const max = Math.max(...rows.map((r) => num(r.net)), 1);
  rows.forEach((r, i) => {
    const x = b.x + pad + i * (w + gap);
    g.rect(x, y, w, h, mixHex(c.surface2, c.paper, 0.45), Math.min(8, ctx.id.radius.card));
    const program=splitProgramLabel(String(r.program??''));
    g.text(x+9,y+14,program.name,'semibold',8.2,c.ink,{maxWidth:w-18});
    g.text(x+9,y+25,program.classLabel,'semibold',8.3,c.ink,{maxWidth:w-18});
    g.text(x + 9, y + 41, formatCell(r.net ?? null, 'acct'), ctx.id.fonts.numeric, 12.5, c.ink, { maxWidth: w * 0.55 });
    g.text(x + w - 9, y + 41, `${pctText(typeof r.share === 'number' ? r.share : null, 1)} of scope`, 'body', 7.2, c.ink3, { anchor: 'end', maxWidth: w * 0.45 });
    g.rect(x + 9, y + 47, w - 18, 3.5, mixHex(c.surface2, c.paper, 0.15), 1.8);
    g.rect(x + 9, y + 47, Math.max(2, ((w - 18) * Math.max(0, num(r.net))) / max), 3.5, c.workloss, 1.8);
    if (h > 64) g.text(x + 9, y + h - 7, `FGC ${formatCell(r.fgc ?? null, 'money')}`, 'body', 7.2, c.ink2, { maxWidth: w - 18 });
  });
}

function drillPage(ctx: Ctx, cover: boolean): ScenePage | null {
  const s = ctx.input.sections;
  const chain = find(s, 'drill-kpis', 'kpis');
  const machines = find(s, 'machines', 'bars');
  const classes = find(s, 'classes', 'bars');
  const recurrent = find(s, 'recurrent', 'bars');
  const programs = find(s, 'executive-program-contribution', 'table');
  if (!chain && !machines && !classes && !recurrent && !programs) return null;
  const { c } = ctx.id;
  const { page, g } = newPage(ctx, 'Drill-down');
  const top = cover ? coverHeader(g, ctx) : pageHeader(g, ctx, 'Drill-down', 'From plant loss to program action, 28 days');
  const gap = ctx.sp.gap;
  const rows: { min: number; weight: number; draw: (b: Box) => void }[] = [];
  if (chain) rows.push({ min: 94, weight: 0.02, draw: (b) => drillChain(g, ctx, b, chain) });
  const panels = [machines, classes, recurrent].filter((x): x is Section<'bars'> => !!x);
  if (panels.length) rows.push({ min: 190, weight: 1, draw: (b) => {
    const share = (x: Section<'bars'>) => (x === recurrent ? 1.45 : 1);
    const total = panels.reduce((a, x) => a + share(x), 0);
    let x0 = b.x;
    const free = b.w - gap * (panels.length - 1);
    for (const p of panels) {
      const w = (free * share(p)) / total;
      const box = { x: x0, y: b.y, w, h: b.h };
      if (p === machines) {
        const any = p.items.some((it) => it.highlight);
        barsPanel(g, ctx, box, p, 'cog', (it) => (!any || it.highlight ? c.cat[0]! : mixHex(c.neutral, c.paper, 0.45)), 7);
      } else if (p === classes) {
        const any = p.items.some((it) => it.highlight);
        barsPanel(g, ctx, box, p, 'layers', (it) => (!any || it.highlight ? c.cat[1]! : mixHex(c.neutral, c.paper, 0.45)), 7);
      } else {
        barsPanel(g, ctx, box, p, 'triangle-exclamation-point', (it, i) => (it.highlight || i < 3 ? ctx.input.defects.get(it.label) : mixHex(c.neutral, c.paper, 0.45)), 8);
      }
      x0 += w + gap;
    }
  } });
  if (programs?.rows.length) rows.push({ min: 104, weight: 0.05, draw: (b) => programsRow(g, ctx, b, programs) });
  const heights = distribute(FOOTER_Y - 4 - top, rows, gap);
  let y = top;
  rows.forEach((r, i) => { r.draw({ x: CONTENT.x, y, w: CONTENT.w, h: heights[i]! }); y += heights[i]! + gap; });
  return page;
}

export function executivePages(frame: FrameContext, input: ExecutiveInput): ScenePage[] {
  const ctx: Ctx = { ...frame, input, sp: spacing(input.options.density), chart: input.options.chart };
  // Defect colours in ranking order, so the focus cards repeat the colour of the drill-down bar.
  const rec = find(input.sections, 'recurrent', 'bars');
  rec?.items.slice(0, 3).forEach((i) => input.defects.get(i.label));
  const pages: ScenePage[] = [];
  const perf = performancePage(ctx);
  if (perf) pages.push(perf);
  const drill = drillPage(ctx, !pages.length);
  if (drill) pages.push(drill);
  return pages;
}
