import {describe,expect,it} from 'vitest';
import {downtimeBars,downtimeHeatPage} from '@/features/downtime/downtime-chart-model';
describe('Downtime chart presentation',()=>{
 it('retains missing calendar buckets and true zero observations',()=>{
  const r=downtimeBars([{bucket:'2026-12-01',hours:0},{bucket:'2026-12-03',hours:7}],['2026-12-01','2026-12-01','2026-12-03'],'day',x=>x.hours);
  expect(r.map(x=>[x.value,x.observedDays])).toEqual([[0,1],[null,0],[7,1]]);
 });
 it('does not make absent heat cells zero',()=>{
  const p=downtimeHeatPage({machines:['M1','M2'],dates:['2026-12-01','2026-12-03'],cells:{M1:{'2026-12-01':0,'2026-12-03':4}},max:4},0);
  expect(p.dates).toEqual(['2026-12-01','2026-12-02','2026-12-03']);expect(p.cells).toEqual([[0,0,0],[2,0,4]]);
 });
 it('uses the full maximum across pages and bounds the requested page',()=>{
  const heat={machines:['M1'],dates:['2026-11-01','2026-12-15'],cells:{M1:{'2026-11-01':10,'2026-12-15':2}},max:10};
  const p=downtimeHeatPage(heat,999);expect(p.page).toBe(1);expect(p.pages).toBe(2);expect(p.max).toBe(10);expect(p.dates.at(-1)).toBe('2026-12-15');expect(p.cells.at(-1)?.[2]).toBe(2);
 });
});
