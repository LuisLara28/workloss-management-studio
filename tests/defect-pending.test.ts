/**
 * 1.0.4: defect rows imported before their order wait in a queue and are linked when the order arrives; the cut first
 * day of a Jomar export never blocks the full day of another export.
 */
import { describe, expect, it } from 'vitest';
import { MIGRATIONS } from '@/database/migrations';
import { migrate } from '@/database/migrator';
import { executeImport, listImportBatches, listImportErrors, pendingDefectSummary, rollbackBlockers, rollbackImport, type DefectPlan } from '@/repositories/import.repo';
import { defectDaysToRefresh, defectFilesWithSkippedRows } from '@/repositories/maintenance.repo';
import { topDefects } from '@/repositories/workloss.repo';
import { buildPlan, readTable, stageFile } from '@/services/import/pipeline';
import { autoMap, DEFAULT_OPTIONS, detectKind } from '@/services/import/profiles';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import { NodeAdapter } from './helpers/node-adapter';

async function importText(db: NodeAdapter, name: string, text: string) {
  const file = await stageFile(name, new Uint8Array(Buffer.from(text, 'utf8')));
  const table = readTable(file, null);
  const kind = detectKind(name, table.headers)!;
  const plan = await buildPlan(db, { file, table, kind, mapping: autoMap(kind, table.headers), options: DEFAULT_OPTIONS, dataSourceId: null });
  return { plan, run: () => executeImport(db, plan) };
}

const cognos = (rows: string[]) => `Processing Order,Machine,RunDate,PPS - Program,Raw Stock Item,Finished Goods Cost,Net Workloss $,Pre-Lam Alloc $,Class\n${rows.join('\n')}\n`;
const jomar = (rows: string[]) => `Plant,OrderNum,RollID,DefectDate,Description,Qty,Defect Cost,DefectCode,LastMachine,LastRunDate\n${rows.join('\n')}\n`;
const all = { from: '2026-11-01', to: '2026-11-30', machineIds: [], programIds: [], classIds: [] };
const stored = async (db: NodeAdapter) =>
  db.select<{ order: string; date: string; cost: number }>(
    `SELECT po.order_number AS "order", dr.defect_date AS date, dr.cost FROM defect_records dr
     JOIN production_orders po ON po.id = dr.production_order_id ORDER BY dr.defect_date, po.order_number, dr.cost`,
  );

const DEFECTS = jomar([
  '12,PO-1,R1,2026-11-18,CREASES,10,30,01,SLF01,2026-11-18',
  '12,PO-2,R2,2026-11-19,WRINKLES,5,15,01,SLF02,2026-11-19',
  '12,PO-2,R3,2026-11-19,CREASES,1,5,01,SLF02,2026-11-19',
]);
const ORDERS = cognos(['PO-1,SLF01,11/18/2026,PRG-A,RAW,1000,40,0,P', 'PO-2,SLF02,11/19/2026,PRG-B,RAW,1000,25,0,D']);

describe('defect rows imported before their orders', () => {
  it('wait in the queue, count in no figure, and are linked when the Cognos file arrives', async () => {
    const db = await freshDb();
    const j = await importText(db, 'Jomar_Defect_Details_2026-11-20.csv', DEFECTS);
    expect((j.plan as DefectPlan).stats).toMatchObject({ newRows: 0, pendingRows: 3, unmatchedRows: 3 });
    const jomarBatch = await j.run();
    expect(await topDefects(db, all, cfg, 10)).toEqual([]);
    expect(await pendingDefectSummary(db)).toEqual({ rows: 3, orders: 2, cost: 50 });
    expect((await listImportErrors(db, jomarBatch.batchId, 'unmatched')).map((e) => e.rawValue)).toEqual(['PO-1', 'PO-2', 'PO-2']);

    const c = await (await importText(db, 'Workloss_Full_Detail_11-21-2026.csv', ORDERS)).run();
    expect(await stored(db)).toEqual([
      { order: 'PO-1', date: '2026-11-18', cost: 30 },
      { order: 'PO-2', date: '2026-11-19', cost: 5 },
      { order: 'PO-2', date: '2026-11-19', cost: 15 },
    ]);
    expect(await pendingDefectSummary(db)).toEqual({ rows: 0, orders: 0, cost: 0 });
    expect((await topDefects(db, all, cfg, 10)).map((d) => [d.code, d.cost])).toEqual([
      ['CREASES', 35],
      ['WRINKLES', 15],
    ]);
    expect((await listImportBatches(db)).find((b) => b.id === jomarBatch.batchId)).toMatchObject({ pendingCount: 0, unmatchedCount: 0 });

    // The Jomar file cannot be rolled back while the Cognos import that linked its rows is there.
    expect((await rollbackBlockers(db, jomarBatch.batchId)).join(' ')).toMatch(/later import/);
    // Rolling the Cognos file back puts the rows back in the queue.
    await rollbackImport(db, c.batchId);
    expect(await stored(db)).toEqual([]);
    expect(await pendingDefectSummary(db)).toEqual({ rows: 3, orders: 2, cost: 50 });
    // And then the Jomar file rolls back cleanly.
    await rollbackImport(db, jomarBatch.batchId);
    expect(await pendingDefectSummary(db)).toEqual({ rows: 0, orders: 0, cost: 0 });
  });

  it('links waiting rows when the Jomar file of another day is imported after the orders', async () => {
    const db = await freshDb();
    await (await importText(db, 'Jomar_Defect_Details_2026-11-20.csv', DEFECTS)).run();
    // Orders added outside an import (or by a version that did not link): the next defect import links them.
    await db.executeBatch(
      "INSERT INTO machines (id, code, name) VALUES (1, 'SLF01', 'Flame 1'); INSERT INTO programs (id, code) VALUES (1, 'PRG'); INSERT INTO production_orders (order_number, program_id, machine_id, production_date) VALUES ('PO-1', 1, 1, '2026-11-18');",
    );
    await (await importText(db, 'Jomar_Defect_Details_2026-11-25.csv', jomar(['12,PO-9,R9,2026-11-25,DIRT,1,2,01,SLF01,2026-11-25']))).run();
    expect(await stored(db)).toEqual([{ order: 'PO-1', date: '2026-11-18', cost: 30 }]);
    expect((await pendingDefectSummary(db)).rows).toBe(3); // two rows of PO-2 and the new PO-9 row
  });
});

describe('cut first day of an export', () => {
  // Export of Nov 21 covers 19 to 21; 19 is cut by the export time (only one of its two rows).
  const newer = jomar([
    '12,PO-2,R2,2026-11-19,WRINKLES,5,15,01,SLF02,2026-11-19',
    '12,PO-3,R4,2026-11-20,DIRT,2,6,01,SLF01,2026-11-20',
    '12,PO-3,R5,2026-11-21,DIRT,1,3,01,SLF01,2026-11-21',
  ]);
  // Export of Nov 20 covers 18 to 20 with day 19 in full.
  const older = jomar([
    '12,PO-1,R1,2026-11-18,CREASES,10,30,01,SLF01,2026-11-18',
    '12,PO-2,R2,2026-11-19,WRINKLES,5,15,01,SLF02,2026-11-19',
    '12,PO-2,R3,2026-11-19,CREASES,1,5,01,SLF02,2026-11-19',
    '12,PO-3,R4,2026-11-20,DIRT,2,6,01,SLF01,2026-11-20',
  ]);

  it('is replaced by the full day of an older export imported later (newest first)', async () => {
    const db = await freshDb();
    await (await importText(db, 'Workloss_Full_Detail_11-21-2026.csv', cognos(['PO-1,SLF01,11/18/2026,P,R,1000,40,0,P', 'PO-2,SLF02,11/19/2026,P,R,1000,25,0,D', 'PO-3,SLF01,11/20/2026,P,R,1000,9,0,D']))).run();
    await (await importText(db, 'Jomar_Defect_Details_2026-11-21.csv', newer)).run();
    expect(await db.select('SELECT defect_date, is_partial FROM defect_snapshot_days ORDER BY defect_date')).toEqual([
      { defect_date: '2026-11-19', is_partial: 1 },
      { defect_date: '2026-11-20', is_partial: 0 },
      { defect_date: '2026-11-21', is_partial: 0 },
    ]);
    const o = await importText(db, 'Jomar_Defect_Details_2026-11-20.csv', older);
    // 19 is full here: it replaces the cut version. 20 belongs to the newer export. 18 is this export's cut day.
    expect((o.plan as DefectPlan).stats).toMatchObject({ keptDays: ['2026-11-20'], newRows: 2 });
    await o.run();
    expect((await stored(db)).filter((r) => r.date === '2026-11-19').map((r) => r.cost)).toEqual([5, 15]);
    expect(await db.select("SELECT is_partial FROM defect_snapshot_days WHERE defect_date = '2026-11-19'")).toEqual([{ is_partial: 0 }]);
    // Marked days, cut or full, are not reported as days to refresh.
    expect((await defectDaysToRefresh(db)).days).toBe(0);
    // A later cut day never replaces a full one.
    const again = await importText(db, 'Jomar_Defect_Details_2026-11-22.csv', newer);
    expect((again.plan as DefectPlan).stats.keptDays).toEqual(['2026-11-19']);
  });
});

describe('migration 006', () => {
  it('creates the queue, forgets snapshot marks of empty days and lists files that skipped rows', async () => {
    const db = new NodeAdapter();
    await migrate(db, MIGRATIONS.slice(0, 5));
    await db.executeBatch(`
      INSERT INTO import_batches (id, kind, file_name, file_hash, status, report_date) VALUES (1, 'defect_detail', 'Jomar_Defect_Details_2026-12-01.csv', 'h1', 'completed', '2026-12-01');
      INSERT INTO defect_snapshot_days (defect_date, snapshot_date, import_batch_id) VALUES ('2026-11-30', '2026-12-01', 1);
      INSERT INTO import_errors (import_batch_id, message, kind) VALUES (1, 'Order 1 is not in the database; row skipped', 'unmatched');
    `);
    expect(await migrate(db, MIGRATIONS)).toEqual(MIGRATIONS.map((m) => m.version).filter((v) => v >= 6));
    expect(await db.select('SELECT COUNT(*) AS n FROM defect_snapshot_days')).toEqual([{ n: 0 }]);
    expect(await db.select('SELECT COUNT(*) AS n FROM defect_pending')).toEqual([{ n: 0 }]);
    expect(await defectFilesWithSkippedRows(db)).toEqual({ files: 1, rows: 1 });
    // Importing the same file again clears the notice.
    await db.execute("INSERT INTO import_batches (id, kind, file_name, file_hash, status) VALUES (2, 'defect_detail', 'Jomar_Defect_Details_2026-12-01.csv', 'h1', 'completed')");
    expect(await defectFilesWithSkippedRows(db)).toEqual({ files: 0, rows: 0 });
  });
});
