import { CheckCircle2, CircleAlert, CircleDashed } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { machineColor } from '@/components/charts/chart-tooltip';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Segmented } from '@/components/ui/segmented';
import type { DefectCost } from '@/repositories/workloss.repo';
import type { OverviewData } from '@/services/overview.service';
import { cn } from '@/utils/cn';
import { money, num, pct, pp } from '@/utils/format';
import { PatternBadge } from './kpis';
import { BarChart3 } from 'lucide-react';
import { useFilters } from '@/features/filters/filters-context';
import { useOrderPanel } from '@/features/orders/order-panel';
import { ClassTag } from '@/features/analytics/class-tag';

/** Horizontal magnitude bar used by every ranked list. Negative values render as an empty track. */
function MagnitudeBar({ value, max, color = 'var(--series-neutral-strong)' }: { value: number; max: number; color?: string }) {
  const w = max > 0 ? Math.max(0, value) / max : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(w * 100, value > 0 ? 1.5 : 0)}%`, background: color }} />
    </div>
  );
}

function Row({ children, title, onClick }: { children: ReactNode; title?: string; onClick?: () => void }) {
  if (onClick) {
    return (
      <button type="button" title={title} onClick={onClick} className="grid w-full items-center gap-x-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-2">
        {children}
      </button>
    );
  }
  return (
    <div title={title} className="grid items-center gap-x-3 rounded-md px-2 py-1.5 transition-colors hover:bg-surface-2">
      {children}
    </div>
  );
}

function useDrill() {
  const { filters } = useFilters();
  const panel = useOrderPanel();
  return { filters, panel };
}

export function MachineCard({ data, machineOrder }: { data: OverviewData; machineOrder: Map<number, number> }) {
  const { filters, panel } = useDrill();
  const max = Math.max(0, ...data.byMachine.map((m) => m.net));
  return (
    <Card className="col-span-12 md:col-span-6 xl:col-span-4">
      <CardHeader title="Workloss by machine" description="Net Workloss, rate and unexplained cost in the selected period" />
      <div className="space-y-0.5 px-2 pt-3 pb-3">
        {data.byMachine.length === 0 ? <Empty /> : null}
        {data.byMachine.map((m) => (
          <Row
            key={m.code}
            onClick={filters && m.id !== null ? () => panel.openDrillDown({ title: `${m.name} (${m.code})`, query: { ...filters, machineIds: [m.id!] }, investigation: { title: `${m.name}: Workloss above normal`, machineId: m.id, sourceType: 'program' } }) : undefined}
          >
            <div className="grid grid-cols-[1fr_auto_auto] items-baseline gap-3">
              <p className="min-w-0 break-words text-xs" title={`${m.name} (${m.code})`}>
                <span className="font-medium">{m.name}</span> <span className="text-ink-3">{m.code}</span>
              </p>
              <span className="text-xs font-medium tabular">{money(m.net)}</span>
              <span className="w-14 text-right text-xs text-ink-3 tabular">{pct(m.rate)}</span>
            </div>
            <div className="mt-1.5">
              <MagnitudeBar value={m.net} max={max} color={machineColor(m.id !== null ? (machineOrder.get(m.id) ?? 3) : 3)} />
            </div>
            <Unexplained value={m.unexplained} rate={m.unexplainedRate} />
          </Row>
        ))}
      </div>
    </Card>
  );
}

export function ClassCard({ data }: { data: OverviewData }) {
  const { filters, panel } = useDrill();
  const max = Math.max(0, ...data.byClass.map((c) => c.net));
  return (
    <Card className="col-span-12 md:col-span-6 xl:col-span-4">
      <CardHeader title="Workloss by class" description="Share of positive loss and unexplained cost in the selected period" />
      <div className="space-y-0.5 px-2 pt-3 pb-3">
        {data.byClass.length === 0 ? <Empty /> : null}
        {data.byClass.map((c) => (
          <Row
            key={c.code}
            title={`Class ${c.code}: ${pct(c.rate)} Workloss Rate, ${money(c.unexplained)} unexplained (${pct(c.unexplainedRate)} of base)`}
            onClick={filters && c.id !== null ? () => panel.openDrillDown({ title: `Class ${c.code}`, query: { ...filters, classIds: [c.id!] } }) : undefined}
          >
            <div className="grid grid-cols-[2.5rem_1fr_auto_auto] items-center gap-3">
              <span className="text-xs font-medium">{c.code}</span>
              <MagnitudeBar value={c.net} max={max} />
              <span className="text-xs font-medium tabular">{money(c.net)}</span>
              <span className="w-12 text-right text-2xs text-ink-3 tabular">{pct(c.share, 0)}</span>
            </div>
            <Unexplained value={c.unexplained} rate={c.unexplainedRate} indent />
          </Row>
        ))}
      </div>
    </Card>
  );
}

export function TargetCard({ data }: { data: OverviewData }) {
  const ev = data.mtd.evaluation;
  const target = data.mtd.target;
  if (!target || ev.targetRate === null) {
    return (
      <Card className="col-span-12 md:col-span-6 xl:col-span-4">
        <CardHeader title="Target achievement" description="Month to date" />
        <EmptyState icon={CircleDashed} title="No target in effect">
          Add a plant target in Settings, Performance Targets. Machine, class and program targets fall back to it.
        </EmptyState>
      </Card>
    );
  }
  const actual = ev.actualRate ?? 0;
  const scale = Math.max(ev.targetRate * 2, actual * 1.15, 0.0001);
  const met = ev.met === true;
  const Icon = met ? CheckCircle2 : CircleAlert;
  const st = data.targets.stats;
  return (
    <Card className="col-span-12 md:col-span-6 xl:col-span-4">
      <CardHeader title="Target achievement" description={`Month to date vs ${target.targetName ?? 'plant target'}`} />
      <div className="space-y-4 px-4 pt-4 pb-4">
        <div>
          <div className="flex items-baseline justify-between">
            <span className="text-[22px] font-semibold tracking-tight tabular">{pct(ev.actualRate)}</span>
            <span className={cn('flex items-center gap-1 text-xs font-medium', met ? 'text-good-ink' : 'text-bad-ink')}>
              <Icon size={13} /> {`${pp(Math.abs(ev.gap ?? 0)).replace('+', '')} ${met ? 'below' : 'above'} target`}
            </span>
          </div>
          <div className="relative mt-2.5 h-2 rounded-full bg-surface-3" role="img" aria-label={`Actual ${pct(ev.actualRate)} against target ${pct(ev.targetRate)}`}>
            <div className="h-full rounded-full bg-ink-2" style={{ width: `${Math.min(100, (Math.max(actual, 0) / scale) * 100)}%` }} />
            <div className="absolute -top-1 h-4 w-0.5 rounded-full bg-ink" style={{ left: `${(ev.targetRate / scale) * 100}%` }} />
          </div>
          <div className="mt-1 flex justify-between text-2xs text-ink-3">
            <span>0 %</span>
            <span>Target {pct(ev.targetRate)}</span>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3 border-t border-line pt-3 text-xs">
          <div>
            <p className="text-ink-3">Days on target</p>
            <p className="mt-0.5 text-sm font-medium tabular">
              {num(st.daysOnTarget)} <span className="text-ink-3">of {num(st.evaluatedDays)}</span>
            </p>
            <p className="text-2xs text-ink-3">{st.achievementRate === null ? 'No days to evaluate' : `${pct(st.achievementRate, 0)} achievement`}</p>
          </div>
          <div>
            <p className="text-ink-3">Above target</p>
            <p className="mt-0.5 text-sm font-medium tabular">{num(st.daysAboveTarget)} days</p>
            <p className="text-2xs text-ink-3">{st.currentAboveStreak ? `${num(st.currentAboveStreak)} in a row now` : `Longest run ${num(st.longestAboveStreak)}`}</p>
          </div>
          <div>
            <p className="text-ink-3">Budget used</p>
            <p className="mt-0.5 text-sm font-medium tabular">{data.mtd.amountUsed === null ? '—' : pct(data.mtd.amountUsed, 0)}</p>
            <p className="text-2xs text-ink-3">{target.targetAmount === null ? 'No amount budget' : `${money(data.mtd.totals.netWorkloss)} of ${money(target.targetAmount)}`}</p>
          </div>
        </div>
        <p className="text-2xs text-ink-3">Days without production or a valid rate are not counted. Selected period, {num(data.daily.length)} days.</p>
      </div>
    </Card>
  );
}

export function ActionsCard({ data }: { data: OverviewData }) {
  const a = data.actions;
  const active = a.total - a.cancelled;
  const openOnTime = a.open - a.overdue;
  const parts = [
    { label: 'Completed', value: a.completed, color: 'var(--good)' },
    { label: 'Open, on time', value: openOnTime, color: 'var(--series-neutral)' },
    { label: 'Overdue', value: a.overdue, color: 'var(--bad)' },
  ];
  return (
    <Card className="col-span-12 md:col-span-6 xl:col-span-4">
      <CardHeader title="Action completion rate" description="All countermeasures, cancelled excluded" />
      <div className="space-y-4 px-4 pt-4 pb-4">
        {a.total === 0 ? (
          <EmptyState icon={CircleDashed} title="No actions yet" className="py-4" />
        ) : (
          <>
            <div className="flex items-baseline gap-3">
              <span className="text-[22px] font-semibold tracking-tight tabular">{pct(a.completionRate, 0)}</span>
              <span className="text-xs text-ink-3">
                {num(a.completed)} of {num(active)} completed, {pct(a.onTimeRate, 0)} on time
              </span>
            </div>
            <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" role="img" aria-label="Actions by state">
              {parts.map((p) => (p.value > 0 ? <div key={p.label} style={{ flexGrow: p.value, background: p.color }} /> : null))}
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {parts.map((p) => (
                <div key={p.label}>
                  <p className="flex items-center gap-1.5 text-ink-3">
                    <span className="h-2 w-2 rounded-[2px]" style={{ background: p.color }} />
                    {p.label}
                  </p>
                  <p className="mt-0.5 text-sm font-medium tabular">{num(p.value)}</p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

export function TopProgramsCard({ data }: { data: OverviewData }) {
  const { filters, panel } = useDrill();
  const max = Math.max(0, ...data.topPrograms.map((p) => p.net));
  return (
    <Card className="col-span-12 xl:col-span-6">
      <CardHeader title="Top 5 programs" description="By Net Workloss, with loss pattern across their orders" />
      <div className="px-2 pt-3 pb-3">
        {data.topPrograms.length === 0 ? <Empty /> : null}
        {data.topPrograms.map((p, i) => (
          <Row
            key={p.programId}
            title={`${p.orders} orders, recurrence ${pct(p.recurrenceRate, 0)}, largest PO share ${pct(p.concentration, 0)}`}
            onClick={filters ? () => panel.openDrillDown({ title: `Program: ${p.code}`, query: { ...filters, programIds: [p.programId] }, investigation: { title: `${p.code}: Workloss above normal`, programId: p.programId, sourceType: 'program' } }) : undefined}
          >
            <div className="space-y-1.5">
              <div className="flex items-start gap-2">
                <span className="w-5 shrink-0 text-2xs text-ink-3 tabular">{i + 1}</span>
                <span className="min-w-0 flex-1 whitespace-normal break-words text-xs font-medium" title={p.code}>{p.code}</span>
                <ClassTag classes={p.classes} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pl-7 text-2xs text-ink-3">
                <span>{num(p.orders)} orders · {money(p.unexplained)} unexplained ({pct(p.unexplainedRate, 1)})</span>
                <PatternBadge pattern={p.pattern} share={p.pattern === 'recurrent' ? p.recurrenceRate : p.pattern === 'isolated_high_impact' ? p.concentration : null} />
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 pl-7">
                <MagnitudeBar value={p.net} max={max} />
                <span className="text-right text-xs font-medium tabular">{money(p.net)}</span>
                <span className="text-right text-xs text-ink-3 tabular">{pct(p.rate)}</span>
              </div>
            </div>
          </Row>
        ))}
      </div>
    </Card>
  );
}

export function TopDefectsCard({ data, machineOrder }: { data: OverviewData; machineOrder: Map<number, number> }) {
  const { filters, panel } = useDrill();
  const [scope, setScope] = useState<string>('all');
  const options = [{ value: 'all', label: 'All' }, ...data.flame.machines.map((m) => ({ value: String(m.id), label: m.name }))];
  const list: DefectCost[] = scope === 'all' ? data.topDefects.all : (data.topDefects.byMachine[Number(scope)] ?? []);
  const max = Math.max(0, ...list.map((d) => d.cost));
  const color = scope === 'all' ? 'var(--series-neutral-strong)' : machineColor(machineOrder.get(Number(scope)) ?? 0);
  return (
    <Card className="col-span-12 xl:col-span-6">
      <CardHeader
        title="Top 5 defects"
        description="By defect cost of the ranked defect categories (Process-related by default)"
        actions={<Segmented label="Defect scope" value={scope} options={options} onChange={setScope} />}
      />
      <div className="px-2 pt-3 pb-3">
        {list.length === 0 ? <Empty /> : null}
        {list.map((d, i) => (
          <Row
            key={d.defectId}
            title={`${num(d.orders)} orders affected`}
            onClick={filters ? () => panel.openDrillDown({ title: `Defect: ${d.name}`, query: { ...filters, defectIds: [d.defectId], machineIds: scope === 'all' ? filters.machineIds : [Number(scope)] }, investigation: { title: `${d.name} loss`, defectId: d.defectId, sourceType: 'defect' } }) : undefined}
          >
            <div className="grid grid-cols-[1.25rem_minmax(0,1fr)_7rem_4.5rem_5rem] items-center gap-3">
              <span className="text-2xs text-ink-3 tabular">{i + 1}</span>
              <div className="min-w-0">
                <p className="break-words text-xs font-medium" title={d.name}>{d.name}</p>
                <p className="truncate text-2xs text-ink-3">{num(d.orders)} orders</p>
              </div>
              <MagnitudeBar value={d.cost} max={max} color={color} />
              <span className="text-right text-xs font-medium tabular">{money(d.cost)}</span>
              <span className="text-right text-xs text-ink-3 tabular">{num(d.quantity, 1)} yd</span>
            </div>
          </Row>
        ))}
      </div>
    </Card>
  );
}

/** Unexplained cost (loss without a defect record) and its share of the Workloss base. */
function Unexplained({ value, rate, indent = false }: { value: number; rate: number | null; indent?: boolean }) {
  return (
    <p className={cn('mt-1 text-2xs text-ink-3 tabular', indent && 'pl-[3.25rem]')}>
      Unexplained {money(value)}, {pct(rate, 1)} of base
    </p>
  );
}

function Empty() {
  return <EmptyState icon={BarChart3} title="No data for the current filters" className="py-6" />;
}
