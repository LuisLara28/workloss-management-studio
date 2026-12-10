import { describe, expect, it } from 'vitest';
import { buildHandover, closedMonths, handoverMonths, type SourceMonth } from '@/features/program-investigation/handover';
import type { ExplorerOrder } from '@/features/program-investigation/data';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import type { TargetRecord } from '@/services/targets.service';
const months=closedMonths('2026-12-02','2026-12-04');
const target:TargetRecord={id:1,name:'Plant',targetRate:.027,scopeType:'plant',scopeId:null,effectiveFrom:'2026-01-01',effectiveTo:null,fiscalYear:null,comments:null};
const sources:SourceMonth[]=months.map(m=>({month:m.label,machine:'SLF01',orders:20,costed_orders:20}));
const row=(id:number,date:string,extra:Partial<ExplorerOrder>={}):ExplorerOrder=>({id,program_id:1,cost_rows:1,order_number:`PO${id}`,program:'PLM-1',stock_item:'001',flame_setup:'FS1',production_date:date,machine:'SLF01',cls:'T',produced:100,rejected:3,supervisor:'Pepe',leader:'Juleysis',upstream_order:null,upstream_program:null,upstream_stock:null,upstream_setup:null,upstream_machine:null,fgc:1000,net_wl:20,pre_lam:0,unexplained:2,...extra});
const rows=months.map((m,i)=>row(i+1,m.from));
const build=(r:ExplorerOrder[],s=sources,t=[target])=>buildHandover(r,months,s,cfg,t);
describe('Three closed month handover evidence',()=>{
  it('uses three closed months and respects lag, month-end and year boundary',()=>{
    expect(months.map(m=>m.label)).toEqual(['2026-09','2026-10','2026-11']);
    expect(closedMonths('2026-11-30','2026-12-04').map(m=>m.label)).toEqual(['2026-09','2026-10','2026-11']);
    expect(closedMonths('2026-12-01','2026-12-01','2026-11-29').map(m=>m.label)).toEqual(['2026-08','2026-09','2026-10']);
    expect(closedMonths('2027-01-05','2027-01-06').map(m=>m.label)).toEqual(['2026-10','2026-11','2026-12']);
  });
  it('adds a provisional MTD without changing closed-month approval or totals',()=>{
    const shown=handoverMonths('2026-12-08','2026-12-10','2026-12-08');
    expect(shown.map(m=>m.label)).toEqual(['2026-09','2026-10','2026-11','2026-12']);
    expect(shown[3]).toEqual({label:'2026-12',from:'2026-12-01',to:'2026-12-08',partial:true});
    const data=[...rows,row(4,'2026-12-08',{net_wl:90}),row(5,'2026-12-09',{net_wl:999})];
    const extraSource={month:'2026-12',machine:'SLF01',orders:1,costed_orders:1};
    const g=buildHandover(data,shown,[...sources,extraSource],cfg,[target])[0]!;
    expect(g.status).toBe('Ready for engineering review');
    expect(g.observed).toBe(3);
    expect(g.total.netWorkloss).toBe(60);
    expect(g.detail[3]?.m?.netWorkloss).toBe(90);
    expect(g.detail[3]?.ev.status).toBe('above_target');
    expect(g.closedOrderIds).toEqual([1,2,3]);
    expect(g.orderIds).toEqual([1,2,3,4]);
    const mtdOnly=buildHandover([data[3]!],shown,[...sources,extraSource],cfg,[target])[0]!;
    expect(mtdOnly.observed).toBe(0);
    expect(mtdOnly.status).toBe('Insufficient evidence');
    expect(handoverMonths('2026-11-30','2026-12-10')).toHaveLength(3);
    expect(handoverMonths('2026-12-10','2026-12-10','2026-12-08',false)).toEqual(months);
    expect(handoverMonths('2027-01-02','2027-01-03').map(m=>m.label)).toEqual(['2026-10','2026-11','2026-12','2027-01']);
  });
  it('requires actual positive production in every month and does not approve',()=>{
    expect(build(rows)[0]?.status).toBe('Ready for engineering review');
    const missing=build([rows[0]!,rows[1]!,{...rows[2]!,produced:0}])[0]!;
    expect(missing.observed).toBe(2);expect(missing.detail[2]?.status).toBe('No observed production');expect(missing.status).toBe('Insufficient evidence');
  });
  it('distinguishes source gaps and incomplete costs',()=>{
    expect(build(rows.slice(0,2),sources.slice(0,2))[0]?.detail[2]?.status).toBe('Source gap');
    expect(build([rows[0]!,rows[1]!,{...rows[2]!,cost_rows:0}])[0]?.detail[2]?.status).toBe('Incomplete costs');
  });
  it('never pools setups or machines, and deduplicates orders',()=>{
    const groups=build([rows[0]!,rows[0]!,{...rows[1]!,flame_setup:'FS2'}, {...rows[2]!,machine:'SLF02'}]);
    expect(groups).toHaveLength(3);expect(groups.every(g=>g.observed===1)).toBe(true);expect(groups.reduce((s,g)=>s+g.total.netWorkloss,0)).toBe(60);
  });
  it('keeps Bake as reference and class P separate from approval',()=>{
    expect(build(rows.map(o=>({...o,machine:'SLO01'})))[0]?.status).toBe('Reference only');
    expect(build(rows.map(o=>({...o,cls:'P'})))[0]?.status).toBe('Class P reference');
    expect(build([rows[0]!,{...rows[1]!,cls:'P'},rows[2]!])[0]?.status).toBe('Class review required');
  });
  it('uses signed costs and does not evaluate negative or absent targets as passing',()=>{
    expect(build([rows[0]!,rows[1]!,{...rows[2]!,net_wl:-20}])[0]?.status).toBe('Rate or target not evaluable');
    expect(build(rows,sources,[])[0]?.status).toBe('Rate or target not evaluable');
    expect(build([rows[0]!,rows[1]!,{...rows[2]!,net_wl:40}])[0]?.status).toBe('Above target');
    const g=build([rows[0]!,rows[1]!,{...rows[2]!,net_wl:-20}])[0]!;expect(g.total.netWorkloss).toBe(20);expect(g.total.unexplainedCost).toBe(6);
  });
  it('honors program-specific target effective at month end',()=>{
    const own:TargetRecord={...target,id:2,scopeType:'program',scopeId:1,targetRate:.01,effectiveFrom:'2026-11-01'};
    expect(build(rows,sources,[target,own])[0]?.status).toBe('Above target');
  });
});
