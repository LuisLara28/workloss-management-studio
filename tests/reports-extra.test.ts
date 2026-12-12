import { beforeAll, describe, expect, it } from 'vitest';
import { loadDemoData } from '@/repositories/demo.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { saveTbp } from '@/repositories/tbp.repo';
import { periodSums } from '@/repositories/workloss.repo';
import { generateDemoDataset } from '@/services/demo/generator';
import { buildReport, reportPeriod, type ReportContext } from '@/services/reports/builders';
import type { ReportSection } from '@/services/reports/model';
import { reportToCsv } from '@/services/reports/render-tabular';
import { parseTbp } from '@/services/tbp/model';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { printReport } from './helpers/print';
import { freshDb } from './helpers/setup';

const A = '2026-11-30';
const header = { title: '', plant: 'Leon plant', author: 'Process Engineering', notes: '' };
let ctx: ReportContext;
let programs: { id: number; code: string }[];
const kpi = (s: ReportSection[] | undefined, label: string) => {
  const k = s?.find((x) => x.id === 'kpis');
  return k?.kind === 'kpis' ? k.items.find((i) => i.label === label)?.value : undefined;
};

beforeAll(async () => {
  const db = await freshDb();
  await loadDemoData(db, generateDemoDataset(A));
  ctx = { db, filter: { from: A, to: A, machineIds: [], programIds: [], classIds: [] }, cfg, targets: await listTargets(db, '2026-12-01'), latestProductionDate: A, today: '2026-12-01', fiscalYearStartMonth: 1 };
  programs = await db.select('SELECT id, code FROM programs ORDER BY id LIMIT 3');
});

describe('Phase 5 reports', () => {
  it('reports one program over 13 weeks with the same totals as the rest of the app', async () => {
    const p = programs[0]!;
    const r = await buildReport(ctx, { kind: 'program', date: A, header, subject: { programId: p.id } });
    const period = reportPeriod('program', A)!;
    expect(period).toEqual({ from: '2026-09-01', to: A });
    const sums = await periodSums(ctx.db, { ...ctx.filter, ...period, programIds: [p.id] }, cfg);
    expect(kpi(r.sections, 'Net Workloss')).toBeCloseTo(sums.netWorkloss, 6);
    expect(r.sections.some((s) => s.kind === 'program-detail')).toBe(true);
    expect(r.sections.find((s) => s.id === 'program-weekly')?.kind).toBe('combo');
    expect(printReport(r).pageTexts.join('\n')).toContain(p.code);
  });

  it('compares programs on the same period, absolute and normalized', async () => {
    const r = await buildReport(ctx, { kind: 'program_comparison', date: A, header, subject: { programIds: programs.map((p) => p.id) } });
    const t = r.sections.find((s) => s.id === 'compare-table');
    if (t?.kind !== 'table') throw new Error('Missing comparison table');
    expect(t.rows.map((row) => row.program)).toEqual(programs.map((p) => p.code));
    const period = reportPeriod('program_comparison', A)!;
    for (const [i, p] of programs.entries()) expect(t.rows[i]!.net as number).toBeCloseTo((await periodSums(ctx.db, { ...ctx.filter, ...period, programIds: [p.id] }, cfg)).netWorkloss, 6);
    const one = await buildReport(ctx, { kind: 'program_comparison', date: A, header, subject: { programIds: [programs[0]!.id] } });
    expect(one.sections[0]).toMatchObject({ kind: 'text', id: 'choose' });
  });

  it('reports an investigation through its TBP steps, in every format', async () => {
    await saveTbp(ctx.db, 1, parseTbp({ clarify: { statement: 'Plies drift on Flame 2', current: '3.9 %' }, target: { metric: 'WL %', baseline: 3.9, target: 2, unit: '%' } }));
    for (const kind of ['investigation', 'a3'] as const) {
      const r = await buildReport(ctx, { kind, date: A, header, subject: { investigationId: 1 } });
      const text = r.sections.find((s) => s.id === 'clarify');
      expect(text?.kind === 'text' && text.lines.join(' ')).toContain('Plies drift on Flame 2');
      expect(r.header.filters).toBe('Status on the generation date');
      expect(new TextDecoder().decode(reportToCsv(r))).toContain('Plies drift on Flame 2');
    }
  });

  it('reports a project with its savings counted once per month', async () => {
    const r = await buildReport(ctx, { kind: 'project', date: A, header, subject: { projectId: 1 } });
    expect(r.sections[0]!.kind).toBe('kpis');
    expect(typeof kpi(r.sections, 'Verified savings')).toBe('number');
  });

  it('says plainly when there is no productivity data, and covers the month to date', async () => {
    expect(reportPeriod('oee', A)).toEqual({ from: '2026-11-01', to: A });
    for (const kind of ['oee', 'downtime'] as const) {
      const r = await buildReport(ctx, { kind, date: A, header });
      expect(r.sections[0]).toMatchObject({ kind: 'text', id: 'no-data' });
    }
    const p = await buildReport(ctx, { kind: 'productivity', date: A, header });
    expect(kpi(p.sections, 'Net Workloss')).toBeCloseTo((await periodSums(ctx.db, { ...ctx.filter, from: '2026-11-01', to: A }, cfg)).netWorkloss, 6);
  });

  it('builds Rolling 28 Days on the 28 days ending on the report date', async () => {
    const r = await buildReport(ctx, { kind: 'rolling_28', date: A, header });
    expect(r.header.period).toEqual({ from: '2026-11-03', to: A });
    expect(r.sections.length).toBeGreaterThan(3);
  });
});

// Real folder (WMS_PRODUCTIVITY_ROOT): the OEE and Downtime reports on October 2026.
import { existsSync, writeFileSync } from 'node:fs';
import { importProductivity } from '@/services/productivity/importer';
import { flameOeeSums } from '@/repositories/productivity-kpi.repo';
import { eventsDaily } from '@/repositories/productivity-downtime.repo';
import { flameOeeFrom } from '@/services/productivity/kpi';
import { totals } from '@/services/productivity/downtime';
import { diskFiles } from './helpers/productivity-files';

const ROOT = process.env.WMS_PRODUCTIVITY_ROOT;
(ROOT && existsSync(ROOT) ? describe : describe.skip)('productivity reports on the real files', () => {
  it('October: OEE by machine and downtime hours are the figures of OEE Studio and Downtime', async () => {
    const db = await freshDb();
    await importProductivity(db, diskFiles(ROOT!));
    const c: ReportContext = { ...ctx, db };
    const f = { from: '2026-10-01', to: '2026-10-31' };
    const oee = await buildReport(c, { kind: 'oee', date: '2026-10-31', header });
    const table = oee.sections.find((s) => s.id === 'oee-machines');
    if (table?.kind !== 'table') throw new Error('Missing OEE table');
    for (const r of await flameOeeSums(db, f, 'machine')) {
      const row = table.rows.find((x) => x.m === r.machine)!;
      expect(row.a as number).toBeCloseTo(flameOeeFrom(r).availability.value!, 12);
      expect(row.oee as number).toBeCloseTo(flameOeeFrom(r).oee.value!, 12);
    }
    const dt = await buildReport(c, { kind: 'downtime', date: '2026-10-31', header });
    expect(kpi(dt.sections, 'Not planned')).toBeCloseTo(Math.round(totals(await eventsDaily(db, f)).unplanned * 10) / 10, 6);
    writeFileSync('/tmp/report-oee.pdf', printReport(oee, { style: 'immersive-industrial' }).bytes);
    writeFileSync('/tmp/report-downtime.pdf', printReport(dt, { style: 'swiss' }).bytes);
    db.close();
  }, 300_000);
});
