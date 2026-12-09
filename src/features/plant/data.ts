import type { DbAdapter } from '@/database/adapter';
import { sumsByDimension } from '@/repositories/analytics.repo';
import { listMachines } from '@/repositories/masterdata.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { loadPersonnel } from '@/repositories/personnel.repo';
import { machineExpr, orderJoins, orderWhere, LISTED } from '@/repositories/workloss-sql';
import { dailySums, orderStats, sumsByMachine, topDefects } from '@/repositories/workloss.repo';
import { addSums, EMPTY_SUMS, measures } from '@/services/calc/engine';
import { evaluateRate, resolveTarget } from '@/services/targets.service';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';

export function machineScope(f: WorklossFilter, id: number): WorklossFilter | null {
  return f.machineIds.length && !f.machineIds.includes(id) ? null : { ...f, machineIds: [id] };
}
export async function loadPlant(db: DbAdapter, f: WorklossFilter, cfg: CalcConfig) {
  const w = orderWhere(f, cfg);
  const [catalog, costs, targets, counts] = await Promise.all([
    listMachines(db), sumsByMachine(db, f, cfg), listTargets(db),
    db.select<{id:number; orders:number}>(`SELECT ${machineExpr(cfg)} AS id, COUNT(DISTINCT po.id) AS orders FROM production_orders po ${orderJoins(cfg)} WHERE ${w.sql} AND ${LISTED} GROUP BY ${machineExpr(cfg)}`,w.params),
  ]);
  const ids = new Map(catalog.filter(m => machineScope(f,m.id)).map(m => [m.id, {id:m.id,code:m.code,name:m.name,processType:m.processType,displayOrder:m.displayOrder}]));
  for (const m of costs) if (!ids.has(m.machineId)) ids.set(m.machineId,{id:m.machineId,code:m.code,name:m.name,processType:m.processType,displayOrder:m.displayOrder});
  const byCost = new Map(costs.map(m => [m.machineId,m.sums]));
  const byCount = new Map(counts.map(r=>[Number(r.id),Number(r.orders)]));
  const through = f.through && f.through < f.to ? f.through : f.to;
  const machines = [...ids.values()].sort((a,b)=>a.displayOrder-b.displayOrder||a.code.localeCompare(b.code)).map(m=>{
    const sums=byCost.get(m.id);
    const metric=sums?measures(sums,cfg):null;
    const target=resolveTarget(targets,through,{type:'machine',id:m.id})?.target.targetRate??null;
    return {...m,metric,orders:byCount.get(m.id)??0,target,evaluation:evaluateRate(metric?.rate??null,target)};
  });
  const total = measures(costs.reduce((s,m)=>addSums(s,m.sums),EMPTY_SUMS),cfg);
  return {machines,total,through,costedMachines:costs.length};
}
export type PlantMachine = Awaited<ReturnType<typeof loadPlant>>['machines'][number];

export async function loadMachineDetail(db:DbAdapter,f:WorklossFilter,cfg:CalcConfig,id:number) {
  const scope=machineScope(f,id);
  if(!scope) throw new Error('Machine is outside the global filter.');
  const w=orderWhere(scope,cfg);
  const [stats,days,defects,programs,personnel,investigations]=await Promise.all([
    orderStats(db,scope,cfg),dailySums(db,scope,cfg),topDefects(db,scope,cfg,8),sumsByDimension(db,scope,cfg,'program'),
    loadPersonnel(db,scope,cfg,'leader'),
    db.select<{id:number;code:string;title:string;status:string}>(`SELECT DISTINCT i.id,i.code,i.title,i.status FROM investigations i JOIN investigation_orders io ON io.investigation_id=i.id JOIN production_orders po ON po.id=io.production_order_id ${orderJoins(cfg)} WHERE ${w.sql} AND ${LISTED} AND i.status<>'closed' ORDER BY i.code`,w.params),
  ]);
  return {stats,days:days.map(d=>({date:d.key,net:d.sums.netWorkloss,rate:measures(d.sums,cfg).rate})),defects: defects.filter(d=>d.cost>0&&d.code.trim().toUpperCase()!=='UNEXPLAINED'),programs:programs.filter(p=>p.sums.netWorkloss>0).slice(0,5).map(p=>({...p,metric:measures(p.sums,cfg)})),personnel,investigations};
}
