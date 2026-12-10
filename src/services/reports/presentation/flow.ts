import { format, parseISO } from 'date-fns';
import { formatCell } from '../format';
import { splitProgramLabel } from '../program-label';
import type { Cell, FocusCardModel, KpiItem, ReportColumn, ReportSection, ValueFormat } from '../model';
import { compactMoney, pctText, rankedBars, weeklyCombo, type Box, type ChartStyle } from './charts';
import { CONTENT, FOOTER_Y, coverHeader, newPage, pageHeader, type FrameContext } from './frame';
import type { IconName } from './icon-data';
import type { Draw } from './kit';
import { spacing, type PrintOptions } from './options';
import { mixHex, type ScenePage } from './scene';

/**
 * Flow layout for every other section: KPI grids, charts, ranked bars, tables, focus cards and text, placed in
 * reading order with real measured heights. Half-width sections pair up; long tables and lists continue on the
 * next page with their header repeated; nothing gets a fixed height or a smaller type size to fit.
 */
interface Block {
  half?: boolean;
  height(w: number): number;
  draw(g: Draw, b: Box): void;
  /** Splits a long block so the head fits the available height; null when it cannot split usefully. */
  split?(w: number, avail: number): [Block, Block] | null;
  /** Starts a new page before this block. */
  breakBefore?: boolean;
}

interface FlowCtx extends FrameContext { sp: ReturnType<typeof spacing>; chart: ChartStyle; profile: PrintOptions['profile']; entity?: { get(label: string): string } }

const TITLE_H = 24;
const isNum = (f: ValueFormat) => f !== 'text' && f !== 'date';
const iconFor = (s: ReportSection): IconName => {
  const t = `${s.id} ${s.title}`.toLowerCase();
  if (t.includes('action')) return 'clipboard-list';
  if (t.includes('project') || t.includes('saving')) return 'folder-kanban';
  if (t.includes('investigation')) return 'microscope';
  if (t.includes('defect')) return 'triangle-exclamation-point';
  if (t.includes('machine')) return 'cog';
  if (t.includes('class')) return 'layers';
  if (t.includes('program')) return 'boxes';
  if (t.includes('daily') || t.includes('week') || t.includes('month')) return 'calendar-range';
  if (s.kind === 'kpis') return 'gauge';
  if (s.kind === 'combo') return 'chart-column';
  return 'file-text';
};

function noteHeight(ctx: FlowCtx, g: Draw | null, note: string | undefined, w: number): number {
  if (!note || ctx.profile !== 'detailed') return 0;
  const lines = g ? g.lines(note, w, 'body', 7.2, 3).length : Math.min(3, Math.ceil((note.length * 3.6) / w));
  return 6 + lines * 9.5;
}
function drawNote(ctx: FlowCtx, g: Draw, note: string | undefined, x: number, y: number, w: number): void {
  if (!note || ctx.profile !== 'detailed') return;
  g.para(x, y + 10, note, w, 'body', 7.2, ctx.id.colors.ink3, 9.5, 3);
}

// KPI grid --------------------------------------------------------------------------------------------

function kpiBlock(ctx: FlowCtx, g0: Draw, s: Extract<ReportSection, { kind: 'kpis' }>): Block {
  const tileH = 58;
  const perRow = (w: number) => Math.max(1, Math.min(5, Math.floor((w + ctx.sp.gap) / (148 + ctx.sp.gap))));
  const rowsFor = (w: number) => Math.ceil(s.items.length / perRow(w));
  return {
    breakBefore: s.breakBefore,
    height: (w) => TITLE_H + rowsFor(w) * (tileH + ctx.sp.gap) - ctx.sp.gap + noteHeight(ctx, g0, s.note, w),
    draw(g, b) {
      const { c } = ctx.id;
      g.title(b.x, b.y, b.w, s.title, iconFor(s), c.accent);
      const n = perRow(b.w), gap = ctx.sp.gap, tw = (b.w - gap * (n - 1)) / n;
      s.items.forEach((it: KpiItem, i) => {
        const x = b.x + (i % n) * (tw + gap), y = b.y + TITLE_H + Math.floor(i / n) * (tileH + gap);
        g.card(x, y, tw, tileH, { flat: true });
        g.text(x + 10, y + 15, it.label, 'body', 7.8, c.ink2, { maxWidth: tw - 20 });
        const vw = g.text(x + 10, y + 35, formatCell(it.value, it.format), ctx.id.fonts.numeric, ctx.id.fonts.numeric === 'serif' ? 15 : 14, c.ink, { maxWidth: tw - 20 });
        if (it.tone === 'bad' || it.tone === 'good') g.circle(x + 16 + vw, y + 31, 2.6, it.tone === 'bad' ? c.over : c.good);
        if (it.sub) g.text(x + 10, y + 49, it.sub, 'body', 7.2, c.ink3, { maxWidth: tw - 20 });
      });
      drawNote(ctx, g, s.note, b.x, b.y + TITLE_H + rowsFor(b.w) * (tileH + gap) - gap, b.w);
    },
  };
}

// Combo chart -------------------------------------------------------------------------------------------

function comboBlock(ctx: FlowCtx, g0: Draw, s: Extract<ReportSection, { kind: 'combo' }>): Block {
  const chartH = s.half ? 170 : 190;
  const label = (l: string) => (/^\d{4}-\d{2}-\d{2}$/.test(l) ? format(parseISO(l), 'MMM d') : /^\d{4}-\d{2}$/.test(l) ? format(parseISO(`${l}-01`), 'MMM yyyy') : l);
  return {
    half: s.half,
    height: (w) => TITLE_H + (s.headline ? 14 : 0) + chartH + noteHeight(ctx, g0, s.note, w) + 16,
    draw(g, b) {
      const { c } = ctx.id;
      g.title(b.x, b.y, b.w, s.title, iconFor(s), c.workloss, `${s.bar.label} · ${s.line.label}`);
      let y = b.y + TITLE_H;
      if (s.headline) { g.text(b.x, y + 8, s.headline, 'semibold', 8, c.ink2, { maxWidth: b.w }); y += 14; }
      if (!s.points.length) g.text(b.x, y + 20, 'No observations in this window.', 'body', 8.5, c.ink3);
      else weeklyCombo(g, { x: b.x, y, w: b.w, h: chartH }, s.points.map((p) => ({ label: label(p.label), bar: p.bar, line: p.line, target: p.target, partial: p.partial })), ctx.chart,
        { bar: c.workloss, line: c.rate, over: c.over, target: c.target }, s.bar.format === 'money' || s.bar.format === 'acct' ? compactMoney : (v) => formatCell(v, s.bar.format));
      let lx = b.x;
      const ly = y + chartH + 12;
      lx += g.key(lx, ly, 'bar', c.workloss, s.bar.label);
      if (s.points.some((p) => p.target !== undefined && p.target !== null)) { lx += g.key(lx, ly, 'bar', c.over, 'Above target'); }
      lx += g.key(lx, ly, 'line', c.rate, s.line.label);
      if (s.points.some((p) => p.target !== undefined && p.target !== null)) g.key(lx, ly, 'dash', c.target, 'Target');
      if (s.verdict) g.text(b.x + b.w, ly, s.verdict.text, 'semibold', 7.6, c.ink2, { anchor: 'end', maxWidth: b.w * 0.4 });
      drawNote(ctx, g, s.note, b.x, ly + 2, b.w);
    },
  };
}

// Ranked bars ---------------------------------------------------------------------------------------------

function barsBlock(ctx: FlowCtx, g0: Draw, s: Extract<ReportSection, { kind: 'bars' }>, items = s.items, cont = false): Block {
  const rowH = 27;
  const head = TITLE_H + (s.headline && !cont ? 14 : 0);
  const self: Block = {
    half: s.half,
    height: (w) => head + Math.max(1, items.length) * rowH + noteHeight(ctx, g0, s.note, w) + 4,
    draw(g, b) {
      const { c } = ctx.id;
      g.title(b.x, b.y, b.w, cont ? `${s.title} (continued)` : s.title, iconFor(s), c.accent, s.markerLabel);
      let y = b.y + TITLE_H;
      if (s.headline && !cont) { g.text(b.x, y + 8, s.headline, 'semibold', 8, c.ink2, { maxWidth: b.w }); y += 14; }
      if (!items.length) { g.text(b.x, y + 14, 'No items.', 'body', 8.5, c.ink3); return; }
      const max = Math.max(...s.items.map((i) => Math.max(0, i.value)), 1);
      rankedBars(g, { x: b.x, y, w: b.w, h: items.length * rowH }, items.map((i) => ({
        label: i.label, value: i.value, color: i.highlight || !s.items.some((x) => x.highlight) ? c.cat[0]! : mixHex(c.cat[0]!, c.paper, 0.45), valueText: formatCell(i.value, s.format),
        detail: i.marker !== undefined && i.marker !== null ? formatCell(i.marker, s.markerFormat ?? 'pct') : undefined, sub: i.sub,
      })), ctx.chart, { max, rowH, valueW: 84 });
      drawNote(ctx, g, s.note, b.x, y + items.length * rowH, b.w);
    },
    split(_w, avail) {
      const fit = Math.floor((avail - head - 4) / rowH);
      if (fit < 3 || fit >= items.length) return null;
      return [barsBlock(ctx, g0, { ...s, note: undefined }, items.slice(0, fit), cont), barsBlock(ctx, g0, s, items.slice(fit), true)];
    },
  };
  return self;
}

// Tables --------------------------------------------------------------------------------------------------

interface TableLayout { widths: number[]; headLines: string[][]; headH: number }
function tableLayout(g: Draw, cols: readonly ReportColumn[], rows: readonly Record<string, Cell>[], w: number): TableLayout {
  const pad = 10;
  const natural = cols.map((col) => {
    const cells = rows.slice(0, 300).map((r) => g.width(formatCell(r[col.key] ?? null, col.format), 'body', 7.6));
    const head = Math.min(g.width(col.label + (col.pending ? ' *' : ''), 'semibold', 7.2), isNum(col.format) ? 70 : 90);
    return Math.max(head, ...cells, 18) + pad;
  });
  const total = natural.reduce((a, b) => a + b, 0);
  let widths = natural;
  if (total > w) {
    // Numbers keep their width; text columns share what is left (truncated with an ellipsis).
    const numW = natural.reduce((s, v, i) => s + (isNum(cols[i]!.format) ? v : 0), 0);
    const textCols = cols.filter((c) => !isNum(c.format)).length;
    const left = Math.max(textCols * 50, w - numW);
    const textNatural = natural.reduce((s, v, i) => s + (isNum(cols[i]!.format) ? 0 : v), 0) || 1;
    widths = natural.map((v, i) => (isNum(cols[i]!.format) ? v : Math.max(50, (v / textNatural) * left)));
    const sum = widths.reduce((a, b) => a + b, 0);
    if (sum > w) widths = widths.map((v) => (v * w) / sum);
  } else {
    // Spare room goes to text columns, or evenly when all columns are numeric.
    const spare = w - total;
    const textIdx = cols.map((c, i) => (!isNum(c.format) ? i : -1)).filter((i) => i >= 0);
    widths = natural.map((v, i) => v + (textIdx.length ? (textIdx.includes(i) ? spare / textIdx.length : 0) : spare / cols.length));
  }
  const headLines = cols.map((col, i) => g.lines(col.label + (col.pending ? ' *' : ''), widths[i]! - pad, 'semibold', 7.2, 2));
  const headH = Math.max(...headLines.map((l) => l.length)) > 1 ? 24 : 16;
  return { widths, headLines, headH };
}

function tableBlock(ctx: FlowCtx, g0: Draw, s: Extract<ReportSection, { kind: 'table' }>, rows = s.rows, cont = false, withSummary = true): Block {
  const rowH = ctx.sp.row;
  const layout = (w: number) => tableLayout(g0, s.columns, s.rows, w);
  const bodyH = (w: number) => layout(w).headH + Math.max(1, rows.length) * rowH + (withSummary && s.summary ? rowH + 2 : 0);
  return {
    height: (w) => TITLE_H + bodyH(w) + (cont ? 0 : noteHeight(ctx, g0, s.note, w)) + 4,
    draw(g, b) {
      const { c } = ctx.id;
      const L = layout(b.w);
      g.title(b.x, b.y, b.w, cont ? `${s.title} (continued)` : s.title, iconFor(s), c.accent, cont ? undefined : `${s.rows.length} rows`);
      let y = b.y + TITLE_H;
      g.rect(b.x, y, b.w, L.headH, mixHex(c.surface2, c.paper, 0.15), Math.min(4, ctx.id.radius.card));
      let x = b.x;
      s.columns.forEach((col, i) => {
        const w = L.widths[i]!, right = isNum(col.format);
        L.headLines[i]!.forEach((line, k) => g.text(right ? x + w - 5 : x + 5, y + 10.5 + k * 8.5 - (L.headLines[i]!.length === 1 && L.headH > 16 ? -4 : 0), line, 'semibold', 7.2, c.ink2, { anchor: right ? 'end' : 'start' }));
        x += w;
      });
      y += L.headH;
      if (!rows.length) { g.text(b.x + 5, y + rowH - 5, 'No rows.', 'body', 7.8, c.ink3); return; }
      const toneDot = !!s.tone;
      rows.forEach((r, ri) => {
        if (ri % 2 === 1) g.rect(b.x, y, b.w, rowH, mixHex(c.surface2, c.paper, 0.6));
        const tone = s.tone?.(r) ?? null;
        let cx = b.x;
        s.columns.forEach((col, i) => {
          const w = L.widths[i]!, right = isNum(col.format);
          let off = 5;
          if (i === 0 && toneDot && tone) { g.circle(cx + 7, y + rowH / 2, 2.4, tone === 'bad' ? c.over : c.good); off = 13; }
          g.text(right ? cx + w - 5 : cx + off, y + rowH / 2 + 2.7, formatCell(r[col.key] ?? null, col.format), 'body', 7.6, c.ink, { anchor: right ? 'end' : 'start', maxWidth: w - off - 5 });
          cx += w;
        });
        y += rowH;
      });
      g.line(b.x, y, b.x + b.w, y, c.lineStrong, 0.6);
      if (withSummary && s.summary) {
        let cx = b.x;
        s.columns.forEach((col, i) => {
          const w = L.widths[i]!, right = isNum(col.format);
          g.text(right ? cx + w - 5 : cx + 5, y + rowH / 2 + 4, formatCell(s.summary![col.key] ?? null, col.format), 'semibold', 7.6, c.ink, { anchor: right ? 'end' : 'start', maxWidth: w - 10 });
          cx += w;
        });
        y += rowH + 2;
      }
      if (!cont || !withSummary) drawNote(ctx, g, s.note, b.x, y, b.w);
    },
    split(w, avail) {
      const head = TITLE_H + layout(w).headH;
      const fit = Math.floor((avail - head - 4) / rowH);
      if (fit < 3 || fit >= rows.length) return null;
      return [tableBlock(ctx, g0, { ...s, note: undefined }, rows.slice(0, fit), cont, false), tableBlock(ctx, g0, s, rows.slice(fit), true, withSummary)];
    },
  };
}

// Text ----------------------------------------------------------------------------------------------------

function textBlock(ctx: FlowCtx, g0: Draw, title: string, lines: readonly string[]): Block {
  const lh = 11.5;
  const count = (w: number) => lines.reduce((n, l) => n + g0.lines(l, w, 'body', 8.4).length, 0) + Math.max(0, lines.length - 1) * 0.4;
  return {
    height: (w) => TITLE_H + count(w) * lh + 6,
    draw(g, b) {
      g.title(b.x, b.y, b.w, title, 'file-text', ctx.id.colors.accent);
      let y = b.y + TITLE_H + 6;
      for (const l of lines) { y += g.para(b.x, y, l, b.w, 'body', 8.4, ctx.id.colors.ink2, lh) + lh * 0.4; }
    },
  };
}

// Focus card (Executive Summary) ------------------------------------------------------------------------------

function focusBlock(ctx: FlowCtx, card: FocusCardModel, title: string): Block {
  return {
    height: () => 246,
    draw(g, b) {
      const { c } = ctx.id;
      const pad = ctx.sp.pad;
      // The defect keeps its drill-down colour on its focus card.
      const dc = card.defect && ctx.entity ? ctx.entity.get(card.defect) : c.workloss;
      g.card(b.x, b.y, b.w, b.h, { accent: card.defect && ctx.entity ? dc : c.accent });
      if (card.defect && ctx.entity) g.rect(b.x + pad, b.y + pad + 1, 3, 9, dc, 1.5);
      g.text(b.x + pad + (card.defect && ctx.entity ? 8 : 0), b.y + pad + 8, card.eyebrow || title, 'semibold', 7.8, c.ink3, { maxWidth: b.w * 0.5 });
      const program=splitProgramLabel(card.program);
      g.text(b.x+pad,b.y+pad+26,program.name,ctx.id.fonts.display,15,c.ink,{maxWidth:b.w*.45});
      g.text(b.x+pad,b.y+pad+40,program.classLabel,'semibold',9.3,c.ink,{maxWidth:b.w*.45});
      g.text(b.x+pad,b.y+pad+51,card.context,'body',8,c.ink2,{maxWidth:b.w*.45});
      const lw = b.w * 0.46 - pad;
      const mw = (lw - 8) / 2;
      card.metrics.slice(0, 4).forEach((m, i) => {
        const mx = b.x + pad + (i % 2) * (mw + 8), my = b.y + pad + 63 + Math.floor(i / 2) * 40;
        g.rect(mx, my, mw, 34, mixHex(c.surface2, c.paper, 0.4), 6);
        g.text(mx + 8, my + 12, m.label, 'body', 7.2, c.ink3, { maxWidth: mw - 16 });
        g.text(mx + 8, my + 27, formatCell(m.value, m.format), ctx.id.fonts.numeric, 11.5, c.ink, { maxWidth: mw - 16 });
      });
      let y = b.y + pad + 151;
      g.circle(b.x + pad + 3, y - 3, 3, card.trend.tone === 'bad' ? c.over : card.trend.tone === 'good' ? c.good : c.neutral);
      y += g.para(b.x + pad + 10, y, card.trend.text, lw - 10, 'body', 8, c.ink2, 10.5, 1) + 4;
      g.text(b.x + pad, y + 4, 'Root cause', 'semibold', 8, c.ink);
      y += 14 + g.para(b.x + pad, y + 14, card.rootCause || 'Not documented yet.', lw, 'body', 8, c.ink2, 10.5, Math.max(1, Math.floor((b.y + b.h - pad - y - 14) / 10.5)));
      const rx = b.x + b.w * 0.46 + pad, rw = b.w * 0.54 - pad * 2;
      weeklyCombo(g, { x: rx, y: b.y + pad + 6, w: rw, h: 112 }, card.chart.points.map((p) => ({ label: /^\d{4}-\d{2}-\d{2}$/.test(p.label) ? format(parseISO(p.label), 'MMM d') : p.label, bar: p.bar, line: p.line, target: p.target, partial: p.partial })), ctx.chart, { bar: dc, line: c.rate, over: c.over, target: c.target, strip: card.chart.line.label.startsWith('Defect') ? 'Def. %' : undefined });
      let ay = b.y + pad + 132;
      g.text(rx, ay, card.actions.length ? 'Actions' : 'No actions linked yet', 'semibold', 8, c.ink);
      card.actions.slice(0, 3).forEach((a) => {
        ay += 13;
        g.circle(rx + 3, ay - 3, 2.4, a.tone === 'bad' ? c.over : a.tone === 'good' ? c.good : c.neutral);
        g.text(rx + 10, ay, `${a.code} ${a.title}`, 'body', 7.8, c.ink2, { maxWidth: rw * 0.62 });
        g.text(rx + rw, ay, [a.owner, a.due, a.status].filter(Boolean).join(' · '), 'body', 7.2, c.ink3, { anchor: 'end', maxWidth: rw * 0.36 });
      });
      if (card.orders.rows.length) {
        ay += 16;
        g.text(rx, ay, `Orders (${card.orders.rows.length}; full list in Excel and CSV)`, 'semibold', 8, c.ink);
        card.orders.rows.slice(0, Math.max(1, Math.floor((b.y + b.h - pad - ay - 4) / 12))).forEach((r) => {
          ay += 12;
          g.text(rx, ay, card.orders.columns.slice(0, 4).map((col) => formatCell(r[col.key] ?? null, col.format)).join('  ·  '), 'body', 7.4, c.ink2, { maxWidth: rw });
        });
      }
      if (card.investigation) g.text(b.x + b.w - pad, b.y + pad + 8, `Investigation ${card.investigation.code}`, 'semibold', 7.8, c.accent, { anchor: 'end' });
    },
  };
}

// Engine --------------------------------------------------------------------------------------------------------

export function sectionBlocks(ctx: FlowCtx, g0: Draw, sections: readonly ReportSection[]): Block[] {
  const out: Block[] = [];
  for (const s of sections) {
    if (s.kind === 'kpis') out.push(kpiBlock(ctx, g0, s));
    else if (s.kind === 'combo') out.push(comboBlock(ctx, g0, s));
    else if (s.kind === 'bars') out.push(barsBlock(ctx, g0, s));
    else if (s.kind === 'table') out.push(tableBlock(ctx, g0, s));
    else if (s.kind === 'text') out.push(textBlock(ctx, g0, s.title, s.lines));
    else if (s.kind === 'focus') out.push(focusBlock(ctx, s.card, s.title));
    else if (s.kind === 'program-detail') {
      const d = s.detail;
      out.push(textBlock(ctx, g0, s.title, [`Net Workloss ${formatCell(d.net, 'acct')} · Workloss ${pctText(d.rate)} · FGC ${formatCell(d.finished, 'money')} · Unexplained ${formatCell(d.unexplained, 'acct')} (${pctText(d.unexplainedRate)})`]));
    }
  }
  return out;
}

export function flowPages(frame: FrameContext, options: PrintOptions, sections: readonly ReportSection[], o: { cover: boolean; title: string; note?: string; extra?: Block[]; entity?: FlowCtx['entity'] }): ScenePage[] {
  const ctx: FlowCtx = { ...frame, sp: spacing(options.density), chart: options.chart, profile: options.profile, entity: o.entity };
  const pages: ScenePage[] = [];
  let g!: Draw, y = 0;
  const bottom = FOOTER_Y - 6;
  const start = (first: boolean) => {
    const p = newPage(ctx, first && o.cover ? 'Summary' : o.title);
    g = p.g;
    y = first && o.cover ? coverHeader(g, ctx) : pageHeader(g, ctx, o.title, o.note);
    pages.push(p.page);
  };
  const measureG = newPage(ctx, '').g;
  const queue = [...(o.extra ?? []), ...sectionBlocks(ctx, measureG, sections)];
  if (!queue.length) return [];
  start(true);
  const gap = ctx.sp.gap + 4;
  const capacity = bottom - (PAGE_TOP_CONT());
  while (queue.length) {
    const b = queue.shift()!;
    if (b.breakBefore && y > PAGE_TOP_CONT() + 1) start(false);
    // Pair consecutive half-width blocks.
    if (b.half && queue[0]?.half) {
      const b2 = queue.shift()!;
      const w = (CONTENT.w - gap) / 2;
      const h = Math.max(b.height(w), b2.height(w));
      if (y + h > bottom && y > PAGE_TOP_CONT() + 1) start(false);
      b.draw(g, { x: CONTENT.x, y, w, h });
      b2.draw(g, { x: CONTENT.x + w + gap, y, w, h });
      y += h + gap;
      continue;
    }
    const w = CONTENT.w;
    const h = b.height(w);
    if (y + h <= bottom) { b.draw(g, { x: CONTENT.x, y, w, h }); y += h + gap; continue; }
    const parts = b.split?.(w, bottom - y);
    if (parts) { queue.unshift(...parts); const [head] = parts; queue.shift(); head.draw(g, { x: CONTENT.x, y, w, h: head.height(w) }); start(false); continue; }
    if (y > PAGE_TOP_CONT() + 1) start(false);
    if (h > capacity) {
      const p2 = b.split?.(w, bottom - y);
      if (p2) { queue.unshift(p2[1]); p2[0].draw(g, { x: CONTENT.x, y, w, h: p2[0].height(w) }); start(false); continue; }
    }
    b.draw(g, { x: CONTENT.x, y, w, h: Math.min(h, bottom - y) });
    y += h + gap;
  }
  return pages;
}

/** Content top of a continuation page (header height is fixed). */
function PAGE_TOP_CONT(): number {
  return 22 + 40 + 12;
}

export type { Block };
