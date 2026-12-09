import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { generateDemoDataset } from '@/services/demo/generator';
import { hasDemoData, loadDemoData, removeDemoData } from '@/repositories/demo.repo';
import { getSetting, setSetting } from '@/repositories/settings.repo';
import { getGlobalTarget, saveGlobalTarget } from '@/repositories/targets.repo';
import { DateFormatSchema, SETTING_KEYS } from '@/validators/settings.schema';
import { freshDb } from './helpers/setup';

const dir = mkdtempSync(join(tmpdir(), 'wms-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('persistence', () => {
  it('keeps data after closing and reopening the database file', async () => {
    const file = join(dir, 'reopen.db');
    const db = await freshDb(file);
    await setSetting(db, SETTING_KEYS.dateFormat, 'yyyy-MM-dd');
    await saveGlobalTarget(db, { period: '2026-11', targetRate: 0.02, targetAmount: 12000 });
    await db.execute("INSERT INTO programs (code) VALUES ('REAL-1')");
    db.close();

    const again = await freshDb(file);
    expect(await getSetting(again, SETTING_KEYS.dateFormat, DateFormatSchema)).toBe('yyyy-MM-dd');
    expect(await getGlobalTarget(again, '2026-11')).toMatchObject({ targetRate: 0.02, targetAmount: 12000, source: 'month' });
    expect(await again.select("SELECT code FROM programs")).toEqual([{ code: 'REAL-1' }]);
    again.close();
  });

  it('leaves nothing behind when a transaction fails', async () => {
    const db = await freshDb();
    await expect(
      db.transaction([
        { sql: "INSERT INTO programs (code) VALUES ('A')" },
        { sql: "INSERT INTO production_orders (order_number, program_id, machine_id, production_date) VALUES ('PO', ?, 999, '2026-11-01')", params: [{ $insertId: 0 }] },
      ]),
    ).rejects.toThrow(/statement 1 failed/);
    expect(await db.select('SELECT * FROM programs')).toEqual([]);
  });

  it('target fallback uses the default when a month has no target', async () => {
    const db = await freshDb();
    await saveGlobalTarget(db, { period: 'default', targetRate: 0.025, targetAmount: null });
    expect(await getGlobalTarget(db, '2026-12')).toMatchObject({ source: 'default', targetRate: 0.025 });
    await expect(saveGlobalTarget(db, { period: '2026-12', targetRate: null, targetAmount: null })).rejects.toThrow();
  });
});

describe('demo data', () => {
  it('is reproducible from its seed', () => {
    const a = generateDemoDataset('2026-11-30');
    const b = generateDemoDataset('2026-11-30');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.orders.length).toBeGreaterThan(600);
    expect(a.orders.some((o) => o.machine === 'SLO01' && o.upstream)).toBe(true);
    expect(a.orders[0]!.date).toBe('2026-09-02');
  });

  it('loads once and is removed without touching real data', async () => {
    const db = await freshDb();
    // Real data that shares a machine code with the demo set and references a demo program later.
    await db.executeBatch(`
      INSERT INTO machines (code, name, process_type) VALUES ('SLF01', 'Flame 1 (real)', 'flame');
      INSERT INTO programs (code) VALUES ('REAL-PRG');
    `);
    await loadDemoData(db, generateDemoDataset('2026-11-30'));
    expect(await hasDemoData(db)).toBe(true);
    await expect(loadDemoData(db, generateDemoDataset('2026-11-30'))).rejects.toThrow(/already loaded/);

    // A real order created on a demo program and a demo machine.
    await db.executeBatch(`
      INSERT INTO production_orders (order_number, program_id, machine_id, production_date)
      VALUES ('1200099999', (SELECT id FROM programs WHERE code = 'BR44-HEADLINER'), (SELECT id FROM machines WHERE code = 'SLF02'), '2026-11-20');
    `);
    await removeDemoData(db);

    expect(await hasDemoData(db)).toBe(false);
    expect(await db.select('SELECT COUNT(*) AS n FROM production_orders')).toEqual([{ n: 1 }]);
    expect(await db.select("SELECT name, is_demo FROM machines WHERE code = 'SLF01'")).toEqual([{ name: 'Flame 1 (real)', is_demo: 0 }]);
    expect(await db.select("SELECT is_demo FROM programs WHERE code = 'BR44-HEADLINER'")).toEqual([{ is_demo: 0 }]);
    expect(await db.select("SELECT is_demo FROM machines WHERE code = 'SLF02'")).toEqual([{ is_demo: 0 }]);
    expect(await db.select("SELECT code FROM machines WHERE code = 'SLO01'")).toEqual([]);
    for (const t of ['investigations', 'actions', 'projects', 'workloss_records', 'defect_records', 'savings_entries', 'comments']) {
      expect(await db.select(`SELECT COUNT(*) AS n FROM ${t}`)).toEqual([{ n: 0 }]);
    }
    expect(await db.select('PRAGMA foreign_key_check')).toEqual([]);
    expect(await db.select("SELECT code FROM programs WHERE code = 'REAL-PRG'")).toEqual([{ code: 'REAL-PRG' }]);
  });
});
