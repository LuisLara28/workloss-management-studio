import type { ColumnDef } from '@tanstack/react-table';
import { useSettings } from '@/app/queries';
import { ChevronLeft, ChevronRight, FolderKanban, PiggyBank } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { KpiTile } from '@/features/overview/kpis';
import type { Milestone, ProjectRow } from '@/repositories/projects.repo';
import { realizationRate, savingsByMonth, savingsTotals, type SavingsEntryInput } from '@/services/calc/engine';
import { cn } from '@/utils/cn';
import { daysBetweenInclusive, monthStartISO, shiftISO, todayISO } from '@/utils/dates';
import { date, money, num, pct } from '@/utils/format';
import { METHOD_PHASES } from '@/validators/improvement.schema';
import { HealthBadge, ProgressMeter, ProjectStatusBadge } from './badges';

const ACTIVE = new Set(['idea', 'planned', 'in_progress', 'on_hold']);
/** The schedule tick only means something while the project is running against its dates. */
const tickFor = (r: ProjectRow) => (r.health === 'on_track' || r.health === 'at_risk' || r.health === 'late' ? r.expectedProgress : null);
const moneyAxis = (v: number) => money(v, { compact: true });

/** Adds whole months to the first day of a month (YYYY-MM-01). */
function addMonths(isoMonthStart: string, n: number): string {
  const [y, m] = isoMonthStart.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}

// Portfolio ---------------------------------------------------------------------------------------

export function PortfolioView({ rows, loading, onOpen }: { rows: ProjectRow[]; loading: boolean; onOpen: (id: number) => void }) {
  const columns: ColumnDef<ProjectRow, unknown>[] = [
    { header: 'ID', accessorKey: 'code', cell: (c) => <span className="font-mono text-ink-3">{c.row.original.code}</span> },
    {
      header: 'Project',
      accessorKey: 'name',
      cell: (c) => (
        <span className="flex max-w-64 items-center gap-1.5" title={c.row.original.name}>
          <span className="truncate font-medium" title={c.row.original.name}>{c.row.original.name}</span>
          {c.row.original.isDemo ? <Badge>Demo</Badge> : null}
        </span>
      ),
    },
    {
      header: 'Status and phase',
      accessorKey: 'status',
      cell: (c) => (
        <span className="flex items-center gap-2 whitespace-nowrap">
          <ProjectStatusBadge status={c.row.original.status} />
          <span className="text-ink-3" title={c.row.original.methodology === 'other' ? 'Phase' : `${c.row.original.methodology.toUpperCase()} phase`}>
            {c.row.original.phase ?? ''}
          </span>
        </span>
      ),
    },
    {
      header: 'Schedule',
      id: 'schedule',
      accessorFn: (r) => r.targetDate ?? '9999',
      cell: (c) => (
        <span className="flex items-center gap-2 whitespace-nowrap">
          <HealthBadge health={c.row.original.health} />
          <span className="text-ink-3 tabular" title="Target date">
            {c.row.original.targetDate ? date(c.row.original.targetDate, c.row.original.targetDate.slice(0, 4) === todayISO().slice(0, 4) ? 'MMM d' : 'MMM d, yyyy') : 'No target'}
          </span>
        </span>
      ),
    },
    {
      header: 'Progress',
      accessorKey: 'progress',
      cell: (c) => (
        <span className="flex w-24 items-center gap-2">
          <ProgressMeter progress={c.row.original.progress} expected={tickFor(c.row.original)} className="flex-1" />
          <span className="w-9 text-right tabular">{c.row.original.progress} %</span>
        </span>
      ),
    },
    { header: 'Owner', accessorKey: 'owner', cell: (c) => c.row.original.owner ?? <span className="text-ink-3">Unassigned</span> },
    {
      header: 'Milestones',
      id: 'milestones',
      accessorFn: (r) => r.milestonesDone / Math.max(1, r.milestonesTotal),
      meta: { align: 'right' },
      cell: (c) => (
        <span className="tabular whitespace-nowrap" title={`${c.row.original.milestonesDone} of ${c.row.original.milestonesTotal} milestones done`}>
          {c.row.original.milestonesDone}/{c.row.original.milestonesTotal}
          {c.row.original.milestonesOverdue ? <span className="ml-1 text-bad-ink">({c.row.original.milestonesOverdue} overdue)</span> : null}
        </span>
      ),
    },
    {
      header: 'Actions',
      id: 'actions',
      accessorFn: (r) => r.actionsOpen,
      meta: { align: 'right' },
      cell: (c) => {
        const r = c.row.original;
        return (
          <span className="tabular whitespace-nowrap" title={`${r.actionsTotal - r.actionsOpen} of ${r.actionsTotal} actions closed, ${r.actionsOpen} open`}>
            {r.actionsTotal - r.actionsOpen}/{r.actionsTotal}
          </span>
        );
      },
    },
    {
      header: 'Savings',
      id: 'combined',
      accessorFn: (r) => r.savings.combined,
      meta: { align: 'right' },
      cell: (c) => (
        <span className="font-medium" title={`${money(c.row.original.savings.verified)} verified, ${money(c.row.original.savings.estimatedOpen)} estimated and not verified`}>
          {money(c.row.original.savings.combined)}
        </span>
      ),
    },
  ];
  return (
    <DataTable
      data={rows}
      columns={columns}
      rowKey={(r) => r.id}
      loading={loading}
      onRowClick={(r) => onOpen(r.id)}
      maxHeight="calc(100vh - 190px)"
      empty={
        <EmptyState icon={FolderKanban} title="No projects match">
          Create one with New project, or change the scope.
        </EmptyState>
      }
    />
  );
}

// Gantt -------------------------------------------------------------------------------------------

const BAR: Record<ProjectRow['health'], string> = {
  on_track: 'bg-series-1',
  at_risk: 'bg-warn',
  late: 'bg-bad',
  done: 'bg-good',
  not_started: 'bg-series-neutral',
  unscheduled: 'bg-series-neutral',
  on_hold: 'bg-line-strong',
  cancelled: 'bg-line-strong',
};

export function GanttView({ rows, milestones, onOpen }: { rows: ProjectRow[]; milestones: Milestone[]; onOpen: (id: number) => void }) {
  const today = todayISO();
  const [from, setFrom] = useState(() => addMonths(monthStartISO(today), -2));
  const months = 12;
  const to = shiftISO(addMonths(from, months), -1);
  const total = daysBetweenInclusive(from, to);
  const pos = (iso: string) => Math.max(0, Math.min(1, (daysBetweenInclusive(from, iso) - 1) / total));
  const ticks = Array.from({ length: months }, (_, i) => addMonths(from, i));
  const byProject = useMemo(() => {
    const m = new Map<number, Milestone[]>();
    for (const x of milestones) m.set(x.projectId, [...(m.get(x.projectId) ?? []), x]);
    return m;
  }, [milestones]);

  const scheduled = rows
    .filter((r) => r.startDate || r.targetDate)
    .map((r) => {
      const s = r.startDate ?? r.targetDate!;
      const e = r.targetDate ?? r.startDate!;
      return { r, s: s <= e ? s : e, e: s <= e ? e : s };
    })
    .sort((a, b) => a.s.localeCompare(b.s));
  const visible = scheduled.filter((x) => x.e >= from && x.s <= to);
  const outside = scheduled.length - visible.length;
  const undated = rows.filter((r) => !r.startDate && !r.targetDate);

  return (
    <div className="rounded-xl border border-line bg-surface">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <Button size="icon" variant="ghost" aria-label="Earlier" onClick={() => setFrom((f) => addMonths(f, -3))}>
          <ChevronLeft size={14} />
        </Button>
        <p className="text-[13px] font-medium tabular">
          {date(from, 'MMM yyyy')} – {date(to, 'MMM yyyy')}
        </p>
        <Button size="icon" variant="ghost" aria-label="Later" onClick={() => setFrom((f) => addMonths(f, 3))}>
          <ChevronRight size={14} />
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setFrom(addMonths(monthStartISO(today), -2))}>
          Today
        </Button>
        {outside ? <span className="text-2xs text-ink-3">{num(outside)} outside this window</span> : null}
        <span className="ml-auto text-2xs text-ink-3">Bars run from start to target date; the darker part is progress.</span>
      </header>
      <div className="max-h-[calc(100vh-250px)] overflow-y-auto px-4 pb-4">
        <div className="sticky top-0 z-10 grid grid-cols-[18rem_1fr] bg-surface pt-2">
          <span />
          <div className="relative h-6 text-2xs text-ink-3">
            {ticks.map((t) => (
              <span key={t} className="absolute top-1 pl-1" style={{ left: `${pos(t) * 100}%` }}>
                {date(t, t.slice(5, 7) === '01' ? 'MMM yyyy' : 'MMM')}
              </span>
            ))}
          </div>
        </div>
        {visible.length === 0 && undated.length === 0 ? <EmptyState icon={FolderKanban} title="No projects in this window" className="py-8" /> : null}
        {visible.map(({ r, s, e }) => (
          <div key={r.id} className="grid grid-cols-[18rem_1fr] items-center border-t border-line py-2">
            <button type="button" onClick={() => onOpen(r.id)} className="flex min-w-0 items-center gap-2 pr-3 text-left text-xs hover:underline">
              <span className="shrink-0 font-mono text-2xs text-ink-3">{r.code}</span>
              <span className="truncate" title={r.name}>{r.name}</span>
            </button>
            <div className="relative h-7">
              {ticks.map((t) => (
                <span key={t} className="absolute top-0 bottom-0 w-px bg-line" style={{ left: `${pos(t) * 100}%` }} />
              ))}
              {today >= from && today <= to ? <span className="absolute top-0 bottom-0 w-0.5 bg-focus" style={{ left: `${pos(today) * 100}%` }} title="Today" /> : null}
              <button
                type="button"
                onClick={() => onOpen(r.id)}
                title={`${r.code}: ${date(s)} – ${date(e)}, ${r.progress} % done`}
                className={cn('absolute top-1.5 h-4 min-w-2 overflow-hidden rounded-[4px]', BAR[r.health])}
                style={{ left: `${pos(s) * 100}%`, width: `${Math.max(0.6, (pos(e) - pos(s)) * 100 + 100 / total)}%` }}
              >
                {r.progress > 0 && r.health !== 'done' ? <span className="block h-full bg-black/25" style={{ width: `${r.progress}%` }} /> : null}
              </button>
              {(byProject.get(r.id) ?? [])
                .filter((m) => m.dueDate && m.dueDate >= from && m.dueDate <= to)
                .map((m) => {
                  const overdue = m.dueDate! < today && (m.status === 'pending' || m.status === 'in_progress');
                  return (
                    <span
                      key={m.id}
                      title={`${m.title}: ${date(m.dueDate)}, ${m.status === 'done' ? 'done' : m.status === 'missed' ? 'missed' : overdue ? 'overdue' : m.status.replace('_', ' ')}`}
                      className={cn(
                        'absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] ring-2 ring-surface',
                        m.status === 'done' ? 'bg-good' : m.status === 'missed' || overdue ? 'bg-bad' : 'bg-ink',
                      )}
                      style={{ left: `${pos(m.dueDate!) * 100}%` }}
                    />
                  );
                })}
            </div>
          </div>
        ))}
        {undated.length ? (
          <div className="border-t border-line pt-3">
            <p className="mb-1 text-2xs text-ink-3">Without start or target date</p>
            <div className="flex flex-wrap gap-1.5">
              {undated.map((r) => (
                <button key={r.id} type="button" onClick={() => onOpen(r.id)} className="rounded-md border border-line px-2 py-1 text-xs hover:border-line-strong">
                  <span className="font-mono text-2xs text-ink-3">{r.code}</span> {r.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <footer className="flex flex-wrap gap-4 border-t border-line px-4 py-2 text-2xs text-ink-3">
        {[
          ['bg-series-1', 'On track'],
          ['bg-warn', 'At risk'],
          ['bg-bad', 'Late'],
          ['bg-good', 'Done'],
          ['bg-series-neutral', 'Not started'],
          ['bg-line-strong', 'On hold'],
        ].map(([c, l]) => (
          <span key={l} className="flex items-center gap-1.5">
            <span className={cn('h-2 w-3 rounded-sm', c)} /> {l}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rotate-45 rounded-[1px] bg-ink" /> Milestone
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rotate-45 rounded-[1px] bg-bad" /> Overdue or missed
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-focus" /> Today
        </span>
      </footer>
    </div>
  );
}

// Progress ----------------------------------------------------------------------------------------

export function ProgressView({ rows, milestones, onOpen }: { rows: ProjectRow[]; milestones: Milestone[]; onOpen: (id: number) => void }) {
  const settings = useSettings();
  const today = todayISO();
  const active = rows.filter((r) => ACTIVE.has(r.status));
  const count = (h: ProjectRow['health']) => active.filter((r) => r.health === h).length;
  const tracked = active.filter((r) => r.expectedProgress !== null && (r.health === 'on_track' || r.health === 'at_risk' || r.health === 'late'));
  const gap = (r: ProjectRow) => r.progress / 100 - (r.expectedProgress ?? 0);
  const order: ProjectRow['health'][] = ['late', 'at_risk', 'on_track', 'not_started', 'unscheduled', 'on_hold'];
  const schedule = [...active].sort((a, b) => order.indexOf(a.health) - order.indexOf(b.health) || gap(a) - gap(b));
  const projectById = new Map(rows.map((r) => [r.id, r]));
  const horizon = shiftISO(today, 30);
  const upcoming = milestones
    .filter((m) => projectById.has(m.projectId) && ACTIVE.has(projectById.get(m.projectId)!.status))
    .filter((m) => (m.status === 'pending' || m.status === 'in_progress') && m.dueDate && m.dueDate <= horizon)
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
  const overdueMs = upcoming.filter((m) => m.dueDate! < today).length;
  const avgGap = tracked.length ? tracked.reduce((s, r) => s + gap(r), 0) / tracked.length : null;

  return (
    <div className="grid grid-cols-12 gap-(--gap)">
      <KpiTile label="Active projects" value={num(active.length)} className="col-span-6 md:col-span-4 xl:col-span-2">
        {num(count('not_started') + count('unscheduled'))} not started or without dates
      </KpiTile>
      <KpiTile label="On track" value={num(count('on_track'))} tone={count('on_track') ? 'good' : undefined} className="col-span-6 md:col-span-4 xl:col-span-2">
        Within {Math.round((settings.data?.calcConfig.schedule.tolerance ?? 0.15) * 100)} points of the schedule
      </KpiTile>
      <KpiTile label="At risk" value={num(count('at_risk'))} tone={count('at_risk') ? 'warn' : undefined} className="col-span-6 md:col-span-4 xl:col-span-2">
        Behind the schedule expectation
      </KpiTile>
      <KpiTile label="Late" value={num(count('late'))} tone={count('late') ? 'bad' : 'good'} className="col-span-6 md:col-span-4 xl:col-span-2">
        Past target date, not completed
      </KpiTile>
      <KpiTile label="Schedule gap" value={avgGap === null ? '—' : `${avgGap >= 0 ? '+' : '−'}${Math.abs(Math.round(avgGap * 100))} pts`} className="col-span-6 md:col-span-4 xl:col-span-2">
        Average progress minus expected, {num(tracked.length)} projects
      </KpiTile>
      <KpiTile label="Overdue milestones" value={num(overdueMs)} tone={overdueMs ? 'bad' : 'good'} className="col-span-6 md:col-span-4 xl:col-span-2">
        {num(upcoming.length - overdueMs)} due in the next 30 days
      </KpiTile>

      <Card className="col-span-12 xl:col-span-8">
        <CardHeader title="Progress against schedule" description="Bar is reported progress; the tick is where a linear plan from start to target date would be today" />
        <ul className="mt-2 divide-y divide-line px-4 pb-3">
          {schedule.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r.id)} className="grid w-full grid-cols-[5rem_minmax(0,1fr)_6rem_minmax(8rem,14rem)_8.5rem] items-center gap-3 py-2 text-left text-xs hover:bg-surface-2">
                <span className="font-mono text-ink-3">{r.code}</span>
                <span className="truncate" title={r.name}>{r.name}</span>
                <span>
                  <HealthBadge health={r.health} />
                </span>
                <ProgressMeter progress={r.progress} expected={tickFor(r)} />
                <span className="text-right text-ink-3 tabular">
                  <span className="font-medium text-ink">{r.progress} %</span>
                  {tickFor(r) !== null ? ` of ${Math.round(tickFor(r)! * 100)} %` : ''}
                </span>
              </button>
            </li>
          ))}
          {schedule.length === 0 ? <li className="py-6 text-center text-xs text-ink-3">No active projects.</li> : null}
        </ul>
      </Card>

      <div className="col-span-12 flex flex-col gap-3 xl:col-span-4">
        <Card>
          <CardHeader title="Milestones due" description="Overdue and due in the next 30 days" />
          <ul className="mt-2 divide-y divide-line px-4 pb-3">
            {upcoming.map((m) => {
              const p = projectById.get(m.projectId)!;
              const overdue = m.dueDate! < today;
              return (
                <li key={m.id}>
                  <button type="button" onClick={() => onOpen(p.id)} className="grid w-full grid-cols-[4.5rem_1fr] gap-x-3 py-1.5 text-left text-xs hover:bg-surface-2">
                    <span className={cn('tabular', overdue ? 'font-medium text-bad-ink' : 'text-ink-2')}>{date(m.dueDate, 'MMM d')}</span>
                    <span className="min-w-0">
                      <span className="block truncate">{m.title}</span>
                      <span className="block truncate text-2xs text-ink-3">
                        {p.code} {p.name}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            {upcoming.length === 0 ? <li className="py-6 text-center text-xs text-ink-3">Nothing due in the next 30 days.</li> : null}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Where active projects are" description="Current phase by methodology" />
          <div className="space-y-3 px-4 pt-3 pb-4">
            {(['pdca', 'dmaic', 'other'] as const).map((m) => {
              const inMethod = active.filter((r) => r.methodology === m);
              if (!inMethod.length) return null;
              return (
                <div key={m}>
                  <p className="mb-1 text-2xs text-ink-3">
                    {m === 'other' ? 'Other' : m.toUpperCase()}, {num(inMethod.length)}
                  </p>
                  <div className="flex gap-1">
                    {METHOD_PHASES[m].map((ph) => {
                      const n = inMethod.filter((r) => r.phase === ph).length;
                      return (
                        <div key={ph} className={cn('flex-1 rounded-md border px-2 py-1.5 text-center', n ? 'border-line-strong' : 'border-line text-ink-3')}>
                          <p className="text-2xs">{ph}</p>
                          <p className="text-sm font-medium tabular">{n}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {active.length === 0 ? <p className="text-center text-xs text-ink-3">No active projects.</p> : null}
          </div>
        </Card>
      </div>
    </div>
  );
}

// Savings -----------------------------------------------------------------------------------------

export type SavingsRange = 'fy' | '12m' | 'all';
type Entry = SavingsEntryInput & { id: number };

interface MonthPoint {
  period: string;
  label: string;
  verified: number;
  estimatedOpen: number;
  estimatedVerifiedMonths: number;
}

export function SavingsView({
  rows,
  entries,
  fromMonth,
  toMonth,
  rangeLabel,
  onOpen,
}: {
  rows: ProjectRow[];
  entries: Entry[];
  /** First and last month (YYYY-MM) included; null means open-ended. */
  fromMonth: string | null;
  toMonth: string | null;
  rangeLabel: string;
  onOpen: (id: number) => void;
}) {
  const inRange = useMemo(() => entries.filter((e) => (!fromMonth || e.period >= fromMonth) && (!toMonth || e.period <= toMonth)), [entries, fromMonth, toMonth]);
  const totals = savingsTotals(inRange);
  const realization = realizationRate(inRange);
  const points = useMemo<MonthPoint[]>(() => {
    const byMonth = new Map(savingsByMonth(inRange).map((m) => [m.period, m]));
    const periods = [...byMonth.keys()].sort();
    const current = todayISO().slice(0, 7);
    const first = fromMonth ?? periods[0] ?? current;
    const last = toMonth ?? [current, periods.at(-1) ?? current].sort().at(-1)!;
    const out: MonthPoint[] = [];
    for (let m = `${first}-01`; m.slice(0, 7) <= last && out.length < 120; m = addMonths(m, 1)) {
      const p = byMonth.get(m.slice(0, 7));
      out.push({ period: m.slice(0, 7), label: date(m, 'MMM yy'), verified: p?.verified ?? 0, estimatedOpen: p?.estimatedOpen ?? 0, estimatedVerifiedMonths: p?.estimatedVerifiedMonths ?? 0 });
    }
    return out;
  }, [inRange, fromMonth, toMonth]);

  const perProject = useMemo(() => {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const groups = new Map<number, Entry[]>();
    for (const e of inRange) groups.set(e.projectId, [...(groups.get(e.projectId) ?? []), e]);
    return [...groups.entries()]
      .filter(([id]) => byId.has(id))
      .map(([id, es]) => {
        const t = savingsTotals(es);
        const lastVerified = es.filter((e) => e.kind === 'verified').map((e) => e.period).sort().at(-1) ?? null;
        return { project: byId.get(id)!, ...t, realization: realizationRate(es), lastVerified };
      })
      .sort((a, b) => b.combined - a.combined);
  }, [inRange, rows]);

  const tooltip = ({ active, payload }: RechartsTooltipProps<MonthPoint>) => {
    const p = payload?.[0]?.payload;
    if (!active || !p) return null;
    return (
      <ChartTooltipCard
        title={date(`${p.period}-01`, 'MMMM yyyy')}
        rows={[
          { label: 'Verified', value: money(p.verified), color: 'var(--series-1)' },
          { label: 'Estimated, not verified', value: money(p.estimatedOpen), color: 'var(--series-2)' },
          { label: 'Counted', value: money(p.verified + p.estimatedOpen) },
        ]}
        note={p.estimatedVerifiedMonths ? `${money(p.estimatedVerifiedMonths)} of estimates replaced by verified amounts` : undefined}
      />
    );
  };

  if (entries.length === 0) {
    return (
      <EmptyState icon={PiggyBank} title="No savings recorded yet">
        Open a project and record estimated or verified savings per month in its Savings tab.
      </EmptyState>
    );
  }

  return (
    <div className="grid grid-cols-12 gap-(--gap)">
      <KpiTile label="Verified savings" value={money(totals.verified)} className="col-span-6 xl:col-span-3">
        {rangeLabel}
      </KpiTile>
      <KpiTile label="Estimated, not verified" value={money(totals.estimatedOpen)} className="col-span-6 xl:col-span-3">
        Months without a verified amount
      </KpiTile>
      <KpiTile label="Counted savings" value={money(totals.combined)} className="col-span-6 xl:col-span-3">
        Each project and month counted once
      </KpiTile>
      <KpiTile label="Realization" value={realization === null ? '—' : pct(realization, 0)} className="col-span-6 xl:col-span-3">
        Verified ÷ estimate, months with both
      </KpiTile>

      <Card className="col-span-12">
        <CardHeader
          title="Savings by month"
          description="Verified amounts replace the estimate of the same project and month"
          actions={
            <span className="flex items-center gap-3 text-2xs text-ink-3">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[2px] bg-series-1" /> Verified
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[2px] bg-series-2" /> Estimated, not verified
              </span>
            </span>
          }
        />
        <div className="h-[240px] px-2 pt-3 pb-2">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={points} margin={{ top: 8, right: 12, left: 4, bottom: 0 }} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke={gridStroke} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} interval="preserveStartEnd" />
              <YAxis tickFormatter={moneyAxis} tick={axisTick} tickLine={false} axisLine={false} width={52} />
              <Tooltip content={tooltip} cursor={{ fill: 'var(--surface-3)' }} />
              <Bar
                dataKey="verified"
                stackId="s"
                fill="var(--series-1)"
                stroke="var(--surface)"
                strokeWidth={2}
                maxBarSize={44}
                isAnimationActive={false}
                shape={(props: unknown) => {
                  const p = props as { payload: MonthPoint } & Record<string, unknown>;
                  return <Rectangle {...p} radius={p.payload.estimatedOpen > 0 ? 0 : [4, 4, 0, 0]} />;
                }}
              />
              <Bar dataKey="estimatedOpen" stackId="s" fill="var(--series-2)" stroke="var(--surface)" strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="col-span-12">
        <CardHeader title="Savings by project" description={`${rangeLabel}; cancelled projects are left out`} />
        <div className="overflow-x-auto px-4 pt-2 pb-3">
          <table className="w-full text-xs">
            <thead className="text-2xs text-ink-3">
              <tr>
                <th className="py-1.5 text-left font-medium">ID</th>
                <th className="py-1.5 text-left font-medium">Project</th>
                <th className="py-1.5 text-left font-medium">Status</th>
                <th className="py-1.5 text-right font-medium">Verified</th>
                <th className="py-1.5 text-right font-medium">Estimated, not verified</th>
                <th className="py-1.5 text-right font-medium">Counted</th>
                <th className="py-1.5 text-right font-medium">Realization</th>
                <th className="py-1.5 text-right font-medium">Last verified</th>
              </tr>
            </thead>
            <tbody>
              {perProject.map((p) => (
                <tr key={p.project.id} className="cursor-pointer border-t border-line hover:bg-surface-2" onClick={() => onOpen(p.project.id)}>
                  <td className="py-2 font-mono text-ink-3">{p.project.code}</td>
                  <td className="py-2">
                    <span className="flex items-center gap-1.5">
                      {p.project.name}
                      {p.project.isDemo ? <Badge>Demo</Badge> : null}
                    </span>
                  </td>
                  <td className="py-2">
                    <ProjectStatusBadge status={p.project.status} />
                  </td>
                  <td className="py-2 text-right tabular">{money(p.verified)}</td>
                  <td className="py-2 text-right tabular">{money(p.estimatedOpen)}</td>
                  <td className="py-2 text-right font-medium tabular">{money(p.combined)}</td>
                  <td className="py-2 text-right tabular">{p.realization === null ? '—' : pct(p.realization, 0)}</td>
                  <td className="py-2 text-right tabular">{p.lastVerified ? date(`${p.lastVerified}-01`, 'MMM yyyy') : '—'}</td>
                </tr>
              ))}
              {perProject.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-ink-3">
                    No savings in this period.
                  </td>
                </tr>
              ) : null}
            </tbody>
            {perProject.length > 1 ? (
              <tfoot>
                <tr className="border-t border-line-strong font-medium">
                  <td className="py-2" colSpan={3}>
                    Total
                  </td>
                  <td className="py-2 text-right tabular">{money(totals.verified)}</td>
                  <td className="py-2 text-right tabular">{money(totals.estimatedOpen)}</td>
                  <td className="py-2 text-right tabular">{money(totals.combined)}</td>
                  <td className="py-2 text-right tabular">{realization === null ? '—' : pct(realization, 0)}</td>
                  <td />
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </Card>
    </div>
  );
}
