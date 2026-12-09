import type { DbAdapter } from '@/database/adapter';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { addSums, EMPTY_SUMS, measures, sumsFromRow, analyzeRecurrence } from '@/services/calc/engine';
import { evaluateRate, resolveTarget, type TargetRecord } from '@/services/targets.service';
import type { ExplorerOrder } from './data';

export interface ClosedMonth { label: string; from: string; to: string }
const iso = (d: Date) => d.toISOString().slice(0,10);
export function closedMonths(end: string, today: string, through?: string | null): ClosedMonth[] {
  const anchor = [end, today, ...(through ? [through] : [])].sort()[0]!;
  const d = new Date(`${anchor}T00:00:00Z`);
  if (!Number.isFinite(d.getTime()) || iso(d) !== anchor) throw new Error('Invalid validation end date');
  const y=d.getUTCFullYear(), m=d.getUTCMonth();
  const monthEnd=iso(new Date(Date.UTC(y,m+1,0)));
  const last = anchor===monthEnd && anchor<today ? m : m-1;
  return [last-2,last-1,last].map(n=>{
    const from=iso(new Date(Date.UTC(y,n,1))), to=iso(new Date(Date.UTC(y,n+1,0)));
    return {label:from.slice(0,7),from,to};
  });
}
export interface SourceMonth { month: string; machine: string; orders: number; costed_orders: number }
/** Only source presence, not proof of complete archives or of zero production. */
export async function loadSourceMonths(db: DbAdapter, months: ClosedMonth[]): Promise<SourceMonth[]> {
  return db.select<SourceMonth>(`SELECT substr(po.production_date,1,7) AS month, m.code AS machine,
    COUNT(*) AS orders, SUM(CASE WHEN EXISTS(SELECT 1 FROM workloss_records wr WHERE wr.production_order_id=po.id) THEN 1 ELSE 0 END) AS costed_orders
    FROM production_orders po JOIN machines m ON m.id=po.machine_id
    WHERE po.production_date BETWEEN ? AND ? GROUP BY substr(po.production_date,1,7), m.code`,[months[0]!.from,months[2]!.to]);
}
export type EvidenceStatus = 'Source gap' | 'No observed production' | 'Incomplete costs' | 'Observed production';
export function buildHandover(orders: ExplorerOrder[], months: ClosedMonth[], sources: SourceMonth[], cfg: CalcConfig, targets: readonly TargetRecord[]) {
  const unique = [...new Map(orders.map(o=>[o.id,o])).values()].filter(o=>o.production_date>=months[0]!.from&&o.production_date<=months[2]!.to);
  const groups = new Map<string,ExplorerOrder[]>();
  for(const o of unique){
    // Do not pool different constructions or machine histories into a 3/3 verdict.
    const key=JSON.stringify([o.machine,o.program,o.stock_item,o.flame_setup]);
    const list=groups.get(key)??[];list.push(o);groups.set(key,list);
  }
  return [...groups].map(([key,rows])=>{
    const sample=rows[0]!; const flame=['SLF01','SLF02'].includes(sample.machine.toUpperCase());
    const classes=[...new Set(rows.map(o=>(o.cls??'Unclassified').trim().toUpperCase()))].sort();
    const programIds=[...new Set(rows.map(o=>o.program_id))];
    const scope=programIds.length===1 && typeof programIds[0]==='number'?{type:'program' as const,id:programIds[0]}:null;
    const detail=months.map(month=>{
      const rr=rows.filter(o=>o.production_date>=month.from&&o.production_date<=month.to);
      const runs=rr.filter(o=>Number(o.produced)>0);
      const source=sources.find(s=>s.month===month.label&&s.machine===sample.machine);
      const missingCosts=rr.filter(o=>!Number(o.cost_rows)).length;
      const status:EvidenceStatus=!source||!Number(source.costed_orders)?'Source gap':!runs.length?'No observed production':missingCosts?'Incomplete costs':'Observed production';
      const m=measures(rr.reduce((s,o)=>addSums(s,sumsFromRow(o)),EMPTY_SUMS),cfg);
      const target=resolveTarget(targets,month.to,scope)?.target.targetRate??null;
      const ev=evaluateRate(status==='Observed production'&&m.base>0?m.rate:null,target);
      return {...month,status,sourceOrders:Number(source?.orders??0),sourceCostedOrders:Number(source?.costed_orders??0),orders:rr.length,runs:runs.length,days:new Set(runs.map(o=>o.production_date)).size,produced:runs.reduce((a,o)=>a+Number(o.produced),0),missingCosts,m:rr.length?m:null,target,ev};
    });
    const observed=detail.filter(m=>m.runs>0).length;
    const recurrence=analyzeRecurrence(rows.map(o=>Number(o.net_wl)),cfg);
    const total=measures(rows.reduce((s,o)=>addSums(s,sumsFromRow(o)),EMPTY_SUMS),cfg);
    const status=!flame?'Reference only':classes.length===1&&classes[0]==='P'?'Class P reference':!sample.stock_item?.trim()||!sample.flame_setup?.trim()?'Incomplete construction identity':detail.some(m=>m.status!=='Observed production')?'Insufficient evidence':detail.some(m=>m.ev.status==='above_target')?'Above target':detail.some(m=>m.ev.status!=='on_target')?'Rate or target not evaluable':classes.length!==1||classes.includes('UNCLASSIFIED')?'Class review required':'Ready for engineering review';
    return {key,orderIds:rows.map(o=>o.id),machine:sample.machine,program:sample.program,stock:sample.stock_item,setup:sample.flame_setup,classes,flame,detail,observed,recurrence,total,status};
  }).sort((a,b)=>Number(b.flame)-Number(a.flame)||b.total.netWorkloss-a.total.netWorkloss||a.key.localeCompare(b.key));
}
