import { Link } from 'react-router';
import { ArrowUpRight, Gauge, Clock3, Layers3, CircleAlert } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { ExecutivePillars } from '@/features/overview/ExecutiveCharts';
import type { FlameChartEngine } from './flame-chart-model';
import { useChartTuning } from '@/features/appearance/appearance';
import type { RadialPillar } from '@/components/charts/radial-pillar-model';
import { lossCascade } from '@/services/productivity/flame';
import type { FlameOee, Ratio } from '@/services/productivity/kpi';
import { pctWith, versusTarget, type ResolvedOee } from '@/services/productivity/oee-settings';
import { hours, num, pp } from '@/utils/format';
import { premiumOee } from './premium-oee-model';
import '@/features/overview/premium-overview.css';
import './flame-premium.css';

type PillarKey = 'availability' | 'performance' | 'quality';
const PILLARS: readonly { key:PillarKey; label:string; color:string; target:'availabilityTarget'|'performanceTarget'|'qualityTarget' }[] = [
  {key:'availability',label:'Availability',color:'var(--series-2)',target:'availabilityTarget'},
  {key:'performance',label:'Performance',color:'var(--series-3)',target:'performanceTarget'},
  {key:'quality',label:'Quality',color:'var(--series-5)',target:'qualityTarget'},
];
const ratioText = (r:Ratio, decimals:number) => r.value===null ? 'N/A' : pctWith(r.value,decimals);
function TargetLine({actual,target,decimals}:{actual:number|null;target:number|null;decimals:number}) {
  const v=versusTarget(actual,target);
  return <span className={`flame-target ${v===null?'text-ink-3':v.met?'text-good-ink':'text-bad-ink'}`}>
    {target===null?'No target set':`Target ${pctWith(target,decimals)}`}{v?` · ${pp(v.gap,decimals)}`:''}
  </span>;
}
function Fact({label,value,detail}:{label:string;value:string;detail:string}) {
  return <div className="flame-fact"><span>{label}</span><strong className="tabular">{value}</strong><small>{detail}</small></div>;
}
export function FlamePremiumSummary({k,previous,previousLabel,settings,scope,from,to,orders,engine}:{
  k:FlameOee;previous:FlameOee|null;previousLabel:string|null;settings?:ResolvedOee;
  scope:string;from?:string;to?:string;orders:number;engine:FlameChartEngine;
}) {
  const tuning=useChartTuning();
  const current=premiumOee(k,settings);
  // The previous month is a raw reference, not re-evaluated using a potentially different current-date policy.
  const before=previous?.oee.value??null;
  const decimals=settings?.decimals??1;
  const target=settings?.oeeTarget??null;
  const c=lossCascade(k);
  const ratios:RadialPillar[]=PILLARS.map(p=>({label:p.label,value:current[p.key].value,reason:current[p.key].reason,target:settings?.[p.target]??null,color:p.color}));
  const details:Record<PillarKey,string>={
    availability:`${hours(k.components.R,1)} h run / ${hours(c.hours.planned,1)} h planned`,
    performance:`${hours(k.components.S,1)} h standard / ${hours(k.components.R,1)} h run`,
    quality:`${num(k.components.F)} yd good / ${num(k.components.Q)} yd run`,
  };
  const comparison=current.oee.value!==null&&before!==null&&previousLabel&&settings?.performanceOver100!=='not_available'?`${pp(current.oee.value-before,decimals)} vs ${previousLabel} (raw)`:null;
  const abnormal=PILLARS.filter(p=>k[p.key].value!==null&&(k[p.key].value!>1||k[p.key].value!<0));
  return <div className="flame-premium-grid">
    <section className="premium-hero flame-oee-hero" aria-label="OEE performance summary">
      <header className="flame-premium-header">
        <div><p className="flame-kicker"><Gauge size={15}/> OEE PERFORMANCE</p><h2>{scope}</h2><p className="text-xs text-ink-3">{from??'—'} – {to??'—'} · {num(orders)} orders</p></div>
        <Link to="/settings?section=oee" className="flame-summary-link">OEE settings <ArrowUpRight size={13}/></Link>
      </header>
      <div className="flame-oee-content">
        <div className="flame-oee-ring"><ExecutivePillars engine={engine} items={ratios} centerValue={ratioText(current.oee,decimals)} centerLabel="OEE" format={v=>pctWith(v,decimals)} classicClassName="flame-radial" display={tuning.pillarDisplay??'radial'} tooltips={tuning.tooltips}/>
          <TargetLine actual={current.oee.value} target={target} decimals={decimals}/>
          {comparison?<small className="text-ink-3">{comparison}</small>:null}
          {current.oee.reason?<small className="text-ink-3" title={current.oee.reason}>{current.oee.reason}</small>:null}
        </div>
        <div className="flame-pillar-list">{PILLARS.map(p=>{
          const r=current[p.key];
          return <div className="flame-pillar-row" key={p.key}>
            <div className="flame-pillar-label"><i style={{background:p.color}}/><span>{p.label}</span><strong className="tabular" title={r.reason}>{ratioText(r,decimals)}</strong></div>
            <TargetLine actual={r.value} target={settings?.[p.target]??null} decimals={decimals}/>
            <small className="text-ink-3">{details[p.key]}</small>
            {r.reason?<small className="text-warn-ink">{r.reason}</small>:null}
          </div>;
        })}</div>
      </div>
      <div className="flame-hero-footer"><span>A × P × Q · aggregate ratios</span><span>Targets effective on {to??'—'}</span></div>
    </section>
    <div className="flame-side">
      <Card className="flame-summary-panel">
        <div className="flame-panel-title"><Clock3 size={16}/><h2>Production time</h2></div>
        <div className="flame-facts"><Fact label="Planned" value={`${hours(c.hours.planned,1)} h`} detail="Run + down − break"/><Fact label="Run" value={`${hours(c.hours.run,1)} h`} detail="Recorded run time"/><Fact label="Productive equivalent" value={`${hours(c.hours.productive,1)} h`} detail="Standard hours × quality"/><Fact label="Availability loss" value={`${hours(c.hours.availabilityLoss,1)} h`} detail="Down hours − break"/></div>
      </Card>
      <Card className="flame-summary-panel">
        <div className="flame-panel-title"><Layers3 size={16}/><h2>Material output</h2></div>
        <div className="flame-facts"><Fact label="Yards run" value={`${num(k.components.Q)} yd`} detail="Imported OEE records"/><Fact label="Good yards" value={`${num(k.components.F)} yd`} detail="Good output"/><Fact label="Quality loss" value={`${num(c.yards.qualityLoss)} yd`} detail="Run − good"/><Fact label="Orders" value={num(orders)} detail="Selected scope"/></div>
      </Card>
    </div>
    {abnormal.length?<Card className="flame-quality-note"><CircleAlert size={16} className="text-warn-ink shrink-0"/><span><strong>Source / standard check:</strong> {abnormal.map(p=>`${p.label} ${pctWith(k[p.key].value,decimals)}`).join(' · ')}. Raw ratios are not capped; the configured Performance display policy applies.</span></Card>:null}
  </div>;
}
