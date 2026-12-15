import type { OrderLoss } from '@/repositories/analytics.repo';
import type { DbAdapter } from '@/database/adapter';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { dailySums, orderStats, periodSums, topDefects } from '@/repositories/workloss.repo';
import { pareto, recurrence, type ParetoItem } from '@/services/analytics.service';
import { measures } from '@/services/calc/engine';
import { eachDay, previousRange } from '@/utils/dates';
import { buildDefectMix } from '@/features/overview/premium-model';

export function positiveConcentration(items:readonly ParetoItem[]) {
  const positive=items.filter(i=>i.value>0 && Number.isFinite(i.value)).sort((a,b)=>b.value-a.value);
  const total=positive.reduce((s,i)=>s+i.value,0);
  let running=0;
  let vital=0;
  for(const item of positive){running+=item.value;vital++;if(running>=total*.8)break;}
  return {total,count:positive.length,vital,topShare:total>0?positive.slice(0,3).reduce((s,i)=>s+i.value,0)/total:null,top:positive.slice(0,6)};
}

/** Exact selected period; previous period of equal duration. Official Workloss and positive defect composition remain distinct. */
export async function loadPremiumAnalytics(db:DbAdapter, f:WorklossFilter, cfg:CalcConfig) {
  const previous=previousRange(f.from,f.to);
  const [currentSums,previousSums,orders,previousOrders,daily,programs,machines,classes,defects,concentration]=await Promise.all([
    periodSums(db,f,cfg),periodSums(db,{...f,...previous},cfg),
    orderStats(db,f,cfg),orderStats(db,{...f,...previous},cfg),dailySums(db,f,cfg),
    pareto(db,f,cfg,'program_class'),pareto(db,f,cfg,'machine'),pareto(db,f,cfg,'class'),
    topDefects(db,f,cfg,-1),recurrence(db,f,cfg),
  ]);
  const byDate=new Map(daily.map(d=>[d.key,measures(d.sums,cfg)]));
  return {current:measures(currentSums,cfg),previous:measures(previousSums,cfg),previousPeriod:previous,orders,previousOrders,
    daily:eachDay(f.from,f.to).map(date=>{const m=byDate.get(date);return {date,net:m?.netWorkloss??null,rate:m?.rate??null,fgc:m?.finishedGoodsCost??0,unexplained:m?.unexplainedCost??null};}),
    programs:positiveConcentration(programs),machines:positiveConcentration(machines),classes:positiveConcentration(classes),
    defectMix:buildDefectMix(defects),concentration};
}

/** Concentration among the displayed highest-loss orders, not among all orders or all program/class losses. */
export function topOrderSignals(orders:readonly OrderLoss[], limit=5) {
  const selected=orders.filter(o=>Number.isFinite(o.net)&&o.net>0).sort((a,b)=>b.net-a.net).slice(0,limit);
  const total=selected.reduce((sum,o)=>sum+o.net,0);
  function cluster(key:'machine'|'program') {
    const groups=new Map<string,{label:string;count:number;cost:number}>();
    for(const o of selected){
      const label=o[key];
      if(!label||!label.trim())continue;
      const g=groups.get(label)??{label,count:0,cost:0};
      g.count++;g.cost+=o.net;groups.set(label,g);
    }
    const best=[...groups.values()].sort((a,b)=>b.count-a.count||b.cost-a.cost||a.label.localeCompare(b.label))[0];
    return best?{...best,share:total>0?best.cost/total:null}:null;
  }
  return {count:selected.length,total,machine:cluster('machine'),program:cluster('program')};
}
/** Relative change is meaningful against a positive prior baseline; no division by zero or credits. */
export function comparisonChange(current:number,previous:number,available:boolean):number|null {
  return available&&Number.isFinite(current)&&Number.isFinite(previous)&&previous>0?(current-previous)/previous:null;
}
