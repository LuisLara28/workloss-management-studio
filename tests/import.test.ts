import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { executeImport, listImportBatches, listImportErrors, rollbackBlockers, rollbackImport, type DefectPlan, type WorklossPlan } from '@/repositories/import.repo';
import { periodSums, topDefects } from '@/repositories/workloss.repo';
import { parseDate, parseNumber, parseTime } from '@/services/import/normalize';
import { excelSerialToISO } from '@/services/import/parse';
import { buildPlan, readTable, stageFile } from '@/services/import/pipeline';
import { autoMap, DEFAULT_OPTIONS, detectKind, type ImportKind } from '@/services/import/profiles';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';
import { DEFECT_CATEGORIES } from '@/services/calc/defect-categories';

// The 56 columns of Cognos "Workloss_Full_Detail" exports, in order (from the workbook's Power Query).
const COGNOS = ['Bus Unit', 'Plant', 'Processing Order', 'Cust', 'Cust Name', 'Division', 'Acct', 'Stock Item', 'Class', 'Description',
  'Processing Order Std Price', 'Machine', 'RunDate', 'RunTime', 'Finished Order', 'Finished Order Item', 'Finished Order Std Price',
  'Finished Qty', 'Finished Quality Code', 'Program', 'PPS - Program', 'Finished Type', 'Raw Class', 'Raw Stock Item', 'VTXT2', 'Raw Type',
  'Raw Description', 'Raw Owner', 'Vendor', 'Required Qty', 'Allocated Qty', 'Vendor Defect Qty', 'Vendor Defects Not Processed',
  'Shawmut Explained Defect Qty', 'Unexplained Qty', 'Unit Cost', 'Unit Conv Factor', 'Total Value', 'Finished Goods Cost', 'Gross Worklss $',
  'Net Workloss $', 'Unexplained Cost', 'Order Status', 'Work Cost %', 'QUALITY', 'Pre-Lam Alloc $', 'To Be Reworked Qty', 'Production Variance',
  'Headliner?', 'XFLX03', 'ME', 'RAW Style', 'RankNum', 'InspQty1x', 'FlameSetup', 'Workloss Budget'];

interface Line {
  po: string;
  program: string;
  machine: string;
  date: string;
  raw: string;
  fgc: string;
  net: string;
  pre?: string;
  unexpl?: string;
  qty?: string;
  gross?: string;
  status?: string;
  tbr?: string;
}

function cognosFile(lines: Line[]): Uint8Array {
  const rows = lines.map((l) => {
    const r: Record<string, string> = Object.fromEntries(COGNOS.map((h) => [h, '']));
    Object.assign(r, {
      'Processing Order': l.po, 'Stock Item': `${l.po.slice(-4)}A`, Class: 'P', Machine: l.machine, RunDate: l.date, RunTime: '51907',
      'Finished Qty': l.qty ?? '1,000.5', 'PPS - Program': l.program, 'Raw Stock Item': l.raw, 'Shawmut Explained Defect Qty': '4.68',
      'Unexplained Qty': '2.5', 'Finished Goods Cost': l.fgc, 'Net Workloss $': l.net, 'Unexplained Cost': l.unexpl ?? '0',
      'Pre-Lam Alloc $': l.pre ?? '0', FlameSetup: 'FS-3665', 'Gross Worklss $': l.gross ?? '', 'Order Status': l.status ?? '',
      'To Be Reworked Qty': l.tbr ?? '',
    });
    return COGNOS.map((h) => r[h]).join('\t');
  });
  const text = `${COGNOS.join('\t')}\r\n${rows.join('\r\n')}\r\n`;
  const body = Buffer.from(text, 'utf16le');
  return new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xfe]), body]));
}

const DAY1: Line[] = [
  { po: '1200043489', program: 'HO-2ZY-CNSL', machine: 'SLF01', date: '11/18/2026', raw: '240395', fgc: '259.4907', net: '17.6579', unexpl: '15.2008' },
  { po: '1200043489', program: 'HO-2ZY-CNSL', machine: 'SLF01', date: '11/18/2026', raw: '246979', fgc: '602.4138', net: '(25.4924)', unexpl: '-31.1964' },
  { po: '1200043489', program: 'HO-2ZY-CNSL', machine: 'SLF01', date: '11/18/2026', raw: '246979', fgc: '602.4138', net: '(25.4924)', unexpl: '-31.1964' },
  { po: '1200047989', program: 'FD-P702-DOOR', machine: 'SLF02', date: '11/18/2026', raw: '237649', fgc: '4,513.20', net: '588.87' },
  { po: '1200047989', program: 'FD-P702-DOOR', machine: 'SLF02', date: '11/18/2026', raw: '237649', fgc: '100', net: '10' },
  { po: '1200050001', program: 'BAKE-PRG', machine: 'SLO01', date: '11/19/2026', raw: '251025LAM', fgc: '1100', net: '40', pre: '1000' },
  { po: '1200050002', program: 'BAKE-PRG', machine: 'SLO01', date: 'not a date', raw: 'X', fgc: '1', net: '1' },
  { po: '1200050003', program: 'BAKE-PRG', machine: 'SLO01', date: '11/19/2026', raw: 'Y', fgc: 'abc', net: '1' },
];

async function importFile(db: NodeAdapter, name: string, bytes: Uint8Array, opts: { sheet?: string; kind?: ImportKind } = {}) {
  const file = await stageFile(name, bytes);
  const table = readTable(file, opts.sheet ?? null);
  const kind = opts.kind ?? detectKind(name, table.headers)!;
  const plan = await buildPlan(db, { file, table, kind, mapping: autoMap(kind, table.headers), options: DEFAULT_OPTIONS, dataSourceId: null });
  return { file, table, plan, run: () => executeImport(db, plan) };
}

const all = { from: '2026-01-01', to: '2026-12-31', machineIds: [], programIds: [], classIds: [] };

describe('value parsing', () => {
  it('reads Cognos and Excel number, date and time formats', () => {
    expect(parseNumber('(1,234.50)')).toBe(-1234.5);
    expect(parseNumber('$12.30')).toBe(12.3);
    expect(parseNumber('12%')).toBeCloseTo(0.12);
    expect(parseNumber('-')).toBeNull();
    expect(parseNumber('abc')).toBeUndefined();
    expect(parseDate('11/18/2026')).toBe('2026-11-18');
    expect(parseDate('2026-11-18 00:00:00')).toBe('2026-11-18');
    expect(parseDate(46344)).toBe('2026-11-18');
    expect(parseDate('18-Nov-2026')).toBe('2026-11-18');
    expect(parseDate('13/45/2026')).toBeUndefined();
    expect(parseTime(51907)).toBe('05:19:07');
    expect(parseTime('51907')).toBe('05:19:07');
    expect(parseTime(0.5)).toBe('12:00:00');
  });

  it('converts Excel serial dates like SheetJS does', () => {
    for (const serial of [1, 59, 61, 365, 36526, 45000, 46344, 46344.99, 2958465]) {
      const p = XLSX.SSF.parse_date_code(serial);
      const expected = `${String(p.y).padStart(4, '0')}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
      expect(excelSerialToISO(serial)).toBe(expected);
    }
    expect(excelSerialToISO(60)).toBeNull(); // Excel's 1900-02-29 does not exist
    expect(excelSerialToISO(0)).toBeNull();
  });
});

describe('Cognos workloss import', () => {
  it('reviews absent orders without deleting history; confirms exclusions and restores them when a newer snapshot contains the order', async () => {
    const db = await freshDb();
    const a: Line = {po:'PO-A',program:'P',machine:'SLF01',date:'2026-12-07',raw:'R',fgc:'1000',net:'2050.61'};
    const b: Line = {...a,po:'PO-B',net:'100'};
    const first = await importFile(db,'Workloss_Full_Detail_2026-12-09.csv',cognosFile([a,b]));
    await first.run();
    const second = await importFile(db,'Workloss_Full_Detail_2026-12-10.csv',cognosFile([b]));
    const plan = second.plan as WorklossPlan;
    expect(plan.missingSourceOrders?.map(o=>o.orderNumber)).toEqual(['PO-A']);
    await second.run();
    expect((await periodSums(db,all,cfg)).netWorkloss).toBeCloseTo(2150.61);
    const reviewed = await importFile(db,'Workloss_Full_Detail_2026-12-10.csv',cognosFile([b]));
    const reviewPlan = reviewed.plan as WorklossPlan;
    const batch = await executeImport(db,{...reviewPlan,confirmedMissingIds:reviewPlan.missingSourceOrders!.map(o=>o.id)});
    expect((await periodSums(db,all,cfg)).netWorkloss).toBeCloseTo(100);
    expect((await db.select("SELECT id FROM production_orders WHERE order_number='PO-A'"))).toHaveLength(1);
    await rollbackImport(db,batch.batchId);
    expect((await periodSums(db,all,cfg)).netWorkloss).toBeCloseTo(2150.61);
    const again = await importFile(db,'Workloss_Full_Detail_2026-12-10.csv',cognosFile([b]));
    const againPlan = again.plan as WorklossPlan;
    await executeImport(db,{...againPlan,confirmedMissingIds:againPlan.missingSourceOrders!.map(o=>o.id)});
    const old = await importFile(db,'Workloss_Full_Detail_2026-12-09.csv',cognosFile([a,b]));
    await old.run();
    expect((await periodSums(db,all,cfg)).netWorkloss).toBeCloseTo(100);
    const newest = await importFile(db,'Workloss_Full_Detail_2026-12-11.csv',cognosFile([a,b]));
    await newest.run();
    expect((await periodSums(db,all,cfg)).netWorkloss).toBeCloseTo(2150.61);
  });

  it('decodes UTF-16 tab-separated files and maps the columns automatically', async () => {
    const db = await freshDb();
    const { table, plan } = await importFile(db, 'Workloss_Full_Detail_2026-11-20.csv', cognosFile(DAY1));
    expect(table.encoding).toBe('UTF-16 LE');
    expect(table.delimiter).toBe('\t');
    expect(table.headers).toHaveLength(56);
    const p = plan as WorklossPlan;
    expect(p.reportDate).toBe('2026-11-20');
    expect(p.errors.map((e) => e.rowNumber)).toEqual([8, 9]);
    expect(p.stats).toMatchObject({ newOrders: 3, duplicateRows: 1, mergedRows: 1, components: 4 });
    expect(p.stats.newMachines.sort()).toEqual(['SLF01', 'SLF02', 'SLO01']);
  });

  it('imports orders once, keeps quantities at order level and totals equal to the file', async () => {
    const db = await freshDb();
    const { run } = await importFile(db, 'Workloss_Full_Detail_2026-11-20.csv', cognosFile(DAY1));
    const result = await run();
    expect(result).toMatchObject({ inserted: 6, failed: 2 });
    const sums = await periodSums(db, all, cfg);
    expect(sums.finishedGoodsCost).toBeCloseTo(259.4907 + 602.4138 + 4513.2 + 100 + 1100, 4);
    expect(sums.netWorkloss).toBeCloseTo(17.6579 - 25.4924 + 588.87 + 10 + 40, 4);
    expect(sums.preLam).toBeCloseTo(1000 - 40, 4);
    const po = await db.select<Record<string, unknown>>("SELECT * FROM production_orders WHERE order_number = '1200043489'");
    expect(po[0]).toMatchObject({ produced_qty: 1000.5, rejected_qty: 4.68, production_date: '2026-11-18', run_datetime: '2026-11-18T05:19:07', latest_report_date: '2026-11-20' });
    const machines = await db.select('SELECT code, name, process_type FROM machines ORDER BY code');
    expect(machines).toEqual([
      { code: 'SLF01', name: 'Flame 1', process_type: 'flame' },
      { code: 'SLF02', name: 'Flame 2', process_type: 'flame' },
      { code: 'SLO01', name: 'SLO01', process_type: 'bake' },
    ]);
    const raw = await db.select<{ raw_data: string }>("SELECT raw_data FROM workloss_records WHERE component = '240395'");
    expect(JSON.parse(raw[0]!.raw_data)['Net Workloss $']).toBe('17.6579');
    const errors = await listImportErrors(db, result.batchId);
    expect(errors[0]?.message).toMatch(/Production date/);
    expect(errors[1]?.message).toMatch(/Finished goods cost/);
  });

  it('detects a file that was already imported and leaves unchanged orders alone', async () => {
    const db = await freshDb();
    await (await importFile(db, 'Workloss_Full_Detail_2026-11-20.csv', cognosFile(DAY1))).run();
    const again = await importFile(db, 'Workloss_Full_Detail_2026-11-20.csv', cognosFile(DAY1));
    expect(again.plan.previousImport?.status).toBe('completed');
    expect((again.plan as WorklossPlan).stats).toMatchObject({ newOrders: 0, replacedOrders: 0, unchangedOrders: 3 });
  });

  it('applies newer snapshots, ignores older ones and rolls back safely', async () => {
    const db = await freshDb();
    const first = await (await importFile(db, 'Workloss_Full_Detail_2026-11-20.csv', cognosFile(DAY1))).run();
    const before = await periodSums(db, all, cfg);

    const newer = cognosFile([
      { po: '1200043489', program: 'HO-2ZY-CNSL', machine: 'SLF01', date: '11/18/2026', raw: '240395', fgc: '259.4907', net: '30' },
      DAY1[3]!, DAY1[4]!,
    ]);
    const n = await importFile(db, 'Workloss_Full_Detail_2026-11-21.csv', newer);
    expect((n.plan as WorklossPlan).stats).toMatchObject({ replacedOrders: 1, unchangedOrders: 1 });
    const second = await n.run();
    const comps = await db.select("SELECT component, net_workloss FROM workloss_records wr JOIN production_orders po ON po.id = wr.production_order_id WHERE order_number = '1200043489'");
    expect(comps).toEqual([{ component: '240395', net_workloss: 30 }]);

    const older = await importFile(db, 'Workloss_Full_Detail_2026-11-19.csv', cognosFile([{ ...DAY1[0]!, net: '999' }]));
    expect((older.plan as WorklossPlan).stats.olderOrders).toBe(1);

    expect(await rollbackBlockers(db, first.batchId)).toHaveLength(1);
    await expect(rollbackImport(db, first.batchId)).rejects.toThrow(/later import/);

    await rollbackImport(db, second.batchId);
    const restored = await periodSums(db, all, cfg);
    expect(restored.netWorkloss).toBeCloseTo(before.netWorkloss, 6);
    expect(restored.finishedGoodsCost).toBeCloseTo(before.finishedGoodsCost, 6);
    const po = await db.select("SELECT latest_report_date FROM production_orders WHERE order_number = '1200043489'");
    expect(po).toEqual([{ latest_report_date: '2026-11-20' }]);

    await rollbackImport(db, first.batchId);
    expect(await db.select('SELECT COUNT(*) AS n FROM production_orders')).toEqual([{ n: 0 }]);
    expect(await db.select('SELECT COUNT(*) AS n FROM workloss_records')).toEqual([{ n: 0 }]);
    const history = await listImportBatches(db);
    expect(history.map((b) => b.status)).toEqual(['rolled_back', 'rolled_back']);
    expect(await db.select('PRAGMA foreign_key_check')).toEqual([]);
  });
});

describe('Jomar defect import', () => {
  const header = 'Plant,OrderNum,OrderType,RollID,DefectDate,Description,Qty,DefectCount,LamMachine,Defect Cost,DefectCode,LastRunDate,OrderItem,PPSProgram';
  const jomar = (lines: string[]) => new Uint8Array(Buffer.from(`${header}\n${lines.join('\n')}\n`, 'utf8'));
  const lines = [
    '1,1200043489,P,R1,11/18/2026,CREASES,10,1,SLF01,33.62,01,11/18/2026,9489A,HO-2ZY-CNSL',
    '1,1200043489,P,R2,11/18/2026,"DIRT, HEAVY",5,1,SLF01,12.00,02,11/18/2026,9489A,HO-2ZY-CNSL',
    '1,1200043489,P,R3,11/18/2026,VENDOR FLAW,5,1,SLF01,99.00,03,11/18/2026,9489A,HO-2ZY-CNSL',
    '1,1200047989,P,R4,11/18/2026,CREASES,-,1,SLF02,8.50,-,11/18/2026,7989A,FD-P702-DOOR',
    '1,1299999999,P,R5,11/18/2026,CREASES,3,1,SLF02,4.00,01,11/18/2026,X,UNKNOWN-PRG',
  ];

  it('skips defect code 3, links rows to orders and is idempotent', async () => {
    const db = await freshDb();
    await (await importFile(db, 'Workloss_Full_Detail_2026-11-20.csv', cognosFile(DAY1))).run();
    const j = await importFile(db, 'Jomar_Defect_Details_2026-11-20.csv', jomar(lines));
    const p = j.plan as DefectPlan;
    expect(p.excludedRows).toBe(1);
    expect(p.stats).toMatchObject({ newRows: 3, unmatchedRows: 1, duplicateRows: 0 });
    await j.run();
    // DIRT, HEAVY is not in the workbook catalog: Unclassified, so it is counted when every category is.
    expect((await topDefects(db, all, cfg, 10)).map((d) => d.code)).not.toContain('DIRT, HEAVY');
    const top = await topDefects(db, all, { ...cfg, rankingCategories: [...DEFECT_CATEGORIES] }, 10);
    expect(top.find((d) => d.code === 'CREASES')?.cost).toBeCloseTo(42.12);
    expect(top.find((d) => d.code === 'DIRT, HEAVY')?.cost).toBe(12);

    // The row of the order that is not imported waits for it instead of being skipped.
    expect(await db.select('SELECT order_number, defect_code, cost FROM defect_pending')).toEqual([{ order_number: '1299999999', defect_code: 'CREASES', cost: 4 }]);

    const again = await importFile(db, 'Jomar_Defect_Details_2026-11-21.csv', jomar(lines));
    expect((again.plan as DefectPlan).stats).toMatchObject({ newRows: 0, pendingRows: 0, duplicateRows: 4, unmatchedRows: 1 });
  });
});

describe('workbook sheets', () => {
  function workbook(): Uint8Array {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Notes'], ['ignore me']]), 'DAX_Audit');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['ReportDate', 'Processing Order', 'Stock Item', 'Class', 'Machine', 'RunDate', 'RunTime', 'PPS - Program', 'FlameSetup', 'Finished Goods Cost',
          'Net Workloss $', 'Unexplained Cost', 'Pre-Lam Alloc $', 'Finished Qty', 'Shawmut Explained Defect Qty', 'Unexplained Qty', 'Raw Stock Item', 'Shift', 'Shift Date'],
        [46248, '1200043489', '241739A', 'P', 'SLF01', 46226, 51907, 'HO-2ZY-CNSL', 'FS-3665', 259.4907, 17.6579, 15.2008, 0, 494.268, 4.68, 28.954, '240395', 'Night', 46225],
        [46248, '1200043489', '241739A', 'P', 'SLF01', 46226, 51907, 'HO-2ZY-CNSL', 'FS-3665', 602.4138, -25.4924, -31.1964, 0, 494.268, 4.68, -25.596, '246979', 'Night', 46225],
      ]),
      '_Staging_Workloss',
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Description', null, 'Defect Description', 'Ranking Rule', 'Classification', 'Active'],
        ['Awaiting Audit', null, 'CREASES', 'EXCLUDE', 'NON-PROCESS / EXTERNAL', true],
      ]),
      'Defect Catalog',
    );
    return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
  }

  it('lists sheets and imports the staging sheet with Excel serial dates', async () => {
    const db = await freshDb();
    const bytes = workbook();
    const file = await stageFile('Workloss_Analysis - MASTER.xlsx', bytes);
    expect(file.sheets).toEqual(['DAX_Audit', '_Staging_Workloss', 'Defect Catalog']);
    const { plan, run } = await importFile(db, file.name, bytes, { sheet: '_Staging_Workloss', kind: 'workloss_detail' });
    expect((plan as WorklossPlan).reportDate).toBe('2026-08-14');
    await run();
    expect(await db.select('SELECT production_date, shift, shift_date, flame_setup FROM production_orders')).toEqual([
      { production_date: '2026-07-23', shift: 'Night', shift_date: '2026-07-22', flame_setup: 'FS-3665' },
    ]);
  });

  it('applies catalog ranking rules so excluded defects leave the rankings', async () => {
    const db = await freshDb();
    await (await importFile(db, 'Workloss_Full_Detail_2026-11-20.csv', cognosFile(DAY1))).run();
    const jomarBytes = new Uint8Array(Buffer.from('OrderNum,Description,Qty,Defect Cost\n1200043489,CREASES,1,10\n1200043489,DIRT,1,5\n', 'utf8'));
    await (await importFile(db, 'Jomar_Defect_Details_2026-11-20.csv', jomarBytes)).run();
    expect((await topDefects(db, all, cfg)).map((d) => d.code)).toEqual(['CREASES', 'DIRT']);
    const cat = await importFile(db, 'Workloss_Analysis - MASTER.xlsx', workbook(), { sheet: 'Defect Catalog', kind: 'defect_catalog' });
    const result = await cat.run();
    expect((await topDefects(db, all, cfg)).map((d) => d.code)).toEqual(['DIRT']);
    await rollbackImport(db, result.batchId);
    expect((await topDefects(db, all, cfg)).map((d) => d.code)).toEqual(['CREASES', 'DIRT']);
  });
});

describe('28-day summary columns', () => {
  it('keeps Gross Workloss, To Be Reworked Qty and Order Status, and leaves them empty when the file has no value', async () => {
    const db = await freshDb();
    const lines: Line[] = [
      { po: '1200070001', program: 'P1', machine: 'SLF01', date: '11/20/2026', raw: 'A', fgc: '1000', net: '50', gross: '60.5', status: 'CLOSED', tbr: '3' },
      { po: '1200070001', program: 'P1', machine: 'SLF01', date: '11/20/2026', raw: 'B', fgc: '500', net: '5', gross: '(1.5)', status: 'CLOSED', tbr: '' },
      { po: '1200070002', program: 'P1', machine: 'SLF01', date: '11/20/2026', raw: 'A', fgc: '700', net: '7' },
    ];
    const { run } = await importFile(db, 'Workloss_Full_Detail_2026-11-21.csv', cognosFile(lines));
    await run();
    const rows = await db.select<{ order_number: string; order_status: string | null; gross: number | null; tbr: number | null }>(
      `SELECT po.order_number, po.order_status, SUM(wr.gross_workloss) AS gross, SUM(wr.to_be_reworked_qty) AS tbr
       FROM production_orders po JOIN workloss_records wr ON wr.production_order_id = po.id GROUP BY po.id ORDER BY po.order_number`,
    );
    expect(rows).toEqual([
      { order_number: '1200070001', order_status: 'CLOSED', gross: 59, tbr: 3 },
      { order_number: '1200070002', order_status: null, gross: null, tbr: null },
    ]);
  });
});

describe('imports after a program merge', () => {
  it('orders of a merged program code land on the surviving program', async () => {
    const { mergePrograms } = await import('@/repositories/master-lifecycle.repo');
    const db = await freshDb();
    await (await importFile(db, 'Workloss_Full_Detail_2026-11-20.csv', cognosFile(DAY1.slice(0, 5)))).run();
    const ids = Object.fromEntries((await db.select<{ id: number; code: string }>('SELECT id, code FROM programs')).map((p) => [p.code, Number(p.id)]));
    await mergePrograms(db, ids['HO-2ZY-CNSL']!, ids['FD-P702-DOOR']!);
    const later = [{ po: '1200060001', program: 'HO-2ZY-CNSL', machine: 'SLF01', date: '11/21/2026', raw: '240395', fgc: '300', net: '6' }];
    await (await importFile(db, 'Workloss_Full_Detail_2026-11-22.csv', cognosFile(later))).run();
    const [o] = await db.select<{ program_id: number }>("SELECT program_id FROM production_orders WHERE order_number = '1200060001'");
    expect(Number(o?.program_id)).toBe(ids['FD-P702-DOOR']);
    const merged = await db.select('SELECT id FROM production_orders WHERE program_id = ?', [ids['HO-2ZY-CNSL']!]);
    expect(merged).toEqual([]);
  });
});
