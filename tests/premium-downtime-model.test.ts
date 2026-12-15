import {describe,it,expect} from 'vitest';
import {premiumDowntime} from '@/features/downtime/premium-downtime-model';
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
