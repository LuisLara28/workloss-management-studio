import type { CostFlowRow } from '@/repositories/cost-flow.repo';
export type FlowDimension = 'machine' | 'program' | 'class' | 'category' | 'defect';
export const FLOW_MODES = {
  category: ['machine', 'category', 'defect'],
  program: ['machine', 'program', 'defect'],
  class: ['machine', 'class', 'program'],
  programCategory: ['program', 'category', 'defect'],
} as const satisfies Record<string, readonly FlowDimension[]>;
export type FlowMode = keyof typeof FLOW_MODES;
export interface FlowNode { id: string; level: number; label: string; value: number }
export interface FlowLink { source: string; target: string; value: number }
export interface FlowPath { ids: string[]; value: number }
export function buildCostFlow(rows: CostFlowRow[], mode: FlowMode, topN: number) {
  const dims = FLOW_MODES[mode];
  const positive = rows.reduce((s,r)=>s+r.positive,0);
  const negative = rows.reduce((s,r)=>s+r.negative,0);
  const maps = dims.map(dim => {
    const totals = new Map<string, number>();
    for (const r of rows) if(r.positive>0) totals.set(r[dim], (totals.get(r[dim])??0)+r.positive);
    return new Set([...totals].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0, dim==='category'?Infinity:Math.max(1,topN)).map(([k])=>k));
  });
  const nodes = new Map<string, FlowNode>();
  const links = new Map<string, FlowLink>();
  const paths = new Map<string, FlowPath>();
  // Only the largest nodes of each level are drawn; cost outside them is left out of the ribbons (never lumped into an
  // "Other" node that would take the focus). `shown` is the part drawn; the totals above the chart stay complete.
  let shown = 0;
  for (const r of rows) {
    if (!(r.positive>0)) continue;
    if (!dims.every((dim,level)=>maps[level]!.has(r[dim]))) continue;
    shown += r.positive;
    const ids = dims.map((dim,level)=>{
      const id=JSON.stringify([level,r[dim]]);
      const n=nodes.get(id)??{id,level,label:r[dim],value:0};
      n.value+=r.positive; nodes.set(id,n); return id;
    });
    const key=JSON.stringify(ids); const path=paths.get(key)??{ids,value:0}; path.value+=r.positive; paths.set(key,path);
    for(let i=0;i<2;i++) {
      const source=ids[i]!, target=ids[i+1]!, key=JSON.stringify([source,target]);
      const l=links.get(key)??{source,target,value:0}; l.value+=r.positive; links.set(key,l);
    }
  }
  return {nodes:[...nodes.values()],links:[...links.values()],paths:[...paths.values()],positive,negative,netDefectCost:positive+negative,shown};
}
