import { REPORT_INFO, type Report, type ReportSection } from '../model';
import { CONTENT, coverHeader, footer, newPage, type FrameContext } from './frame';
import { flowPages } from './flow';
import type { FontBinaries, Measurer } from './fonts';
import { printIdentity } from './identity';
import { Draw } from './kit';
import type { PrintOptions } from './options';
import { sceneToPdf } from './pdf';
import type { SceneDocument, ScenePage } from './scene';
import { EntityColors, isDesigned, worklossPages } from './workloss';
import { EXECUTIVE_DESIGNED, executivePages } from './executive';
import { mixHex } from './scene';

/**
 * Single entry point of the report presentation engine. The Report Center preview draws the returned scene as SVG
 * and the export writes the same scene to PDF, so what is reviewed is what is printed.
 */
export interface ComposeInput {
  report: Report;
  /** All sections built for the report, also those switched off in Report Center (supporting values only). */
  lookup?: readonly ReportSection[];
  options: PrintOptions;
  measurer: Measurer;
}

const WORKLOSS = new Set(['daily', 'weekly', 'monthly', 'program_trend']);

export function composeReport({ report, lookup, options, measurer }: ComposeInput): SceneDocument {
  const id = printIdentity(options.style, options.mode ?? 'light');
  if (options.material === 'glass') { id.card = 'glass'; id.cardRadii = 12; }
  if (options.material === 'neumorphism') { id.card = 'neumorphism'; id.cardRadii = 12; }
  if (options.material === 'flat') { id.card = 'rule'; id.cardRadii = 0; }
  if (options.material === 'soft-matte') { id.card = 'soft'; id.cardRadii = 10; }
  if (options.material === 'brushed-metal') { id.card = 'metal'; id.cardRadii = 6; }
  const frame: FrameContext = { id, m: measurer, kind: report.kind, header: report.header };
  const measure = new Draw(id, measurer);
  // Notes that do not fit the header are printed in full on a notes block.
  const notesCut = report.header.notes && measure.width(report.header.notes, 'body', 8.2) > CONTENT.w * 0.56;
  const notes: ReportSection[] = notesCut ? [{ id: 'report-notes', title: 'Report notes', kind: 'text', lines: report.header.notes.split(/\n+/) }] : [];
  let pages: ScenePage[];
  if (WORKLOSS.has(report.kind)) {
    pages = worklossPages(frame, { report, lookup: lookup ?? report.sections, options });
    const rest = report.sections.filter((s) => !isDesigned(s));
    if (report.kind === 'program_trend') {
      const core = rest.filter((s) => s.id === 'program-kpis' || s.id === 'programs');
      const trend = flowPages(frame, options, core, { cover: false, title: 'Program trend', note: 'Priority programs by week' });
      pages.splice(1, 0, ...trend);
    }
    const cover = !pages.length;
    if (options.profile === 'detailed') {
      const figures = report.sections.filter((s) => s.kind === 'kpis' && (s.id === 'kpis' || s.id === 'rolling-28-kpis')).map((s) => ({ ...s, title: `All figures: ${s.title}` }));
      const appendix = [...figures, ...rest.filter((s) => report.kind !== 'program_trend' || (s.id !== 'program-kpis' && s.id !== 'programs')), ...notes];
      pages.push(...flowPages(frame, options, appendix, { cover, title: 'Detail and definitions' }));
    } else if (notes.length) {
      pages.push(...flowPages(frame, options, notes, { cover, title: 'Report notes' }));
    }
  } else if (report.kind === 'executive') {
    const c = id.colors;
    const defects = new EntityColors(c.cat.slice(0, 7).concat([mixHex(c.cat[0]!, c.cat[1]!, 0.5)]), c.neutral);
    pages = executivePages(frame, { sections: report.sections, options, defects });
    const rest = report.sections.filter((s) => !EXECUTIVE_DESIGNED.has(s.id));
    pages.push(...flowPages(frame, options, [...rest, ...notes], { cover: !pages.length, title: 'Focus and follow-up', entity: defects }));
  } else {
    pages = flowPages(frame, options, [...report.sections, ...notes], { cover: true, title: REPORT_INFO[report.kind].label });
  }
  if (!pages.length) {
    // Nothing selected: one page with the header and a short explanation, never an empty file.
    const { page, g } = newPage(frame, 'Summary');
    const top = coverHeader(g, frame);
    g.text(CONTENT.x, top + 30, 'No sections are selected for this report.', 'semibold', 11, id.colors.ink);
    g.text(CONTENT.x, top + 48, 'Choose sections in Report Center to include them. Excel and CSV exports list the same selection.', 'body', 9, id.colors.ink3);
    pages.push(page);
  }
  pages.forEach((p, i) => {
    const g = new Draw(id, measurer);
    footer(g, frame, i, pages.length);
    p.nodes.push(...g.nodes);
  });
  return { title: report.header.title || REPORT_INFO[report.kind].label, pages };
}

export function reportScenePdf(scene: SceneDocument, fonts: FontBinaries, report: Report): Uint8Array {
  return sceneToPdf(scene, fonts, { subject: `${REPORT_INFO[report.kind].label}${report.header.period ? ` ${report.header.period.from} to ${report.header.period.to}` : ''}`, author: report.header.author });
}
