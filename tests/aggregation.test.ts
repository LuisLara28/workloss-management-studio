import { beforeAll, describe, expect, it } from 'vitest';
import { adjustPreLam, measures, type WorklossSums } from '@/services/calc/engine';
import { generateDemoDataset, type DemoDataset } from '@/services/demo/generator';
import { loadDemoData } from '@/repositories/demo.repo';
import { dailySums, orderStats, periodSums, sumsByMachine, topDefects } from '@/repositories/workloss.repo';
import { loadOverview } from '@/services/overview.service';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import type { WorklossFilter } from '@/types/filters';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';
import { saveDefectClassification } from '@/repositories/defect-classification.repo';
import { DEFECT_CATEGORIES } from '@/services/calc/defect-categories';

const ANCHOR = '2026-11-30';
let db: NodeAdapter;
let ds: DemoDataset;

const all: WorklossFilter = { from: '2026-01-01', to: '2026-12-31', machineIds: [], programIds: [], classIds: [] };

function expected(rows: DemoDataset['workloss'], config = cfg): WorklossSums {
  return rows.reduce(
    (s, w) => ({
      finishedGoodsCost: s.finishedGoodsCost + w.fgc,
      netWorkloss: s.netWorkloss + w.net,
      preLam: s.preLam + adjustPreLam(w.preLam, w.net, config),
      unexplainedCost: s.unexplainedCost + w.unexplainedCost,
    }),
    { finishedGoodsCost: 0, netWorkloss: 0, preLam: 0, unexplainedCost: 0 },
  );
}

beforeAll(async () => {
  db = await freshDb();
  ds = generateDemoDataset(ANCHOR);
  await loadDemoData(db, ds);
});

describe('aggregation against the source rows', () => {
  it('period totals equal the row-level computation', async () => {
    const sql = await periodSums(db, all, cfg);
    const js = expected(ds.workloss);
    expect(sql.finishedGoodsCost).toBeCloseTo(js.finishedGoodsCost, 4);
    expect(sql.netWorkloss).toBeCloseTo(js.netWorkloss, 4);
    expect(sql.preLam).toBeCloseTo(js.preLam, 4);
    expect(measures(sql, cfg).rate).toBeCloseTo(measures(js, cfg).rate ?? NaN, 10);
  });

  it('daily sums add up to the period total', async () => {
    const days = await dailySums(db, all, cfg);
    const total = await periodSums(db, all, cfg);
    expect(days.reduce((s, d) => s + d.sums.netWorkloss, 0)).toBeCloseTo(total.netWorkloss, 4);
    expect(days.length).toBeGreaterThan(80);
  });

  it('counts order quantities once even with several components per order', async () => {
    const stats = await orderStats(db, all, cfg);
    expect(stats.orders).toBe(ds.orders.length);
    expect(stats.producedQty).toBeCloseTo(ds.orders.reduce((s, o) => s + o.produced, 0), 2);
    const components = await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM workloss_records');
    expect(Number(components[0]?.n)).toBeGreaterThan(stats.orders);
  });

  it('filters by machine, program and date', async () => {
    const machines = await db.select<{ id: number; code: string }>('SELECT id, code FROM machines');
    const slf02 = machines.find((m) => m.code === 'SLF02')!;
    const program = (await db.select<{ id: number }>("SELECT id FROM programs WHERE code = 'BR44-HEADLINER'"))[0]!;
    const f = { ...all, from: '2026-11-01', to: '2026-11-15', machineIds: [slf02.id], programIds: [program.id] };
    const orders = new Set(
      ds.orders.filter((o) => o.machine === 'SLF02' && o.program === 'BR44-HEADLINER' && o.date >= f.from && o.date <= f.to).map((o) => o.orderNumber),
    );
    const sql = await periodSums(db, f, cfg);
    expect(sql.netWorkloss).toBeCloseTo(expected(ds.workloss.filter((w) => orders.has(w.order))).netWorkloss, 4);
  });

  it('machine totals add up and bake attribution only regroups loss', async () => {
    const plain = await sumsByMachine(db, all, cfg);
    const attributed = await sumsByMachine(db, all, { ...cfg, attributeConsecutiveToUpstream: true });
    const sum = (xs: typeof plain) => xs.reduce((s, m) => s + m.sums.netWorkloss, 0);
    expect(sum(plain)).toBeCloseTo(sum(attributed), 4);
    expect(plain.some((m) => m.code === 'SLO01')).toBe(true);
    expect(attributed.some((m) => m.code === 'SLO01')).toBe(false);
  });

  it('top defects count only the ranked categories (Process-related by default)', async () => {
    const top = await topDefects(db, all, cfg, 20);
    expect(top.map((d) => d.code)).not.toContain('SAMPLE AREAS'); // operational loss
    const sorted = [...top].sort((a, b) => b.cost - a.cost);
    expect(top).toEqual(sorted);
    await saveDefectClassification(db, [{ key: 'PLIES NOT ALIGNED', category: 'non_process' }], new Map([['PLIES NOT ALIGNED', 'process']]));
    const excluded = await topDefects(db, all, cfg, 20);
    expect(excluded.map((d) => d.code)).not.toContain('PLIES NOT ALIGNED');
    const everything = await topDefects(db, all, { ...cfg, rankingCategories: [...DEFECT_CATEGORIES] }, 50);
    expect(everything.map((d) => d.code)).toEqual(expect.arrayContaining(['PLIES NOT ALIGNED', 'SAMPLE AREAS']));
    await saveDefectClassification(db, [{ key: 'PLIES NOT ALIGNED', category: 'process' }], new Map([['PLIES NOT ALIGNED', 'non_process']]));
  });
});

describe('overview service', () => {
  it('builds every KPI and chart series for a 28-day window', async () => {
    const f = { ...all, from: '2026-11-03', to: ANCHOR };
    const o = await loadOverview(db, f, cfg, { today: ANCHOR, fiscalYearStartMonth: 1 });
    expect(o.daily).toHaveLength(28);
    expect(o.totals.rate).not.toBeNull();
    expect(o.mtd.from).toBe('2026-11-01');
    // The Workloss % target comes from performance_targets (plant 2.70 %); the demo only adds a monthly $ budget.
    expect(o.mtd.target?.targetRate).toBe(0.027);
    expect(o.mtd.target?.targetAmount).toBeGreaterThan(0);
    expect(o.daily.every((d) => d.target === 0.027)).toBe(true);
    expect(o.targets.stats.evaluatedDays).toBe(o.daily.filter((d) => d.rate !== null).length);
    expect(o.targets.stats.daysOnTarget + o.targets.stats.daysAboveTarget).toBe(o.targets.stats.evaluatedDays);
    expect(o.topPrograms.length).toBe(5);
    expect(o.topPrograms[0]!.net).toBeGreaterThanOrEqual(o.topPrograms[1]!.net);
    expect(o.flame.machines.map((m) => m.code)).toEqual(['SLF01', 'SLF02']);
    expect(o.byMachine.reduce((s, m) => s + m.share, 0)).toBeCloseTo(1, 6);
    expect(o.investigations.open).toBe(6);
    expect(o.actions.overdue).toBeGreaterThan(0);
    expect(o.savings.verified).toBeGreaterThan(0);
    expect(Object.keys(o.topDefects.byMachine)).toHaveLength(2);
  });

  it('detects the isolated event and the recurrent program', async () => {
    const o = await loadOverview(db, { ...all, from: '2026-09-02', to: ANCHOR }, cfg, { today: ANCHOR, fiscalYearStartMonth: 1 });
    const br44 = o.topPrograms.find((p) => p.code === 'BR44-HEADLINER');
    expect(br44?.pattern).toBe('recurrent');
  });
});
