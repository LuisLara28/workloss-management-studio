import { describe, expect, it } from 'vitest';
import { daysOfMonths, timeModel, type TimedEvent } from '@/services/productivity/time-model';

const e = (machine: string, date: string, start: string | null, hours: number | null, status: string, reason: string | null = null, std?: Partial<TimedEvent>): TimedEvent => ({
  machine, date, start, hours, status, reason, std_id: null, std_name: null, std_planned: null, std_treatment: null, std_category: null, ...std,
});
const excluded = { std_id: 1, std_name: 'No production scheduled', std_planned: 1, std_treatment: 'excluded' as const };
const changeover = { std_id: 2, std_name: 'Changeover', std_planned: 1, std_treatment: 'availability_loss' as const };
const minor = { std_id: 3, std_name: 'Minor stop', std_planned: 0, std_treatment: 'performance_loss' as const };

describe('production time model', () => {
  const days = ['2026-12-01', '2026-12-02'];

  it('accounts calendar → scheduled → PPT → operating → productive, and the ratios multiply to OEE', () => {
    const m = timeModel({
      days,
      machines: ['SLF01'],
      events: [
        e('SLF01', '2026-12-01', '06:00:00', 8, 'Running'),
        e('SLF01', '2026-12-01', '14:00:00', 2, 'DownTime', 'Order Change', changeover),
        e('SLF01', '2026-12-01', '16:00:00', 1, 'DownTime', 'Jam', minor),
        e('SLF01', '2026-12-01', '17:00:00', 7, 'DownTime', 'End Of Shift', excluded),
        e('SLF01', '2026-12-02', '06:00:00', 4, 'DownTime', 'Mechanical'), // unclassified
      ],
      standards: new Map([['SLF01', { runHours: 10, stdHours: 8, qtyRun: 1000, goodQty: 950 }]]),
    });
    const t = m.machines[0]!;
    expect(t).toMatchObject({ calendar: 48, scheduled: 22, notRecorded: 26, excluded: 7, ppt: 15, availabilityLoss: 6, operating: 9, running: 8, performanceStops: 1 });
    expect(t.performanceLoss).toBeCloseTo(9 - 8 * 0.8, 12);
    expect(t.qualityLoss).toBeCloseTo(6.4 * 0.05, 12);
    expect(t.productive).toBeCloseTo(6.4 * 0.95, 12);
    expect(t.availability.value! * t.performance.value! * t.quality.value!).toBeCloseTo(t.oee.value!, 12);
    expect(t.oee.value).toBeCloseTo((6.4 * 0.95) / 15, 12);
    expect(m.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['no_schedule', 'unclassified']));
    expect(m.warnings.find((w) => w.code === 'unclassified')!.hours).toBe(4);
    expect(m.topReasons.availability_loss.map((r) => r.reason)).toEqual(['Mechanical (unclassified)', 'Changeover']);
  });

  it('counts overlapping stretches once and reports them', () => {
    const m = timeModel({
      days: ['2026-12-01'],
      machines: ['SLF02'],
      events: [e('SLF02', '2026-12-01', '08:00:00', 4, 'Running'), e('SLF02', '2026-12-01', '10:00:00', 3, 'DownTime', 'X'), e('SLF02', '2026-12-01', '10:30:00', 1, 'Running')],
      standards: new Map(),
    });
    const t = m.machines[0]!;
    expect(t.scheduled).toBeCloseTo(5, 12); // 08:00–13:00
    expect(t.running).toBeCloseTo(4, 12);
    expect(t.availabilityLoss).toBeCloseTo(1, 12); // 12:00–13:00 only
    expect(m.reconciliation).toMatchObject({ exported: 8 });
    expect(m.reconciliation.overlap).toBeCloseTo(3, 12);
    expect(m.warnings.find((w) => w.code === 'overlap')).toMatchObject({ machines: ['SLF02'] });
  });

  it('splits events across midnight between their days and leaves out time after the last selected day', () => {
    const m = timeModel({
      days,
      machines: ['SLI01'],
      events: [e('SLI01', '2026-12-01', '22:00:00', 4, 'Running'), e('SLI01', '2026-12-02', '20:00:00', 10, 'DownTime', 'X')],
      standards: new Map(),
    });
    expect(m.byDay.map((d) => [d.date, d.running, d.availabilityLoss])).toEqual([
      ['2026-12-01', 2, 0],
      ['2026-12-02', 2, 4],
    ]);
    expect(m.reconciliation.outside).toBeCloseTo(6, 12);
    expect(m.byDay[0]!.notRecorded).toBe(22);
  });

  it('keeps exported durations of events without a start time, and never estimates performance without standards', () => {
    const m = timeModel({ days, machines: ['SLB01'], events: [e('SLB01', '2026-12-01', null, 3, 'Running'), e('SLB01', '2026-12-01', '08:00:00', null, 'DownTime', 'X')], standards: new Map() });
    const t = m.machines[0]!;
    expect(t.running).toBe(3);
    expect(t.performance.value).toBeNull();
    expect(t.performance.reason).toMatch(/Not available/);
    expect(t.productive).toBeNull();
    expect(m.reconciliation.untimedEvents).toBe(2);
    expect(m.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['untimed', 'no_standards']));
  });

  it('shows performance above 100 % as it is, with a warning', () => {
    const m = timeModel({ days: ['2026-12-01'], machines: ['SLF01'], events: [e('SLF01', '2026-12-01', '00:00:00', 10, 'Running')], standards: new Map([['SLF01', { runHours: 10, stdHours: 12, qtyRun: 10, goodQty: 10 }]]) });
    expect(m.machines[0]!.performance.value).toBeCloseTo(1.2, 12);
    expect(m.machines[0]!.performanceLoss).toBeCloseTo(-2, 12);
    expect(m.warnings.find((w) => w.code === 'performance_over')).toMatchObject({ machines: ['SLF01'] });
  });

  it('adds machines up: times always, OEE only over machines with standards', () => {
    const m = timeModel({
      days: ['2026-12-01'],
      machines: ['SLF01', 'SLI01'],
      events: [e('SLF01', '2026-12-01', '00:00:00', 10, 'Running'), e('SLF01', '2026-12-01', '10:00:00', 2, 'DownTime', 'X'), e('SLI01', '2026-12-01', '00:00:00', 6, 'Running')],
      standards: new Map([['SLF01', { runHours: 10, stdHours: 9, qtyRun: 100, goodQty: 90 }]]),
    });
    expect(m.total).toMatchObject({ calendar: 48, scheduled: 18, ppt: 18, operating: 16, productive: null, performanceLoss: null });
    expect(m.withStandards).toEqual(['SLF01']);
    expect(m.total.oee.value).toBeCloseTo(m.machines.find((x) => x.machine === 'SLF01')!.oee.value!, 12);
    expect(m.byDay[0]!.notRecorded).toBe(48 - 18);
  });

  it('lists the days of the selected months', () => {
    expect(daysOfMonths(['2026-11', '2026-02'])).toHaveLength(28 + 30);
    expect(daysOfMonths(['2026-12']).at(-1)).toBe('2026-12-31');
  });
});

// Real folder (WMS_PRODUCTIVITY_ROOT): the event-log time model agrees with the approved Cognos Flame OEE.
import { existsSync } from 'node:fs';
import { freshDb } from './helpers/setup';
import { diskFiles } from './helpers/productivity-files';
import { importProductivity } from '@/services/productivity/importer';
import { timedEvents } from '@/repositories/productivity-downtime.repo';
import { flameOeeSums } from '@/repositories/productivity-kpi.repo';
import { flameOeeFrom } from '@/services/productivity/kpi';

const ROOT = process.env.WMS_PRODUCTIVITY_ROOT;
(ROOT && existsSync(ROOT) ? describe : describe.skip)('time model on the real productivity files', () => {
  it('October: availability from the event log matches Flame OEE within 0.01 pp; performance and quality are the export ratios', async () => {
    const db = await freshDb();
    await importProductivity(db, diskFiles(ROOT!));
    const f = { periodKeys: ['2026-10'] };
    const oee = await flameOeeSums(db, f, 'machine');
    const standards = new Map(oee.map((r) => [r.machine!, { runHours: r.R, stdHours: r.S, qtyRun: r.Q, goodQty: r.F }]));
    const m = timeModel({ days: daysOfMonths(['2026-10']), machines: ['SLF01', 'SLF02'], events: (await timedEvents(db, f)).filter((e) => e.machine === 'SLF01' || e.machine === 'SLF02'), standards });
    for (const r of oee) {
      const k = flameOeeFrom(r);
      const t = m.machines.find((x) => x.machine === r.machine)!;
      expect(Math.abs(t.availability.value! - k.availability.value!)).toBeLessThan(0.0001);
      expect(t.performance.value).toBeCloseTo(k.performance.value!, 12);
      expect(t.quality.value).toBeCloseTo(k.quality.value!, 12);
      expect(t.reconciliation.counted + t.reconciliation.overlap + t.reconciliation.outside).toBeCloseTo(t.reconciliation.exported, 6);
    }
    db.close();
  }, 300_000);
});
