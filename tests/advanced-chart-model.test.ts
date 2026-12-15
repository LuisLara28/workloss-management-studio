import { describe,expect,it } from 'vitest';
import { compositionSegments } from '@/components/charts/advanced-model';
import { ChartTuningSchema, DEFAULT_TUNING } from '@/features/appearance/appearance';
describe('advanced visualization model',()=>{
  it('shares use all positive cost and preserve order',()=>{
    const result=compositionSegments([{key:'a',label:'A',value:40,color:'a'},{key:'b',label:'B',value:10,color:'b'},{key:'c',label:'C',value:-12,color:'c'},{key:'d',label:'Other',value:50,color:'d'}]);
    expect(result.total).toBe(100);
    expect(result.segments.map(s=>s.share)).toEqual([.4,.1,.5]);
    expect(result.segments.map(s=>s.offset)).toEqual([0,.4,.5]);
  });
  it('empty and nonfinite cost do not produce bogus segments',()=>{
    expect(compositionSegments([{key:'a',label:'A',value:NaN,color:'a'}])).toEqual({total:0,segments:[]});
  });
  it('older appearance settings still parse and custom advanced options survive',()=>{
    expect(ChartTuningSchema.parse(DEFAULT_TUNING).pillarDisplay).toBeUndefined();
    expect(ChartTuningSchema.parse({...DEFAULT_TUNING,pillarDisplay:'bullet',mixDisplay:'donut'}).mixDisplay).toBe('donut');
    expect(ChartTuningSchema.safeParse({...DEFAULT_TUNING,mixDisplay:'line'}).success).toBe(false);
  });
});
