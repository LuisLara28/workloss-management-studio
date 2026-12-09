import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useSettings } from '@/app/queries';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { getDb } from '@/database/client';
import { loadCostFlow } from '@/repositories/cost-flow.repo';
import type { GlobalFilters } from '@/types/filters';
import { money, pct } from '@/utils/format';
import { buildCostFlow, FLOW_MODES, type FlowMode } from './cost-flow-model';
import { CATEGORY_COLOR, DefectScopeFilter, useDefectScope } from '@/features/filters/DefectScope';
import { CATEGORY_LABEL, DEFECT_CATEGORIES } from '@/services/calc/defect-categories';

const palette=['var(--series-1)','var(--series-2)','var(--series-3)','var(--series-4)','var(--series-5)'];
const modes: {value:FlowMode; label:string}[]=[{value:'category',label:'Machine → Category → Defect'},{value:'program',label:'Machine → Program → Defect'},{value:'class',label:'Machine → Class → Program'},{value:'programCategory',label:'Program → Category → Defect'}];
const field='rounded-full border border-line bg-surface-2 px-3 py-2 text-xs text-ink';
const W=1260, xs=[30,440,840], nodeW=12, gap=28;
export function CostFlowSection({filters}:{filters:GlobalFilters}) {
  const cfg=useSettings().data?.calcConfig;
  const [mode,setMode]=useState<FlowMode>('category');
  const defectScope=useDefectScope(cfg);
  const [top,setTop]=useState(8);
  const [focus,setFocus]=useState<string|null>(null);
  const [expanded,setExpanded]=useState(false);
  const uid=useId().replace(/[^a-zA-Z0-9_-]/g,'');
  const q=useQuery({queryKey:['cost-flow',filters,cfg],enabled:Boolean(cfg),queryFn:async()=>loadCostFlow(await getDb(),filters,cfg!)});
  const rows=(q.data??[]).filter(r=>defectScope.categories.includes(r.categoryKey));
  const outside=(q.data??[]).filter(r=>!defectScope.categories.includes(r.categoryKey)).reduce((s,r)=>s+r.positive,0);
  const catOfDefect=new Map((q.data??[]).map(r=>[r.defect,r.categoryKey] as const));
  const catOfLabel=new Map(DEFECT_CATEGORIES.map(c=>[CATEGORY_LABEL[c],c] as const));
  /** Category and defect nodes take the colour of their category, so process defects stand apart from the rest. */
  const nodeColor=(level:number,label:string,j:number)=>{const dim=FLOW_MODES[mode][level];const cat=dim==='category'?catOfLabel.get(label):dim==='defect'?catOfDefect.get(label):undefined;return cat?CATEGORY_COLOR[cat]:palette[j%palette.length]!;};
  const flow=buildCostFlow(rows,mode,top);
  const cols=[0,1,2].map(level=>flow.nodes.filter(n=>n.level===level).sort((a,b)=>b.value-a.value||a.label.localeCompare(b.label)));
  const H=Math.max(420,Math.max(...cols.map(c=>c.length))*48+72);
  const scale=flow.shown>0?(H-72-(Math.max(1,...cols.map(c=>c.length))-1)*gap)/flow.shown:0;
  const positions=new Map(cols.flatMap((col,i)=>{let y=42;return col.map((n,j)=>{const h=n.value*scale;const p={...n,x:xs[i]!,y,h,color:nodeColor(i,n.label,j)};y+=h+gap;return [n.id,p] as const;});}));
  const outgoing=new Map<string,number>(), incoming=new Map<string,number>();
  const active=focus&&positions.has(focus)?focus:null;
  const selected=active?positions.get(active):null;
  const activePaths=active?flow.paths.filter(p=>p.ids.includes(active)):flow.paths;
  const activeLinks=new Set(activePaths.flatMap(p=>[JSON.stringify([p.ids[0],p.ids[1]]),JSON.stringify([p.ids[1],p.ids[2]])]));
  return <Card className={expanded?'fixed inset-3 z-50 overflow-auto shadow-2xl':'col-span-12 overflow-hidden'}>
    <CardHeader title="Workloss cost flow" description="Follow recorded defect cost through the selected production dimensions. Positive costs only in the ribbons; credits shown separately." actions={<Button size="sm" onClick={()=>setExpanded(!expanded)}>{expanded?<Minimize2 size={14}/>:<Maximize2 size={14}/>} {expanded?'Exit expanded view':'Expand'}</Button>}/>
    <div className="flex flex-wrap items-end gap-3 px-4 pt-4">
      <label className="flex flex-col gap-1 text-xs text-ink-3">Flow dimensions<select className={field} value={mode} onChange={e=>{setMode(e.target.value as FlowMode);setFocus(null);}}>{modes.map(m=><option key={m.value} value={m.value}>{m.label}</option>)}</select></label>
      <div className="flex flex-col gap-1 text-xs text-ink-3">Defect categories<DefectScopeFilter filters={filters} className="h-9 rounded-full px-3"/></div>
      <label className="flex flex-col gap-1 text-xs text-ink-3">Top nodes<select className={field} value={top} onChange={e=>{setTop(Number(e.target.value));setFocus(null);}}>{[5,8,12,20].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
      <Button size="sm" onClick={()=>{setMode('category');defectScope.reset();setTop(8);setFocus(null);}}>Reset</Button>
    </div>
    {q.isError?<p role="alert" className="p-4 text-sm text-bad">Could not load defect costs: {String(q.error)}</p>:null}
    {!cfg||q.isLoading?<p className="p-4 text-xs text-ink-3">Loading defect costs…</p>:null}
    {q.data?<>
      <div className="grid grid-cols-2 gap-2 px-4 pt-4 xl:grid-cols-4">
        {([[ 'Positive defect cost',flow.positive],['Negative adjustments',flow.negative],['Signed defect cost',flow.netDefectCost],['Positive cost outside the selected categories',outside]] as [string,number][]).map(([label,value])=><div key={label} className="rounded-2xl border border-line bg-surface-2 p-3"><p className="text-xs text-ink-3">{label}</p><p className="mt-1 text-lg font-semibold tabular">{money(Number(value))}</p></div>)}
      </div>
      {flow.positive>0?<p className="px-4 pt-3 text-xs text-ink-3">The ribbons show the {top} largest of each level: {money(flow.shown)}, {pct(flow.shown/flow.positive,0)} of the positive defect cost. Smaller items are left out so the largest paths stay readable; choose more top nodes to include them. Shares are of the full positive defect cost.</p>:null}
      {flow.positive>0?<div className="mx-4 mt-3 rounded-2xl border border-line bg-surface-2/40">
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="group" aria-label="Sankey of positive defect cost. Select a node to highlight related paths.">
          <defs>{flow.links.map((l,i)=><linearGradient key={i} id={`${uid}-${i}`}><stop offset="0%" stopColor={positions.get(l.source)?.color}/><stop offset="100%" stopColor={positions.get(l.target)?.color}/></linearGradient>)}</defs>
          {FLOW_MODES[mode].map((d,i)=><text key={i} x={xs[i]} y={22} fill="var(--ink-2)" fontSize={13} fontWeight={600}>{d[0]!.toUpperCase()+d.slice(1)}</text>)}
          {flow.links.map((l,i)=>{const a=positions.get(l.source)!,b=positions.get(l.target)!;const h=l.value*scale,sy=a.y+(outgoing.get(a.id)??0),ty=b.y+(incoming.get(b.id)??0);outgoing.set(a.id,(outgoing.get(a.id)??0)+h);incoming.set(b.id,(incoming.get(b.id)??0)+h);const x=a.x+nodeW,mid=(x+b.x)/2;const on=!active||activeLinks.has(JSON.stringify([l.source,l.target]));return <path key={i} d={`M${x},${sy} C${mid},${sy} ${mid},${ty} ${b.x},${ty} L${b.x},${ty+h} C${mid},${ty+h} ${mid},${sy+h} ${x},${sy+h} Z`} fill={`url(#${uid}-${i})`} fillOpacity={on ? .55 : .08}><title>{`${a.label} → ${b.label}\n${money(l.value)} · ${pct(l.value/flow.positive,1)}`}</title></path>;})}
          {[...positions.values()].map(n=><g key={n.id} role="button" tabIndex={0} aria-label={`${n.label}: ${money(n.value)}`} aria-pressed={active===n.id} className="cursor-pointer" onClick={()=>setFocus(active===n.id?null:n.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFocus(active===n.id?null:n.id);}}}><title>{`${n.label}\n${money(n.value)} · ${pct(n.value/flow.positive,1)}`}</title><rect x={n.x} y={n.y} width={nodeW} height={n.h} rx={Math.min(4,n.h/2)} fill={n.color} stroke={active===n.id?'var(--ink)':'none'}/><text x={n.x+nodeW+8} y={n.y+Math.min(14,n.h/2+4)} fontSize={11} fill="var(--ink)">{n.label.length>30?n.label.slice(0,29)+'…':n.label}<tspan x={n.x+nodeW+8} dy={13} fill="var(--ink-3)" fontSize={10}>{money(n.value)} · {pct(n.value/flow.positive,1)}</tspan></text></g>)}
        </svg>
      </div>:<p className="p-4 text-sm text-ink-3">No positive defect cost in this selection.</p>}
      {flow.positive>0&&flow.shown===0?<p className="px-4 pt-2 text-sm text-ink-3">The largest items of each level share no path. Choose more top nodes.</p>:null}
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-xs"><span className="text-ink-3">Select a node to highlight paths and inspect full names below.</span>{selected?<Button size="sm" onClick={()=>setFocus(null)}>Clear selection</Button>:null}</div>
      <div className="mx-4 mb-4 rounded-2xl border border-line p-3">
        <p className="break-words text-sm font-medium">{selected?selected.label:'Largest paths'} {selected?`· ${money(selected.value)} (${pct(selected.value/flow.positive,1)})`:''}</p>
        <div className="mt-2 max-h-72 overflow-auto">{[...activePaths].sort((a,b)=>b.value-a.value).slice(0,50).map(p=><div key={JSON.stringify(p.ids)} className="flex items-start justify-between gap-3 border-b border-line py-2 text-xs last:border-0"><span className="min-w-0 break-words">{p.ids.map(id=>positions.get(id)?.label).join(' → ')}</span><span className="shrink-0 tabular">{money(p.value)} · {pct(p.value/flow.positive,1)}</span></div>)}</div>
        <p className="mt-2 text-2xs text-ink-3">Showing up to 50 paths. Categories come from Settings, Defect classification, and are not a confirmed root cause. Defect cost is not official Net Workloss.</p>
      </div>
    </>:null}
  </Card>;
}
