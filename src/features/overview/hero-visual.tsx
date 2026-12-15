import { useId } from 'react';
import { Area, Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DotMatrix } from '@/components/charts/dot-matrix';
import { axisScale } from '@/components/charts/scales';
import { GlobalBar } from '@/components/charts/global-bar';
import { useAppearance } from '@/features/appearance/appearance';
import { useChartMotion } from '@/features/motion/scope';
import type { DailyPoint, OverviewData } from '@/services/overview.service';
import { money, pct, shortDate } from '@/utils/format';

/** A day above its target on the unrounded rate; a negative rate (a gain) is never above target. */
const above = (d: { rate: number | null; target: number | null }) => d.rate !== null && d.rate >= 0 && d.target !== null && d.rate > d.target;

/** Point of the area and line views: series colour, above-target colour for a day above target. */
function HeroDot(p: { cx?: number; cy?: number; index?: number; payload?: DailyPoint }) {
  if (p.cx === undefined || p.cy === undefined || !p.payload || p.payload.net === null) return <g key={p.index} />;
  const over = above(p.payload);
  return <circle key={p.index} cx={p.cx} cy={p.cy} r={over ? 3.2 : 2} fill={over ? 'var(--chart-over)' : 'var(--series-1)'} stroke={over ? 'var(--surface)' : 'none'} strokeWidth={over ? 1 : 0} />;
}

export function HeroTrend({ days }: { days: DailyPoint[] }) {
  const { appearance } = useAppearance();
  const chartMotion = useChartMotion();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g,'');
  const scale = axisScale(days.map(d=>d.net));
  const lineType = appearance.lineStyle === 'smooth' ? 'monotone' : appearance.lineStyle === 'step' ? 'stepAfter' : 'linear';
  if (appearance.heroStyle === 'matrix') return <DotMatrix days={days} money={(n)=>money(n)} pct={(n)=>pct(n)}/>;
  // Production value of the same days in its own strip, aligned day by day under the loss (no second axis).
  const fgc = days.map((d) => ({ date: d.date, fgc: d.net === null ? null : d.fgc }));
  const fgcMax = Math.max(0, ...fgc.map((d) => d.fgc ?? 0));
  const tooltip = { labelFormatter: (d: unknown) => shortDate(String(d)), contentStyle: { background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--line)', borderRadius: 12 }, formatter: (v: unknown) => (typeof v === 'number' ? money(v) : '—') };
  return <div className="min-w-0">
    <div className="wms-hero-chart h-[160px] min-w-0" aria-label="Daily Net Workloss, USD. Lines join observed dates; missing dates have no values.">
      <ResponsiveContainer width="100%" height="100%"><ComposedChart data={days} margin={{ top: 9, right: 18, bottom: 0, left: 4 }}>
        <defs><linearGradient id={`${id}-area`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="var(--series-1)" stopOpacity={appearance.style==='glass'?.27:.42}/><stop offset="1" stopColor="var(--series-1)" stopOpacity=".03"/></linearGradient></defs>
        <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 5"/>
        <XAxis dataKey="date" hide/>
        <YAxis domain={scale.domain} ticks={scale.ticks} width={52} tickFormatter={(v: number)=>money(v,{compact:true})} tick={{fill:'var(--ink-3)',fontSize:10}} tickLine={false} axisLine={false}/>
        <ReferenceLine y={0} stroke="var(--line-strong)"/>
        <Tooltip {...tooltip}/>
        {/* Keeps the day positions on the same bands as the production strip below. */}
        <Bar dataKey="__band" fill="none" isAnimationActive={false} legendType="none"/>
        {appearance.heroStyle==='bar' ? <Bar dataKey="net" name="Net Workloss" fill="var(--series-1)" shape={<GlobalBar/>} maxBarSize={18} {...chartMotion}>{days.map((d)=><Cell key={d.date} fill={(d.net??0)<0?'var(--series-neutral)':above(d)?'var(--chart-over)':'var(--series-1)'}/>)}</Bar> : appearance.heroStyle==='area' ? <Area baseValue={0} type={lineType} dataKey="net" name="Net Workloss" stroke="var(--series-1)" strokeWidth={2.3} dot={HeroDot} fill={`url(#${id}-area)`} connectNulls {...chartMotion}/> : appearance.heroStyle==='dots' ? <Line type={lineType} dataKey="net" name="Net Workloss" stroke="none" dot={(p: { cx?: number; cy?: number; index?: number; payload?: DailyPoint })=>p.cx===undefined||p.cy===undefined||!p.payload||p.payload.net===null?<g key={p.index}/>:<circle key={p.index} cx={p.cx} cy={p.cy} r={4} fill={above(p.payload)?'var(--chart-over)':'var(--series-1)'}/>} connectNulls {...chartMotion}/> : <Line type={lineType} dataKey="net" name="Net Workloss" stroke="var(--series-1)" strokeWidth={2.3} dot={HeroDot} connectNulls {...chartMotion}/>}
      </ComposedChart></ResponsiveContainer>
    </div>
    <p className="label-meta mt-2 mb-0.5 flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: 'var(--viz-cat-3)' }} />Finished goods cost by day</p>
    <div className="wms-hero-fgc h-[70px] min-w-0" aria-label="Finished goods cost by day, USD">
      <ResponsiveContainer width="100%" height="100%"><ComposedChart data={fgc} margin={{ top: 4, right: 18, bottom: 0, left: 4 }}>
        <XAxis dataKey="date" tickFormatter={(d: string)=>shortDate(d)} tick={{ fill:'var(--ink-3)', fontSize:10 }} tickLine={false} axisLine={false} minTickGap={32}/>
        <YAxis domain={[0, fgcMax || 1]} ticks={fgcMax ? [0, fgcMax] : [0]} width={52} tickFormatter={(v: number)=>money(v,{compact:true})} tick={{fill:'var(--ink-3)',fontSize:10}} tickLine={false} axisLine={false}/>
        <Tooltip {...tooltip} cursor={{ fill: 'var(--surface-3)', opacity: 0.4 }}/>
        <Bar dataKey="fgc" name="Finished goods cost" fill="var(--viz-cat-3)" shape={<GlobalBar/>} maxBarSize={18} {...chartMotion}/>
      </ComposedChart></ResponsiveContainer>
    </div>
  </div>;
}

export function TargetGauge({ data }: { data: OverviewData }) {
  const n = data.targets.stats.evaluatedDays;
  const met = data.targets.stats.daysOnTarget;
  const ratio = n > 0 ? met/n : null;
  return <div className="flex items-center gap-3" title={n>0?`${met} of ${n} evaluated production days on target`:'No evaluated days'}>
    <svg viewBox="0 0 112 65" className="h-[60px] w-[104px] shrink-0" role="img" aria-label={ratio===null?'No evaluated days':`${pct(ratio,0)} of evaluated days on target`}>
      <path d="M 9 56 A 47 47 0 0 1 103 56" fill="none" stroke="var(--surface-3)" strokeWidth="9" strokeLinecap="round" pathLength="100"/>
      {ratio!==null && ratio>0?<path d="M 9 56 A 47 47 0 0 1 103 56" fill="none" stroke="var(--series-1)" strokeWidth="9" strokeLinecap="round" pathLength="100" strokeDasharray={`${ratio*100} 100`}/>:null}
      <text x="56" y="49" textAnchor="middle" fontSize="19" fontWeight="600" fill="var(--ink)">{ratio===null?'—':pct(ratio,0)}</text>
    </svg>
    <div className="min-w-0 text-2xs text-ink-3"><span className="block font-medium text-ink">{met}/{n} days</span>On target</div>
  </div>;
}

export function DayStatusStrip({ days }: { days: DailyPoint[] }) {
  return <div className="flex gap-[3px]" aria-label="Daily target status">{days.map(d=> <span key={d.date} title={`${shortDate(d.date)}: ${pct(d.rate)} · target ${pct(d.target)}`} className="h-3 min-w-0 flex-1 rounded-[3px]" style={{background:d.rate===null||d.target===null||d.rate<0?'var(--surface-3)':d.rate>d.target?'var(--chart-over)':'var(--good)'}}/>)}</div>;
}

export function MiniComposition({label,items,format=(v:number)=>String(v)}:{label:string;items:{label:string;value:number;color:string}[];format?:(v:number)=>string}) {
  const total=items.reduce((a,x)=>a+Math.max(0,x.value),0);
  return <div className="mt-2"><p className="text-2xs text-ink-3">{label}</p>{total>0?<div className="mt-1 flex h-2 overflow-hidden rounded-full bg-surface-3">{items.filter(x=>x.value>0).map(x=><span key={x.label} title={`${x.label}: ${format(x.value)}`} style={{width:`${x.value/total*100}%`,background:x.color}}/>)}</div>:<p className="text-2xs text-ink-3">No records</p>}<div className="mt-1 flex flex-wrap gap-x-3 text-2xs">{items.map(x=><span key={x.label} className="flex items-center gap-1"><span className="h-2 w-2 rounded-[2px]" style={{background:x.color}}/>{x.label}: {format(x.value)}</span>)}</div></div>;
}
