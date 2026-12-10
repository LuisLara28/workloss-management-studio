import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardHeader } from '@/components/ui/card';
import { getDb } from '@/database/client';
import { useTargets } from '@/features/targets/use-targets';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { todayISO } from '@/utils/dates';
import { money, num, pct } from '@/utils/format';
import { evaluationLabel } from '@/services/targets.service';
import { type Construction } from './catalog';
import { explorerDefects, loadExplorerOrders, orderValues, selectOrders, type ExplorerOrder, type SearchMode } from './data';
import { buildHandover, handoverMonths, loadSourceMonths } from './handover';
import { defectComposition, monthlyScale, plotPercent } from './handover-visual';

type Group=ReturnType<typeof buildHandover>[number];
type Month=Group['detail'][number];
const salmon='var(--bad-ink)';
const palette=['var(--series-1)','var(--series-2)','var(--series-3)','var(--series-4)','var(--series-5)'];
const monthName=(s:string)=>new Intl.DateTimeFormat('en-US',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(s+'-01T00:00:00Z'));
const statusColor=(s:string)=>s==='Ready for engineering review'?'var(--good-ink)':s==='Above target'?'var(--bad-ink)':s.includes('reference')||s==='Reference only'?'var(--ink-3)':'var(--warn-ink)';
const monthColor=(m:Month)=>m.ev.status==='on_target'?'var(--good-ink)':m.ev.status==='above_target'?'var(--bad-ink)':'var(--ink-3)';
const observedRate=(m:Month)=>m.status==='Observed production'&&m.m&&m.m.base>0?m.m.rate:null;
const panel='rounded-xl border border-line bg-surface p-3 min-w-0';
const tint=(color:string,amount=9)=>`color-mix(in srgb, ${color} ${amount}%, var(--surface))`;
function Status({text,color}:{text:string;color:string}) {
  return <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium" style={{color,borderColor:`color-mix(in srgb, ${color} 30%, var(--line))`,background:tint(color)}}><span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full" style={{background:color}}/>{text}</span>;
}
function RateChart({group,compact=false}:{group:Group;compact?:boolean}) {
  const scale=monthlyScale(group.detail.map(m=>({rate:observedRate(m),target:m.target})));
  const chartHeight=compact?38:100;
  return <div className="grid gap-2" style={{gridTemplateColumns:`repeat(${group.detail.length},minmax(0,1fr))`}} aria-label="Monthly workloss rate compared with historical target">
    {group.detail.map(m=>{
      const value=observedRate(m), height=plotPercent(value,scale), target=plotPercent(m.target,scale), color=monthColor(m);
      return <div key={m.label} className="min-w-0" title={`${monthName(m.label)}: ${pct(m.m?.rate)}; target ${pct(m.target)}; ${m.status}; ${evaluationLabel(m.ev)}`}>
        <div className="flex items-baseline justify-between gap-1"><span className="text-2xs text-ink-3">{monthName(m.label).split(' ')[0]}{m.partial?' MTD':''}</span><strong className={`${compact?'text-xs':'text-base'} tabular`} style={{color}}>{pct(m.m?.rate)}</strong></div>
        <div className="relative mt-1.5 rounded-md bg-surface-3" style={{height:chartHeight,outline:m.partial?'1px dashed var(--line)':'none',outlineOffset:m.partial?1:0}}>
          {height!==null&&<div className="absolute bottom-0 left-[26%] w-[48%] rounded-t-md" style={{height:`${height}%`,background:`linear-gradient(180deg, ${color}, color-mix(in srgb, ${color} 38%, transparent))`}}/>}
          {height===null&&<span className="absolute inset-0 grid place-items-center text-2xs text-ink-3">{m.runs?'N/E':'—'}</span>}
          {target!==null&&<div className="absolute inset-x-0 border-t border-dashed border-ink-3" style={{bottom:`${target}%`}}/>}
        </div>
        {!compact&&<p className="mt-1 text-2xs text-ink-3">Target {pct(m.target)} · {evaluationLabel(m.ev)}</p>}
      </div>;
    })}
  </div>;
}
function MonthlyEvidence({m}:{m:Month}) {
  const color=monthColor(m);
  return <div className={panel} style={{background:tint(color,6)}}>
    <div className="flex flex-wrap justify-between gap-2"><span className="font-semibold">{monthName(m.label)}{m.partial?' · MTD':''}</span><Status text={m.status} color={color}/></div>
    {m.partial&&<p className="mt-1 text-2xs text-ink-2">{m.from} – {m.to} · Provisional, not handover evidence</p>}
    <div className="mt-3 flex items-end justify-between gap-2"><div><p className="text-xs text-ink-3">Net Workloss %</p><p className="text-2xl font-semibold tabular" style={{color}}>{pct(m.m?.rate)}</p></div><div className="text-right"><p className="text-xs text-ink-3">Net Workloss</p><p className="font-semibold tabular">{money(m.m?.netWorkloss)}</p></div></div>
    <p className="mt-1 text-xs" style={{color}}>Target {pct(m.target)} · {evaluationLabel(m.ev)}</p>
    <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3">{[{label:'Orders',v:num(m.runs)},{label:'Days',v:num(m.days)},{label:'Produced qty',v:num(m.produced,1)}].map(k=><div key={k.label}><p className="text-2xs text-ink-3">{k.label}</p><p className="text-sm font-medium tabular break-words">{k.v}</p></div>)}</div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-2" style={{background:tint(salmon)}}><span className="text-xs" style={{color:salmon}}>Unexplained</span><strong className="text-sm tabular" style={{color:salmon}}>{money(m.m?.unexplainedCost)} · {pct(m.m?.unexplainedRate)}</strong></div>
    <p className="mt-2 text-2xs text-ink-3">Source: {m.sourceCostedOrders}/{m.sourceOrders} machine orders with costs{m.missingCosts?` · ${m.missingCosts} group orders without costs`:''}</p>
  </div>;
}
function DefectChart({group,cfg,expanded,version}:{group:Group;cfg:CalcConfig;expanded:boolean;version:number}) {
  const q=useQuery({queryKey:['pi-handover-defects',group.key,group.closedOrderIds,cfg,version],enabled:expanded,queryFn:async()=>explorerDefects(await getDb(),group.closedOrderIds.map(id=>({id})),cfg)});
  const data=useMemo(()=>defectComposition(q.data??[]),[q.data]);
  return <div className={panel}>
    <h4 className="font-semibold">Defect composition</h4><p className="text-xs text-ink-3">Three closed months · included positive defect cost · configured omissions applied</p>
    {q.isError?<p role="alert" className="mt-3 text-xs text-bad-ink">Could not load defects: {String(q.error)}</p>:q.isLoading?<p className="mt-3 text-xs text-ink-3">Loading defect records…</p>:data.total<=0?<p className="mt-3 text-xs text-ink-3">No included positive defect costs in this group.</p>:<>
      <div className="mt-3 flex items-center gap-3"><div className="min-w-0 flex-1"><p className="text-xs text-ink-3">Included positive defect cost</p><p className="text-xl font-semibold tabular">{money(data.total)}</p></div><div className="text-right"><p className="text-xs text-ink-3">Top 5 share</p><p className="text-xl font-semibold tabular">{pct(1-data.otherShare,1)}</p></div></div>
      <div className="mt-3 flex h-4 overflow-hidden rounded-full bg-surface-3" aria-hidden>{data.top.map((d,i)=><div key={d.code} style={{width:`${d.share*100}%`,background:palette[i]}}/>)}{data.other>0&&<div style={{width:`${data.otherShare*100}%`,background:'var(--ink-3)'}}/>}</div>
      <div className="mt-4 space-y-3">{data.top.map((d,i)=><div key={d.code}><div className="flex items-start justify-between gap-2 text-xs"><span className="min-w-0 break-words"><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{background:palette[i]}}/>{d.code}</span><strong className="shrink-0 tabular">{money(d.cost)} · {pct(d.share,1)}</strong></div><div className="mt-1 h-2 rounded-full bg-surface-3"><div className="h-full rounded-full" style={{width:`${d.share*100}%`,background:`linear-gradient(90deg, color-mix(in srgb, ${palette[i]} 50%, transparent), ${palette[i]})`}}/></div><p className="mt-1 text-2xs text-ink-3">{num(d.quantity,1)} defect qty · {num(d.orders)} orders</p></div>)}{data.other>0&&<p className="text-xs text-ink-3">Other included defects: {money(data.other)} · {pct(data.otherShare,1)}</p>}</div>
      <p className="mt-3 text-2xs text-ink-3">Shares use included positive defect cost, not official Net Workloss. Defect quantities may overlap.</p>
    </>}{data.credits<0&&<p className="mt-2 text-xs text-ink-3">Included defect credits: {money(data.credits)} (not plotted).</p>}
  </div>;
}
function GroupCard({g,cfg,version,identity}:{g:Group;cfg:CalcConfig;version:number;identity:string}) {
  const [expanded,setExpanded]=useState(false);
  const color=statusColor(g.status);
  return <div className="overflow-hidden rounded-2xl border border-line" style={{background:`linear-gradient(135deg, ${tint(color,8)}, var(--surface-2) 58%)`}}>
    <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)} className="w-full cursor-pointer p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px]">
      <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><p className="text-base font-semibold break-words">{g.program}</p>{identity&&<p className="mt-1 break-words text-xs text-ink-2">{identity}</p>}<p className="mt-1 text-xs text-ink-3 break-words">{g.machine} · {g.stock??'No stock'} · {g.setup??'No setup'} · Class {g.classes.join(', ')}</p></div><div className="flex flex-wrap items-center gap-2"><Status text={g.status} color={color}/><span aria-hidden className="text-ink-3">{expanded?'▴':'▾'}</span></div></div>
      <div className="mt-4 grid items-center gap-4 lg:grid-cols-[1fr_1.4fr_1fr]">
        <div><p className="text-xs text-ink-3">3 closed months · Workloss %</p><p className="text-3xl font-semibold tabular">{g.closedOrderIds.length?pct(g.total.rate):'—'}</p><p className="mt-1 text-xs text-ink-3">{g.closedOrderIds.length?money(g.total.netWorkloss):'—'} net workloss</p></div>
        <RateChart group={g} compact/>
        <div className="grid grid-cols-2 gap-2"><div><p className="text-xs text-ink-3">Closed-month evidence</p><p className="text-lg font-semibold tabular">{g.observed}/3</p><div className="mt-1 flex gap-1">{g.detail.filter(m=>!m.partial).map(m=><span key={m.label} title={`${m.label}: ${m.status}`} className="h-1.5 flex-1 rounded-full" style={{background:m.runs>0?'var(--series-1)':'var(--line)'}}/>)}</div></div><div><p className="text-xs" style={{color:salmon}}>Unexplained</p><p className="text-lg font-semibold tabular" style={{color:salmon}}>{pct(g.total.unexplainedRate)}</p><p className="text-xs tabular" style={{color:salmon}}>{money(g.total.unexplainedCost)}</p></div></div>
      </div>
    </button>
    {expanded&&<div className="space-y-3 border-t border-line p-4"><div className={`grid gap-3 sm:grid-cols-2 ${g.detail.length===4?'2xl:grid-cols-4':'xl:grid-cols-3'}`}>{g.detail.map(m=><MonthlyEvidence key={m.label} m={m}/>)}</div><div className="grid gap-3 xl:grid-cols-2"><div className={panel}><h4 className="font-semibold">Monthly Workloss %</h4><p className="mb-4 text-xs text-ink-3">Shared scale across months · dashed marker = target at period end · N/E = not plotted</p><RateChart group={g}/><div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3"><div><p className="text-xs text-ink-3">Positive-loss orders</p><p className="text-xl font-semibold tabular">{g.recurrence.ordersWithLoss}/{g.recurrence.orders}</p></div><div><p className="text-xs text-ink-3">Largest PO share</p><p className="text-xl font-semibold tabular">{pct(g.recurrence.concentration)}</p></div></div></div><DefectChart group={g} cfg={cfg} expanded={expanded} version={version}/></div></div>}
  </div>;
}
interface Props { filters: WorklossFilter; cfg: CalcConfig; mode: SearchMode; value: string; linked: boolean; imported: Construction[]; rawByOrder?: Map<string,Construction[]>; rawVersion: number; catalogVersion: number; ready: boolean }
export function HandoverEvidence({filters,cfg,mode,value,linked,imported,rawByOrder,rawVersion,catalogVersion,ready}:Props) {
  const today=todayISO();
  const [includeMtd,setIncludeMtd]=useState(true);
  const months=useMemo(()=>handoverMonths(filters.to,today,filters.through,includeMtd),[filters.to,today,filters.through,includeMtd]);
  const from=months[0]!.from,to=months[months.length-1]!.to;
  const targets=useTargets();
  const [statusFilter,setStatusFilter]=useState('All');
  const query=useQuery({queryKey:['pi-handover',from,to,months,filters.machineIds,filters.programIds,filters.shifts,filters.supervisors,filters.leaders,cfg,mode,value,linked,rawVersion,catalogVersion],enabled:ready&&!!value&&mode!=='Production Order',queryFn:async()=>{
    const db=await getDb();
    const [orders,sources]=await Promise.all([loadExplorerOrders(db,{...filters,from,to,classIds:[]},cfg),loadSourceMonths(db,months)]);
    return {orders:selectOrders(orders,mode,value,imported,linked,rawByOrder),sources};
  }});
  const groups=useMemo(()=>query.data&&targets.isSuccess?buildHandover(query.data.orders,months,query.data.sources,cfg,targets.data):[],[query.data,months,cfg,targets.data,targets.isSuccess]);
  const orderMap=useMemo(()=>new Map((query.data?.orders??[]).map(o=>[o.id,o])),[query.data]);
  const identity=(g:Group)=>{
    const rows=g.orderIds.map(id=>orderMap.get(id)).filter((o):o is ExplorerOrder=>!!o);
    return (['Program Nameplate','PLM Code'] as const).map(mode=>{const all=rows.map(o=>orderValues(o,mode,imported,false,rawByOrder));const vals=[...new Set(all.flat())];return vals.length===1&&all.every(v=>v.length===1)?`${mode}: ${vals[0]}`:'';}).filter(Boolean).join(' · ');
  };
  const above=(g:Group)=>g.flame&&g.detail.some(m=>!m.partial&&m.ev.status==='above_target');
  const aboveMtd=(g:Group)=>g.flame&&g.detail.some(m=>m.partial&&m.ev.status==='above_target');
  const options=[{label:'All',n:groups.length,color:'var(--series-1)'},{label:'Ready for engineering review',n:groups.filter(g=>g.status==='Ready for engineering review').length,color:'var(--good-ink)'},{label:'Above target in any closed month',n:groups.filter(above).length,color:'var(--bad-ink)'},...(months.some(m=>m.partial)?[{label:'Above target MTD',n:groups.filter(aboveMtd).length,color:'var(--bad-ink)'}]:[]),{label:'Fewer than 3 months',n:groups.filter(g=>g.flame&&g.observed<3).length,color:'var(--warn-ink)'}];
  const visible=groups.filter(g=>statusFilter==='All'||(statusFilter==='Above target in any closed month'?above(g):statusFilter==='Above target MTD'?aboveMtd(g):statusFilter==='Fewer than 3 months'?g.flame&&g.observed<3:g.status===statusFilter));
  return <Card><CardHeader title="Program validation & handover" description={`${from} – ${to} · Three closed calendar months${months.some(m=>m.partial)?' + provisional MTD':''} · Independent of the main From filter`} actions={<label className="flex items-center gap-2 text-xs text-ink"><input type="checkbox" checked={includeMtd} onChange={e=>{setIncludeMtd(e.target.checked);setStatusFilter('All');}}/> Show month to date</label>}/><div className="p-4 space-y-4">
    {mode==='Production Order'?<p className="text-sm">Select a program, PLM, nameplate, stock item or flame setup to evaluate three months. A single PO is not a handover scope.</p>:!ready?<p className="text-sm">Waiting for source identities and catalog…</p>:query.isError||targets.isError?<p role="alert" className="text-sm text-bad-ink">Could not load validation evidence: {String(query.error??targets.error)}</p>:query.isLoading||targets.isLoading?<p className="text-sm">Loading monthly evidence…</p>:<>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{options.map(o=><button type="button" key={o.label} aria-pressed={statusFilter===o.label} onClick={()=>setStatusFilter(o.label)} className="rounded-xl border p-3 text-left" style={{background:tint(o.color,statusFilter===o.label?15:6),borderColor:statusFilter===o.label?o.color:'var(--line)'}}><p className="text-xs text-ink-2">{o.label==='All'?'Construction groups':o.label}</p><p className="mt-1 text-2xl font-semibold tabular" style={{color:o.color}}>{o.n}</p><div className="mt-2 h-1.5 rounded-full bg-surface-3"><div className="h-full rounded-full" style={{width:`${groups.length?o.n/groups.length*100:0}%`,background:o.color}}/></div></button>)}</div>
      <div className={`grid gap-2 sm:grid-cols-2 ${months.length===4?'xl:grid-cols-4':'lg:grid-cols-3'}`}>{months.map(m=><div key={m.label} className="rounded-lg border border-line bg-surface-2 p-2"><p className="text-xs font-medium">{monthName(m.label)}{m.partial?' · MTD':''}</p>{m.partial&&<p className="text-2xs text-ink-2">Through {m.to} · Provisional</p>}<p className="text-xs text-ink-3">{num(query.data?.sources.filter(s=>s.month===m.label).reduce((a,s)=>a+Number(s.costed_orders),0)??0)} plant orders with costs observed</p></div>)}</div>
      <p className="text-xs text-ink-3">{visible.length} of {groups.length} separate machine / construction groups · click a summary card to filter; expand a group for defects. Summary filters may overlap.</p>
      {!groups.length?<p className="text-sm text-ink-3">No matched orders in the displayed periods. This is not proof of zero production or readiness.</p>:!visible.length?<p className="text-sm text-ink-3">No groups in this category.</p>:visible.map(g=><GroupCard key={g.key} g={g} cfg={cfg} version={query.dataUpdatedAt} identity={identity(g)}/>)}
      <p className="text-xs text-ink-3">All classes included; machine and program filters remain active. Bake is reference only; no roll genealogy is established. Source presence does not certify complete archives. The three closed months alone determine engineering-review readiness, baseline totals, recurrence and defect composition. MTD is provisional and does not count as a completed validation month or automatic handover approval. Financial values retain their signs.</p>
    </>}
  </div></Card>;
}
