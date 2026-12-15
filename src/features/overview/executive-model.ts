import { eachDay, presetRange, shiftISO } from '@/utils/dates';
import type { WorklossFilter } from '@/types/filters';

export type OverviewPresentation = 'executive' | 'workloss' | 'classic';
export function overviewPresentation(saved: string | null): OverviewPresentation {
  // The old Premium preference becomes the new landing page. Classic is preserved.
  return saved === 'classic' || saved === 'workloss' ? saved : 'executive';
}
export type ExecutivePreset = '7d' | '28d' | '90d' | 'mtd';
export type ExecutiveRange = { from: string; to: string };
export const executiveRange = (preset: ExecutivePreset, end: string): ExecutiveRange => presetRange(preset, end);

/** Only the financial source has the configured Workloss reporting lag. No machine/program filters leak into this view. */
export function executiveQualityFilter(range: ExecutiveRange, today: string, lag: number): WorklossFilter {
  return { ...range, through: lag > 0 ? shiftISO(today, -lag) : null, machineIds: [], programIds: [], classIds: [] };
}
export function observedCoverage(dates: readonly string[]) {
  const unique = [...new Set(dates)].sort();
  return { from: unique[0] ?? null, to: unique.at(-1) ?? null, days: unique.length };
}
/** Calendar gaps stay missing. Zero is a legitimate recorded value. */
export function executiveSeries(range: ExecutiveRange, points: readonly { date: string; value: number | null }[]) {
  const map = new Map(points.map(p => [p.date, p.value]));
  return eachDay(range.from, range.to).map(day => map.get(day) ?? null);
}
