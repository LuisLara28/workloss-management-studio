import { describe, expect, it } from 'vitest';
import { executiveQualityFilter, executiveRange, executiveSeries, observedCoverage, overviewPresentation } from '@/features/overview/executive-model';

describe('executive overview source boundaries', () => {
  it('defaults to executive, preserving explicit specialized views', () => {
    expect([null,'premium','executive','workloss','classic'].map(overviewPresentation)).toEqual(['executive','executive','executive','workloss','classic']);
  });
  it('uses a common inclusive calendar window and only applies lag to quality', () => {
    const range=executiveRange('28d','2026-12-14');
    expect(range).toEqual({from:'2026-11-17',to:'2026-12-14'});
    expect(executiveQualityFilter(range,'2026-12-15',2)).toEqual({...range,through:'2026-12-13',machineIds:[],programIds:[],classIds:[]});
    expect(range.to).toBe('2026-12-14');
  });
  it('counts distinct observed dates, not implied coverage', () => {
    expect(observedCoverage(['2026-12-03','2026-12-01','2026-12-01'])).toEqual({from:'2026-12-01',to:'2026-12-03',days:2});
    expect(observedCoverage([])).toEqual({from:null,to:null,days:0});
  });
  it('preserves real zeroes and missing calendar days', () => {
    expect(executiveSeries({from:'2026-12-01',to:'2026-12-04'},[{date:'2026-12-01',value:0},{date:'2026-12-03',value:2}])).toEqual([0,null,2,null]);
  });
});
