import { z } from 'zod';

/**
 * Working calendar for activity planning (specification section 21): weekly working days, holidays, and an optional
 * rotation (for example a crew that works two-week blocks). Used to shade non-working days in the Gantt, to count
 * working days, and to label rotation blocks.
 */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const CalendarSchema = z.object({
  /** 0 = Sunday … 6 = Saturday. */
  workdays: z.array(z.number().int().min(0).max(6)).max(7).default([1, 2, 3, 4, 5]),
  holidays: z.array(z.object({ date: day, name: z.string().max(80).default('') })).max(300).default([]),
  rotation: z
    .object({
      enabled: z.boolean().default(false),
      /** First day of the cycle. */
      start: day.optional(),
      /** One character per day of the cycle: 1 worked, 0 off. Its length is the cycle length. */
      pattern: z.string().regex(/^[01]{2,56}$/).default('11111001111100'),
      /** Length of a planning block (14 = two-week blocks) and the names of the blocks in turn. */
      blockDays: z.number().int().min(1).max(56).default(14),
      blockLabels: z.array(z.string().max(24)).max(8).default([]),
    })
    .default({ enabled: false, pattern: '11111001111100', blockDays: 14, blockLabels: [] }),
});
export type WorkCalendar = z.infer<typeof CalendarSchema>;
export const DEFAULT_CALENDAR: WorkCalendar = CalendarSchema.parse({});
export const CALENDAR_SETTING_KEY = 'activities.calendar';

const MS = 86400000;
const t = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const mod = (a: number, n: number) => ((a % n) + n) % n;

export function isWorkingDay(cal: WorkCalendar, d: string): boolean {
  if (cal.holidays.some((h) => h.date === d)) return false;
  const r = cal.rotation;
  if (r.enabled && r.start) return r.pattern[mod(Math.round((t(d) - t(r.start)) / MS), r.pattern.length)] === '1';
  return cal.workdays.includes(new Date(t(d)).getUTCDay());
}

/** Working days from `from` to `to`, both included (0 when to < from). */
export function workingDays(cal: WorkCalendar, from: string, to: string): number {
  let n = 0;
  for (let x = t(from); x <= t(to); x += MS) if (isWorkingDay(cal, iso(x))) n++;
  return n;
}

/** Date reached after `n` working days starting on `from` (from counts as day 1 when it is worked). */
export function addWorkingDays(cal: WorkCalendar, from: string, n: number): string {
  if (n <= 0) return from;
  let x = t(from);
  let left = n;
  for (let guard = 0; guard < 3660; guard++, x += MS) {
    if (isWorkingDay(cal, iso(x)) && --left === 0) return iso(x);
  }
  return iso(x);
}

/** Rotation blocks overlapping a range, with their labels (empty when no rotation or no labels). */
export function rotationBlocks(cal: WorkCalendar, from: string, to: string): { from: string; to: string; label: string }[] {
  const r = cal.rotation;
  if (!r.enabled || !r.start || !r.blockLabels.length) return [];
  const out: { from: string; to: string; label: string }[] = [];
  const k0 = Math.floor((t(from) - t(r.start)) / MS / r.blockDays);
  for (let k = k0; ; k++) {
    const a = t(r.start) + k * r.blockDays * MS;
    if (a > t(to)) break;
    const b = a + (r.blockDays - 1) * MS;
    out.push({ from: iso(a), to: iso(b), label: r.blockLabels[mod(k, r.blockLabels.length)]! });
    if (out.length > 400) break;
  }
  return out;
}
