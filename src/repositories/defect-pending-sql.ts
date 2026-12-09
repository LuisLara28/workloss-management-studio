/**
 * Defect rows whose production order is not imported yet wait in `defect_pending` (Jomar files often arrive before
 * the Cognos file with their orders, or the files are imported in another order). They never count in any figure
 * while they wait. Every Cognos or Jomar import then moves the rows whose order now exists into `defect_records`.
 *
 * The move is journaled in the batch that makes it (pending row deleted with its previous data, defect row
 * inserted and stamped with the batch), so rolling that batch back puts the rows back in the queue.
 * `?` placeholders take the batch reference.
 */
import type { SqlValue, Statement } from '@/database/adapter';

const READY = 'EXISTS (SELECT 1 FROM production_orders po WHERE po.order_number = dp.order_number)';

/** Columns of a pending row, as stored in the journal (used to restore it on rollback). */
export const PENDING_JSON = `json_object('id', dp.id, 'order_number', dp.order_number, 'defect_code', dp.defect_code, 'defect_date', dp.defect_date,
  'quantity', dp.quantity, 'cost', dp.cost, 'roll_id', dp.roll_id, 'source_row_hash', dp.source_row_hash, 'import_batch_id', dp.import_batch_id,
  'created_at', dp.created_at)`;

export function promotePendingDefects(batch: SqlValue): Statement[] {
  return [
    {
      sql: `INSERT INTO import_changes (import_batch_id, table_name, record_id, operation, previous_data)
            SELECT ?, 'defect_pending', dp.id, 'delete', ${PENDING_JSON} FROM defect_pending dp WHERE ${READY}`,
      params: [batch],
    },
    { sql: `INSERT OR IGNORE INTO defects (code, name) SELECT DISTINCT dp.defect_code, dp.defect_code FROM defect_pending dp WHERE ${READY}` },
    {
      sql: `INSERT OR IGNORE INTO defect_records (production_order_id, defect_id, defect_date, quantity, cost, roll_id, source_row_hash, import_batch_id)
            SELECT po.id, d.id, dp.defect_date, dp.quantity, dp.cost, dp.roll_id, dp.source_row_hash, ?
            FROM defect_pending dp
            JOIN production_orders po ON po.order_number = dp.order_number
            JOIN defects d ON d.code = dp.defect_code
            ORDER BY dp.id`,
      params: [batch],
    },
    { sql: 'DELETE FROM defect_pending WHERE EXISTS (SELECT 1 FROM production_orders po WHERE po.order_number = defect_pending.order_number)' },
  ];
}
