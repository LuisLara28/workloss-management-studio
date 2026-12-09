import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eventList, eventsByProgram, eventsDaily, programOrderCounts, topOrders } from '@/repositories/productivity-downtime.repo';
import { byProgram, linkCoverage, NO_PROGRAM, totals } from '@/services/productivity/downtime';
import type { NodeAdapter } from './helpers/node-adapter';
import { freshDb } from './helpers/setup';

/**
 * Program link (repositories/program-link.ts) on a small hand-made database: every source, the priority between them,
 * and the cases that must stay unlinked (UNASSIGNED, demo orders, items or orders with more than one program).
 */
let db: NodeAdapter;

async function seed() {
  await db.executeBatch(`
    INSERT INTO machines (id, code, name) VALUES (1, 'SLF01', 'Flame 1');
    INSERT INTO programs (id, code) VALUES (1, 'TESLA OPAL'), (2, 'UNASSIGNED'), (3, 'HONDA 2YC'), (4, 'DEMO PRG');
    INSERT INTO production_orders (order_number, stock_item, program_id, machine_id, production_date, is_demo) VALUES
      ('1200000001', 'IT-A', 1, 1, '2026-09-01', 0),
      ('1200000002', 'IT-B', 2, 1, '2026-09-01', 0),
      ('1200000003', 'IT-D', 4, 1, '2026-09-01', 1),
      ('1200000010', 'IT-W', 3, 1, '2026-09-01', 0),
      ('1200000011', 'IT-X', 1, 1, '2026-09-01', 0),
      ('1200000012', 'IT-X', 3, 1, '2026-09-01', 0);
    INSERT INTO prod_snapshots (id, source, folder, status, parser_version, contract_version, period_key) VALUES
      (1, 'rolls', 'rolls/2026-09', 'active', 't', 1, '2026-09'),
      (2, 'events', 'events/2026-09', 'active', 't', 1, '2026-09'),
      (3, 'rolls', 'rolls/old', 'superseded', 't', 1, '2026-09');`);
  for (let i = 1; i <= 40; i++) await db.execute(`INSERT INTO prod_raw_rows (id, snapshot_id, row_number, fields, is_detail) VALUES (${i}, ${i <= 10 ? 1 : i <= 30 ? 2 : 3}, ${i}, '[]', 1)`);
  const roll = (raw: number, snap: number, order: string, item: string, program: string) =>
    db.execute(`INSERT INTO prod_fact_rolls (snapshot_id, raw_row_id, row_number, mfg_plant, machine, mfg_date, order_num, program, stock_item, roll_id)
             VALUES (${snap}, ${raw}, ${raw}, '12', 'SLF01', '2026-09-02', '${order}', '${program}', '${item}', 'R${raw}')`);
  await roll(1, 1, '1200000001', 'IT-A', 'GM C1YX'); // Workloss says TESLA OPAL: Workloss wins
  await roll(2, 1, '1200000002', 'IT-B', 'FORD P702'); // Workloss program is UNASSIGNED: rolls decide
  await roll(3, 1, '1200000020', 'IT-R', 'BMW G05'); // item IT-R belongs to one program
  await roll(4, 1, '1200000021', 'IT-C', 'PROG A');
  await roll(5, 1, '1200000021', 'IT-C', 'PROG B'); // one order, two programs: never guessed
  await roll(31, 3, '1200000099', 'IT-Z', 'OLD SNAPSHOT'); // superseded snapshot: ignored
  let raw = 11;
  const ev = (order: string | null, item: string | null, status: string, reason: string | null, hours: number | null) =>
    db.execute(`INSERT INTO prod_fact_events (snapshot_id, raw_row_id, row_number, plant, start_date, start_hms, machine, order_num, item, elapsed_hours, status, downtime_reason)
             VALUES (2, ${raw}, ${raw++}, '12', '2026-09-03', '08:00:00', 'SLF01', ${order === null ? 'NULL' : `'${order}'`}, ${item === null ? 'NULL' : `'${item}'`},
                     ${hours === null ? 'NULL' : hours}, '${status}', ${reason === null ? 'NULL' : `'${reason}'`})`);
  await ev('1200000001', 'IT-A', 'DownTime', 'Order Change', 2);
  await ev('1200000001', 'IT-A', 'Running', null, 10);
  await ev('1200000001', 'IT-A', 'DownTime', 'Break', 1); // planned: never in the program's loss
  await ev('1200000002', 'IT-B', 'DownTime', 'Cleaning', 1.5);
  await ev('1200000003', 'IT-W', 'DownTime', 'Cleaning', 0.5); // demo order ignored; item IT-W is HONDA 2YC in Workloss
  await ev('1200009999', 'IT-R', 'DownTime', null, 0.25); // unknown order; item known from rolls
  await ev('1200009998', 'IT-X', 'DownTime', 'Setup', 0.75); // item IT-X has two Workloss programs
  await ev('1200000021', 'IT-C', 'DownTime', 'Setup', 0.4); // order and item with two roll programs
  await ev('1200000099', 'IT-Z', 'DownTime', 'Setup', 0.3); // only in a superseded roll snapshot
  await ev(null, null, 'DownTime', 'Meeting', 1);
}

beforeEach(async () => {
  db = await freshDb();
  await seed();
});
afterEach(() => db.close());

describe('Program link', () => {
  it('takes the Workloss order first, then the roll records, then a single-program stock item, and never guesses', async () => {
    const list = await eventList(db, {}, { kind: 'program', program: 'TESLA OPAL' });
    expect(list.rows.map((r) => [r.order_num, r.program, r.program_source])).toEqual([['1200000001', 'TESLA OPAL', 'workloss_order']]);
    const by = new Map((await eventsByProgram(db, {})).filter((r) => r.status === 'DownTime' && r.reason !== 'Break').map((r) => [r.reason ?? 'none', [r.program, r.program_source]]));
    expect(by.get('Order Change')).toEqual(['TESLA OPAL', 'workloss_order']);
    expect(by.get('Cleaning')).toBeDefined();
    const programs = byProgram(await eventsByProgram(db, {}), await programOrderCounts(db, {}));
    const map = new Map(programs.map((p) => [p.label, p]));
    expect([...map.keys()].sort()).toEqual(['BMW G05', 'FORD P702', 'HONDA 2YC', NO_PROGRAM, 'TESLA OPAL'].sort());
    expect(map.get('FORD P702')!.sources).toEqual({ roll_order: 1.5 });
    expect(map.get('HONDA 2YC')!.sources).toEqual({ workloss_item: 0.5 });
    expect(map.get('BMW G05')!.sources).toEqual({ roll_item: 0.25 });
    expect(map.get(NO_PROGRAM)!.unplanned).toBeCloseTo(0.75 + 0.4 + 0.3 + 1, 9);
    expect(programs.at(-1)!.program).toBeNull();
    // Planned stops stay out of the loss; running hours give the program's availability.
    expect(map.get('TESLA OPAL')!.unplanned).toBe(2);
    expect(map.get('TESLA OPAL')!.planned).toBe(1);
    expect(map.get('TESLA OPAL')!.availability.value).toBeCloseTo(10 / 12, 12);
    expect(map.get('TESLA OPAL')!.orders).toBe(1);
  });

  it('adds every unplanned hour once: programs, coverage and event lists reconcile with the downtime totals', async () => {
    const t = totals(await eventsDaily(db, {}));
    const rows = await eventsByProgram(db, {});
    const programs = byProgram(rows, await programOrderCounts(db, {}));
    expect(programs.reduce((a, p) => a + p.unplanned, 0)).toBeCloseTo(t.unplanned, 9);
    expect(programs.reduce((a, p) => a + p.unplannedEvents, 0)).toBe(t.unplannedEvents);
    const c = linkCoverage(rows);
    expect(c.total).toBeCloseTo(t.unplanned, 9);
    expect(c.hours.none).toBeCloseTo(2.45, 9);
    expect(c.linked).toBeCloseTo((t.unplanned - 2.45) / t.unplanned, 9);
    for (const p of programs) {
      const l = await eventList(db, {}, { kind: 'program', program: p.program, limit: 0 });
      expect(l.hours, p.label).toBeCloseTo(p.unplanned, 9);
      expect(l.total, p.label).toBe(p.unplannedEvents);
    }
    const top = await topOrders(db, {}, { kind: 'program', program: null });
    expect(top.every((o) => o.program === null)).toBe(true);
    expect(top.reduce((a, o) => a + (o.hours ?? 0), 0)).toBeCloseTo(2.45, 9);
  });

  it('follows the data: a corrected Workloss program shows at once, nothing is stored', async () => {
    await db.execute("UPDATE production_orders SET program_id = 3 WHERE order_number = '1200000002'");
    const l = await eventList(db, {}, { kind: 'program', program: 'HONDA 2YC', limit: 10 });
    expect(l.rows.map((r) => [r.order_num, r.program_source]).sort()).toEqual([['1200000002', 'workloss_order'], ['1200000003', 'workloss_item']]);
  });
});
