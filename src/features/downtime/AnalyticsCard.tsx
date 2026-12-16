import { useMemo, useState } from 'react';
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { Card, CardHeader } from '@/components/ui/card';
import { Select } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { h1, pct1 } from '@/features/flame/sections';
import type { DayRow, EventListQuery } from '@/repositories/productivity-downtime.repo';
import {
  breakdown, DIMENSION_LABEL, downtimeKpis, frequencyDuration, machineDayHeatmap, METRIC_LABEL, recurrence,
  type BreakdownRow, type DowntimeDimension, type DowntimeMetric, type DowntimeScope,
} from '@/services/productivity/downtime-analytics';
import { NO_REASON } from '@/services/productivity/downtime';
import { cn } from '@/utils/cn';
import { num, shortDate } from '@/utils/format';
import { usePageSession } from '@/hooks/use-page-session';
import {DowntimeHeatSwitch} from './DowntimeChartSwitch';
import type {DowntimeChartEngine} from './downtime-chart-model';

const fmt = (m: DowntimeMetric, v: number | null) => (v === null ? '—' : m === 'hours' ? `${h1(v)} h` : m === 'events' ? num(v) : m === 'average' ? `${(v * 60).toFixed(0)} min` : pct1(v));
const SEQ = ['var(--seq-1)', 'var(--seq-2)', 'var(--seq-3)', 'var(--seq-4)', 'var(--seq-5)', 'var(--seq-6)'];

function Kpis({ rows }: { rows: DayRow[] }) {
  const k = useMemo(() => downtimeKpis(rows), [rows]);
  const tiles: [string, string, string?][] = [
    ['Total downtime', `${h1(k.total)} h`, `${num(k.events)} events`],
    ['Planned', `${h1(k.planned)} h`],
    ['Unplanned', `${h1(k.unplanned)} h`],
    ['Counted in OEE', `${h1(k.includedInOee)} h`, 'Availability or performance loss'],
    ['Excluded from planned time', `${h1(k.excludedFromPpt)} h`],
    ['Average event', k.averageHours === null ? '—' : `${(k.averageHours * 60).toFixed(0)} min`],
    ['Longest event', k.longest ? `${h1(k.longest.hours)} h` : '—', k.longest ? `${k.longest.machine} · ${k.longest.reason} · ${shortDate(k.longest.date)}` : undefined],
    ['Most affected machine', k.mostAffectedMachine?.machine ?? '—', k.mostAffectedMachine ? `${h1(k.mostAffectedMachine.hours)} h unplanned` : undefined],
    ['Most frequent reason', k.mostFrequentReason?.reason ?? '—', k.mostFrequentReason ? `${num(k.mostFrequentReason.events)} events` : undefined],
    ['Highest-impact reason', k.highestImpactReason?.reason ?? '—', k.highestImpactReason ? `${h1(k.highestImpactReason.hours)} h` : undefined],
    ['Production time lost', pct1(k.shareOfProductionTime), 'Downtime counted in OEE ÷ (running + that downtime)'],
  ];
  return (
    <div className="grid gap-2 px-4 pt-3 sm:grid-cols-3 xl:grid-cols-6">
      {tiles.map(([label, value, detail]) => (
        <div key={label} className="min-w-0 rounded-lg border border-line bg-surface-2 px-3 py-2">
          <p className="truncate text-2xs text-ink-3">{label}</p>
          <p className="truncate text-sm font-medium tabular" title={value}>{value}</p>
          {detail ? <p className="truncate text-2xs text-ink-3" title={detail}>{detail}</p> : null}
        </div>
      ))}
    </div>
  );
}

function Ranked({ data, metric, onOpen }: { data: BreakdownRow[]; metric: DowntimeMetric; onOpen?: (b: BreakdownRow) => void }) {
  const max = Math.max(...data.map((d) => d.value ?? 0), 0) || 1;
  return (
    <ul className="space-y-1">
      {data.slice(0, 15).map((b) => (
        <li key={b.key}>
          <button
            type="button"
            disabled={!onOpen}
            onClick={() => onOpen?.(b)}
            className={cn('grid w-full grid-cols-[minmax(0,11rem)_1fr_4.5rem] items-center gap-2 rounded px-1 py-0.5 text-left text-xs', onOpen && 'hover:bg-surface-2')}
            title={`${b.key}: ${h1(b.hours)} h · ${num(b.events)} events · average ${b.average === null ? '—' : `${(b.average * 60).toFixed(0)} min`} · ${pct1(b.share)} of production time`}
          >
            <span className="truncate">{b.key}</span>
            <span className="relative h-2.5 rounded-sm bg-surface-2">
              <span className="absolute inset-y-0 left-0 rounded-[3px] bg-bad/65" style={{ width: `${((b.value ?? 0) / max) * 100}%` }} />
            </span>
            <span className="text-right tabular">{fmt(metric, b.value)}</span>
          </button>
        </li>
      ))}
      {data.length > 15 && <li className="px-1 text-2xs text-ink-3">+{data.length - 15} more</li>}
    </ul>
  );
}

export function DowntimeAnalyticsCard({ rows, onOpen, onMachine,engine='classic' }: { engine?:DowntimeChartEngine;rows: DayRow[]; onOpen: (q: EventListQuery, title: string) => void; onMachine: (m: string) => void }) {
  const [scope, setScope] = usePageSession<DowntimeScope>('downtime.analytics.scope', 'unplanned');
  const [dimension, setDimension] = useState<DowntimeDimension>('reason');
  const [metric, setMetric] = usePageSession<DowntimeMetric>('downtime.analytics.metric', 'hours');
  const data = useMemo(() => breakdown(rows, dimension, metric, scope), [rows, dimension, metric, scope]);
  const points = useMemo(() => frequencyDuration(rows, dimension, scope), [rows, dimension, scope]);
  const heat = useMemo(() => machineDayHeatmap(rows, metric, scope), [rows, metric, scope]);
  const rec = useMemo(() => recurrence(rows, scope === 'all' ? 'all' : scope), [rows, scope]);
  const open =
    dimension === 'reason'
      ? (b: BreakdownRow) => onOpen({ kind: 'reason', reason: b.key === NO_REASON ? null : (b.raw as string | null) }, b.key)
      : dimension === 'standard'
        ? (b: BreakdownRow) => onOpen({ kind: 'standard', standardId: (b.raw as number | null) ?? null }, b.key)
        : dimension === 'machine'
          ? (b: BreakdownRow) => onMachine(String(b.raw))
          : undefined;
  const tooltip = ({ active, payload }: RechartsTooltipProps<(typeof points)[number]>) => {
    const d = active ? payload?.[0]?.payload : undefined;
    if (!d) return null;
    return <ChartTooltipCard title={d.key} rows={[{ label: 'Events', value: num(d.events) }, { label: 'Hours', value: `${h1(d.hours)} h` }, { label: 'Average', value: d.average === null ? '—' : `${(d.average * 60).toFixed(0)} min` }]} />;
  };
  const cellColor = (v: number | undefined) => (v === undefined || heat.max <= 0 ? 'transparent' : SEQ[Math.min(SEQ.length - 1, Math.floor((v / heat.max) * SEQ.length))]);
  return (
    <Card>
      <CardHeader
        title="Downtime analytics"
        description="Pick what to count, how to group it and the metric. Bars open their events (descriptions and standardized reasons) or select the machine. No cost is derived from time."
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <Segmented label="Downtime" value={scope} onChange={setScope} options={[{ value: 'unplanned', label: 'Unplanned' }, { value: 'planned', label: 'Planned' }, { value: 'all', label: 'All' }]} />
            <span className="w-48">
              <Select className="h-7" aria-label="Group by" value={dimension} onChange={(e) => setDimension(e.target.value as DowntimeDimension)}>
                {(Object.keys(DIMENSION_LABEL) as DowntimeDimension[]).map((d) => <option key={d} value={d}>{DIMENSION_LABEL[d]}</option>)}
              </Select>
            </span>
            <Segmented label="Metric" value={metric} onChange={setMetric} options={(Object.keys(METRIC_LABEL) as DowntimeMetric[]).map((m) => ({ value: m, label: METRIC_LABEL[m] }))} />
          </span>
        }
      />
      <Kpis rows={rows} />
      <div className="grid gap-4 p-4 xl:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-medium text-ink">{METRIC_LABEL[metric]} by {DIMENSION_LABEL[dimension].toLowerCase()}</p>
          <Ranked data={data} metric={metric} onOpen={open} />
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-ink">Frequency versus duration</p>
          <ResponsiveContainer width="100%" height={260}>
            <ScatterChart margin={{ top: 8, right: 12, bottom: 18, left: 4 }}>
              <CartesianGrid stroke={gridStroke} />
              <XAxis type="number" dataKey="events" name="Events" tick={axisTick} tickLine={false} axisLine={false} label={{ value: 'Events', position: 'insideBottom', offset: -8, fill: 'var(--ink-3)', fontSize: 11 }} />
              <YAxis type="number" dataKey="hours" name="Hours" tick={axisTick} tickLine={false} axisLine={false} width={48} />
              <ZAxis range={[70, 70]} />
              <Tooltip content={tooltip} cursor={{ strokeDasharray: '3 3' }} />
              <Scatter data={points} fill="var(--series-2)" fillOpacity={0.8} onClick={(p: unknown) => { const d = (p as { payload?: BreakdownRow }).payload; if (d && open) open(d); }} />
            </ScatterChart>
          </ResponsiveContainer>
          <p className="text-2xs text-ink-3">Top right: frequent and long. Many short stops sit to the right and low; rare long ones high and to the left.</p>
        </div>
      </div>
      <div className="grid gap-4 px-4 pb-4 xl:grid-cols-[2fr_1fr]">
        <div className="min-w-0">
          <p className="mb-1 text-xs font-medium text-ink">{METRIC_LABEL[metric]} by machine and day</p>
          <DowntimeHeatSwitch engine={engine} heat={heat} metric={metric} fallback={<><div className="overflow-x-auto">
            <table className="border-separate border-spacing-px text-2xs">
              <tbody>
                {heat.machines.map((m) => (
                  <tr key={m}>
                    <th className="sticky left-0 bg-surface pr-2 text-left font-mono font-normal text-ink-2">{m}</th>
                    {heat.dates.map((d) => {
                      const v = heat.cells[m]?.[d];
                      return <td key={d} className="h-4 w-3 min-w-3 rounded-[2px] bg-surface-2" style={{ background: v === undefined ? undefined : cellColor(v) }} title={`${m} · ${shortDate(d)}: ${fmt(metric, v ?? null)}`} />;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-2xs text-ink-3">{heat.dates.length ? `${shortDate(heat.dates[0]!)} – ${shortDate(heat.dates[heat.dates.length - 1]!)}; darker = more (max ${fmt(metric, heat.max)}).` : 'No downtime in the selection.'}</p></>}/>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-ink">Recurring reasons</p>
          <ul className="space-y-1 text-xs">
            {rec.slice(0, 8).map((r) => (
              <li key={r.reason} className="flex justify-between gap-2">
                <button type="button" className="truncate text-left hover:underline" onClick={() => onOpen({ kind: 'reason', reason: r.raw }, r.reason)}>{r.reason}</button>
                <span className="shrink-0 tabular text-ink-2">{r.days} of {r.ofDays} days · {r.machines} machine{r.machines === 1 ? '' : 's'}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  );
}
