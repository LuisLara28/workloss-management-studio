import { beforeAll, describe, expect, it } from 'vitest';
import { loadDemoData } from '@/repositories/demo.repo';
import { defectComboDays } from '@/repositories/executive.repo';
import { periodSums } from '@/repositories/workloss.repo';
import { generateDemoDataset } from '@/services/demo/generator';
import { measures } from '@/services/calc/engine';
import { actionState, closedDirection, deltaWord, focusTrend, loadExecutive, type PeriodPoint } from '@/services/executive.service';
import { buildReport } from '@/services/reports/builders';
import { printReport } from './helpers/print';
import { reportToCsv, reportToXlsx } from '@/services/reports/render-tabular';
import { listTargets } from '@/repositories/performance-targets.repo';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';
import { saveDefectClassification } from '@/repositories/defect-classification.repo';

const ANCHOR = '2026-11-30';
const ALL = { from: ANCHOR, to: ANCHOR, machineIds: [], programIds: [], classIds: [] };
let db: NodeAdapter;

beforeAll(async () => {
  db = await freshDb();
  await loadDemoData(db, generateDemoDataset(ANCHOR));
});

describe('executive rules (Top3 Executive macro)', () => {
  const day = (defectCost: number, fgc: number) => ({ defectCost, fgc });

  it('compares the defect rate of the latest 2 production days with the 2 before them, ±10% = no material change', () => {
    expect(focusTrend([day(0, 100), day(10, 100), day(10, 100), day(10, 100), day(10.6, 100)], 5, 0.1)).toMatchObject({ label: 'No material change +3%', tone: 'neutral' });
    expect(focusTrend([day(0, 100), day(10, 100), day(10, 100), day(20, 100), day(20, 100)], 5, 0.1)).toMatchObject({ label: 'Worsening +100%', tone: 'bad' });
    expect(focusTrend([day(0, 100), day(20, 100), day(20, 100), day(5, 100), day(5, 100)], 5, 0.1)).toMatchObject({ label: 'Improving -75%', tone: 'good' });
    // Rates come from the sums of the two days, not from averaging the daily rates.
    expect(focusTrend([day(0, 1), day(10, 100), day(0, 900), day(10, 100), day(10, 100)], 5, 0.1).change).toBeCloseTo(0.1 / 0.01 - 1, 9);
    expect(focusTrend([day(0, 100), day(0, 100), day(0, 100), day(5, 100), day(0, 100)], 5, 0.1)).toMatchObject({ label: 'Worsening from zero' });
    expect(focusTrend([day(0, 100), day(0, 100), day(0, 100), day(0, 100), day(0, 100)], 5, 0.1)).toMatchObject({ label: 'No change: zero defect cost' });
    // All five production days need FGC.
    expect(focusTrend([day(0, 100), day(0, 100), day(0, 100), day(5, 100)], 5, 0.1).label).toBe('Insufficient data');
    expect(focusTrend([day(0, 100), day(0, 0), day(0, 100), day(5, 100), day(1, 100)], 5, 0.1).label).toBe('Insufficient data');
  });

  it('gives the direction of the last two adjacent closed periods with a 0.05 pp material-change band', () => {
    const p = (start: string, rate: number | null, partial = false): PeriodPoint => ({ start, end: start, net: 0, fgc: 1, rate, partial });
    expect(closedDirection([p('2026-09-01', 0.03), p('2026-10-01', 0.025), p('2026-11-01', 0.04, true)], 'months', 0.05)).toMatchObject({ tone: 'good', pp: expect.closeTo(-0.5, 9) });
    expect(closedDirection([p('2026-08-01', 0.03), p('2026-10-01', 0.025)], 'months', 0.05).text).toMatch(/not adjacent/);
    expect(closedDirection([p('2026-11-09', 0.02), p('2026-11-16', 0.0204)], 'weeks', 0.05)).toMatchObject({ tone: 'neutral' });
    expect(closedDirection([p('2026-11-16', 0.02)], 'weeks', 0.05).text).toMatch(/Not enough/);
    expect(deltaWord(0.06, 0.05).text).toBe('Worsening: Workloss % higher +0.06 pp');
  });

  it('shows the action state the way the executive cards read it', () => {
    expect(actionState({ status: 'in_progress', overdue: true, effectiveness: 'pending' }).status).toBe('Overdue');
    expect(actionState({ status: 'in_validation', overdue: false, effectiveness: 'pending' }).status).toBe('Validating');
    expect(actionState({ status: 'completed', overdue: false, effectiveness: 'not_effective' })).toMatchObject({ status: 'Closed, not effective', tone: 'bad' });
  });
});

describe('executive data', () => {
  it('follows the machine under review from plant to recurrent program defects', async () => {
    const x = await loadExecutive(db, ALL, cfg, ANCHOR);
    const window = { ...ALL, from: '2026-11-03', to: ANCHOR };
    expect(x.window).toEqual({ from: '2026-11-03', to: ANCHOR });
    expect(x.plantNet).toBeCloseTo((await periodSums(db, window, cfg)).netWorkloss, 6);
    expect(x.machine?.id).toBe(x.machines[0]!.id);
    const mf = { ...window, machineIds: [x.machine!.id!] };
    // Recurrent: positive cost on 3+ production days of the 28.
    const rows = await defectComboDays(db, mf, cfg);
    for (const d of x.recurrentDefects) {
      const days = new Set(rows.filter((r) => r.defectId === d.defectId && r.cost > 0).map((r) => r.date));
      expect(days.size).toBeGreaterThanOrEqual(cfg.executive.recurrentMinDays);
    }
    expect(x.top3Total).toBeCloseTo(x.recurrentDefects.slice(0, 3).reduce((s, d) => s + d.cost, 0), 6);
    // Cards: programs of the top 3 defects, each with its last production days and orders of those days.
    for (const c of x.cards) {
      expect(x.recurrentDefects.slice(0, 3).map((d) => d.defectId)).toContain(c.defectId);
      expect(c.days.length).toBeLessThanOrEqual(cfg.executive.focusDays);
      expect(new Set(c.orders.map((o) => o.date))).toEqual(new Set(c.days.filter((d) => d.orders > 0).map((d) => d.date)));
      expect(c.affectedDays).toBe(c.days.filter((d) => d.defectCost > 0).length);
    }
    // Month to date against the same calendar days of the prior month, as ratios of the sums.
    expect([x.mtd.from, x.mtd.to, x.mtd.refFrom, x.mtd.refTo]).toEqual(['2026-11-01', ANCHOR, '2026-10-01', '2026-10-30']);
    expect([x.wtd.from, x.wtd.refFrom, x.wtd.refTo]).toEqual(['2026-11-30', '2026-11-23', '2026-11-23']);
    const ref = measures(await periodSums(db, { ...ALL, machineIds: [x.machine!.id!], from: '2026-10-01', to: '2026-10-30' }, cfg), cfg);
    expect(x.mtd.refRate).toBeCloseTo(ref.rate!, 12);
    // Nov 30 is the last day of November, so November is closed; the week of Monday Nov 30 is running.
    expect(x.monthly.at(-1)).toMatchObject({ start: '2026-11-01', partial: false });
    expect(x.weekly.at(-1)).toMatchObject({ start: '2026-11-30', partial: true });
    expect(x.weekly.filter((p) => !p.partial).length).toBeLessThanOrEqual(cfg.executive.closedWeeksInChart);
  });

  it('narrows to the chosen classes and writes the executive report in every format', async () => {
    const x = await loadExecutive(db, ALL, cfg, ANCHOR);
    const cls = x.classes.find((c) => c.id !== null)!;
    const y = await loadExecutive(db, ALL, cfg, ANCHOR, { machineId: x.machine!.id, classIds: [cls.id!] });
    expect(y.selectedClassIds).toEqual([cls.id]);
    expect(y.classNet).toBeCloseTo(cls.net, 6);
    const ctx = { db, filter: ALL, cfg, targets: await listTargets(db, '2026-12-01'), latestProductionDate: ANCHOR, today: '2026-12-01', fiscalYearStartMonth: 1 };
    const r = await buildReport(ctx, { kind: 'executive', date: ANCHOR, header: { title: '', plant: '', author: '', notes: '' }, executive: { machineId: x.machine!.id, classIds: [cls.id!] } });
    expect(r.sections.some((s) => s.kind === 'combo')).toBe(true);
    expect(printReport(r).bytes.length).toBeGreaterThan(5000);
    expect(reportToXlsx(r).length).toBeGreaterThan(3000);
    expect(new TextDecoder().decode(reportToCsv(r))).toContain('Monthly: Net Workloss and Workloss %');
  });
});


describe('executive exclusions', () => {
  it('omits a defect classified outside the ranked categories, whatever the case or whitespace of the rule', async () => {
    const rows = await defectComboDays(db, ALL, cfg);
    expect(rows.length).toBeGreaterThan(0);
    const defect = rows[0]!.defect;
    await saveDefectClassification(db, [{ key: `  ${defect.toLowerCase()}  `, category: 'non_process' }], new Map());
    const next = await defectComboDays(db, ALL, cfg);
    expect(next.some(r=>r.defect===defect)).toBe(false);
    const x = await loadExecutive(db, ALL, cfg, ANCHOR);
    expect(x.recurrentDefects.some(r=>r.code===defect)).toBe(false);
    expect(x.cards.some(r=>r.defect===defect)).toBe(false);
    expect(x.nonProcess.find(r=>r.defect===defect)?.reason).toBe('Non-process');
    await saveDefectClassification(db, [{ key: defect, category: 'process' }], new Map([[defect, 'non_process']]));
  });
});
