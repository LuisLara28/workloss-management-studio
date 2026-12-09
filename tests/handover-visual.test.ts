import { describe, expect, it } from 'vitest';
import { defectComposition, monthlyScale, plotPercent } from '@/features/program-investigation/handover-visual';
const row=(code:string,cost:number)=>({code,cost,quantity:1,orders:1});
describe('Handover chart measures',()=>{
  it('uses a common scale including historical targets and skips missing/negative values',()=>{
    const scale=monthlyScale([{rate:null,target:.027},{rate:.1543,target:.027},{rate:-.01,target:.03}]);
    expect(scale).toBeCloseTo(.1543*1.15);
    expect(plotPercent(.1543,scale)).toBeGreaterThan(plotPercent(.027,scale)!);
    expect(plotPercent(null,scale)).toBeNull();expect(plotPercent(-.01,scale)).toBeNull();expect(plotPercent(0,scale)).toBe(0);
  });
  it('preserves a truthful denominator, other defects and signed credits',()=>{
    const d=defectComposition([row('A',60),row('B',30),row('C',10),row('CREDIT',-8),row('ZERO',0)],2);
    expect(d.total).toBe(100);expect(d.top.map(r=>r.share)).toEqual([.6,.3]);expect(d.other).toBe(10);expect(d.otherShare).toBe(.1);expect(d.credits).toBe(-8);
  });
  it('does not produce a composition for zero or negative costs',()=>{
    const d=defectComposition([row('A',-10),row('B',0)]);expect(d.total).toBe(0);expect(d.top).toEqual([]);expect(d.credits).toBe(-10);
  });
});
