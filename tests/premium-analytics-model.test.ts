import { describe,expect,it } from 'vitest';
import { positiveConcentration } from '@/features/analytics/premium-analytics-model';
import type { ParetoItem } from '@/services/analytics.service';
const item=(value:number,index:number):ParetoItem=>({id:index,code:String(index),label:String(index),value,share:0,cumulative:0,rate:null,orders:1,unexplained:null,unexplainedRate:null,classes:[]});
describe('premium analytics concentration',()=>{
  it('ranks positive loss, excludes credits and uses the full denominator',()=>{
    const x=positiveConcentration([40,35,15,10,-30,0].map(item));
    expect(x.total).toBe(100);
    expect(x.count).toBe(4);
    expect(x.vital).toBe(3);
    expect(x.topShare).toBe(.9);
  });
  it('does not truncate the denominator to the displayed rows',()=>{
    const x=positiveConcentration(Array.from({length:10},(_,i)=>item(10,i)));
    expect(x.top).toHaveLength(6);
    expect(x.total).toBe(100);
    expect(x.topShare).toBe(.3);
    expect(x.vital).toBe(8);
  });
  it('does not turn credits or missing costs into positive shares',()=>{
    expect(positiveConcentration([-1,0,NaN].map(item))).toEqual({total:0,count:0,vital:0,topShare:null,top:[]});
  });
});
