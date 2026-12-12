import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCog, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextInput } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { getDb } from '@/database/client';
import { Gantt, type GanttScale } from '@/features/activities/Gantt';
import { useToast } from '@/features/notifications/toast';
import { usePageSession } from '@/hooks/use-page-session';
import type { ActionRow } from '@/repositories/actions.repo';
import { getRawSetting, setSetting } from '@/repositories/settings.repo';
import { CALENDAR_SETTING_KEY, CalendarSchema, DEFAULT_CALENDAR, isWorkingDay, rotationBlocks, workingDays, type WorkCalendar } from '@/services/activities/calendar';
import { TBP_STEPS } from '@/services/tbp/model';
import { cn } from '@/utils/cn';
import { shiftISO, todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { ACTION_KIND_LABEL } from '@/validators/improvement.schema';

export const GROUPS = {
  none: 'No grouping', investigation: 'Investigation', step: 'TBP step', project: 'Project', department: 'Department', owner: 'Owner',
  priority: 'Priority', machine: 'Machine', program: 'Program', kind: 'Type',
} as const;
export type GroupBy = keyof typeof GROUPS;

/** Group key and label of an activity. */
export function groupOf(r: ActionRow, by: GroupBy): { key: string; label: string; sort: string } {
  switch (by) {
    case 'none': return { key: 'all', label: 'All activities', sort: '' };
    case 'investigation': return r.investigationCode ? { key: r.investigationCode, label: r.investigationCode, sort: r.investigationCode } : { key: '-', label: 'No investigation', sort: '~' };
    case 'step': return r.tbpStep ? { key: String(r.tbpStep), label: `${r.tbpStep}. ${TBP_STEPS[r.tbpStep - 1]!.short}`, sort: String(r.tbpStep) } : { key: '-', label: 'No TBP step', sort: '~' };
    case 'project': return r.projectCode ? { key: r.projectCode, label: r.projectCode, sort: r.projectCode } : { key: '-', label: 'No project', sort: '~' };
    case 'department': return { key: r.department ?? '-', label: r.department ?? 'No department', sort: r.department ?? '~' };
    case 'owner': return { key: r.owner ?? '-', label: r.owner ?? 'Unassigned', sort: r.owner ?? '~' };
    case 'priority': return { key: r.priority, label: r.priority[0]!.toUpperCase() + r.priority.slice(1), sort: String(r.priorityRank).padStart(3, '0') };
    case 'machine': return { key: r.machine ?? '-', label: r.machine ?? 'No machine', sort: r.machine ?? '~' };
    case 'program': return { key: r.program ?? '-', label: r.program ?? 'No program', sort: r.program ?? '~' };
    case 'kind': return { key: r.kind, label: ACTION_KIND_LABEL[r.kind], sort: r.kind };
  }
}

const isOpen = (r: ActionRow) => r.status !== 'completed' && r.status !== 'cancelled';
export const ganttStart = (r: ActionRow) => r.startDate ?? r.baselineStart ?? (r.dueDate ? r.createdDate : null);

export function useWorkCalendar() {
  return useQuery({
    queryKey: ['work-calendar'],
    queryFn: async () => { const r = CalendarSchema.safeParse((await getRawSetting(await getDb(), CALENDAR_SETTING_KEY)) ?? {}); return r.success ? r.data : DEFAULT_CALENDAR; },
  });
}

export function GanttView({ rows, onOpen }: { rows: ActionRow[]; onOpen: (id: number) => void }) {
  const [group, setGroup] = usePageSession<GroupBy>('actions.gantt.group', 'investigation');
  const [scale, setScale] = usePageSession<GanttScale>('actions.gantt.scale', 'week');
  const [activeOnly, setActiveOnly] = usePageSession('actions.gantt.active', true);
  const [baseline, setBaseline] = usePageSession('actions.gantt.baseline', true);
  const [from, setFrom] = usePageSession('actions.gantt.from', '');
  const [to, setTo] = usePageSession('actions.gantt.to', '');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editCal, setEditCal] = useState(false);
  const cal = useWorkCalendar().data ?? DEFAULT_CALENDAR;
  const today = todayISO();
  const range = from && to && from <= to ? { from, to } : undefined;
  const shown = rows.filter((r) => (!activeOnly || isOpen(r)) && (ganttStart(r) || r.dueDate) && (!range || ((r.dueDate ?? ganttStart(r)!) >= range.from && ganttStart(r)! <= range.to)));
  const undated = rows.filter((r) => (!activeOnly || isOpen(r)) && !ganttStart(r) && !r.dueDate).length;
  const groups = useMemo(() => {
    const m = new Map<string, { label: string; sort: string; rows: ActionRow[] }>();
    for (const r of shown) { const g = groupOf(r, group); const cur = m.get(g.key) ?? { label: g.label, sort: g.sort, rows: [] }; cur.rows.push(r); m.set(g.key, cur); }
    for (const g of m.values()) g.rows.sort((a, b) => (ganttStart(a) ?? a.dueDate ?? '').localeCompare(ganttStart(b) ?? b.dueDate ?? ''));
    return [...m.entries()].sort((a, b) => a[1].sort.localeCompare(b[1].sort));
  }, [shown, group]);
  // One time axis for every group, so bars in different groups line up and can be compared.
  const all = shown.flatMap((r) => [ganttStart(r), r.dueDate, r.baselineStart, r.baselineDue, r.completionDate].filter((d): d is string => Boolean(d)));
  all.push(today);
  const pad = scale === 'day' ? 2 : scale === 'week' ? 7 : 20;
  const lo = shiftISO(all.reduce((a, b) => (b < a ? b : a)), -pad);
  const span = range ?? { from: scale === 'day' ? lo : shiftISO(lo, -((new Date(`${lo}T00:00:00Z`).getUTCDay() + 6) % 7)), to: shiftISO(all.reduce((a, b) => (b > a ? b : a)), pad) };
  const bands = rotationBlocks(cal, span.from, span.to);
  const late = shown.filter((r) => r.overdue).length;
  const slipped = shown.filter((r) => r.baselineDue && r.dueDate && r.dueDate > r.baselineDue).length;
  const toggle = (k: string) => setCollapsed((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <span className="w-48"><Field label="Group by"><Select value={group} onChange={(e) => setGroup(e.target.value as GroupBy)}>{(Object.keys(GROUPS) as GroupBy[]).map((g) => <option key={g} value={g}>{GROUPS[g]}</option>)}</Select></Field></span>
        <Segmented label="Scale" value={scale} onChange={setScale} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
        <span className="w-36"><Field label="From"><TextInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field></span>
        <span className="w-36"><Field label="To"><TextInput type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></span>
        {from || to ? <Button size="sm" variant="ghost" onClick={() => { setFrom(''); setTo(''); }}>Whole plan</Button> : null}
        <label className="flex h-8 items-center gap-1.5 text-xs"><input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} /> Active only</label>
        <label className="flex h-8 items-center gap-1.5 text-xs"><input type="checkbox" checked={baseline} onChange={(e) => setBaseline(e.target.checked)} /> Baseline</label>
        <span className="flex-1" />
        <Button size="sm" onClick={() => setEditCal(true)}><CalendarCog size={13} /> Working calendar</Button>
      </div>
      <p className="text-2xs text-ink-3">
        {shown.length} scheduled · <span className={late ? 'text-bad' : ''}>{late} overdue</span> · {slipped} later than their baseline{undated ? ` · ${undated} without dates (not shown)` : ''}. Shaded days are not worked{cal.rotation.enabled ? ' (rotation)' : ''}; diamonds are milestones, critical ones in the accent colour.
      </p>
      {groups.length ? groups.map(([key, g]) => (
        <section key={key}>
          {group !== 'none' ? (
            <button type="button" onClick={() => toggle(key)} className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ink" aria-expanded={!collapsed.has(key)}>
              {collapsed.has(key) ? <ChevronRight size={13} /> : <ChevronDown size={13} />} {g.label}
              <span className="font-normal text-ink-3">{g.rows.length}{g.rows.some((r) => r.overdue) ? ` · ${g.rows.filter((r) => r.overdue).length} overdue` : ''}</span>
            </button>
          ) : null}
          {collapsed.has(key) ? null : (
            <Gantt
              scale={scale}
              range={span}
              bands={bands}
              showBaseline={baseline}
              isWorkingDay={(d) => isWorkingDay(cal, d)}
              workDays={(a, b) => workingDays(cal, a, b)}
              onOpen={onOpen}
              today={today}
              rows={g.rows.map((r) => ({
                id: r.id, label: `${r.code} ${r.title}`, sub: r.owner ?? undefined, start: ganttStart(r), end: r.dueDate, baselineStart: r.baselineStart, baselineEnd: r.baselineDue,
                done: r.completionDate, progress: r.status === 'completed' ? 100 : r.progress, status: r.status, milestone: r.kind === 'milestone', critical: r.kind === 'milestone' && r.priorityRank <= 1, deps: r.dependsOn,
              }))}
            />
          )}
        </section>
      )) : <p className="py-10 text-center text-xs text-ink-3">No activity with dates{activeOnly ? ' among the active ones' : ''}.</p>}
      {editCal ? <CalendarDialog cal={cal} onClose={() => setEditCal(false)} /> : null}
    </div>
  );
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function CalendarDialog({ cal, onClose }: { cal: WorkCalendar; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [v, setV] = useState<WorkCalendar>(cal);
  const [h, setH] = useState({ date: '', name: '' });
  const r = v.rotation;
  const setR = (p: Partial<WorkCalendar['rotation']>) => setV({ ...v, rotation: { ...r, ...p } });
  const save = async () => {
    try {
      await setSetting(await getDb(), CALENDAR_SETTING_KEY, CalendarSchema.parse(v));
      await qc.invalidateQueries({ queryKey: ['work-calendar'] });
      onClose();
    } catch (e) { toast.error('Calendar not saved', errorMessage(e)); }
  };
  return (
    <Dialog open onClose={onClose} title="Working calendar" description="Used to shade non-working days and count working days in the Gantt. A rotation, when on, replaces the weekly days." className="w-[640px]!"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => void save()}>Save</Button></>}>
      <div className="space-y-4">
        <div>
          <p className="mb-1.5 text-xs font-medium">Working days</p>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((d, i) => (
              <button key={d} type="button" aria-pressed={v.workdays.includes(i)} disabled={r.enabled}
                onClick={() => setV({ ...v, workdays: v.workdays.includes(i) ? v.workdays.filter((x) => x !== i) : [...v.workdays, i].sort() })}
                className={cn('rounded-md border px-2.5 py-1 text-xs disabled:opacity-40', v.workdays.includes(i) ? 'border-transparent bg-primary text-primary-ink' : 'border-line text-ink-2')}>{d}</button>
            ))}
          </div>
        </div>
        <div className="rounded-lg border border-line p-3">
          <label className="flex items-center gap-2 text-xs font-medium"><input type="checkbox" checked={r.enabled} onChange={(e) => setR({ enabled: e.target.checked, start: r.start ?? todayISO() })} /> Rotation (shift pattern)</label>
          {r.enabled ? (
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              <Field label="Cycle starts"><TextInput type="date" value={r.start ?? ''} onChange={(e) => setR({ start: e.target.value || undefined })} /></Field>
              <Field label="Pattern (1 worked, 0 off)" className="md:col-span-2" hint={`${r.pattern.length}-day cycle`}>
                <TextInput value={r.pattern} onChange={(e) => setR({ pattern: e.target.value.replace(/[^01]/g, '').slice(0, 56) })} className="font-mono" />
              </Field>
              <Field label="Block length (days)"><TextInput type="number" min={1} max={56} value={r.blockDays} onChange={(e) => setR({ blockDays: Math.max(1, Math.min(56, Number(e.target.value) || 14)) })} /></Field>
              <Field label="Block names, in turn" className="md:col-span-2" hint="Comma-separated, e.g. Crew A, Crew B">
                <TextInput value={r.blockLabels.join(', ')} onChange={(e) => setR({ blockLabels: e.target.value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 8) })} />
              </Field>
            </div>
          ) : null}
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium">Holidays and non-working days</p>
          <ul className="max-h-40 space-y-1 overflow-y-auto">
            {v.holidays.slice().sort((a, b) => a.date.localeCompare(b.date)).map((x) => (
              <li key={x.date} className="flex items-center gap-2 text-xs"><span className="tabular w-24">{x.date}</span><span className="flex-1 text-ink-2">{x.name}</span><Button size="sm" variant="ghost" aria-label={`Remove ${x.date}`} onClick={() => setV({ ...v, holidays: v.holidays.filter((y) => y.date !== x.date) })}><Trash2 size={12} /></Button></li>
            ))}
            {!v.holidays.length ? <li className="text-2xs text-ink-3">None.</li> : null}
          </ul>
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!h.date || v.holidays.some((x) => x.date === h.date)) return; setV({ ...v, holidays: [...v.holidays, h] }); setH({ date: '', name: '' }); }}>
            <span className="w-40"><TextInput type="date" value={h.date} onChange={(e) => setH({ ...h, date: e.target.value })} aria-label="Date" /></span>
            <span className="flex-1"><TextInput value={h.name} onChange={(e) => setH({ ...h, name: e.target.value })} placeholder="Name" aria-label="Name" /></span>
            <Button type="submit" disabled={!h.date}><Plus size={13} /> Add</Button>
          </form>
        </div>
      </div>
    </Dialog>
  );
}
