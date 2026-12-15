import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, CircleAlert, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router';
import { useSettings } from '@/app/queries';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Sparkline } from '@/components/charts/sparkline';
import { getDb } from '@/database/client';
import { CoachButton } from '@/features/coach/PlantCoach';
import { LiveMori } from '@/features/assistant/components/LiveMori';
import { useOrderPanel } from '@/features/orders/order-panel';
import { topDefects } from '@/repositories/workloss.repo';
import { pareto } from '@/services/analytics.service';
import type { OverviewData } from '@/services/overview.service';
import { evaluationLabel, evaluateRate, resolveTarget } from '@/services/targets.service';
import type { GlobalFilters } from '@/types/filters';
import { money, num, pct, pp, shortDate } from '@/utils/format';
import { HeroTrend, MiniComposition } from './hero-visual';
import { buildDefectMix, premiumMachines } from './premium-model';
import './premium-overview.css';

const SERIES = ['var(--series-1)','var(--series-2)','var(--series-3)','var(--series-neutral-strong)'];
const statusClass = (s: string) => s === 'above_target' ? 'premium-bad' : s === 'on_target' ? 'premium-good' : 'premium-muted';
const percentWidth = (v:number) => `${Math.max(0, Math.min(1,v)) * 100}%`;

function Metric({ label, value, note, children }: { label:string; value:string; note:string; children?:React.ReactNode }) {
  return <Card className="premium-metric">
    <p className="premium-label">{label}</p><p className="premium-value" title={value}>{value}</p>
    <div className="premium-metric-visual">{children}</div><p className="premium-muted text-xs">{note}</p>
  </Card>;
}

function PremiumHero({data}:{data:OverviewData}) {
  const target=resolveTarget(data.targets.records,data.period.to)?.target.targetRate??null;
  const status=evaluateRate(data.totals.rate,target);
  return <section className="premium-hero-wrap">
    <div className="premium-hero">
      <div className="premium-hero-head">
        <div className="min-w-0"><p className="premium-label">NET WORKLOSS · {shortDate(data.period.from)} – {shortDate(data.period.to)}</p>
          <p className="premium-hero-value tabular">{money(data.totals.netWorkloss)}</p>
          <p className="premium-muted text-xs">{money(data.totals.base)} Workloss base</p>
        </div>
        <div className="premium-hero-rate"><p className="premium-label">Workloss rate</p><p className="premium-value">{pct(data.totals.rate)}</p>
          <span className={`premium-status ${statusClass(status.status)}`}>{evaluationLabel(status)}</span>
          <p className="premium-muted text-xs mt-1">Target {pct(target)}</p>
        </div>
      </div>
      <div className="mt-3"><HeroTrend days={data.daily}/></div>
      <p className="premium-muted text-xs mt-2">Daily Net Workloss · selected period</p>
    </div>
  </section>;
}

function PremiumMetrics({data}:{data:OverviewData}) {
  const stats=data.targets.stats;
  const statusDays=data.daily.map(d=>({date:d.date,ev:evaluateRate(d.rate,d.target)}));
  const share=data.totals.unexplainedRate;
  return <div className="premium-metrics">
    <Metric label="Finished goods cost" value={money(data.totals.finishedGoodsCost,{compact:true})} note={`Pre-Lam adjustment: ${money(data.totals.preLam)}`}>
      <Sparkline className="premium-fgc-spark" width={220} height={40} values={data.daily.map(d=>d.net===null?null:d.fgc)} label="Daily finished goods cost" format={v=>money(v)}/>
    </Metric>
    <Metric label="Unexplained cost" value={money(data.totals.unexplainedCost)} note={`${pct(data.totals.unexplainedRate)} of Workloss base`}>
      {share!==null ? <div className="premium-unexplained"><strong className="tabular">{pct(share)}</strong><span className="premium-muted">{share<0?'Net credit':share===0?'No unexplained cost':'of Workloss base'}</span></div> : <span className="premium-muted text-xs">Rate unavailable</span>}
    </Metric>
    <Metric label="Days on target" value={`${num(stats.daysOnTarget)} / ${num(stats.evaluatedDays)}`} note="Evaluated production days">
      <div className="premium-days" role="img" aria-label={`${stats.daysOnTarget} of ${stats.evaluatedDays} evaluated days on target`}>{statusDays.map(({date,ev})=><span key={date} title={`${shortDate(date)} · ${evaluationLabel(ev)}`} style={{background:ev.status==='on_target'?'var(--good)':ev.status==='above_target'?'var(--chart-over)':'var(--surface-3)'}}/>)}</div>
    </Metric>
    <Metric label="Open investigations" value={num(data.investigations.open)} note={`${num(data.investigations.byStatus.closed??0)} closed · all investigations`}>
      <MiniComposition label="Status" items={[{label:'Open',value:data.investigations.open,color:'var(--series-1)'},{label:'Closed',value:data.investigations.byStatus.closed??0,color:'var(--good)'}]}/>
    </Metric>
  </div>;
}

function MachinePerformance({data,filters}:{data:OverviewData;filters:GlobalFilters}) {
  const panel=useOrderPanel();
  const rows=premiumMachines(data);
  const max=Math.max(0.01,...rows.flatMap(r=>[r.rate??0,r.evaluation.target??0]))*1.12;
  return <Card className="premium-panel premium-machines">
    <div className="premium-panel-head"><div><h2>Machine performance</h2><p>Workloss rate · effective target · Net WL</p></div><Link to="/analytics" className="premium-link">Analyze <ArrowUpRight size={13}/></Link></div>
    {!rows.length?<p className="premium-muted text-xs py-4">No machine data for this scope.</p>:rows.map(m=>{
      const rate=m.rate, target=m.evaluation.target;
      return <button type="button" key={m.code} disabled={m.id===null} className="premium-machine-row" title={`${m.name} · ${evaluationLabel(m.evaluation)} · Target ${pct(target)}`} onClick={()=>{if(m.id!==null)panel.openDrillDown({title:`${m.name} (${m.code})`,query:{...filters,machineIds:[m.id]}});}}>
        <span className="premium-machine-name"><strong>{m.name}</strong><small>{m.code}</small></span>
        <span className="premium-machine-plot">
          <span className="premium-track">{rate!==null && rate>=0?<span style={{width:percentWidth(rate/max),background:m.evaluation.status==='above_target'?'var(--chart-over)':'var(--series-1)'}}/>:null}{target!==null&&target>=0?<i className="premium-target-mark" style={{left:percentWidth(target/max)}}/>:null}</span>
          <small>{target===null?'No target':`Target ${pct(target)}`} · {evaluationLabel(m.evaluation)}</small>
        </span>
        <span className={`tabular ${statusClass(m.evaluation.status)}`}>{pct(rate)}</span><strong className="tabular text-right">{money(m.net)}</strong>
      </button>;
    })}
  </Card>;
}

function MoriSignals({data,filters}:{data:OverviewData;filters:GlobalFilters}) {
  const rows=premiumMachines(data);
  const above=rows.filter(r=>r.evaluation.status==='above_target');
  const high=[...above].sort((a,b)=>b.net-a.net)[0];
  const largestGap=[...above].sort((a,b)=>(b.evaluation.gap??0)-(a.evaluation.gap??0))[0];
  const target=resolveTarget(data.targets.records,data.period.to)?.target.targetRate??null;
  const plant=evaluateRate(data.totals.rate,target);
  return <Card className="premium-panel premium-mori">
    <div className="premium-panel-head"><div className="flex items-center gap-2"><LiveMori size={50} variant="face" still decorative/><div><h2>Mori · Plant signals</h2><p>Local checks · selected period</p></div></div><CoachButton filter={filters}/></div>
    <div className="premium-signal">
      <span className={statusClass(plant.status)}>{plant.status==='on_target'?<CheckCircle2 size={16}/>:<CircleAlert size={16}/>}</span>
      <div><strong>Selected scope · {evaluationLabel(plant)}</strong><p>{pct(plant.rate)} vs {pct(plant.target)}{plant.gap!==null?` · ${pp(plant.gap)}`:''}</p></div>
    </div>
    <div className="premium-signal"><span className={high?'premium-bad':'premium-muted'}><CircleAlert size={16}/></span>
      <div><strong>{high?`${high.code} · highest Net WL above target`:'No above-target machine found'}</strong><p>{high?`${pct(high.rate)} vs ${pct(high.evaluation.target)} · ${money(high.net)} Net WL`:'Only machines with an evaluated rate and target are compared.'}</p>{largestGap && largestGap.code!==high?.code?<p className="premium-gap-note">Largest rate gap: {largestGap.code} · {pp(largestGap.evaluation.gap)} · {money(largestGap.net)} Net WL</p>:null}</div>
    </div>
  </Card>;
}

function PriorityPrograms({filters}:{filters:GlobalFilters}) {
  const cfg=useSettings().data?.calcConfig;
  const panel=useOrderPanel();
  const q=useQuery({queryKey:['premium-programs',filters,cfg],enabled:Boolean(cfg),queryFn:async()=> (await pareto(await getDb(),filters,cfg!,'program_class')).filter(p=>p.id!==null&&p.value>0).slice(0,3)});
  const items=q.data??[];
  const max=Math.max(1,...items.map(p=>p.value));
  return <Card className="premium-panel premium-programs">
    <div className="premium-panel-head"><div><h2>Priority programs</h2><p>Top 3 positive Net Workloss · program / class</p></div><Link to="/analytics" className="premium-link">All programs <ArrowUpRight size={13}/></Link></div>
    {q.isError?<p role="alert" className="text-xs text-bad-ink">Program ranking unavailable.</p>:q.isPending?<Skeleton className="h-28"/>:!items.length?<p className="premium-muted text-xs py-4">No positive program Net Workloss.</p>:items.map((p,i)=><button className="premium-program-row" type="button" key={`${p.id}|${p.classId??'none'}`} onClick={()=>{if(p.id!==null)panel.openDrillDown({title:`${p.label} · ${p.classes.join(', ')||'Unclassified'}`,query:{...filters,programIds:[p.id],classIds:p.classId==null?[]:[p.classId],classIdExact:p.classId??null}});}}>
      <span className="premium-rank">{String(i+1).padStart(2,'0')}</span><span className="min-w-0"><strong className="block truncate" title={p.label}>{p.label}</strong><small>{p.classes.length?`Class ${p.classes.join(', ')}`:'Unclassified'}</small><span className="premium-track mt-1"><span style={{width:percentWidth(p.value/max),background:'var(--series-1)'}}/></span></span><strong className="tabular text-right">{money(p.value)}</strong>
    </button>)}
  </Card>;
}

function DefectMix({filters}:{filters:GlobalFilters}) {
  const cfg=useSettings().data?.calcConfig;
  const panel=useOrderPanel();
  const q=useQuery({queryKey:['premium-defect-mix',filters,cfg],enabled:Boolean(cfg),queryFn:async()=>buildDefectMix(await topDefects(await getDb(),filters,cfg!,-1))});
  const result=q.data;
  return <Card className="premium-panel premium-defects">
    <div className="premium-panel-head"><div><h2>Defect cost mix</h2><p>Share of all positive included defect cost</p></div>{result?<strong className="tabular">{money(result.total)}</strong>:null}</div>
    {q.isError?<p role="alert" className="text-xs text-bad-ink">Defect cost unavailable.</p>:q.isPending?<Skeleton className="h-36"/>:!result?.items.length?<p className="premium-muted text-xs py-4">No positive included defect cost.</p>:<div className="premium-mix-body">
      <svg viewBox="0 0 200 175" className="premium-radial" role="img" aria-label={result.items.map(d=>`${d.name}: ${pct(d.share,1)}`).join('; ')}>
        {result.items.map((d,i)=>{const r=82-i*15;return <g key={d.key} transform="rotate(135 100 91)"><circle cx="100" cy="91" r={r} pathLength="100" fill="none" stroke="var(--surface-3)" strokeWidth="10" strokeDasharray="75 25" strokeLinecap="round"/><circle cx="100" cy="91" r={r} pathLength="100" fill="none" stroke={SERIES[i]} strokeWidth="10" strokeDasharray={`${75*d.share} 100`} strokeLinecap="round"><title>{`${d.name}: ${money(d.cost)} · ${pct(d.share,1)}`}</title></circle></g>})}
        <text x="100" y="89" textAnchor="middle" fill="var(--ink)" fontSize="15" fontWeight="650">{money(result.total,{compact:true})}</text><text x="100" y="103" textAnchor="middle" fill="var(--ink-3)" fontSize="9">included cost</text>
      </svg>
      <div className="premium-mix-legend">{result.items.map((d,i)=><button type="button" key={d.key} className="premium-mix-row" disabled={d.defectId===null} onClick={()=>{if(d.defectId!==null)panel.openDrillDown({title:`Defect: ${d.name}`,query:{...filters,defectIds:[d.defectId]}});}}><span className="premium-dot" style={{background:SERIES[i]}}/><span className="min-w-0"><strong className="block truncate" title={d.name}>{d.name}</strong><small>{money(d.cost)}</small></span><strong className="tabular">{pct(d.share,1)}</strong></button>)}</div>
    </div>}
  </Card>;
}

export function PremiumOverview({data,filters}:{data:OverviewData;filters:GlobalFilters}) {
  return <div className="premium-overview" aria-label="Premium Overview">
    <PremiumHero data={data}/><PremiumMetrics data={data}/>
    <MachinePerformance data={data} filters={filters}/><MoriSignals data={data} filters={filters}/>
    <PriorityPrograms filters={filters}/><DefectMix filters={filters}/>
    <div className="premium-bottom"><Link to="/investigations">Investigations <strong>{num(data.investigations.open)}</strong><ArrowUpRight size={13}/></Link><Link to="/actions">Open actions <strong>{num(data.actions.open)}</strong><ArrowUpRight size={13}/></Link><Link to="/actions">Overdue actions <strong>{num(data.actions.overdue)}</strong><ArrowUpRight size={13}/></Link><Link to="/projects">Verified savings <strong>{money(data.savings.verified)}</strong><ArrowUpRight size={13}/></Link></div>
  </div>;
}
