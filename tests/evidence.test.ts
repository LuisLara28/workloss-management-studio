import { beforeAll, describe, expect, it } from 'vitest';
import { loadDemoData } from '@/repositories/demo.repo';
import {
  buildPayload, createEvidence, deleteEvidence, draftFor, evidenceCsv, evidenceJson, getEvidence, listEvidence, recipeOf, scopeOf, updateEvidenceMeta, verifyEvidence,
} from '@/repositories/evidence.repo';
import { createInvestigation } from '@/repositories/investigations.repo';
import { periodSums } from '@/repositories/workloss.repo';
import { generateDemoDataset } from '@/services/demo/generator';
import { canonical, seriesSummary } from '@/services/evidence/model';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import type { NodeAdapter } from './helpers/node-adapter';
import { freshDb } from './helpers/setup';

const ANCHOR = '2026-11-30';
let db: NodeAdapter;
let inv: number;
const scope = { filter: { from: '2026-09-01', to: ANCHOR, machineIds: [], programIds: [], classIds: [] }, label: 'Whole plant' };

beforeAll(async () => {
  db = await freshDb();
  await loadDemoData(db, generateDemoDataset(ANCHOR));
  inv = (await createInvestigation(db, { title: 'Evidence test', problemDescription: null, programId: null, machineId: null, defectId: null, subprogramId: null, orderIds: [], financialImpact: 0, recurrence: 'unknown', detectionDate: ANCHOR, dueDate: null, ownerName: null, priority: 'medium', sourceType: 'manual' })).id;
});

describe('evidence snapshots', () => {
  it('captures a trend with its context and the true period figures', async () => {
    const d = await draftFor(db, cfg, scope, { builder: 'trend' }, '1.12.0');
    expect(d.payload.type).toBe('chart');
    const total = (await periodSums(db, scope.filter, cfg)).netWorkloss;
    expect(seriesSummary(d.payload).find((s) => s.name === 'Net Workloss')?.value).toBeCloseTo(total, 6);
    expect(d.context).toMatchObject({ scope: 'Whole plant', appVersion: '1.12.0', recipe: { builder: 'trend' } });
    expect(d.context.schemaVersion).toBeGreaterThanOrEqual(18);
    expect((d.context.calcRules as { rateBase?: string }).rateBase).toBe(cfg.rateBase);
    expect(d.context.orders?.length).toBeGreaterThan(0);
  });

  it('never changes once stored; only its title, notes, step and investigation can', async () => {
    const [id] = await createEvidence(db, inv, [await draftFor(db, cfg, scope, { builder: 'breakdown', dimension: 'machine', metric: 'net_workloss' }, '1.12.0')], 2, 'Baseline split');
    const e = (await getEvidence(db, id!))!;
    expect(await verifyEvidence(e)).toBe(true);
    await expect(db.execute('UPDATE evidence SET payload = ? WHERE id = ?', ['{"type":"kpi","items":[]}', id!])).rejects.toThrow('cannot be changed');
    await expect(db.execute('UPDATE evidence SET period_to = ? WHERE id = ?', ['2027-01-01', id!])).rejects.toThrow('cannot be changed');
    await updateEvidenceMeta(db, id!, { title: 'Split by machine', annotation: 'SLF02 carries most of it', tbpStep: 2 });
    const after = (await getEvidence(db, id!))!;
    expect(after).toMatchObject({ title: 'Split by machine', annotation: 'SLF02 carries most of it', tbpStep: 2 });
    expect(await verifyEvidence(after)).toBe(true);
    // Altered outside the app: the hash no longer matches.
    expect(await verifyEvidence({ ...after, payload: { ...after.payload, categories: ['x'] } as typeof after.payload })).toBe(false);
  });

  it('stays the same after new data is imported, while the rebuilt view follows the data', async () => {
    const [id] = await createEvidence(db, inv, [await draftFor(db, cfg, scope, { builder: 'trend' }, '1.12.0')]);
    const e = (await getEvidence(db, id!))!;
    const recipe = recipeOf(e)!;
    const sc = scopeOf(e)!;
    expect(canonical((await buildPayload(db, cfg, sc, recipe, e.context)).payload)).toBe(canonical(e.payload));
    await db.execute("UPDATE workloss_records SET net_workloss = net_workloss + 1000 WHERE id = (SELECT MIN(wr.id) FROM workloss_records wr JOIN production_orders po ON po.id = wr.production_order_id WHERE po.production_date BETWEEN '2026-09-01' AND ?)", [ANCHOR]);
    expect(canonical((await getEvidence(db, id!))!.payload)).toBe(canonical(e.payload));
    expect(canonical((await buildPayload(db, cfg, sc, recipe, e.context)).payload)).not.toBe(canonical(e.payload));
  });

  it('lists, exports and removes snapshots', async () => {
    const list = await listEvidence(db, inv);
    expect(list.length).toBeGreaterThanOrEqual(2);
    const e = list[0]!;
    expect(JSON.parse(evidenceJson(e)).sha256).toBe(e.sha256);
    const csv = evidenceCsv(e).split('\n');
    expect(csv[0]).toContain('Net Workloss');
    expect(csv.length).toBeGreaterThan(1);
    await deleteEvidence(db, e.id);
    expect(await getEvidence(db, e.id)).toBeNull();
  });

  it('builds downtime and OEE views even without productivity data', async () => {
    for (const builder of ['downtime', 'oee'] as const) {
      const d = await draftFor(db, cfg, { ...scope, machineCode: 'SLF02' }, { builder }, '1.12.0');
      expect(d.payload.type).toBe('chart');
    }
  });
});
