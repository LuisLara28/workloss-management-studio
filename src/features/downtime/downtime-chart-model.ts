import { eachDay } from '@/utils/dates';
import { bucketOf,type Grain } from '@/services/productivity/flame';
import type { Heatmap } from '@/services/productivity/downtime-analytics';
export type DowntimeChartEngine='echarts'|'classic';
export const HEATMAP_PAGE_DAYS=28;
export function calendarDates(observed:readonly string[]){
 const dates=[...new Set(observed)].sort();
 return dates.length?eachDay(dates[0]!,dates[dates.length-1]!):[];
}
export function downtimeBars<T extends {bucket:string}>(rows:readonly T[],observedDates:readonly string[],grain:Grain,value:(row:T)=>number){
 const byBucket=new Map(rows.map(r=>[r.bucket,r]));
 const counts=new Map<string,number>();
 for(const date of new Set(observedDates)){const key=bucketOf(date,grain);counts.set(key,(counts.get(key)??0)+1);}
 return [...new Set(calendarDates(observedDates).map(d=>bucketOf(d,grain)))].map(bucket=>{
  const row=byBucket.get(bucket),v=row?value(row):null;
  return {bucket,value:v!==null&&Number.isFinite(v)?v:null,observedDays:counts.get(bucket)??0,row};
 });
}
/** No imputation: the source heatmap has no value for absent or undefined metrics. Zero is preserved. */
export function downtimeHeatPage(heat:Heatmap,requested:number,pageSize=HEATMAP_PAGE_DAYS){
 const all=calendarDates(heat.dates),size=Math.max(1,Math.floor(pageSize));
 const pages=Math.max(1,Math.ceil(all.length/size));
 const page=Math.max(0,Math.min(pages-1,Math.floor(requested)));
 const dates=all.slice(page*size,(page+1)*size);
 const cells:[number,number,number][]=[];
 heat.machines.forEach((m,y)=>dates.forEach((d,x)=>{
  const v=heat.cells[m]?.[d];if(typeof v==='number'&&Number.isFinite(v))cells.push([x,y,v]);
 }));
 return {page,pages,dates,cells,machines:heat.machines,max:Math.max(0,heat.max)};
}
