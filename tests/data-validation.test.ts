import { describe, expect, it } from 'vitest';
import { codeKey, scheduleIssues, similarCodes } from '@/services/validation/data-checks';
import { runValidation } from '@/repositories/data-validation.repo';
import type { ScheduleRow } from '@/repositories/personnel.repo';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';

const row = (start: string, end: string | null, shift: 'Day' | 'Night', machine: string, supervisor: string | null, leader: string | null): ScheduleRow => ({ start, end, shift, machine, supervisor, leader, crew: null });

describe('crew schedule coverage', () => {
  const full = [
    row('2026-08-01', null, 'Day', 'SLF01', 'Ana', 'Beto'),
    row('2026-08-01', null, 'Day', 'SLF02', 'Ana', 'Caro'),
    row('2026-08-01', null, 'Night', 'SLF01', 'Dani', 'Elena'),
    row('2026-08-01', null, 'Night', 'SLF02', 'Dani', 'Fer'),
  ];

  it('finds nothing when every shift has one supervisor and every leader machine one leader', () => {
    expect(scheduleIssues(full, '2026-12-01', '2026-12-10')).toEqual([]);
  });

  it('groups consecutive gap days and overlap days into runs', () => {
    const rows = [
      row('2026-08-01', '2026-12-03', 'Day', 'SLF01', 'Ana', 'Beto'),
      row('2026-12-06', null, 'Day', 'SLF01', 'Ana', 'Beto'),
      row('2026-12-08', '2026-12-09', 'Day', 'SLF01', null, 'Gil'),
      ...full.slice(1),
    ];
    const issues = scheduleIssues(rows, '2026-12-01', '2026-12-10');
    expect(issues).toEqual([
      { kind: 'gap', role: 'leader', shift: 'Day', machine: 'SLF01', from: '2026-12-04', to: '2026-12-05', days: 2, names: [] },
      { kind: 'conflict', role: 'leader', shift: 'Day', machine: 'SLF01', from: '2026-12-08', to: '2026-12-09', days: 2, names: ['Beto', 'Gil'] },
    ]);
  });

  it('a supervisor gap needs every machine of the shift to be empty, and placeholder names do not count', () => {
    const rows = [row('2026-08-01', null, 'Day', 'SLF01', 'Unassigned', 'Beto'), row('2026-08-01', null, 'Day', 'SLF02', '', 'Caro'), ...full.slice(2)];
    const issues = scheduleIssues(rows, '2026-12-01', '2026-12-02');
    expect(issues).toEqual([{ kind: 'gap', role: 'supervisor', shift: 'Day', machine: null, from: '2026-12-01', to: '2026-12-02', days: 2, names: [] }]);
  });

  it('starts at the tracking start', () => {
    expect(scheduleIssues([], '2026-07-30', '2026-08-01').every((i) => i.from === '2026-08-01')).toBe(true);
    expect(scheduleIssues([], '2026-07-01', '2026-07-31')).toEqual([]);
  });
});

describe('similar program codes', () => {
  it('groups codes that differ only in spaces, hyphens or case', () => {
    expect(codeKey(' Honda-2yc ')).toBe('HONDA2YC');
    const groups = similarCodes([{ code: 'HONDA 2YC' }, { code: 'HONDA-2YC' }, { code: 'TESLA' }, { code: 'honda2yc' }]);
    expect(groups.map((g) => g.map((x) => x.code))).toEqual([['HONDA 2YC', 'HONDA-2YC', 'honda2yc']]);
  });
});

describe('validation run', () => {
  it('reports each check with counts, amounts and rows, and changes nothing', async () => {
    const db = await freshDb();
    await db.executeBatch(`
      INSERT INTO machines (id, code, name) VALUES (1, 'SLF01', 'Flame 1');
      INSERT INTO machines (id, code, name, in_analysis) VALUES (2, 'OLD', 'Old', 0);
      INSERT INTO programs (id, code, effective_from) VALUES (1, 'HONDA 2YC', '2026-12-02'), (2, 'HONDA-2YC', NULL);
      INSERT INTO production_orders (id, order_number, program_id, machine_id, production_date, run_datetime, latest_report_date) VALUES
        (1, 'O1', 1, 1, '2026-12-01', '2026-12-01T14:00:00', '2026-12-02'),
        (2, 'O2', 2, 1, '2026-12-02', NULL, '2026-12-02'),
        (3, 'O3', 1, 1, '2026-12-03', '2026-12-03T14:00:00', '2026-12-02'),
        (4, 'O4', 1, 2, '2026-12-03', NULL, '2026-12-04');
      INSERT INTO workloss_records (production_order_id, component, finished_goods_cost, net_workloss) VALUES
        (1, 'a', 1000, 20), (1, 'b', 0, 5), (2, 'a', 500, 10), (4, 'a', 100, 1);
      INSERT INTO shift_crew_schedule (start_date, end_date, shift, machine, supervisor, leader) VALUES ('2026-08-01', NULL, 'Day', 'SLF01', 'Ana', NULL);`);
    const before = await db.select('SELECT * FROM production_orders ORDER BY id');
    const r = await runValidation(db, '2026-12-01', '2026-12-03', cfg);
    const by = Object.fromEntries(r.checks.map((c) => [c.id, c]));
    expect(by.uncosted).toMatchObject({ count: 1, rows: [['O3', '2026-12-03', 'SLF01', 'HONDA 2YC']] });
    expect(by['cost-rows']).toMatchObject({ count: 1, netWorkloss: 5 });
    expect(by['no-run-time']).toMatchObject({ count: 1, netWorkloss: 10 });
    // O1 and O3 run on the Day shift of SLF01, which has a supervisor but no leader; O2 has no run time (Unknown Date, not counted here).
    expect(by.personnel!.count).toBe(2);
    expect(by.effective).toMatchObject({ count: 1, rows: [['O1', '2026-12-01', 'HONDA 2YC', '2026-12-02 – …', 'SLF01', '… – …']] });
    expect(by['similar-programs']).toMatchObject({ count: 1, rows: [['HONDA 2YC  ·  HONDA-2YC', '3 / 1']] });
    expect(by['not-counted']).toMatchObject({ count: 1, netWorkloss: 1 });
    expect(by['future-dates']).toMatchObject({ count: 1, rows: [['O3', '2026-12-03', '2026-12-02']] });
    expect(r.schedule.some((s) => s.role === 'leader' && s.machine === 'SLF01' && s.kind === 'gap')).toBe(true);
    expect(await db.select('SELECT * FROM production_orders ORDER BY id')).toEqual(before);
  });
});
