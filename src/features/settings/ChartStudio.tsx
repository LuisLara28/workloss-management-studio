import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, XAxis, YAxis } from 'recharts';
import { planComboLabels } from '@/components/charts/combo-labels';
import { GlobalBar } from '@/components/charts/global-bar';
import { ValueLabel } from '@/components/charts/value-label';
import { labelIndex } from '@/components/charts/value-label-geometry';
import { BAR_STYLES, DEFAULT_TUNING, HERO_STYLES, LINE_STYLES, useAppearance, type ChartTuning } from '@/features/appearance/appearance';
import { Segmented } from '@/components/ui/segmented';
import { useElementWidth } from '@/hooks/use-element-width';
import { PillarChart } from '@/components/charts/PillarChart';
import { CompositionChart } from '@/components/charts/CompositionChart';
import type { PillarDisplay, MixDisplay } from '@/components/charts/advanced-model';

const labels = { solid: 'Solid rounded', gradient: 'Gradient', glass: 'Frosted glass', striped: 'Striped', segmented: 'Segmented', dots: 'Dot matrix', lollipop: 'Lollipop', track: 'Track bars' } as const;
const heroLabels = { area: 'Area', bar: 'Bars', dots: 'Dots', line: 'Line', matrix: 'Dot matrix' } as const;
const lineLabels = { straight: 'Straight', smooth: 'Smooth', step: 'Step' } as const;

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
          <Line yAxisId="r" dataKey="rate" type={a.lineStyle === 'straight' ? 'linear' : a.lineStyle === 'step' ? 'stepAfter' : 'monotone'} className="glow-line" stroke="var(--chart-line)" strokeWidth={2.25} dot={{ r: 3, fill: 'var(--chart-line)', stroke: 'var(--surface)', strokeWidth: 1.5 }} isAnimationActive={false}>
            <LabelList dataKey="rate" content={(p) => { const at = plan.rate[labelIndex(p)]; return at ? <ValueLabel data={p} rate cy={at.cy} text={`${(Number(p.value) / 20).toFixed(1)}%`} /> : null; }} />
          </Line>
        </ComposedChart>
      ) : <div style={{ height: PREVIEW_H }} />}
    </div>
  );
}

function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void }) {
  return (
    <label className="block text-xs text-ink-3">
      <span className="flex justify-between"><span>{label}</span><span className="tabular text-ink-2">{value}{unit}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-[var(--accent)]" />
    </label>
  );
}
function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return <div className="flex items-center justify-between gap-2 text-xs text-ink-3"><span>{label}</span><Segmented label={label} value={value} options={options} onChange={onChange} /></div>;
}

export function ChartStudio() {
  const { appearance: a, update } = useAppearance();
  const t = a.chartTuning;
  const tune = (patch: Partial<ChartTuning>) => update({ chartTuning: { ...a.chartTuning, ...patch } });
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
      <fieldset disabled={a.chartMode==='theme'} className="grid gap-x-4 gap-y-3 rounded-[16px] border border-line bg-surface p-3 sm:grid-cols-2 disabled:opacity-70" aria-label="Chart tuning">
        <legend className="sr-only">Chart tuning</legend>
        <Slider label="Line width" value={t.lineWidth} min={1} max={4} step={0.25} unit="px" onChange={(v) => tune({ lineWidth: v })} />
        <Slider label="Bar radius" value={t.barRadius} min={0} max={12} step={1} unit="px" onChange={(v) => tune({ barRadius: v })} />
        <Slider label="Bar opacity" value={Math.round(t.barOpacity * 100)} min={40} max={100} step={5} unit="%" onChange={(v) => tune({ barOpacity: v / 100 })} />
        <Pick label="Bar width" value={t.barWidth} onChange={(v) => tune({ barWidth: v })} options={[{ value: 'full', label: 'Full' }, { value: 'medium', label: 'Medium' }, { value: 'slim', label: 'Slim' }]} />
        <Pick label="Gridlines" value={t.grid} onChange={(v) => tune({ grid: v })} options={[{ value: 'dashed', label: 'Dashed' }, { value: 'dotted', label: 'Dotted' }, { value: 'solid', label: 'Solid' }, { value: 'none', label: 'None' }]} />
        <Pick label="Area fill" value={t.areaFill} onChange={(v) => tune({ areaFill: v })} options={[{ value: 'full', label: 'Gradient' }, { value: 'soft', label: 'Soft' }, { value: 'none', label: 'Line only' }]} />
        <Pick label="Target line" value={t.target} onChange={(v) => tune({ target: v })} options={[{ value: 'dashed', label: 'Dashed' }, { value: 'solid', label: 'Solid' }]} />
        <Pick label="Markers" value={t.markers ? 'on' : 'off'} onChange={(v) => tune({ markers: v === 'on' })} options={[{ value: 'on', label: 'Show' }, { value: 'off', label: 'Hide' }]} />
        <Pick label="Tooltips" value={t.tooltips ? 'on' : 'off'} onChange={(v) => tune({ tooltips: v === 'on' })} options={[{ value: 'on', label: 'On hover' }, { value: 'off', label: 'Off' }]} />
        <div className="flex items-end justify-end"><button type="button" className="text-2xs text-ink-3 underline-offset-2 hover:text-ink hover:underline" onClick={() => update({ chartTuning: DEFAULT_TUNING })}>Reset tuning</button></div>
      </fieldset>
      <div className="rounded-[16px] border border-line bg-surface p-3 space-y-3">
        <div><p className="text-sm font-medium">Advanced visualizations</p><p className="text-2xs text-ink-3">Premium summaries only. Choose a representation suited to each metric; the denominator, targets and values stay unchanged.</p></div>
        <fieldset disabled={a.chartMode==='theme'} className="grid gap-3 sm:grid-cols-2 disabled:opacity-70">
          <label className="text-xs text-ink-3">OEE summary<select className="mt-1 block w-full rounded-lg border border-line bg-surface p-2 text-ink" value={t.pillarDisplay??'radial'} onChange={e=>tune({pillarDisplay:e.target.value as PillarDisplay})}><option value="radial">Concentric rings</option><option value="bullet">Target bullet bars</option></select></label>
          <label className="text-xs text-ink-3">Defect composition<select className="mt-1 block w-full rounded-lg border border-line bg-surface p-2 text-ink" value={t.mixDisplay??'radial'} onChange={e=>tune({mixDisplay:e.target.value as MixDisplay})}><option value="radial">Concentric rings</option><option value="donut">Donut</option><option value="bars">Share bars</option></select></label>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-line bg-surface-2 p-3"><p className="text-xs font-medium">OEE · sample</p><PillarChart items={[{label:'Availability',value:.87,target:.9,color:'var(--series-2)'},{label:'Performance',value:.91,target:.95,color:'var(--series-3)'},{label:'Quality',value:.98,target:.98,color:'var(--series-5)'}]} centerValue="77.6%" centerLabel="OEE" format={v=>v===null?'—':`${(v*100).toFixed(1)}%`} display={a.chartMode==='custom'?t.pillarDisplay??'radial':'radial'} tooltips={a.chartMode==='theme'||t.tooltips} className="mx-auto block h-48 w-full"/></div>
          <div className="rounded-xl border border-line bg-surface-2 p-3"><p className="text-xs font-medium">Defects · sample</p><CompositionChart items={[{key:'a',label:'Creases',value:42,color:'var(--series-1)'},{key:'b',label:'Dirt',value:28,color:'var(--series-2)'},{key:'c',label:'Delamination',value:20,color:'var(--series-3)'},{key:'d',label:'Other',value:10,color:'var(--series-5)'}]} centerValue="$100k" centerLabel="included cost" format={v=>`${(v*100).toFixed(1)}%`} display={a.chartMode==='custom'?t.mixDisplay??'radial':'radial'} tooltips={a.chartMode==='theme'||t.tooltips} className="mx-auto block h-48 w-full"/></div>
        </div>
        <p className="text-2xs text-ink-3">Illustrative values only. Follow theme uses rings; Custom restores your chosen chart types.</p>
      </div>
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
      <p className="text-2xs text-ink-3">Follow theme applies the theme's bar, line and Overview presets; your custom settings are kept and come back with Custom. Track bars show each value inside the full scale; Step holds each value until the next date. Each chart's own menu can still switch gridlines and values. Data, scales and order never change.</p>
    </div>
  );
}
