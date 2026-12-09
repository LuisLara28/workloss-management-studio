import { describe, expect, it } from 'vitest';
import { createTarget, listTargets } from '@/repositories/performance-targets.repo';
import { loadPerformance } from '@/services/performance.service';
import { presetRange } from '@/utils/dates';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';

type Cost = { fgc: number; net: number; pre?: number; unexpl?: number; gross?: number | null };

async function seed() {
  const db = await freshDb();
  await db.executeBatch(`
    INSERT INTO machines (id, code, name, process_type) VALUES (1, 'SLF01', 'Flame 1', 'flame');
    INSERT INTO programs (id, code) VALUES (1, 'P1');
  `);
  let n = 0;
  const order = async (date: string, costs: Cost[]) => {
    n++;
    const id = Number((await db.select<{ id: number }>(
      "INSERT INTO production_orders (order_number, program_id, machine_id, production_date) VALUES (?, 1, 1, ?) RETURNING id",
      [`PO${n}`, date],
    ))[0]!.id);
    for (const [i, c] of costs.entries()) {
      await db.execute(
        'INSERT INTO workloss_records (production_order_id, component, finished_goods_cost, net_workloss, pre_lam_alloc, unexplained_cost, gross_workloss) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, `C${i}`, c.fgc, c.net, c.pre ?? 0, c.unexpl ?? 0, c.gross === undefined ? null : c.gross],
      );
    }
  };
  // October: month-to-date context before the window.
  await order('2026-10-30', [{ fgc: 1000, net: 50 }]);
  // Window Nov 1 – Nov 6.
  await order('2026-11-01', [{ fgc: 1000, net: 20, gross: 25 }]); // 2.0 %
  await order('2026-11-02', [{ fgc: 2000, net: 100, pre: 600, gross: 110 }, { fgc: 500, net: 5 }]); // pre-lam adjusted 500
  // Nov 3: no production
  await order('2026-11-04', []); // an order without cost records: incomplete
  await order('2026-11-05', [{ fgc: 0, net: 0 }]); // zero base: incomplete
  // Nov 6: after the latest production date → pending refresh
  return db;
}

const F = { from: '2026-11-01', to: '2026-11-06', machineIds: [], programIds: [], classIds: [] };

describe('28-day performance', () => {
  it('reproduces the report columns and tells production, no production, incomplete and pending days apart', async () => {
    const db = await seed();
    const p = await loadPerformance(db, F, cfg, await listTargets(db), '2026-11-05');
    expect(p.rows.map((r) => [r.date.slice(8), r.status])).toEqual([
      ['01', 'production'],
      ['02', 'production'],
      ['03', 'no_production'],
      ['04', 'incomplete'],
      ['05', 'incomplete'],
      ['06', 'pending'],
    ]);
    const nov2 = p.rows[1]!;
    expect(nov2).toMatchObject({ finished: 2500, net: 105, preLam: 500, allocCost: 2605, gross: 110, grossPartial: true });
    expect(nov2.rate).toBeCloseTo(105 / 2000, 12); // Net ÷ (Finished − adjusted PreLam)
    expect(p.rows[3]!.issues[0]).toBe('1 of 1 orders have no cost records');
    expect(p.rows[4]!.issues[0]).toMatch(/rate can not be computed/);
    // Days that are not valid production days are never evaluated as on target.
    expect(p.rows.slice(2).every((r) => r.evaluation.status === 'no_data')).toBe(true);
  });

  it('aggregates the summary with the rule of each column, never by averaging daily percentages', async () => {
    const db = await seed();
    const p = await loadPerformance(db, F, cfg, await listTargets(db), '2026-11-05');
    expect(p.summary).toMatchObject({ finished: 3500, net: 125, preLam: 500, allocCost: 3625, gross: 135, grossPartial: true, productionDays: 2, incompleteDays: 2, noProductionDays: 1, pendingDays: 1 });
    expect(p.summary.rate).toBeCloseTo(125 / 3000, 12);
    const averageOfDays = (p.rows[0]!.rate! + p.rows[1]!.rate!) / 2;
    expect(p.summary.rate).not.toBeCloseTo(averageOfDays, 6);
    expect(p.summary.closedPct).toBeNull();
    expect(p.summary.toBeReworked).toBeNull();
  });

  it('keeps the monthly meaning of MTD: it restarts on the 1st and is not a 28-day average', async () => {
    const db = await seed();
    const p = await loadPerformance(db, F, cfg, await listTargets(db), '2026-11-05');
    expect(p.rows[0]!.mtdRate).toBeCloseTo(20 / 1000, 12); // October is not carried into November
    expect(p.rows[1]!.mtdRate).toBeCloseTo(125 / 3000, 12);
    expect(p.summary.mtdRate).toBeCloseTo(125 / 3000, 12);
    const oct = await loadPerformance(db, { ...F, from: '2026-10-30', to: '2026-10-31' }, cfg, await listTargets(db), '2026-11-05');
    expect(oct.rows[0]!.mtdRate).toBeCloseTo(50 / 1000, 12);
  });

  it('evaluates each day against the target of its date when the target changes inside the period', async () => {
    const db = await seed();
    await createTarget(
      db,
      { name: 'Tighter', targetRate: 0.03, scopeType: 'plant', scopeId: null, effectiveFrom: '2026-11-02', effectiveTo: null, fiscalYear: 2026, comments: null },
      { endPrevious: true },
    );
    const p = await loadPerformance(db, F, cfg, await listTargets(db), '2026-11-05');
    expect(p.rows[0]!.target).toBe(0.027);
    expect(p.rows[0]!.evaluation.status).toBe('on_target'); // 2.0 % ≤ 2.70 %
    expect(p.rows[1]!.target).toBe(0.03);
    expect(p.rows[1]!.evaluation.status).toBe('above_target'); // 5.25 % > 3.00 %
    expect(p.segments.map((s) => [s.from, s.to, s.targetRate])).toEqual([
      ['2026-11-01', '2026-11-01', 0.027],
      ['2026-11-02', '2026-11-06', 0.03],
    ]);
    expect(p.stats).toMatchObject({ evaluatedDays: 2, daysOnTarget: 1, daysAboveTarget: 1, currentAboveStreak: 1 });
  });

  it('returns exactly 28 calendar days for a 28-day window, end date included', async () => {
    const db = await seed();
    const p = await loadPerformance(db, { ...F, from: '2026-10-09', to: '2026-11-05' }, cfg, await listTargets(db), '2026-11-05');
    expect(p.rows).toHaveLength(28);
    expect(p.rows[0]!.date).toBe('2026-10-09');
    expect(p.rows.at(-1)!.date).toBe('2026-11-05');
  });

  it('computes the periods of the filter bar in calendar days, end date included', () => {
    expect(presetRange('28d', '2026-10-05')).toEqual({ from: '2026-09-08', to: '2026-10-05' }); // the Cognos report window
    expect(presetRange('7d', '2026-10-05')).toEqual({ from: '2026-09-29', to: '2026-10-05' });
    expect(presetRange('mtd', '2026-10-05')).toEqual({ from: '2026-10-01', to: '2026-10-05' });
    expect(presetRange('prev_month', '2026-10-05')).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    expect(presetRange('prev_month', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(presetRange('prev_month', '2026-01-10')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
  });
});
