import { describe,expect,it } from 'vitest';
import { analyticsDailyChartRows,paretoChartRows } from '@/features/analytics/analytics-chart-model';
import type { ParetoItem } from '@/services/analytics.service';
const item=(code:string,value:number,share:number,cumulative:number):ParetoItem=>({id:1,code,label:code,value,share,cumulative,rate:null,orders:1,unexplained:null,unexplainedRate:null,classes:['A']});
describe('Analytics charts',()=>{
 it('preserves the complete positive denominator for a truncated Pareto',()=>{
  const rows=paretoChartRows([item('A',50,.5,.5),item('B',30,.3,.8),item('C',20,.2,1),item('credit',-5,0,1)],2);
  expect(rows.map(r=>r.value)).toEqual([50,30]);expect(rows[1]?.cumulative).toBe(.8);expect(rows[0]?.label).toBe('A · A');
 });
 it('does not draw credits as positive Pareto groups',()=>{
  expect(paretoChartRows([item('credit',-5,0,0),item('zero',0,0,0)])).toEqual([]);
 });
 it('preserves signed amounts, observed zeros and missing days',()=>{
  const d=analyticsDailyChartRows([{date:'a',net:-5,rate:-.01,fgc:100,target:.027},{date:'b',net:null,rate:null,fgc:0,target:.027},{date:'c',net:0,rate:0,fgc:0,target:.027},{date:'d',net:100,rate:.031,fgc:3000,target:.027}]);
  expect(d.map(x=>x.net)).toEqual([-5,null,0,100]);expect(d.map(x=>x.fgc)).toEqual([100,null,0,3000]);expect(d.map(x=>x.above)).toEqual([false,false,false,true]);
 });
});
