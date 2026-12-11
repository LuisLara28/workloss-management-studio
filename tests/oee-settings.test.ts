import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { endOeeSetting, listOeeSettings, saveOeeSetting, type OeeSettingInput } from '@/repositories/oee-settings.repo';
import { applyPerformancePolicy, oeeAfterPolicy, pctWith, resolveOee, scopeKey, versusTarget } from '@/services/productivity/oee-settings';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';

let db: NodeAdapter;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(() => db.close());

const base = { oeeTarget: null, availabilityTarget: null, performanceTarget: null, qualityTarget: null, performanceOver100: null, decimals: null, note: '' } satisfies Partial<OeeSettingInput>;
const save = (x: Partial<OeeSettingInput> & Pick<OeeSettingInput, 'scope' | 'context' | 'from'>) => saveOeeSetting(db, { ...base, ...x });

describe('OEE settings: levels and inheritance', () => {
  it('starts with a global row that keeps today’s behaviour', async () => {
    const r = resolveOee(await listOeeSettings(db), { machine: 'SLF01' }, '2026-12-01');
    expect(r).toMatchObject({ oeeTarget: null, performanceOver100: 'show_flagged', decimals: 1 });
    expect(r.source.decimals?.scope).toBe('global');
  });

  it('takes each field from the most specific level that sets it', async () => {
    await save({ scope: 'global', context: {}, from: '2026-12-01', oeeTarget: 0.6, availabilityTarget: 0.8, decimals: 1, performanceOver100: 'show_flagged' });
    await save({ scope: 'process', context: { process: 'flm' }, from: '2026-01-01', oeeTarget: 0.55 });
    await save({ scope: 'machine', context: { machine: 'SLF01' }, from: '2026-01-01', availabilityTarget: 0.7 });
    await save({ scope: 'program', context: { program: 'Tesla Opal' }, from: '2026-01-01', qualityTarget: 0.99 });
    await save({ scope: 'machine_program', context: { machine: 'SLF01', program: 'TESLA OPAL' }, from: '2026-01-01', oeeTarget: 0.5 });
    const rows = await listOeeSettings(db);
    const r = resolveOee(rows, { machine: 'slf01', process: 'FLM', program: 'tesla opal' }, '2026-12-05');
    expect(r).toMatchObject({ oeeTarget: 0.5, availabilityTarget: 0.7, qualityTarget: 0.99, performanceTarget: null });
    expect(r.source.oeeTarget).toMatchObject({ scope: 'machine_program', key: 'SLF01|TESLA OPAL' });
    expect(r.source.availabilityTarget?.scope).toBe('machine');
    const other = resolveOee(rows, { machine: 'SLF02', process: 'FLM' }, '2026-12-05');
    expect(other).toMatchObject({ oeeTarget: 0.55, availabilityTarget: 0.8 });
    // Before the global change of 2026-12-01 the default global row applies.
    expect(resolveOee(rows, { machine: 'SLF02' }, '2026-11-30').availabilityTarget).toBeNull();
  });

  it('a change from a date ends the previous row the day before; past dates keep their settings', async () => {
    await save({ scope: 'machine', context: { machine: 'SLF02' }, from: '2026-09-01', oeeTarget: 0.4 });
    await save({ scope: 'machine', context: { machine: 'SLF02' }, from: '2026-11-01', oeeTarget: 0.45 });
    const rows = await listOeeSettings(db);
    expect(resolveOee(rows, { machine: 'SLF02' }, '2026-10-31').oeeTarget).toBe(0.4);
    expect(resolveOee(rows, { machine: 'SLF02' }, '2026-11-01').oeeTarget).toBe(0.45);
    expect(rows.filter((r) => r.scope === 'machine').map((r) => [r.from, r.to])).toEqual([['2026-11-01', null], ['2026-09-01', '2026-10-31']]);
    // Changing again from an earlier date supersedes the later row and keeps it as history.
    await save({ scope: 'machine', context: { machine: 'SLF02' }, from: '2026-10-15', oeeTarget: 0.42 });
    const after = await listOeeSettings(db);
    expect(after.filter((r) => r.scope === 'machine' && r.supersededAt !== null)).toHaveLength(1);
    expect(resolveOee(after, { machine: 'SLF02' }, '2026-11-20').oeeTarget).toBe(0.42);
    await endOeeSetting(db, 'machine', 'SLF02', '2026-12-01');
    expect(resolveOee(await listOeeSettings(db), { machine: 'SLF02' }, '2026-12-02').oeeTarget).toBeNull();
    const log = await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM audit_logs WHERE entity_type = 'oee_settings'");
    expect(Number(log[0]!.n)).toBe(4);
  });

  it('refuses incomplete scopes and empty settings, and notes OEE targets that disagree with A × P × Q', async () => {
    await expect(save({ scope: 'program_class', context: { program: 'X' }, from: '2026-12-01', oeeTarget: 0.5 })).rejects.toThrow(/program and class/);
    await expect(save({ scope: 'machine', context: { machine: 'SLF01' }, from: '2026-12-01' })).rejects.toThrow(/at least one value/);
    await save({ scope: 'machine', context: { machine: 'SLF01' }, from: '2026-12-01', oeeTarget: 0.6, availabilityTarget: 0.8, performanceTarget: 0.8, qualityTarget: 0.98 });
    const r = (await listOeeSettings(db)).find((x) => x.scope === 'machine')!;
    expect(r.note).toMatch(/differs from A × P × Q targets \(62\.7 %\)/);
    expect(scopeKey('program_class', { program: ' tesla ', cls: 'p' })).toBe('TESLA|P');
  });
});

describe('display policy', () => {
  it('never caps performance: shows it, or makes it Not available with the reason', () => {
    const p = { value: 1.12 };
    expect(applyPerformancePolicy(p, 'show_flagged')).toBe(p);
    const na = applyPerformancePolicy(p, 'not_available');
    expect(na.value).toBeNull();
    expect(na.reason).toMatch(/production standard/);
    expect(oeeAfterPolicy({ value: 0.8 }, na, { value: 0.99 }).value).toBeNull();
    expect(oeeAfterPolicy({ value: 0.8 }, { value: 0.5 }, { value: 0.5 }).value).toBeCloseTo(0.2, 12);
  });

  it('formats with the chosen decimals and compares with targets', () => {
    expect(pctWith(0.41056, 2)).toBe('41.06%');
    expect(pctWith(null, 1)).toBe('—');
    expect(versusTarget(0.41, 0.45)).toMatchObject({ met: false });
    expect(versusTarget(0.45, 0.45)?.met).toBe(true);
    expect(versusTarget(null, 0.45)).toBeNull();
  });
});
