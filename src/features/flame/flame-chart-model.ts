import { eachDay } from '@/utils/dates';
import { bucketOf, type Grain } from '@/services/productivity/flame';

export type FlameChartEngine='echarts'|'classic';
export const flameChartEngine=(saved:string|null):FlameChartEngine=>saved==='classic'?'classic':'echarts';

/** Complete calendar buckets BETWEEN observed endpoints. Do not assert coverage before or after imported dates. */
export function flameChartBuckets(observedDates:readonly string[],grain:Grain):string[]{
  const dates=[...new Set(observedDates)].sort();
  if(!dates.length)return [];
  return [...new Set(eachDay(dates[0]!,dates[dates.length-1]!).map(date=>bucketOf(date,grain)))];
}
export interface MachineTrendRow {
  bucket:string;
  [series:string]:number|string|null;
}
/** Presentation only. Keep the original aggregate ratios and nulls, including zero and values above one. */
export function alignMachineTrend(buckets:readonly string[],rows:readonly MachineTrendRow[],keys:readonly string[]):MachineTrendRow[]{
  const byBucket=new Map(rows.map(row=>[row.bucket,row]));
  return buckets.map(bucket=>{
    const row=byBucket.get(bucket);
    const next:MachineTrendRow={bucket,runAll:typeof row?.runAll==='number'&&Number.isFinite(row.runAll)?row.runAll:null};
    for(const key of keys){
      const v=row?.[key];
      next[key]=typeof v==='number'&&Number.isFinite(v)?v:null;
    }
    return next;
  });
}
