import { describe, expect, it } from 'vitest';
import { listHistory } from '@/repositories/entity.repo';
import { createTarget, deleteTarget, endTarget, listTargets, updateTarget } from '@/repositories/performance-targets.repo';
import { dayTargetStats, evaluateRate, evaluationLabel, resolveTarget, targetSegments, targetStatus, type TargetRecord } from '@/services/targets.service';
import type { PerformanceTargetInput } from '@/validators/targets.schema';
import { freshDb } from './helpers/setup';

const TODAY = '2026-12-01';
const plantInput = (p: Partial<PerformanceTargetInput> = {}): PerformanceTargetInput => ({
  name: 'Plant 2027',
  targetRate: 0.025,
  scopeType: 'plant',
  scopeId: null,
  effectiveFrom: '2027-01-01',
  effectiveTo: null,
  fiscalYear: 2027,
  comments: null,
  ...p,
});

const rec = (p: Partial<TargetRecord>): TargetRecord => ({
  id: 1, name: 'T', targetRate: 0.027, scopeType: 'plant', scopeId: null, effectiveFrom: '2026-01-01', effectiveTo: null, fiscalYear: null, comments: null, ...p,
});

describe('target evaluation service', () => {
  it('uses the unrounded value: 2.704 % is above a 2.70 % target, exactly 2.70 % is on target', () => {
    expect(evaluateRate(0.02704, 0.027).status).toBe('above_target');
    expect(evaluateRate(0.027, 0.027).status).toBe('on_target');
    expect(evaluateRate(0.0269999, 0.027).status).toBe('on_target');
    expect(evaluateRate(0.03, 0.027).gapPp).toBeCloseTo(0.3, 10);
    expect(evaluateRate(null, 0.027)).toMatchObject({ status: 'no_data', reason: 'no_rate' });
    expect(evaluateRate(0.01, null)).toMatchObject({ status: 'no_data', reason: 'no_target' });
  });

  it('does not evaluate a negative rate: credits larger than the loss are not a day that met the target', () => {
    expect(evaluateRate(-0.087, 0.027)).toMatchObject({ status: 'no_data', reason: 'negative_rate', rate: -0.087 });
    expect(evaluationLabel(evaluateRate(-0.006, 0.027))).toBe('Not evaluated (negative)');
    expect(evaluationLabel(evaluateRate(0, 0.027))).toBe('On Target'); // zero loss is a valid day on target
    const stats = dayTargetStats(
      [
        { date: '2026-11-26', rate: 0.022, valid: true },
        { date: '2026-11-27', rate: -0.006, valid: true },
        { date: '2026-11-28', rate: -0.087, valid: true },
        { date: '2026-11-30', rate: 0.024, valid: true },
      ],
      [rec({ id: 1 })],
    );
    expect(stats).toMatchObject({ evaluatedDays: 2, daysOnTarget: 2, daysAboveTarget: 0 });
  });

  it('falls back to the plant target when a scope has none, and prefers the scope target when it exists', () => {
    const targets = [rec({ id: 1 }), rec({ id: 2, scopeType: 'program', scopeId: 7, targetRate: 0.04, effectiveFrom: '2026-06-01' })];
    expect(resolveTarget(targets, '2026-07-01', { type: 'program', id: 7 })).toMatchObject({ target: { id: 2 }, inherited: false });
    expect(resolveTarget(targets, '2026-05-31', { type: 'program', id: 7 })).toMatchObject({ target: { id: 1 }, inherited: true });
    expect(resolveTarget(targets, '2026-07-01', { type: 'machine', id: 3 })).toMatchObject({ target: { id: 1 }, inherited: true });
    expect(resolveTarget(targets, '2025-12-31')).toBeNull();
  });

  it('derives the status from the dates', () => {
    expect(targetStatus({ effectiveFrom: '2027-01-01', effectiveTo: null }, TODAY)).toBe('scheduled');
    expect(targetStatus({ effectiveFrom: '2026-01-01', effectiveTo: null }, TODAY)).toBe('active');
    expect(targetStatus({ effectiveFrom: '2025-01-01', effectiveTo: '2025-12-31' }, TODAY)).toBe('archived');
  });

  it('splits a period that crosses a target change into segments with their own values', () => {
    const targets = [rec({ id: 1, effectiveTo: '2026-12-31' }), rec({ id: 2, targetRate: 0.025, effectiveFrom: '2027-01-01' })];
    expect(targetSegments(targets, '2026-12-30', '2027-01-02')).toEqual([
      { from: '2026-12-30', to: '2026-12-31', targetRate: 0.027, targetId: 1, name: 'T', inherited: false },
      { from: '2027-01-01', to: '2027-01-02', targetRate: 0.025, targetId: 2, name: 'T', inherited: false },
    ]);
  });

  it('never counts days without production or valid data as on target, and measures runs above target', () => {
    const targets = [rec({ id: 1 })];
    const stats = dayTargetStats(
      [
        { date: '2026-11-01', rate: 0.02, valid: true },
        { date: '2026-11-02', rate: 0.03, valid: true },
        { date: '2026-11-03', rate: null, valid: false }, // no production: skipped, does not break the run
        { date: '2026-11-04', rate: 0.0, valid: false }, // incomplete data: not counted even though 0 % < target
        { date: '2026-11-05', rate: 0.031, valid: true },
        { date: '2026-11-06', rate: 0.01, valid: true },
        { date: '2026-11-07', rate: 0.05, valid: true },
      ],
      targets,
    );
    expect(stats).toMatchObject({ evaluatedDays: 5, daysOnTarget: 2, daysAboveTarget: 3, currentAboveStreak: 1, longestAboveStreak: 2 });
    expect(stats.achievementRate).toBeCloseTo(0.4, 10);
    expect(stats.days.filter((d) => d.status === 'no_data').map((d) => d.date)).toEqual(['2026-11-03', '2026-11-04']);
  });
});

describe('performance_targets table', () => {
  it('starts with the official plant target of 2.70 % and its history entry', async () => {
    const db = await freshDb();
    const [t] = await listTargets(db, TODAY);
    expect(t).toMatchObject({ name: 'Plant Workloss target', targetRate: 0.027, scopeType: 'plant', effectiveFrom: '2026-01-01', effectiveTo: null, status: 'active' });
    expect((await listHistory(db, 'performance_target', t!.id))[0]?.operation).toBe('create');
  });

  it('rejects overlapping periods for the same scope, in the repository and in the database itself', async () => {
    const db = await freshDb();
    await expect(createTarget(db, plantInput())).rejects.toThrow(/Overlaps “Plant Workloss target”/);
    await expect(
      db.execute("INSERT INTO performance_targets (name, target_rate, scope_type, effective_from) VALUES ('x', 0.02, 'plant', '2026-06-01')"),
    ).rejects.toThrow(/overlap/);
    // Other scopes do not conflict with the plant target.
    const machine = Number((await db.select<{ id: number }>("INSERT INTO machines (code, name) VALUES ('SLF09', 'Flame 9') RETURNING id"))[0]!.id);
    await expect(createTarget(db, plantInput({ name: 'Flame 9', scopeType: 'machine', scopeId: machine, effectiveFrom: '2026-06-01' }))).resolves.toMatchObject({
      scopeName: 'SLF09',
    });
  });

  it('schedules a future target by ending the current one the day before, without touching its value', async () => {
    const db = await freshDb();
    const next = await createTarget(db, plantInput(), { endPrevious: true });
    const all = await listTargets(db, TODAY);
    expect(all.map((t) => [t.name, t.targetRate, t.effectiveFrom, t.effectiveTo, t.status])).toEqual([
      ['Plant 2027', 0.025, '2027-01-01', null, 'scheduled'],
      ['Plant Workloss target', 0.027, '2026-01-01', '2026-12-31', 'active'],
    ]);
    expect(resolveTarget(all, '2026-12-31')?.target.targetRate).toBe(0.027);
    expect(resolveTarget(all, '2027-01-01')?.target.targetRate).toBe(0.025);
    expect(next.status).toBe('scheduled');
  });

  it('locks the value of a target that already applied and keeps every change in its history', async () => {
    const db = await freshDb();
    const [current] = await listTargets(db, TODAY);
    await expect(updateTarget(db, current!.id, { ...current!, targetRate: 0.03 }, TODAY)).rejects.toThrow(/already been applied/);
    await expect(updateTarget(db, current!.id, { ...current!, effectiveTo: '2026-06-30' }, TODAY)).rejects.toThrow(/further into the past/);
    await updateTarget(db, current!.id, { ...current!, comments: 'Confirmed in the November review' }, TODAY);
    const ended = await endTarget(db, current!.id, TODAY, TODAY);
    expect(ended.effectiveTo).toBe(TODAY);
    const history = await listHistory(db, 'performance_target', current!.id);
    expect(history.map((h) => h.operation)).toEqual(['update', 'update', 'create']);
    expect(history[0]!.changes).toEqual([{ field: 'effectiveTo', from: null, to: TODAY }]);
  });

  it('deletes only scheduled targets', async () => {
    const db = await freshDb();
    const [current] = await listTargets(db, TODAY);
    await expect(deleteTarget(db, current!.id, TODAY)).rejects.toThrow(/Only scheduled targets/);
    const scheduled = await createTarget(db, plantInput({ effectiveFrom: '2027-03-01' }), { endPrevious: true });
    await deleteTarget(db, scheduled.id, TODAY);
    expect((await listTargets(db, TODAY)).map((t) => t.id)).toEqual([current!.id]);
    expect((await listHistory(db, 'performance_target', scheduled.id))[0]?.operation).toBe('delete');
  });

  it('validates the input', async () => {
    const db = await freshDb();
    await expect(createTarget(db, plantInput({ scopeType: 'program', scopeId: null }))).rejects.toThrow(/Choose the machine, class or program/);
    await expect(createTarget(db, plantInput({ effectiveTo: '2026-12-01' }))).rejects.toThrow(/on or after effective from/);
    await expect(createTarget(db, plantInput({ scopeType: 'program', scopeId: 999 }))).rejects.toThrow(/does not exist/);
  });
});
