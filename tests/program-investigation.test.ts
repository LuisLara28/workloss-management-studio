import { describe, expect, it } from 'vitest';
import { buildRawCatalog, type RawConstructionRow } from "@/features/program-investigation/raw-catalog";
import { CATALOG_HEADERS, catalogMatches, parseCatalog } from '@/features/program-investigation/catalog';
import { orderValues, selectOrders, summarizeOrders, type ExplorerOrder } from '@/features/program-investigation/data';
import { DEFAULT_CALC_CONFIG } from '@/validators/calc-config.schema';
const catalog = parseCatalog(CATALOG_HEADERS.join(',')+'\nName A,PLM-A,00123,"Description, with comma",FS-1,SLF01,2026-10-01,2026-12-01,4,VIN,FOA,FAB,NWVN,FLM,Other,Observed');
const base: ExplorerOrder = {id:1,order_number:'PO1',program:'Name A',stock_item:'00123',flame_setup:'FS-1',production_date:'2026-12-01',machine:'SLF01',cls:'T',produced:100,rejected:4,supervisor:'Pepe',leader:'Juleysis',upstream_order:null,upstream_program:null,upstream_stock:null,upstream_setup:null,upstream_machine:null,fgc:1000,net_wl:10,pre_lam:0,unexplained:-2};
const bake: ExplorerOrder = {...base,id:2,order_number:'PO2',stock_item:'00123BK',flame_setup:null,machine:'SLO01',upstream_order:'PO1',upstream_program:'Name A',upstream_stock:'00123',upstream_setup:'FS-1',upstream_machine:'SLF01',net_wl:20};
describe('Program Investigation',()=>{
  it('preserves leading zeros and quoted CSV values',()=>{expect(catalog[0]?.['Stock Item']).toBe('00123');expect(catalog[0]?.['Product Description']).toBe('Description, with comma');expect(()=>parseCatalog('wrong\n1')).toThrow();});
  it('avoids guessing ambiguous stock mappings',()=>{const r=catalog[0]!;expect(catalogMatches([r,{...r,'PLM Code (PPS - Program)':'PLM-B'}],'00123','Unknown')).toEqual([]);});
  it('includes linked Bake once when selecting flame setup',()=>{expect(selectOrders([base,bake],'Flame Setup','FS-1',catalog,true).map(o=>o.id)).toEqual([1,2]);expect(selectOrders([base,bake],'Flame Setup','FS-1',catalog,false).map(o=>o.id)).toEqual([1]);expect(orderValues(bake,'Production Order',catalog,true)).toEqual(['PO2']);});
  it('uses signed financial amounts and keeps quantities once per order',()=>{const s=summarizeOrders([base,bake],DEFAULT_CALC_CONFIG);expect(s.m.netWorkloss).toBe(30);expect(s.m.unexplainedCost).toBe(-4);expect(s.produced).toBe(200);expect(s.monthly[0]?.productionDays).toBe(1);});
});

describe('Raw Data construction catalog',()=>{
  const row: RawConstructionRow={order_number:'PO1',stock:'00123',nameplate:'Name A',plm:'PLM-A',description:'Example',setup:'FS-1',machine:'SLF01',date:'2026-12-01',raw_type:'FOA',raw_item:'0007',raw_description:'Foam'};
  it('groups distinct identities and materials without counting a PO twice',()=>{
    const c=buildRawCatalog([row,row,{...row,raw_type:'FAB',raw_item:'0008',raw_description:'Fabric'},{...row,order_number:'PO3',date:'2026-11-01'}]);
    expect(c.rows).toHaveLength(1);
    expect(c.rows[0]?.['Distinct Processing Orders']).toBe('2');
    expect(c.rows[0]?.['First RunDate Observed']).toBe('2026-11-01');
    expect(c.rows[0]?.['FOA - Raw Materials']).toBe('0007 · Foam');
    expect(c.rows[0]?.['FAB - Raw Materials']).toBe('0008 · Fabric');
    expect(selectOrders([base,bake],'PLM Code','PLM-A',[],true,c.byOrder).map(o=>o.id)).toEqual([1,2]);
  });
  it('uses the exact raw identity rather than a conflicting imported catalog',()=>{
    const c=buildRawCatalog([{...row,plm:'PLM-B'}]);
    expect(orderValues(base,'PLM Code',catalog,false,c.byOrder)).toEqual(['PLM-B']);
  });
  it('does not guess missing or contradictory PLM identities',()=>{
    const c=buildRawCatalog([{...row,plm:null}]);
    expect(orderValues(base,'PLM Code',catalog,false,c.byOrder)).toEqual([]);
    const conflict=buildRawCatalog([row,{...row,plm:'PLM-B'}]);
    expect(orderValues(base,'PLM Code',catalog,false,conflict.byOrder)).toEqual([]);
    expect(orderValues(base,'Program Nameplate',catalog,false,conflict.byOrder)).toEqual(['Name A']);
  });
});
