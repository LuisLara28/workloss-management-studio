import { describe, expect, it } from 'vitest';
import { listCatalog, saveDepartment, saveOwner, updateMachine, updatePriority } from '@/repositories/catalog.repo';
import { getSetting, saveSettings } from '@/repositories/settings.repo';
import { CalcConfigSchema, DEFAULT_CALC_CONFIG, parseCalcConfig } from '@/validators/calc-config.schema';
import { SETTING_KEYS, ShortTextSchema } from '@/validators/settings.schema';
import { freshDb } from './helpers/setup';

describe('settings', () => {
  it('saves several settings at once and audits only what changed', async () => {
    const db = await freshDb();
    await saveSettings(db, { [SETTING_KEYS.plantName]: 'Leon', [SETTING_KEYS.currency]: 'USD' }, 'General settings changed');
    expect(await getSetting(db, SETTING_KEYS.plantName, ShortTextSchema)).toBe('Leon');
    const audit = await db.select<{ summary: string; changes: string }>("SELECT summary, changes FROM audit_logs WHERE entity_type = 'settings'");
    expect(audit).toHaveLength(1);
    expect(JSON.parse(audit[0]!.changes)).toEqual({ 'report.plantName': { from: '', to: 'Leon' } });

    await saveSettings(db, { [SETTING_KEYS.plantName]: 'Leon' }, 'General settings changed');
    expect(await db.select("SELECT 1 FROM audit_logs WHERE entity_type = 'settings'")).toHaveLength(1);
  });

  it('stores calculation rules and keeps defaults for keys an older version did not have', async () => {
    const db = await freshDb();
    const next = CalcConfigSchema.parse({ ...DEFAULT_CALC_CONFIG, schedule: { tolerance: 0.1 }, attention: { dueSoonDays: 3, highGapPp: 0.5 } });
    await saveSettings(db, { [SETTING_KEYS.calcConfig]: next }, 'Calculation rules changed');
    const stored = await getSetting(db, SETTING_KEYS.calcConfig, CalcConfigSchema);
    expect(stored.schedule.tolerance).toBe(0.1);
    expect(stored.attention).toEqual({ dueSoonDays: 3, highGapPp: 0.5 });

    const legacy = { ...DEFAULT_CALC_CONFIG } as Record<string, unknown>;
    delete legacy.schedule;
    delete legacy.attention;
    const merged = parseCalcConfig(legacy);
    expect(merged.schedule).toEqual(DEFAULT_CALC_CONFIG.schedule);
    expect(merged.attention).toEqual(DEFAULT_CALC_CONFIG.attention);
  });

  it('rejects rules outside their range', () => {
    expect(() => CalcConfigSchema.parse({ ...DEFAULT_CALC_CONFIG, attention: { dueSoonDays: -1, highGapPp: 1 } })).toThrow();
    expect(() => CalcConfigSchema.parse({ ...DEFAULT_CALC_CONFIG, schedule: { tolerance: 2 } })).toThrow();
  });
});

describe('master data', () => {
  it('edits machines, departments, owners and priorities', async () => {
    const db = await freshDb();
    await db.execute("INSERT INTO machines (code, name, process_type) VALUES ('SL01', 'SL01', 'other')");
    const id = (await listCatalog(db)).machines[0]!.id;
    await updateMachine(db, id, { name: 'Slitter 1', processType: 'bake', displayOrder: 2, active: true });
    await saveDepartment(db, null, { name: 'Quality', active: true });
    const dep = (await listCatalog(db)).departments.find((d) => d.name === 'Quality')!;
    await saveOwner(db, null, { name: 'Ana', email: 'ana@example.com', departmentId: dep.id, active: true });

    const c = await listCatalog(db);
    expect(c.machines[0]).toMatchObject({ code: 'SL01', name: 'Slitter 1', processType: 'bake', displayOrder: 2 });
    expect(c.owners.find((o) => o.name === 'Ana')).toMatchObject({ department: 'Quality', email: 'ana@example.com' });
    expect(await db.select("SELECT 1 FROM audit_logs WHERE entity_type = 'machine'")).toHaveLength(1);

    const [first, second] = c.priorities;
    await expect(updatePriority(db, first!.code, { label: first!.label, rank: second!.rank, active: true })).rejects.toThrow(/already uses order/);
    await updatePriority(db, first!.code, { label: 'Top', rank: 50, active: false });
    expect((await listCatalog(db)).priorities.find((p) => p.code === first!.code)).toMatchObject({ label: 'Top', rank: 50, active: false });
  });

  it('keeps demo records read-only and rejects invalid input', async () => {
    const db = await freshDb();
    await db.execute("INSERT INTO machines (code, name, is_demo) VALUES ('DEMO-1', 'Demo', 1)");
    const id = (await listCatalog(db)).machines[0]!.id;
    await expect(updateMachine(db, id, { name: 'X', processType: 'flame', displayOrder: 0, active: true })).rejects.toThrow(/read-only/);
    await expect(saveOwner(db, null, { name: 'Bob', email: 'not-an-email', departmentId: null, active: true })).rejects.toThrow();
    await expect(saveDepartment(db, null, { name: '  ', active: true })).rejects.toThrow();
  });
});
