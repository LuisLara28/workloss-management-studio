import type { DbAdapter, Statement } from '@/database/adapter';
import { listSchedule, type StoredScheduleRow } from './personnel-changes';
import { scheduleAudit, type ScheduleRow } from './personnel.repo';

export interface RotationRequest { firstStart: string; periods: number }
export interface RotationPeriod { start: string; end: string; rows: ScheduleRow[] }
const shifts = ['Day', 'Night'] as const;
const machines = ['SLF01', 'SLF02'] as const;
const normalize = (v: string | null) => (v ?? '').trim().toUpperCase();
const known = (v: string | null) => !!normalize(v) && !['UNKNOWN','UNASSIGNED','NOT TRACKED','NOT APPLICABLE','CONFLICT','UNKNOWN DATE'].includes(normalize(v)) && !normalize(v).startsWith('CONFLICT:');
const iso = (d: Date) => d.toISOString().slice(0,10);
const validMonthStart = (s: string) => /^\d{4}-\d{2}-01$/.test(s) && Number.isFinite(Date.parse(s+'T00:00:00Z')) && iso(new Date(s+'T00:00:00Z')) === s;
export function shiftDayBefore(s: string) { return iso(new Date(Date.parse(s+'T00:00:00Z') - 86400000)); }
function addMonths(s: string, n: number) { const d = new Date(s+'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth()+n); return iso(d); }
function unique(values: (string|null)[], label: string): string {
  const names = new Map<string,string>();
  for (const value of values) if (value && known(value)) names.set(normalize(value),value.trim());
  if (names.size !== 1) throw new Error(`${label}: expected one assignment, found ${names.size}. Correct the existing calendar first.`);
  return [...names.values()][0]!;
}

/** Append finite two-calendar-month periods. Never change an existing assignment. */
export function planRotation(rows: StoredScheduleRow[], request: RotationRequest): RotationPeriod[] {
  const { firstStart, periods } = request;
  if (!validMonthStart(firstStart) || firstStart < '2026-08-01') throw new Error('Choose the first day of a calendar month on or after August 2026.');
  if (!Number.isInteger(periods) || periods < 1 || periods > 6) throw new Error('Choose between 1 and 6 two-month periods.');
  const end = shiftDayBefore(addMonths(firstStart,periods*2));
  // Existing exceptions, open periods and scheduled assignments must not be overwritten.
  if (rows.some(r => r.start<=end && (!r.end || r.end>=firstStart))) throw new Error('The requested period overlaps existing schedule rows. Choose a later uncovered period or adjust the existing calendar manually. No rows will be replaced.');
  const anchor = shiftDayBefore(firstStart);
  const active = rows.filter(r=>r.start<=anchor && (!r.end || r.end>=anchor));
  const crews = shifts.map(shift=>{
    const scope = active.filter(r=>r.shift===shift);
    const crew = unique(scope.map(r=>r.crew),`${shift} crew on ${anchor}`);
    const supervisor = unique(scope.map(r=>r.supervisor),`${shift} supervisor on ${anchor}`);
    const leaders = machines.map(machine=>{
      const mr = scope.filter(r=>normalize(r.machine)===machine);
      const leader = unique(mr.map(r=>r.leader),`${shift} ${machine} leader on ${anchor}`);
      // Reject an explicitly conflicting crew on the machine; role-only rows may omit crew.
      if (mr.some(r=>known(r.crew)&&normalize(r.crew)!==normalize(crew))) throw new Error(`Conflicting crew for ${shift} ${machine}.`);
      return {machine,leader};
    });
    return {crew,supervisor,leaders};
  });
  if (normalize(crews[0]!.crew)===normalize(crews[1]!.crew) || normalize(crews[0]!.supervisor)===normalize(crews[1]!.supervisor)) throw new Error('Day and Night must have distinct crews and supervisors.');
  return Array.from({length:periods},(_,i)=>{
    const start=addMonths(firstStart,i*2), end=shiftDayBefore(addMonths(start,2));
    const assignments=shifts.flatMap((shift,j)=>{
      // The anchor is the day before the first rotation: exchange shifts immediately.
      const roster=crews[(j+i+1)%2]!;
      return roster.leaders.map(({machine,leader}):ScheduleRow=>({start,end,shift,machine,leader,supervisor:roster.supervisor,crew:roster.crew}));
    });
    return {start,end,rows:assignments};
  });
}
export function rotationStatements(plan: RotationPeriod[]): Statement[] {
  return plan.flatMap(p=>p.rows.map(r=>({sql:'INSERT INTO shift_crew_schedule(start_date,end_date,shift,machine,supervisor,leader,crew) VALUES (?,?,?,?,?,?,?)',params:[r.start,r.end,r.shift,r.machine,r.supervisor,r.leader,r.crew]})));
}
export async function appendRotation(db: DbAdapter, request: RotationRequest, preview: RotationPeriod[]): Promise<void> {
  const fresh=planRotation(await listSchedule(db),request);
  if (JSON.stringify(fresh)!==JSON.stringify(preview)) throw new Error('The schedule changed. Preview the rotation again.');
  await db.transaction([...rotationStatements(fresh), scheduleAudit('create', `Crew rotation planned: ${fresh.length} period${fresh.length === 1 ? '' : 's'} from ${request.firstStart}`, { request, periods: fresh })]);
}
export function nextRotationStart(plan: RotationPeriod[]): string {
  const last=plan[plan.length-1];
  if (!last) throw new Error('No rotation periods.');
  return addMonths(last.start,2);
}
