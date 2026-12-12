import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { useState } from 'react';
import { useSettings } from '@/app/queries';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { useOpenAttention, useAttention } from '@/features/attention/use-attention';
import { ClassTag } from '@/features/analytics/class-tag';
import { StatusBadge } from '@/features/improvement/badges';
import { useImprovementPanel } from '@/features/improvement/improvement-panel';
import { useOrderPanel } from '@/features/orders/order-panel';
import { PerformanceTable } from '@/features/performance/table';
import { usePerformance } from '@/features/performance/use-performance';
import { useDailyDetails } from '@/features/performance/daily-details';
import { HealthBadge, ProgressMeter } from '@/features/projects/badges';
import { listActions } from '@/repositories/actions.repo';
import { listInvestigations } from '@/repositories/investigations.repo';
import { listProjects, listSavingsEntries } from '@/repositories/projects.repo';
import { pareto, type ParetoDimension } from '@/services/analytics.service';
import { ATTENTION_KINDS, ATTENTION_LABEL, type AttentionKind } from '@/services/attention.service';
import { savingsByMonth, savingsTotals } from '@/services/calc/engine';
import type { GlobalFilters } from '@/types/filters';
import { cn } from '@/utils/cn';
import { fiscalYearStart, monthOf, shiftISO, todayISO } from '@/utils/dates';
import { date, money, num, pct } from '@/utils/format';

const ListRow = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <li>
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-xs hover:bg-surface-2">
      {children}
    </button>
  </li>
);

// Needs Attention ---------------------------------------------------------------------------------

export function NeedsAttentionCard({ filters, className }: { filters: GlobalFilters; className?: string }) {
  const q = useAttention(filters);
  const open = useOpenAttention();
  const [kind, setKind] = useState<AttentionKind | 'all'>('all');
  const data = q.data;
  const items = (data?.items ?? []).filter((i) => kind === 'all' || i.kind === kind);
  const total = data?.items.length ?? 0;
  return (
    <Card className={cn('flex flex-col', className)} id="needs-attention">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            Needs Attention {data ? <Badge tone={total ? 'accent' : 'neutral'}>{num(total)}</Badge> : null}
          </span>
        }
        description="Actionable items for the selected period and open work"
      />
      {!data ? (
        <div className="space-y-2 p-4">
          <Skeleton className="h-8" />
          <Skeleton className="h-40" />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1 px-4 pt-3">
            {(['all', ...ATTENTION_KINDS.filter((k) => data.counts[k] > 0)] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={cn(
                  'h-6 rounded-(--r-button) border px-2 text-2xs font-medium',
                  kind === k ? 'border-ink bg-ink text-surface' : 'border-line text-ink-2 hover:border-line-strong',
                )}
              >
                {k === 'all' ? 'All' : ATTENTION_LABEL[k]} <span className="tabular opacity-70">{k === 'all' ? total : data.counts[k]}</span>
              </button>
            ))}
          </div>
          <ul className="mt-2 max-h-[340px] flex-1 divide-y divide-line overflow-y-auto">
            {items.map((i) => (
              <ListRow key={i.key} onClick={() => open(i.link)}>
                <span
                  className={cn('h-2 w-2 shrink-0 rounded-full', i.severity === 'high' ? 'bg-bad' : i.severity === 'medium' ? 'bg-warn' : 'bg-series-neutral')}
                  aria-label={`${i.severity} priority`}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    {i.code ? <span className="label-meta shrink-0">{i.code}</span> : null}
                    <span className="truncate font-medium">{i.title}</span>
                  </span>
                  <span className="block truncate text-2xs text-ink-3">{i.meta}</span>
                </span>
                <span className="hidden shrink-0 text-2xs text-ink-3 md:inline">{ATTENTION_LABEL[i.kind]}</span>
              </ListRow>
            ))}
            {items.length === 0 ? (
              <li className="px-4 py-8 text-center text-xs text-ink-3">
                <CheckCircle2 size={16} className="mx-auto mb-1 text-good" /> Nothing needs attention right now.
              </li>
            ) : null}
          </ul>
          {data.notEvaluated.length ? (
            <p className="flex items-start gap-1.5 border-t border-line px-4 py-2 text-2xs text-ink-3">
              <Info size={12} className="mt-px shrink-0" /> {data.notEvaluated.map((n) => `${ATTENTION_LABEL[n.kind]}: ${n.reason}`).join(' ')}
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}

// Pareto with micro bars ----------------------------------------------------------------------------

export function ParetoCard({ filters, dim, className }: { filters: GlobalFilters; dim: Extract<ParetoDimension, 'program' | 'defect'>; className?: string }) {
  const settings = useSettings();
  const cfg = settings.data?.calcConfig;
  const panel = useOrderPanel();
  const q = useQuery({
    queryKey: ['widget-pareto', dim, filters, cfg],
    enabled: Boolean(cfg),
    placeholderData: (p) => p,
    // Programs are ranked per Workloss class: a program run in two classes is two rows and they never mix.
    queryFn: async () => (await pareto(await getDb(), filters, cfg!, dim === 'program' ? 'program_class' : 'defect', dim === 'defect')).slice(0, 8),
  });
  const items = q.data ?? [];
  const max = Math.max(1, ...items.map((i) => Math.max(0, i.value)));
  const isProgram = dim === 'program';
  const grid = isProgram ? 'grid-cols-[1.1rem_minmax(0,1fr)_minmax(3rem,30%)_4.75rem_3.5rem_3.25rem]' : 'grid-cols-[1.1rem_minmax(0,1fr)_minmax(3rem,34%)_4.75rem_3.25rem]';
  const open = (it: (typeof items)[number]) => {
    if (it.id === null || it.code === 'UNEXPLAINED') return;
    panel.openDrillDown({
      title: isProgram ? `Program: ${it.label}${it.classes.length ? ` · Class ${it.classes[0]}` : ''}` : `Defect: ${it.label}`,
      query: isProgram ? { ...filters, programIds: [it.id], ...(it.classId != null ? { classIds: [it.classId] } : {}) } : { ...filters, defectIds: [it.id] },
    });
  };
  return (
    <Card className={className}>
      <CardHeader
        title={isProgram ? 'Program Pareto' : 'Defect Pareto'}
        description={isProgram ? 'Largest Net Workloss by program and class. Cumulative: share of the positive loss covered so far.' : 'Largest defect cost, unexplained included. Cumulative: share of the defect cost covered so far.'}
      />
      {items.length ? (
        <div className={cn('mt-2 grid gap-x-3 px-4 pb-1 text-2xs text-ink-3', grid)}>
          <span />
          <span>{isProgram ? 'Program · class' : 'Defect'}</span>
          <span />
          <span className="text-right">{isProgram ? 'Net WL' : 'Cost'}</span>
          {isProgram ? <span className="text-right">WL %</span> : null}
          <span className="text-right">Cumul.</span>
        </div>
      ) : null}
      <ul className="px-2 pb-3">
        {items.map((it, i) => (
          <li key={`${it.id}-${it.classId ?? ''}-${it.code}`}>
            <button
              type="button"
              onClick={() => open(it)}
              disabled={it.id === null || it.code === 'UNEXPLAINED'}
              title={it.unexplainedRate !== null ? `Unexplained ${money(it.unexplained)} (${pct(it.unexplainedRate, 1)} of base), ${num(it.orders)} orders` : `${num(it.orders)} orders`}
              className={cn('grid w-full items-center gap-x-3 rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-2 disabled:cursor-default disabled:hover:bg-transparent', grid)}
            >
              <span className="text-2xs text-ink-3 tabular">{i + 1}</span>
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 truncate font-medium" title={it.label}>{it.label}</span>
                {isProgram ? <ClassTag classes={it.classes} /> : null}
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-surface-3">
                <span className={cn('wms-horizontal-bar block h-full rounded-full', it.cumulative <= 0.8 || i === 0 ? 'bg-series-1' : 'bg-[var(--series-neutral)]')} style={{ width: `${(Math.max(0, it.value) / max) * 100}%` }} />
              </span>
              <span className="text-right font-medium tabular">{money(it.value)}</span>
              {isProgram ? <span className="text-right text-ink-2 tabular">{pct(it.rate)}</span> : null}
              <span className="text-right text-ink-3 tabular">{pct(it.cumulative, 0)}</span>
            </button>
          </li>
        ))}
        {q.data && items.length === 0 ? <li className="py-6 text-center text-xs text-ink-3">No loss in the period.</li> : null}
      </ul>
    </Card>
  );
}

// Investigations and actions -----------------------------------------------------------------------

export function OpenInvestigationsCard({ className }: { className?: string }) {
  const panel = useImprovementPanel();
  const q = useQuery({ queryKey: ['investigations', 'widget-open'], queryFn: async () => listInvestigations(await getDb(), { openOnly: true }) });
  const rows = q.data ?? [];
  return (
    <Card className={className}>
      <CardHeader title="Open Investigations" description={`${num(rows.length)} not closed`} />
      <ul className="mt-2 max-h-[300px] divide-y divide-line overflow-y-auto pb-1">
        {rows.slice(0, 30).map((i) => (
          <ListRow key={i.id} onClick={() => panel.openInvestigation(i.id)}>
            <span className="label-meta shrink-0">{i.code}</span>
            <span className="min-w-0 flex-1 truncate">{i.title}</span>
            <span className="shrink-0 text-2xs text-ink-3 tabular">{i.dueDate ? date(i.dueDate, 'MMM d') : 'No due date'}</span>
          </ListRow>
        ))}
        {q.data && rows.length === 0 ? <li className="py-6 text-center text-xs text-ink-3">No open investigations.</li> : null}
      </ul>
    </Card>
  );
}

export function ActionsListCard({ mode, className }: { mode: 'upcoming' | 'overdue'; className?: string }) {
  const panel = useImprovementPanel();
  const today = todayISO();
  const q = useQuery({ queryKey: ['actions', 'widget', mode], queryFn: async () => listActions(await getDb(), { overdueOnly: mode === 'overdue' }) });
  const horizon = shiftISO(today, 14);
  const rows = (q.data ?? [])
    .filter((a) => (mode === 'overdue' ? a.overdue : !a.overdue && a.dueDate && a.dueDate <= horizon && a.status !== 'completed' && a.status !== 'cancelled'))
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
  return (
    <Card className={className}>
      <CardHeader
        title={mode === 'overdue' ? 'Overdue Actions' : 'Upcoming Actions'}
        description={mode === 'overdue' ? 'Past due date and not closed' : 'Due in the next 14 days'}
        actions={mode === 'overdue' && rows.length ? <Badge tone="bad">{num(rows.length)}</Badge> : null}
      />
      <ul className="mt-2 max-h-[300px] divide-y divide-line overflow-y-auto pb-1">
        {rows.slice(0, 30).map((a) => (
          <ListRow key={a.id} onClick={() => panel.openAction(a.id)}>
            <span className="label-meta shrink-0">{a.code}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{a.title}</span>
              <span className="block truncate text-2xs text-ink-3">{a.owner ?? 'No owner'}</span>
            </span>
            <span className={cn('shrink-0 text-2xs tabular', mode === 'overdue' ? 'font-medium text-bad-ink' : 'text-ink-3')}>{a.dueDate ? date(a.dueDate, 'MMM d') : ''}</span>
            <StatusBadge status={a.status} />
          </ListRow>
        ))}
        {q.data && rows.length === 0 ? (
          <li className="py-6 text-center text-xs text-ink-3">{mode === 'overdue' ? 'Nothing is overdue.' : 'Nothing due in the next 14 days.'}</li>
        ) : null}
      </ul>
    </Card>
  );
}

// Projects and savings -----------------------------------------------------------------------------

export function ProjectProgressCard({ className }: { className?: string }) {
  const panel = useImprovementPanel();
  const q = useQuery({ queryKey: ['projects', 'widget'], queryFn: async () => listProjects(await getDb()) });
  const rows = (q.data ?? []).filter((p) => ['idea', 'planned', 'in_progress', 'on_hold'].includes(p.status));
  return (
    <Card className={className}>
      <CardHeader title="Project Progress" description="Active projects: reported progress and the schedule tick" />
      <ul className="mt-2 divide-y divide-line pb-1">
        {rows.map((p) => (
          <ListRow key={p.id} onClick={() => panel.openProject(p.id)}>
            <span className="label-meta w-16 shrink-0">{p.code}</span>
            <span className="min-w-0 flex-1 truncate" title={p.name}>{p.name}</span>
            <span>
              <HealthBadge health={p.health} />
            </span>
            <ProgressMeter progress={p.progress} expected={p.health === 'on_track' || p.health === 'at_risk' || p.health === 'late' ? p.expectedProgress : null} className="w-24" />
            <span className="w-9 text-right tabular">{p.progress} %</span>
          </ListRow>
        ))}
        {q.data && rows.length === 0 ? <li className="py-6 text-center text-xs text-ink-3">No active projects.</li> : null}
      </ul>
    </Card>
  );
}

export function SavingsCard({ className }: { className?: string }) {
  const settings = useSettings();
  const q = useQuery({ queryKey: ['savings', 'all'], queryFn: async () => listSavingsEntries(await getDb()) });
  const fy = fiscalYearStart(todayISO(), settings.data?.fiscalYearStartMonth ?? 1);
  const entries = (q.data ?? []).filter((e) => e.period >= monthOf(fy));
  const t = savingsTotals(entries);
  const months = savingsByMonth(entries);
  const max = Math.max(1, ...months.map((m) => m.verified + m.estimatedOpen));
  return (
    <Card className={className}>
      <CardHeader title="Savings Tracker" description={`Fiscal year from ${date(fy, 'MMM yyyy')}, each project and month counted once`} />
      <div className="grid grid-cols-3 gap-3 px-4 pt-3">
        {(
          [
            ['Verified', t.verified],
            ['Estimated, open', t.estimatedOpen],
            ['Counted', t.combined],
          ] as const
        ).map(([l, v]) => (
          <div key={l}>
            <p className="label-meta">{l}</p>
            <p className="text-lg font-semibold tracking-tight tabular">{money(v)}</p>
          </div>
        ))}
      </div>
      <div className="flex h-20 items-end gap-1.5 px-4 pt-3 pb-1" role="img" aria-label="Savings by month, verified and estimated">
        {months.map((m) => (
          <div key={m.period} className="flex flex-1 flex-col justify-end gap-[2px]" title={`${date(`${m.period}-01`, 'MMM yyyy')}: ${money(m.verified)} verified, ${money(m.estimatedOpen)} estimated`}>
            <span className="rounded-t-[3px] bg-series-2" style={{ height: `${(m.estimatedOpen / max) * 100}%` }} />
            <span className={cn('bg-series-1', m.estimatedOpen ? '' : 'rounded-t-[3px]')} style={{ height: `${(m.verified / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <p className="flex gap-3 px-4 pb-3 text-2xs text-ink-3">
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-[2px] bg-series-1" /> Verified
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-[2px] bg-series-2" /> Estimated, not verified
        </span>
      </p>
    </Card>
  );
}

// Daily summary table ------------------------------------------------------------------------------

export function DailyTableCard({ filters, className }: { filters: GlobalFilters; className?: string }) {
  const q = usePerformance(filters);
  const openDay = useDailyDetails();
  return (
    <Card className={className}>
      <CardHeader title="Daily Summary Table" description="Columns of the Cognos 28-day summary for the selected period" />
      <div className="px-4 pt-3 pb-4">{q.data ? <PerformanceTable data={q.data} onDay={openDay} /> : <Skeleton className="h-64" />}</div>
    </Card>
  );
}

export function WidgetError({ title }: { title: string }) {
  return (
    <Card>
      <EmptyState icon={AlertTriangle} title={`${title} could not be shown`} />
    </Card>
  );
}
