import type { ColumnDef } from '@tanstack/react-table';
import { Search, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useSettings } from '@/app/queries';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Segmented } from '@/components/ui/segmented';
import { applyPerformancePolicy, oeeAfterPolicy, pctWith, versusTarget, type ResolvedOee } from '@/services/productivity/oee-settings';
import { KpiStatusBadge, RatioCell, monthLabel } from '@/features/productivity/labels';
import type { CrewRow, EventLite, OeeRowLite } from '@/repositories/productivity-flame.repo';
import {
  availabilityLossByReason, lossCascade, shiftAllocation, trend, UNASSIGNED, type FlameOrder, type FlameProgram, type Grain, type ShiftGroup,
} from '@/services/productivity/flame';
import type { FlameOee, Ratio } from '@/services/productivity/kpi';
import type { DailyRow } from '@/repositories/productivity-flame.repo';
import { cn } from '@/utils/cn';
import { hours, num, shortDate } from '@/utils/format';
import { usePageSession } from '@/hooks/use-page-session';
import { useChartTuning } from '@/features/appearance/appearance';
import { FlameChartSwitch } from './FlameChartSwitch';
import { alignMachineTrend, flameChartBuckets, type FlameChartEngine } from './flame-chart-model';

export const pct1 = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(1)}%`);
export const h1 = (v: number | null | undefined) => hours(v, 1);
export const yd = (v: number | null | undefined) => (v === null || v === undefined ? '—' : num(Math.round(v)));
const MACHINE_COLOR: Record<string, string> = { SLF01: 'var(--series-1)', SLF02: 'var(--series-2)', both: 'var(--series-neutral-strong)' };

// KPI tiles ---------------------------------------------------------------------------------------------------

function Delta({ now, before, label }: { now: number | null; before: number | null | undefined; label: string | null }) {
  if (now === null || before === null || before === undefined || !label) return null;
  const d = (now - before) * 100;
  const flat = Math.abs(d) < 0.05;
  return (
    <span className={cn('text-2xs tabular', flat ? 'text-ink-3' : d > 0 ? 'text-good-ink' : 'text-bad-ink')} title={`${label}: ${pct1(before)}`}>
      {flat ? '±0.0' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}`} pp vs {label}
    </span>
  );
}

export function KpiTiles({ k, prev, prevLabel, settings }: { k: FlameOee; prev: FlameOee | null; prevLabel: string | null; settings?: ResolvedOee }) {
  const c = lossCascade(k);
  const policy = settings?.performanceOver100 ?? 'show_flagged';
  const decimals = settings?.decimals ?? 1;
  const performance = applyPerformancePolicy(k.performance, policy);
  const oee = oeeAfterPolicy(k.availability, performance, k.quality);
  const tiles: { label: string; r: Ratio; before: number | null | undefined; target: number | null; detail: ReactNode }[] = [
    { label: 'OEE', r: oee, before: prev?.oee.value, target: settings?.oeeTarget ?? null, detail: <>Productive {h1(c.hours.productive)} h of {h1(c.hours.planned)} h planned</> },
    { label: 'Availability', r: k.availability, before: prev?.availability.value, target: settings?.availabilityTarget ?? null, detail: <>Run {h1(k.components.R)} h of {h1(c.hours.planned)} h planned</> },
    { label: 'Performance', r: performance, before: prev?.performance.value, target: settings?.performanceTarget ?? null, detail: <>Standard {h1(k.components.S)} h for {h1(k.components.R)} h run</> },
    { label: 'Quality', r: k.quality, before: prev?.quality.value, target: settings?.qualityTarget ?? null, detail: <>Good {yd(k.components.F)} yd of {yd(k.components.Q)} yd run</> },
  ];
  return (
    <div className="grid gap-(--gap) sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((t) => (
        <Card key={t.label} className="px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-ink-3">{t.label}</p>
            <Delta now={t.r.value} before={t.before} label={prevLabel} />
          </div>
          <p className={cn('mt-1 text-[28px] leading-none font-medium tabular', t.r.value !== null && t.r.value > 1 && 'text-warn-ink')} title={t.r.reason}>
            {t.r.value === null && t.r.reason?.startsWith('Not available') ? <span className="text-lg text-ink-3">Not available</span> : pctWith(t.r.value, decimals)}
          </p>
          {t.target !== null && (() => {
            const v = versusTarget(t.r.value, t.target);
            return (
              <p className={cn('mt-1 text-2xs tabular', v === null ? 'text-ink-3' : v.met ? 'text-good-ink' : 'text-bad-ink')}>
                Target {pctWith(t.target, decimals)}{v ? ` · ${v.gap >= 0 ? '+' : '−'}${Math.abs(v.gap * 100).toFixed(decimals)} pp` : ''}
              </p>
            );
          })()}
          {t.r.value !== null && t.r.value > 1 && <p className="mt-1 text-2xs text-warn-ink">Above 100 %: check the production standard</p>}
          <p className="mt-1.5 text-2xs text-ink-3">{t.detail}</p>
        </Card>
      ))}
    </div>
  );
}

// Trend -------------------------------------------------------------------------------------------------------

type Metric = 'oee' | 'availability' | 'performance' | 'quality';
const METRIC_LABEL: Record<Metric, string> = { oee: 'OEE', availability: 'Availability', performance: 'Performance', quality: 'Quality' };
interface TrendDatum {
  bucket: string;
  [series: string]: number | string | null;
}

function bucketLabel(bucket: string, grain: Grain): string {
  if (grain === 'month') return monthLabel(bucket);
  return grain === 'week' ? `Wk ${shortDate(bucket)}` : shortDate(bucket);
}

export function TrendCard({ daily, machine, engine='classic' }: { daily: DailyRow[]; machine: string; engine?:FlameChartEngine }) {
  const tuning=useChartTuning();
  const [metric, setMetric] = usePageSession<Metric>(`flame.trend.metric.${machine}`, 'oee');
  const [grain, setGrain] = usePageSession<Grain>('flame.trend.grain', 'week');
  const points = useMemo(() => trend(daily, grain), [daily, grain]);
  const machines = machine === 'both' ? ['SLF01', 'SLF02'] : [machine];
  const series = machine === 'both' ? [...machines, 'both'] : machines;
  const data: TrendDatum[] = points.map((p) => {
    const d: TrendDatum = { bucket: p.bucket };
    for (const m of machines) d[m] = p.byMachine[m]?.[metric].value ?? null;
    if (machine === 'both') d.both = p.all[metric].value;
    d.runAll = p.all.components.R;
    return d;
  });
  const calendar=flameChartBuckets(daily.map(r=>r.date),grain);
  const aligned=alignMachineTrend(calendar,data,series);
  const tooltip = ({ active, payload }: RechartsTooltipProps<TrendDatum>) => {
    const d = active ? payload?.[0]?.payload : undefined;
    if (!d) return null;
    return (
      <ChartTooltipCard
        title={bucketLabel(d.bucket, grain)}
        rows={series.map((s) => ({ label: s === 'both' ? 'Both machines' : s, value: pct1(d[s] as number | null), color: MACHINE_COLOR[s] }))}
        note={`${METRIC_LABEL[metric]} from the summed components of the ${grain}; run ${h1(d.runAll as number | null)} h`}
      />
    );
  };
  return (
    <Card>
      <CardHeader
        title={`${METRIC_LABEL[metric]} by ${grain}`}
        description="Ratios of summed components by day, configured calendar week or month. Both machines uses the observed records, not an average. Missing periods between observed dates remain gaps."
        actions={
          <>
            <Segmented label="Measure" value={metric} onChange={setMetric} options={(Object.keys(METRIC_LABEL) as Metric[]).map((m) => ({ value: m, label: METRIC_LABEL[m] }))} />
            <Segmented label="Grain" value={grain} onChange={setGrain} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
          </>
        }
      />
      <div className="flex flex-wrap gap-4 px-4 pt-2 text-2xs text-ink-2">
        {series.map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full" style={{ background: engine==='echarts'&&s==='both'?'var(--ink)':MACHINE_COLOR[s], opacity: s === 'both' ? 0.9 : 1 }} />
            {s === 'both' ? 'Both machines' : s}
          </span>
        ))}
      </div>
      <div className="h-72 px-2 pt-2 pb-3">
        <FlameChartSwitch engine={engine} data={aligned} series={series} metricLabel={METRIC_LABEL[metric]} grain={grain} bucketLabel={b=>bucketLabel(b,grain)} tooltips={tuning.tooltips} fallback={<ResponsiveContainer width="100%" height="100%">
          <LineChart data={aligned} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={gridStroke} />
            <XAxis dataKey="bucket" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(b: string) => bucketLabel(b, grain)} minTickGap={24} />
            <YAxis tick={axisTick} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => `${Math.round(v * 100)}%`} domain={[0, 'auto']} />
            <Tooltip content={tooltip} cursor={{ stroke: 'var(--line-strong)' }} />
            {series.map((s) => (
              <Line
                key={s}
                type="linear"
                dataKey={s}
                stroke={MACHINE_COLOR[s]}
                strokeWidth={2}
                strokeDasharray={s === 'both' ? '5 4' : undefined}
                dot={grain === 'day' ? false : { r: 3, strokeWidth: 0, fill: MACHINE_COLOR[s] }}
                activeDot={{ r: 4 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>}/>
      </div>
    </Card>
  );
}

// OEE pillars by day -----------------------------------------------------------------------------------------

const PILLARS = [
  { key: 'availability', label: 'Availability', color: 'var(--series-1)' },
  { key: 'performance', label: 'Performance', color: 'var(--series-2)' },
  { key: 'quality', label: 'Quality', color: 'var(--series-3)' },
] as const;
const LOSSES = [
  { key: 'availabilityLoss', label: 'Availability loss', color: 'var(--series-1)' },
  { key: 'performanceLoss', label: 'Performance loss', color: 'var(--series-2)' },
  { key: 'qualityLoss', label: 'Quality loss', color: 'var(--series-3)' },
] as const;
interface PillarDatum {
  bucket: string;
  oee: number | null;
  availability: number | null;
  performance: number | null;
  quality: number | null;
  planned: number | null;
  run: number | null;
  productive: number | null;
  availabilityLoss: number | null;
  performanceLoss: number | null;
  qualityLoss: number | null;
  rows: number;
}

/**
 * OEE and its three pillars per day (or week, month) for the machines of the selection, each a ratio of that day's
 * summed components; or the same planned hours split into productive time and the loss of each pillar.
 */
export function PillarsCard({ daily }: { daily: DailyRow[] }) {
  const [view, setView] = usePageSession<'rates' | 'hours'>('flame.pillars.view', 'rates');
  const [grain, setGrain] = useState<Grain>('day');
  const data: PillarDatum[] = useMemo(
    () =>
      trend(daily, grain).map((p) => {
        const c = lossCascade(p.all);
        return {
          bucket: p.bucket,
          oee: p.all.oee.value, availability: p.all.availability.value, performance: p.all.performance.value, quality: p.all.quality.value,
          planned: c.hours.planned, run: c.hours.run, productive: c.hours.productive,
          availabilityLoss: c.hours.availabilityLoss, performanceLoss: c.hours.performanceLoss, qualityLoss: c.hours.qualityLoss,
          rows: p.all.rows,
        };
      }),
    [daily, grain],
  );
  const machines = [...new Set(daily.map((r) => r.machine))].sort().join(' + ');
  const tooltip = ({ active, payload }: RechartsTooltipProps<PillarDatum>) => {
    const d = active ? payload?.[0]?.payload : undefined;
    if (!d) return null;
    return (
      <ChartTooltipCard
        title={bucketLabel(d.bucket, grain)}
        rows={
          view === 'rates'
            ? [
                { label: 'OEE', value: pct1(d.oee), color: 'var(--ink)' },
                ...PILLARS.map((x) => ({ label: x.label, value: pct1(d[x.key]), color: x.color })),
              ]
            : [
                { label: 'Productive', value: `${h1(d.productive)} h`, color: 'var(--series-neutral)' },
                ...LOSSES.map((x) => ({ label: x.label, value: `${h1(d[x.key])} h`, color: x.color })),
              ]
        }
        note={`Planned ${h1(d.planned)} h, run ${h1(d.run)} h; OEE ${pct1(d.oee)} = A ${pct1(d.availability)} × P ${pct1(d.performance)} × Q ${pct1(d.quality)}`}
      />
    );
  };
  const legend = view === 'rates' ? [{ label: 'OEE', color: 'var(--ink)', thick: true }, ...PILLARS] : [{ label: 'Productive', color: 'var(--series-neutral)' }, ...LOSSES];
  const per = grain === 'day' ? 'day' : grain === 'week' ? 'week' : 'month';
  return (
    <Card>
      <CardHeader
        title={view === 'rates' ? `OEE and its pillars by ${per}` : `Planned hours by ${per}: productive and lost`}
        description={
          view === 'rates'
            ? `${machines}. Availability × Performance × Quality = OEE, each from the summed hours and yards of the ${per}, so the pillar that pulled OEE down shows on its own line.`
            : `${machines}. Planned hours of each ${per} split into productive time (good yards at standard rate) and the hours each pillar lost; the bars add up to the planned hours.`
        }
        actions={
          <>
            <Segmented label="View" value={view} onChange={setView} options={[{ value: 'rates', label: 'Rates' }, { value: 'hours', label: 'Lost hours' }]} />
            <Segmented label="Grain" value={grain} onChange={setGrain} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
          </>
        }
      />
      <div className="flex flex-wrap gap-4 px-4 pt-2 text-2xs text-ink-2">
        {legend.map((l) => (
          <span key={l.label} className="flex items-center gap-1.5">
            {view === 'rates' ? (
              <span className="w-4 rounded-full" style={{ background: l.color, height: 'thick' in l && l.thick ? 3 : 2 }} />
            ) : (
              <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: l.color }} />
            )}
            {l.label}
          </span>
        ))}
      </div>
      <div className="h-72 px-2 pt-2 pb-3">
        <ResponsiveContainer width="100%" height="100%">
          {view === 'rates' ? (
            <LineChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={gridStroke} />
              <XAxis dataKey="bucket" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(b: string) => bucketLabel(b, grain)} minTickGap={24} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => `${Math.round(v * 100)}%`} domain={[0, 'auto']} />
              <Tooltip content={tooltip} cursor={{ stroke: 'var(--line-strong)' }} />
              {PILLARS.map((x) => (
                <Line key={x.key} type="linear" dataKey={x.key} stroke={x.color} strokeWidth={1.75} dot={grain === 'day' ? false : { r: 3, strokeWidth: 0, fill: x.color }} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
              ))}
              <Line type="linear" dataKey="oee" stroke="var(--ink)" strokeWidth={2.75} dot={grain === 'day' ? false : { r: 3.5, strokeWidth: 0, fill: 'var(--ink)' }} activeDot={{ r: 4.5 }} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          ) : (
            <BarChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 0 }} stackOffset="sign" barCategoryGap={grain === 'day' ? '18%' : '30%'}>
              <CartesianGrid vertical={false} stroke={gridStroke} />
              <XAxis dataKey="bucket" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(b: string) => bucketLabel(b, grain)} minTickGap={24} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => `${Math.round(v)} h`} />
              <Tooltip content={tooltip} cursor={{ fill: 'var(--surface-2)' }} />
              <Bar dataKey="productive" stackId="h" fill="var(--series-neutral)" stroke="var(--surface)" strokeWidth={1} isAnimationActive={false} />
              {LOSSES.map((x, i) => (
                <Bar key={x.key} dataKey={x.key} stackId="h" fill={x.color} stroke="var(--surface)" strokeWidth={1} radius={i === LOSSES.length - 1 ? [3, 3, 0, 0] : undefined} isAnimationActive={false} />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

// Loss cascade ------------------------------------------------------------------------------------------------

interface Step {
  label: string;
  value: number | null;
  kind: 'total' | 'loss';
  note?: string;
}
function Waterfall({ steps, unit, fmt }: { steps: Step[]; unit: string; fmt: (v: number | null) => string }) {
  const max = Math.max(...steps.map((s) => Math.abs(s.value ?? 0)), 1);
  let level = steps[0]?.value ?? 0;
  return (
    <div className="space-y-2">
      {steps.map((s, i) => {
        const v = s.value ?? 0;
        let left: number;
        let width: number;
        if (s.kind === 'total') {
          level = v;
          left = 0;
          width = v;
        } else {
          // A loss takes its width off the right end of the running level; a negative loss (gain) extends it.
          left = v >= 0 ? level - v : level;
          width = Math.abs(v);
          level -= v;
        }
        return (
          <div key={s.label} className="grid grid-cols-[9.5rem_1fr_6.5rem] items-center gap-3 text-xs" title={s.note}>
            <span className={cn(s.kind === 'total' ? 'text-ink' : 'text-ink-2')}>{s.label}</span>
            <div className="relative h-3.5 rounded-sm bg-surface-2">
              {s.value !== null ? (
                <div
                  className={cn('absolute inset-y-0 rounded-[4px]', s.kind === 'total' ? (i === steps.length - 1 ? 'bg-[var(--series-3)]' : 'bg-[var(--series-neutral-strong)]') : v >= 0 ? 'bg-bad/70' : 'bg-good/70')}
                  style={{ left: `${(Math.max(0, left) / max) * 100}%`, width: `${Math.max(0.4, (width / max) * 100)}%` }}
                />
              ) : null}
            </div>
            <span className={cn('text-right tabular', s.kind === 'loss' && v > 0 && 'text-bad-ink', s.kind === 'loss' && v < 0 && 'text-good-ink')}>
              {s.kind === 'loss' && s.value !== null ? (v >= 0 ? '−' : '+') : ''}
              {fmt(s.value === null ? null : Math.abs(v))} {unit}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function CascadeCard({ k, events }: { k: FlameOee; events: EventLite[] }) {
  const c = lossCascade(k);
  const reasons = useMemo(() => availabilityLossByReason(events), [events]);
  const [showAll, setShowAll] = useState(false);
  const reasonTotal = reasons.reduce((a, r) => a + r.hours, 0);
  const shown = showAll ? reasons : reasons.slice(0, 8);
  return (
    <Card>
      <CardHeader
        title="Where the planned time went"
        description="Planned time excludes End Of Shift and Break (planned stops). Time losses in yards are equivalent yards at the standard rate of the selection; quality loss is actual yards."
        actions={<KpiStatusBadge id="flame_oee" />}
      />
      <div className="grid gap-6 p-4 lg:grid-cols-2">
        <div>
          <p className="mb-3 text-xs font-medium text-ink-2">Hours</p>
          <Waterfall
            unit="h"
            fmt={h1}
            steps={[
              { label: 'Planned time', value: c.hours.planned, kind: 'total', note: 'RunHours + DownHours − BreakHours' },
              { label: 'Unplanned downtime', value: c.hours.availabilityLoss, kind: 'loss', note: 'DownHours − BreakHours: availability loss' },
              { label: 'Run time', value: c.hours.run, kind: 'total' },
              { label: 'Speed loss', value: c.hours.performanceLoss, kind: 'loss', note: 'RunHours − StdHours: performance loss' },
              { label: 'Standard time', value: c.hours.standard, kind: 'total', note: 'StdHours: the yards run at standard rate' },
              { label: 'Quality loss', value: c.hours.qualityLoss, kind: 'loss', note: 'StdHours × (1 − quality)' },
              { label: 'Productive time', value: c.hours.productive, kind: 'total', note: 'Productive / planned = OEE' },
            ]}
          />
        </div>
        <div>
          <p className="mb-3 text-xs font-medium text-ink-2">Yards {c.yards.rate !== null ? <span className="font-normal text-ink-3">· standard rate {yd(c.yards.rate)} yd/h</span> : null}</p>
          <Waterfall
            unit="yd"
            fmt={yd}
            steps={[
              { label: 'At standard rate', value: c.yards.ideal, kind: 'total', note: 'Planned time × standard rate' },
              { label: 'Unplanned downtime', value: c.yards.availabilityLoss, kind: 'loss' },
              { label: 'Speed loss', value: c.yards.performanceLoss, kind: 'loss' },
              { label: 'Yards run', value: c.yards.run, kind: 'total', note: 'QtyRun' },
              { label: 'Quality loss', value: c.yards.qualityLoss, kind: 'loss', note: 'QtyRun − FQRun' },
              { label: 'Good yards', value: c.yards.good, kind: 'total', note: 'FQRun' },
            ]}
          />
        </div>
      </div>
      <div className="border-t border-line px-4 py-3">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs font-medium text-ink-2">Unplanned downtime by reason <span className="font-normal text-ink-3">· machine event log, {h1(reasonTotal)} h</span></p>
          <KpiStatusBadge id="event_time" />
        </div>
        {reasons.length ? (
          <ul className="grid gap-x-8 gap-y-1.5 md:grid-cols-2">
            {shown.map((r) => (
              <li key={r.reason} className="grid grid-cols-[1fr_8rem_4.5rem] items-center gap-2 text-xs">
                <span className="truncate" title={r.reason}>{r.reason} <span className="text-ink-3">· {r.events} events</span></span>
                <span className="relative h-2 rounded-sm bg-surface-2"><span className="absolute inset-y-0 left-0 rounded-[3px] bg-bad/60" style={{ width: `${reasonTotal > 0 ? (r.hours / (reasons[0]!.hours || 1)) * 100 : 0}%` }} /></span>
                <span className="text-right tabular">{h1(r.hours)} h</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-ink-3">No unplanned downtime events in the selection.</p>
        )}
        {reasons.length > 8 ? (
          <button type="button" className="mt-2 text-2xs text-ink-2 underline-offset-2 hover:underline" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show the 8 largest' : `Show all ${reasons.length} reasons`}
          </button>
        ) : null}
      </div>
    </Card>
  );
}

// Programs ----------------------------------------------------------------------------------------------------

const th = 'border-b border-line bg-surface-2 px-2.5 py-1.5 text-left font-medium whitespace-nowrap text-ink-3';
const thr = `${th} text-right`;
const td = 'border-b border-line px-2.5 py-1.5 whitespace-nowrap';
const tdr = `${td} text-right tabular`;

export function ProgramsCard({ programs, selected, onSelect }: { programs: FlameProgram[]; selected: string | null; onSelect: (p: string | null) => void }) {
  return (
    <Card>
      <CardHeader title="Programs" description="Orders grouped by program: the Workloss program of the order, the single program of its roll records or, without either, the program of its stock item. Largest lost time first; select a program to list its orders." />
      <div className="p-4 pt-3">
        <div className="max-h-[420px] overflow-auto rounded-lg border border-line">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky top-0 z-10">
            <tr>
              <th className={th}>Program</th>
              <th className={th}>Class</th>
              <th className={th}>Machines</th>
              <th className={thr}>Orders</th>
              <th className={thr}>Run h</th>
              <th className={thr}>Yards run</th>
              <th className={thr}>Availability</th>
              <th className={thr}>Performance</th>
              <th className={thr}>Quality</th>
              <th className={thr}>OEE</th>
              <th className={thr}>Lost h</th>
            </tr>
          </thead>
          <tbody>
            {programs.map((p) => {
              const key = p.program ?? '';
              return (
                <tr key={key} tabIndex={0} onClick={() => onSelect(selected === key ? null : key)} onKeyDown={(e) => e.key === 'Enter' && onSelect(selected === key ? null : key)} className={cn('cursor-pointer hover:bg-surface-2', selected === key && 'bg-surface-3')}>
                  <td className={td}>{p.program ?? <span className="text-ink-3">No program (not in Workloss, roll records missing or in conflict)</span>}</td>
                  <td className={td}>{p.classes.join(', ') || <span className="text-ink-3">—</span>}</td>
                  <td className={td}>{p.machines.join(', ')}</td>
                  <td className={tdr}>{p.orders}</td>
                  <td className={tdr}>{h1(p.kpi.components.R)}</td>
                  <td className={tdr}>{yd(p.kpi.components.Q)}</td>
                  <td className={tdr}><RatioCell r={p.kpi.availability} decimals={1} /></td>
                  <td className={tdr}><RatioCell r={p.kpi.performance} decimals={1} /></td>
                  <td className={tdr}><RatioCell r={p.kpi.quality} decimals={1} /></td>
                  <td className={tdr}><RatioCell r={p.kpi.oee} decimals={1} /></td>
                  <td className={tdr}>{h1(p.lostHours)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
    </Card>
  );
}

// Orders ------------------------------------------------------------------------------------------------------

export function OrdersCard({ orders, program, onClearProgram, onOpen }: { orders: FlameOrder[]; program: string | null; onClearProgram: () => void; onOpen: (o: FlameOrder) => void }) {
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return orders
      .filter((o) => program === null || (o.program ?? '') === program)
      .filter((o) => !term || [o.order_num, o.stock_item, o.program, o.workloss_class].some((v) => (v ?? '').toLowerCase().includes(term)))
      .sort((a, b) => (b.lostHours ?? 0) - (a.lostHours ?? 0));
  }, [orders, program, q]);
  const columns: ColumnDef<FlameOrder, unknown>[] = [
    { header: 'Machine', accessorKey: 'machine', size: 80 },
    { header: 'Order', accessorKey: 'order_num' },
    { header: 'Item', accessorKey: 'stock_item' },
    { header: 'Program', id: 'program', accessorFn: (o) => o.program ?? '', cell: (c) => c.row.original.program ?? <span className="text-ink-3">—</span> },
    { header: 'Class', id: 'class', accessorFn: (o) => o.workloss_class ?? '', cell: (c) => c.row.original.workloss_class ?? <span className="text-ink-3">—</span> },
    { header: 'Run dates', id: 'dates', accessorFn: (o) => o.first_date, cell: (c) => <span className="tabular">{c.row.original.first_date === c.row.original.last_date ? c.row.original.first_date : `${c.row.original.first_date} – ${c.row.original.last_date.slice(5)}`}</span> },
    { header: 'Run h', id: 'run', meta: { align: 'right' }, accessorFn: (o) => o.kpi.components.R ?? -1, cell: (c) => h1(c.row.original.kpi.components.R) },
    { header: 'Unplanned down h', id: 'down', meta: { align: 'right' }, accessorFn: (o) => lossCascade(o.kpi).hours.availabilityLoss ?? -1, cell: (c) => h1(lossCascade(c.row.original.kpi).hours.availabilityLoss) },
    { header: 'Yards run', id: 'yards', meta: { align: 'right' }, accessorFn: (o) => o.kpi.components.Q ?? -1, cell: (c) => yd(c.row.original.kpi.components.Q) },
    { header: 'A', id: 'a', meta: { align: 'right' }, accessorFn: (o) => o.kpi.availability.value ?? -1, cell: (c) => <RatioCell r={c.row.original.kpi.availability} decimals={1} /> },
    { header: 'P', id: 'p', meta: { align: 'right' }, accessorFn: (o) => o.kpi.performance.value ?? -1, cell: (c) => <RatioCell r={c.row.original.kpi.performance} decimals={1} /> },
    { header: 'Q', id: 'q', meta: { align: 'right' }, accessorFn: (o) => o.kpi.quality.value ?? -1, cell: (c) => <RatioCell r={c.row.original.kpi.quality} decimals={1} /> },
    { header: 'OEE', id: 'oee', meta: { align: 'right' }, accessorFn: (o) => o.kpi.oee.value ?? -1, cell: (c) => <RatioCell r={c.row.original.kpi.oee} decimals={1} /> },
    { header: 'Lost h', id: 'lost', meta: { align: 'right' }, accessorFn: (o) => o.lostHours ?? -1, cell: (c) => h1(c.row.original.lostHours) },
    {
      header: 'Flags', id: 'flags', accessorFn: (o) => o.kpi.flags.performanceOver100 + o.kpi.flags.oeeOver100 + Object.values(o.kpi.missing).reduce((a, n) => a + n, 0),
      cell: (c) => {
        const k = c.row.original.kpi;
        const blanks = k.missing.Q + k.missing.S + k.missing.F;
        return (
          <span className="flex gap-1">
            {k.flags.performanceOver100 ? <Badge tone="warn" title="Days with StdHours above RunHours">P &gt; 100%</Badge> : null}
            {blanks ? <Badge tone="outline" title="Blank QtyRun, StdHours or FQRun on some days">Blanks</Badge> : null}
            {k.flags.nonpositiveRunHours ? <Badge tone="outline" title="RunHours 0 or below on some days">Run ≤ 0</Badge> : null}
          </span>
        );
      },
    },
  ];
  return (
    <Card>
      <CardHeader
        title="Orders"
        description="One row per machine, order and item. Largest lost time (planned − productive hours) first; select an order for its days, downtime and source rows."
        actions={
          <div className="flex items-center gap-2">
            {program !== null ? (
              <Badge tone="outline" className="h-6">
                Program: {program || 'No program'}
                <button type="button" aria-label="Clear program filter" onClick={onClearProgram} className="ml-0.5 text-ink-3 hover:text-ink"><X size={11} /></button>
              </Badge>
            ) : null}
            <label className="flex h-7 items-center gap-1.5 rounded-(--r-button) border border-line bg-surface-2 px-2 text-xs">
              <Search size={12} className="text-ink-3" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order, item, program" className="w-40 bg-transparent outline-none" aria-label="Search orders" />
            </label>
          </div>
        }
      />
      <div className="p-4 pt-3">
        <DataTable data={rows} columns={columns} rowKey={(o) => `${o.machine}|${o.order_num}|${o.stock_item ?? ''}`} onRowClick={onOpen} maxHeight="560px" dense />
        <p className="mt-2 text-2xs text-ink-3">{rows.length} of {orders.length} orders. A, P, Q and OEE of an order use the sums of its days; P over 100% means StdHours above RunHours, kept as reported.</p>
      </div>
    </Card>
  );
}

// Shifts (preliminary) ----------------------------------------------------------------------------------------

export function ShiftsCard({ oee, events, crew }: { oee: OeeRowLite[]; events: EventLite[]; crew: CrewRow[] }) {
  const clock = useSettings().data?.eventClock ?? 'us_central';
  const [group, setGroup] = usePageSession<ShiftGroup>('flame.shifts.group', 'shift');
  const { rows, unallocated } = useMemo(() => shiftAllocation(oee, events, clock, crew, group), [oee, events, clock, crew, group]);
  const noCrew = group !== 'shift' && rows.every((r) => ['Unassigned', 'Not tracked', 'Unknown time'].includes(r.group));
  return (
    <Card>
      <CardHeader
        title="By shift"
        description={`Event time from the machine event log, each event in the shift where it started (event clock: ${clock === 'us_central' ? 'US Central time, converted to the plant clock' : 'plant time'}; Day 07:00–19:00). Standard hours and yards are shared out by each order's running time per shift that day.`}
        actions={
          <>
            <Segmented label="Group by" value={group} onChange={setGroup} options={[{ value: 'shift', label: 'Shift' }, { value: 'supervisor', label: 'Supervisor' }, { value: 'leader', label: 'Leader' }]} />
            <KpiStatusBadge id="flame_shifts" />
          </>
        }
      />
      <div className="overflow-x-auto p-4 pt-3">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className={th}>{group === 'shift' ? 'Shift' : group === 'supervisor' ? 'Supervisor' : 'Leader'}</th>
              <th className={thr}>Run h</th>
              <th className={thr}>Unplanned down h</th>
              <th className={thr}>Planned stops h</th>
              <th className={thr}>Availability</th>
              <th className={thr}>Performance</th>
              <th className={thr}>Quality</th>
              <th className={thr}>OEE</th>
              <th className={thr}>Yards run</th>
              <th className={thr}>Good yd</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.group}>
                <td className={td}>{r.group}</td>
                <td className={tdr}>{h1(r.runHours)}</td>
                <td className={tdr}>{h1(r.unplannedHours)}</td>
                <td className={tdr}>{h1(r.plannedStopHours)}</td>
                <td className={tdr}><RatioCell r={r.kpi.availability} decimals={1} /></td>
                <td className={tdr}><RatioCell r={r.kpi.performance} decimals={1} /></td>
                <td className={tdr}><RatioCell r={r.kpi.quality} decimals={1} /></td>
                <td className={tdr}><RatioCell r={r.kpi.oee} decimals={1} /></td>
                <td className={tdr}>{yd(r.yardsRun)}</td>
                <td className={tdr}>{yd(r.goodYards)}</td>
              </tr>
            ))}
            {unallocated.rows ? (
              <tr className="text-ink-3">
                <td className={td} title="OEE rows whose order has no running event that day (for example RunHours 0, or the run-hours alert in Productivity Data › Reconciliation)">{UNASSIGNED} ({unallocated.rows} OEE rows)</td>
                <td className={tdr} colSpan={7}>Kept apart so totals add up</td>
                <td className={tdr}>{yd(unallocated.yardsRun)}</td>
                <td className={tdr}>{yd(unallocated.goodYards)}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
        {noCrew ? <p className="mt-2 text-2xs text-ink-3">No crew is on file for these dates: add the shift schedule in Settings › Personnel Management.</p> : null}
      </div>
    </Card>
  );
}
