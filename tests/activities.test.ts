import { describe, expect, it } from 'vitest';
import { groupOf } from '@/features/actions/GanttView';
import type { ActionRow } from '@/repositories/actions.repo';
import { addWorkingDays, CalendarSchema, DEFAULT_CALENDAR, isWorkingDay, rotationBlocks, workingDays } from '@/services/activities/calendar';
import { createAction, listActions } from '@/repositories/actions.repo';
import { createInvestigation } from '@/repositories/investigations.repo';
import { freshDb } from './helpers/setup';

describe('working calendar', () => {
  it('counts Monday to Friday by default and skips holidays', () => {
    expect(isWorkingDay(DEFAULT_CALENDAR, '2026-12-11')).toBe(true); // Friday
    expect(isWorkingDay(DEFAULT_CALENDAR, '2026-12-12')).toBe(false); // Saturday
    expect(workingDays(DEFAULT_CALENDAR, '2026-12-07', '2026-12-20')).toBe(10);
    const cal = CalendarSchema.parse({ holidays: [{ date: '2026-12-25', name: 'Christmas' }] });
    expect(workingDays(cal, '2026-12-21', '2026-12-27')).toBe(4);
    expect(addWorkingDays(cal, '2026-12-23', 3)).toBe('2026-12-28');
    expect(workingDays(cal, '2026-12-10', '2026-12-01')).toBe(0);
  });

  it('follows a rotation pattern instead of the week when it is on', () => {
    const cal = CalendarSchema.parse({ rotation: { enabled: true, start: '2026-12-07', pattern: '11110000', blockDays: 14, blockLabels: ['Crew A', 'Crew B'] } });
    expect(['2026-12-07', '2026-12-10', '2026-12-11', '2026-12-15'].map((d) => isWorkingDay(cal, d))).toEqual([true, true, false, true]);
    expect(isWorkingDay(cal, '2026-12-06')).toBe(false); // before the start, the cycle runs backwards
    expect(workingDays(cal, '2026-12-07', '2026-12-22')).toBe(8);
    expect(rotationBlocks(cal, '2026-12-10', '2027-01-10').map((b) => [b.from, b.label])).toEqual([['2026-12-07', 'Crew A'], ['2026-12-21', 'Crew B'], ['2027-01-04', 'Crew A']]);
    expect(CalendarSchema.safeParse({ rotation: { pattern: '12' } }).success).toBe(false);
  });
});

describe('activity grouping', () => {
  it('lists activities with their kind, step, baseline and dependencies, grouped by any dimension', async () => {
    const db = await freshDb();
    const inv = await createInvestigation(db, { title: 'Grouping', problemDescription: null, programId: null, machineId: null, defectId: null, subprogramId: null, orderIds: [], financialImpact: 0, recurrence: 'unknown', detectionDate: '2026-12-01', dueDate: null, ownerName: null, priority: 'medium', sourceType: 'manual' });
    const a = await createAction(db, { title: 'Replace thermocouple', investigationId: inv.id, kind: 'countermeasure', tbpStep: 5, startDate: '2026-12-02', dueDate: '2026-12-09', ownerName: 'Ana' });
    const b = await createAction(db, { title: 'Go-live review', investigationId: inv.id, kind: 'milestone', tbpStep: 6, dueDate: '2026-12-15' });
    await db.execute('INSERT INTO action_dependencies (action_id, depends_on_action_id) VALUES (?, ?)', [b.id, a.id]);
    const rows = await listActions(db, {});
    const ms = rows.find((r) => r.id === b.id)!;
    expect(ms).toMatchObject({ kind: 'milestone', tbpStep: 6, dependsOn: [a.id], baselineDue: '2026-12-15' });
    expect(rows.find((r) => r.id === a.id)).toMatchObject({ baselineStart: '2026-12-02', baselineDue: '2026-12-09' });
    const g = (r: ActionRow, by: Parameters<typeof groupOf>[1]) => groupOf(r, by).label;
    expect(g(ms, 'step')).toBe('6. Implement');
    expect(g(ms, 'investigation')).toBe(inv.code);
    expect(g(ms, 'kind')).toBe('Milestone');
    expect(g(ms, 'owner')).toBe('Unassigned');
  });
});
