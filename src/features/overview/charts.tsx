import { chartCurve } from '@/components/charts/chart-preferences';
import { useChartMotion } from '@/features/motion/scope';
import { GlobalBar } from '@/components/charts/global-bar';
import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { axisTick, ChartTooltipCard, gridStroke, machineColor, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { axisScale } from '@/components/charts/scales';
import { Card, CardHeader } from '@/components/ui/card';
import { Segmented } from '@/components/ui/segmented';
import type { DailyPoint, OverviewData } from '@/services/overview.service';
import { date, money, pct, shortDate } from '@/utils/format';

/** Above target on the unrounded values; a negative rate (a gain) is never above target. */
const isAbove = (p: { rate: number | null; target: number | null }) => p.rate !== null && p.rate >= 0 && p.target !== null && p.rate > p.target;

/** Rate point: line colour, or the above-target colour of the style (rate view, where no bar carries it). */
function RateDot(p: { cx?: number; cy?: number; payload?: { rate: number | null; target: number | null }; index?: number }) {
  const r = p.payload;
  if (p.cx === undefined || p.cy === undefined || !r || r.rate === null) return <g key={p.index} />;
  const above = isAbove(r);
  return <circle key={p.index} cx={p.cx} cy={p.cy} r={above ? 4.5 : 3} fill={above ? 'var(--chart-over)' : 'var(--chart-line)'} stroke="var(--surface)" strokeWidth={1.5} />;
}

/** Bar colour: the series colour, the above-target colour when the rate of that period is above target. */
const barFill = (p: { net: number | null; rate: number | null; target: number | null }) =>
  (p.net ?? 0) < 0 ? 'var(--series-neutral)' : isAbove(p) ? 'var(--chart-over)' : 'var(--series-1)';

type Mode = 'amount' | 'rate';
const MODES: { value: Mode; label: string }[] = [
  { value: 'amount', label: 'Amount' },
  { value: 'rate', label: 'Rate' },
];

const moneyAxis = (v: number) => money(v, { compact: true });
const pctAxis = (v: number) => pct(v, 1);

export function DailyTrendCard({ data }: { data: OverviewData }) {
  const chartMotion = useChartMotion();
  const [mode, setMode] = useState<Mode>('amount');
  const segs = data.targets.segments;
  const targetText = segs.length === 0 ? '' : segs.length === 1 ? `, target ≤ ${pct(segs[0]!.targetRate)}` : `, target changes on ${segs.slice(1).map((x) => shortDate(x.from)).join(', ')}`;
  const points = data.daily;
  const dense = points.length > 45;
  const rateScale = axisScale(points.flatMap((p) => [p.rate, p.target]));
  const rateAxis = { domain: rateScale.domain, ticks: rateScale.ticks };

  const tooltip = (props: RechartsTooltipProps<DailyPoint>) => {
    const p = props.payload?.[0]?.payload;
    if (!props.active || !p) return null;
    return (
      <ChartTooltipCard
        title={date(p.date, 'EEE, MMM d')}
        rows={
          p.rate === null
            ? [{ label: 'Production', value: 'None' }]
            : [
                { label: 'Net Workloss', value: money(p.net), color: isAbove(p) ? 'var(--chart-over)' : 'var(--series-1)' },
                { label: 'Workloss Rate', value: pct(p.rate), color: 'var(--chart-line)' },
                { label: 'Finished goods cost', value: money(p.fgc) },
              ]
        }
        note={p.target !== null && p.rate !== null ? (p.rate <= p.target ? `On target (≤ ${pct(p.target)})` : `Above the ${pct(p.target)} target`) : undefined}
      />
    );
  };

  return (
    <Card className="col-span-12 xl:col-span-8">
      <CardHeader
        title="Daily Workloss trend"
        description={mode === 'amount' ? `Net Workloss per production day${targetText}; days above target in the highlight colour` : `Workloss Rate per day${targetText}; points above target in the highlight colour`}
        actions={<Segmented label="Daily trend measure" value={mode} options={MODES} onChange={setMode} />}
      />
      <div className="h-[248px] px-2 pt-3 pb-2">
        <ResponsiveContainer width="100%" height="100%">
          {mode === 'amount' ? (
            <BarChart data={points} margin={{ top: 8, right: 12, left: 4, bottom: 0 }} barCategoryGap={dense ? 1 : 3}>
              <CartesianGrid vertical={false} stroke={gridStroke} />
              <XAxis dataKey="date" tickFormatter={(d: string) => shortDate(d)} tick={axisTick} tickLine={false} axisLine={false} minTickGap={28} />
              <YAxis tickFormatter={moneyAxis} tick={axisTick} tickLine={false} axisLine={false} width={52} />
              <Tooltip content={tooltip} cursor={{ fill: 'var(--surface-3)' }} />
              <ReferenceLine y={0} stroke="var(--line-strong)" />
              <Bar shape={<GlobalBar />}  dataKey="net" radius={[3, 3, 0, 0]} maxBarSize={18} {...chartMotion}>
                {points.map((p) => (
                  <Cell key={p.date} fill={barFill(p)} />
                ))}
              </Bar>
            </BarChart>
          ) : (
            <LineChart data={points} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={gridStroke} />
              <XAxis dataKey="date" tickFormatter={(d: string) => shortDate(d)} tick={axisTick} tickLine={false} axisLine={false} minTickGap={28} />
              <YAxis {...rateAxis} interval={0} tickFormatter={pctAxis} tick={axisTick} tickLine={false} axisLine={false} width={44} />
              <Tooltip content={tooltip} cursor={{ stroke: 'var(--line-strong)' }} />
              <Line dataKey="target" type="stepAfter" stroke="var(--target)" strokeDasharray="4 4" strokeWidth={1.5} dot={false} activeDot={false} connectNulls={false} {...chartMotion} />
              <Line type={chartCurve()} dataKey="rate" stroke="var(--chart-line)" strokeWidth={2} dot={RateDot} activeDot={{ r: 4, fill: 'var(--chart-line)', stroke: 'var(--surface)', strokeWidth: 2 }} connectNulls {...chartMotion} />
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

export function MonthlyTrendCard({ data }: { data: OverviewData }) {
  const chartMotion = useChartMotion();
  const [mode, setMode] = useState<Mode>('amount');
  const points = data.monthly.map((m) => ({ ...m, label: date(`${m.month}-01`, 'MMM yyyy'), partial: m.month === data.mtd.month }));
  type P = (typeof points)[number];

  const tooltip = (props: RechartsTooltipProps<P>) => {
    const p = props.payload?.[0]?.payload;
    if (!props.active || !p) return null;
    return (
      <ChartTooltipCard
        title={date(`${p.month}-01`, 'MMMM yyyy')}
        rows={[
          { label: 'Net Workloss', value: money(p.net), color: isAbove(p) ? 'var(--chart-over)' : 'var(--series-1)' },
          { label: 'Workloss Rate', value: pct(p.rate), color: 'var(--chart-line)' },
          { label: 'Target', value: p.target === null ? 'None' : `≤ ${pct(p.target)}` },
        ]}
        note={p.partial ? `Month to date through ${shortDate(data.mtd.to)}` : undefined}
      />
    );
  };

  return (
    <Card className="col-span-12 lg:col-span-6">
      <CardHeader
        title="Monthly Workloss trend"
        description="Up to six months; last month partial. Months above target in the highlight colour."
        actions={<Segmented label="Monthly trend measure" value={mode} options={MODES} onChange={setMode} />}
      />
      <div className="h-[220px] px-2 pt-3 pb-2">
        <ResponsiveContainer width="100%" height="100%">
          {mode === 'amount' ? (
            <BarChart data={points} margin={{ top: 8, right: 12, left: 4, bottom: 0 }} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke={gridStroke} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={moneyAxis} tick={axisTick} tickLine={false} axisLine={false} width={52} />
              <Tooltip content={tooltip} cursor={{ fill: 'var(--surface-3)' }} />
              <Bar shape={<GlobalBar />}  dataKey="net" radius={[4, 4, 0, 0]} maxBarSize={44} {...chartMotion}>
                {points.map((p) => (
                  <Cell key={p.month} fill={barFill(p)} fillOpacity={p.partial ? 0.45 : 1} />
                ))}
              </Bar>
            </BarChart>
          ) : (
            <LineChart data={points} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={gridStroke} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={pctAxis} tick={axisTick} tickLine={false} axisLine={false} width={44} />
              <Tooltip content={tooltip} cursor={{ stroke: 'var(--line-strong)' }} />
              <Line dataKey="target" type="stepAfter" stroke="var(--target)" strokeDasharray="4 4" strokeWidth={1.5} dot={false} activeDot={false} {...chartMotion} />
              <Line type={chartCurve()} dataKey="rate" stroke="var(--chart-line)" strokeWidth={2} dot={RateDot} {...chartMotion} />
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

export function FlameComparisonCard({ data, machineOrder }: { data: OverviewData; machineOrder: Map<number, number> }) {
  const chartMotion = useChartMotion();
  const machines = data.flame.machines;
  const points = data.flame.weeks.map((w) => ({ week: w.week, ...Object.fromEntries(machines.map((m) => [`m${m.id}`, w.rates[m.id] ?? null])) }));
  type P = (typeof points)[number] & Record<string, number | null | string>;
  const target = data.mtd.target?.targetRate ?? null;
  const scale = axisScale([...data.flame.weeks.flatMap((w) => Object.values(w.rates)), target]);

  const tooltip = (props: RechartsTooltipProps<P>) => {
    const p = props.payload?.[0]?.payload;
    if (!props.active || !p) return null;
    return (
      <ChartTooltipCard
        title={`Week of ${shortDate(p.week)}`}
        rows={machines.map((m) => ({ label: `${m.name} (${m.code})`, value: pct(p[`m${m.id}`] as number | null), color: machineColor(machineOrder.get(m.id) ?? 0) }))}
      />
    );
  };

  return (
    <Card className="col-span-12 lg:col-span-6">
      <CardHeader title="Flame 1 vs Flame 2" description="Weekly Workloss Rate by flame laminator" />
      <div className="flex flex-wrap gap-x-6 gap-y-2 px-4 pt-3">
        {machines.length === 0 ? <p className="text-xs text-ink-3">No flame machines in the selection.</p> : null}
        {machines.map((m) => (
          <div key={m.id} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: machineColor(machineOrder.get(m.id) ?? 0) }} />
            <div className="leading-tight">
              <p className="text-xs text-ink-2">
                {m.name} <span className="text-ink-3">{m.code}</span>
              </p>
              <p className="text-sm font-medium tabular">
                {pct(m.rate)} <span className="text-xs font-normal text-ink-3">{money(m.net)}</span>
              </p>
            </div>
          </div>
        ))}
      </div>
      <div className="h-[176px] px-2 pt-2 pb-2">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={gridStroke} />
            <XAxis dataKey="week" tickFormatter={(d: string) => shortDate(d)} tick={axisTick} tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis domain={scale.domain} ticks={scale.ticks} interval={0} tickFormatter={pctAxis} tick={axisTick} tickLine={false} axisLine={false} width={44} />
            <Tooltip content={tooltip} cursor={{ stroke: 'var(--line-strong)' }} />
            {target !== null ? <ReferenceLine y={target} stroke="var(--target)" strokeDasharray="4 4" /> : null}
            {machines.map((m) => (
              <Line type={chartCurve()}
                key={m.id}
                dataKey={`m${m.id}`}
                name={m.name}
                stroke={machineColor(machineOrder.get(m.id) ?? 0)}
                strokeWidth={2}
                dot={{ r: 3, strokeWidth: 2, stroke: 'var(--surface)', fill: machineColor(machineOrder.get(m.id) ?? 0) }}
                activeDot={{ r: 4.5, stroke: 'var(--surface)', strokeWidth: 2 }}
                {...chartMotion}
                connectNulls
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
