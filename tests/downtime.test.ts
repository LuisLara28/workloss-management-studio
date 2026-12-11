import { existsSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { eventList, eventMachines, eventsByProgram, eventsByStartHour, eventsDaily, programOrderCounts, reasonOrders } from '@/repositories/productivity-downtime.repo';
import { flameEvents } from '@/repositories/productivity-flame.repo';
import { byMachine, byProgram, downtimeTrend, kindOf, linkCoverage, machineReasonMatrix, NO_REASON, pareto, plannedStops, shiftSplit, totals } from '@/services/productivity/downtime';
import { availabilityLossByReason, lossCascade } from '@/services/productivity/flame';
import { importProductivity } from '@/services/productivity/importer';
import { downtime, flameOee } from '@/services/productivity/kpi';
import type { NodeAdapter } from './helpers/node-adapter';
import { diskFiles } from './helpers/productivity-files';
import { freshDb } from './helpers/setup';

describe('Downtime rules', () => {
  it('treats End Of Shift and Break as planned stops and everything else stopped as unplanned', () => {
    expect(kindOf('Running', null)).toBe('running');
    expect(kindOf('DownTime', 'End Of Shift')).toBe('planned');
    expect(kindOf('DownTime', 'Break')).toBe('planned');
    expect(kindOf('DownTime', 'Foam Break')).toBe('unplanned');
    expect(kindOf('DownTime', null)).toBe('unplanned');
    expect(kindOf('Idle', 'Break')).toBe('other');
  });

  it('builds the Pareto from unplanned hours only, with a cumulative share that ends at 100%', () => {
    const rows = [
      { date: '2026-09-01', machine: 'A', status: 'DownTime', reason: 'Cleaning', events: 2, hours: 3 },
      { date: '2026-09-01', machine: 'A', status: 'DownTime', reason: 'Break', events: 5, hours: 4 },
      { date: '2026-09-02', machine: 'B', status: 'DownTime', reason: null, events: 1, hours: 1 },
      { date: '2026-09-02', machine: 'B', status: 'DownTime', reason: 'Cleaning', events: 1, hours: null },
      { date: '2026-09-02', machine: 'B', status: 'Running', reason: null, events: 3, hours: 12 },
    ];
    const p = pareto(rows);
    expect(p.map((r) => [r.reason, r.hours, r.events])).toEqual([['Cleaning', 3, 3], [NO_REASON, 1, 1]]);
    expect(p.at(-1)!.cumulative).toBe(1);
    const t = totals(rows);
    expect([t.running, t.planned, t.unplanned, t.unplannedEvents]).toEqual([12, 4, 4, 4]);
    expect(t.availability.value).toBe(12 / 16);
    expect(plannedStops(rows)).toEqual([{ reason: 'Break', standard: null, treatment: 'excluded', hours: 4, events: 5 }]);
  });
});

const ROOT = process.env.WMS_PRODUCTIVITY_ROOT;
const real = ROOT && existsSync(ROOT) ? describe : describe.skip;

real('Downtime on the real Productivity Reports folder', () => {
  let db: NodeAdapter;
  beforeAll(async () => {
    db = await freshDb();
    await importProductivity(db, diskFiles(ROOT!));
  }, 300_000);

  it('lists the 16 machines of the event log in their CC Groups', async () => {
    const m = await eventMachines(db);
    expect(m).toHaveLength(16);
    expect(m.reduce((a, r) => a + Number(r.events), 0)).toBe(33234);
    expect(new Set(m.map((r) => r.cc_group))).toEqual(new Set(['CUT', 'FLM', 'FRM', 'INS']));
  });

  it('adds every hour once: machines, Pareto, trend, matrix and shifts all reconcile to the same totals', async () => {
    const rows = await eventsDaily(db, {});
    const t = totals(rows);
    expect(t.events).toBe(33234);
    const kpi = await downtime(db, {});
    const sum = (f: (d: (typeof kpi)[number]) => number) => kpi.reduce((a, d) => a + f(d), 0);
    expect(t.running).toBeCloseTo(sum((d) => d.runningHours), 6);
    expect(t.unplanned + t.planned).toBeCloseTo(sum((d) => d.totalDowntimeHours), 6);
    expect(t.planned).toBeCloseTo(sum((d) => d.endOfShiftHours + d.breakHours), 6);
    const machines = byMachine(rows);
    expect(machines.reduce((a, m) => a + m.unplanned, 0)).toBeCloseTo(t.unplanned, 6);
    expect(pareto(rows).reduce((a, p) => a + p.hours, 0)).toBeCloseTo(t.unplanned, 6);
    expect(pareto(rows).some((p) => p.reason === 'End Of Shift' || p.reason === 'Break')).toBe(false);
    for (const g of ['day', 'week', 'month'] as const) expect(downtimeTrend(rows, g).reduce((a, b) => a + b.unplanned, 0)).toBeCloseTo(t.unplanned, 6);
    const all = machineReasonMatrix(rows, 100);
    expect(all.machines.reduce((a, m) => a + Object.values(m.cells).reduce((x, y) => x + y, 0), 0)).toBeCloseTo(t.unplanned, 6);
    const shifts = shiftSplit(await eventsByStartHour(db, {}), 'us_central');
    expect(shifts.reduce((a, s) => a + s.totals.unplanned, 0)).toBeCloseTo(t.unplanned, 6);
    expect(shifts.reduce((a, s) => a + s.totals.events, 0)).toBe(33234);
  });

  it('agrees with Flame Productivity for SLF01 and SLF02', async () => {
    const f = { machines: ['SLF01', 'SLF02'] };
    const t = totals(await eventsDaily(db, f));
    const reasons = availabilityLossByReason(await flameEvents(db, {}));
    expect(t.unplanned).toBeCloseTo(reasons.reduce((a, r) => a + r.hours, 0), 6);
    const [oee] = await flameOee(db, {});
    expect(t.unplanned).toBeCloseTo(lossCascade(oee!).hours.availabilityLoss!, 1);
  });

  it('lists single events for a reason and for each data issue, longest first', async () => {
    const long = await eventList(db, {}, { kind: 'long', limit: 5 });
    expect(long.total).toBe(230);
    expect(long.rows[0]!.hours!).toBeGreaterThanOrEqual(long.rows[1]!.hours!);
    const noDuration = await eventList(db, {}, { kind: 'no_duration' });
    expect(noDuration.total).toBe(1);
    const cleaning = await eventList(db, { machines: ['SLF02'] }, { kind: 'reason', reason: 'Cleaning', limit: 10 });
    expect(cleaning.rows.every((r) => r.machine === 'SLF02' && r.reason === 'Cleaning')).toBe(true);
    const rows = await eventsDaily(db, { machines: ['SLF02'] });
    const cleaningHours = pareto(rows).find((p) => p.reason === 'Cleaning')!.hours;
    expect(cleaning.hours).toBeCloseTo(cleaningHours, 6);
    const orders = await reasonOrders(db, { machines: ['SLF02'] }, 'Cleaning', 1000);
    expect(orders.reduce((a, o) => a + Number(o.hours ?? 0), 0)).toBeCloseTo(cleaningHours, 6);
  });

  it('links unplanned downtime to programs from the roll records, and every hour stays counted once', async () => {
    for (const f of [{}, { machines: ['SLF01', 'SLF02'] }]) {
      const t = totals(await eventsDaily(db, f));
      const rows = await eventsByProgram(db, f);
      const programs = byProgram(rows, await programOrderCounts(db, f));
      expect(programs.reduce((a, p) => a + p.unplanned, 0)).toBeCloseTo(t.unplanned, 6);
      expect(programs.reduce((a, p) => a + p.unplannedEvents, 0)).toBe(t.unplannedEvents);
      const c = linkCoverage(rows);
      // No Workloss records in this database: every link comes from the roll records (order first, then item).
      expect(c.hours.workloss_order ?? 0).toBe(0);
      expect(c.hours.workloss_item ?? 0).toBe(0);
      if ('machines' in f) expect(c.linked).toBeGreaterThan(0.95);
      const top = programs.find((p) => p.program !== null)!;
      const list = await eventList(db, f, { kind: 'program', program: top.program, limit: 0 });
      expect(list.hours).toBeCloseTo(top.unplanned, 6);
    }
  }, 60_000);
});
