import type { DbAdapter } from '@/database/adapter';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { preLamExpr } from '@/repositories/workloss-sql';
import type { AuditRow } from './compare';

export async function loadAudit(db:DbAdapter,from:string,to:string,cfg:CalcConfig):Promise<{rows:AuditRow[];uncosted:number}> {
  // Keep hidden/excluded booked machines visible in the audit. Do not apply global attribution.
  const r=await db.select<{day:string;order_number:string;machine:string;program:string;cls:string;included:number;listed:number;demo:number;rows:number;reports:string|null;fgc:number;net:number;preLam:number;unexplained:number}>(`SELECT po.production_date AS day,po.order_number,m.code AS machine,p.code AS program,coalesce(c.code,'') AS cls,m.in_analysis AS included,m.listed,po.is_demo AS demo,COUNT(wr.id) AS rows,
    GROUP_CONCAT(DISTINCT wr.report_date) AS reports,COALESCE(SUM(wr.finished_goods_cost),0) AS fgc,COALESCE(SUM(wr.net_workloss),0) AS net,COALESCE(SUM(${preLamExpr(cfg)}),0) AS preLam,COALESCE(SUM(wr.unexplained_cost),0) AS unexplained
    FROM production_orders po JOIN machines m ON m.id=po.machine_id JOIN programs p ON p.id=po.program_id LEFT JOIN workloss_classes c ON c.id=po.class_id LEFT JOIN workloss_records wr ON wr.production_order_id=po.id
    WHERE po.production_date BETWEEN ? AND ? GROUP BY po.id ORDER BY day,po.order_number`,[from,to]);
  return {uncosted:r.filter(x=>!x.rows).length,rows:r.filter(x=>x.rows>0).map(x=>({day:x.day,order:x.order_number,machine:x.machine.trim().toUpperCase(),program:x.program,cls:x.cls,included:!!x.included,listed:!!x.listed,demo:!!x.demo,rows:x.rows,reportDates:(x.reports??'').split(',').filter(Boolean).sort(),fgc:x.fgc,net:x.net,preLam:x.preLam,unexplained:x.unexplained}))};
}
