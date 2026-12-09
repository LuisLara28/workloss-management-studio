import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, XAxis, YAxis } from 'recharts';
import { planComboLabels } from '@/components/charts/combo-labels';
import { GlobalBar } from '@/components/charts/global-bar';
import { ValueLabel } from '@/components/charts/value-label';
import { labelIndex } from '@/components/charts/value-label-geometry';
import { BAR_STYLES, HERO_STYLES, LINE_STYLES, useAppearance } from '@/features/appearance/appearance';
import { useElementWidth } from '@/hooks/use-element-width';

const labels = { solid: 'Solid rounded', gradient: 'Gradient', glass: 'Frosted glass', striped: 'Striped', segmented: 'Segmented', dots: 'Dot matrix', lollipop: 'Lollipop' } as const;
const heroLabels = { area: 'Area', bar: 'Bars', dots: 'Dots', line: 'Line', matrix: 'Dot matrix' } as const;
const lineLabels = { straight: 'Straight', smooth: 'Smooth' } as const;

/**
 * Illustrative values only (no plant data, no real target): an amount per column and a rate with a reference line.
 * Two columns sit above the reference so the preview shows the above-target colour of the current style.
 */
const SAMPLE = [32, 58, 46, 80, 66, 94, 53, 75, 60, 84, 48, 69].map((bar, i) => ({ i, label: `D${i + 1}`, bar, rate: [42, 47, 40, 55, 50, 68, 44, 52, 49, 63, 41, 46][i]! }));
const REFERENCE = 58;
const MARGIN = { top: 26, right: 6, left: 6, bottom: 4 };
const DOMAIN_BAR = [0, 120] as const;
const DOMAIN_RATE = [0, 80] as const;
const PREVIEW_H = 168;

function Preview() {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const { appearance: a } = useAppearance();
  const rows = SAMPLE.map((p) => ({ ...p, above: p.rate > REFERENCE }));
  const plan = planComboLabels(
    rows.map((r) => ({ bar: r.bar, rate: r.rate, barText: `$${r.bar}k`, rateText: `${(r.rate / 20).toFixed(1)}%`, above: r.above })),
    { width, height: PREVIEW_H, margin: MARGIN, leftAxisWidth: 0, rightAxisWidth: 0, xAxisHeight: 18, leftDomain: DOMAIN_BAR, rightDomain: DOMAIN_RATE },
  );
  return (
    <div ref={ref} className="mt-2 min-w-0" role="img" aria-label="Illustrative chart preview with the current style, bar treatment and line geometry">
      {width > 0 ? (
        <ComposedChart width={width} height={PREVIEW_H} data={rows} margin={MARGIN} barCategoryGap="30%">
          <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 5" />
          <XAxis dataKey="label" tick={{ fill: 'var(--ink-3)', fontSize: 10 }} tickLine={false} axisLine={false} height={18} interval={width < 420 ? 1 : 0} />
          <YAxis yAxisId="a" hide domain={[...DOMAIN_BAR]} />
          <YAxis yAxisId="r" hide orientation="right" domain={[...DOMAIN_RATE]} />
          <ReferenceLine yAxisId="r" y={REFERENCE} stroke="var(--target)" strokeDasharray="5 4" strokeWidth={1.5} />
          <Bar yAxisId="a" dataKey="bar" shape={<GlobalBar />} maxBarSize={22} isAnimationActive={false}>
            {rows.map((r) => <Cell key={r.i} fill={r.above ? 'var(--chart-over)' : 'var(--series-1)'} />)}
            <LabelList dataKey="bar" content={(p) => { const at = plan.bar[labelIndex(p)]; return at ? <ValueLabel data={p} cy={at.cy} text={`$${String(p.value)}k`} /> : null; }} />
          </Bar>
          <Line yAxisId="r" dataKey="rate" type={a.lineStyle === 'straight' ? 'linear' : 'monotone'} className="glow-line" stroke="var(--chart-line)" strokeWidth={2.25} dot={{ r: 3, fill: 'var(--chart-line)', stroke: 'var(--surface)', strokeWidth: 1.5 }} isAnimationActive={false}>
            <LabelList dataKey="rate" content={(p) => { const at = plan.rate[labelIndex(p)]; return at ? <ValueLabel data={p} rate cy={at.cy} text={`${(Number(p.value) / 20).toFixed(1)}%`} /> : null; }} />
          </Line>
        </ComposedChart>
      ) : <div style={{ height: PREVIEW_H }} />}
    </div>
  );
}

export function ChartStudio() {
  const { appearance: a, update } = useAppearance();
  return (
    <div className="w-full max-w-3xl space-y-3 rounded-[20px] border border-line bg-surface-2 p-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Chart identity">
        {(['theme','custom'] as const).map(mode=><button key={mode} type="button" aria-pressed={a.chartMode===mode} onClick={()=>update({chartMode:mode})} className={`rounded-lg border px-3 py-2 text-xs ${a.chartMode===mode?'border-line-strong bg-surface font-semibold':'border-line text-ink-3'}`}>{mode==='theme'?'Follow theme identity':'Custom visualization'}</button>)}
      </div>
      <fieldset disabled={a.chartMode==='theme'} className="grid gap-3 sm:grid-cols-3 disabled:opacity-70">
        <label className="text-xs text-ink-3">Bar treatment<select className="mt-1 block w-full rounded-lg border border-line bg-surface p-2 text-ink" value={a.barStyle} onChange={(e) => update({ barStyle: e.target.value as typeof a.barStyle })}>{BAR_STYLES.map((x) => <option key={x} value={x}>{labels[x]}</option>)}</select></label>
        <label className="text-xs text-ink-3">Overview trend<select className="mt-1 block w-full rounded-lg border border-line bg-surface p-2 text-ink" value={a.heroStyle} onChange={(e) => update({ heroStyle: e.target.value as typeof a.heroStyle })}>{HERO_STYLES.map((x) => <option key={x} value={x}>{heroLabels[x]}</option>)}</select></label>
        <label className="text-xs text-ink-3">Line geometry<select className="mt-1 block w-full rounded-lg border border-line bg-surface p-2 text-ink" value={a.lineStyle} onChange={(e) => update({ lineStyle: e.target.value as typeof a.lineStyle })}>{LINE_STYLES.map((x) => <option key={x} value={x}>{lineLabels[x]}</option>)}</select></label>
      </fieldset>
      <div className="rounded-[16px] border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium">Chart preview</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-ink-3">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-series-1" /> Amount</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-[var(--chart-over)]" /> Above target</span>
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[var(--chart-line)]" /> Rate</span>
            <span className="flex items-center gap-1.5"><span className="w-4 border-t-[1.5px] border-dashed border-[var(--target)]" /> Target</span>
          </div>
        </div>
        <Preview />
        <p className="mt-1 text-2xs text-ink-3">Sample values, appearance only.</p>
      </div>
      <p className="text-2xs text-ink-3">Theme mode applies its own bar, line and Overview presets. Custom mode restores your saved preferences. Individual chart controls remain available; data and axes never change.</p>
    </div>
  );
}
