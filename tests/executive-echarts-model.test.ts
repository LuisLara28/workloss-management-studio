import {describe,expect,it} from 'vitest';
import {executiveGaugeModel,executiveTrendData} from '@/components/charts/echarts-executive-model';
describe('Executive ECharts presentation',()=>{
 it('expands common scale above 100% and retains independent values and targets',()=>{
  const m=executiveGaugeModel([{label:'P',value:1.06,target:.95,color:'#fff'},{label:'Q',value:.97,target:1.12,color:'#fff'}],200);
  expect(m.max).toBe(1.2);expect(m.rings.map(r=>r.value)).toEqual([1.06,.97]);expect(m.rings.every(r=>r.targetMark!==null)).toBe(true);
 });
 it('preserves missing and invalid observations instead of replacing them with zero',()=>{
  const m=executiveGaugeModel([{label:'A',value:null,target:.85,color:'#fff'},{label:'P',value:-1,target:null,color:'#fff'}],200);
  expect(m.rings.map(r=>r.value)).toEqual([null,null]);expect(m.rings[0]!.targetMark).not.toBeNull();expect(m.rings[1]!.targetMark).toBeNull();
 });
 it('retains a zero observation, calendar gaps and varying effective targets',()=>{
  expect(executiveTrendData(['01','02','03','04'],[0,null,.025],[.027,.027,.024,null])).toEqual({dates:['01','02','03','04'],values:[0,null,.025,null],targets:[.027,.027,.024,null]});
 });
});
