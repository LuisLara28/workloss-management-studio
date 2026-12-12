import { usePageSession } from '@/hooks/use-page-session';
import type { ColumnDef } from '@tanstack/react-table';
import { addDays, addMonths, endOfMonth, format, startOfMonth, startOfWeek } from 'date-fns';
import { weekStartsOn } from '@/utils/format';
import { ChevronLeft, ChevronRight, GitBranch, ListChecks } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { DueDate, EffectivenessBadge, PriorityLabel, StatusBadge } from '@/features/improvement/badges';
import type { ActionRow } from '@/repositories/actions.repo';
import { cn } from '@/utils/cn';
import { daysBetweenInclusive, shiftISO, toISODate, todayISO } from '@/utils/dates';
import { date } from '@/utils/format';
import { ACTION_STATUSES, STATUS_LABEL, type ActionStatus } from '@/validators/improvement.schema';

interface ViewProps {
  rows: ActionRow[];
  onOpen: (id: number) => void;
}

function Card({ a, onOpen, draggable }: { a: ActionRow; onOpen: (id: number) => void; draggable?: boolean }) {
  return (
    <div
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/action-id', String(a.id));
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => onOpen(a.id)}
      onKeyDown={(e) => e.key === 'Enter' && onOpen(a.id)}
      tabIndex={0}
      role="button"
      aria-label={`${a.code} ${a.title}`}
      className={cn(
        'cursor-pointer rounded-lg border bg-surface p-2.5 text-xs transition-[border-color,transform] hover:border-line-strong active:scale-[0.99]',
        a.overdue ? 'border-bad/40' : 'border-line',
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-2xs text-ink-3">
        <span className="font-mono">{a.code}</span>
        {a.investigationCode ? <span className="font-mono">{a.investigationCode}</span> : null}
        <span className="ml-auto">
          <PriorityLabel priority={a.priority} label="" />
        </span>
      </div>
      <p className="mt-1 whitespace-normal break-words font-medium">{a.title}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-2xs text-ink-3">
        <span className="min-w-0 break-words">{a.owner ?? 'Unassigned'}</span>
        {a.subtasksTotal ? (
          <span className="tabular">
            {a.subtasksDone}/{a.subtasksTotal}
          </span>
        ) : null}
        {a.openDependencies ? (
          <span className="flex items-center gap-0.5 text-warn-ink" title="Waits for open actions">
            <GitBranch size={11} /> {a.openDependencies}
          </span>
        ) : null}
        <span className="ml-auto">
          <DueDate due={a.dueDate} overdue={a.overdue} compact />
        </span>
      </div>
      {a.status === 'completed' || a.status === 'in_validation' ? (
        <div className="mt-2">
          <EffectivenessBadge status={a.status} effectiveness={a.effectiveness} />
        </div>
      ) : null}
      {a.progress > 0 && a.status !== 'completed' ? (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full rounded-full bg-ink-2" style={{ width: `${a.progress}%` }} />
        </div>
      ) : null}
    </div>
  );
}

/** One-line card of a closed action (Completed, Cancelled): code, title and result, so long columns stay readable. */
function ClosedCard({ a, onOpen, draggable }: { a: ActionRow; onOpen: (id: number) => void; draggable?: boolean }) {
  const tone = a.status === 'cancelled' ? 'var(--ink-3)' : a.effectiveness === 'effective' ? 'var(--good)' : a.effectiveness === 'not_effective' ? 'var(--bad)' : 'var(--warn)';
  const result = a.status === 'cancelled' ? 'Cancelled' : a.effectiveness === 'effective' ? 'Effective' : a.effectiveness === 'not_effective' ? 'Not effective' : 'Check pending';
  return (
    <div
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/action-id', String(a.id));
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => onOpen(a.id)}
      onKeyDown={(e) => e.key === 'Enter' && onOpen(a.id)}
      tabIndex={0}
      role="button"
      aria-label={`${a.code} ${a.title}, ${result}`}
      title={`${a.code} ${a.title}\n${a.owner ?? 'Unassigned'}${a.completionDate ? ` · closed ${date(a.completionDate, 'MMM d')}` : ''} · ${result}`}
      className="flex cursor-pointer items-center gap-2 rounded-md border border-line bg-surface px-2 py-1.5 text-xs hover:border-line-strong"
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tone }} aria-hidden />
      <span className="shrink-0 font-mono text-2xs text-ink-3">{a.code}</span>
      <span className="min-w-0 flex-1 truncate">{a.title}</span>
    </div>
  );
}

/** Closed columns show the most recent ones; the rest stay one click away (and in the Table view). */
const CLOSED_SHOWN = 6;
const isClosed = (s: ActionStatus) => s === 'completed' || s === 'cancelled';

export function KanbanView({ rows, onOpen, onMove }: ViewProps & { onMove: (id: number, status: ActionStatus, order: number) => void }) {
  const [over, setOver] = useState<{ status: ActionStatus; index: number } | null>(null);
  const [expanded, setExpanded] = useState<Set<ActionStatus>>(new Set());
  const [activeOnly, setActiveOnly] = usePageSession('actions.kanban.active', false);
  const [collapseEmpty, setCollapseEmpty] = usePageSession('actions.kanban.fold', true);
  const [wide, setWide] = usePageSession<ActionStatus[]>('actions.kanban.wide', []);
  const byStatus = useMemo(() => {
    const m = new Map<ActionStatus, ActionRow[]>(ACTION_STATUSES.map((s) => [s, []]));
    for (const r of [...rows].sort((a, b) => a.boardOrder - b.boardOrder)) m.get(r.status)?.push(r);
    // Closed columns: most recently closed first.
    for (const s of ACTION_STATUSES) if (isClosed(s)) m.get(s)!.sort((a, b) => (b.completionDate ?? b.dueDate ?? '').localeCompare(a.completionDate ?? a.dueDate ?? ''));
    return m;
  }, [rows]);

  const drop = (e: React.DragEvent, status: ActionStatus) => {
    e.preventDefault();
    const id = Number(e.dataTransfer.getData('text/action-id'));
    const list = (byStatus.get(status) ?? []).filter((r) => r.id !== id);
    const index = over?.status === status ? Math.min(over.index, list.length) : list.length;
    const before = list[index - 1]?.boardOrder;
    const after = list[index]?.boardOrder;
    const order = before === undefined && after === undefined ? 1 : before === undefined ? after! - 1 : after === undefined ? before + 1 : (before + after) / 2;
    setOver(null);
    if (id) onMove(id, status, order);
  };

  // Lanes: active only hides the closed columns, empty lanes can fold to a narrow strip, any lane can be widened.
  // Widths are shares of the page, so the board never scrolls sideways.
  const statuses = activeOnly ? ACTION_STATUSES.filter((s) => !isClosed(s)) : ACTION_STATUSES;
  const folded = (s: ActionStatus) => collapseEmpty && (byStatus.get(s)?.length ?? 0) === 0 && over?.status !== s;
  const columns = statuses.map((s) => (folded(s) ? '44px' : wide.includes(s) ? 'minmax(0, 2fr)' : 'minmax(0, 1fr)')).join(' ');
  return (
    <>
    <div className="mb-2 flex flex-wrap items-center gap-3 text-xs">
      <label className="flex items-center gap-1.5"><input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} /> Active only</label>
      <label className="flex items-center gap-1.5"><input type="checkbox" checked={collapseEmpty} onChange={(e) => setCollapseEmpty(e.target.checked)} /> Fold empty lanes</label>
      {wide.length ? <button type="button" className="text-ink-3 hover:text-ink" onClick={() => setWide([])}>Equal lane widths</button> : null}
    </div>
    <div className="grid min-w-0 gap-2 pb-2" style={{ gridTemplateColumns: columns, minHeight: 'calc(100vh - 250px)' }}>
      {statuses.map((status) => {
        const all = byStatus.get(status) ?? [];
        if (folded(status)) {
          return (
            <section key={status} aria-label={`${STATUS_LABEL[status]} (empty)`} data-kanban-status={status}
              onDragOver={(e) => { e.preventDefault(); setOver({ status, index: 0 }); }} onDrop={(e) => drop(e, status)}
              className="flex flex-col items-center gap-2 rounded-xl border border-line bg-surface-2/30 py-3 text-2xs text-ink-3">
              <span className="tabular">0</span>
              <span className="[writing-mode:vertical-rl] rotate-180 whitespace-nowrap">{STATUS_LABEL[status]}</span>
            </section>
          );
        }
        const closed = isClosed(status);
        const list = closed && !expanded.has(status) ? all.slice(0, CLOSED_SHOWN) : all;
        const toggle = () => setExpanded((prev) => { const next = new Set(prev); if (next.has(status)) next.delete(status); else next.add(status); return next; });
        return (
          <section
            key={status}
            aria-label={STATUS_LABEL[status]}
            data-kanban-status={status}
            onDragOver={(e) => {
              e.preventDefault();
              if (over?.status !== status) setOver({ status, index: list.length });
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
            onDrop={(e) => drop(e, status)}
            className={cn('flex min-w-0 flex-col rounded-xl border bg-surface-2/50 transition-colors', over?.status === status ? 'border-line-strong bg-surface-3/60' : 'border-line')}
          >
            <header className="flex flex-wrap items-center gap-1 px-2 py-2.5">
              <StatusBadge status={status} />
              <span className="text-2xs text-ink-3 tabular">{all.length}</span>
              <button type="button" onClick={() => setWide(wide.includes(status) ? wide.filter((x) => x !== status) : [...wide, status])} aria-pressed={wide.includes(status)}
                aria-label={wide.includes(status) ? `Narrow ${STATUS_LABEL[status]}` : `Widen ${STATUS_LABEL[status]}`} title={wide.includes(status) ? 'Narrow this lane' : 'Widen this lane'}
                className="ml-auto rounded px-1 text-2xs text-ink-3 hover:bg-surface-3 hover:text-ink">{wide.includes(status) ? '⇤⇥' : '⇥⇤'}</button>
              {status === 'completed' ? (
                <span className="flex w-full flex-wrap gap-x-2 text-2xs text-ink-3">
                  <span>Most recent first</span>
                  {([['var(--good)', 'Effective'], ['var(--bad)', 'Not effective'], ['var(--warn)', 'Check pending']] as const).map(([c, l]) => (
                    <span key={l} className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />{l}</span>
                  ))}
                </span>
              ) : null}
            </header>
            <div className="min-w-0 flex-1 space-y-2 px-1.5 pb-2">
              {list.map((a, i) => (
                <div
                  key={a.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const index = e.clientY < rect.top + rect.height / 2 ? i : i + 1;
                    if (over?.status !== status || over.index !== index) setOver({ status, index });
                  }}
                >
                  {over?.status === status && over.index === i ? <div className="mb-2 h-0.5 rounded-full bg-focus" /> : null}
                  {closed ? <ClosedCard a={a} onOpen={onOpen} draggable /> : <Card a={a} onOpen={onOpen} draggable />}
                </div>
              ))}
              {closed && all.length > CLOSED_SHOWN ? (
                <button type="button" onClick={toggle} className="w-full rounded-md px-2 py-1.5 text-left text-2xs text-ink-3 hover:bg-surface-3 hover:text-ink">
                  {expanded.has(status) ? 'Show the most recent only' : `Show all ${all.length}`}
                </button>
              ) : null}
              {over?.status === status && over.index >= list.length ? <div className="h-0.5 rounded-full bg-focus" /> : null}
              {all.length === 0 ? <p className="px-2 py-6 text-center text-2xs text-ink-3">Drop actions here</p> : null}
            </div>
          </section>
        );
      })}
    </div>
    </>
  );
}

export function TableView({ rows, onOpen }: ViewProps) {
  const columns: ColumnDef<ActionRow, unknown>[] = [
    { header: 'ID', accessorKey: 'code', cell: (c) => <span className="font-mono text-ink-3">{c.row.original.code}</span> },
    {
      header: 'Title',
      accessorKey: 'title',
      cell: (c) => (
        <span className="flex max-w-96 items-center gap-1.5">
          <span className="truncate font-medium">{c.row.original.title}</span>
          {c.row.original.isDemo ? <Badge>Demo</Badge> : null}
        </span>
      ),
    },
    { header: 'Status', accessorKey: 'status', cell: (c) => <StatusBadge status={c.row.original.status} /> },
    { header: 'Priority', id: 'priority', accessorFn: (r) => r.priorityRank, cell: (c) => <PriorityLabel priority={c.row.original.priority} /> },
    { header: 'Owner', accessorKey: 'owner', cell: (c) => c.row.original.owner ?? <span className="text-ink-3">Unassigned</span> },
    { header: 'Department', accessorKey: 'department', cell: (c) => c.row.original.department ?? '—' },
    { header: 'Investigation', accessorKey: 'investigationCode', cell: (c) => <span className="font-mono text-ink-3">{c.row.original.investigationCode ?? '—'}</span> },
    { header: 'Project', accessorKey: 'projectCode', cell: (c) => <span className="font-mono text-ink-3">{c.row.original.projectCode ?? '—'}</span> },
    { header: 'Start', accessorKey: 'startDate', cell: (c) => date(c.row.original.startDate, 'MMM d') },
    { header: 'Due', id: 'due', accessorFn: (r) => r.dueDate ?? '9999', cell: (c) => <DueDate due={c.row.original.dueDate} overdue={c.row.original.overdue} compact /> },
    { header: 'Progress', accessorKey: 'progress', meta: { align: 'right' }, cell: (c) => `${c.row.original.progress} %` },
    {
      header: 'Effectiveness',
      accessorKey: 'effectiveness',
      cell: (c) => <EffectivenessBadge status={c.row.original.status} effectiveness={c.row.original.effectiveness} />,
    },
    { header: 'Done on', accessorKey: 'completionDate', cell: (c) => (c.row.original.completionDate ? date(c.row.original.completionDate, 'MMM d') : '—') },
    { header: 'Checked on', accessorKey: 'effectivenessDate', cell: (c) => (c.row.original.effectivenessDate ? date(c.row.original.effectivenessDate, 'MMM d') : '—') },
  ];
  return (
    <DataTable
      data={rows}
      columns={columns}
      rowKey={(r) => r.id}
      onRowClick={(r) => onOpen(r.id)}
      maxHeight="calc(100vh - 190px)"
      empty={<EmptyState icon={ListChecks} title="No actions match the filters" />}
    />
  );
}

export function CalendarView({ rows, onOpen }: ViewProps) {
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const today = todayISO();
  const start = startOfWeek(month, { weekStartsOn: weekStartsOn() });
  const end = endOfMonth(month);
  const days: Date[] = [];
  for (let d = start; d <= end || days.length % 7 !== 0; d = addDays(d, 1)) days.push(d);
  const byDay = new Map<string, ActionRow[]>();
  for (const r of rows) if (r.dueDate) byDay.set(r.dueDate, [...(byDay.get(r.dueDate) ?? []), r]);
  const undated = rows.filter((r) => !r.dueDate && r.status !== 'completed' && r.status !== 'cancelled').length;
  return (
    <div className="rounded-xl border border-line bg-surface">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <Button size="icon" variant="ghost" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))}>
          <ChevronLeft size={14} />
        </Button>
        <p className="w-36 text-center text-[13px] font-medium">{format(month, 'MMMM yyyy')}</p>
        <Button size="icon" variant="ghost" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))}>
          <ChevronRight size={14} />
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setMonth(startOfMonth(new Date()))}>
          Today
        </Button>
        <span className="ml-auto text-2xs text-ink-3">Actions are placed on their due date. {undated ? `${undated} open actions have no due date.` : ''}</span>
      </header>
      <div className="grid grid-cols-7 border-b border-line text-2xs text-ink-3">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <div key={d} className="px-2 py-1.5">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const iso = toISODate(d);
          const list = byDay.get(iso) ?? [];
          const inMonth = d.getMonth() === month.getMonth();
          return (
            <div key={iso} className={cn('min-h-28 border-r border-b border-line p-1.5', !inMonth && 'bg-surface-2/60')}>
              <p className={cn('mb-1 text-2xs tabular', iso === today ? 'inline-flex h-5 w-5 items-center justify-center rounded-full bg-ink font-medium text-surface' : inMonth ? 'text-ink-2' : 'text-ink-3')}>
                {d.getDate()}
              </p>
              <div className="space-y-1">
                {list.slice(0, 4).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onOpen(a.id)}
                    title={`${a.code} ${a.title}`}
                    className={cn(
                      'block w-full truncate rounded px-1.5 py-0.5 text-left text-2xs',
                      a.overdue ? 'bg-bad-soft text-bad-ink' : a.status === 'completed' ? 'bg-good-soft text-good-ink line-through' : 'bg-surface-3 text-ink',
                    )}
                  >
                    {a.code} {a.title}
                  </button>
                ))}
                {list.length > 4 ? <p className="px-1 text-2xs text-ink-3">+{list.length - 4} more</p> : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TimelineView({ rows, onOpen }: ViewProps) {
  const today = todayISO();
  const [from, setFrom] = useState(() => shiftISO(today, -21));
  const days = 70;
  const to = shiftISO(from, days - 1);
  const items = rows
    .map((r) => {
      const s = r.startDate ?? r.createdDate;
      const e = r.completionDate ?? r.dueDate ?? s;
      return { r, s: s <= e ? s : e, e: s <= e ? e : s };
    })
    .filter((x) => x.e >= from && x.s <= to)
    .sort((a, b) => a.s.localeCompare(b.s));
  const pos = (iso: string) => Math.max(0, Math.min(1, (daysBetweenInclusive(from, iso) - 1) / days));
  const weeks = Array.from({ length: Math.ceil(days / 7) }, (_, i) => shiftISO(from, i * 7));
  return (
    <div className="rounded-xl border border-line bg-surface">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <Button size="icon" variant="ghost" aria-label="Earlier" onClick={() => setFrom((f) => shiftISO(f, -28))}>
          <ChevronLeft size={14} />
        </Button>
        <p className="text-[13px] font-medium tabular">
          {date(from, 'MMM d')} – {date(to, 'MMM d, yyyy')}
        </p>
        <Button size="icon" variant="ghost" aria-label="Later" onClick={() => setFrom((f) => shiftISO(f, 28))}>
          <ChevronRight size={14} />
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setFrom(shiftISO(today, -21))}>
          Today
        </Button>
        <span className="ml-auto text-2xs text-ink-3">Bars run from start (or creation) to completion (or due date).</span>
      </header>
      <div className="max-h-[calc(100vh-250px)] overflow-y-auto px-4 pb-4">
        <div className="sticky top-0 z-10 grid grid-cols-[16rem_1fr] bg-surface pt-2">
          <span />
          <div className="relative h-6 text-2xs text-ink-3">
            {weeks.map((w) => (
              <span key={w} className="absolute top-1" style={{ left: `${pos(w) * 100}%` }}>
                {date(w, 'MMM d')}
              </span>
            ))}
          </div>
        </div>
        {items.length === 0 ? <EmptyState icon={ListChecks} title="No actions in this window" className="py-8" /> : null}
        {items.map(({ r, s, e }) => (
          <div key={r.id} className="grid grid-cols-[16rem_1fr] items-center border-t border-line py-1.5">
            <button type="button" onClick={() => onOpen(r.id)} className="flex min-w-0 items-center gap-2 pr-3 text-left text-xs hover:underline">
              <span className="shrink-0 font-mono text-2xs whitespace-nowrap text-ink-3">{r.code}</span>
              <span className="truncate">{r.title}</span>
            </button>
            <div className="relative h-6">
              {weeks.map((w) => (
                <span key={w} className="absolute top-0 bottom-0 w-px bg-line" style={{ left: `${pos(w) * 100}%` }} />
              ))}
              {today >= from && today <= to ? <span className="absolute top-0 bottom-0 w-0.5 bg-focus" style={{ left: `${pos(today) * 100}%` }} title="Today" /> : null}
              <button
                type="button"
                onClick={() => onOpen(r.id)}
                title={`${r.code}: ${date(s)} – ${date(e)}, ${STATUS_LABEL[r.status]}`}
                className={cn(
                  'absolute top-1 h-4 min-w-2 rounded-[4px]',
                  r.overdue ? 'bg-bad' : r.status === 'completed' ? 'bg-good' : r.status === 'cancelled' ? 'bg-line-strong' : r.status === 'blocked' ? 'bg-warn' : 'bg-series-1',
                )}
                style={{ left: `${pos(s) * 100}%`, width: `${Math.max(0.8, (pos(e) - pos(s)) * 100 + 100 / days)}%` }}
              >
                {r.progress > 0 && r.status !== 'completed' ? <span className="block h-full rounded-[4px] bg-black/20" style={{ width: `${r.progress}%` }} /> : null}
              </button>
            </div>
          </div>
        ))}
      </div>
      <footer className="flex gap-4 border-t border-line px-4 py-2 text-2xs text-ink-3">
        {[
          ['bg-series-1', 'Open'],
          ['bg-warn', 'Blocked'],
          ['bg-bad', 'Overdue'],
          ['bg-good', 'Completed'],
        ].map(([c, l]) => (
          <span key={l} className="flex items-center gap-1.5">
            <span className={cn('h-2 w-3 rounded-sm', c)} /> {l}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 bg-focus" /> Today
        </span>
      </footer>
    </div>
  );
}

