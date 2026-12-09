import type { CSSProperties } from 'react';
import { usePageSession } from '@/hooks/use-page-session';
import { kpiAccent } from '@/services/reports/kpi-accents';
import { useQuery } from '@tanstack/react-query';
import { useSettings } from '@/app/queries';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { getDb } from '@/database/client';
import { FilterBar } from '@/features/filters/FilterBar';
import { useFilters } from '@/features/filters/filters-context';
import { useOrderPanel } from '@/features/orders/order-panel';
import { useImprovementPanel } from '@/features/improvement/improvement-panel';
import { loadMachineDetail, loadPlant, machineScope, type PlantMachine } from '@/features/plant/data';
import { MachineArt } from '@/features/plant/MachineArt';
import { evaluationLabel } from '@/services/targets.service';
import { money, num, pct } from '@/utils/format';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';

function tone(m:PlantMachine) { return m.evaluation.status==='above_target'?'var(--bad-ink)':m.evaluation.status==='on_target'?'var(--good-ink)':'var(--ink-3)'; }
function label(m:PlantMachine) { return !m.metric?'No cost records':m.target===null?'No configured target':evaluationLabel(m.evaluation); }
function Metric({label,value,color}:{label:string;value:string;color?:string}) {return <div className="wms-metric-tile min-w-0 rounded-xl border border-line bg-surface-2/70 p-3" style={{'--metric-accent':kpiAccent(label)} as CSSProperties}><p className="text-xs text-ink-3">{label}</p><p className="mt-1 break-words text-lg font-semibold tabular" style={{color}}>{value}</p></div>}
function MachineDetail({m,filters,cfg}:{m:PlantMachine;filters:WorklossFilter;cfg:CalcConfig}) {
  const panel=useOrderPanel(),improvement=useImprovementPanel();
  const scope=machineScope(filters,m.id)!;
  const q=useQuery({queryKey:['plant-machine-detail',filters,cfg,m.id],queryFn:async()=>loadMachineDetail(await getDb(),filters,cfg,m.id)});
  const drill=(title:string,extra:Partial<Parameters<typeof panel.openDrillDown>[0]['query']>={})=>panel.openDrillDown({title,subtitle:`${m.code} · ${filters.from} – ${filters.to}`,query:{...scope,...extra}});
  const d=q.data;
  const maxDefect=Math.max(1,...(d?.defects.map(x=>x.cost)??[]));
  const maxDay=Math.max(1,...(d?.days.map(x=>Math.abs(x.net))??[]));
  return <div className="min-w-0 space-y-3"><Card><CardHeader title={`${m.name} · ${m.code}`} description={`${label(m)} · End-of-period target ${pct(m.target)}`} actions={<Button size="sm" onClick={()=>drill(`${m.code} production orders`)}>View orders</Button>}/><div className="grid grid-cols-2 gap-2 p-4 xl:grid-cols-3"><Metric label="Net Workloss" value={money(m.metric?.netWorkloss)}/><Metric label="Workloss %" value={pct(m.metric?.rate)} color={tone(m)}/><Metric label="Unexplained cost" value={money(m.metric?.unexplainedCost)}/><Metric label="Unexplained %" value={pct(m.metric?.unexplainedRate)}/><Metric label="Listed orders" value={num(d?.stats.orders)}/><Metric label="Reported produced qty" value={num(d?.stats.producedQty,1)}/></div>
  {q.isError?<p className="px-4 pb-4 text-sm text-bad-ink" role="alert">{String(q.error)}</p>:q.isPending?<p className="px-4 pb-4 text-sm text-ink-3">Loading machine detail…</p>:d&&<div className="px-4 pb-4"><div className="flex justify-between text-xs text-ink-3"><span>Daily net Workloss · observed cost dates</span><span>{d.days.length} days</span></div>{d.days.length?<div className="mt-2 flex h-20 items-center gap-[3px] border-b border-line" aria-label="Daily net Workloss, observed dates only">{d.days.map(x=><div key={x.date} title={`${x.date}: ${money(x.net)}, ${pct(x.rate)}`} className="relative h-full min-w-0 flex-1"><div className="absolute inset-x-0 top-1/2 border-t border-line"/><div className="absolute inset-x-0 rounded-sm" style={{height:`${Math.abs(x.net)/maxDay*48}%`,...(x.net>=0?{bottom:'50%',background:'linear-gradient(to top,color-mix(in srgb,var(--series-1) 70%,var(--surface)),var(--series-1))'}:{top:'50%',background:'var(--ink-3)'})}}/></div>)}</div>:<p className="mt-2 text-xs text-ink-3">No observed cost dates.</p>}<div className="mt-1 flex justify-between text-2xs text-ink-3"><span>{d.days[0]?.date}</span><span>{d.days.at(-1)?.date}</span></div></div>}</Card>
  {d&&<><Card><CardHeader title="Top process defects" description="Positive defect cost of the ranked defect categories (Settings > Calculation rules)"/><div className="space-y-3 p-4">{d.defects.length?d.defects.map((x,i)=><button type="button" key={x.defectId} onClick={()=>drill(`${m.code} · ${x.code}`,{defectIds:[x.defectId]})} className="block w-full text-left rounded-md focus-visible:outline-2 focus-visible:outline-primary"><div className="flex flex-wrap justify-between gap-x-2 text-xs"><span className="min-w-0 break-words">{x.code}</span><strong>{money(x.cost)}</strong></div><div className="mt-1 h-2 rounded-full bg-surface-3"><div className="h-full rounded-full" style={{width:`${x.cost/maxDefect*100}%`,background:`var(--series-${i%4+1})`}}/></div><p className="mt-1 text-2xs text-ink-3">{num(x.quantity,1)} reported defect qty · {x.orders} orders</p></button>):<p className="text-xs text-ink-3">No positive included defects in this scope.</p>}</div></Card>
  <Card><CardHeader title="Programs driving net Workloss"/><div className="space-y-2 p-4">{d.programs.length?d.programs.map(x=><button key={x.id??x.code} type="button" onClick={()=>x.id!==null&&drill(x.code,{programIds:[x.id]})} className="w-full rounded-lg border border-line p-2 text-left hover:bg-surface-2"><p className="break-words text-xs font-medium">{x.code}</p><div className="mt-1 flex justify-between text-xs text-ink-3"><span>{x.orders} costed orders</span><strong>{money(x.metric.netWorkloss)} · {pct(x.metric.rate)}</strong></div></button>):<p className="text-xs text-ink-3">No positive program net loss.</p>}</div></Card>
  <Card><CardHeader title="Shift & personnel" description="Historical assignments on the original machine; not responsibility for the loss."/><div className="space-y-2 p-4">{d.personnel.length?d.personnel.map(x=><div key={x.label} className="flex flex-wrap justify-between gap-1 border-b border-line pb-2 text-xs"><span className="break-words">{x.label}</span><span className="text-ink-3">{x.orders} orders · {money(x.m.netWorkloss)}</span></div>):<p className="text-xs text-ink-3">No listed orders in scope.</p>}</div></Card>
  <Card><CardHeader title="Open linked investigations" description="Only investigations linked to orders in this selection."/><div className="space-y-2 p-4">{d.investigations.length?d.investigations.map(x=><button type="button" key={x.id} onClick={()=>improvement.openInvestigation(x.id)} className="w-full rounded-lg border border-line p-2 text-left text-xs hover:bg-surface-2"><span className="text-ink-3">{x.code} · {x.status.replaceAll('_',' ')}</span><p className="mt-1 break-words font-medium">{x.title}</p></button>):<p className="text-xs text-ink-3">No open linked investigations.</p>}</div></Card></>}
  </div>;
}
export function PlantIntelligencePage(){
  const {filters}=useFilters(); const cfg=useSettings().data?.calcConfig;
  const [selected,setSelected]=usePageSession<number|null>('plant.selected', null);
  const q=useQuery({queryKey:['plant-intelligence',filters,cfg],enabled:Boolean(filters&&cfg),queryFn:async()=>loadPlant(await getDb(),filters!,cfg!)});
  const data=q.data;
  const machines=data?.machines??[];
  const m=machines.find(x=>x.id===selected)??machines.find(x=>x.metric!==null)??machines[0];
  return <div className="mx-auto max-w-[1600px] px-6 pt-4 pb-10 space-y-4">
    <div><h1 className="wms-page-heading text-2xl font-semibold">Plant Intelligence</h1><p className="mt-1 text-xs text-ink-3">Historical machine analytics · Select equipment to explore its loss profile.</p></div>
    <div className="sticky top-0 z-20 -mx-6 border-b border-line bg-canvas/85 px-6 py-2.5 backdrop-blur"><FilterBar/></div>
    {q.isError?<Card className="p-4" role="alert">{String(q.error)}</Card>:!data?<Card className="p-4" role="status">Loading historical machine data…</Card>:<>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4"><Metric label="Mapped machines" value={num(machines.length)}/><Metric label="Mapped net Workloss" value={data.costedMachines?money(data.total.netWorkloss):'—'}/><Metric label="Mapped Workloss %" value={data.costedMachines?pct(data.total.rate):'—'}/><Metric label="Above end-date target" value={num(machines.filter(x=>x.evaluation.status==='above_target').length)}/></div>
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <Card className="min-w-0 overflow-hidden"><CardHeader title="Equipment landscape" description="Illustrative isometric equipment, not a physical floor plan. No live machine state."/><div className="p-4" style={{background:'radial-gradient(ellipse at 50% 30%, color-mix(in srgb,var(--series-1) 12%,transparent),transparent 70%)'}}><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">{machines.map(x=><button type="button" key={x.id} aria-pressed={m?.id===x.id} onClick={()=>setSelected(x.id)} className="group min-w-0 rounded-2xl border bg-surface-2/70 p-3 text-left transition-colors hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-primary" style={{borderColor:m?.id===x.id?'var(--series-1)':'var(--line)',boxShadow:m?.id===x.id?'inset 0 0 26px color-mix(in srgb,var(--series-1) 14%,transparent)':'none'}}><div className="flex flex-wrap justify-between gap-1"><span className="text-xs font-semibold break-words">{x.name}</span><span className="text-2xs text-ink-3">{x.code}</span></div><div style={{color:m?.id===x.id?'var(--series-1)':tone(x)}}><MachineArt kind={x.processType} active={m?.id===x.id}/></div><div className="flex items-end justify-between gap-2"><div><p className="text-2xs text-ink-3">Net Workloss</p><p className="text-lg font-semibold tabular">{money(x.metric?.netWorkloss)}</p></div><div className="text-right"><p className="text-2xs text-ink-3">WL%</p><p className="text-lg font-semibold tabular" style={{color:tone(x)}}>{pct(x.metric?.rate)}</p></div></div><div className="mt-2 flex flex-wrap justify-between gap-1 border-t border-line pt-2 text-2xs"><span style={{color:tone(x)}}>{label(x)}</span><span className="text-ink-3">{x.orders} listed orders</span></div></button>)}</div>{!machines.length&&<p className="p-4 text-sm text-ink-3">No mapped machines match the global filters.</p>}</div><p className="px-4 pb-4 text-xs text-ink-3">Totals cover mapped, listed machine cost groups; hidden or unmapped costs may differ from the plant total. {cfg?.attributeConsecutiveToUpstream?'Configured upstream attribution is active. Linked Bake costs may appear under Flame.':'Costs grouped by booked machine.'} Targets shown as of {data.through}, not a claim of daily compliance.</p></Card>
      {m&&filters&&cfg&&<MachineDetail key={m.id} m={m} filters={filters} cfg={cfg}/>}
    </div></>}
  </div>;
}
