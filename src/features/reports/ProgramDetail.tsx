import { kpiAccent } from '@/services/reports/kpi-accents';
import type { CSSProperties } from 'react';
import { formatCell } from '@/services/reports/format';
import { splitProgramLabel } from '@/services/reports/program-label';
import type { ProgramDetailModel } from '@/services/reports/model';
import { programMix } from '@/services/reports/program-detail';
import { num } from '@/utils/format';
const DEFECT_COLORS = Array.from({length:8},(_,i)=>`var(--viz-cat-${i+1})`);
const SALMON = 'var(--viz-unexplained)';
function Ring({segments,center,caption}:{segments:{value:number;color:string}[];center:string;caption:string}) {
  const total=segments.reduce((a,s)=>a+s.value,0); let offset=0;
  return <svg viewBox="0 0 160 160" className="mx-auto w-full max-w-48" role="img" aria-label={`${caption}: ${center}`}>
    <circle cx="80" cy="80" r="60" fill="none" stroke="var(--surface-3)" strokeWidth="18"/>
    {segments.map((s,i)=>{const len=total>0?s.value/total*377:0; const start=offset;offset+=len;return <circle key={i} cx="80" cy="80" r="60" fill="none" stroke={s.color} strokeWidth="17" strokeDasharray={`${len} ${377-len}`} strokeDashoffset={-start} transform="rotate(-90 80 80)"/>;})}
    <text x="80" y="78" textAnchor="middle" fill="var(--ink)" fontSize="15" fontWeight="600">{center}</text><text x="80" y="94" textAnchor="middle" fill="var(--ink-3)" fontSize="9">{caption}</text>
  </svg>;
}
export function ProgramDetail({d,note}:{d:ProgramDetailModel;note?:string}) {
  const m=programMix(d);
  const program=splitProgramLabel(d.program,d.classes||'Unclassified');
  return <section className="mt-8 rounded-3xl border border-line bg-surface-2/40 p-5 print:break-before-page">
    <p className="text-xs font-semibold uppercase tracking-wide text-accent-strong">Top defects by program</p>
    <h3 className="mt-1 break-words text-xl font-semibold">{program.name}</h3><p className="mt-1 text-sm text-ink-2"><span className="font-semibold text-ink">{program.classLabel}</span>{d.machines ? <span className="ml-2 text-xs">· {d.machines}</span> : null}</p>
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{[{label:'Finished goods',value:formatCell(d.finished,'money')},{label:'Net Workloss',value:formatCell(d.net,'acct')},{label:'Workloss %',value:formatCell(d.rate,'pct')},{label:'Included defect cost',value:formatCell(m.defectTotal,'money')}].map(k=><div key={k.label} style={{'--metric-accent':kpiAccent(k.label)} as CSSProperties} className="wms-metric-tile rounded-2xl border border-line bg-surface p-3"><p className="text-xs text-ink-3">{k.label}</p><p className="mt-1 text-lg font-semibold">{k.value}</p></div>)}</div>
    {d.periodShare!==undefined&&<div className="mt-3 grid gap-2 rounded-xl border border-line bg-surface p-3 sm:grid-cols-2"><div><p className="text-xs text-ink-3">Share of period Net Workloss</p><p className="text-lg font-semibold tabular">{formatCell(d.periodShare,'pct')}</p></div><div><p className="text-xs text-ink-3">Share of positive named-program loss</p><p className="text-lg font-semibold tabular">{formatCell(d.positiveShare??null,'pct')}</p></div></div>}
    {d.previous&&<div className="mt-3 rounded-xl border border-line bg-surface p-3"><p className="text-xs font-semibold">Prior period · {d.previous.from} to {d.previous.to}</p><p className="mt-1 text-xs text-ink-3">FGC {formatCell(d.previous.finished,'money')} · Net WL {formatCell(d.previous.net,'acct')} · WL {formatCell(d.previous.rate,'pct')}</p></div>}
    <div className="mt-5 grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
      <div className="rounded-2xl bg-surface p-4"><h4 className="font-medium">Production quantities</h4><Ring segments={[{value:m.good,color:'var(--good)' },{value:m.affected,color:'var(--viz-alert)' }]} center={formatCell(m.share,'pct1')} caption="Affected share"/><p className="flex justify-between gap-2 text-sm"><span>Good qty</span><strong className="text-good-ink">{num(d.goodQty,1)}</strong></p><p className="mt-2 flex justify-between gap-2 text-sm"><span>Affected qty</span><strong style={{color:'var(--viz-alert)' }}>{num(d.affectedQty,1)}</strong></p></div>
      <div className="rounded-2xl bg-surface p-4"><h4 className="font-medium">Included defect cost</h4><div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]"><Ring segments={d.defects.map((x,i)=>({value:x.cost,color:DEFECT_COLORS[i%DEFECT_COLORS.length]!}))} center={formatCell(m.defectTotal,'money')} caption="Defect cost"/><div className="space-y-3">{d.defects.map((x,i)=><div key={i} className="flex items-start gap-2 text-xs"><span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{background:DEFECT_COLORS[i%DEFECT_COLORS.length]}}/><span className="min-w-0 flex-1 break-words">{x.code}<span className="block text-ink-3">{num(x.quantity,1)} qty</span></span><strong>{formatCell(x.cost,'money')}</strong></div>)}{!d.defects.length&&<p className="text-xs text-ink-3">No positive included defect costs.</p>}</div></div></div>
    </div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4" style={{borderColor:SALMON,background:'color-mix(in srgb, var(--viz-unexplained) 14%, var(--surface))'}}><div><span className="block text-xs font-semibold" style={{color:SALMON}}>UNEXPLAINED COST</span><strong className="text-xl" style={{color:SALMON}}>{formatCell(d.unexplained,'acct')}</strong></div><div><span className="block text-xs font-semibold" style={{color:SALMON}}>UNEXPLAINED %</span><strong className="text-xl" style={{color:SALMON}}>{formatCell(d.unexplainedRate,'pct')}</strong></div></div>
    {note&&<p className="mt-3 text-2xs text-ink-3">{note}</p>}
  </section>;
}
