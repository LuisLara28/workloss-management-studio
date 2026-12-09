import { describe, it, expect } from 'vitest';
import { loadPlant, loadMachineDetail, machineScope } from '@/features/plant/data';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import { sumsByMachine } from '@/repositories/workloss.repo';
const f = { from:'2026-11-01',to:'2026-11-30',machineIds:[],programIds:[],classIds:[] };
describe('Plant Intelligence',()=>{
  it('does not widen global filters',()=>{
    expect(machineScope({...f,machineIds:[1]},2)).toBeNull();
    expect(machineScope({...f,programIds:[3]},2)).toEqual({...f,programIds:[3],machineIds:[2]});
  });
  it('reuses the official machine totals, distinguishes no costs, and respects exclusions',async()=>{
    const db=await freshDb();
    try {
      await db.executeBatch(`INSERT INTO machines(id,code,name,process_type) VALUES(101,'PLANT-A','Test A','flame'),(102,'PLANT-B','Test B','bake');
      INSERT INTO programs(id,code) VALUES(101,'PLANT-TEST');
      INSERT INTO production_orders(id,order_number,program_id,machine_id,production_date,produced_qty) VALUES(101,'P-A',101,101,'2026-11-12',100),(102,'P-B',101,102,'2026-11-12',10);
      INSERT INTO workloss_records(production_order_id,component,finished_goods_cost,net_workloss,unexplained_cost) VALUES(101,'a',1000,100,10),(101,'b',1000,-20,-5);
      INSERT INTO defects(id,code,name,category) VALUES(101,'PLANT-TEST-DEFECT','Test defect','Process'),(102,'PLANT-OMIT','GP12',NULL);
      INSERT INTO defect_records(production_order_id,defect_id,cost,quantity) VALUES(101,101,20,2),(101,102,1000,10);`);
      const scoped={...f,machineIds:[101,102]};
      const data=await loadPlant(db,scoped,cfg);
      const a=data.machines.find(m=>m.id===101)!;
      expect(a.metric?.netWorkloss).toBe(80);expect(a.orders).toBe(1);
      expect(data.machines.find(m=>m.id===102)?.metric).toBeNull();
      expect(data.total.netWorkloss).toBe((await sumsByMachine(db,scoped,cfg)).reduce((s,m)=>s+m.sums.netWorkloss,0));
      const detail=await loadMachineDetail(db,scoped,cfg,101);
      expect(detail.stats.producedQty).toBe(100);expect(detail.defects.map(d=>d.code)).toEqual(['PLANT-TEST-DEFECT']);
      expect(detail.days[0]?.net).toBe(80);
    } finally { db.close(); }
  });
});
