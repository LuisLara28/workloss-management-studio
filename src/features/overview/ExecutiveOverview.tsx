import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowUpRight, CalendarDays, Gauge, Layers3, Clock3, TrendingUp } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Segmented } from '@/components/ui/segmented';
import { Button } from '@/components/ui/button';
import { ExecutivePillars, ExecutiveTrendChart, type ExecutiveChartEngine } from './ExecutiveCharts';
import { useChartTuning } from '@/features/appearance/appearance';
import { useAssistant } from '@/features/assistant/AssistantProvider';
import { LiveMori } from '@/features/assistant/components/LiveMori';
import { useResolvedOee } from '@/features/productivity/oee';
import { KpiStatusBadge, PreliminaryBadge } from '@/features/productivity/labels';
import { premiumOee } from '@/features/flame/premium-oee-model';
import { pctWith, versusTarget } from '@/services/productivity/oee-settings';
import { evaluationLabel } from '@/services/targets.service';
import { eachDay, todayISO, shiftISO } from '@/utils/dates';
import { hours, money, num, pct, pp } from '@/utils/format';
import { usePageSession } from '@/hooks/use-page-session';
import { useExecutiveEquipment, useExecutiveImprovement, useExecutivePerformance, useExecutiveQuality } from './executive-data';
import { executiveRange, executiveSeries, type ExecutivePreset, type observedCoverage } from './executive-model';
import './premium-overview.css';
import './executive-overview.css';

function Coverage({ coverage }: { coverage: ReturnType<typeof observedCoverage> }) {
  return <p className="exec-note">{coverage.from ? `Observed: ${coverage.from} – ${coverage.to} · ${num(coverage.days)} distinct dates` : 'No observed dates in this range'}</p>;
}
function DetailLink({ to, children }: { to: string; children: React.ReactNode }) {
  return <Link to={to} className="exec-link">{children}<ArrowUpRight size={13} aria-hidden/></Link>;
}
function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="exec-fact"><span>{label}</span><strong className="tabular" title={value}>{value}</strong>{note && <small>{note}</small>}</div>;
}
function Missing({ error, loading, message }: { error: boolean; loading: boolean; message: string }) {
  return error ? <p role="alert" className="exec-empty text-bad-ink">Source unavailable. Check Data Management or Productivity Data.</p> : loading ? <Skeleton className="h-24 w-full" /> : <p className="exec-empty">{message}</p>;
}
const h = (n: number | null) => n === null ? '—' : `${hours(n,1)} h`;
const yd = (n: number | null) => n === null ? '—' : `${num(n)} yd`;

export function ExecutiveOverview() {
  const [preset,setPreset] = usePageSession<ExecutivePreset>('executive.period','28d');
  const [end,setEnd] = usePageSession('executive.end',shiftISO(todayISO(),-1));
  const range = executiveRange(preset,end);
  const perf = useExecutivePerformance(range);
  const quality = useExecutiveQuality(range);
  const equip = useExecutiveEquipment(range);
  const improvement = useExecutiveImprovement();
  const tuning = useChartTuning();
  const assistant = useAssistant();
  const [showScope,setShowScope] = useState(false);
  const [engine,setEngine]=usePageSession<ExecutiveChartEngine>('executive.chart-engine','echarts');
  const p = perf.isError ? undefined : perf.data;
  const q = quality.isError ? undefined : quality.data;
  const e = equip.isError ? undefined : equip.data;
  const i = improvement.isError ? undefined : improvement.data;
  const settings = useResolvedOee({ process:'FLM' },p?.coverage.to ?? range.to);
  const k = p?.total && settings ? premiumOee(p.total,settings) : null;
  const decimals = settings?.decimals ?? 1;
  const format = (value:number|null) => pctWith(value,decimals);
  const target = settings?.oeeTarget ?? null;
  const evaluation = versusTarget(k?.oee.value ?? null,target);
  const pillars = k ? [
    {label:'Availability',value:k.availability.value,reason:k.availability.reason,target:settings?.availabilityTarget??null,color:'var(--series-2)'},
    {label:'Performance',value:k.performance.value,reason:k.performance.reason,target:settings?.performanceTarget??null,color:'var(--series-3)'},
    {label:'Quality',value:k.quality.value,reason:k.quality.reason,target:settings?.qualityTarget??null,color:'var(--series-5)'},
  ] : [];
  const hasQuality = Boolean(q?.coverage.days);
  const qualityCutoff = q?.through && q.through < range.to ? q.through : null;
  const qualityDays = new Map(q?.days.days.map(d => [d.date, d]) ?? []);
  const calendarDays = eachDay(range.from, range.to);
  const hasEquipment = Boolean(e?.coverage.days && e.hasDuration);
  const downtime = hasEquipment && e && !e.missingStopGroups ? e.totals.unplanned : null;
  const fiscal = i ? `${i.fiscalFrom} – ${i.fiscalTo}` : '';
  const findings: { title:string; detail:string; path:string; warning?:boolean }[] = [];
  if(k && evaluation && !evaluation.met) findings.push({title:'Flame OEE below target',detail:`${format(k.oee.value)} vs ${format(target)} · ${pp(evaluation.gap,decimals)}`,path:'/flame',warning:true});
  if(hasQuality && q && q.evaluation.status==='above_target') findings.push({title:'Workloss above target',detail:`${pct(q.totals.rate)} vs ${pct(q.evaluation.target)}`,path:'/analytics',warning:true});
  if(e && e.totals.unclassifiedEvents>0) findings.push({title:'Unclassified downtime',detail:`${num(e.totals.unclassifiedEvents)} events · provisionally treated as availability loss`,path:'/downtime?view=data-quality',warning:true});
  if(i && i.actions.overdue>0) findings.push({title:'Overdue actions',detail:`${num(i.actions.overdue)} overdue · current register, not the selected period`,path:'/actions',warning:true});
  if(p?.total && Object.values(p.total.missing).some(n=>n>0)) findings.push({title:'Missing OEE components',detail:'Some source rows have blank components. Review source quality.',path:'/productivity',warning:true});
  return <div className="exec-overview" aria-label="Executive operational overview">
    <div className="exec-filter">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <CalendarDays size={15} aria-hidden/>
        <Segmented<ExecutivePreset> label="Executive period" value={preset} onChange={setPreset} options={[{value:'7d',label:'7D'},{value:'28d',label:'28D'},{value:'90d',label:'90D'},{value:'mtd',label:'MTD'}]}/>
        <label className="exec-date">End <input type="date" aria-label="Executive end date" value={end} max={todayISO()} onChange={ev=>{if(ev.target.value && ev.target.value<=todayISO())setEnd(ev.target.value);}}/></label>
        <span className="exec-note">{range.from} – {range.to}</span>
      </div>
      <div className="exec-filter-tools">
        <Segmented<ExecutiveChartEngine> label="Executive chart engine" value={engine} onChange={setEngine} options={[{value:'echarts',label:'ECharts'},{value:'classic',label:'Classic'}]}/>
        {qualityCutoff && <button type="button" className="exec-link" title="Move the entire requested window to the Workloss reporting cutoff; this does not establish complete coverage of other sources." onClick={()=>setEnd(qualityCutoff)}>End at Workloss cutoff · {qualityCutoff}</button>}
        <button type="button" className="exec-link" aria-expanded={showScope} onClick={()=>setShowScope(v=>!v)}>Source scope {showScope?'−':'+'}</button>
      </div>
      {showScope && <p className="exec-scope">One calendar window for independent sources. OEE is limited to flame machines; downtime covers all imported event machines; quality uses the Workloss reporting lag. Improvement is current-state, with savings by fiscal month. No Workloss machine, program or personnel filter applies here. Observed dates do not establish complete coverage. Detailed modules retain their own period filters.</p>}
    </div>
    <div className="exec-grid">
      <section className="premium-hero exec-performance" aria-label="Flame performance">
        <header className="exec-head"><div><p className="exec-kicker"><Gauge size={15}/> PERFORMANCE</p><h2>Manufacturing performance</h2><p className="exec-note">Flame OEE · {p?.machines.join(' + ') || 'Flame process only'}</p></div><DetailLink to="/flame">OEE analysis</DetailLink></header>
        {!k ? <Missing error={perf.isError} loading={perf.isPending || (!!p?.total && !settings)} message="No OEE records in the selected window. Import productivity data to enable this metric."/> : <div className="exec-oee">
          <ExecutivePillars engine={engine} items={pillars} centerValue={format(k.oee.value)} centerLabel="Flame OEE" format={format} display={tuning.pillarDisplay??'radial'} tooltips={tuning.tooltips}/>
          <div className="exec-pillars">
            {pillars.map(item=><div key={item.label}><div className="exec-pillar-label"><i style={{background:item.color}}/><span>{item.label}</span><strong title={item.reason} className="tabular">{format(item.value)}</strong></div><small>{item.target!==null?`Target ${format(item.target)}`:'No target set'}{item.value!==null && item.target!==null && <span className={item.value>=item.target?'text-good-ink':'text-bad-ink'}>{' · '}{pp(item.value-item.target,decimals)}</span>}</small></div>)}
            <p className={evaluation ? evaluation.met?'text-good-ink':'text-bad-ink':'exec-note'}>{target===null?'No OEE target set':`OEE target ${format(target)}`}{evaluation?` · ${pp(evaluation.gap,decimals)}`:''}</p>
            {k.oee.reason&&<p className="exec-note">{k.oee.reason}</p>}
          </div>
        </div>}
        {p?.total && <div className="exec-facts"><Fact label="Good output" value={yd(p.total.components.F)}/><Fact label="Run time" value={h(p.total.components.R)}/><Fact label="Yards run" value={yd(p.total.components.Q)}/></div>}
        <footer className="exec-footer">{p && <Coverage coverage={p.coverage}/>}<KpiStatusBadge id="flame_oee"/></footer>
      </section>
      <Card className="exec-card exec-quality">
        <header className="exec-head"><div><p className="exec-kicker"><Layers3 size={15}/> QUALITY & COST</p><h2>Workloss</h2><p className="exec-note">Financial loss · all costed records</p></div><DetailLink to="/analytics">Analysis</DetailLink></header>
        {!hasQuality || !q ? <Missing error={quality.isError} loading={quality.isPending} message="No costed Workloss records in this window."/> : <>
          <div className="exec-rate"><strong className="tabular">{pct(q.totals.rate)}</strong><div><span className={q.evaluation.status==='on_target'?'text-good-ink':q.evaluation.status==='above_target'?'text-bad-ink':'text-ink-3'}>{evaluationLabel(q.evaluation)}</span><p className="exec-note">Target {pct(q.evaluation.target)}</p></div></div>
          <div className="exec-quality-trend">
            <div className="exec-trend-label"><span>Daily Workloss rate</span><span>Dashed · effective target</span></div>
            <ExecutiveTrendChart engine={engine} dates={calendarDays} values={executiveSeries(range,q.points.map(r=>({date:r.date,value:r.rate})))} targets={executiveSeries(range,q.days.days.map(d=>({date:d.date,value:d.target})))} label="Daily Workloss rate" format={v=>pct(v)} tooltips={tuning.tooltips}/>
          </div>
          <div className="exec-facts exec-quality-facts"><Fact label="Net Workloss" value={money(q.totals.netWorkloss,{compact:true})}/><Fact label="Finished goods cost" value={money(q.totals.finishedGoodsCost,{compact:true})}/><Fact label="Unexplained cost" value={money(q.totals.unexplainedCost,{compact:true})}/><Fact label="Days on target" value={`${q.days.daysOnTarget} / ${q.days.evaluatedDays}`}/></div>
          <div className="exec-day-summary">
            <div className="exec-trend-label"><span>Daily target status</span><span>{num(q.days.daysAboveTarget)} above target</span></div>
            <div className="exec-day-grid" role="img" aria-label={`${q.days.daysOnTarget} on target, ${q.days.daysAboveTarget} above target, ${calendarDays.length-q.days.evaluatedDays} not evaluated`}>
              {calendarDays.map(day=>{const d=qualityDays.get(day);return <span key={day} className={d?.status==='on_target'?'exec-day-good':d?.status==='above_target'?'exec-day-bad':'exec-day-na'} title={`${day} · ${d?evaluationLabel(d):'No evaluated record'}`}/>;})}
            </div>
            <div className="exec-day-legend"><span><i className="exec-day-good"/>On target</span><span><i className="exec-day-bad"/>Above</span><span><i className="exec-day-na"/>Not evaluated</span></div>
          </div>
        </>}
        <div className="exec-quality-footer">
          {q && <Coverage coverage={q.coverage}/>}
          {qualityCutoff && <p className="exec-note">Reporting cutoff: {qualityCutoff} · later dates excluded from Workloss</p>}
        </div>
      </Card>
      <Card className="exec-card exec-equipment">
        <header className="exec-head"><div><p className="exec-kicker"><Clock3 size={15}/> EQUIPMENT</p><h2>Downtime & availability</h2><p className="exec-note">All machines in event log · not exported OEE</p></div><DetailLink to="/downtime">Loss analysis</DetailLink></header>
        {!hasEquipment || !e ? <Missing error={equip.isError} loading={equip.isPending} message="No machine-event duration data in this window."/> : <>
          <div className="exec-rate"><strong className="tabular">{h(downtime)}</strong><div><span>Unplanned downtime</span><p className="exec-note">{num(e.totals.unplannedEvents)} events{e.missingStopGroups?' · missing durations':''}</p></div></div>
          {!e.missingStopGroups && <ExecutiveTrendChart engine={engine} dates={calendarDays} values={executiveSeries(range,e.trend.map(r=>({date:r.bucket,value:r.unplanned})))} label="Daily unplanned downtime" format={v=>h(v)} tooltips={tuning.tooltips}/>}
          <div className="exec-facts"><Fact label="Event availability" value={pct(e.totals.availability.value,1)}/><Fact label="Planned stops" value={h(e.totals.planned)}/><Fact label="Running" value={h(e.totals.running)}/></div>
        </>}
        {e && <Coverage coverage={e.coverage}/>}<div className="exec-footer"><PreliminaryBadge/></div>
      </Card>
      <Card className="exec-card exec-improvement">
        <header className="exec-head"><div><p className="exec-kicker"><TrendingUp size={15}/> CONTINUOUS IMPROVEMENT</p><h2>Execution & impact</h2><p className="exec-note">Current register · not filtered by selected dates</p></div><DetailLink to="/investigations">Investigations</DetailLink></header>
        {!i ? <Missing error={improvement.isError} loading={improvement.isPending} message="Improvement register unavailable."/> : <>
          <div className="exec-improve-facts"><Fact label="Open investigations" value={num(i.open)}/><Fact label="Open actions" value={num(i.actions.open)}/><Fact label="Overdue actions" value={num(i.actions.overdue)}/><Fact label="Verified savings" value={money(i.savings.verified,{compact:true})} note={`Fiscal months ${fiscal}`}/></div>
          <div className="exec-footer"><DetailLink to="/actions">Action tracker</DetailLink><DetailLink to="/projects">Projects & savings</DetailLink></div>
        </>}
      </Card>
      <Card className="exec-card exec-mori">
        <header className="exec-head"><div className="flex items-center gap-2"><LiveMori size={48} variant="face" still decorative/><div><h2>Mori · Operational signals</h2><p className="exec-note">Source-specific checks · no inferred root causes</p></div></div><Button size="sm" onClick={()=>assistant.setPanelOpen(true)}>Open Mori</Button></header>
        {findings.length ? <div className="exec-findings">{findings.map(f=><Link className="exec-finding" to={f.path} key={f.title}><strong className={f.warning?'text-warn-ink':''}>{f.title}</strong><small>{f.detail}</small></Link>)}</div> : <p className="exec-empty">No priority finding from the loaded checks. This is not proof that all sources are complete or on target.</p>}
      </Card>
      <Card className="exec-card exec-machines">
        <header className="exec-head"><div><h2>Equipment impact</h2><p className="exec-note">Event log only · ranked by unplanned hours</p></div><DetailLink to="/downtime?view=machines">Machines & shifts</DetailLink></header>
        {!hasEquipment || !e ? <Missing error={equip.isError} loading={equip.isPending} message="No equipment event data."/> : <div className="exec-machine-list">{e.machines.slice(0,5).map(m=><div key={m.machine} className="exec-machine-row"><div><strong>{m.machine}</strong><small>{num(m.unplannedEvents)} unplanned events</small></div><span>{pct(m.availability.value,1)}<small>Event availability</small></span><strong>{e.missingStopGroups?'—':h(m.unplanned)}</strong></div>)}</div>}
      </Card>
    </div>
    <p className="exec-note">Independent sources, not a blended plant score. Observed dates may differ; detailed module links open their own filters. No estimated metrics are substituted for missing records.</p>
  </div>;
}
