import { existsSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { crewSchedule, flameDaily, flameEvents, flameOeeRows, flameOrders as queryOrders } from '@/repositories/productivity-flame.repo';
import { getSetting, SETTINGS_DEFAULTS } from '@/repositories/settings.repo';
import { importProductivity } from '@/services/productivity/importer';
import { flameOee, reconcile } from '@/services/productivity/kpi';
import {
  availabilityLossByReason, buildOrders, buildPrograms, crewOf, lossCascade, shiftAllocation, shiftOf, sumAll, toPlantTime, trend, usDst,
} from '@/services/productivity/flame';
import { flameOeeFrom } from '@/services/productivity/kpi';
import { KpiApprovalsSchema, SETTING_KEYS } from '@/validators/settings.schema';
import type { NodeAdapter } from './helpers/node-adapter';
import { diskFiles } from './helpers/productivity-files';
import { freshDb } from './helpers/setup';

describe('Flame Productivity rules', () => {
  it('records the approved Flame OEE definition as a setting, not in code paths', async () => {
    const db = await freshDb();
    const approvals = await getSetting(db, SETTING_KEYS.productivityKpis, KpiApprovalsSchema);
    expect(approvals.flame_oee?.approvedOn).toBe('2026-12-08');
    expect(approvals.flame_oee?.definition).toMatch(/End Of Shift and Break are planned stops/);
    expect(Object.keys(approvals)).toEqual(['flame_oee']);
    expect(SETTINGS_DEFAULTS[SETTING_KEYS.productivityEventClock]).toBe('us_central');
    db.close();
  });

  it('reads the event clock as US Central time and assigns plant shifts like Workloss (Day 07:00–19:00)', () => {
    expect(usDst('2026-03-08', '015959')).toBe(false);
    expect(usDst('2026-03-08', '020000')).toBe(true);
    expect(usDst('2026-10-31', '085459')).toBe(true);
    expect(usDst('2026-11-01', '020000')).toBe(false);
    // End Of Shift starts 08:50 on the event clock before November 1 and 07:56 after: 07:50 and 07:56 at the plant.
    expect(toPlantTime('2026-10-28', '084914', 'us_central')).toEqual({ date: '2026-10-28', hms: '074914' });
    expect(toPlantTime('2026-11-03', '075600', 'us_central')).toEqual({ date: '2026-11-03', hms: '075600' });
    expect(toPlantTime('2026-10-01', '003000', 'us_central')).toEqual({ date: '2026-09-30', hms: '233000' });
    expect(toPlantTime('2026-10-01', '003000', 'plant_local')).toEqual({ date: '2026-10-01', hms: '003000' });
    expect(shiftOf('2026-10-28', '074914')).toEqual({ shift: 'Day', shiftDate: '2026-10-28' });
    expect(shiftOf('2026-10-28', '190000')).toEqual({ shift: 'Night', shiftDate: '2026-10-28' });
    expect(shiftOf('2026-10-29', '065959')).toEqual({ shift: 'Night', shiftDate: '2026-10-28' });
    // Stored event times are HH:MM:SS.
    expect(toPlantTime('2026-10-28', '08:49:14', 'us_central')).toEqual({ date: '2026-10-28', hms: '074914' });
    expect(shiftOf('2026-10-28', '06:59:59')).toEqual({ shift: 'Night', shiftDate: '2026-10-27' });
    expect(shiftOf('2026-10-28', '19:00:00')).toEqual({ shift: 'Night', shiftDate: '2026-10-28' });
    expect(usDst('2026-11-01', '01:59:59')).toBe(true);
  });

  it('finds supervisors and leaders with the Workloss personnel rules', () => {
    const crew = [
      { start_date: '2026-09-01', end_date: null, shift: 'Day' as const, machine: 'SLF01', supervisor: 'Ana', leader: 'Luis' },
      { start_date: '2026-09-01', end_date: '2026-09-30', shift: 'Day' as const, machine: 'SLF02', supervisor: 'Ana', leader: 'Mario' },
      { start_date: '2026-10-01', end_date: null, shift: 'Day' as const, machine: 'SLF02', supervisor: 'Beto', leader: '' },
    ];
    expect(crewOf(crew, 'Day', '2026-09-15', 'SLF02', 'supervisor')).toBe('Ana');
    expect(crewOf(crew, 'Day', '2026-09-15', 'SLF02', 'leader')).toBe('Mario');
    expect(crewOf(crew, 'Day', '2026-10-15', 'SLF02', 'supervisor')).toBe('Conflict');
    expect(crewOf(crew, 'Day', '2026-10-15', 'SLF02', 'leader')).toBe('Unassigned');
    expect(crewOf(crew, 'Night', '2026-10-15', 'SLF01', 'supervisor')).toBe('Unassigned');
    expect(crewOf(crew, 'Day', '2026-07-15', 'SLF01', 'supervisor')).toBe('Not tracked');
  });

  it('splits planned time into losses that add up, in hours and in yards', () => {
    const k = flameOeeFrom({ machine: null, period_key: null, rows: 1, R: 10, nR: 1, D: 6, nD: 1, B: 2, nB: 1, Q: 5000, nQ: 1, S: 8, nS: 1, F: 4500, nF: 1, nonpositive_run: 0, performance_over: 0, quality_over: 0, oee_over: 0 });
    const c = lossCascade(k);
    expect(c.hours.planned).toBe(14);
    expect(c.hours.planned! - c.hours.availabilityLoss!).toBe(c.hours.run);
    expect(c.hours.run! - c.hours.performanceLoss!).toBe(c.hours.standard);
    expect(c.hours.standard! - c.hours.qualityLoss!).toBeCloseTo(c.hours.productive!, 12);
    expect(c.hours.productive! / c.hours.planned!).toBeCloseTo(k.oee.value!, 12);
    expect(c.yards.rate).toBe(625);
    expect(c.yards.ideal! - c.yards.availabilityLoss! - c.yards.performanceLoss!).toBeCloseTo(c.yards.run!, 9);
    expect(c.yards.run! - c.yards.qualityLoss!).toBe(c.yards.good);
  });
});

const ROOT = process.env.WMS_PRODUCTIVITY_ROOT;
const real = ROOT && existsSync(ROOT) ? describe : describe.skip;

real('Flame Productivity on the real Productivity Reports folder', () => {
  let db: NodeAdapter;
  beforeAll(async () => {
    db = await freshDb();
    await importProductivity(db, diskFiles(ROOT!));
  }, 300_000);

  it('rebuilds the monthly table from daily rows, and weeks add up to the same total', async () => {
    const daily = await flameDaily(db, {});
    const months = trend(daily, 'month');
    expect(months.map((m) => m.bucket)).toEqual(['2026-09', '2026-10', '2026-11']);
    const pct = (v: number | null) => (v ?? NaN) * 100;
    expect(Math.abs(pct(months[0]!.byMachine.SLF01!.availability.value) - 60.21)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(pct(months[2]!.byMachine.SLF02!.oee.value) - 23.93)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(pct(months[1]!.all.oee.value) - 36.26)).toBeLessThanOrEqual(0.01);
    const [total] = await flameOee(db, {});
    const weeks = trend(daily, 'week');
    const fromWeeks = flameOeeFrom(sumAll(weeks.flatMap((w) => Object.values(w.byMachine)).map((k) => ({
      machine: null, period_key: null, rows: k.rows, R: k.components.R, nR: k.rows - k.missing.R, D: k.components.D, nD: k.rows - k.missing.D, B: k.components.B, nB: k.rows - k.missing.B,
      Q: k.components.Q, nQ: k.rows - k.missing.Q, S: k.components.S, nS: k.rows - k.missing.S, F: k.components.F, nF: k.rows - k.missing.F,
      nonpositive_run: k.flags.nonpositiveRunHours, performance_over: k.flags.performanceOver100, quality_over: k.flags.qualityOver100, oee_over: k.flags.oeeOver100,
    })))!);
    expect(fromWeeks.components.R).toBeCloseTo(1358.24096333, 6);
    expect(fromWeeks.oee.value).toBeCloseTo(total!.oee.value!, 12);
    expect(fromWeeks.rows).toBe(1558);
  });

  it('lists every order once: order and program totals equal the selection total, Workloss lookups multiply nothing', async () => {
    const [total] = await flameOee(db, {});
    const orders = buildOrders(await queryOrders(db, {}));
    expect(orders.reduce((a, o) => a + o.rows, 0)).toBe(1558);
    expect(orders.reduce((a, o) => a + (o.kpi.components.R ?? 0), 0)).toBeCloseTo(total!.components.R!, 6);
    expect(orders.reduce((a, o) => a + (o.kpi.components.F ?? 0), 0)).toBeCloseTo(total!.components.F!, 4);
    const programs = buildPrograms(orders);
    expect(programs.reduce((a, p) => a + p.orders, 0)).toBe(orders.length);
    expect(programs.reduce((a, p) => a + (p.kpi.components.S ?? 0), 0)).toBeCloseTo(total!.components.S!, 6);
    // No Workloss data in this database: programs come from the roll records only, and conflicts stay unassigned.
    expect(orders.every((o) => o.programSource !== 'workloss')).toBe(true);
    expect(orders.filter((o) => o.roll_mapping === 'conflict').every((o) => o.program === null)).toBe(true);
  });

  it('splits the cascade of the three months consistently with the approved OEE', async () => {
    const [total] = await flameOee(db, {});
    const c = lossCascade(total!);
    expect(c.hours.planned).toBeCloseTo(1358.24096333 + 1553.12013 - 385.86368, 6);
    expect(c.hours.productive! / c.hours.planned!).toBeCloseTo(total!.oee.value!, 12);
    expect(c.yards.run! - c.yards.qualityLoss!).toBeCloseTo(2184527.1348, 4);
    const reasons = availabilityLossByReason(await flameEvents(db, {}));
    expect(reasons.some((r) => r.reason === 'End Of Shift' || r.reason === 'Break')).toBe(false);
    // Unplanned downtime from the event log agrees with DownHours − BreakHours of the OEE export.
    expect(reasons.reduce((a, r) => a + r.hours, 0)).toBeCloseTo(c.hours.availabilityLoss!, 1);
  });

  it('puts End Of Shift at the same plant hour in every month (07:xx / 19:xx), which the raw clock does not', async () => {
    const events = (await flameEvents(db, {})).filter((e) => e.reason === 'End Of Shift' && e.start_hms);
    const mode = (hours: number[]) => {
      const c = new Map<number, number>();
      for (const h of hours) c.set(h % 12, (c.get(h % 12) ?? 0) + 1);
      return [...c.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    };
    for (const m of ['2026-09', '2026-10', '2026-11']) {
      const list = events.filter((e) => e.start_date.startsWith(m));
      expect(mode(list.map((e) => Number(toPlantTime(e.start_date, e.start_hms!, 'us_central').hms.slice(0, 2)))), m).toBe(7);
      expect(mode(list.map((e) => Number(e.start_hms!.slice(0, 2)))), m).toBe(m === '2026-11' ? 7 : 8);
    }
  });

  it('shares standard hours and yards out by shift without losing or adding any', async () => {
    const [oee, events, crew] = await Promise.all([flameOeeRows(db, {}), flameEvents(db, {}), crewSchedule(db)]);
    const { rows, unallocated } = shiftAllocation(oee, events, 'us_central', crew, 'shift');
    const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
    const [total] = await flameOee(db, {});
    expect(sum((r) => r.standardHours) + unallocated.standardHours).toBeCloseTo(total!.components.S!, 6);
    expect(sum((r) => r.yardsRun) + unallocated.yardsRun).toBeCloseTo(total!.components.Q!, 4);
    expect(sum((r) => r.goodYards) + unallocated.goodYards).toBeCloseTo(total!.components.F!, 4);
    const running = events.filter((e) => e.status === 'Running').reduce((a, e) => a + Number(e.hours ?? 0), 0);
    expect(sum((r) => r.runHours)).toBeCloseTo(running, 6);
    expect(rows.map((r) => r.group)).toEqual(['Day', 'Night']);
    // The order whose OEE RunHours have no matching running events (reconciliation alert) is among the unallocated rows.
    const rec = await reconcile(db, {});
    expect(rec.discrepancies).toHaveLength(1);
    expect(unallocated.rows).toBeGreaterThanOrEqual(5);
    const bySupervisor = shiftAllocation(oee, events, 'us_central', crew, 'supervisor');
    expect(bySupervisor.rows.map((r) => r.group)).toEqual(['Unassigned']);
  });
});
