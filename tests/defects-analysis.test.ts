import { beforeAll, describe, expect, it } from 'vitest';
import { loadDemoData } from '@/repositories/demo.repo';
import { topDefects, dailySums } from '@/repositories/workloss.repo';
import { defectsByGroup, defectTrend, pareto } from '@/services/analytics.service';
import { generateDemoDataset } from '@/services/demo/generator';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';

let db: NodeAdapter;
const f = { from: '2026-09-02', to: '2026-11-30', machineIds: [], programIds: [], classIds: [] };

beforeAll(async () => {
  db = await freshDb();
  await loadDemoData(db, generateDemoDataset('2026-11-30'));
});

describe('defects by group', () => {
  it('adds up to the same defect cost in every grouping', async () => {
    const total = (await topDefects(db, f, cfg, 10_000)).reduce((s, d) => s + d.cost, 0);
    expect(total).toBeGreaterThan(0);
    for (const g of ['program', 'class', 'week', 'day'] as const) {
      const rows = await defectsByGroup(db, f, cfg, g, 3);
      expect(rows.reduce((s, r) => s + r.defectCost, 0), g).toBeCloseTo(total, 4);
    }
  });

  it('ranks groups by defect cost with their largest defects, Workloss and unexplained figures', async () => {
    const rows = await defectsByGroup(db, f, cfg, 'program', 3);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1]!.defectCost).toBeGreaterThanOrEqual(rows[i]!.defectCost);
    const first = rows[0]!;
    expect(first.top.length).toBeGreaterThan(0);
    expect(first.top.length).toBeLessThanOrEqual(3);
    expect(first.top[0]!.cost).toBeGreaterThanOrEqual(first.top.at(-1)!.cost);
    const program = (await pareto(db, f, cfg, 'program')).find((p) => p.id === first.id)!;
    expect(first.net).toBeCloseTo(program.value, 6);
    expect(first.unexplained).toBeCloseTo(program.unexplained!, 6);
    expect(first.classes).toEqual(program.classes);
  });

  it('lists days newest first', async () => {
    const days = await defectsByGroup(db, f, cfg, 'day', 1);
    expect(days.map((d) => d.key)).toEqual([...days.map((d) => d.key)].sort().reverse());
  });
});

describe('defect trend', () => {
  it('uses production weeks for long periods and keeps every defect dollar in a line or in other', async () => {
    const t = await defectTrend(db, f, cfg, 5);
    expect(t.grain).toBe('week');
    expect(t.series.length).toBe(5);
    const drawn = t.series.reduce((s, x) => s + x.values.reduce((a, b) => a + b, 0), 0) + t.other.reduce((a, b) => a + b, 0);
    expect(drawn).toBeCloseTo(t.total, 4);
  });

  it('uses production days for 28 days and only days with production', async () => {
    const short = { ...f, from: '2026-11-03' };
    const t = await defectTrend(db, short, cfg, 5);
    expect(t.grain).toBe('day');
    expect(t.buckets).toEqual((await dailySums(db, short, cfg)).map((d) => d.key));
  });

  it('follows the program filter (trend of one program)', async () => {
    const top = (await defectsByGroup(db, f, cfg, 'program', 1))[0]!;
    const t = await defectTrend(db, { ...f, programIds: [top.id!] }, cfg, 5);
    expect(t.total).toBeCloseTo(top.defectCost, 4);
    expect(t.series[0]!.code).toBe(top.top[0]!.code);
  });
});
