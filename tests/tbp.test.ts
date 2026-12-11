import { beforeAll, describe, expect, it } from 'vitest';
import type { NodeAdapter } from './helpers/node-adapter';
import { createAction } from '@/repositories/actions.repo';
import { loadDemoData } from '@/repositories/demo.repo';
import { createInvestigation } from '@/repositories/investigations.repo';
import { breakdown } from '@/repositories/tbp-breakdown.repo';
import {
  createCause, getCauseCategories, getTbp, getTbpHeader, listCauses, listWork, saveCauseCategories, saveTbp, setBlocked, setTbpStep, updateCause, updatePlan, whyChain, workCounts,
} from '@/repositories/tbp.repo';
import { periodSums, sumsByProgram } from '@/repositories/workloss.repo';
import { generateDemoDataset } from '@/services/demo/generator';
import { DEFAULT_CATEGORIES, EMPTY_TBP, parseTbp, remainingGap, stepStatus } from '@/services/tbp/model';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';

const ANCHOR = '2026-11-30';
let db: NodeAdapter;
let inv: number;
let other: number;
const f = { from: '2026-09-01', to: ANCHOR, machineIds: [], programIds: [], classIds: [] };
const blank = { problemDescription: null, programId: null, machineId: null, defectId: null, subprogramId: null, orderIds: [], financialImpact: 0, recurrence: 'unknown' as const, detectionDate: '2026-11-20', dueDate: null, ownerName: null, priority: 'medium', sourceType: 'manual' as const };

beforeAll(async () => {
  db = await freshDb();
  await loadDemoData(db, generateDemoDataset(ANCHOR));
  inv = (await createInvestigation(db, { ...blank, title: 'Bubbles on SLF02 seats' })).id;
  other = (await createInvestigation(db, { ...blank, title: 'Another problem' })).id;
});

describe('TBP investigations', () => {
  it('starts at step 1 and keeps the narrative as validated JSON', async () => {
    expect((await getTbpHeader(db, inv))?.step).toBe(1);
    expect(await getTbp(db, inv)).toEqual(EMPTY_TBP);
    const d = parseTbp({ clarify: { statement: 'Workloss on SLF02 doubled', current: '4.1 %', desired: '2.0 %' }, target: { baseline: 4.1, target: 2, due: '2027-02-28' } });
    await saveTbp(db, inv, d);
    const back = await getTbp(db, inv);
    expect(back.clarify.statement).toBe('Workloss on SLF02 doubled');
    expect(back.target.direction).toBe('decrease');
    expect(remainingGap(back.target, 3.5)).toBeCloseTo(1.5, 10);
    await expect(saveTbp(db, inv, { ...d, target: { ...d.target, due: 'tomorrow' } })).rejects.toThrow();
    expect(parseTbp('not an object')).toEqual(EMPTY_TBP);
  });

  it('moves between steps and marks blocked without changing the status', async () => {
    await setTbpStep(db, inv, 4);
    await setBlocked(db, inv, '  Waiting for lab results ');
    const h = await getTbpHeader(db, inv);
    expect(h).toMatchObject({ step: 4, blockedReason: 'Waiting for lab results', status: 'new' });
    await setBlocked(db, inv, '');
    expect((await getTbpHeader(db, inv))?.blockedReason).toBeNull();
    await expect(setTbpStep(db, inv, 9 as never)).rejects.toThrow();
  });

  it('never verifies a cause without a test result and a date', async () => {
    const top = await createCause(db, inv, { category: 'machine', text: 'Lamination temperature drifts' });
    await expect(createCause(db, inv, { category: 'machine', text: 'Heater', status: 'verified' })).rejects.toThrow('Not verified');
    await expect(createCause(db, inv, { text: 'Root?', isRoot: true })).rejects.toThrow('verified');
    // The database refuses it too, whatever writes it.
    await expect(db.execute("INSERT INTO investigation_causes (investigation_id, text, status) VALUES (?, 'x', 'verified')", [inv])).rejects.toThrow();
    const why2 = await createCause(db, inv, { parentId: top, category: 'machine', text: 'Thermocouple reads 8 °C low' });
    await updateCause(db, why2, { parentId: top, category: 'machine', text: 'Thermocouple reads 8 °C low', status: 'verified', testResult: 'Calibrated probe: 8 °C offset', verifiedDate: '2026-12-01', isRoot: true });
    const causes = await listCauses(db, inv);
    expect(causes.find((c) => c.id === why2)).toMatchObject({ status: 'verified', isRoot: true });
    expect(whyChain(causes, why2).map((c) => c.id)).toEqual([top, why2]);
    await expect(createCause(db, other, { parentId: top, text: 'Cross link' })).rejects.toThrow('another investigation');
  });

  it('keeps countermeasures in the action tracker with a baseline schedule', async () => {
    const causes = await listCauses(db, inv);
    const root = causes.find((c) => c.isRoot)!;
    const cm = await createAction(db, { title: 'Replace thermocouple and add weekly check', investigationId: inv, kind: 'countermeasure', tbpStep: 5, causeId: root.id, startDate: '2026-12-02', dueDate: '2026-12-10', ownerName: 'Luis' });
    await createAction(db, { title: 'Temporary 100 % inspection', investigationId: inv, kind: 'containment', tbpStep: 5, dueDate: '2026-12-03' });
    await updatePlan(db, cm.id, { impact: 5, effort: 2, cost: 350, risk: 'low' });
    const work = await listWork(db, inv);
    expect(work.map((w) => w.kind)).toEqual(['containment', 'countermeasure']);
    expect(work[1]).toMatchObject({ causeId: root.id, impact: 5, effort: 2, cost: 350, baselineStart: '2026-12-02', baselineDue: '2026-12-10', ownerName: 'Luis' });
    expect(workCounts(work)).toMatchObject({ countermeasures: 1, containment: 1, open: 2 });
    const foreign = await createCause(db, other, { text: 'Other cause' });
    await expect(updatePlan(db, cm.id, { causeId: foreign })).rejects.toThrow('another investigation');
    const steps = stepStatus(await getTbp(db, inv), causes, workCounts(work));
    expect(steps.find((s) => s.step === 4)?.done).toBe(true);
    expect(steps.find((s) => s.step === 5)?.done).toBe(true);
    expect(steps.find((s) => s.step === 6)?.done).toBe(false);
  });

  it('uses the plant categories, falling back to 6M', async () => {
    expect(await getCauseCategories(db)).toEqual(DEFAULT_CATEGORIES);
    await saveCauseCategories(db, [...DEFAULT_CATEGORIES, { key: 'management', label: 'Management', questions: [] }]);
    expect((await getCauseCategories(db)).map((c) => c.key)).toContain('management');
    await expect(saveCauseCategories(db, [{ key: 'a', label: 'A', questions: [] }, { key: 'a', label: 'B', questions: [] }])).rejects.toThrow('own key');
  });
});

describe('TBP problem breakdown', () => {
  it('splits the period total without losing or adding Workloss', async () => {
    const total = (await periodSums(db, f, cfg)).netWorkloss;
    const r = await breakdown(db, f, cfg, [], 'program', 'net_workloss', 1000);
    expect(r.bars.reduce((a, b) => a + b.value, 0) + r.others).toBeCloseTo(total, 6);
    const weeks = await breakdown(db, f, cfg, [], 'week', 'net_workloss');
    expect(weeks.bars.reduce((a, b) => a + b.value, 0)).toBeCloseTo(total, 6);
    expect(weeks.bars.map((b) => b.key)).toEqual(weeks.bars.map((b) => b.key).slice().sort());
  });

  it('narrows each level to the bar chosen above it, with the same Workloss % as everywhere else', async () => {
    const progs = await sumsByProgram(db, f, cfg);
    const top = progs.slice().sort((a, b) => b.sums.netWorkloss - a.sums.netWorkloss)[0]!;
    const level = { dimension: 'program' as const, key: String(top.programId), label: top.code, rationale: '' };
    const byMachine = await breakdown(db, f, cfg, [level], 'machine', 'net_workloss', 1000);
    expect(byMachine.bars.reduce((a, b) => a + b.value, 0)).toBeCloseTo(top.sums.netWorkloss, 6);
    const scoped = await breakdown(db, { ...f, programIds: [top.programId] }, cfg, [], 'program', 'net_workloss');
    expect(scoped.bars[0]!.rate).toBeCloseTo((await breakdown(db, f, cfg, [], 'program', 'net_workloss', 1000)).bars.find((b) => b.key === String(top.programId))!.rate!, 12);
    const defects = await breakdown(db, f, cfg, [level], 'defect', 'net_workloss');
    expect(defects.bars.length).toBeGreaterThan(0);
    const first = defects.bars[0]!;
    const narrowed = await breakdown(db, f, cfg, [level, { dimension: 'defect', key: first.key, label: first.label, rationale: '' }], 'machine', 'defect_cost', 1000);
    expect(narrowed.bars.reduce((a, b) => a + b.value, 0)).toBeGreaterThan(0);
    for (const dim of ['class', 'stock_item', 'flame_setup', 'shift', 'supervisor', 'leader', 'order'] as const) {
      const r = await breakdown(db, f, cfg, [level], dim, 'net_workloss', 1000);
      expect(r.bars.reduce((a, b) => a + b.value, 0) + r.others, dim).toBeCloseTo(top.sums.netWorkloss, 6);
    }
  });
});
