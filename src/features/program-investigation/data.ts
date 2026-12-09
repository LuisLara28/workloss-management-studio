import type { DbAdapter } from '@/database/adapter';
import type { WorklossFilter } from '@/types/filters';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { addSums, EMPTY_SUMS, measures, sumsFromRow, analyzeRecurrence } from '@/services/calc/engine';
import { defectScopeClause, orderJoins, orderWhere, preLamExpr, LISTED } from '@/repositories/workloss-sql';
import { catalogMatches, normalize, type Construction } from './catalog';
import { rawOrderValues } from './raw-catalog';
export const SEARCH_MODES = ['Program', 'Program Nameplate', 'PLM Code', 'Flame Setup', 'Stock Item', 'Production Order'] as const;
export type SearchMode = typeof SEARCH_MODES[number];
export interface ExplorerOrder extends Record<string, unknown> { id: number; program_id?: number; cost_rows?: number; order_number: string; program: string; stock_item: string | null; flame_setup: string | null; production_date: string; machine: string; cls: string | null; produced: number; rejected: number; supervisor: string; leader: string; upstream_order: string | null; upstream_program: string | null; upstream_stock: string | null; upstream_setup: string | null; upstream_machine: string | null; fgc: number; net_wl: number; pre_lam: number; unexplained: number }
export async function loadExplorerOrders(db: DbAdapter, filters: WorklossFilter, cfg: CalcConfig): Promise<ExplorerOrder[]> {
  const w = orderWhere(filters, cfg);
  return db.select<ExplorerOrder>(`SELECT po.id, po.program_id, po.order_number, p.code AS program, po.stock_item, po.flame_setup, po.production_date, m.code AS machine, c.code AS cls, po.produced_qty AS produced, po.rejected_qty AS rejected, person.supervisor, person.leader,
    pu.order_number AS upstream_order, pp.code AS upstream_program, pu.stock_item AS upstream_stock, pu.flame_setup AS upstream_setup, pm.code AS upstream_machine,
    coalesce(w.cost_rows,0) AS cost_rows, coalesce(w.fgc,0) AS fgc, coalesce(w.net_wl,0) AS net_wl, coalesce(w.pre_lam,0) AS pre_lam, coalesce(w.unexplained,0) AS unexplained
    FROM production_orders po JOIN programs p ON p.id=po.program_id JOIN machines m ON m.id=po.machine_id LEFT JOIN workloss_classes c ON c.id=po.class_id LEFT JOIN order_personnel person ON person.id=po.id
    LEFT JOIN order_links pl ON pl.downstream_order_id=po.id LEFT JOIN production_orders pu ON pu.id=pl.upstream_order_id LEFT JOIN programs pp ON pp.id=pu.program_id LEFT JOIN machines pm ON pm.id=pu.machine_id
    LEFT JOIN (SELECT wr.production_order_id, COUNT(*) AS cost_rows, SUM(wr.finished_goods_cost) fgc, SUM(wr.net_workloss) net_wl, SUM(${preLamExpr(cfg)}) pre_lam, SUM(wr.unexplained_cost) unexplained FROM workloss_records wr GROUP BY wr.production_order_id) w ON w.production_order_id=po.id
    ${orderJoins(cfg)} WHERE ${w.sql} AND ${LISTED} ORDER BY po.production_date DESC, po.id DESC`, w.params);
}
export function orderValues(o: ExplorerOrder, mode: SearchMode, catalog: Construction[], linked: boolean, rawByOrder?: Map<string, Construction[]>): string[] {
  const pairs = [{ order: o.order_number, program: o.program, stock: o.stock_item, setup: o.flame_setup }];
  if (linked && o.upstream_order) pairs.push({ order: o.upstream_order, program: o.upstream_program ?? '', stock: o.upstream_stock, setup: o.upstream_setup });
  if (mode === 'Production Order') return [o.order_number];
  const vals = pairs.flatMap(p => mode === 'Program' ? [p.program] : mode === 'Stock Item' ? [p.stock] : mode === 'Flame Setup' ? [p.setup] : (rawOrderValues(rawByOrder,p.order,mode === 'PLM Code' ? 'PLM Code (PPS - Program)' : 'Program Nameplate (Workloss Program)') ?? catalogMatches(catalog, p.stock, p.program).map(r => r[mode === 'PLM Code' ? 'PLM Code (PPS - Program)' : 'Program Nameplate (Workloss Program)'])));
  return [...new Set(vals.filter((v): v is string => !!v?.trim()).map(v=>v.trim()))];
}
export function summarizeOrders(orders: ExplorerOrder[], cfg: CalcConfig) {
  const group = (key: (o: ExplorerOrder)=>string) => {
    const groups = new Map<string, ExplorerOrder[]>();
    for (const o of orders) { const k = key(o); const list = groups.get(k) ?? []; list.push(o); groups.set(k,list); }
    return [...groups].map(([label, rows])=>({label, orders:rows.length, produced:rows.reduce((sum,o)=>sum+Number(o.produced),0), productionDays:new Set(rows.filter(o=>Number(o.produced)>0).map(o=>o.production_date)).size, m:measures(rows.reduce((s,o)=>addSums(s,sumsFromRow(o)),EMPTY_SUMS),cfg)})).sort((a,b)=>a.label.localeCompare(b.label));
  };
  const produced = orders.reduce((s,o)=>s+Number(o.produced),0), rejected = orders.reduce((s,o)=>s+Number(o.rejected),0);
  return { m:measures(orders.reduce((s,o)=>addSums(s,sumsFromRow(o)),EMPTY_SUMS),cfg), produced, rejected, daily:group(o=>o.production_date), weekly:group(o=>{const d=new Date(o.production_date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);}), monthly:group(o=>o.production_date.slice(0,7)), machines:group(o=>o.machine), classes:group(o=>o.cls ?? 'Unclassified'), recurrence:analyzeRecurrence(orders.map(o=>Number(o.net_wl)),cfg) };
}
export interface ExplorerDefect { code: string; cost: number; quantity: number; orders: number }
export async function explorerDefects(db: DbAdapter, orders: readonly Pick<ExplorerOrder, 'id'>[], cfg: CalcConfig): Promise<ExplorerDefect[]> {
  const ids = [...new Set(orders.map(o=>o.id))], ex = defectScopeClause(cfg), result = new Map<string,ExplorerDefect>();
  for (let i=0;i<ids.length;i+=250) {
    const chunk=ids.slice(i,i+250);
    const rows=await db.select<ExplorerDefect>(`SELECT d.code, SUM(dr.cost) AS cost, SUM(dr.quantity) AS quantity, COUNT(DISTINCT dr.production_order_id) AS orders FROM defect_records dr JOIN defects d ON d.id=dr.defect_id WHERE dr.production_order_id IN (${chunk.map(()=>'?').join(',')}) AND ${ex.sql} GROUP BY d.code`,[...chunk,...ex.params]);
    for (const r of rows) { const p=result.get(r.code) ?? {code:r.code,cost:0,quantity:0,orders:0}; p.cost+=Number(r.cost); p.quantity+=Number(r.quantity); p.orders+=Number(r.orders); result.set(r.code,p); }
  }
  return [...result.values()].sort((a,b)=>b.cost-a.cost);
}
export function selectOrders(orders: ExplorerOrder[], mode: SearchMode, value: string, catalog: Construction[], linked: boolean, rawByOrder?: Map<string, Construction[]>) { return value ? orders.filter(o=>orderValues(o,mode,catalog,linked,rawByOrder).some(v=>normalize(v)===normalize(value))) : []; }
