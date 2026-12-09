/**
 * Bake → lamination links inferred from the material. A Bake order (machine with process "bake", for example
 * SLO01) consumes the laminate made before it: its raw stock item (cost component) is the stock item produced by a
 * lamination order, e.g. Bake 251025BK consumes 251025LAM made on SLF01. The upstream order is the latest order
 * that produced that stock item on or before the Bake order (same day: not after the Bake run time), on a machine
 * shown in lists (UNKNOWN rows with the same stock item are orders that were not run).
 *
 * Checked on the master workbook: 159 of 165 Bake orders find their laminate order, all on SLF01, usually the same
 * day; the others have no laminate order in the data. Links never copy amounts; with the rule "Bake loss under its flame
 * machine" the Bake order's loss and defects are grouped under the upstream machine.
 */
export const LINK_BAKE_ORDERS_SQL = `
INSERT OR IGNORE INTO order_links (upstream_order_id, downstream_order_id, link_type, source)
SELECT up, id, 'consecutive_process', 'stock_item' FROM (
  SELECT b.id, (
    SELECT u.id FROM production_orders u
    JOIN machines um ON um.id = u.machine_id
    WHERE um.process_type <> 'bake' AND um.listed = 1 AND u.id <> b.id AND u.is_demo = 0
      AND u.stock_item IN (SELECT wr.component FROM workloss_records wr WHERE wr.production_order_id = b.id)
      AND (u.production_date < b.production_date
           OR (u.production_date = b.production_date
               AND (u.run_datetime IS NULL OR b.run_datetime IS NULL OR u.run_datetime <= b.run_datetime)))
    ORDER BY u.production_date DESC, IFNULL(u.run_datetime, '') DESC, u.id DESC
    LIMIT 1
  ) AS up
  FROM production_orders b
  JOIN machines bm ON bm.id = b.machine_id
  WHERE bm.process_type = 'bake' AND b.is_demo = 0
    AND NOT EXISTS (SELECT 1 FROM order_links l WHERE l.downstream_order_id = b.id)
) WHERE up IS NOT NULL`;
