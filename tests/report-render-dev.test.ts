import { mkdirSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, it } from 'vitest';
import { loadDemoData } from '@/repositories/demo.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { generateDemoDataset } from '@/services/demo/generator';
import { buildReport, type ReportContext } from '@/services/reports/builders';
import type { ReportKind } from '@/services/reports/model';
import { composeReport, reportScenePdf } from '@/services/reports/presentation/compose';
import { resolvePrintOptions } from '@/services/reports/presentation/options';
import { pageToSvg } from '@/services/reports/presentation/svg';
import { DEFAULT_APPEARANCE } from '@/features/appearance/appearance';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import { nodeReportFonts } from './helpers/report-fonts';

/** Writes real PDFs and SVG pages for visual review when WMS_RENDER_DIR is set (skipped otherwise). */
const OUT = process.env.WMS_RENDER_DIR;
const ANCHOR = '2026-11-30';
let ctx: ReportContext;
describe.skipIf(!OUT)('render reports for review', () => {
  beforeAll(async () => {
    const db = await freshDb();
    await loadDemoData(db, generateDemoDataset(ANCHOR));
    ctx = { db, filter: { from: ANCHOR, to: ANCHOR, machineIds: [], programIds: [], classIds: [] }, cfg, targets: await listTargets(db, '2026-12-01'), latestProductionDate: ANCHOR, today: '2026-12-01', fiscalYearStartMonth: 1 };
  });
  it('writes files', async () => {
    const fonts = nodeReportFonts();
    const styles = (process.env.WMS_STYLES ?? 'glass').split(',');
    const kinds = (process.env.WMS_KINDS ?? 'daily').split(',') as ReportKind[];
    const profile = (process.env.WMS_PROFILE ?? 'executive') as 'executive' | 'detailed';
    mkdirSync(OUT!, { recursive: true });
    for (const kind of kinds) {
      const report = await buildReport(ctx, { kind, date: ANCHOR, header: { title: '', plant: 'Leon plant', author: 'Process Engineering', notes: '' } });
      for (const style of styles) {
        const options = resolvePrintOptions({ ...DEFAULT_APPEARANCE, style: style as typeof DEFAULT_APPEARANCE.style }, { profile });
        const scene = composeReport({ report, options, measurer: fonts.measurer });
        const bytes = reportScenePdf(scene, fonts.binaries, report);
        writeFileSync(`${OUT}/${kind}-${style}-${profile}.pdf`, bytes);
        scene.pages.forEach((p, i) => writeFileSync(`${OUT}/${kind}-${style}-${profile}-p${i + 1}.svg`, pageToSvg(p, `p${i}`)));
        console.log(kind, style, profile, scene.pages.length, 'pages', bytes.length, 'bytes');
      }
    }
  });
});

/** Edge cases for visual review: 0, 1, 2 and 5 programs, long names, negative costs and missing days. */
describe.skipIf(!OUT || !process.env.WMS_EDGE)('render edge cases for review', () => {
  it('writes files', async () => {
    const db = await freshDb();
    await loadDemoData(db, generateDemoDataset(ANCHOR));
    const c: ReportContext = { db, filter: { from: ANCHOR, to: ANCHOR, machineIds: [], programIds: [], classIds: [] }, cfg, targets: await listTargets(db, '2026-12-01'), latestProductionDate: ANCHOR, today: '2026-12-01', fiscalYearStartMonth: 1 };
    const base = await buildReport(c, { kind: 'daily', date: ANCHOR, header: { title: '', plant: 'Leon plant', author: 'Process Engineering', notes: '' } });
    const fonts = nodeReportFonts();
    const det = base.sections.filter((s) => s.kind === 'program-detail');
    const first = det[0]!;
    const make = (n: number, name: (i: number) => string, tweak?: (d: typeof first) => typeof first) => {
      const progs = Array.from({ length: n }, (_, i) => { const p = { ...first, id: `pd-${i}`, detail: { ...first.detail, program: name(i) } } as typeof first; return tweak ? tweak(p) : p; });
      return { ...base, sections: [...base.sections.filter((s) => s.kind !== 'program-detail').map((s) => (s.id === 'daily-program-chart' && s.kind === 'bars' ? { ...s, items: progs.map((p, i) => ({ label: p.kind === 'program-detail' ? p.detail.program : '', value: 900 - i * 120, marker: 0.3 - i * 0.04 })) } : s)), ...progs] };
    };
    const long = (i: number) => `DOOR PANEL UPPER INSERT WITH ACOUSTIC BACKING AND EXTENDED REVISION ${i + 1} – CUSTOMER PROGRAM 2027`;
    const unbroken = (i: number) => `HM23-PACKAGE-TRAY-REAR-LEFT-ACOUSTIC-PANEL-ASSEMBLY-REV${i + 1}-PANORAMIC`;
    const cases: [string, typeof base][] = [
      ['p0', make(0, (i) => `P${i}`)],
      ['p1-long-negative', make(1, long, (p) => (p.kind === 'program-detail' ? { ...p, detail: { ...p.detail, net: -1234.56, unexplained: -87.2, unexplainedRate: -0.004 } } : p))],
      ['p2', make(2, (i) => ['BR44-HEADLINER', 'HM23-PACKAGE-TRAY'][i]!)],
      ['p5-long', make(5, long)],
      ['p3-unbroken', make(3, unbroken)],
      ['p2-unbroken', make(2, unbroken)],
    ];
    const trend = base.sections.find((s) => s.id === 'rolling-28-trend');
    if (trend && trend.kind === 'combo') cases.push(['gaps', { ...base, sections: base.sections.map((s) => (s === trend ? { ...trend, points: trend.points.filter((_, i) => i % 4 !== 1 && i % 7 !== 3) } : s)) }]);
    for (const [name, r] of cases) for (const style of ['glass', 'blueprint'] as const) {
      const scene = composeReport({ report: r, options: resolvePrintOptions({ ...DEFAULT_APPEARANCE, style }), measurer: fonts.measurer });
      writeFileSync(`${OUT}/edge-${name}-${style}.pdf`, reportScenePdf(scene, fonts.binaries, r));
      console.log(name, style, scene.pages.length);
    }
  });
});
