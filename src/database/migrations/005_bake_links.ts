import { LINK_BAKE_ORDERS_SQL } from '@/repositories/order-links-sql';
import type { Migration } from '../migrator';

/**
 * Version 5:
 * - Bake orders are linked to the lamination order whose laminate they consume (see order-links-sql.ts). Until now
 *   only the demo data had links, so "Bake loss under its flame machine" had nothing to group with real data.
 * - `machines.listed`: machines hidden from order lists, order counts and machine breakdowns. UNKNOWN is hidden there
 *   but its amounts count again in totals: Cognos includes those rows (Sep 9: 15 rows, $3,564 FGC), and leaving them
 *   out broke the to-the-dollar match with the 28-day report that version 4 introduced.
 */
export const migration005: Migration = {
  version: 5,
  name: 'bake_links_by_stock_item',
  up: `
ALTER TABLE machines ADD COLUMN listed INTEGER NOT NULL DEFAULT 1 CHECK (listed IN (0, 1));
UPDATE machines SET listed = 0, in_analysis = 1 WHERE UPPER(code) = 'UNKNOWN';
INSERT INTO audit_logs (entity_type, entity_id, operation, summary)
  SELECT 'machine', id, 'update', 'Hidden from order lists and machine breakdowns; amounts counted in totals as in Cognos'
  FROM machines WHERE UPPER(code) = 'UNKNOWN';
CREATE INDEX IF NOT EXISTS idx_production_orders_stock_item ON production_orders(stock_item);
${LINK_BAKE_ORDERS_SQL};
`,
};
