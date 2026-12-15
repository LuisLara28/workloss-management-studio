import type { DayRow, ProgramEventRow } from '@/repositories/productivity-downtime.repo';
import { byMachine,byProgram,downtimeTrend,pareto,totals } from '@/services/productivity/downtime';
import { bucketOf } from '@/services/productivity/flame';
import { downtimeKpis, recurrence } from '@/services/productivity/downtime-analytics';

/** Read the existing classification, do not infer costs or treat planned/unplanned as OEE treatment. */
export function premiumDowntime(rows:DayRow[], programs:ProgramEventRow[], orderCounts:{program:string|null;orders:number}[]) {
  const t=totals(rows),k=downtimeKpis(rows);
  const reasons=pareto(rows), machines=byMachine(rows), linked=byProgram(programs,orderCounts);
  const positive=reasons.filter(r=>r.hours>0);
  const impact=positive[0]??null;
  const frequent=[...reasons].filter(r=>r.events>0).sort((a,b)=>b.events-a.events||b.hours-a.hours)[0]??null;
  const top3Share=t.unplanned>0?positive.slice(0,3).reduce((s,r)=>s+r.hours,0)/t.unplanned:null;
  return {t,k,reasons,machines,linked,impact,frequent,top3Share,trend:weeklyCoverage(rows),machineContrast:machineContrast(machines,t.unplanned),recurring:recurrence(rows,'unplanned')[0]??null,
    treatment:[{key:'availability',label:'Availability loss',value:t.availabilityLoss,color:'var(--chart-over)'},{key:'performance',label:'Performance loss',value:t.performanceLoss,color:'var(--series-2)'},{key:'excluded',label:'Excluded from planned time',value:t.excluded,color:'var(--series-neutral-strong)'}]};
}

export const DOWNTIME_VIEWS=[
  {value:'summary',label:'Summary'},
  {value:'time-model',label:'Time Model'},
  {value:'loss-analysis',label:'Loss Analysis'},
  {value:'programs',label:'Programs'},
  {value:'machines-shifts',label:'Machines & Shifts'},
  {value:'data-quality',label:'Data Quality'},
] as const;
export type DowntimeView=typeof DOWNTIME_VIEWS[number]['value'];
export function downtimeView(raw:string|null):DowntimeView {
  return DOWNTIME_VIEWS.find(v=>v.value===raw)?.value??'summary';
}

/** Count distinct observed dates, not scheduled days or proof of complete imports. */
export function weeklyCoverage(rows:DayRow[]) {
  const dates=new Map<string,Set<string>>();
  for(const row of rows){const key=bucketOf(row.date,'week');const set=dates.get(key)??new Set<string>();set.add(row.date);dates.set(key,set);}
  return downtimeTrend(rows,'week').map(w=>({...w,observedDays:dates.get(w.bucket)?.size??0}));
}
export function machineContrast(machines:ReturnType<typeof byMachine>,total:number) {
  const ranked=machines.filter(m=>Number.isFinite(m.unplanned)&&m.unplanned>=0);
  const first=ranked[0], second=ranked[1];
  if(!first||!second||first.unplanned<=0||total<=0)return null;
  return {first,second,share:first.unplanned/total,multiple:second.unplanned>0?first.unplanned/second.unplanned:null,
    availabilityGap:first.availability.value!==null&&second.availability.value!==null?first.availability.value-second.availability.value:null,
    sameFrequency:first.unplannedEvents===second.unplannedEvents};
}
