import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartControls, chartKind, chartSeries, useChartPreferences } from '@/components/charts/chart-preferences';
import { useSettings } from '@/app/queries';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { amountPaint, axisScale, DIVERGING_FILLS, DIVERGING_LEGEND, NEUTRAL_PAINT, rateVsTargetPaint } from '@/components/charts/scales';
import { Card, CardHeader } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Delta } from '@/components/ui/delta';
import { EmptyState } from '@/components/ui/empty-state';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { useOrderPanel } from '@/features/orders/order-panel';
import { ClassTag } from './class-tag';
import { ConcentrationChart } from './concentration';
import { PatternBadge } from '@/features/overview/kpis';
import { evaluateRate, resolveTarget } from '@/services/targets.service';
import { EvaluationDot } from '@/features/performance/daily-details';
import { useTargets } from '@/features/targets/use-targets';
import { comparePeriods, heatmap, pareto, recurrence, type ParetoDimension, type PeriodComparison, type ProgramRecurrence } from '@/services/analytics.service';
import type { WorklossMeasures } from '@/services/calc/engine';
import type { GlobalFilters } from '@/types/filters';
import { cn } from '@/utils/cn';
import { shiftISO, weekStartISO } from '@/utils/dates';
import { date, money, num, pct, pp, shortDate, signedPct } from '@/utils/format';
import { BarChart3 } from 'lucide-react';
import { DefectScopeFilter, scopeLabel, useDefectScope } from '@/features/filters/DefectScope';
import { usePageSession } from '@/hooks/use-page-session';
import { AnalyticsParetoSwitch } from './AnalyticsChartSwitch';
import type { AnalyticsChartEngine } from './analytics-chart-model';

function useCfg() {
  return useSettings().data?.calcConfig;
}

function Loading() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-8" />
      ))}
    </div>
  );
}

type ShownDimension = Exclude<ParetoDimension, 'program_class'>;
const DIMS: { value: ShownDimension; label: string }[] = [
  { value: 'program', label: 'Program' },
  { value: 'defect', label: 'Defect' },
  { value: 'machine', label: 'Machine' },
  { value: 'class', label: 'Class' },
  { value: 'subprogram', label: 'Subprogram' },
];

export function ParetoSection({ filters,engine='classic' }: { filters: GlobalFilters;engine?:AnalyticsChartEngine }) {
  const base = useCfg();
  const defectScope = useDefectScope(base);
  const panel = useOrderPanel();
  const [dim, setDim] = usePageSession<ShownDimension>('analytics.pareto.dim', 'program');
  // Defects follow the category filter of the defect views; other dimensions use the rules unchanged.
  const cfg = dim === 'defect' ? defectScope.scoped : base;
  const targets = useTargets();
  /** Period rate against the target in effect on the period end: own target when one exists, else the plant target. */
  const evaluation = (x: { id: number | null; rate: number | null }) => {
    const scope = (dim === 'program' || dim === 'machine' || dim === 'class') && x.id !== null ? { type: dim, id: x.id } : null;
    return evaluateRate(x.rate, resolveTarget(targets.data ?? [], filters.to, scope)?.target.targetRate ?? null);
  };
  const q = useQuery({
    queryKey: ['pareto', filters, dim, cfg],
    enabled: Boolean(cfg),
    placeholderData: (p) => p,
    // Programs are listed per Workloss class: a program run in two classes is two rows, never a mix.
    queryFn: async () => pareto(await getDb(), filters, cfg!, dim === 'program' ? 'program_class' : dim),
  });
  const items = q.data ?? [];
  const top = items.slice(0, 25);
  const max = Math.max(0, ...top.map((x) => x.value));
  const cut = top.findIndex((x) => x.cumulative >= 0.8);
  const vitalAll = items.findIndex((x) => x.cumulative >= 0.8) + 1;
  const vital = cut === -1 ? top.length : cut + 1;

  const isDefect = dim === 'defect';
  const grid = isDefect
    ? 'grid-cols-[1.25rem_minmax(0,3fr)_minmax(0,1fr)_5rem_3rem_4rem_4rem_3rem]'
    : 'grid-cols-[1.25rem_minmax(0,4fr)_minmax(0,1fr)_5rem_3rem_4rem_3.5rem_4.5rem_3.5rem_3rem]';

  const drill = (x: (typeof items)[number]) => {
    if (x.id === null && dim !== 'class') return;
    const base = { ...filters };
    const key = { program: 'programIds', machine: 'machineIds', class: 'classIds' } as const;
    const query =
      dim === 'defect' ? { ...base, defectIds: [x.id!] } : dim === 'subprogram' ? { ...base, subprogramIds: [x.id!] } : { ...base, [key[dim]]: x.id === null ? [] : [x.id], ...(dim === 'program' && x.classId != null ? { classIds: [x.classId] } : {}) };
    panel.openDrillDown({
      title: `${DIMS.find((d) => d.value === dim)?.label}: ${x.label}${dim === 'program' && x.classes.length ? ` · Class ${x.classes[0]}` : ''}`,
      subtitle: `${shortDate(filters.from)} – ${shortDate(filters.to)}`,
      query,
      investigation: {
        title: dim === 'defect' ? `${x.code} loss` : `${x.code}: Workloss above normal`,
        programId: dim === 'program' ? x.id : null,
        machineId: dim === 'machine' ? x.id : null,
        defectId: dim === 'defect' ? x.id : null,
        subprogramId: dim === 'subprogram' ? x.id : null,
        sourceType: dim === 'defect' ? 'defect' : 'program',
      },
    });
  };

  return (
    <Card>
      <CardHeader
        title="Pareto of loss"
        description={
          dim === 'defect'
            ? `Defect cost of ${scopeLabel(defectScope.categories).toLowerCase()} defects${defectScope.categories.includes('unexplained') ? ' and the unexplained cost' : ''}. Click a row to see its orders.`
            : 'Net Workloss by group. Click a row to see its orders.'
        }
        actions={
          <>
            {dim === 'defect' ? <DefectScopeFilter filters={filters} className="mr-2" /> : null}
            <Segmented label="Pareto dimension" value={dim} options={DIMS} onChange={setDim} />
          </>
        }
      />
      {!q.isPlaceholderData&&items.length>0&&<AnalyticsParetoSwitch engine={engine} items={items} amountLabel={isDefect?'Defect cost':'Positive Net Workloss'}/>}
      <div className="px-2 pt-3 pb-3">
        {q.isLoading ? <Loading /> : null}
        {!q.isLoading && !items.length ? <EmptyState icon={BarChart3} title="No loss in the selected filters" /> : null}
        {top.length ? (
          <div className={cn('grid gap-x-2 px-2 pb-1.5 text-2xs text-ink-3', grid)}>
            <span />
            <span>{DIMS.find((d) => d.value === dim)?.label}</span>
            <span />
            <span className="text-right">{isDefect ? 'Cost' : 'Net WL'}</span>
            <span className="text-right">Share</span>
            <span className="text-right">Cumulative</span>
            <span className="text-right">{isDefect ? 'Qty' : 'Rate'}</span>
            {isDefect ? null : (
              <>
                <span className="text-right" title="Unexplained cost: loss without a defect record">
                  Unexpl. $
                </span>
                <span className="text-right" title="Unexplained cost ÷ Workloss base">
                  Unexpl. %
                </span>
              </>
            )}
            <span className="text-right">Orders</span>
          </div>
        ) : null}
        {top.map((x, i) => (
          <div key={`${x.code}-${x.classId ?? ''}-${i}`}>
            <button
              type="button"
              onClick={() => drill(x)}
              disabled={x.code === 'UNEXPLAINED'}
              className={cn('grid w-full items-center gap-x-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-2 disabled:cursor-default disabled:hover:bg-transparent', grid)}
            >
              <span className="text-2xs text-ink-3 tabular">{i + 1}</span>
              <span className="flex min-w-0 flex-wrap items-center gap-1.5" title={x.label}>
                <span className="min-w-0 whitespace-normal break-words font-medium">{x.label}</span>
                <ClassTag classes={x.classes} />
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-surface-3">
                <span className={cn('block h-full rounded-full', i < vital ? 'bg-series-1' : 'bg-[var(--series-neutral)]')} style={{ width: `${max > 0 ? (Math.max(0, x.value) / max) * 100 : 0}%` }} />
              </span>
              <span className="text-right font-medium tabular">{money(x.value)}</span>
              <span className="text-right text-ink-3 tabular">{pct(x.share, 1)}</span>
              <span className="text-right tabular">{pct(x.cumulative, 0)}</span>
              <span className="flex items-center justify-end gap-1.5 text-ink-3 tabular">
                {isDefect ? num(x.quantity ?? 0, 0) : (
                  <>
                    <EvaluationDot ev={evaluation(x)} />
                    {pct(x.rate)}
                  </>
                )}
              </span>
              {isDefect ? null : (
                <>
                  <span className="text-right text-ink-3 tabular">{money(x.unexplained)}</span>
                  <span className="text-right text-ink-3 tabular">{pct(x.unexplainedRate, 1)}</span>
                </>
              )}
              <span className="text-right text-ink-3 tabular">{x.orders ? num(x.orders) : '—'}</span>
            </button>
            {i === cut ? (
              <div className="mx-2 my-1 flex items-center gap-2 text-2xs text-ink-3">
                <span className="h-px flex-1 bg-line-strong" />
                {vital} of {items.length} groups make up 80 % of the loss
                <span className="h-px flex-1 bg-line-strong" />
              </div>
            ) : null}
          </div>
        ))}
        {items.length > top.length ? (
          <p className="px-2 pt-2 text-2xs text-ink-3">
            {items.length - top.length} smaller groups not shown.{cut === -1 && vitalAll > 0 ? ` 80 % of the loss is spread over ${vitalAll} of ${items.length} groups.` : ''}
          </p>
        ) : null}
      </div>
    </Card>
  );
}

const WINDOWS = [
  { value: '7', label: '7 days' },
  { value: '14', label: '14 days' },
  { value: '28', label: '28 days' },
  { value: '90', label: '90 days' },
];

export function TrendsSection({ filters }: { filters: GlobalFilters }) {
  const cfg = useCfg();
  const panel = useOrderPanel();
  const chart = useChartPreferences('analytics.period-comparison');
  const [win, setWin] = useState('28');
  const [measure, setMeasure] = useState<'rate' | 'net'>('rate');
  const q = useQuery({
    queryKey: ['compare', filters, win, cfg],
    enabled: Boolean(cfg),
    placeholderData: (p) => p,
    queryFn: async () => comparePeriods(await getDb(), filters, cfg!, filters.to, Number(win)),
  });
  const c = q.data;
  const yScale = c ? axisScale(c.series.flatMap((p) => (measure === 'rate' ? [p.current, p.previous] : [p.currentNet, p.previousNet]))) : null;
  type P = PeriodComparison['series'][number];
  const tooltip = (props: RechartsTooltipProps<P>) => {
    const p = props.payload?.[0]?.payload;
    if (!props.active || !p) return null;
    const fmt = (v: number | null) => (measure === 'rate' ? pct(v) : money(v));
    return (
      <ChartTooltipCard
        title={`Day ${p.day}`}
        rows={[
          { label: `Current, ${shortDate(p.currentDate)}`, value: fmt(measure === 'rate' ? p.current : p.currentNet), color: 'var(--series-1)' },
          { label: `Previous, ${shortDate(p.previousDate)}`, value: fmt(measure === 'rate' ? p.previous : p.previousNet), color: 'var(--series-neutral-strong)' },
        ]}
      />
    );
  };
  return (
    <div className="grid grid-cols-12 gap-(--gap)">
      <Card className="col-span-12">
        <CardHeader
          title="Period comparison"
          description={c ? `${shortDate(c.current.from)} – ${shortDate(c.current.to)} against ${shortDate(c.previous.from)} – ${shortDate(c.previous.to)}; machine, program and class filters apply` : 'Loading…'}
          actions={
            <>
              <Segmented label="Measure" value={measure} options={[{ value: 'rate', label: 'Rate' }, { value: 'net', label: 'Amount' }]} onChange={setMeasure} />
              <Segmented label="Window" value={win} options={WINDOWS} onChange={setWin} />
            </>
          }
        />
        {!c ? (
          <div className="p-4">
            <Loading />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 px-4 pt-4 md:grid-cols-4">
              <div>
                <p className="text-2xs text-ink-3">Net Workloss</p>
                <p className="text-lg font-semibold tabular">{money(c.current.m.netWorkloss)}</p>
                <Delta value={c.change.net} text={`${signedPct(c.change.net)} vs ${money(c.previous.m.netWorkloss)}`} />
              </div>
              <div>
                <p className="text-2xs text-ink-3">Workloss Rate</p>
                <p className="text-lg font-semibold tabular">{pct(c.current.m.rate)}</p>
                <Delta value={c.change.rate} text={`${pp(c.change.rate)} vs ${pct(c.previous.m.rate)}`} />
              </div>
              <div>
                <p className="text-2xs text-ink-3">Orders</p>
                <p className="text-lg font-semibold tabular">{num(c.current.orders)}</p>
                <Delta value={c.change.orders} lowerIsBetter={false} text={`${signedPct(c.change.orders)} vs ${num(c.previous.orders)}`} />
              </div>
              <div>
                <p className="text-2xs text-ink-3">Finished goods cost</p>
                <p className="text-lg font-semibold tabular">{money(c.current.m.finishedGoodsCost, { compact: true })}</p>
                <p className="text-xs text-ink-3">previous {money(c.previous.m.finishedGoodsCost, { compact: true })}</p>
              </div>
            </div>
            <div className="flex gap-4 px-4 pt-4 text-2xs text-ink-3">
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-4 rounded bg-series-1" /> Current window
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-4 rounded border-t border-dashed border-[var(--series-neutral-strong)]" /> Previous window
              </span>
            </div>
            <ChartControls state={chart} autoLabel="Line" />
            <div className="h-[240px] px-2 pt-2 pb-2">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={c.series} margin={{ top: chart.prefs.labels ? 24 : 8, right: 12, left: 4, bottom: 0 }}>
                  {chart.prefs.grid ? <CartesianGrid vertical={false} stroke={gridStroke} /> : null}
                  <XAxis dataKey="day" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(d: number) => `Day ${d}`} minTickGap={24} />
                  <YAxis domain={yScale?.domain} ticks={yScale?.ticks} interval={0} tick={axisTick} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => (measure === 'rate' ? pct(v, 1) : money(v, { compact: true }))} />
                  <Tooltip content={tooltip} cursor={{ stroke: 'var(--line-strong)' }} />
                  {chartSeries({ kind: chartKind(chart.prefs, 'line'), dataKey: measure === 'rate' ? 'previous' : 'previousNet', color: 'var(--series-neutral-strong)', dashed: true, labels: chart.prefs.labels, formatter: (v) => measure === 'rate' ? pct(v, 1) : money(v, { compact: true }) })}
                  {chartSeries({ kind: chartKind(chart.prefs, 'line'), dataKey: measure === 'rate' ? 'current' : 'currentNet', labels: chart.prefs.labels, formatter: (v) => measure === 'rate' ? pct(v, 1) : money(v, { compact: true }) })}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </Card>
      <Card className="col-span-12">
        <CardHeader title="Largest changes by program" description="Net Workloss before and now, the change, the current rate and the current unexplained share" />
        <div className="px-2 pt-2 pb-3">
          {(c?.movers ?? []).map((m) => (
            <button
              key={m.code}
              type="button"
              disabled={m.programId === null}
              onClick={() =>
                c &&
                m.programId !== null &&
                panel.openDrillDown({
                  title: `Program: ${m.code}`,
                  subtitle: `${shortDate(c.current.from)} – ${shortDate(c.current.to)}`,
                  query: { ...filters, from: c.current.from, to: c.current.to, programIds: [m.programId] },
                  investigation: { title: `${m.code}: Workloss increase`, programId: m.programId, sourceType: 'program' },
                })
              }
              className="grid w-full grid-cols-[minmax(0,1fr)_7rem_7rem_9rem_5rem_6rem] items-center gap-3 rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-2 disabled:hover:bg-transparent"
            >
              <span className="min-w-0 break-words font-medium" title={m.code}>{m.code}</span>
              <span className="text-right text-ink-3 tabular">{money(m.previous)}</span>
              <span className="text-right tabular">{money(m.current)}</span>
              <span className="flex justify-end">
                <Delta value={m.delta} text={`${m.delta > 0 ? '+' : '−'}${money(Math.abs(m.delta))}`} />
              </span>
              <span className="text-right text-ink-3 tabular">{pct(m.currentRate)}</span>
              <span className="text-right text-ink-3 tabular" title="Unexplained cost ÷ Workloss base, current window">
                {pct(m.currentUnexplainedRate, 1)} unexpl.
              </span>
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}

const HEAT_MODES = [
  { value: 'machine_day', label: 'Machine × day' },
  { value: 'program_week', label: 'Program × week' },
] as const;

/**
 * Heatmap that always fits the card: cells shrink with the number of days instead of scrolling. Rate cells use the
 * diverging scale against the target in effect for that machine or program (blue at or below, red above).
 */
export function HeatmapSection({ filters }: { filters: GlobalFilters }) {
  const base = useCfg();
  const defectScope = useDefectScope(base);
  const panel = useOrderPanel();
  const targets = useTargets();
  const [mode, setMode] = usePageSession<'machine_day' | 'program_week'>('analytics.heatmap.mode', 'machine_day');
  const [measure, setMeasure] = useState<'rate' | 'net' | 'defect'>('defect');
  const cfg = measure === 'defect' ? defectScope.scoped : base;
  const q = useQuery({
    queryKey: ['heatmap', filters, mode, cfg, measure==='defect'],
    enabled: Boolean(cfg),
    queryFn: async () => heatmap(await getDb(), filters, cfg!, mode, 15, measure==='defect'?'defect':'official'),
  });
  const h = q.data;
  const cols = h?.cols ?? [];
  const maxNet = useMemo(() => h ? Math.max(0,...(measure==='defect'?[...h.defectCosts.values()]:[...h.cells.values()].map(m=>m.netWorkloss))) : 0,[h,measure]);
  const weekEnd = (c: string) => (shiftISO(c, 6) < filters.to ? shiftISO(c, 6) : filters.to);
  const targetFor = (rowId: number, col: string) =>
    resolveTarget(targets.data ?? [], mode === 'machine_day' ? col : weekEnd(col), { type: mode === 'machine_day' ? 'machine' : 'program', id: rowId })?.target.targetRate ?? null;
  const paintFor = (rowId: number, col: string, m: WorklossMeasures) => (measure === 'rate' ? rateVsTargetPaint(m.rate, targetFor(rowId, col)) : amountPaint(measure==='defect'?(h?.defectCosts.get(`${rowId}|${col}`)??0):m.netWorkloss, maxNet));
  const dense = cols.length > 45;
  const showLabel = (c: string, i: number) => (mode === 'program_week' ? cols.length <= 16 || i % 2 === 0 : cols.length <= 21 || weekStartISO(c) === c);

  return (
    <Card>
      <CardHeader
        title="Heatmap"
        description={
          measure==='defect' ? `Defect cost of ${scopeLabel(defectScope.categories).toLowerCase()} defects (category filter). Not the official Net Workloss or target rate.` : mode === 'machine_day'
            ? `Workloss Rate per machine and day${measure === 'rate' ? ' against the target in effect: blue at or below, red above, deeper is further away' : ', Net Workloss'}`
            : `Top 15 programs by Net Workloss, week by week${measure === 'rate' ? ', rate against each program’s target' : ''}`
        }
        actions={
          <>
            {measure === 'defect' ? <DefectScopeFilter filters={filters} /> : null}
            <Segmented label="Heatmap measure" value={measure} options={[{value:'defect',label:'Defect $'},{ value: 'rate', label: 'Official rate' }, { value: 'net', label: 'Official Net WL' }]} onChange={setMeasure} />
            <Segmented label="Heatmap" value={mode} options={[...HEAT_MODES]} onChange={setMode} />
          </>
        }
      />
      <div className="px-4 pt-3 pb-4">
        {!h ? <Loading /> : null}
        {h && !h.rows.length ? <EmptyState icon={BarChart3} title="No data for the current filters" /> : null}
        {h && h.rows.length ? (
          <table className={cn('w-full table-fixed border-separate text-2xs', dense ? 'border-spacing-[1px]' : 'border-spacing-[2px]')}>
            <colgroup>
              <col className={mode === 'machine_day' ? 'w-24' : 'w-72'} />
              {cols.map((c) => (
                <col key={c} />
              ))}
              <col className="w-24" />
            </colgroup>
            <thead>
              <tr>
                <th />
                {cols.map((c, i) => (
                  <th key={c} className="relative h-5 p-0 align-bottom font-normal text-ink-3">
                    {showLabel(c, i) ? <span className="absolute bottom-0.5 left-0 whitespace-nowrap">{date(c, 'M/d')}</span> : null}
                  </th>
                ))}
                <th className="pl-2 text-right font-normal text-ink-3">{measure==='defect'?'Defect $':'Net WL'}</th>
              </tr>
            </thead>
            <tbody>
              {h.rows.map((r) => (
                <tr key={r.id}>
                  <th className="pr-2 text-left font-medium" title={r.label}>
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="min-w-0 whitespace-normal break-words">{r.label}</span>
                      {r.classes.length ? <ClassTag classes={r.classes} /> : null}
                    </span>
                  </th>
                  {cols.map((c) => {
                    const m = h.cells.get(`${r.id}|${c}`);
                    const paint = m ? paintFor(r.id, c, m) : null;
                    const t = m ? targetFor(r.id, c) : null;
                    const when = mode === 'program_week' ? `week of ${shortDate(c)}` : shortDate(c);
                    return (
                      <td key={c} className="p-0">
                        <button
                          type="button"
                          disabled={!m}
                          title={
                            m
                              ? measure==='defect' ? `${r.label}, ${when}: ${money(h.defectCosts.get(`${r.id}|${c}`)??0)} defect cost` : `${r.label}, ${when}: ${pct(m.rate)} rate${t === null ? ', no target' : ` vs target ≤ ${pct(t)}`}, ${money(m.netWorkloss)} Net Workloss, ${money(m.unexplainedCost)} unexplained (${pct(m.unexplainedRate)})`
                              : `${r.label}, ${when}: no production`
                          }
                          onClick={() =>
                            panel.openDrillDown({
                              title: `${r.label}, ${mode === 'program_week' ? `week of ${shortDate(c)}` : date(c, 'EEE, MMM d')}`,
                              query: mode === 'machine_day' ? { ...filters, from: c, to: c, machineIds: [r.id] } : { ...filters, from: c, to: weekEnd(c), programIds: [r.id] },
                              investigation:
                                mode === 'machine_day'
                                  ? { title: `${r.label}: loss on ${shortDate(c)}`, machineId: r.id, sourceType: 'manual' }
                                  : { title: `${r.label}: Workloss above normal`, programId: r.id, sourceType: 'program' },
                            })
                          }
                          className={cn('block h-6 w-full rounded-[3px] hover:outline hover:outline-1 hover:outline-ink', !m && 'border border-dashed border-line')}
                          style={{ background: paint?.fill ?? 'transparent' }}
                        />
                      </td>
                    );
                  })}
                  <td className="truncate pl-2 text-right tabular">{money(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {h && h.rows.length ? <HeatLegend measure={measure} /> : null}
      </div>
    </Card>
  );
}

function HeatLegend({ measure }: { measure: 'rate' | 'net' | 'defect' }) {
  const swatch = (fill: string) => <span className="h-2.5 w-3.5 rounded-[2px]" style={{ background: fill }} />;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-2xs text-ink-3">
      {measure === 'rate' ? (
        <>
          <span>Rate as a share of its target:</span>
          {DIVERGING_LEGEND.map((x) => (
            <span key={x.label} className="flex items-center gap-1">
              {swatch(x.fill)} {x.label}
            </span>
          ))}
          <span className="flex items-center gap-1">
            {swatch(NEUTRAL_PAINT.fill)} Negative or no target
          </span>
        </>
      ) : (
        <>
          <span>{measure==='defect'?'Defect cost:':'Net Workloss:'}</span>
          <span className="flex items-center gap-1">{swatch(DIVERGING_FILLS[1])} Gain</span>
          <span className="flex items-center gap-1">{swatch(DIVERGING_FILLS[3])} Up to a third of the largest</span>
          <span className="flex items-center gap-1">{swatch(DIVERGING_FILLS[4])} Up to two thirds</span>
          <span className="flex items-center gap-1">{swatch(DIVERGING_FILLS[5])} Largest losses</span>
        </>
      )}
      <span className="flex items-center gap-1">
        <span className="h-2.5 w-3.5 rounded-[2px] border border-dashed border-line" /> No production
      </span>
      <span className="ml-auto">Click a cell to see its orders.</span>
    </div>
  );
}

export function RecurrenceSection({ filters }: { filters: GlobalFilters }) {
  const cfg = useCfg();
  const panel = useOrderPanel();
  const [show, setShow] = useState<'all' | 'recurrent' | 'isolated_high_impact'>('all');
  const q = useQuery({
    queryKey: ['recurrence', filters, cfg],
    enabled: Boolean(cfg),
    placeholderData: (p) => p,
    queryFn: async () => recurrence(await getDb(), filters, cfg!),
  });
  const r = q.data;
  const rows = (r?.programs ?? []).filter((p) => show === 'all' || p.pattern === show);
  const openProgram = (p: ProgramRecurrence) => panel.openDrillDown({
    title: `Program: ${p.code}`,
    subtitle: `${shortDate(filters.from)} – ${shortDate(filters.to)}`,
    query: { ...filters, programIds: [p.programId] },
    investigation: {
      title: `${p.code}: Workloss investigation`,
      programId: p.programId,
      sourceType: 'program',
    },
  });
  const columns: ColumnDef<ProgramRecurrence, unknown>[] = [
    {
      header: 'Program',
      accessorKey: 'code',
      size: 340,
      minSize: 240,
      cell: (c) => (
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="min-w-0 whitespace-normal break-words font-medium" title={c.row.original.code}>{c.row.original.code}</span>
          <ClassTag classes={c.row.original.classes} />
        </span>
      ),
    },
    { header: 'Orders', accessorKey: 'orders', meta: { align: 'right' }, cell: (c) => num(c.row.original.orders) },
    { header: 'Net WL', accessorKey: 'net', meta: { align: 'right' }, cell: (c) => money(c.row.original.net) },
    { header: 'Rate', id: 'rate', accessorFn: (x) => x.rate ?? -1, meta: { align: 'right' }, cell: (c) => pct(c.row.original.rate) },
    { header: 'Unexpl. $', accessorKey: 'unexplained', meta: { align: 'right' }, cell: (c) => money(c.row.original.unexplained) },
    { header: 'Unexpl. %', id: 'unexplainedRate', accessorFn: (x) => x.unexplainedRate ?? -1, meta: { align: 'right' }, cell: (c) => pct(c.row.original.unexplainedRate, 1) },
    { header: 'Orders with loss', accessorKey: 'recurrenceRate', meta: { align: 'right' }, cell: (c) => pct(c.row.original.recurrenceRate, 0) },
    { header: 'Largest PO share', accessorKey: 'concentration', meta: { align: 'right' }, cell: (c) => pct(c.row.original.concentration, 0) },
    {
      header: 'Largest PO',
      id: 'largest',
      accessorFn: (x) => x.largestOrder?.net ?? 0,
      meta: { align: 'right' },
      cell: (c) =>
        c.row.original.largestOrder ? (
          <span>
            <span className="font-mono text-ink-3">{c.row.original.largestOrder.orderNumber}</span> {money(c.row.original.largestOrder.net)}
          </span>
        ) : (
          '—'
        ),
    },
    { header: 'Pattern', accessorKey: 'pattern', cell: (c) => <PatternBadge pattern={c.row.original.pattern} /> },
    { header: 'Eligible', accessorKey: 'eligible', cell: (c) => (c.row.original.eligible ? 'Yes' : <span className="text-ink-3">No</span>) },
  ];
  return (
    <div className="grid grid-cols-12 gap-(--gap)">
      {q.isError ? <Card className="col-span-12 p-4 text-sm text-bad">Unable to load recurrence analysis. Please retry.</Card> :
        <ConcentrationChart programs={q.isPlaceholderData ? [] : (r?.programs ?? [])} loading={q.isFetching || !cfg} defaultRecurrence={cfg?.recurrence.recurrentRate ?? 0.5} defaultCost={cfg?.criticalProgram.minNetWorkloss ?? 1000} minOrders={cfg?.recurrence.minOrders ?? 3} onOpen={openProgram} />}

      <Card className="col-span-12 p-4 xl:col-span-4">
        <p className="text-xs text-ink-3">Loss concentration</p>
        {r ? (
          <>
            <p className="mt-1 text-2xl font-semibold tracking-tight tabular">{pct(r.topDecileShare, 0)}</p>
            <p className="mt-1 text-xs text-ink-3">
              of the positive loss ({money(r.positiveTotal)}) comes from the top 10 % of the {num(r.ordersWithLoss)} orders with loss.
            </p>
            <p className="mt-4 mb-1.5 text-xs font-medium">Largest single-order losses</p>
            <ul className="space-y-0.5">
              {r.topOrders.map((o) => (
                <li key={o.orderId}>
                  <button type="button" onClick={() => panel.openOrder(o.orderId)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 rounded-lg border-b border-line px-1 py-2 text-left text-xs hover:bg-surface-2">
                    <span className="font-mono text-ink-3">{o.orderNumber}</span>
                    <span className="text-right font-medium tabular">{money(o.net)}</span>
                    <span className="col-span-2 min-w-0 whitespace-normal break-words" title={o.program}>{o.program}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Loading />
        )}
      </Card>
      <div className="col-span-12 xl:col-span-8">
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-xs text-ink-3">
            Recurrent: at least {pct(cfg?.recurrence.recurrentRate ?? 0.5, 0)} of orders lose money. Isolated event: one order holds at least{' '}
            {pct(cfg?.recurrence.isolatedConcentration ?? 0.5, 0)} of the loss. Eligible: {cfg?.eligibility.minRuns ?? 10}+ orders.
          </p>
          <Segmented
            label="Pattern filter"
            value={show}
            options={[
              { value: 'all', label: 'All' },
              { value: 'recurrent', label: 'Recurrent' },
              { value: 'isolated_high_impact', label: 'Isolated' },
            ]}
            onChange={setShow}
          />
        </div>
        <DataTable
          data={rows}
          columns={columns}
          rowKey={(x) => x.programId}
          loading={q.isLoading}
          maxHeight="calc(100vh - 300px)"
          onRowClick={(p) =>
            panel.openDrillDown({
              title: `Program: ${p.code}`,
              subtitle: `${shortDate(filters.from)} – ${shortDate(filters.to)}`,
              query: { ...filters, programIds: [p.programId] },
              investigation: {
                title: p.pattern === 'isolated_high_impact' ? `${p.code}: isolated high-impact loss` : `${p.code}: recurrent Workloss`,
                programId: p.programId,
                sourceType: 'program',
              },
            })
          }
          empty={<EmptyState icon={BarChart3} title="No programs match this pattern" />}
        />
      </div>
    </div>
  );
}
