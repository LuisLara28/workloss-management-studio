import type { ExplorerDefect } from './data';

/** Only positive included defect costs form the composition denominator. Credits are not pie slices. */
export function defectComposition(defects: readonly ExplorerDefect[], limit=5) {
  const positive=defects.filter(d=>Number.isFinite(d.cost)&&d.cost>0).sort((a,b)=>b.cost-a.cost||a.code.localeCompare(b.code));
  const total=positive.reduce((a,d)=>a+d.cost,0);
  const top=positive.slice(0,limit).map(d=>({...d,share:total?d.cost/total:0}));
  const other=positive.slice(limit).reduce((a,d)=>a+d.cost,0);
  return {total,top,other,otherShare:total?other/total:0,credits:defects.filter(d=>Number.isFinite(d.cost)&&d.cost<0).reduce((a,d)=>a+d.cost,0)};
}
/** One common scale for the three months, including targets. Missing/negative rates have no plotted bar. */
export function monthlyScale(months: readonly {rate:number|null; target:number|null}[]) {
  const max=Math.max(.01,...months.flatMap(m=>[m.rate,m.target]).filter((n):n is number=>n!==null&&Number.isFinite(n)&&n>=0));
  return max*1.15;
}
export function plotPercent(value:number|null,scale:number):number|null {
  return value!==null&&Number.isFinite(value)&&value>=0&&Number.isFinite(scale)&&scale>0?Math.min(100,value/scale*100):null;
}
