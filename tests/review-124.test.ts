import { beforeAll, describe, expect, it } from 'vitest';
import { loadDemoData } from '@/repositories/demo.repo';
import { programMachineMap, sumsByDimension } from '@/repositories/analytics.repo';
import { loadPersonnel, loadPersonnelWeekly, parseSchedule, replaceSchedule } from '@/repositories/personnel.repo';
import { bakeParents, sumsByMachine } from '@/repositories/workloss.repo';
import { defectsByGroup, pareto } from '@/services/analytics.service';
import { measures } from '@/services/calc/engine';
import { loadExecutive } from '@/services/executive.service';
import { buildReport, type ReportContext } from '@/services/reports/builders';
import { generateDemoDataset } from '@/services/demo/generator';
import { listTargets } from '@/repositories/performance-targets.repo';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import { printReport } from './helpers/print';
import type { NodeAdapter } from './helpers/node-adapter';

const ANCHOR = '2026-11-30';
const F = { from: '2026-11-03', to: ANCHOR, machineIds: [], programIds: [], classIds: [] };
let db: NodeAdapter;

beforeAll(async () => {
  db = await freshDb();
  await loadDemoData(db, generateDemoDataset(ANCHOR));
});

describe('1.2.4 review', () => {
  it('reviews SLO01 with SLF01 in the Executive Summary: same totals, one bar, both machines in the scope', async () => {
    const parents = await bakeParents(db);
    const machines = await db.select<{ id: number; code: string }>('SELECT id, code FROM machines');
    const id = (code: string) => machines.find((m) => m.code === code)!.id;
    expect(parents.get(id('SLO01'))).toBe(id('SLF01'));
    const x = await loadExecutive(db, F, cfg, ANCHOR, { machineId: id('SLF01') });
    const merged = x.machines.find((m) => m.id === id('SLF01'))!;
    expect(merged.code).toBe('SLF01 + SLO01');
    expect(x.machines.some((m) => m.code === 'SLO01')).toBe(false);
    const window = { ...F, from: '2026-11-03' };
    const sums = await sumsByMachine(db, window, cfg);
    const net = (code: string) => measures(sums.find((s) => s.code === code)!.sums, cfg).netWorkloss;
    expect(merged.net).toBeCloseTo(net('SLF01') + net('SLO01'), 6);
    expect(x.machine?.id).toBe(id('SLF01'));
    // Choosing SLO01 itself opens the same review.
    expect((await loadExecutive(db, F, cfg, ANCHOR, { machineId: id('SLO01') })).machine?.id).toBe(id('SLF01'));
    // The machine total stays the sum of all machines: nothing counted twice, nothing dropped.
    expect(x.machines.reduce((a, m) => a + m.net, 0)).toBeCloseTo(sums.reduce((a, s) => a + measures(s.sums, cfg).netWorkloss, 0), 6);
  });

  it('lists programs per class: rows add up to the program, and each row has one class', async () => {
    const whole = await pareto(db, F, cfg, 'program');
    const split = await pareto(db, F, cfg, 'program_class');
    expect(split.every((r) => r.classes.length <= 1)).toBe(true);
    for (const p of whole.slice(0, 8)) {
      const parts = split.filter((r) => r.id === p.id);
      expect(parts.reduce((a, r) => a + r.value, 0)).toBeCloseTo(p.value, 6);
      expect(new Set(parts.map((r) => r.classId)).size).toBe(parts.length);
    }
    const groups = await defectsByGroup(db, F, cfg, 'program_class', 3);
    const programs = await defectsByGroup(db, F, cfg, 'program', 3);
    for (const p of programs.slice(0, 8)) {
      const parts = groups.filter((g) => g.id === p.id);
      expect(parts.reduce((a, g) => a + g.defectCost, 0)).toBeCloseTo(p.defectCost, 6);
      expect(parts.reduce((a, g) => a + (g.net ?? 0), 0)).toBeCloseTo(p.net ?? 0, 6);
    }
    const dims = await sumsByDimension(db, F, cfg, 'program_class');
    expect(dims.every((d) => d.classId !== undefined)).toBe(true);
  });

  it('names the machines of each priority program in the daily report data', async () => {
    const map = await programMachineMap(db, F, cfg);
    expect([...map.values()].every((list) => list.length > 0 && !list.includes('UNKNOWN'))).toBe(true);
    const ctx: ReportContext = { db, filter: { ...F, from: ANCHOR }, cfg, targets: await listTargets(db, '2026-12-01'), latestProductionDate: ANCHOR, today: '2026-12-01', fiscalYearStartMonth: 1 };
    const report = await buildReport(ctx, { kind: 'daily', date: ANCHOR, header: { title: '', plant: '', author: '', notes: '' } });
    const table = report.sections.find((s) => s.id === 'priority-program-data');
    expect(table?.kind).toBe('table');
    if (table?.kind === 'table') {
      expect(table.columns.map((c) => c.key)).toContain('machine');
      expect(table.rows.every((r) => typeof r.machine === 'string' && r.machine.length > 0)).toBe(true);
    }
    // The rolling 28-day panel prints the unexplained cost instead of the days above target.
    const first = printReport(report).pageTexts[0]!.split('\n');
    expect(first).toContain('Unexplained');
    expect(first).not.toContain('Days above target');
  });

  it('gives weekly personnel figures that add up to the period figures', async () => {
    await db.execute("UPDATE production_orders SET run_datetime = production_date || CASE WHEN id % 2 = 0 THEN 'T10:00:00' ELSE 'T20:00:00' END");
    await replaceSchedule(db, parseSchedule('Start Date\tEnd Date\tShift\tMachine\tSupervisor\tLeader\n2026-08-01\t\tDay\tSLF01\tCarlos\tJuan\n2026-08-01\t\tNight\tSLF01\tPepe\tJuleysis\n2026-08-01\t\tDay\tSLF02\tCarlos\tErik\n2026-08-01\t\tNight\tSLF02\tPepe\tFiliberto'));
    const period = await loadPersonnel(db, F, cfg, 'leader');
    const weekly = await loadPersonnelWeekly(db, F, cfg, 'leader');
    expect(period.length).toBeGreaterThan(1);
    for (const p of period) {
      const weeks = weekly.filter((w) => w.label === p.label);
      expect(weeks.reduce((a, w) => a + w.m.netWorkloss, 0)).toBeCloseTo(p.m.netWorkloss, 6);
      expect(weeks.reduce((a, w) => a + w.orders, 0)).toBe(p.orders);
    }
  });
});
