import { DEFAULT_APPEARANCE, type Appearance } from '@/features/appearance/appearance';
import type { Report, ReportSection } from '@/services/reports/model';
import { composeReport, reportScenePdf } from '@/services/reports/presentation/compose';
import { resolvePrintOptions, type PrintProfile } from '@/services/reports/presentation/options';
import type { SceneNode } from '@/services/reports/presentation/scene';
import { nodeReportFonts } from './report-fonts';

let fonts: ReturnType<typeof nodeReportFonts> | null = null;

/** Composes and exports a report exactly as Report Center does, with the bundled fonts read from disk. */
export function printReport(report: Report, o: { style?: Appearance['style']; profile?: PrintProfile; lookup?: readonly ReportSection[]; prefs?: Partial<Appearance> } = {}) {
  fonts ??= nodeReportFonts();
  const options = resolvePrintOptions({ ...DEFAULT_APPEARANCE, ...o.prefs, style: o.style ?? 'glass' }, { profile: o.profile ?? 'executive' });
  const scene = composeReport({ report, lookup: o.lookup, options, measurer: fonts.measurer });
  const bytes = reportScenePdf(scene, fonts.binaries, report);
  const texts = (nodes: readonly SceneNode[]): string[] => nodes.flatMap((n) => (n.t === 'text' ? [n.text] : n.t === 'group' ? texts(n.children) : []));
  const pageTexts = scene.pages.map((p) => texts(p.nodes).join('\n'));
  const raw = new TextDecoder('latin1').decode(bytes);
  return { scene, bytes, text: pageTexts.join('\n'), pageTexts, pages: scene.pages.length, pdfPages: (raw.match(/\/Type\s*\/Page\b/g) ?? []).length };
}
