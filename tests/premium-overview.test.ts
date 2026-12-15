import { describe, expect, it } from 'vitest';
import { buildDefectMix } from '@/features/overview/premium-model';
import type { DefectCost } from '@/repositories/workloss.repo';
const row=(defectId:number,cost:number):DefectCost=>({defectId,cost,code:String(defectId),name:`Defect ${defectId}`,quantity:0,orders:0});
describe('premium Overview defect mix',()=>{
  it('includes all positive costs, groups the remainder, and keeps shares normalized',()=>{
    const r=buildDefectMix([row(1,40),row(2,30),row(3,20),row(4,7),row(5,3),row(6,-900),row(7,0)]);
    expect(r.total).toBe(100);
    expect(r.items.map(i=>i.cost)).toEqual([40,30,20,10]);
    expect(r.items[3]?.defectId).toBeNull();
    expect(r.items.reduce((n,i)=>n+i.share,0)).toBeCloseTo(1);
  });
  it('keeps no-data distinct from zero-share rings',()=>{
    expect(buildDefectMix([row(1,0),row(2,-5)])).toEqual({total:0,items:[]});
    expect(buildDefectMix([row(1,7)]).items[0]?.share).toBe(1);
  });
});
