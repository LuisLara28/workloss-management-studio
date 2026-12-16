import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, CircleAlert, Layers3 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useSettings } from '@/app/queries';
import type { ViewOf } from '@/app/module-views';
import { AnalyticsHeroSwitch, AnalyticsMixSwitch } from './AnalyticsChartSwitch';
import type { AnalyticsChartEngine } from './analytics-chart-model';
import { Sparkline } from '@/components/charts/sparkline';
import { Card } from '@/components/ui/card';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { useChartTuning } from '@/features/appearance/appearance';
import { CoachButton } from '@/features/coach/PlantCoach';
import { LiveMori } from '@/features/assistant/components/LiveMori';
import { useOrderPanel } from '@/features/orders/order-panel';
import { useTargets } from '@/features/targets/use-targets';
import type { ParetoItem } from '@/services/analytics.service';
import { evaluateRate,evaluationLabel,resolveTarget,dayTargetStats,type ScopeRef } from '@/services/targets.service';
import type { GlobalFilters } from '@/types/filters';
import { money,num,pct,pp,shortDate } from '@/utils/format';
import { loadPremiumAnalytics,topOrderSignals,comparisonChange } from './premium-analytics-model';
import '@/features/overview/premium-overview.css';
import './premium-analytics.css';

type Group='programs'|'machines'|'classes';
const colors=['var(--series-1)','var(--series-2)','var(--series-3)','var(--series-neutral-strong)'];
const tone=(status:string)=>status==='on_target'?'text-good-ink':status==='above_target'?'text-bad-ink':'text-ink-3';
const signedMoney=(n:number)=>`${n>0?'+':''}${money(n)}`;
function selectedScope(f:GlobalFilters):ScopeRef|null {
  const selections=[{type:'machine' as const,ids:f.machineIds},{type:'program' as const,ids:f.programIds},{type:'class' as const,ids:f.classIds}].filter(s=>s.ids.length>0);
  return selections.length===1&&selections[0]!.ids.length===1?{type:selections[0]!.type,id:selections[0]!.ids[0]!}:null;
}
function Stat({label,value,note,visual,comparison}:{label:string;value:string;note:string;visual?:ReactNode;comparison?:string}) {
  return <Card className="analytics-stat"><p className="premium-label">{label}</p><div><strong className="premium-value tabular">{value}</strong>{comparison?<p className="analytics-kpi-change tabular">{comparison}</p>:null}</div>{visual?<div className="analytics-stat-visual">{visual}</div>:null}<p className="text-xs text-ink-3">{note}</p></Card>;
}
function Change({current,previous,available}:{current:number;previous:number;available:boolean}) {
  if(!available||current<0||previous<0||!Number.isFinite(current)||!Number.isFinite(previous))return null;
  const max=Math.max(current,previous,1);
  return <div className="analytics-compare" role="img" aria-label={`Current ${num(current)}, previous ${num(previous)}`}><div><span>Current</span><span className="premium-track"><span style={{width:`${current/max*100}%`,background:'var(--series-1)'}}/></span></div><div><span>Previous</span><span className="premium-track"><span style={{width:`${previous/max*100}%`,background:'var(--series-neutral-strong)'}}/></span></div></div>;
}
function deltaText(current:number,previous:number,available:boolean) {
  const v=comparisonChange(current,previous,available);
  return v===null?undefined:`${v>0?'+':''}${pct(v,1)} vs previous period`;
}
function More({children,onClick}:{children:React.ReactNode;onClick:()=>void}) {
  return <button type="button" className="analytics-more" onClick={onClick}>{children}<ArrowUpRight size={13}/></button>;
}
export function PremiumAnalytics({filters,onView,engine='classic'}:{filters:GlobalFilters;onView:(v:ViewOf<'analytics'>)=>void;engine?:AnalyticsChartEngine}) {
  const cfg=useSettings().data?.calcConfig;
  const targets=useTargets();
  const tuning=useChartTuning();
  const panel=useOrderPanel();
  const [group,setGroup]=useState<Group>('programs');
  const q=useQuery({queryKey:['premium-analytics',filters,cfg],enabled:Boolean(cfg),queryFn:async()=>loadPremiumAnalytics(await getDb(),filters,cfg!)});
  if(q.isError||targets.isError)return <Card className="p-5"><p role="alert" className="text-sm text-bad-ink">Analytics summary could not be loaded.</p><button type="button" className="mt-2 text-xs underline" onClick={()=>{void q.refetch();void targets.refetch();}}>Retry</button></Card>;
  if(!q.data||targets.isPending)return <div className="grid gap-(--gap) md:grid-cols-2"><Skeleton className="h-72"/><Skeleton className="h-72"/></div>;
  const d=q.data;
  if(!d.orders.orders&&!d.daily.some(day=>day.net!==null)&&!d.defectMix.items.length)return <Card className="p-6"><h2 className="font-medium">No data in the selected scope</h2><p className="mt-1 text-xs text-ink-3">Change the period or filters to analyze Workloss.</p></Card>;
  const scope=selectedScope(filters), records=targets.data??[];
  const end=filters.through&&filters.through<filters.to?filters.through:filters.to;
  const target=resolveTarget(records,end,scope)?.target.targetRate??null;
  const ev=evaluateRate(d.current.rate,target);
  const days=d.daily.map(day=>({...day,target:resolveTarget(records,day.date,scope)?.target.targetRate??null}));
  const stats=dayTargetStats(days.map(day=>({date:day.date,rate:day.rate,valid:day.net!==null&&day.rate!==null})),records,scope);
  const ranking=d[group], max=ranking.top[0]?.value??1;
  const order=d.concentration.topOrders[0];
  const signals=topOrderSignals(d.concentration.topOrders);
  const machine=signals.machine, program=signals.program;
  const currentComplete=filters.through==null||filters.through>=filters.to;
  const previousAvailable=d.previousOrders.orders>0;
  const comparable=previousAvailable&&currentComplete;
  const evaluated=new Map(stats.days.map(day=>[day.date,day.status]));
  const drill=(item:ParetoItem)=>{
    if(item.id===null)return;
    const query=group==='programs'?{...filters,programIds:[item.id],classIds:item.classId==null?[]:[item.classId],classIdExact:item.classId??null}:group==='machines'?{...filters,machineIds:[item.id]}:{...filters,classIds:[item.id],classIdExact:item.id};
    panel.openDrillDown({title:`${item.label}${group==='programs'?' · '+(item.classes.join(', ')||'Unclassified'):''}`,query,investigation:{title:`${item.code}: Workloss analysis`,programId:group==='programs'?item.id:null,machineId:group==='machines'?item.id:null,sourceType:group==='programs'?'program':'manual'}});
  };
  return <div className="analytics-premium">
    <section className="premium-hero analytics-hero">
      <div className="premium-hero-head"><div className="min-w-0"><p className="premium-label">NET WORKLOSS · {shortDate(filters.from)} – {shortDate(filters.to)}</p><p className="premium-hero-value tabular">{money(d.current.netWorkloss)}</p><p className="text-xs text-ink-3">{comparable?`${signedMoney(d.current.netWorkloss-d.previous.netWorkloss)} vs previous period`:!currentComplete?'Selected period includes pending refresh dates':'No previous-period orders'}</p></div>
        <div className="premium-hero-rate"><p className="premium-label">Workloss rate</p><p className="premium-value tabular">{pct(d.current.rate)}</p><span className={`premium-status ${tone(ev.status)}`}>{evaluationLabel(ev)}</span><p className="text-xs text-ink-3 mt-1">{scope?scope.type:'Plant'} target {pct(target)}{ev.gap!==null?` · ${pp(ev.gap)}`:''}</p></div></div>
      <div className="mt-3"><AnalyticsHeroSwitch engine={engine} days={days}/></div>
      <div className="analytics-footer"><span>Previous: {shortDate(d.previousPeriod.from)} – {shortDate(d.previousPeriod.to)}</span><More onClick={()=>onView('trends')}>Trends</More></div>
    </section>
    <div className="analytics-stats">
      <Stat label="Finished goods cost" value={money(d.current.finishedGoodsCost,{compact:true})} comparison={deltaText(d.current.finishedGoodsCost,d.previous.finishedGoodsCost,comparable)} note={`Workloss base ${money(d.current.base,{compact:true})}`} visual={<Sparkline values={days.map(day=>day.net===null?null:day.fgc)} label="Daily finished goods cost" format={v=>money(v)} width={220} height={34} className="analytics-spark"/>}/>
      <Stat label="Unexplained cost" value={money(d.current.unexplainedCost)} comparison={deltaText(d.current.unexplainedCost,d.previous.unexplainedCost,comparable)} note={`${pct(d.current.unexplainedRate)} of Workloss base`} visual={<Sparkline values={days.map(day=>day.unexplained)} label="Daily unexplained cost" format={v=>money(v)} width={220} height={34} className="analytics-spark"/>}/>
      <Stat label="Days on target" value={`${stats.daysOnTarget} / ${stats.evaluatedDays}`} note={`${stats.daysAboveTarget} above target · evaluated days only`} visual={<div className="analytics-day-matrix" role="img" aria-label={`${stats.daysOnTarget} days on target, ${stats.daysAboveTarget} above target, remaining dates not evaluated`}>{days.map(day=><span key={day.date} title={`${shortDate(day.date)} · ${evaluated.get(day.date)??'Not evaluated'}`} style={{background:evaluated.get(day.date)==='on_target'?'var(--good-ink)':evaluated.get(day.date)==='above_target'?'var(--chart-over)':'var(--surface-3)'}}/>)}</div>}/>
      <Stat label="Production orders" value={num(d.orders.orders)} comparison={deltaText(d.orders.orders,d.previousOrders.orders,comparable)} note={comparable?`${num(d.previousOrders.orders)} in previous period`:'Selected scope'} visual={<Change current={d.orders.orders} previous={d.previousOrders.orders} available={comparable}/>}/>
    </div>
    <Card className="analytics-panel analytics-ranking">
      <header className="analytics-heading"><div><h2>Loss concentration</h2><p>Positive Net Workloss · select a row for orders</p></div><More onClick={()=>onView('pareto')}>Full Pareto</More></header>
      <Segmented<Group> label="Loss dimension" value={group} onChange={setGroup} options={[{value:'programs',label:'Program / class'},{value:'machines',label:'Machine'},{value:'classes',label:'Class'}]}/>
      <div className="analytics-concentration"><div><strong>{pct(ranking.topShare,1)}</strong><small>Top 3 share</small></div><div><strong>{ranking.vital} / {ranking.count}</strong><small>Groups reaching 80%</small></div><div><strong>{money(ranking.total,{compact:true})}</strong><small>Positive total</small></div></div>
      {ranking.top.length?ranking.top.map((item,i)=><button key={`${item.code}|${item.classId??''}|${i}`} type="button" className="analytics-rank-row" onClick={()=>drill(item)} disabled={item.id===null}>
        <span className="text-xs text-ink-3 tabular">{String(i+1).padStart(2,'0')}</span><span className="min-w-0"><strong className="block break-words">{item.label}</strong><small>{group==='programs'?`Class ${item.classes.join(', ')||'Unclassified'} · `:''}{num(item.orders)} orders · {pct(item.rate)} WL</small><span className="premium-track mt-1"><span style={{width:`${item.value/max*100}%`,background:'var(--series-1)'}}/></span></span><span className="text-right"><strong className="tabular">{money(item.value)}</strong><small className="block">{pct(item.share,1)} share</small></span>
      </button>):<p className="text-xs text-ink-3">No positive loss groups.</p>}
      <p className="text-2xs text-ink-3">Credits are excluded from the concentration denominator, not from official Net Workloss.</p>
    </Card>
    <Card className="analytics-panel analytics-defects">
      <header className="analytics-heading"><div><h2>Defect cost mix</h2><p>Positive recorded costs · configured included categories</p></div><More onClick={()=>onView('defects')}>Defects</More></header>
      {d.defectMix.items.length?<><AnalyticsMixSwitch engine={engine} items={d.defectMix.items.map((item,i)=>({key:item.key,label:item.name,value:item.cost,color:colors[i]!,detail:money(item.cost)}))} display={tuning.mixDisplay??'radial'} centerValue={money(d.defectMix.total,{compact:true})} centerLabel="included cost" format={v=>pct(v,1)} tooltips={tuning.tooltips}/>
      {d.defectMix.items.map((item,i)=><button key={item.key} type="button" className="analytics-mix-row" disabled={item.defectId===null} onClick={()=>{if(item.defectId!==null)panel.openDrillDown({title:`Defect: ${item.name}`,query:{...filters,defectIds:[item.defectId]},investigation:{title:`${item.name} loss`,defectId:item.defectId,sourceType:'defect'}});}}><i style={{background:colors[i]}}/><span className="min-w-0 break-words">{item.name}</span><span className="tabular text-right">{money(item.cost)}</span><strong className="tabular text-right">{pct(item.share,1)}</strong></button>)}</>:<p className="text-xs text-ink-3">No positive included defect costs.</p>}
      <p className="text-2xs text-ink-3">Recorded defect cost is not official Net Workloss. Unexplained cost is shown separately.</p>
    </Card>
    <Card className="analytics-panel analytics-orders">
      <header className="analytics-heading"><div><h2>Highest-impact production orders</h2><p>Individual orders ranked by positive Net Workloss</p></div><More onClick={()=>onView('recurrence')}>Concentration</More></header>
      <div className="analytics-concentration"><div><strong>{d.concentration.ordersWithLoss?pct(d.concentration.topDecileShare,1):'—'}</strong><small>Top 10% of loss orders</small></div><div><strong>{num(d.concentration.ordersWithLoss)}</strong><small>Orders with positive loss</small></div><div><strong>{money(d.concentration.positiveTotal,{compact:true})}</strong><small>Positive order losses</small></div></div>
      {d.concentration.topOrders.slice(0,5).map(o=><button key={o.orderId} type="button" className="analytics-order-row" onClick={()=>panel.openOrder(o.orderId)}><span><strong>{o.orderNumber}</strong><small className="block">{o.program} · {o.machine} · {shortDate(o.date)}</small></span><strong className="tabular">{money(o.net)}</strong><ArrowUpRight size={13}/></button>)}
      {!order?<p className="text-xs text-ink-3">No orders with positive loss.</p>:null}
    </Card>
    <Card className="analytics-panel analytics-mori">
      <header className="analytics-heading"><div className="flex items-center gap-2"><LiveMori size={48} variant="face" still decorative/><div><h2>Mori · Investigation signals</h2><p>Calculated checks, not root-cause conclusions</p></div></div><CoachButton filter={filters}/></header>
      <div className="premium-signal"><CircleAlert size={16} className={tone(ev.status)}/><div><strong>{ev.status==='on_target'&&stats.daysAboveTarget>0?'Period on target, daily variation remains':evaluationLabel(ev)}</strong><p>{stats.evaluatedDays>0?`${stats.daysAboveTarget} of ${stats.evaluatedDays} evaluated days above target (${pct(stats.daysAboveTarget/stats.evaluatedDays,1)}).`:'No days with a valid rate and target.'} {ev.status==='on_target'&&stats.daysAboveTarget>0?'The aggregate result does not show how often the daily target was missed.':''}</p><button type="button" className="text-xs underline mt-1" onClick={()=>onView('trends')}>Review daily trends</button></div></div>
      {machine?<div className="premium-signal"><Layers3 size={16}/><div><strong>{machine.label} · {machine.count} of top {signals.count} orders</strong><p>{money(machine.cost)} · {pct(machine.share,1)} of the displayed top-order loss, not the whole period. Compare machine-level defect and process records.</p><button type="button" className="text-xs underline mt-1" onClick={()=>{setGroup('machines');onView('premium');}}>Compare machines in ranking</button></div></div>:null}
      {program?<div className="premium-signal"><Layers3 size={16}/><div><strong>{program.label} · {program.count} of top {signals.count} orders</strong><p>{money(program.cost)} · {pct(program.share,1)} of the displayed top-order loss. This is a program-level signal, not a class-level attribution.</p><button type="button" className="text-xs underline mt-1" onClick={()=>onView('recurrence')}>Review recurrence</button></div></div>:null}
      {order?<div className="premium-signal"><ArrowUpRight size={16}/><div><strong>Start with order {order.orderNumber}</strong><p>{money(order.net)} positive Net Workloss. Review its source records before assigning a cause.</p><button type="button" className="text-xs underline mt-1" onClick={()=>panel.openOrder(order.orderId)}>Open order</button></div></div>:null}
    </Card>
  </div>;
}
