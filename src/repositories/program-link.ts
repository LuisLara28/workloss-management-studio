/**
 * Program of a productivity order (event, OEE row), resolved from records already in the database, in this order:
 *
 * 1. `workloss_order`: the Workloss production order with the same number (not demo, program not UNASSIGNED);
 * 2. `roll_order`: the roll records of the same order, when they name one single program;
 * 3. `workloss_item`: the stock item, when every Workloss order of that item has the same program;
 * 4. `roll_item`: the stock item, when every roll record of that item names the same program.
 *
 * An order or item that points to more than one program is never guessed: it stays unlinked. Nothing is stored; the
 * link follows the data each time it is read, so a new import or a corrected Workloss program shows at once.
 */
export const PROGRAM_SOURCES = ['workloss_order', 'roll_order', 'workloss_item', 'roll_item'] as const;
export type ProgramSource = (typeof PROGRAM_SOURCES)[number];

export const PROGRAM_SOURCE_LABEL: Record<ProgramSource, string> = {
  workloss_order: 'Workloss order',
  roll_order: 'Roll records of the order',
  workloss_item: 'Stock item (Workloss orders)',
  roll_item: 'Stock item (roll records)',
};

/** LEFT JOINs (aliases lpo, lpp, lro, lwi, lri) and the two output columns, `program` and `program_source`. */
export function programLink(order: string, item: string): { joins: string; select: string; program: string } {
  const program = 'COALESCE(lpp.code, lro.program, lwi.program, lri.program)';
  return {
    joins: `
      LEFT JOIN production_orders lpo ON lpo.order_number = ${order} AND lpo.is_demo = 0
      LEFT JOIN programs lpp ON lpp.id = lpo.program_id AND upper(lpp.code) <> 'UNASSIGNED'
      LEFT JOIN (
        SELECT order_num AS k, MIN(program) AS program FROM prod_v_rolls
        WHERE trim(COALESCE(program, '')) <> '' GROUP BY order_num HAVING COUNT(DISTINCT program) = 1
      ) lro ON lro.k = ${order}
      LEFT JOIN (
        SELECT o.stock_item AS k, MIN(p.code) AS program FROM production_orders o JOIN programs p ON p.id = o.program_id
        WHERE o.is_demo = 0 AND upper(p.code) <> 'UNASSIGNED' AND trim(COALESCE(o.stock_item, '')) <> ''
        GROUP BY o.stock_item HAVING COUNT(DISTINCT p.code) = 1
      ) lwi ON lwi.k = ${item}
      LEFT JOIN (
        SELECT stock_item AS k, MIN(program) AS program FROM prod_v_rolls
        WHERE trim(COALESCE(program, '')) <> '' AND trim(COALESCE(stock_item, '')) <> ''
        GROUP BY stock_item HAVING COUNT(DISTINCT program) = 1
      ) lri ON lri.k = ${item}`,
    select: `${program} AS program,
      CASE WHEN lpp.code IS NOT NULL THEN 'workloss_order' WHEN lro.program IS NOT NULL THEN 'roll_order'
           WHEN lwi.program IS NOT NULL THEN 'workloss_item' WHEN lri.program IS NOT NULL THEN 'roll_item' END AS program_source`,
    program,
  };
}
