/**
 * Optional timing check at the size of a real database after two months of daily imports (WMS_BENCH=1 npm test):
 * about 3,000 orders and 280,000 defect rows (1.0.0 also kept a 600-byte copy of the source row with each one).
 */
import { describe, expect, it } from 'vitest';
import { listOrders } from '@/repositories/orders.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { dataBounds } from '@/repositories/workloss.repo';
import { loadAttention } from '@/services/attention.service';
import { loadOverview } from '@/services/overview.service';
import { loadPerformance } from '@/services/performance.service';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';

describe.skipIf(!process.env.WMS_BENCH)('timing at real size', () => {
  it('answers the main screens quickly', { timeout: 600_000 }, async () => {
    const db = await freshDb();
    const pad = 'x'.repeat(560);
    db.db.exec(`
      INSERT INTO machines (id, code, name) VALUES (1, 'SLF01', 'Flame 1'), (2, 'SLF02', 'Flame 2'), (3, 'UNKNOWN', 'UNKNOWN');
      UPDATE machines SET in_analysis = 0 WHERE code = 'UNKNOWN';
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60) INSERT INTO programs (id, code) SELECT i, 'PRG-' || i FROM n;
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 80) INSERT INTO defects (id, code, name) SELECT i, 'DEF-' || i, 'DEF-' || i FROM n;
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000)
        INSERT INTO production_orders (id, order_number, program_id, machine_id, production_date, produced_qty)
        SELECT i, 'PO-' || i, 1 + i % 60, 1 + i % 3, date('2026-09-03', '+' || (i / 33) || ' days'), 1000 FROM n;
      INSERT INTO workloss_records (production_order_id, component, finished_goods_cost, net_workloss, pre_lam_alloc, unexplained_cost)
        SELECT id, 'A', 5000, 120, 0, 10 FROM production_orders;
      INSERT INTO workloss_records (production_order_id, component, finished_goods_cost, net_workloss, pre_lam_alloc, unexplained_cost)
        SELECT id, 'B', 2000, 40, 300, 5 FROM production_orders;
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 280000)
        INSERT INTO defect_records (production_order_id, defect_id, defect_date, quantity, cost, source_row_hash, raw_data)
        SELECT 1 + i % 3000, 1 + i % 80, date('2026-09-03', '+' || ((i % 3000) / 33) || ' days'), 3, 12.5, 'h' || i, json_object('pad', '${pad}') FROM n;
    `);
    const targets = await listTargets(db, '2026-12-02');
    const bounds = await dataBounds(db, { today: '2026-12-02', lagDays: 2 });
    const f = { from: '2026-11-03', to: bounds.lastDate!, machineIds: [], programIds: [], classIds: [], through: '2026-11-30' };
    const time = async (label: string, fn: () => Promise<unknown>) => {
      const t = performance.now();
      await fn();
      const ms = Math.round(performance.now() - t);
      console.log(`${label}: ${ms} ms`);
      return ms;
    };
    const results = {
      bounds: await time('bounds', () => dataBounds(db, { today: '2026-12-02', lagDays: 2 })),
      overview: await time('overview', () => loadOverview(db, f, cfg, { today: '2026-12-02', fiscalYearStartMonth: 1 })),
      performance: await time('performance', () => loadPerformance(db, f, cfg, targets, bounds.lastDate)),
      attention: await time('attention', () => loadAttention(db, f, cfg, targets, bounds.lastDate, '2026-12-02')),
      orders: await time('orders', () => listOrders(db, { ...f, limit: 100, offset: 0 }, cfg)),
      ordersByDefectCost: await time('orders by defect cost', () => listOrders(db, { ...f, limit: 100, offset: 0, sort: { id: 'defectCost', desc: true } }, cfg)),
    };
    for (const ms of Object.values(results)) expect(ms).toBeLessThan(1500);
  });
});
