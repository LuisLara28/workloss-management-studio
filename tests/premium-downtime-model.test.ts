import {describe,it,expect} from 'vitest';
import {premiumDowntime,weeklyCoverage,downtimeView} from '@/features/downtime/premium-downtime-model';
import type {DayRow} from '@/repositories/productivity-downtime.repo';
const row=(status:string,reason:string|null,hours:number,events:number,extra:Partial<DayRow>={}):DayRow=>({date:'2026-12-14',machine:'SLF01',status,reason,hours,events,...extra});
describe('Premium downtime summary',()=>{
  it('keeps planned / unplanned separate from OEE treatment and ranks by impact vs frequency',()=>{
    const rows=[row('Running',null,10,1),row('DownTime','Break',1,1),row('DownTime','Failure',4,1),row('DownTime','Adjustment',1,5),row('DownTime','Planned maintenance',2,1,{std_id:3,std_name:'Maintenance',std_planned:1,std_treatment:'availability_loss'})];
    const d=premiumDowntime(rows,[],[]);
    expect(d.t.planned).toBe(3);
    expect(d.t.unplanned).toBe(5);
    expect(d.k.includedInOee).toBe(7);
    expect(d.t.excluded).toBe(1);
    expect(d.treatment.reduce((s,r)=>s+r.value,0)).toBe(d.k.total);
    expect(d.impact?.reason).toBe('Failure');
    expect(d.frequent?.reason).toBe('Adjustment');
    expect(d.top3Share).toBe(1);
    expect(d.t.availability.value).toBeCloseTo(10/17);
  });
  it('does not invent positive losses or shares when no stops exist',()=>{
    const d=premiumDowntime([row('Running',null,12,1)],[],[]);
    expect(d.impact).toBeNull();
    expect(d.frequent).toBeNull();
    expect(d.top3Share).toBeNull();
    expect(d.k.total).toBe(0);
  });
});

describe('Downtime navigation and observed week coverage',()=>{
  it('preserves valid deep links and falls back to Summary',()=>{
    expect(downtimeView('time-model')).toBe('time-model');
    expect(downtimeView('invalid')).toBe('summary');
    expect(downtimeView(null)).toBe('summary');
  });
  it('counts dates rather than events and preserves weekly hours',()=>{
    const a=row('DownTime','Failure',3,1);
    const days=weeklyCoverage([a,{...a,machine:'SLF02'},{...a,date:'2026-12-15'}]);
    expect(days).toHaveLength(1);
    expect(days[0]?.observedDays).toBe(2);
    expect(days[0]?.unplanned).toBe(9);
  });
  it('contrasts machine impact without inventing ratios for a zero denominator',()=>{
    const a=row('DownTime','Failure',8,2);
    const b={...a,machine:'SLF02',hours:4};
    const d=premiumDowntime([a,b],[],[]);
    expect(d.machineContrast?.share).toBeCloseTo(2/3);
    expect(d.machineContrast?.multiple).toBe(2);
    expect(d.machineContrast?.sameFrequency).toBe(true);
    expect(premiumDowntime([a,{...b,hours:0}],[],[]).machineContrast?.multiple).toBeNull();
    expect(premiumDowntime([a],[],[]).machineContrast).toBeNull();
  });
});
