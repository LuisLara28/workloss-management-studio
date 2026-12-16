import { useMemo } from 'react';
import { AlertTriangle,ArrowUpRight,Clock3 } from 'lucide-react';
import { Bar,BarChart,CartesianGrid,Cell,ResponsiveContainer,Tooltip,XAxis,YAxis } from 'recharts';
import { GlobalBar } from '@/components/charts/global-bar';
import { CompositionChart } from '@/components/charts/CompositionChart';
import { Card } from '@/components/ui/card';
import { LiveMori } from '@/features/assistant/components/LiveMori';
import { useChartTuning } from '@/features/appearance/appearance';
import { KpiStatusBadge } from '@/features/productivity/labels';
import { h1,pct1 } from '@/features/flame/sections';
import type { DayRow,EventListQuery,ProgramEventRow } from '@/repositories/productivity-downtime.repo';
import { num,shortDate } from '@/utils/format';
import { premiumDowntime,type DowntimeView } from './premium-downtime-model';
import {downtimeBars,type DowntimeChartEngine} from './downtime-chart-model';
import {DowntimeBarsSwitch,DowntimeMachineSwitch} from './DowntimeChartSwitch';
import '@/features/overview/premium-overview.css';
import './premium-downtime.css';

const hrs=(n:number)=>`${h1(n)} h`;
function Stat({label,value,note,share}:{label:string;value:string;note:string;share:number|null}) {
  return <Card className="dt-premium-stat"><p className="premium-label">{label}</p><strong className="premium-value tabular">{value}</strong>{share!==null&&Number.isFinite(share)&&share>=0&&share<=1?<div className="dt-stat-track" role="img" aria-label={`${pct1(share)} of stated denominator`}><span style={{width:`${share*100}%`}}/></div>:null}<p className="text-xs text-ink-3">{note}</p></Card>;
}
export function PremiumDowntime({rows,programs,orderCounts,scope,onOpen,onMachine,onView,engine='classic'}:{
  engine?:DowntimeChartEngine;rows:DayRow[];programs:ProgramEventRow[];orderCounts:{program:string|null;orders:number}[];scope:string;
  onOpen:(q:EventListQuery,title:string,machine?:string)=>void;onMachine:(machine:string)=>void;onView:(view:DowntimeView)=>void;
}) {
  const d=useMemo(()=>premiumDowntime(rows,programs,orderCounts),[rows,programs,orderCounts]);
  const tuning=useChartTuning();
  const reasonMax=Math.max(1,...d.reasons.map(r=>r.hours));
  const machineMax=Math.max(1,...d.machines.map(r=>r.unplanned));
  const topPrograms=[...d.linked].filter(r=>r.unplanned>0).sort((a,b)=>b.unplanned-a.unplanned).slice(0,5);
  const openReason=(r:{raw:string|null;reason:string})=>onOpen({kind:'reason',reason:r.raw,unplannedOnly:true},`${r.reason} · unplanned events`);
  const recorded=d.t.running+d.k.total+d.t.other;
  const ratio=(n:number,den:number)=>den>0?n/den:null;
  const contrast=d.machineContrast;
  const bars=downtimeBars(d.trend,rows.map(r=>r.date),'week',w=>w.unplanned);
  const partial=new Set(bars.filter(w=>w.observedDays<7).map(w=>w.bucket));
  const validMix=d.treatment.some(r=>r.value>0)&&d.treatment.every(r=>Number.isFinite(r.value)&&r.value>=0);
  return <div className="dt-premium">
    <section className="premium-hero dt-hero">
      <div className="premium-hero-head">
        <div className="min-w-0"><p className="premium-label flex gap-2 items-center"><Clock3 size={15}/> UNPLANNED DOWNTIME</p><p className="premium-hero-value tabular">{hrs(d.t.unplanned)}</p><p className="text-xs text-ink-3">{scope} · {num(d.t.unplannedEvents)} events</p></div>
        <div className="premium-hero-rate"><p className="premium-label">Availability · event log</p><p className="premium-value tabular">{pct1(d.t.availability.value)}</p><KpiStatusBadge id="event_time"/></div>
      </div>
      <p className="mt-3 text-xs font-medium">Unplanned hours by week</p>
      <div className="h-[165px] min-w-0 mt-1">
        <DowntimeBarsSwitch engine={engine} data={bars} grain="week" label="Unplanned downtime" bucketLabel={shortDate} fallback={<ResponsiveContainer width="100%" height="100%"><BarChart data={bars.map(w=>({...w,unplanned:w.value}))} margin={{top:6,right:12,bottom:0,left:0}}>
          <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 5"/>
          <XAxis dataKey="bucket" tickFormatter={(v:string)=>shortDate(v)+(partial.has(v)?'*':'')} tick={{fill:'var(--ink-3)',fontSize:10}} tickLine={false} axisLine={false} minTickGap={24}/>
          <YAxis width={49} tick={{fill:'var(--ink-3)',fontSize:10}} tickLine={false} axisLine={false} tickFormatter={(v:number)=>hrs(v)}/>
          {tuning.tooltips?<Tooltip labelFormatter={v=>`Week of ${shortDate(String(v))} · ${bars.find(w=>w.bucket===v)?.observedDays??0}/7 dates observed`} formatter={v=>[hrs(Number(v)),'Unplanned']} contentStyle={{background:'var(--surface)',border:'1px solid var(--line)',borderRadius:10,color:'var(--ink)'}}/>:null}
          <Bar dataKey="unplanned" fill="var(--series-1)" shape={<GlobalBar/>} maxBarSize={26} isAnimationActive={false}>{bars.map(w=><Cell key={w.bucket} fill={w.observedDays<7?'var(--series-neutral-strong)':'var(--series-1)'}/>)}</Bar>
        </BarChart></ResponsiveContainer>}/>
      </div>
      <p className="text-2xs text-ink-3">ElapsedTime by event start date. Availability from the event log, not exported OEE. {partial.size?'* Fewer than 7 observed dates; coverage is not proof of a complete import.':''}</p>
    </section>
    <div className="dt-stats">
      <Stat label="Planned downtime" value={hrs(d.t.planned)} note={`${pct1(ratio(d.t.planned,d.k.total))} of stop hours`} share={ratio(d.t.planned,d.k.total)}/>
      <Stat label="Running time" value={hrs(d.t.running)} note={`${pct1(ratio(d.t.running,recorded))} of recorded event hours`} share={ratio(d.t.running,recorded)}/>
      <Stat label="Counted in OEE" value={hrs(d.k.includedInOee)} note={`${pct1(d.k.shareOfProductionTime)} of production time`} share={d.k.shareOfProductionTime}/>
      <Stat label="Excluded from planned time" value={hrs(d.t.excluded)} note={`${pct1(ratio(d.t.excluded,d.k.total))} of stop hours`} share={ratio(d.t.excluded,d.k.total)}/>
    </div>
    <Card className="dt-panel dt-reasons">
      <header className="dt-heading"><div><h2>Highest-impact reasons</h2><p>Unplanned downtime · imported descriptions</p></div><button type="button" className="dt-more" onClick={()=>onView('loss-analysis')}>Loss analysis <ArrowUpRight size={13}/></button></header>
      <div className="dt-summary-strip"><div><strong>{pct1(d.top3Share)}</strong><small>Top 3 share</small></div><div><strong>{num(d.reasons.length)}</strong><small>Distinct reasons</small></div><div><strong>{num(d.t.unplannedEvents)}</strong><small>Unplanned events</small></div></div>
      {d.reasons.slice(0,5).map(r=><button key={r.reason} type="button" onClick={()=>openReason(r)} className="dt-rank">
        <span className="min-w-0"><strong className="block break-words">{r.reason}</strong><small>{num(r.events)} events · {pct1(r.share)} share</small><span className="premium-track mt-1"><span style={{width:`${Math.max(0,r.hours)/reasonMax*100}%`,background:'var(--chart-over)'}}/></span></span><strong className="tabular">{hrs(r.hours)}</strong><ArrowUpRight size={13}/>
      </button>)}
      {!d.reasons.length?<p className="text-xs text-ink-3">No unplanned events in this selection.</p>:null}
    </Card>
    <Card className="dt-panel dt-treatment">
      <header className="dt-heading"><div><h2>Downtime treatment</h2><p>How recorded stop hours count toward OEE</p></div><button type="button" className="dt-more" onClick={()=>onView('time-model')}>Time model <ArrowUpRight size={13}/></button></header>
      {validMix?<CompositionChart items={d.treatment.map(r=>({...r,detail:hrs(r.value)}))} display={tuning.mixDisplay??'radial'} centerValue={hrs(d.k.total)} centerLabel="total downtime" format={v=>pct1(v)} className="dt-mix" tooltips={tuning.tooltips}/>:<p className="text-xs text-ink-3">No valid positive duration composition.</p>}
      {d.treatment.map(r=><div className="dt-legend" key={r.key}><i style={{background:r.color}}/><span>{r.label}</span><strong className="tabular">{hrs(r.value)}</strong></div>)}
      <p className="text-2xs text-ink-3">Planned stops may still count in OEE. Classification and treatment are separate.</p>
    </Card>
    <Card className="dt-panel dt-machines">
      <header className="dt-heading"><div><h2>Machine impact</h2><p>Ranked by unplanned hours · select a machine to filter</p></div><button type="button" className="dt-more" onClick={()=>onView('machines-shifts')}>Machines &amp; shifts <ArrowUpRight size={13}/></button></header>
      <DowntimeMachineSwitch engine={engine} machines={d.machines}/>
      {d.machines.slice(0,6).map(m=><button key={m.machine} type="button" onClick={()=>onMachine(m.machine)} className="dt-rank"><span className="min-w-0"><strong>{m.machine}</strong><small className="block">{pct1(m.availability.value)} availability · {num(m.unplannedEvents)} events · {pct1(ratio(m.unplanned,d.t.unplanned))} share</small><span className="premium-track mt-1"><span style={{width:`${Math.max(0,m.unplanned)/machineMax*100}%`,background:'var(--series-1)'}}/></span></span><strong className="tabular">{hrs(m.unplanned)}</strong><ArrowUpRight size={13}/></button>)}
      {d.machines.length>6?<p className="text-2xs text-ink-3">More machines in Machines & Shifts.</p>:null}
    </Card>
    <Card className="dt-panel dt-programs">
      <header className="dt-heading"><div><h2>Programs affected</h2><p>Unplanned hours · linked orders and items</p></div><button type="button" className="dt-more" onClick={()=>onView('programs')}>All programs <ArrowUpRight size={13}/></button></header>
      {topPrograms.map(p=><button key={p.program??'unlinked'} type="button" onClick={()=>onOpen({kind:'program',program:p.program},p.label)} className="dt-rank"><span className="min-w-0"><strong className="break-words">{p.label}</strong><small className="block">{num(p.orders)} orders · {pct1(p.share)} share</small><span className="premium-track mt-1"><span style={{width:`${Math.max(0,Math.min(1,p.share))*100}%`,background:'var(--series-1)'}}/></span></span><strong className="tabular">{hrs(p.unplanned)}</strong><ArrowUpRight size={13}/></button>)}
      {!topPrograms.length?<p className="text-xs text-ink-3">No positive unplanned hours by program.</p>:null}
    </Card>
    <Card className="dt-panel dt-mori">
      <header className="flex items-center gap-2"><LiveMori size={48} variant="face" still decorative/><div><h2>Mori · Downtime signals</h2><p>Priorities from the selected event log, not confirmed causes</p></div></header>
      <div className="dt-signals">
        <div className="premium-signal"><AlertTriangle size={16}/><div><strong>{contrast?`${contrast.first.machine} · ${pct1(contrast.share)} of unplanned hours`:d.impact?.reason??'No positive unplanned duration'}</strong><p>{contrast?`${hrs(contrast.first.unplanned)} vs ${hrs(contrast.second.unplanned)} on ${contrast.second.machine}${contrast.multiple!==null?` · ${contrast.multiple.toFixed(2)}× the hours`:''}.`:d.impact?`Highest impact: ${hrs(d.impact.hours)} · ${pct1(d.impact.share)} of unplanned hours.`:'No duration-based priority is available.'}</p>{contrast?<button type="button" onClick={()=>onMachine(contrast.first.machine)} className="text-xs underline mt-1">Inspect machine</button>:d.impact?<button type="button" onClick={()=>openReason(d.impact!)} className="text-xs underline mt-1">Review events</button>:null}</div></div>
        <div className="premium-signal"><Clock3 size={16}/><div><strong>{contrast?.sameFrequency?'Equal event counts, different duration':contrast?.availabilityGap!=null?'Availability comparison':d.frequent?.reason??'No unplanned events'}</strong><p>{contrast?.sameFrequency?`${num(contrast.first.unplannedEvents)} events each; average recorded hours per event: ${contrast.first.unplannedEvents? h1(contrast.first.unplanned/contrast.first.unplannedEvents):'—'} vs ${contrast.second.unplannedEvents?h1(contrast.second.unplanned/contrast.second.unplannedEvents):'—'} (includes events without duration).`:contrast?`${num(contrast.first.unplannedEvents)} vs ${num(contrast.second.unplannedEvents)} events.`:d.frequent?`Highest frequency: ${num(d.frequent.events)} events.`:'No frequency-based priority is available.'}</p>{contrast?.availabilityGap!=null?<p>{contrast.first.machine}: {pct1(contrast.first.availability.value)} vs {pct1(contrast.second.availability.value)} · {Math.abs(contrast.availabilityGap*100).toFixed(1)} pp difference.</p>:d.recurring?<p>Most recurring: {d.recurring.reason} · {num(d.recurring.days)} of {num(d.recurring.ofDays)} days with downtime.</p>:null}</div></div>
        <div className="premium-signal"><AlertTriangle size={16} className={d.t.unclassifiedEvents?'text-warn-ink':'text-ink-3'}/><div><strong>{num(d.t.unclassifiedEvents)} unclassified events</strong><p>{hrs(d.t.unclassified)} · {pct1(ratio(d.t.unclassified,d.t.unplanned))} of unplanned hours, provisionally counted as availability loss.</p>{d.t.unclassifiedEvents?<button type="button" onClick={()=>onView('data-quality')} className="text-xs underline">Review data quality</button>:null}</div></div>
      </div>
    </Card>
  </div>;
}
