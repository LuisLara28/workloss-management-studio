import { describe,expect,it } from 'vitest';
import { freshDb } from './helpers/setup';
import { seedProductivityPreview,productivityDemoRuns } from '@/repositories/productivity-demo.repo';
import { flameDaily,flameOrders,flameEvents } from '@/repositories/productivity-flame.repo';
import { sumAll } from '@/services/productivity/flame';
import { flameOeeFrom } from '@/services/productivity/kpi';
describe('isolated productivity demo',()=>{
  it('generates deterministic data for both flame machines and reconciles events with OEE',async()=>{
    const anchor='2026-12-14';
    const db=await freshDb();
    try{
      expect(productivityDemoRuns(anchor)).toEqual(productivityDemoRuns(anchor));
      await seedProductivityPreview(db,anchor);
      const daily=await flameDaily(db,{});
      expect(daily).toHaveLength(180);
      const k=flameOeeFrom(sumAll(daily)!);
      expect(k.oee.value).toBeCloseTo(k.availability.value!*k.performance.value!*k.quality.value!,12);
      const events=await flameEvents(db,{});
      expect(events.filter(e=>e.status==='Running').reduce((n,e)=>n+(e.hours??0),0)).toBeCloseTo(k.components.R!,8);
      expect(events.filter(e=>e.status==='DownTime').reduce((n,e)=>n+(e.hours??0),0)).toBeCloseTo(k.components.D!,8);
      const orders=await flameOrders(db,{machines:['SLF01']});
      expect(orders).toHaveLength(180);
      expect(orders.every(o=>o.program?.startsWith('DEMO-'))).toBe(true);
      await expect(seedProductivityPreview(db,anchor)).rejects.toThrow('empty isolated database');
    }finally{db.close();}
  });
});
