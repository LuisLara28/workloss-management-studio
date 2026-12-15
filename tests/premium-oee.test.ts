import { describe, expect, it } from 'vitest';
import { arcFraction, radialScale } from '@/components/charts/radial-pillar-model';
import { premiumOee } from '@/features/flame/premium-oee-model';
import { flameOeeFrom } from '@/services/productivity/kpi';
import { resolveOee } from '@/services/productivity/oee-settings';
const k=flameOeeFrom({machine:null,period_key:null,rows:1,R:80,nR:1,D:25,nD:1,B:5,nB:1,Q:1000,nQ:1,S:72,nS:1,F:950,nF:1,nonpositive_run:0,performance_over:0,quality_over:0,oee_over:0});
describe('Premium OEE summary',()=>{
  it('uses aggregate OEE product, not the average of pillars',()=>{
    expect(premiumOee(k).oee.value).toBeCloseTo(.8*.9*.95,12);
  });
  it('preserves above-100 performance or applies configured unavailable policy',()=>{
    const abnormal={...k,performance:{value:1.2}};
    expect(premiumOee(abnormal).performance.value).toBe(1.2);
    expect(premiumOee(abnormal).oee.value).toBeCloseTo(.8*1.2*.95,12);
    const settings={...resolveOee([],{},'2026-12-15'),performanceOver100:'not_available' as const};
    expect(premiumOee(abnormal,settings).oee.value).toBeNull();
    expect(premiumOee(abnormal,settings).performance.value).toBeNull();
  });
  it('expands a common scale above 100% and preserves zero vs missing',()=>{
    const items=[{label:'A',value:.8,target:.9,color:'red'},{label:'P',value:1.23,target:null,color:'blue'}];
    const scale=radialScale(items);
    expect(scale).toBe(1.3);
    expect(arcFraction(1.23,scale)).toBeCloseTo(1.23/1.3);
    expect(arcFraction(0,scale)).toBe(0);
    expect(arcFraction(null,scale)).toBeNull();
    expect(arcFraction(-.1,scale)).toBeNull();
    expect(radialScale([{label:'Q',value:null,target:null,color:'green'}])).toBe(1);
  });
});
