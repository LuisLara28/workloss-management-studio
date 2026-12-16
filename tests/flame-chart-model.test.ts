import { describe,expect,it } from 'vitest';
import { alignMachineTrend,flameChartBuckets,flameChartEngine } from '@/features/flame/flame-chart-model';
describe('Flame chart presentation',()=>{
 it('offers ECharts with the classic alternative',()=>{
  expect(flameChartEngine(null)).toBe('echarts');
  expect(flameChartEngine('classic')).toBe('classic');
 });
 it('inserts absent day and month buckets only between observed endpoints',()=>{
  expect(flameChartBuckets([], 'day')).toEqual([]);
  expect(flameChartBuckets(['2026-12-03','2026-12-01'],'day')).toEqual(['2026-12-01','2026-12-02','2026-12-03']);
  expect(flameChartBuckets(['2026-09-30','2026-11-01'],'month')).toEqual(['2026-09','2026-10','2026-11']);
 });
 it('preserves independent observed ratios and source run time, without averaging or imputing',()=>{
  expect(alignMachineTrend(['a','b','c'],[{bucket:'a',SLF01:1.06,SLF02:null,both:.91,runAll:12},{bucket:'c',SLF01:0,SLF02:.82,both:.7,runAll:0}],['SLF01','SLF02','both'])).toEqual([
   {bucket:'a',SLF01:1.06,SLF02:null,both:.91,runAll:12},
   {bucket:'b',SLF01:null,SLF02:null,both:null,runAll:null},
   {bucket:'c',SLF01:0,SLF02:.82,both:.7,runAll:0}
  ]);
 });
});
