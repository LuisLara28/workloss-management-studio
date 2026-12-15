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
    daily:eachDay(f.from,f.to).map(date=>{const m=byDate.get(date);return {date,net:m?.netWorkloss??null,rate:m?.rate??null,fgc:m?.finishedGoodsCost??0};}),
    programs:positiveConcentration(programs),machines:positiveConcentration(machines),classes:positiveConcentration(classes),
    defectMix:buildDefectMix(defects),concentration};
}
