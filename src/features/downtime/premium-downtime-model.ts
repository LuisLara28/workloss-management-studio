import type { DayRow, ProgramEventRow } from '@/repositories/productivity-downtime.repo';
import { byMachine,byProgram,downtimeTrend,pareto,totals } from '@/services/productivity/downtime';
import { downtimeKpis, recurrence } from '@/services/productivity/downtime-analytics';

/** Read the existing classification, do not infer costs or treat planned/unplanned as OEE treatment. */
export function premiumDowntime(rows:DayRow[], programs:ProgramEventRow[], orderCounts:{program:string|null;orders:number}[]) {
  const t=totals(rows),k=downtimeKpis(rows);
  const reasons=pareto(rows), machines=byMachine(rows), linked=byProgram(programs,orderCounts);
  const positive=reasons.filter(r=>r.hours>0);
  const impact=positive[0]??null;
  const frequent=[...reasons].filter(r=>r.events>0).sort((a,b)=>b.events-a.events||b.hours-a.hours)[0]??null;
  const top3Share=t.unplanned>0?positive.slice(0,3).reduce((s,r)=>s+r.hours,0)/t.unplanned:null;
  return {t,k,reasons,machines,linked,impact,frequent,top3Share,trend:downtimeTrend(rows,'week'),recurring:recurrence(rows,'unplanned')[0]??null,
    treatment:[{key:'availability',label:'Availability loss',value:t.availabilityLoss,color:'var(--chart-over)'},{key:'performance',label:'Performance loss',value:t.performanceLoss,color:'var(--series-2)'},{key:'excluded',label:'Excluded from planned time',value:t.excluded,color:'var(--series-neutral-strong)'}]};
}
