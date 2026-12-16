import type { ParetoItem } from '@/services/analytics.service';
export type AnalyticsChartEngine='echarts'|'classic';

/** Positive loss groups, with the service's complete-denominator cumulative share preserved. */
export function paretoChartRows(items:readonly ParetoItem[],limit=10){
  return items.filter(x=>Number.isFinite(x.value)&&x.value>0).slice(0,Math.max(0,limit)).map(x=>({
    label:x.label+(x.classes.length?' · '+x.classes.join(', '):''),
    value:x.value,share:x.share,cumulative:x.cumulative
  }));
}
export function analyticsDailyChartRows(days:readonly {date:string;net:number|null;rate:number|null;fgc:number;target:number|null}[]){
  return days.map(d=>({
    ...d,net:d.net!==null&&Number.isFinite(d.net)?d.net:null,
    fgc:d.net!==null&&Number.isFinite(d.net)&&Number.isFinite(d.fgc)?d.fgc:null,
    above:d.rate!==null&&d.rate>=0&&d.target!==null&&d.rate>d.target
  }));
}
