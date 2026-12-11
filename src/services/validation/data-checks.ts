/**
 * Pure checks behind Data › Validation. They only describe problems; nothing here changes data.
 */
import type { ScheduleRow } from '@/repositories/personnel.repo';

/** First shift date tracked in the crew schedule (order_personnel shows "Not Tracked" before it). */
export const PERSONNEL_TRACKING_START = '2026-08-01';
/** Machines whose orders take a leader from the schedule (as in the order_personnel view). */
export const LEADER_MACHINES = ['SLF01', 'SLF02'];

const normalize = (v: string | null | undefined) => (v ?? '').trim().toUpperCase();
const STATUS = ['', 'UNKNOWN', 'UNASSIGNED', 'NOT TRACKED', 'NOT APPLICABLE', 'CONFLICT', 'UNKNOWN DATE'];
const known = (v: string | null | undefined) => !STATUS.includes(normalize(v)) && !normalize(v).startsWith('CONFLICT:');

const day = 86_400_000;
const next = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + day).toISOString().slice(0, 10);

export interface ScheduleIssue {
  kind: 'gap' | 'conflict';
  role: 'supervisor' | 'leader';
  shift: 'Day' | 'Night';
  /** Leader issues only. */
  machine: string | null;
  from: string;
  to: string;
  days: number;
  /** Names that overlap (conflicts). */
  names: string[];
}

/**
 * Days in [from, to] where a shift has no supervisor, or more than one, and where SLF01/SLF02 have no leader or more
 * than one, grouped into runs of consecutive days. Same matching rules as the order_personnel view.
 */
export function scheduleIssues(rows: readonly ScheduleRow[], from: string, to: string): ScheduleIssue[] {
  const start = from < PERSONNEL_TRACKING_START ? PERSONNEL_TRACKING_START : from;
  if (!to || start > to) return [];
  const scopes: { role: 'supervisor' | 'leader'; shift: 'Day' | 'Night'; machine: string | null }[] = [];
  for (const shift of ['Day', 'Night'] as const) {
    scopes.push({ role: 'supervisor', shift, machine: null });
    for (const m of LEADER_MACHINES) scopes.push({ role: 'leader', shift, machine: m });
  }
  const issues: ScheduleIssue[] = [];
  for (const scope of scopes) {
    const relevant = rows.filter((r) => r.shift === scope.shift && (scope.machine == null || normalize(r.machine) === scope.machine));
    let open: ScheduleIssue | null = null;
    const close = () => {
      if (open) issues.push(open);
      open = null;
    };
    for (let d = start; d <= to; d = next(d)) {
      const names = new Map<string, string>();
      for (const r of relevant) {
        if (r.start <= d && (!r.end || r.end >= d)) {
          const name = r[scope.role];
          if (known(name)) names.set(normalize(name), name!.trim());
        }
      }
      const kind = names.size === 0 ? 'gap' : names.size > 1 ? 'conflict' : null;
      const list = [...names.values()].sort((a, b) => a.localeCompare(b));
      const cur = open as ScheduleIssue | null;
      if (kind && cur && cur.kind === kind && cur.to === prev(d) && cur.names.join('|') === list.join('|')) {
        cur.to = d;
        cur.days += 1;
      } else {
        close();
        if (kind) open = { kind, role: scope.role, shift: scope.shift, machine: scope.machine, from: d, to: d, days: 1, names: list };
      }
    }
    close();
  }
  return issues;
}

const prev = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - day).toISOString().slice(0, 10);

/** Code reduced to letters and digits, to spot one program written in two ways ("HONDA 2YC", "HONDA-2YC"). */
export const codeKey = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Groups of two or more codes with the same letters and digits. */
export function similarCodes<T extends { code: string }>(items: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const it of items) {
    const k = codeKey(it.code);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), it]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}
