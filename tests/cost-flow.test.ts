import { describe, expect, it } from 'vitest';
import { buildCostFlow, FLOW_MODES, type FlowMode } from '@/features/analytics/cost-flow-model';
import { loadCostFlow, type CostFlowRow } from '@/repositories/cost-flow.repo';
import { freshDb } from './helpers/setup';
import { loadDemoData } from '@/repositories/demo.repo';
import { saveDefectClassification } from '@/repositories/defect-classification.repo';
import { generateDemoDataset } from '@/services/demo/generator';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';

const rows: CostFlowRow[] = [
  {machine:'FL1',program:'A',class:'P',category:'Process-related',categoryKey:'process',defect:'Crease',positive:100,negative:-20},
  {machine:'FL2',program:'B',class:'N',category:'Non-process',categoryKey:'non_process',defect:'Seam',positive:60,negative:0},
  {machine:'FL1',program:'C',class:'N',category:'Process-related',categoryKey:'process',defect:'Adhesion',positive:40,negative:-10},
];
describe('cost flow',()=>{
  it('conserves the drawn dollars at each level and transition in every mode, with no Other node',()=>{
    for(const mode of Object.keys(FLOW_MODES) as FlowMode[]) {
      const all=buildCostFlow(rows,mode,5);
      expect(all.shown).toBe(200);
      const f=buildCostFlow(rows,mode,2);
      expect(f.positive).toBe(200);expect(f.negative).toBe(-30);expect(f.netDefectCost).toBe(170);
      expect(f.shown).toBeGreaterThan(0);expect(f.shown).toBeLessThan(200);
      for(const level of [0,1,2]) expect(f.nodes.filter(n=>n.level===level).reduce((s,n)=>s+n.value,0)).toBe(f.shown);
      for(const level of [0,1]) expect(f.links.filter(l=>f.nodes.find(n=>n.id===l.source)?.level===level).reduce((s,l)=>s+l.value,0)).toBe(f.shown);
      expect(f.paths.reduce((s,p)=>s+p.value,0)).toBe(f.shown);
      expect(f.nodes.some(n=>/^other/i.test(n.label))).toBe(false);
    }
  });
  it('keeps negative-only rows out of ribbons',()=>{
    const f=buildCostFlow([{...rows[0]!,positive:0,negative:-20}],'category',5);
    expect(f.nodes).toEqual([]);expect(f.links).toEqual([]);expect(f.netDefectCost).toBe(-20);
  });
  it('preserves totals when a defect changes category',async()=>{
    const db=await freshDb();
    try {
      await loadDemoData(db,generateDemoDataset('2026-11-30'));
      const filter={from:'2026-09-02',to:'2026-11-30',machineIds:[],programIds:[],classIds:[]};
      const base=await loadCostFlow(db,filter,cfg);
      expect(base.length).toBeGreaterThan(0);
      const included=base.find(r=>r.categoryKey==='process'&&r.positive>0)!;
      expect(included).toBeDefined();
      await saveDefectClassification(db,[{key:included.defect,category:'non_process'}],new Map([[included.defect,'process']]));
      const updated=await loadCostFlow(db,filter,cfg);
      expect(updated.filter(r=>r.defect===included.defect).every(r=>r.categoryKey==='non_process'&&r.category==='Non-process')).toBe(true);
      expect(buildCostFlow(updated,'category',8).positive).toBeCloseTo(buildCostFlow(base,'category',8).positive,5);
      expect(buildCostFlow(updated,'category',8).negative).toBeCloseTo(buildCostFlow(base,'category',8).negative,5);
    } finally { db.close(); }
  });
});
