import { beforeEach, describe, expect, it } from 'vitest';
import {
  dependencies,
  listMerges,
  listProgramRows,
  mergePrograms,
  mergePreview,
  safeDelete,
  setArchived,
  setEffectiveDates,
  undoMerge,
  updateProgram,
} from '@/repositories/master-lifecycle.repo';
import { listPrograms } from '@/repositories/masterdata.repo';
import { periodSums } from '@/repositories/workloss.repo';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';

let db: NodeAdapter;
const all = { from: '2026-01-01', to: '2026-12-31', machineIds: [], programIds: [], classIds: [] };
const one = async <T>(sql: string, params: (string | number)[] = []) => (await db.select<T & Record<string, unknown>>(sql, params))[0]!;

beforeEach(async () => {
  db = await freshDb();
  await db.executeBatch(`
    INSERT INTO machines (id, code, name) VALUES (1, 'SLF01', 'Flame 1'), (2, 'SPARE', 'Never used');
    INSERT INTO programs (id, code) VALUES (1, 'HONDA 2YC'), (2, 'HONDA-2YC'), (3, 'UNUSED'), (4, 'TESLA');
    INSERT INTO subprograms (id, program_id, code) VALUES (10, 1, 'A'), (11, 2, 'A'), (12, 2, 'B');
    INSERT INTO production_orders (id, order_number, program_id, subprogram_id, machine_id, production_date) VALUES
      (1, 'O1', 1, 10, 1, '2026-12-01'),
      (2, 'O2', 2, 11, 1, '2026-12-02'),
      (3, 'O3', 2, 12, 1, '2026-12-03'),
      (4, 'O4', 4, NULL, 1, '2026-11-15');
    INSERT INTO workloss_records (production_order_id, finished_goods_cost, net_workloss, pre_lam_alloc) VALUES
      (1, 1000, 20, 100), (2, 500, 10, 0), (3, 700, 14, 30), (4, 900, 9, 0);
    INSERT INTO investigations (id, code, title, program_id, subprogram_id, detection_date) VALUES (1, 'INV-1', 'Wrinkles', 2, 11, '2026-12-03');
    INSERT INTO actions (id, code, title, program_id, created_date) VALUES (1, 'ACT-1', 'Check tension', 2, '2026-12-04');
    INSERT INTO workloss_targets (scope_type, scope_id, period, target_rate) VALUES ('program', 2, 'default', 0.02);`);
});

describe('dependency view and safe delete', () => {
  it('counts every reference to a program', async () => {
    const deps = Object.fromEntries((await dependencies(db, 'program', 2)).map((d) => [d.label, d.count]));
    expect(deps).toMatchObject({ 'Production orders': 2, Subprograms: 2, Investigations: 1, Actions: 1, 'Workloss targets': 1 });
  });

  it('deletes only records nothing refers to, and keeps the row in the audit log', async () => {
    await expect(safeDelete(db, 'program', 2)).rejects.toThrow(/still used .*Production orders: 2.*merge it/);
    await safeDelete(db, 'program', 3);
    expect(await db.select('SELECT id FROM programs WHERE id = 3')).toEqual([]);
    const log = await one<{ changes: string }>("SELECT changes FROM audit_logs WHERE entity_type = 'program' AND operation = 'delete'");
    expect(JSON.parse(log.changes).code).toBe('UNUSED');
    await safeDelete(db, 'machine', 2);
    await expect(safeDelete(db, 'machine', 1)).rejects.toThrow(/still used/);
  });

  it('refuses to change demo records', async () => {
    await db.execute("INSERT INTO programs (id, code, is_demo) VALUES (9, 'DEMO', 1)");
    await expect(safeDelete(db, 'program', 9)).rejects.toThrow(/Demo records/);
    await expect(setArchived(db, 'program', 9, true)).rejects.toThrow(/Demo records/);
  });
});

describe('archive, details and effective dates', () => {
  it('hides archived programs from pickers but keeps their history in every figure', async () => {
    const before = await periodSums(db, all, cfg);
    await setArchived(db, 'program', 4, true);
    expect((await listPrograms(db)).map((p) => p.code)).not.toContain('TESLA');
    expect(await periodSums(db, all, cfg)).toEqual(before);
    await setArchived(db, 'program', 4, false);
    expect((await listPrograms(db)).map((p) => p.code)).toContain('TESLA');
  });

  it('reports orders outside the effective dates without moving them', async () => {
    await setEffectiveDates(db, 'program', 4, { from: '2026-12-01', to: null });
    await updateProgram(db, 4, { name: 'Tesla Opal', customer: 'Tesla', notes: '' });
    const tesla = (await listProgramRows(db)).find((p) => p.code === 'TESLA')!;
    expect(tesla).toMatchObject({ name: 'Tesla Opal', customer: 'Tesla', notes: null, effectiveFrom: '2026-12-01', outsideEffective: 1, orders: 1 });
    await expect(setEffectiveDates(db, 'machine', 1, { from: '2026-12-10', to: '2026-12-01' })).rejects.toThrow(/ends before it starts/);
  });
});

describe('program merge', () => {
  it('previews what will move', async () => {
    const p = await mergePreview(db, 2, 1);
    expect(p).toMatchObject({ orders: 2, investigations: 1, actions: 1, subprogramsMoved: 1, subprogramsCombined: ['A'], targetsKept: 1 });
  });

  it('moves every reference in one transaction, keeps totals, and archives the merged program', async () => {
    const before = await periodSums(db, all, cfg);
    const id = await mergePrograms(db, 2, 1, 'Same program, two spellings in Cognos');
    expect(await periodSums(db, all, cfg)).toEqual(before);
    expect((await db.select<{ program_id: number; subprogram_id: number }>('SELECT program_id, subprogram_id FROM production_orders WHERE id IN (2, 3) ORDER BY id')).map((r) => [r.program_id, r.subprogram_id])).toEqual([
      [1, 10], // same-code subprogram A combined into the survivor's A
      [1, 12], // subprogram B moved under the survivor
    ]);
    expect(await one('SELECT program_id, subprogram_id FROM investigations WHERE id = 1')).toMatchObject({ program_id: 1, subprogram_id: 10 });
    expect(await one('SELECT program_id FROM actions WHERE id = 1')).toMatchObject({ program_id: 1 });
    expect(await one('SELECT is_active, merged_into_id FROM programs WHERE id = 2')).toMatchObject({ is_active: 0, merged_into_id: 1 });
    expect(await one("SELECT scope_id FROM workloss_targets WHERE scope_type = 'program'")).toMatchObject({ scope_id: 2 });
    const [m] = await listMerges(db);
    expect(m).toMatchObject({ id, sourceCode: 'HONDA-2YC', targetCode: 'HONDA 2YC', orders: 2, undoneAt: null });
    await expect(setArchived(db, 'program', 2, false)).rejects.toThrow(/Undo the merge/);
  });

  it('undoes a merge exactly, leaving orders a later import moved', async () => {
    const id = await mergePrograms(db, 2, 1);
    await db.execute('UPDATE production_orders SET program_id = 4 WHERE id = 3'); // a later import re-assigned O3
    const r = await undoMerge(db, id);
    expect(r).toEqual({ restored: 1, skipped: 1 });
    expect(await one('SELECT program_id, subprogram_id FROM production_orders WHERE id = 2')).toMatchObject({ program_id: 2, subprogram_id: 11 });
    expect(await one('SELECT program_id FROM production_orders WHERE id = 3')).toMatchObject({ program_id: 4 });
    expect(await one('SELECT program_id FROM subprograms WHERE id = 12')).toMatchObject({ program_id: 2 });
    expect(await one('SELECT program_id, subprogram_id FROM investigations WHERE id = 1')).toMatchObject({ program_id: 2, subprogram_id: 11 });
    expect(await one('SELECT is_active, merged_into_id FROM programs WHERE id = 2')).toMatchObject({ is_active: 1, merged_into_id: null });
    await expect(undoMerge(db, id)).rejects.toThrow(/already undone/);
  });

  it('follows chains: merging the survivor again re-points earlier merges, and undo goes in reverse order', async () => {
    const first = await mergePrograms(db, 2, 1);
    const second = await mergePrograms(db, 1, 4);
    expect(await one('SELECT merged_into_id FROM programs WHERE id = 2')).toMatchObject({ merged_into_id: 4 });
    await expect(undoMerge(db, first)).rejects.toThrow(/Undo that merge first/);
    await undoMerge(db, second);
    expect(await one('SELECT merged_into_id FROM programs WHERE id = 2')).toMatchObject({ merged_into_id: 1 });
    await undoMerge(db, first);
    expect(await one('SELECT COUNT(*) AS n FROM production_orders WHERE program_id = 2')).toMatchObject({ n: 2 });
  });

  it('refuses merges that would hide a program twice', async () => {
    await mergePrograms(db, 2, 1);
    await expect(mergePrograms(db, 2, 4)).rejects.toThrow(/already merged/);
    await expect(mergePrograms(db, 4, 2)).rejects.toThrow(/merge into that one instead/);
    await expect(mergePrograms(db, 4, 4)).rejects.toThrow(/two different/);
  });
});
