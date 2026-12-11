/** 1.0.5: Cognos names September files with a one-digit month (Workloss_Full_Detail_9-30-2026.csv). */
import { describe, expect, it } from 'vitest';
import { MIGRATIONS } from '@/database/migrations';
import { migrate } from '@/database/migrator';
import { executeImport, type WorklossPlan } from '@/repositories/import.repo';
import { cognosFilesToReimport } from '@/repositories/maintenance.repo';
import { buildPlan, readTable, stageFile } from '@/services/import/pipeline';
import { autoMap, DEFAULT_OPTIONS, detectKind, importOrder, reportDateFromFileName } from '@/services/import/profiles';
import { NodeAdapter } from './helpers/node-adapter';

describe('one-digit dates in file names', () => {
  it('are read', () => {
    expect(reportDateFromFileName('Workloss_Full_Detail_9-30-2026.csv')).toBe('2026-09-30');
    expect(reportDateFromFileName('Workloss_Full_Detail_8-14-2026.csv')).toBe('2026-08-14');
    expect(reportDateFromFileName('Workloss_Full_Detail_10-1-2026.csv')).toBe('2026-10-01');
    expect(reportDateFromFileName('Workloss_Full_Detail_9-1-2026.csv')).toBe('2026-09-01');
    expect(reportDateFromFileName('Jomar_Defect_Details_2026-9-3.csv')).toBe('2026-09-03');
    expect(reportDateFromFileName('Workloss_Full_Detail_9-31-2026.csv')).toBeNull();
    expect(reportDateFromFileName('Workloss_Full_Detail_123-30-2026.csv')).toBeNull();
  });

  it('put September files before October in Import all', () => {
    const f = (name: string) => ({ file: { name }, kind: 'workloss_detail' as const });
    const names = ['Workloss_Full_Detail_10-01-2026.csv', 'Workloss_Full_Detail_9-30-2026.csv', 'Workloss_Full_Detail_8-14-2026.csv'].map(f).sort(importOrder).map((x) => x.file.name);
    expect(names).toEqual(['Workloss_Full_Detail_8-14-2026.csv', 'Workloss_Full_Detail_9-30-2026.csv', 'Workloss_Full_Detail_10-01-2026.csv']);
  });
});

describe('migration 007', () => {
  const cognos = (rows: string[]) => `Processing Order,Machine,RunDate,PPS - Program,Raw Stock Item,Finished Goods Cost,Net Workloss $,Pre-Lam Alloc $,Class\n${rows.join('\n')}\n`;
  async function importText(db: NodeAdapter, name: string, text: string) {
    const file = await stageFile(name, new Uint8Array(Buffer.from(text, 'utf8')));
    const table = readTable(file, null);
    const kind = detectKind(name, table.headers)!;
    const plan = await buildPlan(db, { file, table, kind, mapping: autoMap(kind, table.headers), options: DEFAULT_OPTIONS, dataSourceId: null });
    return { plan: plan as WorklossPlan, run: () => executeImport(db, plan) };
  }

  it('dates batches imported with the fallback date, so later files update their orders again', async () => {
    const db = new NodeAdapter();
    await migrate(db, MIGRATIONS.slice(0, 6));
    // State left by 1.0.4: the September file was dated with the import day (Dec 2).
    await db.executeBatch(`
      INSERT INTO machines (id, code, name) VALUES (1, 'SLF01', 'Flame 1');
      INSERT INTO programs (id, code) VALUES (1, 'PRG');
      INSERT INTO import_batches (id, kind, file_name, file_hash, status, report_date, imported_at)
        VALUES (1, 'workloss_detail', 'Workloss_Full_Detail_9-30-2026.csv', 'h1', 'completed', '2026-12-02', '2026-12-02T00:10:00.000Z'),
               (2, 'workloss_detail', 'Workloss_Full_Detail_10-01-2026.csv', 'h2', 'completed', '2026-10-01', '2026-12-02T00:11:00.000Z');
      INSERT INTO production_orders (id, order_number, program_id, machine_id, production_date, latest_report_date, import_batch_id)
        VALUES (1, 'PO-1', 1, 1, '2026-09-29', '2026-12-02', 1);
      INSERT INTO workloss_records (production_order_id, component, report_date, finished_goods_cost, net_workloss, import_batch_id)
        VALUES (1, 'RAW', '2026-12-02', 1000, 40, 1);
    `);
    expect(await migrate(db, MIGRATIONS)).toEqual(MIGRATIONS.map((m) => m.version).filter((v) => v >= 7));
    expect(await db.select('SELECT id, report_date FROM import_batches ORDER BY id')).toEqual([
      { id: 1, report_date: '2026-09-30' },
      { id: 2, report_date: '2026-10-01' },
    ]);
    expect(await db.select('SELECT latest_report_date AS d FROM production_orders')).toEqual([{ d: '2026-09-30' }]);
    expect(await db.select('SELECT report_date AS d FROM workloss_records')).toEqual([{ d: '2026-09-30' }]);

    // Data Management asks to import the October file again (imported before the fix, after the fixed dates).
    expect(await cognosFilesToReimport(db)).toEqual({ files: 1, from: '2026-10-01' });

    // The October file is newer again: importing it now replaces the order's September values.
    const oct = await importText(db, 'Workloss_Full_Detail_10-01-2026.csv', cognos(['PO-1,SLF01,9/29/2026,PRG,RAW,1000,55,0,P']));
    expect(oct.plan.stats).toMatchObject({ replacedOrders: 1, olderOrders: 0 });
    await oct.run();
    expect(await db.select('SELECT net_workloss AS n FROM workloss_records')).toEqual([{ n: 55 }]);
    expect(await cognosFilesToReimport(db)).toEqual({ files: 0, from: null });
  });
});
