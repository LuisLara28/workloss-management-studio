import type { DbAdapter } from '@/database/adapter';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { preLamExpr } from '@/repositories/workloss-sql';

export interface SnapshotRow {
  state: 'Current' | 'Replaced'; order_number:string; day:string; machine:string;
  report_date:string|null; source_file:string|null; replacement_file:string|null;
  replacement_batch:number|null; components:number; fgc:number; net:number; preLam:number; unexplained:number;
}
/** Read the current record and before-images from the existing import rollback journal.
 * Historical costs are evidence, not additional production; never add them to official totals. */
export async function loadSnapshotHistory(db:DbAdapter,po:string,cfg:CalcConfig):Promise<SnapshotRow[]> {
  const order=po.trim();if(!order)throw new Error('Enter a processing order.');
  return db.select<SnapshotRow>(`WITH old_orders AS (
    SELECT ch.import_batch_id AS replacement_batch, ch.previous_data AS prev,
      CAST(json_extract(ch.previous_data,'$.id') AS INTEGER) AS old_id
    FROM import_changes ch JOIN import_batches b ON b.id=ch.import_batch_id
    WHERE ch.table_name='production_orders' AND ch.operation='update' AND b.status='completed'
      AND json_extract(ch.previous_data,'$.order_number')=?
  ), old_components AS (
    SELECT c.import_batch_id AS replacement_batch,
      CAST(json_extract(c.previous_data,'$.production_order_id') AS INTEGER) AS production_order_id,
      CAST(json_extract(c.previous_data,'$.finished_goods_cost') AS REAL) AS finished_goods_cost,
      CAST(json_extract(c.previous_data,'$.net_workloss') AS REAL) AS net_workloss,
      CAST(json_extract(c.previous_data,'$.pre_lam_alloc') AS REAL) AS pre_lam_alloc,
      CAST(json_extract(c.previous_data,'$.unexplained_cost') AS REAL) AS unexplained_cost
    FROM import_changes c JOIN old_orders o ON o.replacement_batch=c.import_batch_id AND o.old_id=CAST(json_extract(c.previous_data,'$.production_order_id') AS INTEGER)
    WHERE c.table_name='workloss_records' AND c.operation='delete'
  )
  SELECT 'Current' AS state,po.order_number,po.production_date AS day,m.code AS machine,po.latest_report_date AS report_date,
    b.file_name AS source_file,NULL AS replacement_file,NULL AS replacement_batch,COUNT(wr.id) AS components,
    COALESCE(SUM(wr.finished_goods_cost),0) AS fgc,COALESCE(SUM(wr.net_workloss),0) AS net,COALESCE(SUM(${preLamExpr(cfg)}),0) AS preLam,COALESCE(SUM(wr.unexplained_cost),0) AS unexplained
    FROM production_orders po JOIN machines m ON m.id=po.machine_id LEFT JOIN import_batches b ON b.id=po.import_batch_id
    LEFT JOIN workloss_records wr ON wr.production_order_id=po.id WHERE po.order_number=? GROUP BY po.id
  UNION ALL
  SELECT 'Replaced',json_extract(o.prev,'$.order_number'),json_extract(o.prev,'$.production_date'),COALESCE(m.code,'UNKNOWN'),json_extract(o.prev,'$.latest_report_date'),
    b.file_name,rb.file_name,o.replacement_batch,COUNT(wr.production_order_id),COALESCE(SUM(wr.finished_goods_cost),0),COALESCE(SUM(wr.net_workloss),0),COALESCE(SUM(${preLamExpr(cfg)}),0),COALESCE(SUM(wr.unexplained_cost),0)
    FROM old_orders o LEFT JOIN machines m ON m.id=json_extract(o.prev,'$.machine_id') LEFT JOIN import_batches b ON b.id=json_extract(o.prev,'$.import_batch_id')
    LEFT JOIN import_batches rb ON rb.id=o.replacement_batch LEFT JOIN old_components wr ON wr.replacement_batch=o.replacement_batch AND wr.production_order_id=o.old_id
    GROUP BY o.replacement_batch,o.old_id,o.prev
  ORDER BY state,report_date DESC,replacement_batch DESC`,[order,order]);
}
