import { describe, expect, it } from 'vitest';
import type { DayRow } from '@/repositories/productivity-downtime.repo';
import { breakdown, downtimeKpis, frequencyDuration, machineDayHeatmap, productionTime, recurrence } from '@/services/productivity/downtime-analytics';
import { totals } from '@/services/productivity/downtime';

const std = (id: number | null, name: string | null, planned: 0 | 1, treatment: 'availability_loss' | 'excluded' | 'performance_loss' | null, category: string | null, department: string | null, loss: string | null) =>
  ({ std_id: id, std_name: name, std_planned: planned, std_treatment: treatment, std_category: category, std_department: department, std_loss: loss });
const row = (date: string, machine: string, status: string, reason: string | null, events: number, hours: number, max: number, s = std(null, null, 0, null, null, null, null)): DayRow =>
  ({ date, machine, status, reason, events, hours, max_hours: max, ...s });

const rows: DayRow[] = [
  row('2026-12-01', 'SLF01', 'Running', null, 5, 10, 3),
  row('2026-12-01', 'SLF01', 'DownTime', 'End Of Shift', 1, 2, 2, std(1, 'No production scheduled', 1, 'excluded', 'Scheduled', null, 'none')),
  row('2026-12-01', 'SLF01', 'DownTime', 'Mechanical', 2, 3, 2.5, std(2, 'Equipment breakdown', 0, 'availability_loss', 'Equipment', 'Maintenance', 'equipment_failure')),
  row('2026-12-02', 'SLF01', 'DownTime', 'Mechanical', 1, 1, 1, std(2, 'Equipment breakdown', 0, 'availability_loss', 'Equipment', 'Maintenance', 'equipment_failure')),
  row('2026-12-02', 'SLF02', 'Running', null, 2, 6, 4),
  row('2026-12-02', 'SLF02', 'DownTime', 'Order Change', 4, 2, 0.75, std(3, 'Changeover', 1, 'availability_loss', 'Setup', 'Production', 'setup_adjustment')),
  row('2026-12-02', 'SLF02', 'DownTime', 'Waiting', 3, 0.5, 0.25),
];

describe('downtime analytics', () => {
  it('KPIs of section 9 from the classified rows', () => {
    const k = downtimeKpis(rows);
    expect(k).toMatchObject({ total: 8.5, planned: 4, unplanned: 4.5, includedInOee: 6.5, excludedFromPpt: 2, events: 11 });
    expect(k.averageHours).toBeCloseTo(8.5 / 11, 12);
    expect(k.longest).toEqual({ hours: 2.5, machine: 'SLF01', reason: 'Mechanical', date: '2026-12-01' });
    expect(k.mostAffectedMachine).toEqual({ machine: 'SLF01', hours: 4 });
    expect(k.mostFrequentReason).toEqual({ reason: 'Mechanical', events: 3 });
    expect(k.highestImpactReason).toEqual({ reason: 'Mechanical', hours: 4 });
    expect(k.shareOfProductionTime).toBeCloseTo(6.5 / 22.5, 12);
    // Agrees with the downtime totals.
    expect(k.unplanned).toBe(totals(rows).unplanned);
    expect(productionTime(rows)).toBe(22.5);
  });

  it('breaks down by any dimension with the chosen metric, and the hours add up', () => {
    const byDept = breakdown(rows, 'department', 'hours', 'all');
    expect(byDept.map((b) => [b.key, b.hours])).toEqual([['Maintenance', 4], ['No department', 2], ['Production', 2], ['Unclassified', 0.5]]);
    expect(byDept.reduce((a, b) => a + b.hours, 0)).toBe(downtimeKpis(rows).total);
    const freq = breakdown(rows, 'standard', 'events', 'all');
    expect(freq[0]).toMatchObject({ key: 'Changeover', events: 4, raw: 3 });
    expect(breakdown(rows, 'loss', 'hours', 'all').map((b) => b.key)).toContain('Setup and adjustments');
    const avg = breakdown(rows, 'reason', 'average', 'unplanned');
    expect(avg[0]).toMatchObject({ key: 'Mechanical', value: 4 / 3 });
    const share = breakdown(rows, 'machine', 'share', 'unplanned');
    expect(share.find((b) => b.key === 'SLF02')!.share).toBeCloseTo(0.5 / 22.5, 12);
    expect(breakdown(rows, 'planned', 'hours', 'all').map((b) => b.key)).toEqual(['Unplanned', 'Planned']);
  });

  it('frequency versus duration, heatmap and recurrence', () => {
    expect(frequencyDuration(rows, 'reason', 'unplanned').map((p) => [p.key, p.events, p.hours])).toEqual([['Mechanical', 3, 4], ['Waiting', 3, 0.5]]);
    const h = machineDayHeatmap(rows, 'hours', 'unplanned');
    expect(h.cells.SLF01).toEqual({ '2026-12-01': 3, '2026-12-02': 1 });
    expect(h.cells.SLF02).toEqual({ '2026-12-02': 0.5 });
    expect(h.max).toBe(3);
    const share = machineDayHeatmap(rows, 'share', 'all');
    expect(share.cells.SLF02!['2026-12-02']).toBeCloseTo(2.5 / 8.5, 12);
    const rec = recurrence(rows);
    expect(rec[0]).toMatchObject({ reason: 'Mechanical', days: 2, ofDays: 2, machines: 1 });
  });
});
