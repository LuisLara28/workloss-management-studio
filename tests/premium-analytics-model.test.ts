import { describe,expect,it } from 'vitest';
import { positiveConcentration,topOrderSignals,comparisonChange } from '@/features/analytics/premium-analytics-model';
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

describe('Analytics comparative signals',()=>{
  const order=(id:number,program:string,machine:string,net:number)=>({orderId:id,orderNumber:String(id),programId:id,program,machine,date:'2026-12-14',net});
  it('uses only the displayed top five positive orders, with separate program and machine counts',()=>{
    const rows=[order(1,'A','SLF02',100),order(2,'A','SLF02',80),order(3,'B','SLF02',60),order(4,'A','SLF02',40),order(5,'A','SLF02',20),order(6,'B','SLF01',10),order(7,'B','SLF01',-1)];
    const x=topOrderSignals(rows);
    expect(x.count).toBe(5);
    expect(x.total).toBe(300);
    expect(x.machine).toMatchObject({label:'SLF02',count:5,cost:300,share:1});
    expect(x.program).toMatchObject({label:'A',count:4,cost:240,share:.8});
  });
  it('avoids invalid baselines and empty order clusters',()=>{
    expect(topOrderSignals([])).toEqual({count:0,total:0,machine:null,program:null});
    expect(comparisonChange(120,100,true)).toBeCloseTo(.2);
    expect(comparisonChange(120,0,true)).toBeNull();
    expect(comparisonChange(120,-100,true)).toBeNull();
    expect(comparisonChange(120,100,false)).toBeNull();
  });
});
