import { kpiAccent } from '@/services/reports/kpi-accents';
import type { CSSProperties } from 'react';
import { usePageSession } from '@/hooks/use-page-session';
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useSettings } from '@/app/queries';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { GlobalBar } from '@/components/charts/global-bar';
import { useAppearance } from '@/features/appearance/appearance';
import { getDb } from '@/database/client';
import { FilterBar } from '@/features/filters/FilterBar';
import { useFilters } from '@/features/filters/filters-context';
import { useOrderPanel } from '@/features/orders/order-panel';
import { getRawSetting, setSetting } from '@/repositories/settings.repo';
import { money, num, pct } from '@/utils/format';
import { CATALOG_KEY, CATALOG_HEADERS, parseCatalog, normalize, catalogMatches, type ConstructionCatalog } from '@/features/program-investigation/catalog';
import { SEARCH_MODES, type SearchMode, loadExplorerOrders, orderValues, selectOrders, summarizeOrders, explorerDefects } from '@/features/program-investigation/data';
import { loadRawCatalog } from '@/features/program-investigation/raw-catalog';
import { HandoverEvidence } from '@/features/program-investigation/HandoverEvidence';
import { measures, sumsFromRow } from '@/services/calc/engine';
import { DefectScopeFilter, scopeLabel, useDefectScope } from '@/features/filters/DefectScope';

const control = 'min-w-0 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink';
export function ProgramInvestigationPage() {
  const { filters } = useFilters(); const cfg = useSettings().data?.calcConfig;
  const defectScope = useDefectScope(cfg);
  const { appearance } = useAppearance(); const panel = useOrderPanel(); const qc = useQueryClient();
  const [mode,setMode] = usePageSession<SearchMode>('pi.mode', 'Program'); const [value,setValue] = usePageSession('pi.value', ''); const [search,setSearch] = usePageSession('pi.search', '');
  const [linked,setLinked] = usePageSession('pi.linked', true); const [message,setMessage] = useState(''); const [busy,setBusy] = useState(false);
  const [granularity,setGranularity] = usePageSession<'daily'|'weekly'|'monthly'>('pi.granularity', 'daily'); const [metric,setMetric] = usePageSession<'net'|'rate'>('pi.metric', 'net'); const [page,setPage] = useState(0);
  // Construction comparison starts closed: it is reference data, reviewed once.
  const [showConstruction,setShowConstruction] = usePageSession('pi.construction', false);
  const catalogQ = useQuery({queryKey:['pi-catalog'],queryFn:async()=> (await getRawSetting(await getDb(),CATALOG_KEY)) as ConstructionCatalog|null});
  const rawQ = useQuery({queryKey:['pi-raw-catalog'],queryFn:async()=>loadRawCatalog(await getDb())});
  const rawByOrder = rawQ.data?.byOrder;
  const imported = useMemo(()=>catalogQ.data?.rows ?? [],[catalogQ.data]);
  // Live observations are authoritative; CSV remains an optional fallback for legacy orders.
  const catalog = useMemo(()=>{
    const raw=rawQ.data?.rows??[];
    const key=(r: (typeof raw)[number])=>JSON.stringify(CATALOG_HEADERS.slice(0,3).map(h=>normalize(r[h])));
    const keys=new Set(raw.map(key));
    return [...raw,...imported.filter(r=>!keys.has(key(r)))];
  },[rawQ.data,imported]);
  const q = useQuery({queryKey:['pi-orders',filters,cfg],enabled:!!filters&&!!cfg,queryFn:async()=>loadExplorerOrders(await getDb(),filters!,cfg!)});
  const all = q.data ?? [];
  const choices = useMemo(()=> {
    const observed = all.flatMap(o=>orderValues(o,mode,imported,linked,rawByOrder));
    if(mode==='PLM Code'||mode==='Program Nameplate') observed.push(...catalog.map(r=>r[mode==='PLM Code'?CATALOG_HEADERS[1]:CATALOG_HEADERS[0]]));
    return [...new Map(observed.filter(Boolean).map(v=>[normalize(v),v])).values()].sort((a,b)=>a.localeCompare(b));
  },[all,mode,catalog,imported,linked,rawByOrder]);
  const selected = useMemo(()=>selectOrders(all,mode,value,imported,linked,rawByOrder),[all,mode,value,imported,linked,rawByOrder]);
  const s = useMemo(()=>cfg?summarizeOrders(selected,cfg):null,[selected,cfg]);
  const defects = useQuery({queryKey:['pi-defects',filters,defectScope.scoped,mode,value,linked,catalogQ.data?.importedAt,rawQ.dataUpdatedAt,q.dataUpdatedAt],enabled:!!cfg&&!!value&&q.isSuccess&&rawQ.isSuccess,queryFn:async()=>explorerDefects(await getDb(),selected,defectScope.scoped!)});
  const constructions = useMemo(()=> {
    if(!value)return [];
    if(mode==='PLM Code'||mode==='Program Nameplate')return catalog.filter(r=>normalize(r[mode==='PLM Code'?CATALOG_HEADERS[1]:CATALOG_HEADERS[0]])===normalize(value));
    const out=new Set(catalog.filter(r=>mode==='Stock Item'&&normalize(r['Stock Item'])===normalize(value)));
    for(const o of selected){ for(const r of rawByOrder?.get(o.order_number)??catalogMatches(imported,o.stock_item,o.program))out.add(r); if(linked&&o.upstream_order)for(const r of rawByOrder?.get(o.upstream_order)??catalogMatches(imported,o.upstream_stock,o.upstream_program))out.add(r); }
    return [...out];
  },[catalog,value,mode,selected,linked,rawByOrder,imported]);
  async function importCatalog(file: File) {
    setBusy(true);setMessage('');
    try {const rows=parseCatalog(await file.text());await setSetting(await getDb(),CATALOG_KEY,{filename:file.name,importedAt:new Date().toISOString(),rows});await qc.invalidateQueries({queryKey:['pi-catalog']});setValue('');setSearch('');setPage(0);setMessage(`${rows.length} construction records saved.`);}
    catch(e){setMessage(`Import failed: ${e instanceof Error?e.message:String(e)}`);}finally{setBusy(false);}
  }
  const safePage = Math.min(page, Math.max(0, Math.ceil(selected.length/40)-1));
  const trend = (s?.[granularity]??[]).map(r=>({label:r.label,net:r.m.netWorkloss,rate:r.m.rate}));
  const curve=appearance.lineStyle==='smooth'?'monotone':'linear';
  const defRows=defects.data??[]; const maxDefect=Math.max(1,...defRows.map(r=>r.cost));
  return <div className="mx-auto max-w-[1600px] px-6 py-5 space-y-4">
    <header><h1 className="wms-page-heading text-2xl font-semibold">Program Investigation</h1><p className="text-sm text-ink-3">Explore production history, material construction and process defects before opening a formal investigation.</p></header>
    <FilterBar/>
    <Card className="p-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-medium">Construction catalog</h2><p className="text-xs text-ink-3">{rawQ.isLoading?'Reading retained Cognos Raw Data…':rawQ.isError?`Raw Data catalog could not be loaded: ${String(rawQ.error)}`:`${rawQ.data?.rows.length??0} observed constructions · ${rawQ.data?.byOrder.size??0} orders with source identity · ${imported.length} optional CSV records`}</p></div><label className="cursor-pointer rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs">{busy?'Importing…':'Import optional legacy catalog CSV'}<input className="sr-only" type="file" accept=".csv,text/csv" disabled={busy} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void importCatalog(file);}}/></label></div>{message&&<p role="status" className="text-xs">{message}</p>}
      <div className="grid gap-3 md:grid-cols-[minmax(160px,1fr)_minmax(200px,1fr)_minmax(280px,2fr)]"><label className="grid gap-1 text-xs text-ink-3">Search by<select className={control} value={mode} onChange={e=>{setMode(e.target.value as SearchMode);setValue('');setSearch('');setPage(0);}}>{SEARCH_MODES.map(m=><option key={m}>{m}</option>)}</select></label><label className="grid gap-1 text-xs text-ink-3">Find in list<input className={control} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Type to filter choices"/></label><label className="grid gap-1 text-xs text-ink-3">Select value<select className={control} value={value} onChange={e=>{setValue(e.target.value);setPage(0);}}><option value="">Select… ({choices.length} values)</option>{choices.filter(v=>v===value||normalize(v).includes(normalize(search))).map(v=><option key={v} value={v}>{v}</option>)}</select></label></div>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={linked} onChange={e=>{setLinked(e.target.checked);setPage(0);}}/> Include database-linked downstream Bake orders (except direct order lookup)</label><p className="text-xs text-ink-3">Order costs are counted once. Machine labels and personnel refer to the booked production order; the linked upstream machine is shown separately. Nameplate = original Program; PLM = original PPS - Program. Missing or conflicting source identities are not guessed. The optional CSV is used only for orders without retained source identity.</p>
    </Card>
    {q.isError?<Card className="p-4 text-bad-ink">Could not load production orders: {String(q.error)}</Card>:q.isLoading?<p>Loading production history…</p>:null}
    {value&&s&&<><Card className="p-4"><p className="text-xs text-ink-3">{mode} · Selected period · {num(selected.length)} orders</p><h2 className="text-xl font-semibold break-words">{value}</h2>{!selected.length&&<p className="mt-2 text-sm text-ink-3">No matched orders in this period. Try a longer date window or check the catalog mapping.</p>}<div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[{l:'Net Workloss',v:money(s.m.netWorkloss)},{l:'Workloss %',v:pct(s.m.rate)},{l:'Finished goods',v:money(s.m.finishedGoodsCost)},{l:'Production orders',v:num(selected.length)},{l:'Produced quantity',v:num(s.produced,1)},{l:'Rejected (explained)',v:num(s.rejected,1)},{l:'Unexplained cost',v:money(s.m.unexplainedCost),salmon:true},{l:'Unexplained %',v:pct(s.m.unexplainedRate),salmon:true}].map(k=><div key={k.l} style={{'--metric-accent':kpiAccent(k.l)} as CSSProperties} className="wms-metric-tile rounded-xl border border-line bg-surface-2 p-3"><p className="text-xs text-ink-3">{k.l}</p><p className="mt-1 text-xl font-semibold tabular" style={k.salmon?{color:'var(--viz-unexplained)'}:undefined}>{k.v}</p></div>)}</div></Card>
    <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"><Card className="flex min-w-0 flex-col"><CardHeader title="Performance trend" description="Official amounts · observed production dates only" actions={<><select className={control} value={granularity} onChange={e=>setGranularity(e.target.value as 'daily'|'weekly'|'monthly')}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select><select className={control} value={metric} onChange={e=>setMetric(e.target.value as 'net'|'rate')}><option value="net">Net Workloss</option><option value="rate">Workloss %</option></select></>}/><div className="relative min-h-[300px] flex-1"><div className="absolute inset-3"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={trend} margin={{top:16,right:20,left:5,bottom:8}}><CartesianGrid stroke="var(--line)" vertical={false} strokeDasharray="3 4"/><XAxis dataKey="label" tick={{fontSize:10,fill:'var(--ink-3)'}} minTickGap={25}/><YAxis tick={{fontSize:10,fill:'var(--ink-3)'}} width={62} tickFormatter={v=>metric==='net'?money(v,{compact:true}):pct(v,1)}/><Tooltip contentStyle={{background:'var(--surface)',border:'1px solid var(--line)',borderRadius:12,color:'var(--ink)'}} formatter={v=>typeof v==='number'?(metric==='net'?money(v):pct(v)):'—'}/>{metric==='net'?<Bar dataKey="net" name="Net Workloss" fill="var(--series-1)" shape={<GlobalBar/>} maxBarSize={28} isAnimationActive={false}/>:<><Area dataKey="rate" type={curve} stroke="none" fill="var(--chart-line)" fillOpacity={.13} connectNulls isAnimationActive={false}/><Line dataKey="rate" name="Workloss %" type={curve} stroke="var(--chart-line)" strokeWidth={2} dot={{ r: 3, fill: "var(--chart-line)", stroke: "var(--surface)", strokeWidth: 1.5 }} connectNulls isAnimationActive={false}/></>}</ComposedChart></ResponsiveContainer></div></div></Card>
    <Card><CardHeader title="Defect fingerprint" description={`Defect cost of the selected orders · ${scopeLabel(defectScope.categories)}`} actions={filters?<DefectScopeFilter filters={filters}/>:null}/><div className="p-4 space-y-2">{defects.isError?<p role="alert">Could not load defects.</p>:defects.isLoading?<p>Loading defects…</p>:defRows.length?defRows.filter(d=>d.cost>0).slice(0,8).map(d=><div key={d.code}><div className="flex justify-between gap-2 text-xs"><span className="break-words">{d.code}</span><strong className="shrink-0">{money(d.cost)}</strong></div><div className="mt-1 h-2 rounded-full bg-surface-3"><div className="h-full rounded-full" style={{width:`${d.cost/maxDefect*100}%`,background:'var(--series-1)'}}/></div><p className="text-2xs text-ink-3">{num(d.quantity,1)} affected quantity · {d.orders} orders</p></div>):<p className="text-sm text-ink-3">No included defect records.</p>}</div></Card></div>
    <div className="grid gap-4 md:grid-cols-2">{[{title:'By booked machine',rows:s.machines},{title:'By class',rows:s.classes}].map(g=><Card key={g.title}><CardHeader title={g.title}/><div className="p-4 space-y-2">{g.rows.map(r=><div key={r.label} className="grid grid-cols-[1fr_auto_auto] gap-3 text-xs border-b border-line pb-2"><span>{r.label} · {r.orders} orders</span><strong>{money(r.m.netWorkloss)}</strong><span>{pct(r.m.rate)}</span></div>)}</div></Card>)}</div>
    <Card><CardHeader title="Construction comparison" description={`Observed Raw Data construction · not a verified current BOM or a costing source · ${num(constructions.length)} record${constructions.length===1?'':'s'}`} actions={<Button size="sm" aria-expanded={showConstruction} onClick={()=>setShowConstruction(!showConstruction)}>{showConstruction?'Hide':'Show'}</Button>}/>{showConstruction&&<div className="grid gap-3 p-4 lg:grid-cols-2">{constructions.length?constructions.slice(0,100).map((r,i)=><div key={i} className="rounded-xl border border-line p-3 space-y-1"><p className="font-semibold break-words">{r[CATALOG_HEADERS[0]]||'Nameplate not recorded'}</p><p className="text-xs">PLM {r[CATALOG_HEADERS[1]]||'—'} · Item {r['Stock Item']}</p><p className="text-xs text-ink-3 break-words">{r['Product Description']}</p>{CATALOG_HEADERS.slice(9,15).map(h=><div key={h} className="text-xs break-words"><span className="text-ink-3">{h.split(' - ')[0]}: </span>{r[h]||'—'}</div>)}<p className="text-xs text-ink-3">Setups: {r['Flame Setups Observed']||'—'} · {r['Setup Data Status']}</p></div>):<p className="text-xs text-ink-3">No unambiguous catalog matches.</p>}{constructions.length>100&&<p>Showing first 100 of {constructions.length} records. Narrow the search to inspect remaining constructions.</p>}</div>}</Card>
    {filters&&cfg&&<HandoverEvidence filters={filters} cfg={cfg} mode={mode} value={value} linked={linked} imported={imported} rawByOrder={rawByOrder} rawVersion={rawQ.dataUpdatedAt} catalogVersion={catalogQ.dataUpdatedAt} ready={rawQ.isSuccess&&catalogQ.isSuccess}/>}
    <Card><CardHeader title="Production history & LAM / BAKE links" description="Open any order for source details. Related Bake orders retain their own booked costs and personnel."/><div className="overflow-x-auto p-4"><table className="w-full text-xs text-left"><thead className="text-ink-3"><tr>{['Order','Date','Program / item','Machine','Supervisor / leader','Upstream','Net WL','Rate'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{selected.slice(safePage*40,safePage*40+40).map(o=><tr key={o.id} className="border-t border-line"><td className="p-2"><button className="underline" onClick={()=>panel.openOrder(o.id)}>{o.order_number}</button></td><td className="p-2">{o.production_date}</td><td className="min-w-48 p-2 break-words">{o.program}<div className="text-ink-3">{o.stock_item} · {o.flame_setup}</div></td><td className="p-2">{o.machine}</td><td className="p-2">{o.supervisor??'Unassigned'} / {o.leader??'Unassigned'}</td><td className="p-2">{o.upstream_order??'—'} {o.upstream_machine}</td><td className="p-2 whitespace-nowrap">{money(o.net_wl)}</td><td className="p-2">{pct(measures(sumsFromRow(o),cfg!).rate)}</td></tr>)}</tbody></table><div className="mt-3 flex items-center justify-end gap-2"><Button size="sm" disabled={safePage===0} onClick={()=>setPage(Math.max(0,safePage-1))}>Previous</Button><span className="text-xs">Page {safePage+1} / {Math.max(1,Math.ceil(selected.length/40))}</span><Button size="sm" disabled={(safePage+1)*40>=selected.length} onClick={()=>setPage(safePage+1)}>Next</Button></div></div></Card></>}
  </div>;
}
