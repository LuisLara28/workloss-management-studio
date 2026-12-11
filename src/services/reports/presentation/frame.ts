import { format, parseISO } from 'date-fns';
import { conversionNote, date as fmtDate } from '@/utils/format';
import type { ReportSource } from '../model';
import { Draw } from './kit';
import type { Measurer } from './fonts';
import type { PrintIdentity } from './identity';
import { drawMotif } from './motifs';
import { mixHex, rectPath, type ScenePage } from './scene';
import type { ReportHeader, ReportKind } from '../model';
import { REPORT_INFO } from '../model';

/** Motifs with strong strokes that would cross the header text. */
const DENSE = new Set(['grid', 'gauge', 'scanlines', 'circuit', 'network', 'twill', 'tiles']);

/** A4 landscape in points. */
export const PAGE = { w: 842, h: 595, margin: 26, top: 22, bottom: 20 } as const;
export const CONTENT = { x: PAGE.margin, w: PAGE.w - PAGE.margin * 2 } as const;
/** Y where the footer starts; content must end above it. */
export const FOOTER_Y = PAGE.h - PAGE.bottom - 10;

export interface FrameContext {
  id: PrintIdentity;
  m: Measurer;
  kind: ReportKind;
  header: ReportHeader;
}

export function newPage(ctx: FrameContext, label: string): { page: ScenePage; g: Draw } {
  const g = new Draw(ctx.id, ctx.m);
  return { page: { width: PAGE.w, height: PAGE.h, label, background: ctx.id.colors.paper, nodes: g.nodes }, g };
}

const d = (iso: string, pattern: string) => format(parseISO(iso), pattern);
/** Headline date of the report and a second line describing the window. */
export function periodText(kind: ReportKind, h: ReportHeader): { main: string; sub: string } {
  const p = h.period;
  const generated = h.generatedAt ? d(h.generatedAt.slice(0, 10), 'MMM d, yyyy') : '';
  if (!p) return { main: generated, sub: 'Status on the generation date' };
  if (kind === 'daily') return { main: d(p.from, 'MMM d, yyyy'), sub: d(p.from, 'EEEE') };
  const sameYear = p.from.slice(0, 4) === p.to.slice(0, 4);
  const range = `${d(p.from, sameYear ? 'MMM d' : 'MMM d, yyyy')} – ${d(p.to, 'MMM d, yyyy')}`;
  const days = Math.round((parseISO(p.to).getTime() - parseISO(p.from).getTime()) / 86400000) + 1;
  if (kind === 'monthly') return { main: d(p.to, 'MMMM yyyy'), sub: `${range} · ${days} days` };
  return { main: range, sub: `${days} calendar days` };
}

/** Full header of the first page. Returns the y where content can start. */
export function coverHeader(g: Draw, ctx: FrameContext): number {
  const { id, header: h } = ctx;
  const { c } = id;
  const x = PAGE.margin, y = PAGE.top, w = CONTENT.w, hh = 76;
  const when = periodText(ctx.kind, h);
  const meta = [h.plant, h.author ? `Prepared by ${h.author}` : '', h.filters].filter(Boolean).join('  ·  ');
  const titleFont = id.fonts.display;
  const titleSize = titleFont === 'serif' ? 25 : titleFont === 'monoBold' ? 19 : 22;
  const kind = id.header.kind;
  const ink = id.header.ink, sub = id.header.subInk;
  if (kind === 'editorial') {
    g.clip(rectPath(x + w * 0.5, y, w * 0.5 - 160, hh - 8), (m) => drawMotif(m, 'editorial', x + w * 0.42, y, w * 0.58 - 160, hh - 8, { ink: c.ink, alt: c.rate, strength: 0.7 }));
    g.text(x, y + 30, h.title, titleFont, titleSize, c.ink, { maxWidth: w * 0.56 });
    g.text(x, y + 49, meta, 'body', 8.6, c.ink2, { maxWidth: w * 0.6 });
    if (h.notes) g.text(x, y + 62, h.notes, 'body', 8.2, c.ink3, { maxWidth: w * 0.6 });
    g.text(x + w, y + 28, when.main, titleFont, 15, c.ink, { anchor: 'end' });
    g.text(x + w, y + 42, when.sub, 'body', 8.6, c.ink2, { anchor: 'end' });
    g.rect(x, y + hh - 6, w, 2.6, c.ink);
    g.rect(x, y + hh - 1.6, w, 0.6, c.ink);
    return y + hh + 10;
  }
  if (kind === 'split') {
    const lw = w * 0.42;
    g.rect(x, y, lw, hh, id.header.stops[0]!.color);
    g.text(x + 16, y + 34, h.title, titleFont, titleSize, '#ffffff', { maxWidth: lw - 28, spacing: id.tracking });
    g.text(x + 16, y + 53, when.sub, 'body', 8.6, mixHex('#ffffff', id.header.stops[0]!.color, 0.2), { maxWidth: lw - 28 });
    g.clip(rectPath(x + w - 170, y, 170, hh), (m) => drawMotif(m, 'swiss', x + w - 300, y, 300, hh, { ink: c.ink, alt: id.header.stops[0]!.color, strength: 0.8 }));
    g.text(x + lw + 16, y + 32, when.main, titleFont, 20, c.ink, { maxWidth: w - lw - 200, spacing: id.tracking });
    g.text(x + lw + 16, y + 50, meta, 'body', 8.4, c.ink2, { maxWidth: w - lw - 200 });
    if (h.notes) g.text(x + lw + 16, y + 63, h.notes, 'body', 8, c.ink3, { maxWidth: w - lw - 200 });
    g.rect(x, y + hh, w, 2.2, c.ink);
    return y + hh + 12;
  }
  const bandW = kind === 'tiles' ? w * 0.64 : w;
  const r = Math.min(id.radius.card + 2, 18);
  const stops = id.header.stops;
  const grad = { kind: 'linear' as const, x1: x, y1: y, x2: x + bandW, y2: y + hh * 0.4, stops };
  g.rect(x, y, bandW, hh, grad, r);
  // Dense motifs stop before the date block so the headline date stays clean.
  const mx = x + bandW * (kind === 'tiles' ? 0.3 : 0.36);
  const mEnd = kind === 'tiles' || !DENSE.has(id.motif) ? x + bandW : x + bandW - 150;
  g.clip(rectPath(x, y, bandW, hh, r), (m) => drawMotif(m, id.motif, mx, y, mEnd - mx, hh, { ink: id.header.motifInk, alt: id.header.motifAlt }));
  g.text(x + 20, y + 33, h.title, titleFont, titleSize, ink, { maxWidth: bandW * 0.55, spacing: titleFont === 'monoBold' ? -0.4 : 0 });
  g.text(x + 20, y + 51, meta, 'body', 8.6, sub, { maxWidth: bandW * 0.58 });
  if (h.notes) g.text(x + 20, y + 64, h.notes, 'body', 8.2, sub, { maxWidth: bandW * 0.58, opacity: 0.92 });
  if (kind === 'tiles') {
    const tx = x + bandW + 8, tw = w - bandW - 8, th = (hh - 8) / 2;
    g.rect(tx, y, tw, th, mixHex(c.cat[1]!, c.paper, 0.8), r);
    g.text(tx + 14, y + 22, when.main, titleFont, 13, c.ink, { maxWidth: tw - 28 });
    g.rect(tx, y + th + 8, tw, th, mixHex(c.cat[2]!, c.paper, 0.82), r);
    g.text(tx + 14, y + th + 8 + 21, when.sub, 'semibold', 9, c.ink2, { maxWidth: tw - 28 });
  } else {
    g.text(x + bandW - 20, y + 32, when.main, titleFont, titleFont === 'serif' ? 17 : 15, ink, { anchor: 'end', spacing: titleFont === 'monoBold' ? -0.3 : 0 });
    g.text(x + bandW - 20, y + 47, when.sub, 'body', 8.6, sub, { anchor: 'end' });
  }
  return y + hh + 10;
}

/** Compact header for the following pages. Returns the y where content can start. */
export function pageHeader(g: Draw, ctx: FrameContext, title: string, note?: string): number {
  const { id, header: h } = ctx;
  const { c } = id;
  const x = PAGE.margin, y = PAGE.top, w = CONTENT.w, hh = 40;
  const when = periodText(ctx.kind, h);
  const right = title === REPORT_INFO[ctx.kind].label ? when.main : `${REPORT_INFO[ctx.kind].label} · ${when.main}`;
  const font = id.fonts.display;
  const size = font === 'serif' ? 17 : font === 'monoBold' ? 13.5 : 15;
  if (id.header.kind === 'editorial' || id.header.kind === 'split') {
    if (id.header.kind === 'split') g.rect(x, y + 6, 6, 22, id.header.stops[0]!.color);
    const tx = id.header.kind === 'split' ? x + 14 : x;
    g.text(tx, y + 24, title, font, size, c.ink, { maxWidth: w * 0.6, spacing: id.tracking });
    if (note) g.text(tx, y + 36, note, 'body', 8, c.ink3, { maxWidth: w * 0.6 });
    g.text(x + w, y + 22, right, 'body', 8.4, c.ink2, { anchor: 'end' });
    g.rect(x, y + hh, w, id.header.kind === 'split' ? 2 : 1.6, c.ink);
    return y + hh + 12;
  }
  const r = Math.min(id.radius.card, 12);
  g.rect(x, y, w, hh, { kind: 'linear', x1: x, y1: y, x2: x + w, y2: y, stops: id.header.stops }, r);
  const end = DENSE.has(id.motif) ? x + w - 190 : x + w;
  g.clip(rectPath(x, y, w, hh, r), (m) => drawMotif(m, id.motif, x + w * 0.46, y, end - x - w * 0.46, hh, { ink: id.header.motifInk, alt: id.header.motifAlt, strength: 0.8 }, 11));
  g.text(x + 16, y + 25.5, title, font, size, id.header.ink, { maxWidth: w * 0.5, spacing: font === 'monoBold' ? -0.3 : 0 });
  if (note) g.text(x + 16 + g.width(title, font, size) + 12, y + 25, note, 'body', 8.2, id.header.subInk, { maxWidth: w * 0.3 });
  g.text(x + w - 16, y + 24.5, right, 'semibold', 8.6, id.header.ink, { anchor: 'end' });
  return y + hh + 10;
}

/** One line on the data behind the period: coverage, newest export and last import. */
export function sourceNote(s: ReportSource | undefined): string {
  if (!s) return '';
  const parts = [`Data: production on ${s.daysWithData} of ${s.daysInPeriod} day${s.daysInPeriod === 1 ? '' : 's'}`];
  if (s.lastDay && s.firstDay) parts[0] += ` (${fmtDate(s.firstDay)} – ${fmtDate(s.lastDay)})`;
  if (s.newestSnapshot) parts.push(`newest Cognos export ${fmtDate(s.newestSnapshot)}`);
  if (s.lastImport) parts.push(`last import ${fmtDate(s.lastImport.slice(0, 10))}`);
  return parts.join(', ');
}

/** Footer on every page, written once the page count is known. */
export function footer(g: Draw, ctx: FrameContext, index: number, total: number): void {
  const { c } = ctx.id;
  const y = PAGE.h - PAGE.bottom;
  g.line(PAGE.margin, y - 9, PAGE.w - PAGE.margin, y - 9, c.line, 0.6);
  const stamp = ctx.header.generatedAt ? `Generated ${ctx.header.generatedAt.replace('T', ' ').slice(0, 16)} UTC` : '';
  g.text(PAGE.margin, y + 1, ['Workloss Management Studio', REPORT_INFO[ctx.kind].label, stamp, conversionNote()].filter(Boolean).join('  ·  '), 'body', 7.2, c.ink3, { maxWidth: CONTENT.w - 80 });
  const source = sourceNote(ctx.header.source);
  if (source) g.text(PAGE.margin, y + 10, source, 'body', 6.6, c.ink3, { maxWidth: CONTENT.w - 80 });
  g.text(PAGE.w - PAGE.margin, y + 1, `Page ${index + 1} of ${total}`, 'semibold', 7.2, c.ink3, { anchor: 'end' });
}
