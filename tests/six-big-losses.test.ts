import { describe, expect, it } from 'vitest';
import type { DayRow } from '@/repositories/productivity-downtime.repo';
import { sixBigLosses } from '@/services/productivity/six-big-losses';

const r = (reason: string | null, hours: number, events: number, std: Partial<DayRow> = {}): DayRow => ({
  date: '2026-10-01', machine: 'SLF01', status: 'DownTime', reason, events, hours, std_id: null, std_name: null, std_planned: null, std_treatment: null, std_category: null, std_loss: null, ...std,
});
const reason = (id: number, name: string, treatment: 'availability_loss' | 'performance_loss' | 'excluded', loss: string, planned = 0) => ({ std_id: id, std_name: name, std_planned: planned, std_treatment: treatment, std_loss: loss });

describe('Six Big Losses', () => {
  it('keeps measured stops and calculated speed and quality losses apart, without double counting', () => {
    const rows: DayRow[] = [
      { date: '2026-10-01', machine: 'SLF01', status: 'Running', reason: null, events: 5, hours: 20, std_id: null },
      r('Mechanical', 3, 2, reason(1, 'Equipment breakdown', 'availability_loss', 'equipment_failure')),
      r('Order Change', 2, 4, reason(2, 'Changeover', 'availability_loss', 'setup_adjustment', 1)),
      r('Jam', 0.5, 6, reason(3, 'Minor stop', 'performance_loss', 'minor_stops')),
      r('End Of Shift', 8, 1, reason(4, 'No production scheduled', 'excluded', 'none', 1)),
      r('Waiting', 1, 1),
    ];
    const s = sixBigLosses(rows, { R: 20, D: 6.5, B: 0, S: 15, Q: 1000, F: 950 });
    const by = Object.fromEntries(s.rows.map((x) => [`${x.loss}:${x.kind}`, x.hours]));
    expect(by['process_defects:calculated']).toBeCloseTo(0.75, 12);
    delete by['process_defects:calculated'];
    expect(by).toEqual({ 'equipment_failure:measured': 3, 'setup_adjustment:measured': 2, 'minor_stops:measured': 0.5, 'other_stops:measured': 1, 'reduced_speed:calculated': 5 });
    expect(s.measuredAvailability).toBe(6);
    expect(s.exportAvailabilityLoss).toBe(6.5);
    expect(s.rows.find((x) => x.loss === 'equipment_failure')!.reasons).toEqual([{ reason: 'Equipment breakdown', hours: 3 }]);
  });

  it('says what Other stops is made of, so it can be classified', () => {
    const s = sixBigLosses([
      r('Waiting', 1, 1),
      r('Waiting', 0.5, 1),
      r('Cleaning', 2, 1, reason(5, 'Cleaning', 'availability_loss', 'none')),
      r('Slow run', 0.25, 1, reason(6, 'Slow running', 'availability_loss', 'reduced_speed')),
      r('Mechanical', 3, 2, reason(1, 'Equipment breakdown', 'availability_loss', 'equipment_failure')),
    ], null);
    expect(s.rows.find((x) => x.loss === 'other_stops')!.hours).toBeCloseTo(3.75, 12);
    expect(s.other.unclassified).toBeCloseTo(1.5, 12);
    expect(s.other.noCategory).toBe(2);
    expect(s.other.speedOrQuality).toBe(0.25);
    expect(s.other.unclassified + s.other.noCategory + s.other.speedOrQuality).toBeCloseTo(3.75, 12);
    expect(s.other.topUnclassified).toEqual([{ reason: 'Waiting', hours: 1.5 }]);
    expect(s.other.topNoCategory).toEqual([{ reason: 'Cleaning', hours: 2 }]);
  });

  it('without the OEE export only measured losses appear', () => {
    const s = sixBigLosses([r('Mechanical', 3, 2, reason(1, 'Equipment breakdown', 'availability_loss', 'equipment_failure'))], null);
    expect(s.rows.map((x) => x.kind)).toEqual(['measured']);
    expect(s.exportAvailabilityLoss).toBeNull();
  });
});
