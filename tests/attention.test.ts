import { describe, expect, it } from 'vitest';
import { listTargets } from '@/repositories/performance-targets.repo';
import { loadAttention } from '@/services/attention.service';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';

const TODAY = '2026-12-01';

async function seed() {
  const db = await freshDb();
  await db.executeBatch(`
    INSERT INTO machines (id, code, name, process_type) VALUES (1, 'SLF01', 'Flame 1', 'flame');
    INSERT INTO programs (id, code) VALUES (1, 'P1'), (2, 'P2');
    INSERT INTO investigations (id, code, title, status, due_date, detection_date, closure_date, validation_results) VALUES
      (1, 'INV-0001', 'No actions yet', 'under_investigation', NULL, '2026-11-20', NULL, NULL),
      (2, 'INV-0002', 'Has an action', 'under_investigation', '2026-12-05', '2026-11-20', NULL, NULL),
      (3, 'INV-0003', 'Closed', 'closed', NULL, '2026-11-01', '2026-11-10', 'Verified');
    INSERT INTO actions (id, code, title, status, due_date, investigation_id, created_date, completion_date, requires_validation) VALUES
      (1, 'ACT-0001', 'Late one', 'pending', '2026-11-20', 2, '2026-11-01', NULL, 0),
      (2, 'ACT-0002', 'Soon', 'in_progress', '2026-12-04', NULL, '2026-11-01', NULL, 0),
      (3, 'ACT-0003', 'Check effect', 'in_validation', '2026-12-30', NULL, '2026-11-01', NULL, 0),
      (4, 'ACT-0004', 'Done late', 'completed', '2026-11-01', NULL, '2026-10-01', '2026-11-02', 0);
  `);
  let n = 0;
  const order = async (date: string, program: number, fgc: number, net: number) => {
    n++;
    const id = Number((await db.select<{ id: number }>('INSERT INTO production_orders (order_number, program_id, machine_id, production_date) VALUES (?, ?, 1, ?) RETURNING id', [`PO${n}`, program, date]))[0]!.id);
    if (fgc >= 0) await db.execute('INSERT INTO workloss_records (production_order_id, component, finished_goods_cost, net_workloss) VALUES (?, ?, ?, ?)', [id, 'C', fgc, net]);
  };
  // P1 loses on every order and runs above the 2.70 % target: recurring program issue.
  for (const d of ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']) await order(d, 1, 1000, 45);
  await order('2026-11-24', 2, 9000, 90); // P2 keeps Nov 24 at 1.35 %: on target
  await order('2026-11-28', 2, 500, 0);
  await order('2026-11-28', 2, -1, 0); // an order without cost records: Nov 28 incomplete
  return db;
}

const F = { from: '2026-11-24', to: '2026-11-28', machineIds: [], programIds: [], classIds: [] };

describe('Needs Attention', () => {
  it('lists actionable items, each pointing at its record, most severe first', async () => {
    const db = await seed();
    const a = await loadAttention(db, F, cfg, await listTargets(db), '2026-11-28', TODAY);
    const keys = a.items.map((i) => [i.kind, i.code ?? i.title.slice(0, 10)]);
    expect(keys).toEqual([
      ['overdue_action', 'ACT-0001'],
      ['high_workloss_day', '2026-11-25'],
      ['high_workloss_day', '2026-11-26'],
      ['high_workloss_day', '2026-11-27'],
      ['recurring_program', 'P1'],
      ['pending_validation', 'ACT-0003'],
      ['investigation_without_actions', 'INV-0001'],
      ['incomplete_day', '2026-11-28'],
      ['due_soon', 'ACT-0002'],
      ['due_soon', 'INV-0002'],
    ]);
    expect(a.items.find((i) => i.kind === 'high_workloss_day')!.link).toEqual({ type: 'day', date: '2026-11-25' });
    expect(a.items.find((i) => i.kind === 'recurring_program')!.link).toEqual({ type: 'program', id: 1 });
    expect(a.counts.overdue_action).toBe(1);
    expect(a.counts.low_closed).toBe(0);
    expect(a.notEvaluated.map((x) => x.kind)).toEqual(['low_closed']);
  });

  it('uses the target in effect and an unrounded gap for high Workloss days', async () => {
    const db = await seed();
    // 4.5 % days are 1.80 pp above 2.70 %; with a 2.0 pp threshold none is "high".
    const a = await loadAttention(db, F, cfg, await listTargets(db), '2026-11-28', TODAY, { dueSoonDays: 7, highGapPp: 2 });
    expect(a.counts.high_workloss_day).toBe(0);
    // Nov 24 mixes P1 and P2: 135 / 10,000 = 1.35 %, on target, never listed.
    expect(a.items.some((i) => i.key === 'hd-2026-11-24')).toBe(false);
  });
});
