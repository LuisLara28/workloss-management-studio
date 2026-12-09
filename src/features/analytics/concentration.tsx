import { useState } from 'react';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { axisScale } from '@/components/charts/scales';
import type { ProgramRecurrence } from '@/services/analytics.service';
import { money, num, pct } from '@/utils/format';
import { concentrationGroup, CONCENTRATION_GROUPS, type ConcentrationGroup } from './concentration-model';

/** Recurring high cost takes the critical colour; the other groups use style colours that stay distinct from it. */
const COLORS: Record<ConcentrationGroup, string> = {
  recurringHigh: 'var(--chart-over)', isolatedHigh: 'var(--chart-line)',
  recurringLow: 'var(--series-1)', lowPriority: 'var(--series-neutral-strong)',
  insufficient: 'var(--ink-3)',
};
const W = 880, H = 370, L = 88, R = 28, T = 24, B = 52;
const PW = W - L - R, PH = H - T - B;

export function ConcentrationChart({ programs, defaultRecurrence, defaultCost, minOrders, loading, onOpen }: {
  programs: ProgramRecurrence[];
  defaultRecurrence: number;
  defaultCost: number;
  minOrders: number;
  loading: boolean;
  onOpen: (program: ProgramRecurrence) => void;
}) {
  const [recOverride, setRecOverride] = useState<number | null>(null);
  const [costOverride, setCostOverride] = useState<number | null>(null);
  const [mode, setMode] = useState<'bubble' | 'scatter'>(() => {
    try { return localStorage.getItem('wms.concentration.mode') === 'scatter' ? 'scatter' : 'bubble'; } catch { return 'bubble'; }
  });
  const [grid, setGrid] = useState(() => {
    try { return localStorage.getItem('wms.concentration.grid') !== 'false'; } catch { return true; }
  });
  const changeMode = (value: 'bubble' | 'scatter') => {
    setMode(value);
    try { localStorage.setItem('wms.concentration.mode', value); } catch { /* session only */ }
  };
  const changeGrid = (value: boolean) => {
    setGrid(value);
    try { localStorage.setItem('wms.concentration.grid', String(value)); } catch { /* session only */ }
  };
  const [group, setGroup] = useState<ConcentrationGroup | 'all'>('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const recurrence = recOverride ?? defaultRecurrence;
  const cost = costOverride ?? defaultCost;
  const points = programs.filter((p) => Number.isFinite(p.net) && Number.isFinite(p.recurrenceRate));
  const classify = (p: ProgramRecurrence) => concentrationGroup(p, recurrence, cost, minOrders);
  const visible = points.filter((p) => group === 'all' || classify(p) === group);
  const selected = visible.find((p) => p.programId === selectedId) ?? null;
  const scale = axisScale([...points.map((p) => p.net), cost]);
  // Include a margin for marker radii, even on the 0% / 100% endpoints.
  const px = (v: number) => L + 16 + v * (PW - 32);
  const py = (v: number) => T + 16 + (scale.domain[1] - v) / (scale.domain[1] - scale.domain[0]) * (PH - 32);
  const maxOrders = Math.max(1, ...points.map((p) => p.orders));
  const radius = (p: ProgramRecurrence) => mode === 'scatter' ? 5 : Math.max(4, 15 * Math.sqrt(p.orders / maxOrders));
  const recX = px(recurrence), costY = py(cost);
  return (
    <Card className="col-span-12 overflow-hidden">
      <CardHeader title="Workloss concentration analysis" description="Find recurring high-cost programs and distinguish concentrated single-order losses. Each point is a program in the selected period." />
      <div className="flex flex-wrap items-end gap-3 px-4 pt-4 text-xs">
        <label className="flex flex-col gap-1 text-ink-3">Recurrence threshold (%)
          <input type="number" min={0} max={100} step={5} value={Math.round(recurrence * 10000) / 100} onChange={(e) => setRecOverride(e.target.value === '' ? null : Math.min(100, Math.max(0, Number(e.target.value))) / 100)} className="h-8 w-32 rounded-full border border-line bg-surface-2 px-3 text-ink" />
        </label>
        <label className="flex flex-col gap-1 text-ink-3">High-loss threshold ($)
          <input type="number" min={0} step={100} value={cost} onChange={(e) => setCostOverride(e.target.value === '' ? null : Math.max(0, Number(e.target.value)))} className="h-8 w-36 rounded-full border border-line bg-surface-2 px-3 text-ink" />
        </label>
        <Segmented label="Concentration chart type" value={mode} onChange={changeMode} options={[{value:'bubble',label:'Bubble'},{value:'scatter',label:'Scatter'}]} />
        <label className="flex h-8 items-center gap-1.5 text-ink-3"><input type="checkbox" checked={grid} onChange={(e) => changeGrid(e.target.checked)} /> Gridlines</label>
        <Button size="sm" onClick={() => {setRecOverride(null);setCostOverride(null);changeMode('bubble');changeGrid(true);setGroup('all');setSelectedId(null);}}>Reset</Button>
      </div>
      <div className="flex flex-wrap gap-2 px-4 pt-4">
        {CONCENTRATION_GROUPS.map((g) => {
          const list = points.filter((p) => classify(p) === g.id);
          return <button key={g.id} type="button" aria-pressed={group === g.id} onClick={() => setGroup(group === g.id ? 'all' : g.id)} className={`rounded-2xl border px-3 py-2 text-left transition-colors ${group === g.id ? 'border-line-strong bg-surface-3' : 'border-line bg-surface-2 hover:bg-surface-3'}`}>
            <span className="flex items-center gap-1.5 text-2xs text-ink-2"><span className="h-2 w-2 rounded-full" style={{background:COLORS[g.id]}} />{g.label}</span>
            <span className="mt-1 block text-sm font-semibold tabular">{num(list.length)} <span className="text-2xs font-normal text-ink-3">programs · {money(list.reduce((sum,p)=>sum+p.net,0), {compact:true})}</span></span>
          </button>;
        })}
        {group !== 'all' ? <Button size="sm" onClick={() => setGroup('all')}>Show all</Button> : null}
      </div>
      {loading ? <p className="p-4 text-xs text-ink-3">Loading program analysis…</p> : null}
      {!loading && points.length === 0 ? <p className="p-4 text-xs text-ink-3">No programs in the selected period.</p> : null}
      {points.length > 0 ? <div className="mx-4 mt-3 rounded-2xl border border-line bg-surface-2/40">
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="group" aria-label="Workloss concentration plot. Select a program point for details.">
          <rect x={L} y={T} width={recX-L} height={costY-T} rx={8} fill={COLORS.isolatedHigh} opacity={0.06}/>
          <rect x={recX} y={T} width={L+PW-recX} height={costY-T} rx={8} fill={COLORS.recurringHigh} opacity={0.07}/>
          <rect x={recX} y={costY} width={L+PW-recX} height={T+PH-costY} rx={8} fill={COLORS.recurringLow} opacity={0.06}/>
          {scale.ticks.map((v) => <g key={v}>{grid ? <line x1={L} x2={L+PW} y1={py(v)} y2={py(v)} stroke="var(--line)" strokeDasharray="3 5"/> : null}<text x={L-8} y={py(v)+4} textAnchor="end" fontSize={11} fill="var(--ink-3)">{money(v,{compact:true})}</text></g>)}
          {[0,.25,.5,.75,1].map((v) => <g key={v}>{grid ? <line x1={px(v)} x2={px(v)} y1={T} y2={T+PH} stroke="var(--line)" strokeDasharray="3 5"/> : null}<text x={px(v)} y={T+PH+20} textAnchor="middle" fontSize={11} fill="var(--ink-3)">{pct(v,0)}</text></g>)}
          <line x1={L} x2={L+PW} y1={py(0)} y2={py(0)} stroke="var(--line-strong)" />
          <line x1={recX} x2={recX} y1={T} y2={T+PH} stroke="var(--ink-3)" strokeDasharray="5 5"/>
          <line x1={L} x2={L+PW} y1={costY} y2={costY} stroke="var(--ink-3)" strokeDasharray="5 5"/>
          <text x={L+PW/2} y={H-6} textAnchor="middle" fontSize={12} fill="var(--ink-2)">Orders with positive Net Workloss (%)</text>
          <text x={15} y={T+PH/2} transform={`rotate(-90 15 ${T+PH/2})`} textAnchor="middle" fontSize={12} fill="var(--ink-2)">Net Workloss ($)</text>
          {[...visible].sort((a,b) => b.orders-a.orders).map((p) => <g key={p.programId} role="button" tabIndex={0} aria-label={`${p.code}: ${money(p.net)}, ${pct(p.recurrenceRate,0)} recurrence, ${p.orders} orders`} aria-pressed={selected?.programId === p.programId} className="cursor-pointer" onClick={() => setSelectedId(p.programId)} onKeyDown={(e) => {if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelectedId(p.programId);}}}>
            <title>{`${p.code}\nNet Workloss: ${money(p.net)}\nOrders with loss: ${p.ordersWithLoss}/${p.orders}\nLargest PO share: ${pct(p.concentration,0)}`}</title>
            <circle cx={px(p.recurrenceRate)} cy={py(p.net)} r={radius(p)} fill={COLORS[classify(p)]} fillOpacity={classify(p)==='insufficient'?0.20:0.65} stroke={selected?.programId===p.programId?'var(--ink)':COLORS[classify(p)]} strokeWidth={selected?.programId===p.programId?2.5:1.2}/>
          </g>)}
        </svg>
      </div> : null}
      <div className="flex flex-wrap justify-between gap-2 px-4 py-2 text-2xs text-ink-3">
        <span>{mode==='bubble'?'Bubble size represents number of orders.':'All markers have the same size.'} Click a point or choose a program below.</span>
        <span>Fewer than {minOrders} orders: insufficient history.</span>
      </div>
      {visible.length > 0 ? <div className="mx-4 mb-4 rounded-2xl border border-line bg-surface-2 p-3">
        <label className="block text-xs text-ink-3">Program details
          <select value={selected?.programId ?? ''} onChange={(e)=>setSelectedId(e.target.value ? Number(e.target.value):null)} className="mt-1 block w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink">
            <option value="">Select a program</option>
            {[...visible].sort((a,b)=>b.net-a.net).map((p)=><option key={p.programId} value={p.programId}>{p.code} — {money(p.net)}</option>)}
          </select>
        </label>
        {selected ? <>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><h3 className="min-w-0 break-words text-sm font-semibold">{selected.code}</h3><Button size="sm" variant="primary" disabled={loading} onClick={()=>onOpen(selected)}>Open orders / investigate</Button></div>
          <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
            {[
              ['Net Workloss',money(selected.net)],['Workloss rate',pct(selected.rate)],['Orders',num(selected.orders)],['Production days',num(selected.productionDays)],['Orders with loss',`${num(selected.ordersWithLoss)} · ${pct(selected.recurrenceRate,0)}`],['Largest PO share',pct(selected.concentration,0)],['Largest PO loss',money(selected.largestOrderLoss)],['Largest PO',selected.largestOrder?.orderNumber??'—'],
            ].map(([label,value])=><div key={label} className="rounded-xl border border-line bg-surface p-2.5"><p className="text-2xs text-ink-3">{label}</p><p className="mt-1 break-all text-sm font-semibold tabular">{value}</p></div>)}
          </div>
          <p className="mt-2 text-2xs text-ink-3">Quadrants are screening rules, not a root-cause diagnosis. A high largest-PO share can indicate an isolated spike even when recurrence is high.</p>
        </>:null}
      </div>:null}
    </Card>
  );
}
