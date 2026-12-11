import { weekStartsOn } from './format';
import { addDays, differenceInCalendarDays, format, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { PRESET_DAYS, type DatePreset } from '@/types/filters';

/** Local calendar date as YYYY-MM-DD. */
export function toISODate(d: Date): string {
  return format(d, 'yyyy-MM-dd');
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function fromISO(iso: string): Date {
  return parseISO(iso);
}

export function shiftISO(iso: string, days: number): string {
  return toISODate(addDays(parseISO(iso), days));
}

export function daysBetweenInclusive(from: string, to: string): number {
  return differenceInCalendarDays(parseISO(to), parseISO(from)) + 1;
}

export function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

export function monthStartISO(iso: string): string {
  return toISODate(startOfMonth(parseISO(iso)));
}

/** First day of the week of a date, per Settings › Numbers & regional (Monday unless set to Sunday). */
export function weekStartISO(iso: string): string {
  return toISODate(startOfWeek(parseISO(iso), { weekStartsOn: weekStartsOn() }));
}

/** Every ISO date from `from` to `to`, inclusive. */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  const n = daysBetweenInclusive(from, to);
  for (let i = 0; i < n; i++) out.push(shiftISO(from, i));
  return out;
}

/**
 * Range for a preset, ending on the anchor date (latest production date or a chosen end date).
 * "Last N days" are N calendar days including the end date: 28d ending Oct 5 starts Sep 8.
 */
export function presetRange(preset: Exclude<DatePreset, 'custom'>, anchor: string): { from: string; to: string } {
  if (preset === 'mtd') return { from: monthStartISO(anchor), to: anchor };
  if (preset === 'prev_month') {
    const end = shiftISO(monthStartISO(anchor), -1);
    return { from: monthStartISO(end), to: end };
  }
  return { from: shiftISO(anchor, -(PRESET_DAYS[preset] - 1)), to: anchor };
}

/** Same-length window immediately before [from, to]. */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const n = daysBetweenInclusive(from, to);
  return { from: shiftISO(from, -n), to: shiftISO(from, -1) };
}

/** First day of the fiscal year containing `iso`. */
export function fiscalYearStart(iso: string, startMonth: number): string {
  const d = parseISO(iso);
  const year = d.getMonth() + 1 >= startMonth ? d.getFullYear() : d.getFullYear() - 1;
  return `${year}-${String(startMonth).padStart(2, '0')}-01`;
}
