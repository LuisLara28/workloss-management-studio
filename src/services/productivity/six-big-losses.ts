/**
 * TPM Six Big Losses for flame machines (specification section 13), in hours, from two sources kept apart:
 * - measured: DownTime events of the machine event log, by the Six Big Losses category of their standardized reason
 *   (Settings › Downtime classification); only events counted in OEE (availability or performance loss);
 * - calculated: speed loss = RunHours − StdHours and quality loss = StdHours × (1 − FQRun ÷ QtyRun) of the OEE export.
 * The two never overlap: events are stops (DownTime), the export's RunHours are running time. Availability losses of
 * the export that the events do not explain (DownHours − BreakHours minus the measured stops) are reported, not spread.
 */
import type { DayRow } from '@/repositories/productivity-downtime.repo';
import { classify } from './downtime';

export type BigLoss = 'equipment_failure' | 'setup_adjustment' | 'minor_stops' | 'reduced_speed' | 'process_defects' | 'startup';
export const BIG_LOSS_LABEL: Record<BigLoss | 'other_stops', string> = {
  equipment_failure: 'Equipment failure',
  setup_adjustment: 'Setup and adjustments',
  minor_stops: 'Idling and minor stops',
  reduced_speed: 'Reduced speed',
  process_defects: 'Process defects',
  startup: 'Startup losses',
  other_stops: 'Other stops (no Six Big Loss category or unclassified)',
};
export const BIG_LOSS_PILLAR: Record<BigLoss | 'other_stops', 'Availability' | 'Performance' | 'Quality'> = {
  equipment_failure: 'Availability', setup_adjustment: 'Availability', startup: 'Availability', other_stops: 'Availability',
  minor_stops: 'Performance', reduced_speed: 'Performance', process_defects: 'Quality',
};

export interface BigLossRow {
  loss: BigLoss | 'other_stops';
  hours: number;
  kind: 'measured' | 'calculated';
  events: number;
  /** Largest reasons behind a measured loss. */
  reasons: { reason: string; hours: number }[];
}

export interface SixBigLosses {
  rows: BigLossRow[];
  /** Availability loss of the OEE export (DownHours − BreakHours) for the same selection; null without it. */
  exportAvailabilityLoss: number | null;
  /** Measured stops counted as availability loss. */
  measuredAvailability: number;
  total: number;
  /** What Other stops is made of, so it can be classified: descriptions nobody mapped, and reasons without a category. */
  other: { unclassified: number; noCategory: number; speedOrQuality: number; topUnclassified: { reason: string; hours: number }[]; topNoCategory: { reason: string; hours: number }[] };
}

export function sixBigLosses(rows: DayRow[], oee: { R: number | null; D: number | null; B: number | null; S: number | null; Q: number | null; F: number | null } | null): SixBigLosses {
  const by = new Map<BigLoss | 'other_stops', { hours: number; events: number; reasons: Map<string, number> }>();
  let measuredAvailability = 0;
  const other = { unclassified: 0, noCategory: 0, speedOrQuality: 0 };
  const otherReasons = { unclassified: new Map<string, number>(), noCategory: new Map<string, number>() };
  for (const r of rows) {
    const c = classify(r);
    if (c.kind !== 'planned' && c.kind !== 'unplanned') continue;
    if (c.treatment === 'excluded') continue;
    const cat = (c.unclassified ? null : (r.std_loss as BigLoss | 'none' | null | undefined)) ?? null;
    const loss: BigLoss | 'other_stops' = !cat || cat === 'none' || cat === 'reduced_speed' || cat === 'process_defects' ? 'other_stops' : cat;
    const h = Number(r.hours ?? 0);
    if (c.treatment === 'availability_loss') measuredAvailability += h;
    if (loss === 'other_stops') {
      // Measured stops tagged reduced speed or process defects stay here: the export already counts those two losses.
      const part = c.unclassified || !cat ? 'unclassified' : cat === 'none' ? 'noCategory' : 'speedOrQuality';
      other[part] += h;
      if (part !== 'speedOrQuality') {
        const key = part === 'unclassified' ? (r.reason ?? 'No reason given') : (c.standard ?? r.reason ?? 'No reason given');
        otherReasons[part].set(key, (otherReasons[part].get(key) ?? 0) + h);
      }
    }
    const s = by.get(loss) ?? { hours: 0, events: 0, reasons: new Map<string, number>() };
    s.hours += h;
    s.events += Number(r.events);
    const label = c.standard && !c.unclassified ? c.standard : (r.reason ?? 'No reason given');
    s.reasons.set(label, (s.reasons.get(label) ?? 0) + h);
    by.set(loss, s);
  }
  const out: BigLossRow[] = [...by.entries()].map(([loss, s]) => ({
    loss, hours: s.hours, kind: 'measured' as const, events: s.events,
    reasons: [...s.reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([reason, hours]) => ({ reason, hours })),
  }));
  if (oee && oee.R !== null && oee.S !== null) out.push({ loss: 'reduced_speed', hours: oee.R - oee.S, kind: 'calculated', events: 0, reasons: [] });
  if (oee && oee.S !== null && oee.Q !== null && oee.F !== null && oee.Q > 0) out.push({ loss: 'process_defects', hours: oee.S * (1 - oee.F / oee.Q), kind: 'calculated', events: 0, reasons: [] });
  out.sort((a, b) => b.hours - a.hours);
  return {
    rows: out,
    exportAvailabilityLoss: oee && oee.D !== null ? oee.D - (oee.B ?? 0) : null,
    measuredAvailability,
    total: out.reduce((a, r) => a + r.hours, 0),
    other: {
      ...other,
      topUnclassified: [...otherReasons.unclassified].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([reason, hours]) => ({ reason, hours })),
      topNoCategory: [...otherReasons.noCategory].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([reason, hours]) => ({ reason, hours })),
    },
  };
}
