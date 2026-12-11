import { beforeAll, describe, expect, it } from 'vitest';
import {
  compareBreakdown,
  compareSummary,
  detectDimension,
  parseBreakdown,
  recomputeOfficialRate,
  type ApplicationValues,
  type CoverageFacts,
  type OfficialValues,
} from '@/services/reconciliation/cognos-summary';
import {
  applicationBreakdown,
  applicationTotals,
  deleteCognosSummary,
  listCognosSummaries,
  periodCoverage,
  saveCognosSummary,
} from '@/repositories/cognos-summary.repo';
import { measures } from '@/services/calc/engine';
import { periodSums } from '@/repositories/workloss.repo';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';

const fmt = { money: (n: number) => n.toFixed(2), pct: (n: number) => `${(n * 100).toFixed(2)}%`, date: (d: string) => d };
const formula = { rateBase: 'fgc_minus_prelam', preLamAdjustment: 'subtract_net_workloss' } as const;

const app: ApplicationValues = {
  finishedGoodsCost: 100_000,
  prelamRaw: 12_000,
  prelamAdjusted: 10_000,
  netWorkloss: 2_000,
  unexplainedCost: 300,
  workloss: 2_000 / 90_000,
  orders: 40,
};
const none: OfficialValues = { finishedGoodsCost: null, prelam: null, prelamKind: 'adjusted', netWorkloss: null, unexplainedCost: null, workloss: null, orders: null };
const cov: CoverageFacts = {
  periodFrom: '2026-12-01',
  periodTo: '2026-12-10',
  reportDate: '2026-12-11',
  firstDay: '2026-12-01',
  lastDay: '2026-12-10',
  daysWithData: 10,
  daysInPeriod: 10,
  newestSnapshot: '2026-12-11',
  lastImport: '2026-12-11T08:00:00Z',
  confirmedMissing: { orders: 0, finishedGoodsCost: 0, netWorkloss: 0 },
  newerThanReport: { orders: 0, finishedGoodsCost: 0, netWorkloss: 0 },
  olderThanReport: { orders: 0, finishedGoodsCost: 0, netWorkloss: 0 },
};

describe('official summary comparison', () => {
  it('reports a match within the rounding tolerance and leaves blank measures out', () => {
    const r = compareSummary({ ...none, finishedGoodsCost: 100_000.4, netWorkloss: 1_999.6, prelam: 10_000, workloss: 0.0222 }, app, cov, formula, fmt);
    expect(r.verdict).toBe('match');
    expect(r.rows.find((x) => x.key === 'unexplainedCost')?.status).toBe('not-entered');
    expect(r.rows.find((x) => x.key === 'workloss')?.status).toBe('match');
    expect(r.findings).toEqual([]);
  });

  it('compares Pre-Lam with the kind the official report shows', () => {
    expect(compareSummary({ ...none, prelam: 12_000, prelamKind: 'raw' }, app, cov, formula, fmt).verdict).toBe('match');
    expect(compareSummary({ ...none, prelam: 12_000, prelamKind: 'adjusted' }, app, cov, formula, fmt).verdict).toBe('source');
  });

  it('calls a rate difference with equal amounts a calculation difference', () => {
    const official = { ...none, finishedGoodsCost: 100_000, netWorkloss: 2_000, workloss: 0.02 };
    const r = compareSummary(official, app, cov, formula, fmt);
    expect(r.verdict).toBe('calculation');
    expect(r.findings.some((f) => f.kind === 'calculation' && /Settings › Calculation/.test(f.text))).toBe(true);
  });

  it('with equal amounts, a rate that does not follow from them is one calculation finding', () => {
    const r = compareSummary({ ...none, finishedGoodsCost: 100_000, prelam: 10_000, netWorkloss: 2_000, workloss: 0.03 }, app, cov, formula, fmt);
    expect(r.officialRecomputed).toBeCloseTo(2_000 / 90_000, 12);
    expect(r.verdict).toBe('calculation');
    expect(r.findings.map((f) => f.kind)).toEqual(['calculation']);
    expect(r.findings[0]!.text).toMatch(/give 2\.22%/);
  });

  it('flags an official rate that does not follow from its own differing amounts', () => {
    const r = compareSummary({ ...none, finishedGoodsCost: 110_000, prelam: 10_000, netWorkloss: 2_000, workloss: 0.03 }, app, cov, formula, fmt);
    expect(r.findings.some((f) => f.kind === 'entry' && /2\.00%/.test(f.text))).toBe(true);
    expect(r.verdict).toBe('mixed');
  });

  it('explains an amount difference with confirmed-missing orders that Cognos still counts', () => {
    const r = compareSummary(
      { ...none, finishedGoodsCost: 101_500, netWorkloss: 2_250 },
      app,
      { ...cov, confirmedMissing: { orders: 2, finishedGoodsCost: 1_500, netWorkloss: 250 } },
      formula,
      fmt,
    );
    expect(r.verdict).toBe('source');
    const finding = r.findings.find((f) => /confirmed missing/.test(f.text));
    expect(finding?.text).toMatch(/accounts for the difference/);
  });

  it('names missing days and stale snapshots as source causes', () => {
    const r = compareSummary(
      { ...none, netWorkloss: 2_400 },
      app,
      { ...cov, lastDay: '2026-12-08', newestSnapshot: '2026-12-09', olderThanReport: { orders: 5, finishedGoodsCost: 0, netWorkloss: 0 } },
      formula,
      fmt,
    );
    const text = r.findings.map((f) => f.text).join('\n');
    expect(text).toMatch(/no production after 2026-12-08/);
    expect(text).toMatch(/5 orders were last refreshed before/);
    expect(text).toMatch(/older than the official report/);
  });

  it('recomputes the official rate only when the totals allow the same base', () => {
    expect(recomputeOfficialRate({ ...none, finishedGoodsCost: 100, netWorkloss: 2, prelam: 20, prelamKind: 'raw' }, formula)).toBeNull();
    expect(recomputeOfficialRate({ ...none, finishedGoodsCost: 100, netWorkloss: 2, prelam: 20, prelamKind: 'raw' }, { ...formula, preLamAdjustment: 'none' })).toBeCloseTo(0.025);
    expect(recomputeOfficialRate({ ...none, finishedGoodsCost: 100, netWorkloss: 2 }, { ...formula, rateBase: 'fgc' })).toBeCloseTo(0.02);
  });

  it('says so when nothing was entered', () => {
    expect(compareSummary(none, app, cov, formula, fmt).verdict).toBe('nothing-entered');
  });
});

describe('pasted breakdown', () => {
  const paste = ['Run Date\tFinished Goods Cost\tNet Workloss $', '12/1/2026\t$1,000.00\t(25.50)', '12/2/2026\t2,000\t40', 'Total\t3,000\t14.5', '12/2/2026\t500\t10', 'bad\t1\t1'].join('\n');

  it('reads Cognos rows: header names, US dates, negatives, totals skipped, repeats added', () => {
    const p = parseBreakdown(paste, 'date');
    expect(p.columns).toEqual(['finishedGoodsCost', 'netWorkloss']);
    expect(p.rows).toEqual([
      { key: '2026-12-01', finishedGoodsCost: 1000, prelam: null, netWorkloss: -25.5, unexplainedCost: null },
      { key: '2026-12-02', finishedGoodsCost: 2500, prelam: null, netWorkloss: 50, unexplainedCost: null },
    ]);
    expect(p.problems.some((x) => /more than once/.test(x))).toBe(true);
    expect(p.problems.some((x) => /"bad" is not a date/.test(x))).toBe(true);
  });

  it('compares line by line and shows keys present on one side only', () => {
    const p = parseBreakdown(paste, 'date');
    const appRows = new Map([
      ['2026-12-01', { finishedGoodsCost: 1000, prelam: 0, netWorkloss: -25.5, unexplainedCost: 0 }],
      ['2026-12-03', { finishedGoodsCost: 700, prelam: 0, netWorkloss: 7, unexplainedCost: 0 }],
    ]);
    const lines = compareBreakdown(p, appRows);
    expect(lines.map((l) => [l.key, l.presence, l.status])).toEqual([
      ['2026-12-02', 'official-only', 'difference'],
      ['2026-12-03', 'application-only', 'difference'],
      ['2026-12-01', 'both', 'match'],
    ]);
    expect(lines[0]!.values.finishedGoodsCost?.difference).toBe(-2500);
  });

  it('recognises the dimension from the first header cell', () => {
    expect(detectDimension('Machine\tNet Workloss')).toBe('machine');
    expect(detectDimension('"Program";FGC')).toBe('program');
    expect(detectDimension('Run Date,FGC')).toBe('date');
    expect(detectDimension('Key\tFGC')).toBeNull();
  });

  it('reads machine and program codes case-insensitively', () => {
    const p = parseBreakdown('Machine;Net Workloss\nslf01;10\n SLB01 ;5', 'machine');
    expect(p.rows.map((r) => r.key)).toEqual(['SLF01', 'SLB01']);
  });
});

describe('official summary storage and application figures', () => {
  let db: NodeAdapter;
  beforeAll(async () => {
    db = await freshDb();
    await db.executeBatch(`
      INSERT INTO machines (id, code, name) VALUES (1, 'SLF01', 'Flame 1'), (2, 'SLB01', 'Bake 1');
      INSERT INTO machines (id, code, name, in_analysis) VALUES (3, 'OLD', 'Not counted', 0);
      INSERT INTO programs (id, code) VALUES (1, 'TESLA'), (2, 'HONDA');
      INSERT INTO production_orders (id, order_number, program_id, machine_id, production_date, latest_report_date) VALUES
        (1, 'A1', 1, 1, '2026-12-01', '2026-12-09'),
        (2, 'A2', 2, 1, '2026-12-02', '2026-12-11'),
        (3, 'A3', 1, 2, '2026-12-02', '2026-12-11'),
        (4, 'A4', 1, 3, '2026-12-02', '2026-12-11'),
        (5, 'A5', 2, 1, '2026-12-03', '2026-12-11');
      UPDATE production_orders SET source_missing_on = '2026-12-11' WHERE id = 5;
      INSERT INTO workloss_records (production_order_id, finished_goods_cost, net_workloss, pre_lam_alloc, unexplained_cost) VALUES
        (1, 1000, 20, 100, 3), (2, 2000, 40, 0, 4), (3, 500, 10, 60, 1), (4, 9999, 99, 0, 0), (5, 800, 16, 50, 2);`);
  });

  it('migration 013 adds the history table without touching existing data', async () => {
    const cols = await db.select<{ name: string }>('PRAGMA table_info(cognos_summaries)');
    expect(cols.map((c) => c.name)).toContain('breakdown');
    const [n] = await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM production_orders');
    expect(Number(n?.n)).toBe(5);
  });

  it('uses the same scope and formula as every Workloss screen', async () => {
    const t = await applicationTotals(db, '2026-12-01', '2026-12-31', cfg);
    const sums = await periodSums(db, { from: '2026-12-01', to: '2026-12-31', machineIds: [], programIds: [], classIds: [] }, cfg);
    expect(t.finishedGoodsCost).toBe(sums.finishedGoodsCost);
    expect(t.finishedGoodsCost).toBe(3500); // the machine left out of the analysis and the confirmed-missing order are not counted
    expect(t.prelamRaw).toBe(160);
    expect(t.prelamAdjusted).toBe(sums.preLam);
    expect(t.prelamAdjusted).toBe(160 - 20 - 10);
    expect(t.workloss).toBe(measures(sums, cfg).rate);
    expect(t.orders).toBe(3);
  });

  it('describes coverage, snapshots and confirmed-missing orders of the period', async () => {
    const c = await periodCoverage(db, '2026-12-01', '2026-12-05', '2026-12-10', cfg);
    expect(c).toMatchObject({ orders: 3, daysWithData: 2, daysInPeriod: 5, firstDay: '2026-12-01', lastDay: '2026-12-02', newestSnapshot: '2026-12-11', oldestSnapshot: '2026-12-09' });
    expect(c.confirmedMissing).toEqual({ orders: 1, finishedGoodsCost: 800, netWorkloss: 16 });
    expect(c.newerThanReport?.orders).toBe(2);
    expect(c.olderThanReport?.orders).toBe(1);
  });

  it('groups the application amounts like the pasted breakdown', async () => {
    const byMachine = await applicationBreakdown(db, '2026-12-01', '2026-12-31', 'machine', 'raw', cfg);
    expect([...byMachine.keys()].sort()).toEqual(['SLB01', 'SLF01']);
    expect(byMachine.get('SLF01')?.finishedGoodsCost).toBe(3000);
    expect(byMachine.get('SLF01')?.prelam).toBe(100);
    const byProgram = await applicationBreakdown(db, '2026-12-01', '2026-12-31', 'program', 'adjusted', cfg);
    expect(byProgram.get('TESLA')?.prelam).toBe(130);
    const byDate = await applicationBreakdown(db, '2026-12-01', '2026-12-31', 'date', 'raw', cfg);
    expect(byDate.get('2026-12-02')?.netWorkloss).toBe(50);
  });

  it('keeps a history with an audit trail; removing an entry keeps it in the audit log', async () => {
    const id = await saveCognosSummary(db, {
      periodFrom: '2026-12-01', periodTo: '2026-12-10', reportDate: '2026-12-11', extractedOn: null, finishedGoodsCost: 3500.25,
      prelamAllocation: 160, prelamKind: 'raw', netWorkloss: 70, unexplainedCost: null, workloss: 0.0212345678, orders: null,
      source: 'Cognos', note: '', breakdownDimension: 'date', breakdown: [{ key: '2026-12-01', finishedGoodsCost: 1000, prelam: null, netWorkloss: 20, unexplainedCost: null }],
    });
    const [h] = await listCognosSummaries(db);
    expect(h).toMatchObject({ id, finishedGoodsCost: 3500.25, workloss: 0.0212345678, unexplainedCost: null, breakdownDimension: 'date' });
    expect(h!.breakdown).toHaveLength(1);
    await deleteCognosSummary(db, id);
    expect(await listCognosSummaries(db)).toEqual([]);
    const log = await db.select<{ operation: string; changes: string }>("SELECT operation, changes FROM audit_logs WHERE entity_type = 'cognos_summary' ORDER BY id");
    expect(log.map((l) => l.operation)).toEqual(['create', 'delete']);
    expect(JSON.parse(log[1]!.changes).finished_goods_cost).toBe(3500.25);
    const [orders] = await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM production_orders');
    expect(Number(orders?.n)).toBe(5);
  });

  it('refuses a period that ends before it starts', async () => {
    await expect(
      saveCognosSummary(db, {
        periodFrom: '2026-12-10', periodTo: '2026-12-01', reportDate: null, extractedOn: null, finishedGoodsCost: 1, prelamAllocation: null, prelamKind: 'raw',
        netWorkloss: null, unexplainedCost: null, workloss: null, orders: null, source: '', note: '', breakdownDimension: null, breakdown: null,
      }),
    ).rejects.toThrow();
  });
});

describe('report footer', () => {
  it('prints the coverage and freshness of the data behind the period', async () => {
    const { sourceNote } = await import('@/services/reports/presentation/frame');
    const text = sourceNote({ daysWithData: 9, daysInPeriod: 10, firstDay: '2026-12-01', lastDay: '2026-12-09', newestSnapshot: '2026-12-10', lastImport: '2026-12-11T07:00:00Z' });
    expect(text).toBe('Data: production on 9 of 10 days (12/01/2026 – 12/09/2026), newest Cognos export 12/10/2026, last import 12/11/2026');
    expect(sourceNote(undefined)).toBe('');
  });
});
