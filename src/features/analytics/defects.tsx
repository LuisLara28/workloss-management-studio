import { useQuery } from '@tanstack/react-query';
import { ClipboardPlus, List, X } from 'lucide-react';
import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useSettings } from '@/app/queries';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { axisScale } from '@/components/charts/scales';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { useStartInvestigation } from '@/features/investigations/start-investigation';
import { useOrderPanel } from '@/features/orders/order-panel';
import type { DefectGroup } from '@/repositories/defects.repo';
import { defectsByGroup, defectTrend, pareto, type DefectGroupSummary } from '@/services/analytics.service';
import type { GlobalFilters } from '@/types/filters';
import { cn } from '@/utils/cn';
import { shiftISO } from '@/utils/dates';
import { date, money, num, pct, shortDate } from '@/utils/format';
import { Bug } from 'lucide-react';
import { ClassTag } from './class-tag';
import { DefectScopeFilter, scopeLabel as scopeName, useDefectScope } from '@/features/filters/DefectScope';
import { usePageSession } from '@/hooks/use-page-session';

const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)'];

const GROUPS: { value: DefectGroup; label: string }[] = [
  { value: 'program', label: 'Program' },
  { value: 'machine', label: 'Machine' },
  { value: 'class', label: 'Class' },
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
];

/** classId: the class of a program row (programs are listed per class). */
type Focus = { group: 'program' | 'machine' | 'class'; id: number; key: string; classId?: number | null };

const focusFilter = (f: GlobalFilters, focus: Focus | null): GlobalFilters =>
  !focus ? f : focus.group === 'program' ? { ...f, programIds: [focus.id], ...(focus.classId != null ? { classIds: [focus.classId] } : {}) } : focus.group === 'machine' ? { ...f, machineIds: [focus.id] } : { ...f, classIds: [focus.id] };

/**
 * Defects view: the trend of the largest defects (for the plant, or for one program, machine or class picked in the
 * table), the largest defects with the unexplained cost, and the largest defects of each program, machine, class,
 * week or day. Every figure comes from the same defect rows and exclusions as the Pareto.
 */
export function DefectsSection({ filters }: { filters: GlobalFilters }) {
  const base = useSettings().data?.calcConfig;
  const defectScope = useDefectScope(base);
  // Defect figures follow the category filter of the defect views (Process-related unless the user picks others).
  const cfg = defectScope.scoped;
  const panel = useOrderPanel();
  const start = useStartInvestigation();
  const [group, setGroup] = usePageSession<DefectGroup>('analytics.defects.group', 'program');
  const [focus, setFocus] = useState<Focus | null>(null);
  const [showAll, setShowAll] = useState(false);
  const scoped = focusFilter(filters, focus);

  const trend = useQuery({
    queryKey: ['defect-trend', scoped, cfg],
    enabled: Boolean(cfg),
    placeholderData: (p) => p,
    queryFn: async () => defectTrend(await getDb(), scoped, cfg!, 5),
  });
  const top = useQuery({
    queryKey: ['defect-top', scoped, cfg],
    enabled: Boolean(cfg),
    placeholderData: (p) => p,
    queryFn: async () => (await pareto(await getDb(), scoped, cfg!, 'defect', true)).slice(0, 12),
  });
  const groups = useQuery({
    queryKey: ['defects-by-group', filters, group, cfg],
    enabled: Boolean(cfg),
    placeholderData: (p) => p,
    // The rows carry the grouping they were built for: while a new grouping loads, the previous rows stay on screen
    // and must keep being labelled as what they are (a program code is not a date).
    // Programs are listed per Workloss class, so a program run in two classes is two rows and they never mix.
    queryFn: async () => ({ group, rows: await defectsByGroup(await getDb(), filters, cfg!, group === 'program' ? 'program_class' : group, 3) }),
  });

  const t = trend.data;
  const points = t
    ? t.buckets.map((b, i) => ({ bucket: b, bucketEnd: t.bucketEnds[i] ?? b, other: t.other[i] ?? 0, ...Object.fromEntries(t.series.map((s) => [`d${s.defectId}`, s.values[i] ?? 0])) }))
    : [];
  const yScale = t ? axisScale(t.series.flatMap((s) => s.values)) : null;
  const scopeLabel = focus ? `${focus.group === 'class' ? 'class ' : ''}${focus.key}` : 'the selection';
  const grainLabel = t?.grain === 'week' ? '7 days' : 'production day';

  type P = (typeof points)[number] & Record<string, number | string>;
  const tooltip = (props: RechartsTooltipProps<P>) => {
    const p = props.payload?.[0]?.payload;
    if (!props.active || !p || !t) return null;
    return (
      <ChartTooltipCard
        title={t.grain === 'week' ? `${shortDate(p.bucket)} – ${shortDate(String(p.bucketEnd))}` : date(p.bucket, 'EEE, MMM d')}
        rows={[
          ...t.series.map((s, i) => ({ label: s.code, value: money(Number(p[`d${s.defectId}`] ?? 0)), color: SERIES[i] })),
          { label: 'Other defects', value: money(Number(p.other ?? 0)), color: 'var(--series-neutral)' },
        ]}
      />
    );
  };

  const shownGroup = groups.data?.group ?? group;
  const rows = groups.data?.rows ?? [];
  const visible = showAll ? rows : rows.slice(0, 25);
  const byDate = shownGroup === 'day' || shownGroup === 'week';
  const groupRange = (g: DefectGroupSummary) => (shownGroup === 'week' ? { from: g.key, to: shiftISO(g.key, 6) < filters.to ? shiftISO(g.key, 6) : filters.to } : { from: g.key, to: g.key });
  const groupLabel = (g: DefectGroupSummary) => (shownGroup === 'week' ? `Week of ${shortDate(g.key)}` : shownGroup === 'day' ? date(g.key, 'EEE, MMM d') : shownGroup === 'class' ? `Class ${g.key}` : g.key);
  /** Program rows are per class: titles of the orders panel and of an investigation name the class. */
  const groupTitle = (g: DefectGroupSummary) => (shownGroup === 'program' && g.classes.length ? `${g.key} · Class ${g.classes[0]}` : groupLabel(g));
  const groupQuery = (g: DefectGroupSummary) =>
    byDate
      ? { ...filters, ...groupRange(g) }
      : shownGroup === 'program'
        ? { ...filters, programIds: [g.id!], ...(g.classId != null ? { classIds: [g.classId] } : {}) }
        : shownGroup === 'machine'
          ? { ...filters, machineIds: [g.id!] }
          : { ...filters, classIds: g.id === null ? [] : [g.id] };
  const openOrders = (g: DefectGroupSummary) =>
    panel.openDrillDown({
      title: groupTitle(g),
      subtitle: byDate ? undefined : `${shortDate(filters.from)} – ${shortDate(filters.to)}`,
      query: groupQuery(g),
      investigation: {
        title: `${groupTitle(g)}: ${g.top[0]?.code ?? 'defect'} loss`,
        programId: shownGroup === 'program' ? g.id : null,
        machineId: shownGroup === 'machine' ? g.id : null,
        defectId: g.top[0]?.defectId ?? null,
        sourceType: shownGroup === 'program' ? 'program' : 'defect',
      },
    });
  const investigate = (g: DefectGroupSummary) => {
    const q = groupQuery(g);
    start({
      title: `${groupTitle(g)}: ${g.top[0]?.code ?? 'Workloss'} loss`,
      context: `Defects view, ${groupTitle(g)}, ${shortDate(q.from)} – ${shortDate(q.to)}. Largest defect ${g.top[0]?.code ?? 'none'} (${money(g.top[0]?.cost ?? 0)} of ${money(g.defectCost)}).`,
      programId: shownGroup === 'program' ? g.id : null,
      machineId: shownGroup === 'machine' ? g.id : null,
      defectId: g.top[0]?.defectId ?? null,
      financialImpact: Math.max(0, g.net ?? 0),
      sourceType: shownGroup === 'program' ? 'program' : 'defect',
      period: { from: q.from, to: q.to, through: filters.through ?? null },
    });
  };

  return (
    <div className="grid grid-cols-12 gap-(--gap)">
      <div className="col-span-12 -mb-1 flex flex-wrap items-center justify-end gap-2 text-2xs text-ink-3">
        <span>Defect categories in every figure of this view</span>
        <DefectScopeFilter filters={filters} />
      </div>
      <Card className="col-span-12 xl:col-span-8">
        <CardHeader
          title="Defect trend"
          description={t ? `Cost per ${grainLabel} of the 5 largest defects of ${scopeLabel}` : 'Loading…'}
          actions={
            focus ? (
              <button
                type="button"
                onClick={() => setFocus(null)}
                className="flex h-7 items-center gap-1.5 rounded-(--r-button) border border-line-strong bg-surface-2 px-2 text-xs"
                aria-label={`Show the trend of all ${focus.group}s`}
              >
                {focus.group === 'program' ? 'Program' : focus.group === 'machine' ? 'Machine' : 'Class'} {focus.key} <X size={12} />
              </button>
            ) : (
              <span className="text-2xs text-ink-3">Pick a program, machine or class below to see its trend</span>
            )
          }
        />
        {!t ? (
          <div className="p-4">
            <Skeleton className="h-56" />
          </div>
        ) : !t.series.length ? (
          <EmptyState icon={Bug} title="No defect rows in this selection">
            Defects come from the Jomar files. If they were imported before the Cognos files, import them again in Data Management.
          </EmptyState>
        ) : (
          <>
            <div className="h-[250px] px-2 pt-3">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={points} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={gridStroke} />
                  <XAxis dataKey={t.grain === 'week' ? 'bucketEnd' : 'bucket'} tickFormatter={(d: string) => shortDate(d)} tick={axisTick} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis domain={yScale?.domain} ticks={yScale?.ticks} interval={0} tickFormatter={(v: number) => money(v, { compact: true })} tick={axisTick} tickLine={false} axisLine={false} width={52} />
                  <Tooltip content={tooltip} cursor={{ stroke: 'var(--line-strong)' }} />
                  {t.series.map((s, i) => (
                    <Line
                      key={s.defectId}
                      dataKey={`d${s.defectId}`}
                      name={s.code}
                      stroke={SERIES[i]}
                      strokeWidth={2}
                      dot={points.length <= 40 ? { r: 2.5, strokeWidth: 0, fill: SERIES[i] } : false}
                      activeDot={{ r: 4, stroke: 'var(--surface)', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 px-4 pt-2 pb-3 text-2xs text-ink-2">
              {t.series.map((s, i) => (
                <li key={s.defectId} className="flex items-center gap-1.5">
                  <span className="h-0.5 w-4 rounded" style={{ background: SERIES[i] }} />
                  <span className="font-medium text-ink">{s.code}</span>
                  <span className="tabular">{money(s.total)}</span>
                </li>
              ))}
              <li className="text-ink-3">
                Other defects {money(t.other.reduce((a, b) => a + b, 0))} of {money(t.total)}.{' '}
                {t.grain === 'week' ? 'Each point is the 7 days ending on its date; days without production are left out.' : 'Only days with production are shown.'}
              </li>
            </ul>
          </>
        )}
      </Card>

      <Card className="col-span-12 xl:col-span-4">
        <CardHeader title="Largest defects" description={`Defect cost of ${scopeLabel} (${scopeName(defectScope.categories).toLowerCase()})${defectScope.categories.includes('unexplained') ? ', with the unexplained cost (loss without a defect record)' : ''}`} />
        <ul className="px-2 pt-2 pb-3">
          {(top.data ?? []).map((d, i) => (
            <li key={`${d.code}-${i}`}>
              <button
                type="button"
                disabled={d.id === null}
                onClick={() =>
                  d.id !== null &&
                  panel.openDrillDown({
                    title: `Defect: ${d.code}`,
                    subtitle: `${shortDate(filters.from)} – ${shortDate(filters.to)}${focus ? `, ${scopeLabel}` : ''}`,
                    query: { ...scoped, defectIds: [d.id] },
                    investigation: { title: `${d.code} loss`, defectId: d.id, programId: focus?.group === 'program' ? focus.id : null, machineId: focus?.group === 'machine' ? focus.id : null, sourceType: 'defect' },
                  })
                }
                className="grid w-full grid-cols-[1.25rem_minmax(0,1fr)_5.5rem_3.5rem] items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-2 disabled:hover:bg-transparent"
              >
                <span className="text-2xs text-ink-3 tabular">{i + 1}</span>
                <span className="min-w-0 whitespace-normal break-words font-medium" title={d.code === 'UNEXPLAINED' ? 'Loss without a defect record' : `${num(d.orders)} orders`}>
                  {d.code === 'UNEXPLAINED' ? 'Unexplained (no defect record)' : d.code}
                </span>
                <span className="text-right tabular">{money(d.value)}</span>
                <span className="text-right text-2xs text-ink-3 tabular">{pct(d.share, 0)}</span>
              </button>
            </li>
          ))}
          {top.data && !top.data.length ? <li className="px-2 py-6 text-center text-xs text-ink-3">No defect cost in this selection.</li> : null}
        </ul>
      </Card>

      <Card className="col-span-12">
        <CardHeader
          title={`Largest defects by ${GROUPS.find((g) => g.value === group)!.label.toLowerCase()}`}
          description={
            byDate
              ? 'Newest first. Defect cost, Workloss and unexplained cost of each period, with its three largest defects'
              : 'Largest defect cost first, with the Workloss and unexplained cost of each group and its three largest defects. Click a row to see its trend above.'
          }
          actions={
            <Segmented
              label="Group defects by"
              value={group}
              options={GROUPS}
              onChange={(g) => {
                setGroup(g);
                setShowAll(false);
              }}
            />
          }
        />
        <div className="px-2 pt-3 pb-3">
          <div className="grid grid-cols-[minmax(0,2.4fr)_4.75rem_4.75rem_3.5rem_4.5rem_3.5rem_minmax(0,2fr)_2.75rem] gap-x-2 px-2 pb-1.5 text-2xs text-ink-3">
            <span>{GROUPS.find((g) => g.value === group)!.label}</span>
            <span className="text-right">Defect $</span>
            <span className="text-right">Net WL</span>
            <span className="text-right">Rate</span>
            <span className="text-right">Unexpl. $</span>
            <span className="text-right">Unexpl. %</span>
            <span>Largest defects</span>
            <span />
          </div>
          {groups.isLoading ? <Skeleton className="mx-2 h-40" /> : null}
          {visible.map((g) => {
            const focusable = !byDate && g.id !== null;
            const active = focus && !byDate && focus.group === shownGroup && focus.id === g.id && (shownGroup !== 'program' || (focus.classId ?? null) === (g.classId ?? null));
            return (
              <div
                key={`${g.key}-${g.id}-${g.classId ?? ''}`}
                role={focusable || byDate ? 'button' : undefined}
                tabIndex={focusable || byDate ? 0 : undefined}
                onClick={() => (byDate ? openOrders(g) : focusable ? setFocus(active ? null : { group: shownGroup as Focus['group'], id: g.id!, key: groupTitle(g), classId: shownGroup === 'program' ? (g.classId ?? null) : undefined }) : undefined)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.currentTarget as HTMLElement).click();
                }}
                className={cn(
                  'group grid grid-cols-[minmax(0,2.4fr)_4.75rem_4.75rem_3.5rem_4.5rem_3.5rem_minmax(0,2fr)_2.75rem] items-center gap-x-2 rounded-md px-2 py-1.5 text-xs',
                  (focusable || byDate) && 'cursor-pointer hover:bg-surface-2',
                  active && 'bg-surface-3 hover:bg-surface-3',
                )}
              >
                <span className="flex min-w-0 flex-wrap items-center gap-1.5" title={g.key}>
                  <span className="min-w-0 whitespace-normal break-words font-medium">{groupLabel(g)}</span>
                  <ClassTag classes={g.classes} />
                </span>
                <span className="text-right font-medium tabular">{money(g.defectCost)}</span>
                <span className="text-right tabular">{g.net === null ? '—' : money(g.net)}</span>
                <span className="text-right text-ink-3 tabular">{pct(g.rate)}</span>
                <span className="text-right text-ink-3 tabular">{g.unexplained === null ? '—' : money(g.unexplained)}</span>
                <span className="text-right text-ink-3 tabular">{pct(g.unexplainedRate, 1)}</span>
                <span className="flex min-w-0 flex-wrap gap-1">
                  {g.top.map((d) => (
                    <span key={d.defectId} className="max-w-full whitespace-normal break-words rounded bg-surface-2 px-1.5 py-px text-2xs" title={`${d.code}: ${money(d.cost)}, ${pct(d.share, 0)} of the defect cost, ${num(d.quantity, 1)} qty`}>
                      <span className="font-medium">{d.code}</span> <span className="text-ink-2 tabular">{money(d.cost)}</span>
                    </span>
                  ))}
                </span>
                <span className={cn('flex justify-end gap-0.5 opacity-60 group-hover:opacity-100', !byDate && g.id === null && 'invisible')}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openOrders(g);
                    }}
                    title="See the orders"
                    aria-label={`See the orders of ${groupLabel(g)}`}
                    className="rounded p-1 text-ink-3 hover:bg-surface-3 hover:text-ink"
                  >
                    <List size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      investigate(g);
                    }}
                    title="Start an investigation with the largest defect selected"
                    aria-label={`Start an investigation for ${groupLabel(g)}`}
                    className="rounded p-1 text-ink-3 hover:bg-surface-3 hover:text-ink"
                  >
                    <ClipboardPlus size={13} />
                  </button>
                </span>
              </div>
            );
          })}
          {groups.data && !rows.length ? <EmptyState icon={Bug} title="No defect rows in this selection" /> : null}
          {rows.length > visible.length ? (
            <div className="px-2 pt-2">
              <Button size="sm" variant="ghost" onClick={() => setShowAll(true)}>
                Show all {num(rows.length)}
              </Button>
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
