import { beforeAll, describe, expect, it } from 'vitest';
import { freshDb } from './helpers/setup';
import { loadDemoData } from '@/repositories/demo.repo';
import { generateDemoDataset } from '@/services/demo/generator';
import { listOrders, listOrderSearchValues, type OrderSearchField } from '@/repositories/orders.repo';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import type { NodeAdapter } from './helpers/node-adapter';
const f={from:'2026-09-02',to:'2026-11-30',machineIds:[],programIds:[],classIds:[]};
let db: NodeAdapter;
beforeAll(async()=>{db=await freshDb();await loadDemoData(db,generateDemoDataset(f.to));});
describe('order category selector',()=>{
  const prop=(field:OrderSearchField)=>({order:'orderNumber',stockItem:'stockItem',program:'program',flameSetup:'flameSetup',machine:'machine',class:'cls'} as const)[field as 'order'];
  it.each(['order','stockItem','program','flameSetup','machine','class'] as OrderSearchField[])('lists distinct values and filters exactly by %s',async(field)=>{
    const values=await listOrderSearchValues(db,f,cfg,field);
    expect(new Set(values).size).toBe(values.length);
    expect(values.length).toBeGreaterThan(0);
    const value=values[0]!;
    const result=await listOrders(db,{...f,searchField:field,searchValue:value,limit:500},cfg);
    expect(result.total).toBeGreaterThan(0);
    expect(result.rows.every(r=>String(r[prop(field)]??'').toLowerCase()===value.toLowerCase())).toBe(true);
    expect((await listOrders(db,{...f,searchField:field,searchValue:'not-a-match-zzzz'},cfg)).total).toBe(0);
  });
  it('finds orders by Program Nameplate and PLM Code from the retained Cognos rows',async()=>{
    const orders=await listOrders(db,{...f,limit:3},cfg);
    const [a,b]=orders.rows;
    await db.execute(`UPDATE workloss_records SET raw_data=json_object('Program','NP-ALPHA 77','PPS - Program','PLM-9001') WHERE production_order_id=?`,[a!.id]);
    await db.execute(`UPDATE workloss_records SET raw_data=json_object('Program','NP-BETA','PPS - Program','PLM-9002') WHERE production_order_id=?`,[b!.id]);
    expect(await listOrderSearchValues(db,f,cfg,'nameplate')).toEqual(expect.arrayContaining(['NP-ALPHA 77','NP-BETA']));
    expect(await listOrderSearchValues(db,f,cfg,'plm')).toEqual(expect.arrayContaining(['PLM-9001','PLM-9002']));
    const byName=await listOrders(db,{...f,searchField:'nameplate',searchValue:'np-alpha 77'},cfg);
    expect(byName.rows.map(r=>r.id)).toEqual([a!.id]);
    const byPlm=await listOrders(db,{...f,searchField:'plm',searchValue:'PLM-9002'},cfg);
    expect(byPlm.rows.map(r=>r.id)).toEqual([b!.id]);
    // Outside the active filters the values are not offered.
    expect(await listOrderSearchValues(db,{...f,from:'1900-01-01',to:'1900-01-01'},cfg,'nameplate')).toEqual([]);
  });
  it('uses the active date range',async()=>{
    const values=await listOrderSearchValues(db,{...f,from:'1900-01-01',to:'1900-01-01'},cfg,'program');
    expect(values).toEqual([]);
  });
});
