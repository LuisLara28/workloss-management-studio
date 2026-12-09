/**
 * Optional check against the real master workbook. Skipped unless WMS_REAL_WORKBOOK points to it:
 *   WMS_REAL_WORKBOOK="C:/.../Workloss_Analysis - MASTER.xlsm" npm test
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { describe, expect, it } from 'vitest';
import { executeImport, type WorklossPlan } from '@/repositories/import.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { dataBounds, orderStats, periodSums } from '@/repositories/workloss.repo';
import { loadPerformance } from '@/services/performance.service';
import { buildPlan, readTable, stageFile } from '@/services/import/pipeline';
import { autoMap, DEFAULT_OPTIONS } from '@/services/import/profiles';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';

const path = process.env.WMS_REAL_WORKBOOK;

describe.skipIf(!path || !existsSync(path))('real master workbook', () => {
  it('imports _Staging_Workloss and reproduces the sheet totals', async () => {
    const db = await freshDb();
    const t0 = Date.now();
    const file = await stageFile(basename(path!), new Uint8Array(readFileSync(path!)));
    const table = readTable(file, '_Staging_Workloss');
    const t1 = Date.now();
    const mapping = autoMap('workloss_detail', table.headers);
    const plan = (await buildPlan(db, { file, table, kind: 'workloss_detail', mapping, options: DEFAULT_OPTIONS, dataSourceId: null })) as WorklossPlan;
    const t2 = Date.now();
    await executeImport(db, plan);
    const t3 = Date.now();

    // Expected: per order, only the rows of its latest ReportDate (snapshot rule).
    const latest = new Map<string, number>();
    for (const r of table.rows) {
      const po = String(r['Processing Order']);
      latest.set(po, Math.max(latest.get(po) ?? 0, Number(r.ReportDate)));
    }
    let fgc = 0;
    let net = 0;
    let rawNet = 0;
    for (const r of table.rows) {
      rawNet += Number(r['Net Workloss $'] ?? 0);
      if (Number(r.ReportDate) !== latest.get(String(r['Processing Order']))) continue;
      fgc += Number(r['Finished Goods Cost'] ?? 0);
      net += Number(r['Net Workloss $'] ?? 0);
    }
    const all = { from: '2000-01-01', to: '2100-12-31', machineIds: [], programIds: [], classIds: [] };
    const sums = await periodSums(db, all, cfg);
    const orders = await orderStats(db, all, cfg);
    console.log({
      rows: table.rows.length, errors: plan.errors.length, stats: { ...plan.stats, newPrograms: plan.stats.newPrograms.length },
      orders: orders.orders, sheetFgc: fgc, dbFgc: sums.finishedGoodsCost, sheetNetAllRows: rawNet, expectedNetLatest: net, dbNet: sums.netWorkloss,
      ms: { parse: t1 - t0, plan: t2 - t1, write: t3 - t2 },
    });
    console.log(plan.warnings);
    expect(plan.errors).toHaveLength(0);
    expect(sums.finishedGoodsCost).toBeCloseTo(fgc, 2);
    expect(sums.netWorkloss).toBeCloseTo(net, 2);
    // Order counts leave out UNKNOWN (orders without a machine, hidden in lists); their amounts are in the totals above.
    const listed = table.rows.filter((r) => String(r.Machine ?? '').trim() && String(r.Machine).trim().toUpperCase() !== 'UNKNOWN');
    expect(orders.orders).toBe(new Set(listed.map((r) => String(r['Processing Order']))).size);
    // Bake orders find the laminate order they consume (all on SLF01 in this data).
    const links = await db.select<{ n: number; machines: string }>(
      `SELECT COUNT(*) AS n, GROUP_CONCAT(DISTINCT um.code) AS machines FROM order_links l
       JOIN production_orders u ON u.id = l.upstream_order_id JOIN machines um ON um.id = u.machine_id`,
    );
    console.log('bake links', links[0]);
    expect(Number(links[0]!.n)).toBeGreaterThan(50);
    expect(links[0]!.machines).toBe('SLF01');

    // 28-Day Workloss Summary of Sep 8 – Oct 5, 2026 (Cognos PDF, picture in the workbook's Meeting_Report).
    // Sep 9 was not updated by later snapshots, so the staging data still matches the report to the dollar.
    const perf = await loadPerformance(db, { ...all, from: '2026-09-08', to: '2026-10-05' }, cfg, await listTargets(db), (await dataBounds(db)).lastDate);
    expect(perf.rows).toHaveLength(28);
    const sep9 = perf.rows.find((r) => r.date === '2026-09-09')!;
    expect(Math.round(sep9.finished)).toBe(221202);
    expect(Math.round(sep9.net)).toBe(10455);
    expect(Math.round(sep9.preLam)).toBe(30570);
    expect(Math.round(sep9.unexplained)).toBe(4317);
    expect(Math.round(sep9.allocCost)).toBe(231656); // report: $231,656
    expect(sep9.rate!.toFixed(3)).toBe('0.055'); // report: 5.5 %
    expect(sep9.unexplainedRate!.toFixed(3)).toBe('0.023'); // report: 2.3 %
    // Report rows exist only for production days; the same 22 dates have production here.
    expect(perf.rows.filter((r) => r.orders > 0).map((r) => r.date.slice(5))).toEqual([
      '09-08', '09-09', '09-10', '09-11', '09-12', '09-14', '09-15', '09-17', '09-18', '09-19', '09-21', '09-22', '09-23', '09-24', '09-25',
      '09-28', '09-29', '09-30', '10-01', '10-02', '10-03', '10-05',
    ]);
    // The staging sheet has no Gross Workloss, Order Status or To Be Reworked columns: unknown, not zero.
    expect(perf.summary.gross).toBeNull();
  }, 300_000);
});
