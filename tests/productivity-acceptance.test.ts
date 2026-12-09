import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { freshDb } from './helpers/setup';
import { diskFiles } from './helpers/productivity-files';
import type { NodeAdapter } from './helpers/node-adapter';
import { importProductivity, type ImportReport } from '@/services/productivity/importer';
import { coverage, downtime, flameOee, inspectionKpis, reconcile, rollQuantities } from '@/services/productivity/kpi';
import { activeCounts, listSnapshots } from '@/repositories/productivity.repo';

/**
 * Acceptance baseline of Productivity_Data_Engine_Spec_v1, section 6, reproduced from the active CSVs.
 * Runs only with the real folder: WMS_PRODUCTIVITY_ROOT="C:/Users/lmorales/Documents/Workloss/Productivity Reports".
 * The plant files never go into the repository.
 */
const ROOT = process.env.WMS_PRODUCTIVITY_ROOT;
const run = ROOT && existsSync(ROOT) ? describe : describe.skip;
const M = ['2026-09', '2026-10', '2026-11'] as const;

run('Productivity acceptance fixtures (real Productivity Reports folder)', () => {
  let db: NodeAdapter;
  let first: ImportReport;
  beforeAll(async () => {
    db = await freshDb();
    first = await importProductivity(db, diskFiles(ROOT!));
  }, 300_000);

  it('activates 15 snapshots and 80,091 detail records; rejects the November OEE file with December rows', async () => {
    const outcomes = first.results.map((r) => `${r.folder.split('/').pop()}:${r.outcome}`);
    expect(first.results.filter((r) => r.outcome === 'activated')).toHaveLength(15);
    expect(outcomes).toContain('20261208_110849_9175a6b2:rejected');
    expect(outcomes).toContain('20261208_112953_6414ef21:activated');
    const rejected = first.results.find((r) => r.folder.endsWith('9175a6b2'))!;
    expect(rejected.message).toContain('RunDate outside the requested period: 128 rows');
    const counts = await activeCounts(db);
    const by = (s: string) => M.map((m) => counts.find((c) => c.source === s && c.period_key === m)?.rows ?? 0);
    expect(by('oee')).toEqual([529, 590, 439]);
    expect(by('events')).toEqual([10935, 12406, 9893]);
    expect(by('inspection')).toEqual([1181, 1308, 1051]);
    expect(by('rolls')).toEqual([13561, 14083, 11533]);
    expect(by('setup')).toEqual([900, 947, 735]);
    expect(counts.reduce((a, c) => a + Number(c.rows), 0)).toBe(80091);
    // The total rows of the setup files stay in the raw audit, out of the facts.
    const raw = await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM prod_raw_rows r JOIN prod_snapshots s ON s.id = r.snapshot_id AND s.status = 'active' WHERE s.source = 'setup' AND r.is_detail = 0");
    expect(Number(raw[0]!.n)).toBe(3);
    // Quarantine, Diagnostics and rejection notes are never candidates.
    expect(first.results.some((r) => /quarantine|diagnostics/i.test(r.folder))).toBe(false);
    expect(first.ignored.filter((i) => i.path.startsWith('Quarantine/')).length).toBe(6);
  });

  it('is a no-op on a second import: same active counts, nothing new', async () => {
    const before = (await listSnapshots(db)).length;
    const again = await importProductivity(db, diskFiles(ROOT!));
    expect(again.results.every((r) => r.outcome === 'unchanged')).toBe(true);
    expect((await listSnapshots(db)).length).toBe(before);
    expect((await activeCounts(db)).reduce((a, c) => a + Number(c.rows), 0)).toBe(80091);
  });

  it('reproduces the Flame OEE table within ±0.01 percentage points', async () => {
    const fixtures: [string | null, string | null, number, number, number, number][] = [
      ['2026-09', 'SLF01', 60.21, 66.59, 98.24, 39.39], ['2026-09', 'SLF02', 51.69, 67.26, 97.96, 34.06], ['2026-09', null, 55.89, 66.91, 98.10, 36.68],
      ['2026-10', 'SLF01', 61.39, 68.38, 97.80, 41.06], ['2026-10', 'SLF02', 49.35, 66.35, 98.45, 32.24], ['2026-10', null, 54.82, 67.39, 98.14, 36.26],
      ['2026-11', 'SLF01', 62.89, 64.08, 98.96, 39.89], ['2026-11', 'SLF02', 42.05, 58.55, 97.20, 23.93], ['2026-11', null, 50.51, 61.35, 98.04, 30.38],
      [null, 'SLF01', 61.40, 66.48, 98.30, 40.12], [null, 'SLF02', 47.51, 64.24, 97.91, 29.89], [null, null, 53.78, 65.39, 98.10, 34.50],
    ];
    for (const [period, machine, a, p, q, o] of fixtures) {
      const [k] = await flameOee(db, { ...(period ? { periodKeys: [period] } : {}), ...(machine ? { machines: [machine] } : {}) });
      const pct = (x: { value: number | null }) => x.value! * 100;
      expect(Math.abs(pct(k!.availability) - a), `${period} ${machine} A`).toBeLessThanOrEqual(0.01);
      expect(Math.abs(pct(k!.performance) - p), `${period} ${machine} P`).toBeLessThanOrEqual(0.01);
      expect(Math.abs(pct(k!.quality) - q), `${period} ${machine} Q`).toBeLessThanOrEqual(0.01);
      expect(Math.abs(pct(k!.oee) - o), `${period} ${machine} OEE`).toBeLessThanOrEqual(0.01);
    }
    const [all] = await flameOee(db, {});
    expect(all!.components.R).toBeCloseTo(1358.24096333, 6);
    expect(all!.components.D).toBeCloseTo(1553.12013, 6);
    expect(all!.components.B).toBeCloseTo(385.86368, 6);
    expect(all!.components.Q).toBeCloseTo(2226919.608, 4);
    expect(all!.components.S).toBeCloseTo(888.189987, 6);
    expect(all!.components.F).toBeCloseTo(2184527.1348, 4);
    // The global figure comes from global sums, not from an average of the two machines.
    const machines = await flameOee(db, {}, 'machine');
    const avg = (machines[0]!.oee.value! + machines[1]!.oee.value!) / 2;
    expect(Math.abs(all!.oee.value! - avg)).toBeGreaterThan(0.001);
  });

  it('counts missing components and over-100% rows per month without correcting them', async () => {
    const months = await flameOee(db, {}, 'period');
    expect(months.map((m) => [m.missing.Q, m.missing.S, m.missing.F])).toEqual([[43, 43, 43], [26, 26, 26], [27, 27, 27]]);
    expect(months.map((m) => m.flags.performanceOver100)).toEqual([51, 51, 34]);
    expect(months.map((m) => m.flags.oeeOver100)).toEqual([23, 27, 10]);
    expect(months.map((m) => m.flags.qualityOver100)).toEqual([0, 2, 0]);
    expect(months.reduce((a, m) => a + m.flags.nonpositiveRunHours, 0)).toBe(5);
  });

  it('matches the event log: run hours, cleaning, long events, and down/break hours of the OEE export', async () => {
    const d = await downtime(db, { machines: ['SLF01', 'SLF02'] });
    const get = (m: string, p: string) => d.find((x) => x.machine === m && x.periodKey === p)!;
    const run = M.map((p) => [get('SLF01', p).runningHours, get('SLF02', p).runningHours]);
    [[246.778, 218.404], [245.150, 236.551], [207.854, 186.235]].forEach(([a, b], i) => {
      expect(run[i]![0]).toBeCloseTo(a!, 3);
      expect(run[i]![1]).toBeCloseTo(b!, 3);
    });
    const cleaning = M.map((p) => get('SLF02', p).byReason.find((r) => r.reason === 'Cleaning')!.hours);
    [69.6384, 110.6546, 187.3302].forEach((h, i) => expect(cleaning[i]).toBeCloseTo(h, 4));
    const plant = await downtime(db, {});
    expect(M.map((p) => plant.filter((x) => x.periodKey === p).reduce((a, x) => a + x.eventsOver24h, 0))).toEqual([76, 82, 72]);
    const negative = await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM prod_v_events WHERE elapsed_hours < 0');
    expect(Number(negative[0]!.n)).toBe(0);
    const rec = await reconcile(db, {});
    for (const m of rec.monthly) {
      expect(Math.abs((m.oeeDown ?? 0) - m.eventsDown), `${m.machine} ${m.periodKey} down`).toBeLessThan(0.001);
      expect(Math.abs((m.oeeBreak ?? 0) - m.eventsBreak), `${m.machine} ${m.periodKey} break`).toBeLessThan(0.001);
    }
  });

  it('raises exactly one run-hours alert: SLF02 order 1200059150 on 2026-11-26, +17.268333 h', async () => {
    const rec = await reconcile(db, {});
    expect(rec.discrepancies).toHaveLength(1);
    const [x] = rec.discrepancies;
    expect(x).toMatchObject({ machine: 'SLF02', orderNum: '1200059150', date: '2026-11-26', kind: 'difference' });
    expect(x!.oeeRunHours).toBeCloseTo(18.792493, 5);
    expect(x!.eventsRunHours).toBeCloseTo(1.52416, 5);
    expect(x!.difference).toBeCloseTo(17.268333, 5);
    expect(rec.matched).toBe(rec.keys - 1);
  });

  it('reproduces the inspection figures (SLI01–SLI08 only) with the signed variance', async () => {
    const k = await inspectionKpis(db, {});
    expect(k.map((x) => x.rows)).toEqual([1181, 1302, 1042]);
    const close = (vals: (number | null)[], exp: number[], digits = 3) => vals.forEach((v, i) => expect(v!).toBeCloseTo(exp[i]!, digits));
    close(k.map((x) => x.staffedHours), [5247.222, 5541.901, 4271.123]);
    close(k.map((x) => x.webMovingHours), [429.325, 419.909, 327.254]);
    close(k.map((x) => x.tasksAtStandardHours), [3854.488, 3664.569, 3040.908]);
    close(k.map((x) => x.loggedDowntimeHours), [534.356, 711.517, 394.579]);
    close(k.map((x) => x.varianceHours), [-429.051, -745.906, -508.382]);
    close(k.map((x) => x.standardTimeRatio.value! * 100), [81.64, 73.70, 78.86], 2);
    close(k.map((x) => x.actualQuantity), [950052.732, 927590.012, 729207.743]);
    expect(k.map((x) => x.missingActualQuantity)).toEqual([109, 119, 63]);
    expect(k.map((x) => x.finRolls)).toEqual([14706, 13515, 10590]);
    const flags = await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM prod_anomalies a JOIN prod_snapshots s ON s.id = a.snapshot_id AND s.status = 'active' WHERE a.code IN ('inspection_staffed_identity','inspection_tasks_sum','inspection_web_moving')");
    expect(Number(flags[0]!.n)).toBe(0);
  });

  it('keeps roll quantities per unit of measure and never sums yards with metres', async () => {
    const { byUom, flame } = await rollQuantities(db, {});
    const rows = (p: string) => byUom.filter((r) => r.period_key === p).reduce((a, r) => a + Number(r.rows), 0);
    expect(M.map(rows)).toEqual([11756, 11943, 9877]);
    const yd = (p: string) => byUom.find((r) => r.period_key === p && r.uom === 'YD')!;
    [747504.44479, 798377.6384, 677125.41836].forEach((v, i) => expect(Number(yd(M[i]!).net)).toBeCloseTo(v, 4));
    expect(M.map((p) => Number(yd(p).missing_conversion))).toEqual([12, 9, 11]);
    const mt = (p: string) => byUom.find((r) => r.period_key === p && r.uom === 'MT');
    expect(Number(mt('2026-09')!.net)).toBeCloseTo(1292.225, 3);
    expect(Number(mt('2026-10')!.net)).toBeCloseTo(297.2, 3);
    expect(mt('2026-11')).toBeUndefined();
    expect(byUom.every((r) => Number(r.distinct_rolls) === Number(r.rows))).toBe(true);
    expect(flame.map((f) => [Number(f.zero_net), Number(f.rows)])).toEqual([[1166, 1342], [1279, 1450], [950, 1192]]);
  });

  it('reproduces the order/item coverage and the setup document facts', async () => {
    const { keys, setup } = await coverage(db, {});
    expect(keys.map((k) => [k.keys, k.events, k.inspection, k.rolls, k.setup].map(Number))).toEqual([
      [469, 469, 424, 462, 464], [547, 547, 494, 544, 544], [405, 405, 348, 395, 399],
    ]);
    expect(setup.reduce((a, s) => a + Number(s.blank_document), 0)).toBe(118);
    expect(setup.reduce((a, s) => a + Number(s.negative_qty), 0)).toBe(34);
    expect(setup.map((s) => Number(s.repeated_order_item_qty))).toEqual([362, 375, 277]);
  });

  it('does not multiply totals when filtering by setup document or program', async () => {
    // Orders with several setup documents: a filter on any of them keeps each OEE row once.
    const multi = await db.select<{ setup_doc_norm: string }>(`
      SELECT b.setup_doc_norm FROM prod_v_bridge_order_setup b
      JOIN (SELECT order_num, stock_item, period_key FROM prod_v_bridge_order_setup GROUP BY 1, 2, 3 HAVING COUNT(*) > 1) m
        ON m.order_num = b.order_num AND m.stock_item = b.stock_item AND m.period_key = b.period_key`);
    const docs = [...new Set(multi.map((r) => r.setup_doc_norm))];
    expect(docs.length).toBeGreaterThan(1);
    const [filtered] = await flameOee(db, { setupDocs: docs });
    const direct = await db.select<{ r: number; n: number }>(`
      SELECT SUM(run_hours) AS r, COUNT(*) AS n FROM prod_v_oee o WHERE machine IN ('SLF01','SLF02') AND EXISTS (
        SELECT 1 FROM (SELECT DISTINCT order_num, stock_item, period_key FROM prod_v_bridge_order_setup WHERE setup_doc_norm IN (${docs.map(() => '?').join(',')})) k
        WHERE k.order_num = o.order_num AND k.stock_item = o.stock_item AND k.period_key = o.period_key)`, docs);
    expect(filtered!.rows).toBe(Number(direct[0]!.n));
    expect(filtered!.components.R).toBeCloseTo(Number(direct[0]!.r), 9);
    const [all] = await flameOee(db, {});
    expect(filtered!.rows).toBeLessThanOrEqual(all!.rows);
    // Program filter through the roll records: never more rows than the unfiltered OEE.
    const programs = await db.select<{ program: string }>("SELECT DISTINCT program FROM prod_v_rolls WHERE program IS NOT NULL LIMIT 5");
    const [byProgram] = await flameOee(db, { programs: programs.map((p) => p.program) });
    expect(byProgram!.rows).toBeLessThanOrEqual(all!.rows);
  });

  it('filters by machine, date, order and item consistently', async () => {
    const [sep] = await flameOee(db, { from: '2026-09-01', to: '2026-09-30' });
    const [sepKey] = await flameOee(db, { periodKeys: ['2026-09'] });
    expect(sep!.rows).toBe(sepKey!.rows);
    const one = await db.select<{ order_num: string; stock_item: string }>("SELECT order_num, stock_item FROM prod_v_oee WHERE machine = 'SLF01' LIMIT 1");
    const [byOrder] = await flameOee(db, { orders: [one[0]!.order_num], items: [one[0]!.stock_item] });
    expect(byOrder!.rows).toBeGreaterThan(0);
    const [slf01] = await flameOee(db, { machines: ['SLF01'] });
    const [slf02] = await flameOee(db, { machines: ['SLF02'] });
    const [both] = await flameOee(db, {});
    expect(slf01!.rows + slf02!.rows).toBe(both!.rows);
  });
});
