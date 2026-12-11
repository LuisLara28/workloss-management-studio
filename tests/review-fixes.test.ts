/**
 * Fixes from the review of 1.0.0 with real data (2026-12-02): file-name dates, Jomar exports as rolling snapshots,
 * machines left out of the analysis (UNKNOWN), the data lag, migration 004 repairs and compacting.
 */
import { describe, expect, it } from 'vitest';
import { MIGRATIONS } from '@/database/migrations';
import { migrate } from '@/database/migrator';
import { updateMachine, listCatalog } from '@/repositories/catalog.repo';
import { executeImport, listImportBatches, rollbackBlockers, rollbackImport, type DefectPlan } from '@/repositories/import.repo';
import { compactDatabase, defectDaysToRefresh, storageStats } from '@/repositories/maintenance.repo';
import { dataBounds, orderStats, periodSums, sumsByMachine } from '@/repositories/workloss.repo';
import { listOrders } from '@/repositories/orders.repo';
import { listMachines } from '@/repositories/masterdata.repo';
import { buildPlan, readTable, stageFile } from '@/services/import/pipeline';
import { autoMap, DEFAULT_OPTIONS, detectKind, importOrder, reportDateFromFileName } from '@/services/import/profiles';
import { DEFAULT_CALC_CONFIG as cfg, parseCalcConfig } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import { NodeAdapter } from './helpers/node-adapter';

async function importText(db: NodeAdapter, name: string, text: string) {
  const file = await stageFile(name, new Uint8Array(Buffer.from(text, 'utf8')));
  const table = readTable(file, null);
  const kind = detectKind(name, table.headers)!;
  const plan = await buildPlan(db, { file, table, kind, mapping: autoMap(kind, table.headers), options: DEFAULT_OPTIONS, dataSourceId: null });
  return { plan, run: () => executeImport(db, plan) };
}

const COGNOS_HEAD = 'Processing Order,Machine,RunDate,PPS - Program,Raw Stock Item,Finished Goods Cost,Net Workloss $,Pre-Lam Alloc $,Class';
const cognos = (rows: string[]) => `${COGNOS_HEAD}\n${rows.join('\n')}\n`;
const JOMAR_HEAD = 'Plant,OrderNum,RollID,DefectDate,Description,Qty,Defect Cost,DefectCode,LastMachine,LastRunDate';
const jomar = (rows: string[]) => `${JOMAR_HEAD}\n${rows.join('\n')}\n`;

describe('report date from the file name', () => {
  it('reads Cognos month-first names and Jomar year-first names', () => {
    expect(reportDateFromFileName('Workloss_Full_Detail_11-12-2026.csv')).toBe('2026-11-12');
    expect(reportDateFromFileName('Workloss_Full_Detail_12-02-2026.csv')).toBe('2026-12-02');
    expect(reportDateFromFileName('Jomar_Defect_Details_2026-12-01.csv')).toBe('2026-12-01');
    expect(reportDateFromFileName('export_25-11-2026.csv')).toBe('2026-11-25'); // day first when above 12
    expect(reportDateFromFileName('Workloss_Full_Detail_13-13-2026.csv')).toBeNull();
    expect(reportDateFromFileName('Workloss_Full_Detail.csv')).toBeNull();
  });

  it('imports orders first (oldest first), then defect exports newest first', () => {
    const files = [
      { file: { name: 'Jomar_Defect_Details_2026-11-30.csv' }, kind: 'defect_detail' as const },
      { file: { name: 'Workloss_Full_Detail_12-02-2026.csv' }, kind: 'workloss_detail' as const },
      { file: { name: 'Jomar_Defect_Details_2026-12-02.csv' }, kind: 'defect_detail' as const },
      { file: { name: 'Workloss_Full_Detail_11-30-2026.csv' }, kind: 'workloss_detail' as const },
    ];
    expect([...files].sort(importOrder).map((f) => f.file.name)).toEqual([
      'Workloss_Full_Detail_11-30-2026.csv',
      'Workloss_Full_Detail_12-02-2026.csv',
      'Jomar_Defect_Details_2026-12-02.csv',
      'Jomar_Defect_Details_2026-11-30.csv',
    ]);
  });

  it('dates a Cognos batch from its name instead of the import day', async () => {
    const db = await freshDb();
    const { plan, run } = await importText(db, 'Workloss_Full_Detail_11-12-2026.csv', cognos(['PO-1,SLF01,11/11/2026,PRG,RAW,1000,20,0,P']));
    expect(plan.kind === 'workloss_detail' && plan.reportDate).toBe('2026-11-12');
    expect(plan.warnings.join(' ')).not.toMatch(/No report date/);
    await run();
    expect((await listImportBatches(db))[0]?.reportDate).toBe('2026-11-12');
  });
});

describe('Jomar exports are rolling snapshots', () => {
  async function setup() {
    const db = await freshDb();
    await (
      await importText(
        db,
        'Workloss_Full_Detail_11-21-2026.csv',
        cognos(['PO-1,SLF01,11/18/2026,PRG,RAW,1000,20,0,P', 'PO-2,SLF02,11/19/2026,PRG,RAW,1000,20,0,P', 'PO-3,SLF01,11/20/2026,PRG,RAW,1000,20,0,P']),
      )
    ).run();
    return db;
  }
  // Export of Nov 20: days 18 to 20. The row of PO-3 has no LastMachine yet.
  const exportA = jomar([
    '12,PO-1,R1,2026-11-18,CREASES,10,30,01,SLF01,2026-11-18',
    '12,PO-2,R2,2026-11-19,WRINKLES,5,15,01,SLF02,2026-11-19',
    '12,PO-3,R3,2026-11-20,CREASES,8,24,01,,',
    '12,OLD-9,R9,2026-11-20,CREASES,1,3,01,,',
  ]);
  // Export of Nov 21: days 19 to 21 (day 19 cut by the export time). PO-3's row now has LastMachine and a corrected qty.
  const exportB = jomar([
    '12,PO-2,R2,2026-11-19,WRINKLES,5,15,01,SLF02,2026-11-19',
    '12,PO-3,R3,2026-11-20,CREASES,6,18,01,SLF01,2026-11-21',
    '12,PO-3,R4,2026-11-21,DIRT,2,6,01,SLF01,2026-11-21',
  ]);
  const rows = (db: NodeAdapter) =>
    db.select<{ order: string; date: string; cost: number }>(
      `SELECT po.order_number AS "order", dr.defect_date AS date, dr.cost FROM defect_records dr
       JOIN production_orders po ON po.id = dr.production_order_id ORDER BY dr.defect_date, po.order_number, dr.cost`,
    );

  it('replaces changed rows of the covered days instead of adding them again', async () => {
    const db = await setup();
    const a = await importText(db, 'Jomar_Defect_Details_2026-11-20.csv', exportA);
    expect((a.plan as DefectPlan).stats).toMatchObject({ newRows: 3, unmatchedRows: 1, pendingRows: 1, removedRows: 0, replacedDays: 3 });
    await a.run();
    // The row of OLD-9 (order not imported) waits apart from errors.
    expect((await listImportBatches(db)).find((h) => h.fileName.endsWith('2026-11-20.csv'))).toMatchObject({ errorCount: 0, unmatchedCount: 1, pendingCount: 1, reportDate: '2026-11-20' });
    const b = await importText(db, 'Jomar_Defect_Details_2026-11-21.csv', exportB);
    const pb = b.plan as DefectPlan;
    expect(pb.snapshotDate).toBe('2026-11-21');
    // Nov 20 is covered in full by B and no longer has OLD-9's row: the waiting row goes as well.
    expect(pb.stats).toMatchObject({ newRows: 1 + 1, removedRows: 1, removedPendingRows: 1, keptDays: ['2026-11-19'] });
    await b.run();
    expect(await rows(db)).toEqual([
      { order: 'PO-1', date: '2026-11-18', cost: 30 },
      { order: 'PO-2', date: '2026-11-19', cost: 15 },
      { order: 'PO-3', date: '2026-11-20', cost: 18 },
      { order: 'PO-3', date: '2026-11-21', cost: 6 },
    ]);
    // The same export again changes nothing.
    const again = await importText(db, 'Jomar_Defect_Details_2026-11-21.csv', exportB);
    expect((again.plan as DefectPlan).stats).toMatchObject({ newRows: 0, removedRows: 0 });
    const hist = await listImportBatches(db);
    expect(hist.find((h) => h.fileName.endsWith('2026-11-20.csv'))).toMatchObject({ errorCount: 0, unmatchedCount: 0, reportDate: '2026-11-20' });
  });

  it('never lets an older export overwrite days a newer one replaced', async () => {
    const db = await setup();
    await (await importText(db, 'Jomar_Defect_Details_2026-11-20.csv', exportA)).run();
    await (await importText(db, 'Jomar_Defect_Details_2026-11-21.csv', exportB)).run();
    const old = await importText(db, 'Jomar_Defect_Details_2026-11-20.csv', exportA);
    // Nov 20 was replaced by the newer export; Nov 18 (cut first day) and Nov 19 still hold export A, so nothing changes.
    expect((old.plan as DefectPlan).stats).toMatchObject({ newRows: 0, removedRows: 0, keptDays: ['2026-11-20'] });
  });

  it('cleans duplicates left by 1.0.0 when the exports are imported again', async () => {
    const db = await setup();
    await (await importText(db, 'Jomar_Defect_Details_2026-11-20.csv', exportA)).run();
    // What 1.0.0 did: the changed row of PO-3 was added next to the old one.
    await db.execute(
      `INSERT INTO defect_records (production_order_id, defect_id, defect_date, quantity, cost, source_row_hash)
       SELECT production_order_id, defect_id, defect_date, 6, 18, 'legacy-dup' FROM defect_records WHERE cost = 24`,
    );
    await db.execute('DELETE FROM defect_snapshot_days');
    expect((await rows(db)).filter((r) => r.date === '2026-11-20')).toHaveLength(2);
    expect(await defectDaysToRefresh(db)).toEqual({ days: 3, first: '2026-11-18', last: '2026-11-20' });
    await (await importText(db, 'Jomar_Defect_Details_2026-11-21.csv', exportB)).run();
    expect((await rows(db)).filter((r) => r.date === '2026-11-20')).toEqual([{ order: 'PO-3', date: '2026-11-20', cost: 18 }]);
    // Days 18 and 19 are not refreshed by this export (18 is outside it, 19 is its cut first day).
    expect((await defectDaysToRefresh(db)).days).toBe(2);
  });

  it('rolls back a snapshot, restoring the rows it replaced', async () => {
    const db = await setup();
    await (await importText(db, 'Jomar_Defect_Details_2026-11-20.csv', exportA)).run();
    const before = await rows(db);
    const { batchId } = await (await importText(db, 'Jomar_Defect_Details_2026-11-21.csv', exportB)).run();
    const first = (await listImportBatches(db)).find((h) => h.fileName.endsWith('2026-11-20.csv'))!;
    expect((await rollbackBlockers(db, first.id)).join(' ')).toMatch(/later defect export/);
    await rollbackImport(db, batchId);
    expect(await rows(db)).toEqual(before);
    expect(await db.select('SELECT defect_date, snapshot_date FROM defect_snapshot_days ORDER BY defect_date')).toEqual([
      { defect_date: '2026-11-18', snapshot_date: '2026-11-20' },
      { defect_date: '2026-11-19', snapshot_date: '2026-11-20' },
      { defect_date: '2026-11-20', snapshot_date: '2026-11-20' },
    ]);
  });

  it('stores no copy of the source columns', async () => {
    const db = await setup();
    await (await importText(db, 'Jomar_Defect_Details_2026-11-20.csv', exportA)).run();
    expect(await db.select('SELECT COUNT(*) AS n FROM defect_records WHERE raw_data IS NOT NULL')).toEqual([{ n: 0 }]);
  });
});

describe('machines hidden from lists or not counted', () => {
  it('hides UNKNOWN orders from lists and machine charts while their amounts still count, as in Cognos', async () => {
    const db = await freshDb();
    await (
      await importText(db, 'Workloss_Full_Detail_11-21-2026.csv', cognos(['PO-1,SLF01,11/20/2026,PRG,RAW,1000,20,0,P', 'PO-2,,11/20/2026,PRG,RAW,500,0,0,P']))
    ).run();
    const f = { from: '2026-11-01', to: '2026-11-30', machineIds: [], programIds: [], classIds: [] };
    expect((await periodSums(db, f, cfg)).finishedGoodsCost).toBe(1500);
    expect((await orderStats(db, f, cfg)).orders).toBe(1);
    expect((await listOrders(db, { ...f, limit: 50 }, cfg)).rows.map((r) => r.orderNumber)).toEqual(['PO-1']);
    expect((await sumsByMachine(db, f, cfg)).map((m) => m.code)).toEqual(['SLF01']);
    expect((await listMachines(db)).map((m) => m.code)).toEqual(['SLF01']);
    const unknown = (await listCatalog(db)).machines.find((m) => m.code === 'UNKNOWN')!;
    expect(unknown).toMatchObject({ inAnalysis: true, listed: false, orders: 1 });
    // "Not counted": out of every figure.
    await updateMachine(db, unknown.id, { name: unknown.name, processType: unknown.processType, displayOrder: 0, active: true, inAnalysis: false, listed: false });
    expect((await periodSums(db, f, cfg)).finishedGoodsCost).toBe(1000);
    // "Counted": back in lists too.
    await updateMachine(db, unknown.id, { name: unknown.name, processType: unknown.processType, displayOrder: 0, active: true, inAnalysis: true, listed: true });
    expect((await orderStats(db, f, cfg)).orders).toBe(2);
  });
});

describe('data lag', () => {
  it('ends the data on the latest complete day and leaves the days still arriving out', async () => {
    const db = await freshDb();
    await (
      await importText(db, 'Workloss_Full_Detail_12-02-2026.csv', cognos(['PO-1,SLF01,11/30/2026,PRG,RAW,1000,20,0,P', 'PO-2,SLCNC,12/01/2026,PRG,RAW,20445,-3710,0,D']))
    ).run();
    const b = await dataBounds(db, { today: '2026-12-02', lagDays: 2 });
    expect(b).toMatchObject({ lastDate: '2026-11-30', newestDate: '2026-12-01', lastCostedDate: '2026-11-30' });
    const f = { from: '2026-11-05', to: '2026-12-02', machineIds: [], programIds: [], classIds: [], through: '2026-11-30' };
    expect((await periodSums(db, f, cfg)).netWorkloss).toBe(20);
    expect((await periodSums(db, { ...f, through: null }, cfg)).netWorkloss).toBe(-3690);
    expect(parseCalcConfig({}).dataLagDays).toBe(2);
  });
});

describe('migration 004', () => {
  it('repairs report dates, classifies unmatched rows and hides UNKNOWN from lists on an existing database', async () => {
    const db = new NodeAdapter();
    await migrate(db, MIGRATIONS.slice(0, 3));
    await db.executeBatch(`
      INSERT INTO machines (id, code, name) VALUES (1, 'SLF01', 'Flame 1'), (2, 'UNKNOWN', 'UNKNOWN');
      INSERT INTO programs (id, code) VALUES (1, 'PRG');
      INSERT INTO import_batches (id, kind, file_name, file_hash, status, report_date, imported_at) VALUES
        (1, 'workloss_detail', 'Workloss_Full_Detail_11-12-2026.csv', 'a', 'completed', '2026-12-02', '2026-12-02T14:16:00Z'),
        (2, 'workloss_detail', 'Workloss_Full_Detail_12-02-2026.csv', 'b', 'completed', '2026-12-02', '2026-12-02T14:17:00Z'),
        (3, 'workloss_detail', 'staging.xlsx', 'c', 'completed', '2026-08-14', '2026-12-02T14:18:00Z'),
        (4, 'defect_detail', 'Jomar_Defect_Details_2026-11-30.csv', 'd', 'completed', NULL, '2026-12-02T14:19:00Z');
      INSERT INTO production_orders (id, order_number, program_id, machine_id, production_date, latest_report_date, import_batch_id) VALUES
        (1, 'PO-1', 1, 1, '2026-11-11', '2026-12-02', 1), (2, 'PO-2', 1, 1, '2026-12-01', '2026-12-02', 2);
      INSERT INTO workloss_records (production_order_id, component, report_date, import_batch_id) VALUES (1, 'A', '2026-12-02', 1), (2, 'A', '2026-12-02', 2);
      INSERT INTO import_errors (import_batch_id, message) VALUES (4, 'Order 01805 is not in the database; row skipped'), (4, 'Unreadable number');
    `);
    expect(await migrate(db, MIGRATIONS)).toEqual(MIGRATIONS.map((m) => m.version).filter((v) => v >= 4));
    expect(await db.select('SELECT id, report_date FROM import_batches ORDER BY id')).toEqual([
      { id: 1, report_date: '2026-11-12' },
      { id: 2, report_date: '2026-12-02' },
      { id: 3, report_date: '2026-08-14' },
      { id: 4, report_date: '2026-11-30' },
    ]);
    expect(await db.select('SELECT order_number, latest_report_date FROM production_orders ORDER BY id')).toEqual([
      { order_number: 'PO-1', latest_report_date: '2026-11-12' },
      { order_number: 'PO-2', latest_report_date: '2026-12-02' },
    ]);
    expect(await db.select('SELECT report_date FROM workloss_records ORDER BY id')).toEqual([{ report_date: '2026-11-12' }, { report_date: '2026-12-02' }]);
    expect(await db.select('SELECT kind FROM import_errors ORDER BY id')).toEqual([{ kind: 'unmatched' }, { kind: 'error' }]);
    // Version 5 keeps UNKNOWN's amounts in totals and hides it from lists instead.
    expect(await db.select('SELECT code, in_analysis, listed FROM machines ORDER BY id')).toEqual([
      { code: 'SLF01', in_analysis: 1, listed: 1 },
      { code: 'UNKNOWN', in_analysis: 1, listed: 0 },
    ]);
    expect(await db.select('PRAGMA foreign_key_check')).toEqual([]);
  });
});

describe('compacting', () => {
  it('clears unused source copies and rewrites the file', async () => {
    const db = await freshDb();
    await db.executeBatch(`
      INSERT INTO machines (id, code, name) VALUES (1, 'SLF01', 'Flame 1');
      INSERT INTO programs (id, code) VALUES (1, 'PRG');
      INSERT INTO defects (id, code, name) VALUES (1, 'CREASES', 'CREASES');
      INSERT INTO production_orders (id, order_number, program_id, machine_id, production_date) VALUES (1, 'PO-1', 1, 1, '2026-11-11');
      INSERT INTO defect_records (production_order_id, defect_id, defect_date, cost, raw_data) VALUES (1, 1, '2026-11-11', 5, '{"a":1}');
    `);
    expect((await storageStats(db)).rowsWithSourceCopy).toBe(1);
    await compactDatabase(db);
    expect(await storageStats(db)).toEqual({ freeBytes: 0, rowsWithSourceCopy: 0 });
    expect(await db.select('SELECT cost FROM defect_records')).toEqual([{ cost: 5 }]);
  });
});

describe('Bake orders linked to their laminate', () => {
  it('links a Bake order to the lamination order of its raw stock item and groups it there when asked', async () => {
    const db = await freshDb();
    const head = 'Processing Order,Stock Item,Machine,RunDate,PPS - Program,Raw Stock Item,Finished Goods Cost,Net Workloss $,Pre-Lam Alloc $,Class';
    const file = [
      head,
      'LAM-OLD,251025LAM,SLF02,11/10/2026,TE-OPAL,247186,9000,90,0,P',
      'LAM-1,251025LAM,SLF01,11/18/2026,TE-OPAL,247186,10000,100,0,P',
      'LAM-LATER,251025LAM,SLF02,11/20/2026,TE-OPAL,247186,9000,90,0,P',
      'BK-1,251025BK,SLO01,11/18/2026,TE-OPAL,251025LAM,12000,60,10000,P',
      'BK-2,251031BK,SLO01,11/18/2026,TE-OPAL,251031LAM,5000,25,4000,P',
    ].join('\n');
    await (await importText(db, 'Workloss_Full_Detail_11-21-2026.csv', `${file}\n`)).run();
    const links = await db.select<{ up: string; down: string; source: string }>(
      `SELECT u.order_number AS up, d.order_number AS down, l.source FROM order_links l
       JOIN production_orders u ON u.id = l.upstream_order_id JOIN production_orders d ON d.id = l.downstream_order_id`,
    );
    // Latest laminate made on or before the Bake day; no laminate order for 251031LAM, so no link.
    expect(links).toEqual([{ up: 'LAM-1', down: 'BK-1', source: 'stock_item' }]);
    await (await importText(db, 'Workloss_Full_Detail_11-22-2026.csv', `${file}\n`)).run();
    expect(await db.select('SELECT COUNT(*) AS n FROM order_links')).toEqual([{ n: 1 }]);

    const slf01 = Number((await db.select<{ id: number }>("SELECT id FROM machines WHERE code = 'SLF01'"))[0]!.id);
    const f = { from: '2026-11-01', to: '2026-11-30', machineIds: [slf01], programIds: [], classIds: [] };
    expect((await periodSums(db, f, cfg)).netWorkloss).toBe(100);
    expect((await periodSums(db, f, { ...cfg, attributeConsecutiveToUpstream: true })).netWorkloss).toBe(160);
  });
});
