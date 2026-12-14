import { existsSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { NodeAdapter } from './helpers/node-adapter';
import { createAction, moveAction, patchAction } from '@/repositories/actions.repo';
import { sumsByDimension } from '@/repositories/analytics.repo';
import { loadDemoData } from '@/repositories/demo.repo';
import { createInvestigation } from '@/repositories/investigations.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { previousPeriod } from '@/repositories/program-compare.repo';
import { scopeFigures } from '@/repositories/tbp-breakdown.repo';
import { createCause, getCauseCategories, getTbp, getTbpHeader, listCauses, listWork, workCounts } from '@/repositories/tbp.repo';
import { programWeekSums } from '@/repositories/analytics.repo';
import { importProductivity } from '@/services/productivity/importer';
import { stepStatus } from '@/services/tbp/model';
import { diskFiles } from './helpers/productivity-files';
import { periodSums } from '@/repositories/workloss.repo';
import { measures } from '@/services/calc/engine';
import { completeness, draftProblemStatement, fiveWhys, investigationInsights, type InvestigationCoachInput } from '@/services/coach/investigation';
import { BASES, rateContributions, robustSpread } from '@/services/coach/model';
import { concentration, kpiChange, oeeLosses, opportunities, plantInsights } from '@/services/coach/plant';
import { generateDemoDataset } from '@/services/demo/generator';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import type { WorklossFilter } from '@/types/filters';
import { freshDb } from './helpers/setup';

const ANCHOR = '2026-11-30';
const f: WorklossFilter = { from: '2026-11-03', to: ANCHOR, machineIds: [], programIds: [], classIds: [] };
let db: NodeAdapter;
let inv: number;

beforeAll(async () => {
  db = await freshDb();
  await loadDemoData(db, generateDemoDataset(ANCHOR));
  inv = (await createInvestigation(db, { title: 'Bubbles on seats', problemDescription: 'Bubbles after lamination', programId: null, machineId: null, defectId: null, subprogramId: null, orderIds: [], financialImpact: 0, recurrence: 'unknown', detectionDate: '2026-11-20', dueDate: null, ownerName: null, priority: 'medium', sourceType: 'manual' })).id;
});

describe('coach arithmetic', () => {
  it('splits a rate change into contributions that add up exactly', () => {
    const now = [{ key: 'a', label: 'A', net: 300 }, { key: 'b', label: 'B', net: 100 }];
    const before = [{ key: 'a', label: 'A', net: 100 }, { key: 'c', label: 'C', net: 50 }];
    const parts = rateContributions(now, before, 10_000, 8_000);
    const total = 400 / 10_000 - 150 / 8_000;
    expect(parts.reduce((s, p) => s + p.contribution, 0)).toBeCloseTo(total, 12);
    expect(parts[0]!.key).toBe('a');
    expect(rateContributions(now, before, 0, 8_000)).toEqual([]);
  });
  it('uses a robust spread that ignores the outlier it is looking for', () => {
    const s = robustSpread([1, 1.1, 0.9, 1, 1.05, 0.95, 50])!;
    expect(s.median).toBe(1);
    expect(s.sigma).toBeLessThan(0.2);
    expect(robustSpread([1, 2])).toBeNull();
  });
});

describe('plant coach on the demo plant', () => {
  it('explains the KPI change with the same totals as the rest of the app, contributions adding up', async () => {
    const targets = await listTargets(db, ANCHOR);
    const i = await kpiChange({ db, cfg, filter: f, targets });
    expect(i).not.toBeNull();
    const now = measures(await periodSums(db, f, cfg), cfg);
    const before = measures(await periodSums(db, previousPeriod(f), cfg), cfg);
    // Recompute the machine split independently and check it closes on the total change.
    const seg = async (flt: typeof f) => (await sumsByDimension(db, flt, cfg, 'machine')).map((r) => ({ key: String(r.id), label: r.code, net: r.sums.netWorkloss }));
    const parts = rateContributions(await seg(f), await seg(previousPeriod(f)), now.base, before.base);
    expect(parts.reduce((s, p) => s + p.contribution, 0)).toBeCloseTo(now.rate! - before.rate!, 10);
    expect(i!.basis).toBe('calculated');
  });

  it('returns only labelled findings and never fails as a whole', async () => {
    const list = await plantInsights({ db, cfg, filter: f, targets: await listTargets(db, ANCHOR) });
    expect(list.length).toBeGreaterThan(0);
    for (const i of list) {
      expect(BASES).toContain(i.basis);
      for (const fact of i.facts) expect(BASES).toContain(fact.basis);
      // The local coach never produces AI hypotheses or verified conclusions.
      expect(['hypothesis', 'verified']).not.toContain(i.basis);
    }
  });

  it('concentration covers 80% of the positive loss with the programs it lists', async () => {
    const i = await concentration({ db, cfg, filter: f, targets: [] });
    if (!i) return;
    const n = Number(/^(\d+) of/.exec(i.title)![1]);
    const rows = (await sumsByDimension(db, f, cfg, 'program')).filter((r) => r.sums.netWorkloss > 0).sort((a, b) => b.sums.netWorkloss - a.sums.netWorkloss);
    const total = rows.reduce((s, r) => s + r.sums.netWorkloss, 0);
    const top = rows.slice(0, n).reduce((s, r) => s + r.sums.netWorkloss, 0);
    expect(top / total).toBeGreaterThanOrEqual(0.8);
    expect(rows.slice(0, n - 1).reduce((s, r) => s + r.sums.netWorkloss, 0) / total).toBeLessThan(0.8);
  });
});

describe('plant coach windows', () => {
  it('reads "above target" over exactly four Monday-to-Sunday weeks', async () => {
    // A plant target low enough that the demo programs sit above it most weeks.
    const targets = [{ id: 1, name: 'Test', targetRate: 0.001, scopeType: 'plant' as const, scopeId: null, effectiveFrom: '2026-01-01', effectiveTo: null, fiscalYear: null, comments: null }];
    let checked = 0;
    for (const to of ['2026-11-30', '2026-11-26', '2026-11-23']) {
      const o = await opportunities({ db, cfg, filter: { ...f, to }, targets });
      const from: string | undefined = o?.summary.match(/Monday to Sunday, (\d{4}-\d{2}-\d{2}) to/)?.[1];
      if (!o || !from) continue;
      checked += 1;
      expect(new Date(`${from}T00:00:00Z`).getUTCDay()).toBe(1);
      const weeks = new Set((await programWeekSums(db, { ...f, from, to }, cfg)).map((c) => c.col));
      expect(weeks.size).toBeLessThanOrEqual(4);
      expect(o.facts.filter((x) => x.label !== 'More').every((x) => /^[34] of 4 weeks above target/.test(x.value))).toBe(true);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('offers to start an investigation for each program above target, filled in but not created', async () => {
    const targets = [{ id: 1, name: 'Test', targetRate: 0.001, scopeType: 'plant' as const, scopeId: null, effectiveFrom: '2026-01-01', effectiveTo: null, fiscalYear: null, comments: null }];
    const o = await opportunities({ db, cfg, filter: { ...f, to: '2026-11-30' }, targets });
    expect(o).not.toBeNull();
    const before = (await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM investigations'))[0]!.n;
    expect(o!.starts!.length).toBeGreaterThan(0);
    expect(o!.starts!.length).toBeLessThanOrEqual(3);
    for (const st of o!.starts!) {
      expect(st.sourceType).toBe('program');
      expect(st.programId).toBeGreaterThan(0);
      expect(o!.facts.some((x) => x.label === st.label)).toBe(true);
      expect(st.period.to).toBe('2026-11-30');
    }
    expect((await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM investigations'))[0]!.n).toBe(before);
  });
});

describe('investigation coach', () => {
  const input = async (): Promise<InvestigationCoachInput> => {
    const header = (await getTbpHeader(db, inv))!;
    return { header, data: await getTbp(db, inv), causes: await listCauses(db, inv), work: await listWork(db, inv), evidence: [], categories: await getCauseCategories(db), baseline: await scopeFigures(db, f, cfg, []), today: ANCHOR };
  };

  it('counts complete steps exactly as the workspace rail does', async () => {
    const a = await createAction(db, { title: 'Walk the line with the operator', investigationId: inv, kind: 'action', tbpStep: 6 });
    await patchAction(db, a.id, { requiresValidation: false }, ANCHOR);
    await moveAction(db, a.id, 'completed', 0, ANCHOR);
    const i = await input();
    const done = stepStatus(i.data, i.causes, workCounts(i.work)).filter((x) => x.done).length;
    expect(completeness(i).title.startsWith(`${done} of 8 steps complete`)).toBe(true);
  });

  it('lists what is missing up to the next step, and only counts the later ones', async () => {
    const i = await input();
    expect(i.header.step).toBe(1);
    const c = completeness(i);
    expect(c.facts.some((x) => x.value.includes('no problem statement'))).toBe(true);
    // Step 4 is two steps away from a team on step 1: counted, not listed.
    expect(c.facts.some((x) => x.value.includes('no verified cause'))).toBe(false);
    expect(c.facts.find((x) => x.label === 'Later steps')?.value).toMatch(/^\d+ items? for when the team gets there/);
    const on4 = completeness({ ...i, header: { ...i.header, step: 4 } });
    expect(on4.facts.some((x) => x.value.includes('no verified cause'))).toBe(true);
  });

  it('flags short why-chains, unverified roots and countermeasures on unverified causes', async () => {
    const top = await createCause(db, inv, { category: 'machine', text: 'Lamination temperature drifts' });
    await createCause(db, inv, { category: 'machine', text: 'Thermocouple reads low', parentId: top, status: 'supported' });
    await createAction(db, { title: 'Replace thermocouple', investigationId: inv, kind: 'countermeasure', tbpStep: 5, causeId: top, dueDate: '2026-11-25' });
    const i = await input();
    const w = fiveWhys(i)!;
    expect(w.facts.some((x) => x.label === 'Short chain')).toBe(true);
    expect(w.facts.some((x) => x.label === 'No test planned')).toBe(true);
    const all = investigationInsights(i);
    const cm = all.find((x) => x.topic === 'countermeasures')!;
    expect(cm.facts.some((x) => x.value.includes('not verified'))).toBe(true);
    expect(completeness(i).facts.some((x) => x.value.includes('past due'))).toBe(true);
  });

  it('drafts a problem statement from the recorded scope only, for the statement field', async () => {
    const d = draftProblemStatement(await input())!;
    expect(d.draft!.field).toBe('clarify.statement');
    expect(d.draft!.text).toContain('Net Workloss');
    expect(d.draft!.text).toContain('Bubbles after lamination');
    expect(d.draft!.text.toLowerCase()).not.toContain('root cause');
  });

  it('drafts only go to text fields; nothing marks, approves or closes', async () => {
    const all = investigationInsights(await input());
    const fields = all.flatMap((i) => (i.draft ? [i.draft.field] : []));
    expect(fields.every((x) => ['clarify.statement', 'clarify.current', 'clarify.impact', 'breakdown.conclusion', 'evaluate.conclusion', 'summary'].includes(x))).toBe(true);
    // The review itself changed nothing in the database.
    const causes = await listCauses(db, inv);
    expect(causes.every((c) => c.status !== 'verified')).toBe(true);
    expect((await getTbpHeader(db, inv))!.status).not.toBe('closed');
  });
});

const ROOT = process.env.WMS_PRODUCTIVITY_ROOT;
const real = ROOT && existsSync(ROOT) ? describe : describe.skip;

real('plant coach on the real Flame export', () => {
  it('says which days the OEE figures cover when the export ends before the period', async () => {
    const rdb = await freshDb();
    await importProductivity(rdb, diskFiles(ROOT!));
    const last = (await rdb.select<{ d: string }>("SELECT MAX(run_date) AS d FROM prod_v_oee WHERE machine IN ('SLF01', 'SLF02')"))[0]!.d;
    const to = shiftDays(last, 12);
    const o = await oeeLosses({ db: rdb, cfg, filter: { from: shiftDays(last, -27), to, machineIds: [], programIds: [], classIds: [] }, targets: [] });
    expect(o?.title).toContain(`(data through ${last})`);
    expect(o?.summary).toContain(`no days after ${last}`);
    const inside = await oeeLosses({ db: rdb, cfg, filter: { from: shiftDays(last, -27), to: last, machineIds: [], programIds: [], classIds: [] }, targets: [] });
    expect(inside?.title).not.toContain('data through');
    rdb.close();
  }, 120_000);
});

function shiftDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
