import { writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createAction } from '@/repositories/actions.repo';
import { loadDemoData } from '@/repositories/demo.repo';
import { createEvidence, draftFor, listEvidence } from '@/repositories/evidence.repo';
import { createInvestigation } from '@/repositories/investigations.repo';
import { createCause, getCauseCategories, getTbpHeader, listCauses, listWork, updateCause } from '@/repositories/tbp.repo';
import { composeA3, sectionColumn, sectionOrder, type A3Input } from '@/services/a3/compose';
import { generateDemoDataset } from '@/services/demo/generator';
import { printIdentity } from '@/services/reports/presentation/identity';
import { sceneToPdf } from '@/services/reports/presentation/pdf';
import type { SceneNode } from '@/services/reports/presentation/scene';
import { parseTbp } from '@/services/tbp/model';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { nodeReportFonts } from './helpers/report-fonts';
import { freshDb } from './helpers/setup';

const ANCHOR = '2026-11-30';
let input: A3Input;
const fonts = nodeReportFonts();
const texts = (nodes: readonly SceneNode[]): Extract<SceneNode, { t: 'text' }>[] => nodes.flatMap((n) => (n.t === 'text' ? [n] : n.t === 'group' ? texts(n.children) : []));

beforeAll(async () => {
  const db = await freshDb();
  await loadDemoData(db, generateDemoDataset(ANCHOR));
  const id = (await createInvestigation(db, { title: 'Bubbles on SLF02 seats', problemDescription: null, programId: null, machineId: null, defectId: null, subprogramId: null, orderIds: [], financialImpact: 18000, recurrence: 'recurrent', detectionDate: '2026-11-01', dueDate: '2027-01-31', ownerName: 'Luis', priority: 'high', sourceType: 'manual' })).id;
  const c1 = await createCause(db, id, { category: 'machine', text: 'Lamination temperature drifts at night' });
  const c2 = await createCause(db, id, { parentId: c1, category: 'machine', text: 'Thermocouple reads 8 °C low' });
  await updateCause(db, c2, { parentId: c1, category: 'machine', text: 'Thermocouple reads 8 °C low', status: 'verified', testResult: 'Calibrated probe showed an 8 °C offset', verifiedDate: '2026-11-20', isRoot: true });
  await createCause(db, id, { category: 'material', text: 'Adhesive lot change', status: 'rejected' });
  await createAction(db, { title: 'Replace thermocouple', investigationId: id, kind: 'countermeasure', causeId: c2, startDate: '2026-11-21', dueDate: '2026-11-28', ownerName: 'Ana' });
  await createAction(db, { title: '100 % inspection of night production', investigationId: id, kind: 'containment', dueDate: '2026-11-22' });
  const [ev] = await createEvidence(db, id, [await draftFor(db, cfg, { filter: { from: '2026-08-01', to: '2026-10-31', machineIds: [], programIds: [], classIds: [] }, label: 'Whole plant' }, { builder: 'trend' }, '1.12.0')], 1);
  void ev;
  const doc = parseTbp({
    clarify: { background: 'Seat headliners from SLF02 show bubbles after lamination.', current: 'Workloss 4.1 % on SLF02 seats', desired: '2.0 % or less', statement: 'Bubble defects on SLF02 seat headliners doubled Workloss to 4.1 % since September.', team: 'Luis, Ana, Carla', manager: 'Carla Ruiz', supervisor: 'Pedro Gómez' },
    breakdown: { levels: [{ dimension: 'machine', key: '2', label: 'SLF02', value: 12000, share: 0.62, rationale: 'Most of the loss and every week' }], conclusion: 'Night shift, zone 3 of the laminator' },
    target: { metric: 'Workloss %', unit: '%', baseline: 4.1, target: 2, due: '2027-01-31', justification: 'Best quarter of 2026' },
    evaluate: { beforeValue: 4.1, afterValue: 2.4, projectedSavings: 60000, observedSavings: 41000, conclusion: 'Bubbles fell sharply after the thermocouple change.' },
    standardize: { items: [{ kind: 'control_plan', text: 'Weekly thermocouple check', owner: 'Maintenance', done: true }], lessons: 'Check sensors before process changes.', nextChallenge: 'Same check on SLF01 and SLF03.' },
  });
  input = { header: (await getTbpHeader(db, id))!, doc, causes: await listCauses(db, id), categories: await getCauseCategories(db), work: await listWork(db, id), evidence: await listEvidence(db, id), today: '2026-12-11' };
});

describe('A3 storyboard', () => {
  it('assembles the story on one A3 landscape page, in the TBP order', () => {
    const { scene, overflow } = composeA3(input, printIdentity('glass'), fonts.measurer, 'executive');
    writeFileSync('/tmp/a3-exec.pdf', sceneToPdf(scene, fonts.binaries));
    expect(scene.pages).toHaveLength(1);
    expect(scene.pages[0]).toMatchObject({ width: 1191, height: 842 });
    const all = texts(scene.pages[0]!.nodes).map((t) => t.text).join('\n');
    for (const s of ['Background', 'Clarify the problem', 'Break down the problem', 'Set the target', 'Root cause analysis', 'Develop countermeasures', 'Implement countermeasures', 'Monitor results', 'Standardize', 'Problem statement', 'Gap', 'Objective', 'Night shift, zone 3', 'Replace thermocouple', 'Thermocouple reads 8 °C low', 'Root cause:', 'Problem:', 'Material', 'Meets standard', 'Deviation', 'Next challenge', 'Manager', 'Supervisor', 'Updated', 'Carla Ruiz', 'W1', 'Not yet at target']) expect(all).toContain(s);
    expect(overflow).toEqual([]);
    expect(sectionOrder(input.doc)).toEqual(['background', 'clarify', 'breakdown', 'target', 'analysis', 'countermeasures', 'plan', 'results', 'standardization']);
    expect([sectionColumn(input.doc, 'target'), sectionColumn(input.doc, 'analysis'), sectionColumn(input.doc, 'plan'), sectionColumn(input.doc, 'results')]).toEqual([1, 2, 3, 4]);
  });

  it('cuts and warns instead of shrinking when the page is full; the detailed report keeps everything', () => {
    const long = Array.from({ length: 90 }, (_, i) => `Observation ${i + 1}: line behaviour recorded during the trial.`).join('\n');
    const big = { ...input, doc: { ...input.doc, clarify: { ...input.doc.clarify, background: long } } };
    const ex = composeA3(big, printIdentity('glass'), fonts.measurer, 'executive');
    expect(ex.overflow.map((o) => o.section)).toContain('background');
    const nodes = texts(ex.scene.pages[0]!.nodes);
    expect(Math.max(...nodes.map((t) => t.y))).toBeLessThanOrEqual(842);
    expect(Math.min(...nodes.map((t) => t.size))).toBeGreaterThanOrEqual(6.6);
    const det = composeA3(big, printIdentity('glass'), fonts.measurer, 'detailed');
    expect(det.scene.pages.length).toBeGreaterThan(1);
    const detText = det.scene.pages.flatMap((p) => texts(p.nodes).map((t) => t.text)).join('\n');
    expect(detText).toContain('Observation 90:');
    for (const p of det.scene.pages) expect(Math.max(...texts(p.nodes).map((t) => t.y))).toBeLessThanOrEqual(595);
    const pdf = sceneToPdf(det.scene, fonts.binaries);
    expect(new TextDecoder('latin1').decode(pdf.slice(0, 5))).toBe('%PDF-');
    writeFileSync('/tmp/a3-detail.pdf', pdf);
  });

  it('follows the chosen order, columns and hidden sections', () => {
    const doc = { ...input.doc, a3: { ...input.doc.a3, order: ['target', 'background'], hidden: ['plan'], columns: { target: 4 as const }, grid: 4 as const } };
    expect(sectionOrder(doc).slice(0, 2)).toEqual(['target', 'background']);
    const all = texts(composeA3({ ...input, doc }, printIdentity('studio'), fonts.measurer, 'executive').scene.pages[0]!.nodes);
    expect(all.some((t) => t.text === 'Implement countermeasures')).toBe(false);
    const st = all.find((t) => t.text === 'Set the target' && t.font === 'bold')!;
    expect(st.x).toBeGreaterThan(1191 * 0.75);
  });

  it('reads storyboards saved with the earlier eleven and seven sections', () => {
    const doc = { ...input.doc, a3: { ...input.doc.a3, order: ['lessons', 'statement', 'rootCause', 'hypotheses', 'current', 'plan'], hidden: [], columns: { analysis: 1 as const } } };
    expect(sectionOrder(doc).slice(0, 4)).toEqual(['standardization', 'clarify', 'analysis', 'plan']);
    expect(sectionOrder(doc)).toHaveLength(9);
    // A column chosen on the old two-column sheet is kept in the file but not applied to the four-column one.
    expect(sectionColumn(doc, 'analysis')).toBe(2);
    expect(doc.a3.columns.analysis).toBe(1);
    const all = texts(composeA3({ ...input, doc }, printIdentity('glass'), fonts.measurer, 'executive').scene.pages[0]!.nodes).map((t) => t.text);
    expect(all).toContain('Monitor results');
  });

  it('draws the countermeasure evaluation as symbols, not words', () => {
    const cm = input.work.find((w) => w.title === 'Replace thermocouple')!;
    const doc = { ...input.doc, evaluation: { [String(cm.id)]: { safety: 'good' as const, quality: 'good' as const, productivity: 'fair' as const, cost: 'poor' as const, judgment: 'good' as const } } };
    const page = composeA3({ ...input, doc }, printIdentity('glass'), fonts.measurer, 'executive').scene.pages[0]!;
    const all = texts(page.nodes).map((t) => t.text);
    for (const s of ['Proposal', 'Safety', 'Quality', 'Prod.', 'Cost', 'Judg.', 'Not viable']) expect(all).toContain(s);
    expect(all.some((t) => t.includes('Replace thermocouple'))).toBe(true);
  });
});
