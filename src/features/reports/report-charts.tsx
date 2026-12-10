import { labelIndex } from '@/components/charts/value-label-geometry';
import { ValueLabel } from '@/components/charts/value-label';
import { chartCurve } from '@/components/charts/chart-preferences';
import { GlobalBar } from '@/components/charts/global-bar';
import { ExternalLink, Plus } from 'lucide-react';
import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { planComboLabels, tickInterval } from '@/components/charts/combo-labels';
import { useElementWidth } from '@/hooks/use-element-width';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { alignedAxes } from '@/components/charts/scales';
import { formatCell } from '@/services/reports/format';
import { splitProgramLabel } from '@/services/reports/program-label';
import type { BarItem, ComboChart, ComboPoint, Drill, FocusCardModel, Tone, ValueFormat } from '@/services/reports/model';
import { cn } from '@/utils/cn';

export const TONE_TEXT: Record<Tone, string> = { good: 'text-good-ink', bad: 'text-bad-ink', neutral: 'text-ink-2' };
const TONE_BOX: Record<Tone, string> = { good: 'border-good/40 bg-good-soft text-good-ink', bad: 'border-bad/40 bg-bad-soft text-bad-ink', neutral: 'border-line bg-surface-2 text-ink-2' };

function axisLabel(v: number, f: ValueFormat): string {
  if (f === 'pct' || f === 'pct1') return `${(v * 100).toFixed(Math.abs(v) < 0.1 ? 1 : 0)}%`;
  const a = Math.abs(v);
  const t = a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k` : a.toFixed(0);
  return `${v < 0 ? '−' : ''}$${t}`;
}

/** Category label on up to two lines: "23-Nov | 2 orders" and "30-Nov WTD" break before the second part. */
function TwoLineTick(props: { x?: number | string; y?: number | string; payload?: { value?: unknown } }) {
  const x = Number(props.x);
  const y = Number(props.y);
  const text = String(props.payload?.value ?? '');
  const m = text.match(/^(.*?)(?: \| | (?=(?:MTD|WTD)$))(.*)$/);
  const [a, b] = m ? [m[1]!, m[2]!] : [text, ''];
  return (
    <text x={x} y={y + 10} textAnchor="middle" fontSize={10} fill="var(--ink-3)">
      <tspan x={x}>{a}</tspan>
      {b ? (
        <tspan x={x} dy={12}>
          {b}
        </tspan>
      ) : null}
    </text>
  );
}

/** A rate above its target, judged on the unrounded values (a negative rate is never above target). */
function isAbove(p: { line: number | null; target?: number | null }): boolean {
  return p.target != null && p.line != null && p.line >= 0 && p.line > p.target;
}

const COMBO_MARGIN = { top: 30, right: 8, left: 8, bottom: 8 };
const COMBO_AXES = { left: 50, right: 42, x: 34 };

/**
 * Columns for an amount on the left axis and the rate as a labelled line on the right axis. The axes share their
 * zero line and gridlines. A column whose rate is above target is drawn in the above-target colour of the style;
 * labels stay in interface ink and never overlap (planComboLabels). A running period is drawn lighter with a
 * hollow point. The chart always fits its card: no horizontal scrolling.
 */
export function ComboView({ chart, height = 260 }: { chart: ComboChart; height?: number }) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  if (!chart.points.length) return <p className="py-8 text-center text-xs text-ink-3">No data in this period.</p>;
  const axes = alignedAxes(
    chart.points.map((p) => p.bar),
    chart.points.flatMap((p) => [p.line, p.target ?? null]),
    4,
  );
  const rows = chart.points.map((p, i) => ({ ...p, i, lineValue: p.line, above: isAbove(p) }));
  const hasTarget = chart.points.some((p) => p.target != null);
  const drawH = height - 22;
  const plan = planComboLabels(
    rows.map((r) => ({
      bar: r.bar,
      rate: r.line,
      barText: axisLabel(r.bar, chart.bar.format),
      rateText: r.line == null ? '' : formatCell(r.line, chart.line.format),
      above: r.above,
    })),
    { width, height: drawH, margin: COMBO_MARGIN, leftAxisWidth: COMBO_AXES.left, rightAxisWidth: COMBO_AXES.right, xAxisHeight: COMBO_AXES.x, leftDomain: axes.left.domain, rightDomain: axes.right.domain },
  );
  const plotWidth = width - COMBO_MARGIN.left - COMBO_MARGIN.right - COMBO_AXES.left - COMBO_AXES.right;
  const tooltip = ({ active, payload }: RechartsTooltipProps<ComboPoint>) => {
    const p = payload?.[0]?.payload;
    if (!active || !p) return null;
    const above = isAbove(p);
    return (
      <ChartTooltipCard
        title={p.label}
        rows={[
          { label: chart.bar.label, value: formatCell(p.bar, chart.bar.format), color: above ? 'var(--chart-over)' : 'var(--series-1)' },
          { label: chart.line.label, value: formatCell(p.line, chart.line.format), color: 'var(--chart-line)' },
        ]}
        note={p.target != null && p.line != null && p.line >= 0 ? `Target: ${formatCell(p.target, chart.line.format)} · ${above ? 'Above target' : 'On target'}` : p.partial ? 'Partial period: still running.' : undefined}
      />
    );
  };
  return (
    <div ref={ref} className="min-w-0" style={{ height }}>
      <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-ink-3">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px] bg-series-1" /> {chart.bar.label}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-[var(--chart-line)]" /> {chart.line.label}
        </span>
        {hasTarget ? (
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--chart-over)]" /> Above target
          </span>
        ) : null}
        {chart.points.some((p) => p.partial) ? (
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-series-1 opacity-35" /> Partial
          </span>
        ) : null}
      </div>
      {width > 0 ? (
        <ComposedChart width={width} height={drawH} data={rows} margin={COMBO_MARGIN} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke={gridStroke} />
          <XAxis dataKey="label" tick={TwoLineTick} tickLine={false} axisLine={false} interval={tickInterval(plotWidth, rows.length, 46)} height={COMBO_AXES.x} />
          <YAxis yAxisId="a" domain={axes.left.domain} ticks={axes.left.ticks} interval={0} tickFormatter={(v: number) => axisLabel(v, chart.bar.format)} tick={axisTick} tickLine={false} axisLine={false} width={COMBO_AXES.left} />
          <YAxis yAxisId="r" orientation="right" domain={axes.right.domain} ticks={axes.right.ticks} interval={0} tickFormatter={(v: number) => axisLabel(v, chart.line.format)} tick={axisTick} tickLine={false} axisLine={false} width={COMBO_AXES.right} />
          <ReferenceLine yAxisId="a" y={0} stroke="var(--line-strong)" />
          <Tooltip content={tooltip} cursor={{ fill: 'var(--surface-3)', opacity: 0.5 }} />
          <Bar shape={<GlobalBar />} yAxisId="a" dataKey="bar" maxBarSize={44} radius={[5, 5, 0, 0]} isAnimationActive={false}>
            {rows.map((r) => (
              <Cell key={r.i} fill={r.bar < 0 ? 'var(--series-neutral)' : r.above ? 'var(--chart-over)' : 'var(--series-1)'} fillOpacity={r.partial ? 0.35 : 1} />
            ))}
            <LabelList
              dataKey="bar"
              content={(p) => {
                const at = plan.bar[labelIndex(p)];
                return at && typeof p.value === 'number' ? <ValueLabel data={p} cy={at.cy} text={axisLabel(p.value, chart.bar.format)} /> : null;
              }}
            />
          </Bar>
          <Line
            type={chartCurve()}
            yAxisId="r"
            dataKey="lineValue"
            className="glow-line"
            stroke="var(--chart-line)"
            strokeWidth={2.25}
            connectNulls
            isAnimationActive={false}
            dot={(p: { cx?: number; cy?: number; index?: number; payload?: (typeof rows)[number] }) =>
              p.cx === undefined || p.cy === undefined || p.payload?.lineValue == null ? (
                <g key={p.index} />
              ) : (
                <circle key={p.index} cx={p.cx} cy={p.cy} r={3.5} fill={p.payload.partial ? 'var(--surface)' : p.payload.above ? 'var(--chart-over)' : 'var(--chart-line)'} stroke={p.payload.partial ? (p.payload.above ? 'var(--chart-over)' : 'var(--chart-line)') : 'var(--surface)'} strokeWidth={2} />
              )
            }
            activeDot={{ r: 5, fill: 'var(--chart-line)', stroke: 'var(--surface)', strokeWidth: 2 }}
          >
            <LabelList
              dataKey="line"
              content={(p) => {
                const at = plan.rate[labelIndex(p)];
                return at && p.value != null ? <ValueLabel data={p} rate cy={at.cy} text={formatCell(Number(p.value), chart.line.format)} /> : null;
              }}
            />
          </Line>
        </ComposedChart>
      ) : null}
    </div>
  );
}

/** Horizontal bars; the item in focus in the accent colour. Items with a drill target are buttons. */
export function BarsView({ items, format, markerFormat, onDrill, half }: { items: BarItem[]; format: ValueFormat; markerFormat?: ValueFormat; onDrill?: (d: Drill) => void; half?: boolean }) {
  const max = Math.max(1, ...items.map((x) => Math.max(0, x.value)));
  const anyHighlight = items.some((i) => i.highlight);
  if (!items.length) return <p className="text-xs text-ink-3">Nothing to report.</p>;
  return (
    <ul className="space-y-1">
      {items.map((it) => {
        const body = (
          <>
            <span className={cn('min-w-0 whitespace-normal break-words', it.highlight ? 'font-semibold text-ink' : 'text-ink-2')}>
              {splitProgramLabel(it.label).name}
              {splitProgramLabel(it.label).classLabel ? <span className="block text-xs font-semibold text-ink">{splitProgramLabel(it.label).classLabel}</span> : null}
              {it.sub ? <span className="ml-1.5 text-2xs font-normal text-ink-2">{splitProgramLabel(it.label).classLabel && it.sub.startsWith(splitProgramLabel(it.label).classLabel+' | ') ? it.sub.slice(splitProgramLabel(it.label).classLabel.length+3) : it.sub}</span> : null}
            </span>
            <span className="relative h-3 overflow-hidden rounded-full bg-surface-3">
              <span
                className={cn('absolute inset-y-0 left-0 rounded-full', anyHighlight && !it.highlight ? 'bg-series-neutral' : 'wms-horizontal-bar bg-gradient-to-r from-series-1/75 to-series-1')}
                style={{ width: `${(Math.max(0, it.value) / max) * 100}%` }}
              />
            </span>
            <span className="text-right tabular">{formatCell(it.value, format)}</span>
            <span className="text-right text-2xs text-ink-3 tabular">{markerFormat && it.marker !== undefined && it.marker !== null ? formatCell(it.marker, markerFormat) : ''}</span>
          </>
        );
        const grid = cn('grid w-full items-center gap-3 rounded-md px-1.5 py-1 text-xs', half ? 'grid-cols-[5.5rem_minmax(4rem,1fr)_5rem_3.25rem]' : 'grid-cols-[minmax(0,2fr)_minmax(2rem,1fr)_5.5rem_3.5rem]');
        return (
          <li key={it.label}>
            {it.drill && onDrill ? (
              <button type="button" onClick={() => onDrill(it.drill!)} className={cn(grid, 'text-left hover:bg-surface-2', it.highlight && 'bg-surface-2')} aria-pressed={it.highlight}>
                {body}
              </button>
            ) : (
              <div className={grid}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Focus card: one program and defect with its last production days, root cause, actions and orders. */
export function FocusView({ card: c, note, onDrill }: { card: FocusCardModel; note?: string; onDrill?: (d: Drill) => void }) {
  const program=splitProgramLabel(c.program);
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface-2/40">
      <div className="flex flex-wrap items-start gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-2xs font-semibold tracking-wide text-accent-strong uppercase">{c.eyebrow}</p>
          <p className="mt-0.5 whitespace-normal break-words text-[15px] font-semibold">{program.name}</p>
          {program.classLabel ? <p className="mt-0.5 text-xs font-semibold text-ink">{program.classLabel}</p> : null}
          <p className="text-2xs text-ink-3">{c.context}</p>
        </div>
        <div className="text-right">
          <span className={cn('inline-block rounded-full border px-2.5 py-1 text-2xs font-semibold uppercase', TONE_BOX[c.trend.tone])}>{c.trend.text}</span>
          <p className="mt-1 text-2xs text-ink-3">Latest 2 vs previous 2 production days</p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 px-4 pt-3">
        {c.metrics.map((k) => (
          <div key={k.label} className="rounded-lg border border-line bg-surface px-3 py-2">
            <p className="text-2xs text-ink-3">{k.label}</p>
            <p className="text-base font-semibold tabular">{formatCell(k.value, k.format)}</p>
            {k.sub ? <p className="truncate text-2xs text-ink-3">{k.sub}</p> : null}
          </div>
        ))}
      </div>
      <div className="grid gap-4 px-4 py-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div>
          <p className="mb-1 text-xs font-medium">Last {c.chart.points.length} production days</p>
          <ComboView chart={c.chart} height={240} />
        </div>
        <div className="space-y-3 text-xs">
          <section>
            <p className="mb-1 text-2xs font-semibold tracking-wide text-ink-3 uppercase">Root cause</p>
            <p className={c.investigation ? 'text-ink' : 'text-ink-3'}>{c.rootCause}</p>
            {c.investigation && onDrill ? (
              <button type="button" className="mt-1.5 inline-flex items-center gap-1 text-2xs font-medium text-accent-strong hover:underline" onClick={() => onDrill({ type: 'investigation', id: c.investigation!.id })}>
                <ExternalLink size={11} /> Open {c.investigation.code} to edit the root cause and actions
              </button>
            ) : null}
            {c.start && onDrill ? (
              <button type="button" className="mt-1.5 inline-flex items-center gap-1 text-2xs font-medium text-accent-strong hover:underline" onClick={() => onDrill(c.start!)}>
                <Plus size={11} /> Start an investigation
              </button>
            ) : null}
          </section>
          <section>
            <p className="mb-1 text-2xs font-semibold tracking-wide text-ink-3 uppercase">Corrective actions</p>
            {c.actions.length ? (
              <ul className="space-y-1.5">
                {c.actions.map((a) => (
                  <li key={a.code} className="rounded-md border border-line bg-surface px-2 py-1.5">
                    <p className="flex items-start gap-2">
                      <span className="font-mono text-2xs text-ink-3">{a.code}</span>
                      <span className="flex-1">{a.title}</span>
                      <span className={cn('text-2xs font-semibold uppercase', TONE_TEXT[a.tone])}>{a.status}</span>
                    </p>
                    <p className="text-2xs text-ink-3">
                      Owner: {a.owner}. Due: {a.due}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-3">{c.investigation ? 'No actions yet.' : 'Start an investigation to add actions.'}</p>
            )}
          </section>
        </div>
      </div>
      <div className="overflow-x-auto px-4 pb-3">
        <p className="mb-1 text-2xs font-semibold tracking-wide text-ink-3 uppercase">Orders in the chart days</p>
        <table className="w-full text-xs tabular">
          <thead className="text-2xs text-ink-3">
            <tr className="border-b border-line">
              {c.orders.columns.map((col) => (
                <th key={col.key} className={cn('px-1.5 py-1 font-medium', col.format === 'text' ? 'text-left' : 'text-right')}>
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {c.orders.rows.map((row, i) => (
              <tr key={i} className="border-b border-line/60">
                {c.orders.columns.map((col) => (
                  <td key={col.key} className={cn('px-1.5 py-1 whitespace-nowrap', col.format === 'text' ? 'text-left' : 'text-right')}>
                    {formatCell(row[col.key] ?? null, col.format)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {note ? <p className="mt-2 text-2xs text-ink-3">{note}</p> : null}
      </div>
    </div>
  );
}
