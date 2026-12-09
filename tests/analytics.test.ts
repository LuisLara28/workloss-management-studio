import { beforeAll, describe, expect, it } from 'vitest';
import { loadDemoData } from '@/repositories/demo.repo';
import { createInvestigation } from '@/repositories/investigations.repo';
import { getOrderDetail, listOrders } from '@/repositories/orders.repo';
import { periodSums } from '@/repositories/workloss.repo';
import { comparePeriods, heatmap, pareto, recurrence } from '@/services/analytics.service';
import { measures } from '@/services/calc/engine';
import { generateDemoDataset } from '@/services/demo/generator';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';

const ANCHOR = '2026-11-30';
const f = { from: '2026-09-02', to: ANCHOR, machineIds: [], programIds: [], classIds: [] };
let db: NodeAdapter;

beforeAll(async () => {
  db = await freshDb();
  await loadDemoData(db, generateDemoDataset(ANCHOR));
});

describe('production orders', () => {
  it('pages, sorts and totals the filtered orders', async () => {
    const page = await listOrders(db, { ...f, sort: { id: 'net', desc: true }, limit: 25, offset: 0 }, cfg);
    expect(page.rows).toHaveLength(25);
    expect(page.rows[0]!.m.netWorkloss).toBeGreaterThanOrEqual(page.rows[1]!.m.netWorkloss);
    const totals = measures(await periodSums(db, f, cfg), cfg);
    expect(page.totals.netWorkloss).toBeCloseTo(totals.netWorkloss, 4);
    const all = await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM production_orders');
    expect(page.total).toBe(Number(all[0]!.n));
  });

  it('sorts by rate in SQL exactly as the engine computes it', async () => {
    const page = await listOrders(db, { ...f, sort: { id: 'rate', desc: true }, limit: 200 }, cfg);
    const rates = page.rows.map((r) => r.m.rate).filter((r): r is number => r !== null);
    expect(rates).toEqual([...rates].sort((a, b) => b - a));
  });

  it('searches and filters by defect, loss and investigation link', async () => {
    const search = await listOrders(db, { ...f, search: 'BR44', limit: 500 }, cfg);
    expect(search.rows.every((r) => r.program.includes('BR44'))).toBe(true);
    const defect = (await db.select<{ id: number }>("SELECT id FROM defects WHERE code = 'DELAMINATION'"))[0]!;
    const byDefect = await listOrders(db, { ...f, defectIds: [defect.id], limit: 50 }, cfg);
    expect(byDefect.total).toBeGreaterThan(0);
    const linked = await listOrders(db, { ...f, withInvestigation: true, limit: 50 }, cfg);
    expect(linked.rows.every((r) => r.investigations > 0)).toBe(true);
    const lossy = await listOrders(db, { ...f, onlyWithLoss: true, limit: 500 }, cfg);
    expect(lossy.rows.every((r) => r.m.netWorkloss > 0)).toBe(true);
  });

  it('returns order detail with components, defects and process links', async () => {
    const bake = (await db.select<{ id: number }>("SELECT id FROM production_orders WHERE process_step = 'consecutive' LIMIT 1"))[0]!;
    const d = await getOrderDetail(db, bake.id, cfg);
    expect(d?.links.some((l) => l.direction === 'upstream')).toBe(true);
    expect(d?.components.length).toBeGreaterThan(0);
    expect(d!.components.reduce((s, c) => s + c.m.netWorkloss, 0)).toBeCloseTo(d!.order.m.netWorkloss, 6);
  });
});

describe('analytics', () => {
  it('builds a Pareto whose shares add up to 100 %', async () => {
    for (const dim of ['program', 'machine', 'class', 'subprogram', 'defect'] as const) {
      const items = await pareto(db, f, cfg, dim);
      expect(items.length).toBeGreaterThan(0);
      expect(items[items.length - 1]!.cumulative).toBeCloseTo(1, 6);
      expect(items.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1, 6);
    }
    // The unexplained cost is listed with the defects only when the Unexplained category is counted.
    expect((await pareto(db, f, cfg, 'defect')).some((d) => d.code === 'UNEXPLAINED')).toBe(false);
    const withUnexplained = { ...cfg, rankingCategories: ['process', 'unexplained'] as ('process' | 'unexplained')[] };
    expect((await pareto(db, f, withUnexplained, 'defect')).some((d) => d.code === 'UNEXPLAINED')).toBe(true);
    expect((await pareto(db, f, withUnexplained, 'defect', false)).some((d) => d.code === 'UNEXPLAINED')).toBe(false);
  });

  it('compares a window with the previous one of the same length', async () => {
    const c = await comparePeriods(db, f, cfg, ANCHOR, 28);
    expect(c.current.from).toBe('2026-11-03');
    expect(c.previous.to).toBe('2026-11-02');
    expect(c.series).toHaveLength(28);
    const direct = measures(await periodSums(db, { ...f, from: c.current.from, to: c.current.to }, cfg), cfg);
    expect(c.current.m.netWorkloss).toBeCloseTo(direct.netWorkloss, 6);
    expect(c.movers.length).toBeGreaterThan(0);
  });

  it('builds heatmaps for machine × day and program × week', async () => {
    const h = await heatmap(db, { ...f, from: '2026-11-01' }, cfg, 'machine_day');
    expect(h.cols).toHaveLength(30);
    expect(h.rows.map((r) => r.label)).toEqual(['SLF01', 'SLF02', 'SLO01']);
    const p = await heatmap(db, f, cfg, 'program_week', 5);
    expect(p.rows).toHaveLength(5);
  });

  it('separates recurrent loss from the isolated high-impact event', async () => {
    const r = await recurrence(db, f, cfg);
    expect(r.programs.find((p) => p.code === 'BR44-HEADLINER')?.pattern).toBe('recurrent');
    const gt58 = r.programs.find((p) => p.code === 'GT58-SUNVISOR')!;
    expect(gt58.concentration).toBeGreaterThan(0.25);
    expect(r.topOrders[0]!.program).toBe('GT58-SUNVISOR');
    expect(r.topDecileShare).toBeGreaterThan(0.1);
  });
});

describe('start investigation', () => {
  it('creates an investigation with a fresh code, linked orders and an audit entry', async () => {
    const orders = await listOrders(db, { ...f, search: 'GT58', sort: { id: 'net', desc: true }, limit: 3 }, cfg);
    const prog = orders.rows[0]!.programId;
    const created = await createInvestigation(db, {
      title: 'Delamination spike on GT58',
      problemDescription: null,
      programId: prog,
      machineId: null,
      defectId: null,
      subprogramId: null,
      orderIds: orders.rows.map((o) => o.id),
      financialImpact: 1234.5,
      recurrence: 'isolated',
      detectionDate: ANCHOR,
      dueDate: null,
      ownerName: 'New Owner',
      priority: 'high',
      sourceType: 'program',
    });
    expect(created.code).toBe('INV-0009');
    expect(await db.select('SELECT COUNT(*) AS n FROM investigation_orders WHERE investigation_id = ?', [created.id])).toEqual([{ n: 3 }]);
    expect(await db.select("SELECT COUNT(*) AS n FROM owners WHERE name = 'New Owner'")).toEqual([{ n: 1 }]);
    expect(await db.select("SELECT COUNT(*) AS n FROM audit_logs WHERE entity_type = 'investigation' AND entity_id = ?", [created.id])).toEqual([{ n: 1 }]);
    await expect(createInvestigation(db, { ...{ title: 'x' } } as never)).rejects.toThrow();
  });
});
