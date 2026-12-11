import { describe, expect, it } from 'vitest';
import { programCards, sortCards } from '@/repositories/program-explorer.repo';
import { sumsByProgramClass, periodSums } from '@/repositories/workloss.repo';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';

const f = { from: '2026-11-01', to: '2026-11-30', machineIds: [], programIds: [], classIds: [] };

async function seed() {
  const db = await freshDb();
  await db.executeBatch(`
    INSERT INTO machines (id, code, name) VALUES (1, 'SLF01', 'Flame 1'), (2, 'SLF02', 'Flame 2');
    INSERT INTO programs (id, code) VALUES (1, 'TESLA OPAL'), (2, 'HONDA 2YC');
    INSERT INTO workloss_classes (id, code, name) VALUES (1, 'P', 'Class P'), (2, 'S', 'Class S');
    INSERT INTO production_orders (id, order_number, program_id, class_id, machine_id, production_date, produced_qty, rejected_qty) VALUES
      (1, 'O1', 1, 1, 1, '2026-11-02', 1000, 10), (2, 'O2', 1, 1, 2, '2026-11-10', 500, 5), (3, 'O3', 1, 2, 1, '2026-11-20', 800, 40),
      (4, 'O4', 2, 1, 2, '2026-11-25', 300, 0), (5, 'O5', 1, 1, 1, '2026-11-26', 900, 9);
    INSERT INTO workloss_records (production_order_id, component, finished_goods_cost, net_workloss, pre_lam_alloc, unexplained_cost) VALUES
      (1, 'a', 1000, 20, 0, 2), (1, 'b', 500, 5, 0, 0), (2, 'a', 800, 30, 0, 3), (3, 'a', 2000, 10, 0, 1), (4, 'a', 600, 3, 0, 0), (5, 'a', 900, 40, 0, 0);
    INSERT INTO defects (id, code, name, category) VALUES (1, 'WRINKLE', 'Wrinkle', 'Process'), (2, 'SPOT', 'Spot', 'Process');
    INSERT INTO defect_records (production_order_id, defect_id, quantity, cost) VALUES (1, 1, 5, 12), (2, 2, 2, 20), (5, 1, 3, 15);
    INSERT INTO investigations (code, title, program_id, detection_date, status, closure_date) VALUES ('INV-1', 'Wrinkles', 1, '2026-11-12', 'new', NULL), ('INV-2', 'Old', 1, '2026-10-01', 'closed', '2026-10-20');`);
  return db;
}

describe('program explorer', () => {
  it('one card per Program + Class with the same sums as every Workloss screen', async () => {
    const db = await seed();
    const cards = await programCards(db, f, cfg, 'class', []);
    const ref = await sumsByProgramClass(db, f, cfg);
    expect(cards).toHaveLength(ref.length);
    for (const r of ref) {
      const c = cards.find((x) => x.programId === r.programId && x.classId === r.classId)!;
      expect(c.measures.netWorkloss).toBe(r.sums.netWorkloss);
      expect(c.measures.finishedGoodsCost).toBe(r.sums.finishedGoodsCost);
    }
    const opalP = cards.find((c) => c.program === 'TESLA OPAL' && c.cls === 'P')!;
    expect(opalP).toMatchObject({ orders: 3, produced: 2400, rejected: 24, machines: ['SLF01', 'SLF02'], firstDay: '2026-11-02', lastDay: '2026-11-26', openInvestigations: 1, downtimeHours: null });
    expect(opalP.mainDefect).toEqual({ code: 'WRINKLE', cost: 27 });
    expect(opalP.weekly.map((w) => w.week)).toEqual(['2026-11-02', '2026-11-09', '2026-11-23']);
    expect(opalP.weekly.reduce((a, w) => a + w.net, 0)).toBe(opalP.measures.netWorkloss);
    expect(opalP.recurrence.pattern).toBeDefined();
  });

  it('Program total adds the classes, and the cards add up to the period total', async () => {
    const db = await seed();
    const total = await programCards(db, f, cfg, 'program', []);
    const opal = total.find((c) => c.program === 'TESLA OPAL')!;
    expect(opal.cls).toBeNull();
    expect(opal.measures.netWorkloss).toBe(105);
    const all = await periodSums(db, f, cfg);
    expect(total.reduce((a, c) => a + c.measures.netWorkloss, 0)).toBe(all.netWorkloss);
    expect(sortCards(total, 'net').map((c) => c.program)).toEqual(['TESLA OPAL', 'HONDA 2YC']);
    expect(sortCards(total, 'name').map((c) => c.program)).toEqual(['HONDA 2YC', 'TESLA OPAL']);
  });

  it('evaluates the program target when one exists', async () => {
    const db = await seed();
    const targets = [{ id: 1, name: 'Opal', targetRate: 0.02, scopeType: 'program' as const, scopeId: 1, effectiveFrom: '2026-01-01', effectiveTo: null, fiscalYear: null, comments: null }];
    const cards = await programCards(db, f, cfg, 'program', targets);
    expect(cards.find((c) => c.programId === 1)!.target.status).toBe('above_target');
    expect(cards.find((c) => c.programId === 2)!.target.status).toBe('no_data');
  });
});

describe('program dashboard', () => {
  it('weeks, machines, defects and orders of one Program + Class add up to its card', async () => {
    const { programDashboard } = await import('@/repositories/program-explorer.repo');
    const db = await seed();
    const card = (await programCards(db, f, cfg, 'class', [])).find((c) => c.program === 'TESLA OPAL' && c.cls === 'P')!;
    const d = await programDashboard(db, f, cfg, 1, 'TESLA OPAL', 1);
    expect(d.weekly.reduce((a, w) => a + w.measures.netWorkloss, 0)).toBe(card.measures.netWorkloss);
    expect(d.machines.map((m) => m.machine)).toEqual(['SLF01', 'SLF02']);
    expect(d.machines.reduce((a, m) => a + m.measures.netWorkloss, 0)).toBe(card.measures.netWorkloss);
    expect(d.defects.map((x) => x.code)).toEqual(['WRINKLE', 'SPOT']);
    expect(d.orders.map((o) => o.order)).toEqual(['O5', 'O2', 'O1']);
    expect(d.orderLosses.reduce((a, v) => a + v, 0)).toBe(card.measures.netWorkloss);
    expect(d.downtime).toBeNull();
    expect(d.investigations.map((i) => i.code)).toEqual(['INV-1', 'INV-2']);
    const all = await programDashboard(db, f, cfg, 1, 'TESLA OPAL');
    expect(all.orders).toHaveLength(4);
  });
});

describe('program comparison', () => {
  it('measures each item with the same formula and keeps absolute and normalized figures apart', async () => {
    const { compareItems, previousPeriod, beforeAfter } = await import('@/repositories/program-compare.repo');
    const db = await seed();
    const opal = { ...f, programIds: [1] };
    const honda = { ...f, programIds: [2] };
    const [a, b] = await compareItems(db, cfg, [{ label: 'Opal', filter: opal }, { label: 'Honda', filter: honda }]);
    expect(a!.measures.netWorkloss).toBe(105);
    expect(a!.netPer1000).toBeCloseTo((105 / 3200) * 1000, 12);
    expect(a!.netPerOrder).toBeCloseTo(105 / 4, 12);
    expect(a!.affectedShare).toBeCloseTo(64 / 3200, 12);
    expect(b!.measures.netWorkloss).toBe(3);
    // 2026-11-01 is a Sunday: its week starts on Monday 2026-10-26, so the first order week (Nov 2) is index 1.
    expect(a!.weekly[0]!.index).toBe(1);
    expect(b!.weekly[0]!.index).toBe(4);
    const [before, after] = beforeAfter(opal, '2026-11-15');
    const [x, y] = await compareItems(db, cfg, [{ label: 'Before', filter: before }, { label: 'After', filter: after }]);
    expect(x!.measures.netWorkloss + y!.measures.netWorkloss).toBe(105);
    expect(previousPeriod(f)).toMatchObject({ from: '2026-10-02', to: '2026-10-31' });
  });
});
