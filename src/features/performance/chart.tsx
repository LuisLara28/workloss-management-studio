import { labelIndex } from '@/components/charts/value-label-geometry';
import { useChartMotion } from '@/features/motion/scope';
import { ValueLabel } from '@/components/charts/value-label';
import { GlobalBar } from '@/components/charts/global-bar';
import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartControls, chartCurve, chartKind, chartSeries, useChartPreferences } from '@/components/charts/chart-preferences';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { planComboLabels } from '@/components/charts/combo-labels';
import { alignedAxes } from '@/components/charts/scales';
import { useElementWidth } from '@/hooks/use-element-width';
import { DAY_STATUS_LABEL, type PerformanceData, type PerformanceRow } from '@/services/performance.service';
import { EVALUATION_LABEL } from '@/services/targets.service';
import { date, money, pct, shortDate } from '@/utils/format';
import { acct } from './format';

/**
 * Net Workloss bars on the dollar axis (left) and Workloss % on the percent axis (right), with the target
 * as a step line that follows each day's target.
 * The Workloss % line joins production days; a dot marks each day with production, so a day without production is
 * skipped rather than drawn as zero. A day above target is shown by its bar in the above-target colour of the
 * style (or by its point, when Net Workloss is drawn without bars); value labels stay in interface ink.
 */
export function PerformanceChart({ data, rateAs, onDay, height = 300 }: { data: PerformanceData; rateAs: 'line' | 'dots'; onDay: (date: string) => void; height?: number }) {
  const chartMotion = useChartMotion();
  const chart = useChartPreferences('performance.28d');
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const amountKind = chartKind(chart.prefs, 'bar');
  const bars = amountKind === 'bar';
  const base = data.rows.map((r) => ({ ...r, netBar: r.orders > 0 ? r.net : null, rate0: r.orders > 0 ? r.rate : null }));
  const dense = base.length > 45;
  // Full range: preserve the actual negative values on both axes.
  const axes = alignedAxes(
    base.map((r) => r.netBar),
    base.flatMap((r) => [r.rate0, r.target]),
  );
  const rows = base.map((r) => ({ ...r, rateValue: r.rate0, above: r.evaluation.status === 'above_target' }));
  const labelRate = (v:unknown) => typeof v==='number'?pct(v,1):'';
  type Row = (typeof rows)[number];
  const margin = { top: chart.prefs.labels ? 32 : 12, right: 16, left: 8, bottom: 18 };
  const drawH = height - 8;
  const plan = planComboLabels(
    rows.map((r) => ({ bar: bars ? r.netBar : null, rate: r.rateValue, barText: r.netBar == null ? '' : money(r.netBar, { compact: true }), rateText: labelRate(r.rateValue), above: r.above })),
    { width, height: drawH, margin, leftAxisWidth: 54, rightAxisWidth: 46, xAxisHeight: 30, leftDomain: axes.left.domain, rightDomain: axes.right.domain },
  );
  /** Rate point: the line colour; above target it takes the above-target colour also when the bar shows it. */
  const pointFill = (r: Row) => (r.above ? 'var(--chart-over)' : 'var(--chart-line)');
  const tooltip = ({ active, payload }: RechartsTooltipProps<PerformanceRow>) => {
    const r = payload?.[0]?.payload;
    if (!active || !r) return null;
    if (r.orders === 0) {
      return <ChartTooltipCard title={date(r.date, 'EEE, MMM d, yyyy')} rows={[{ label: 'Status', value: DAY_STATUS_LABEL[r.status] }]} />;
    }
    const ev = r.evaluation;
    return (
      <ChartTooltipCard
        title={date(r.date, 'EEE, MMM d, yyyy')}
        rows={[
          { label: 'Net Workloss $', value: acct(r.net), color: ev.status === 'above_target' ? 'var(--chart-over)' : 'var(--series-1)' },
          { label: 'Workloss %', value: pct(r.rate), color: 'var(--chart-line)' },
          { label: 'Target', value: r.target === null ? 'None' : `≤ ${pct(r.target)}`, color: 'var(--target)' },
          { label: 'Finished $', value: money(r.finished) },
          { label: 'PreLam $', value: acct(r.preLam) },
          { label: 'Unexplained $', value: `${acct(r.unexplained)} (${pct(r.unexplainedRate, 1)})` },
          { label: 'Orders', value: String(r.orders) },
        ]}
        note={
          r.status === 'incomplete'
            ? `Incomplete data: ${r.issues.join('; ')}`
            : ev.status === 'no_data'
              ? ev.reason === 'negative_rate'
                ? 'Negative Workloss: not counted as on target. Click for daily details.'
                : 'No target in effect'
              : `${EVALUATION_LABEL[ev.status]}, ${ev.gapPp! >= 0 ? '+' : '−'}${Math.abs(ev.gapPp!).toFixed(2)} pp. Click for daily details.`
        }
      />
    );
  };

  return (
    <>
    <ChartControls state={chart} label="Net Workloss style" autoLabel="Bars (combo)" />
    <div className="px-2 pt-2" style={{ height }}>
      <div ref={ref} className="h-full min-w-0">
      {width > 0 ? (
        <ComposedChart
          width={width}
          height={drawH}
          data={rows}
          margin={margin}
          barCategoryGap={dense ? 1 : '22%'}
          onClick={(e: { activeLabel?: string | number } | null) => {
            const d = e?.activeLabel ? String(e.activeLabel) : null;
            if (d && rows.find((r) => r.date === d)?.orders) onDay(d);
          }}
          className="cursor-pointer"
        >
          {chart.prefs.grid ? <CartesianGrid vertical={false} stroke={gridStroke} /> : null}
          <XAxis dataKey="date" tickFormatter={(d: string) => shortDate(d)} tick={axisTick} tickLine={false} axisLine={false} minTickGap={24} height={30} />
          <YAxis yAxisId="usd" domain={axes.left.domain} ticks={axes.left.ticks} interval={0} tickFormatter={(v: number) => money(v, { compact: true })} tick={axisTick} tickLine={false} axisLine={false} width={54} />
          <YAxis yAxisId="pct" orientation="right" domain={axes.right.domain} ticks={axes.right.ticks} interval={0} tickFormatter={(v: number) => pct(v, 1)} tick={axisTick} tickLine={false} axisLine={false} width={46} />
          <ReferenceLine yAxisId="usd" y={0} stroke="var(--line-strong)" />
          <Tooltip content={tooltip} cursor={{ fill: 'var(--surface-3)', opacity: 0.6 }} />
          {bars ? (
            <Bar shape={<GlobalBar />} yAxisId="usd" dataKey="netBar" maxBarSize={22} radius={[7, 7, 7, 7]} {...chartMotion}>
              {rows.map((r) => <Cell key={r.date} fill={(r.net ?? 0) < 0 ? 'var(--series-neutral)' : r.above ? 'var(--chart-over)' : 'var(--series-1)'} fillOpacity={r.status === 'incomplete' ? 0.45 : 1} />)}
              {chart.prefs.labels ? (
                <LabelList
                  dataKey="netBar"
                  content={(p) => {
                    const at = plan.bar[labelIndex(p)];
                    return at && typeof p.value === 'number' ? <ValueLabel data={p} cy={at.cy} text={money(p.value, { compact: true })} /> : null;
                  }}
                />
              ) : null}
            </Bar>
          ) : chartSeries({ kind: amountKind, dataKey: 'netBar', axisId: 'usd', labels: chart.prefs.labels, formatter: (v) => money(v, { compact: true }) })}
          <Line yAxisId="pct" dataKey="target" type="stepAfter" stroke="var(--target)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} activeDot={false} {...chartMotion} />
          <Line
            type={chartCurve()}
            yAxisId="pct"
            dataKey="rateValue"
            className={rateAs === 'line' ? 'glow-line' : undefined}
            stroke={rateAs === 'line' ? 'var(--chart-line)' : 'none'}
            strokeWidth={dense ? 1.75 : 2.25}
            connectNulls
            {...chartMotion}
            activeDot={{ r: rateAs === 'line' ? 4 : 6, fill: 'var(--chart-line)', stroke: 'var(--surface)', strokeWidth: 2 }}
            dot={(p: { cx?: number; cy?: number; payload?: Row; index?: number }) =>
              p.cx === undefined || p.cy === undefined || !p.payload || p.payload.rateValue == null ? (
                <g key={p.index} />
              ) : (
                <circle key={p.index} cx={p.cx} cy={p.cy} r={rateAs === 'line' ? 3 : dense ? 3 : 4.5} fill={pointFill(p.payload)} stroke="var(--surface)" strokeWidth={rateAs === 'line' ? 1.5 : 2} />
              )
            }
          >
            {chart.prefs.labels ? (
              <LabelList
                dataKey="rateValue"
                content={(p) => {
                  const at = plan.rate[labelIndex(p)];
                  return at ? <ValueLabel data={p} rate cy={at.cy} text={labelRate(p.value)} /> : null;
                }}
              />
            ) : null}
          </Line>
        </ComposedChart>
      ) : null}
      </div>
    </div>
    </>
  );
}

export function ChartLegend({ rateAs }: { rateAs: 'line' | 'dots' }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-ink-3">
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-[3px] bg-series-1" /> Net Workloss $ (left axis)
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--chart-over)]" /> Above target
      </span>
      <span className="flex items-center gap-1.5">
        {rateAs === 'line' ? <span className="h-0.5 w-4 rounded bg-[var(--chart-line)]" /> : <span className="h-2 w-2 rounded-full bg-[var(--chart-line)]" />}
        Workloss % (right axis{rateAs === 'line' ? '; joins production days' : ''})
      </span>
      <span className="flex items-center gap-1.5">
        <span className="w-4 border-t-[1.5px] border-dashed border-[var(--target)]" /> Target
      </span>
    </div>
  );
}
