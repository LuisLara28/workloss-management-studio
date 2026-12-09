import type { DbAdapter, Statement } from '@/database/adapter';
import { scheduleAudit, type ScheduleRow } from './personnel.repo';

export interface StoredScheduleRow extends ScheduleRow { id: number }
export type PersonnelRole = 'supervisor' | 'leader';
export interface Replacement {
  role: PersonnelRole;
  shift: ScheduleRow['shift'];
  machine: string;
  effective: string;
  previous: string;
  next: string;
  includeFuture: boolean;
}
export interface ScheduleChange { original: StoredScheduleRow; beforeEnd: string | null; replacement: ScheduleRow }

const normalize = (v: string | null) => (v ?? '').trim().toUpperCase();
const known = (v: string | null) => !!normalize(v) && !['UNKNOWN','UNASSIGNED','NOT TRACKED','NOT APPLICABLE','CONFLICT','UNKNOWN DATE'].includes(normalize(v)) && !normalize(v).startsWith('CONFLICT:');
const validDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v+'T00:00:00Z')) && new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const active = (r: ScheduleRow, date: string) => r.start <= date && (!r.end || r.end >= date);
const inScope = (r: ScheduleRow, c: Pick<Replacement,'role'|'shift'|'machine'>) => r.shift === c.shift && (c.role==='supervisor' || normalize(r.machine)===normalize(c.machine));
const overlap = (a: ScheduleRow,b: ScheduleRow) => (!a.end || b.start<=a.end) && (!b.end || a.start<=b.end);
const previousDay = (date: string) => new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);

export function activeNames(rows: StoredScheduleRow[], c: Pick<Replacement,'role'|'shift'|'machine'|'effective'>): string[] {
  const names = new Map<string,string>();
  for (const r of rows) { const name = r[c.role]; if (active(r,c.effective) && inScope(r,c) && name && known(name)) names.set(normalize(name),name.trim()); }
  return [...names.values()].sort((a,b)=>a.localeCompare(b));
}

export function planReplacement(rows: StoredScheduleRow[], c: Replacement): ScheduleChange[] {
  if (!validDate(c.effective)) throw new Error('Enter a valid effective shift date.');
  if (c.role==='leader' && !['SLF01','SLF02'].includes(normalize(c.machine))) throw new Error('Select a flame machine.');
  const next = c.next.trim();
  if (!known(next) || !known(c.previous) || normalize(next)===normalize(c.previous)) throw new Error('Enter a different, valid replacement name.');
  const names=activeNames(rows,c);
  if (names.length!==1 || normalize(names[0] ?? '')!==normalize(c.previous)) throw new Error('The selected date and scope must have exactly one existing assignment. Resolve conflicts or import missing assignments first.');
  const selected=rows.filter(r=>inScope(r,c) && normalize(r[c.role])===normalize(c.previous) && (active(r,c.effective) || (c.includeFuture && r.start>c.effective)));
  const ids=new Set(selected.map(r=>r.id));
  return selected.map(r=>{
    const original: ScheduleRow = { start:r.start,end:r.end,shift:r.shift,machine:r.machine,supervisor:r.supervisor,leader:r.leader,crew:r.crew };
    const start = r.start<c.effective?c.effective:r.start;
    const replacement: ScheduleRow={...original,start,[c.role]:next};
    // A replacement cannot create a conflicting assignment with an untouched period.
    if (rows.some(other=>!ids.has(other.id) && inScope(other,c) && overlap(other,replacement) && known(other[c.role]) && normalize(other[c.role])!==normalize(next))) throw new Error('The replacement overlaps another assigned name. Review the existing schedule before saving.');
    return {original:r,beforeEnd:r.start<start?previousDay(start):null,replacement};
  });
}

export async function listSchedule(db: DbAdapter): Promise<StoredScheduleRow[]> {
  return db.select<StoredScheduleRow>('SELECT id,start_date AS start,end_date AS end,shift,machine,supervisor,leader,crew FROM shift_crew_schedule ORDER BY start_date DESC,shift,machine,id');
}

export function replacementStatements(plan: ScheduleChange[]): Statement[] {
  return plan.flatMap<Statement>(p=>{
    const r=p.replacement;
    if (!p.beforeEnd) return [{sql:'UPDATE shift_crew_schedule SET supervisor=?,leader=? WHERE id=?',params:[r.supervisor,r.leader,p.original.id]}];
    return [{sql:'UPDATE shift_crew_schedule SET end_date=? WHERE id=?',params:[p.beforeEnd,p.original.id]},
      {sql:'INSERT INTO shift_crew_schedule(start_date,end_date,shift,machine,supervisor,leader,crew) VALUES (?,?,?,?,?,?,?)',params:[r.start,r.end,r.shift,r.machine,r.supervisor,r.leader,r.crew]}];
  });
}

export async function applyReplacement(db: DbAdapter, change: Replacement, preview: ScheduleChange[]) {
  const fresh=planReplacement(await listSchedule(db),change);
  if (!fresh.length || JSON.stringify(fresh)!==JSON.stringify(preview)) throw new Error('The schedule has changed. Preview the replacement again.');
  await db.transaction([
    ...replacementStatements(fresh),
    scheduleAudit('update', `${change.role === 'leader' ? 'Leader' : 'Supervisor'} change from ${change.effective}: ${fresh.length} schedule period${fresh.length === 1 ? '' : 's'}`, { change, periods: fresh }),
  ]);
}

export interface NewAssignment {
  role: PersonnelRole;
  shift: ScheduleRow['shift'];
  machine: string;
  start: string;
  end: string | null;
  name: string;
  crew: string | null;
}

/** Adds a missing role/scope without deleting, closing or changing any existing schedule row. */
export function planNewAssignment(rows: StoredScheduleRow[], c: NewAssignment): ScheduleRow {
  if (!validDate(c.start) || (c.end !== null && (!validDate(c.end) || c.end < c.start))) throw new Error('Enter valid start and end dates.');
  if (c.start < '2026-08-01') throw new Error('Personnel tracking starts on 2026-08-01.');
  if (c.shift !== 'Day' && c.shift !== 'Night') throw new Error('Select a shift.');
  if (c.role !== 'leader' && c.role !== 'supervisor') throw new Error('Select a role.');
  const machine = c.role === 'supervisor' ? '' : normalize(c.machine);
  if (c.role === 'leader' && !['SLF01', 'SLF02'].includes(machine)) throw new Error('Select a flame machine.');
  const name = c.name.trim();
  if (!known(name)) throw new Error('Enter a valid full name.');
  const row: ScheduleRow = { start: c.start, end: c.end, shift: c.shift, machine, crew: c.crew?.trim() || null,
    supervisor: c.role === 'supervisor' ? name : null, leader: c.role === 'leader' ? name : null };
  // Empty role cells may be filled by a separate row; the database resolves roles independently.
  // Reject duplicates and overlaps with another assigned name, including future periods.
  if (rows.some(r => inScope(r, c) && overlap(r, row) && !['','UNKNOWN','UNASSIGNED'].includes(normalize(r[c.role])))) throw new Error('An assignment already covers this period. Use Personnel changes to replace it or choose non-overlapping dates.');
  return row;
}

export async function addAssignment(db: DbAdapter, change: NewAssignment): Promise<void> {
  const r = planNewAssignment(await listSchedule(db), change);
  await db.transaction([{ sql: 'INSERT INTO shift_crew_schedule(start_date,end_date,shift,machine,supervisor,leader,crew) VALUES (?,?,?,?,?,?,?)',
    params: [r.start,r.end,r.shift,r.machine,r.supervisor,r.leader,r.crew] },
    scheduleAudit('create', `${change.role === 'leader' ? 'Leader' : 'Supervisor'} assignment added from ${r.start}`, r)]);
}
