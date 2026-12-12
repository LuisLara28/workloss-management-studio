import { writeFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadDemoData } from '@/repositories/demo.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { generateDemoDataset } from '@/services/demo/generator';
import { periodSums } from '@/repositories/workloss.repo';
import { buildReport, reportPeriod, type ReportContext } from '@/services/reports/builders';
import { REPORT_KINDS, type Report as PrintableReport } from '@/services/reports/model';
import { printReport } from './helpers/print';
import { reportToCsv, reportToXlsx } from '@/services/reports/render-tabular';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';

const ANCHOR = '2026-11-30';
let db: NodeAdapter;
let ctx: ReportContext;
const header = { title: '', plant: 'Leon plant', author: 'Process Engineering', notes: 'Weekly review' };

beforeAll(async () => {
  db = await freshDb();
  await loadDemoData(db, generateDemoDataset(ANCHOR));
  ctx = {
    db,
    filter: { from: ANCHOR, to: ANCHOR, machineIds: [], programIds: [], classIds: [] },
    cfg,
    targets: await listTargets(db, '2026-12-01'),
    latestProductionDate: ANCHOR,
    today: '2026-12-01',
    fiscalYearStartMonth: 1,
  };
});

describe('report periods', () => {
  it('use calendar days ending on the report date', () => {
    expect(reportPeriod('daily', ANCHOR)).toEqual({ from: ANCHOR, to: ANCHOR });
    expect(reportPeriod('weekly', ANCHOR)).toEqual({ from: '2026-11-24', to: ANCHOR });
    expect(reportPeriod('monthly', ANCHOR)).toEqual({ from: '2026-11-01', to: ANCHOR });
    expect(reportPeriod('program_trend', ANCHOR)).toEqual({ from: '2026-11-03', to: ANCHOR });
    expect(reportPeriod('actions', ANCHOR)).toBeNull();
  });
});

describe('report builders', () => {
  it('build every report type with content', async () => {
    const programs = await ctx.db.select<{ id: number }>('SELECT id FROM programs ORDER BY id LIMIT 3');
    const subject = { programId: programs[0]!.id, programIds: programs.map((p) => p.id), investigationId: 1, projectId: 1 };
    for (const kind of REPORT_KINDS) {
      const r = await buildReport(ctx, { kind, date: ANCHOR, header, subject });
      // Without productivity data (the demo has none) these say so in one section.
      expect(r.sections.length, kind).toBeGreaterThan(['oee', 'downtime', 'productivity'].includes(kind) ? 0 : 1);
      expect(r.header.plant).toBe('Leon plant');
      expect(r.header.title.length).toBeGreaterThan(3);
    }
  });

  it('builds every report on an empty database (first run) and writes the three formats', async () => {
    const empty = await freshDb();
    const c: ReportContext = { ...ctx, db: empty, targets: await listTargets(empty, '2026-12-01'), latestProductionDate: null };
    for (const kind of REPORT_KINDS) {
      const r = await buildReport(c, { kind, date: '2026-12-01', header });
      expect(r.sections.length, kind).toBeGreaterThan(0);
      expect(printReport(r).bytes.length, kind).toBeGreaterThan(1000);
      expect(reportToXlsx(r).length, kind).toBeGreaterThan(1000);
      expect(reportToCsv(r).length, kind).toBeGreaterThan(50);
    }
    empty.close();
  });

  it('keeps only the seven requested rolling KPIs in the daily report and includes four charts', async () => {
    const r = await buildReport(ctx, {kind:'daily',date:ANCHOR,header});
    const k = r.sections.find(s=>s.id==='rolling-28-kpis');
    if (k?.kind !== 'kpis') throw new Error('Missing rolling KPIs');
    expect(k.items.map(i=>i.label)).toEqual(['Net Workloss','Workloss %','Finished Goods','Pre-Lam Alloc','Allocated Cost','Unexplained Cost','Unexplained %']);
    for (const id of ['daily-machine-chart','daily-class-chart','daily-program-chart','daily-defect-chart']) {
      expect(['combo','bars']).toContain(r.sections.find(s=>s.id===id)?.kind);
    }
    expect(printReport(r).bytes.length).toBeGreaterThan(1000);
  });

  it('builds separate program pages with real signed unexplained cost and included defects', async () => {
    const r=await buildReport(ctx,{kind:'daily',date:ANCHOR,header});
    expect(r.sections[0]?.id).toBe('rolling-28-kpis');
    const top=r.sections.find(s=>s.id==='daily-program-chart');
    if(top?.kind!=='bars') throw new Error('Missing top programs');
    const pages=r.sections.filter(s=>s.kind==='program-detail');
    expect(pages.map(s=>s.detail.program)).toEqual(top.items.map(i=>i.label));
    for(const s of pages){expect(s.detail.defects.length).toBeLessThanOrEqual(8);expect(s.detail.defects.every(d=>d.cost>0)).toBe(true);expect(s.detail.defects.some(d=>d.code==='GP12')).toBe(false);}
    expect(printReport(r).bytes.length).toBeGreaterThan(1000);
  });

  it('reports the same 28-day numbers as the Workloss queries in the executive drill-down', async () => {
    const r = await buildReport(ctx, { kind: 'executive', date: ANCHOR, header });
    const f = { ...ctx.filter, from: '2026-11-03', to: ANCHOR };
    const plant = await periodSums(db, f, cfg);
    const kpis = r.sections.find((s) => s.id === 'drill-kpis')!;
    expect(kpis.kind).toBe('kpis');
    if (kpis.kind !== 'kpis') return;
    expect(kpis.items[0]!.value).toBeCloseTo(plant.netWorkloss, 6);
    const machines = r.sections.find((s) => s.id === 'machines')!;
    if (machines.kind !== 'bars') throw new Error('machines');
    // The machine under review is the largest one by default, and its figure is the machine KPI.
    const top = [...machines.items].sort((a, b) => b.value - a.value)[0]!;
    expect(machines.items.find((i) => i.highlight)?.label).toBe(top.label);
    expect(kpis.items[1]!.value).toBeCloseTo(top.value, 6);
    // Navigating to another machine rebuilds the drill-down for it.
    const other = machines.items.find((i) => !i.highlight && i.drill?.type === 'machine')!;
    const r2 = await buildReport(ctx, { kind: 'executive', date: ANCHOR, header, executive: { machineId: other.drill!.type === 'machine' ? other.drill!.id : null } });
    const m2 = r2.sections.find((s) => s.id === 'machines')!;
    if (m2.kind !== 'bars') throw new Error('machines');
    expect(m2.items.find((i) => i.highlight)?.label).toBe(other.label);
  });

  it('keeps the weekly summary as ratios of sums without legacy pending columns', async () => {
    const r = await buildReport(ctx, { kind: 'weekly', date: ANCHOR, header });
    const t = r.sections.find((s) => s.id === 'daily-table')!;
    if (t.kind !== 'table') throw new Error('expected a table');
    const net = t.rows.reduce((s, x) => s + Number(x.net), 0);
    expect(Number(t.summary!.net)).toBeCloseTo(net, 6);
    expect(t.columns.filter(c=>c.pending)).toEqual([]);
    expect(t.columns.some(c=>['closed','mtd','tbr'].includes(c.key))).toBe(false);
  });

  it('uses the revised report sections for all three period reports', async () => {
    for(const kind of ['weekly','monthly','program_trend'] as const){
      const r=await buildReport(ctx,{kind,date:ANCHOR,header});
      const k=r.sections.find(s=>s.id==='kpis');
      if(k?.kind!=='kpis')throw new Error('Missing period KPIs');
      expect(k.items.some(i=>i.label==='MTD Workloss')).toBe(false);
      const table=r.sections.find(s=>s.id==='daily-table');
      if(table?.kind!=='table')throw new Error('Missing daily summary');
      expect(table.columns.some(c=>['closed','mtd','tbr'].includes(c.key))).toBe(false);
      const top=r.sections.find(s=>s.id==='period-program-chart');
      if(top?.kind!=='bars')throw new Error('Missing top programs');
      expect(top.items.length).toBeLessThanOrEqual(5);
      expect(r.sections.filter(s=>s.kind==='program-detail').map(s=>s.detail.program)).toEqual(top.items.map(i=>i.label));
      expect(printReport(r).bytes.length).toBeGreaterThan(1000);
    }
  });

  it('uses the same official totals for the comparison and does not drop small programs financially', async () => {
    for(const kind of ['daily','weekly','monthly','program_trend'] as const){
      const r=await buildReport(ctx,{kind,date:ANCHOR,header});
      const f={...ctx.filter,...reportPeriod(kind,ANCHOR)!};
      const sums=await periodSums(db,f,cfg);
      const cmp=r.sections.find(s=>s.id==='period-comparison');
      if(cmp?.kind!=='table')throw new Error('Missing period comparison');
      expect(cmp.rows[0]?.finished).toBeCloseTo(sums.finishedGoodsCost,6);
      expect(cmp.rows[0]?.net).toBeCloseTo(sums.netWorkloss,6);
      const focus=r.sections.find(s=>s.id==='priority-summary');
      if(focus?.kind!=='kpis')throw new Error('Missing priority summary');
      const v=(label:string)=>Number(focus.items.find(k=>k.label===label)?.value);
      expect(v('Selected Net Workloss')+v('Other net Workloss')).toBeCloseTo(sums.netWorkloss,6);
      const charts=r.sections.find(s=>s.id==='fgc-history');
      expect(charts?.kind).toBe('combo');
      const strict=await buildReport(ctx,{kind,date:ANCHOR,header,priority:{minNet:1e12,minDefect:1e12}});
      expect(strict.sections.filter(s=>s.kind==='program-detail')).toHaveLength(0);
      const original=r.sections.find(s=>s.id==='kpis');
      const filtered=strict.sections.find(s=>s.id==='kpis');
      expect(filtered).toEqual(original);
    }
  });

  it('splits the 28-day program trend into four weeks that add up to the total', async () => {
    const r = await buildReport(ctx, { kind: 'program_trend', date: ANCHOR, header });
    const t = r.sections.find((s) => s.id === 'programs')!;
    if (t.kind !== 'table') throw new Error('expected a table');
    for (const row of t.rows) expect(Number(row.w1) + Number(row.w2) + Number(row.w3) + Number(row.w4)).toBeCloseTo(Number(row.net), 6);
  });
});

describe('report files', () => {
  it('writes a PDF, an Excel workbook and a CSV locally', async () => {
    const r = await buildReport(ctx, { kind: 'weekly', date: ANCHOR, header });
    const pdf = printReport(r).bytes;
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(5000);
    const wb = XLSX.read(reportToXlsx(r), { type: 'array', cellNF: true });
    expect(wb.SheetNames[0]).toBe('Report');
    expect(wb.SheetNames).toContain('Daily Workloss summary');
    const sheet = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Daily Workloss summary']!, { header: 1 });
    expect(sheet[0]).not.toContain('Closed % (pending validation)');
    expect(sheet[0]).not.toContain('MTD Avg (pending validation)');
    expect(typeof (sheet[1] as unknown[])[4]).toBe('number'); // raw numbers, not formatted text
    const daily = wb.Sheets['Daily Workloss summary']!;
    const rateCol = (sheet[0] as string[]).indexOf('Net Work Cost %');
    expect(daily[XLSX.utils.encode_cell({ r: 1, c: rateCol })]?.z).toBe('0.0%'); // fraction shown as a percentage
    const first = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.Report!, { header: 1 });
    const gapRow = first.findIndex((row) => (row as unknown[])[0] === 'Gap to target');
    expect(wb.Sheets.Report![XLSX.utils.encode_cell({ r: gapRow, c: 1 })]?.z).toContain('pp');
    const csv = new TextDecoder().decode(reportToCsv(r));
    expect(csv).toContain('Plant,Leon plant');
    expect(csv).toContain('Net Work Cost %');
    expect(csv).toContain('Indicator,Value,Shown as,Detail');
    expect(csv).toMatch(/Gap to target,-?[\d.]+,[−-]?[\d.]+ pp/);
  });

  it('prints typographic characters with the embedded fonts instead of replacing them', () => {
    const r: PrintableReport = { kind: 'investigations', header: { title: 'Notes ≤ ≥ − … ÷', plant: '', author: '', notes: '', period: null, filters: '', generatedAt: '2026-12-07T00:00:00Z' }, sections: [] };
    expect(printReport(r).text).toContain('Notes ≤ ≥ − … ÷');
  });
});

describe.skipIf(!process.env.WMS_REPORT_OUT)('sample files', () => {
  it('writes samples for visual review', async () => {
    for (const kind of ['executive', 'weekly'] as const) {
      const r = await buildReport(ctx, { kind, date: ANCHOR, header });
      writeFileSync(`${process.env.WMS_REPORT_OUT}/${kind}.pdf`, printReport(r).bytes);
    }
  });
});
