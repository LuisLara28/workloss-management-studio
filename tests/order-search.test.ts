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
  it.each(['order','stockItem','program','flameSetup'] as OrderSearchField[])('lists distinct values and filters exactly by %s',async(field)=>{
    const values=await listOrderSearchValues(db,f,cfg,field);
    expect(new Set(values).size).toBe(values.length);
    expect(values.length).toBeGreaterThan(0);
    const value=values[0]!;
    const result=await listOrders(db,{...f,searchField:field,searchValue:value,limit:500},cfg);
    expect(result.total).toBeGreaterThan(0);
    expect(result.rows.every(r=>r[field==='order'?'orderNumber':field]?.toLowerCase()===value.toLowerCase())).toBe(true);
    expect((await listOrders(db,{...f,searchField:field,searchValue:'not-a-match-zzzz'},cfg)).total).toBe(0);
  });
  it('uses the active date range',async()=>{
    const values=await listOrderSearchValues(db,{...f,from:'1900-01-01',to:'1900-01-01'},cfg,'program');
    expect(values).toEqual([]);
  });
});
