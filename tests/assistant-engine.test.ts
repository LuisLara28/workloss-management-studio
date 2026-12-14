import { beforeAll, describe, expect, it } from 'vitest';
import type { NodeAdapter } from './helpers/node-adapter';
import { createAction, moveAction, patchAction } from '@/repositories/actions.repo';
import { loadDemoData } from '@/repositories/demo.repo';
import { createInvestigation } from '@/repositories/investigations.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { dataBounds } from '@/repositories/workloss.repo';
import { setTbpStep } from '@/repositories/tbp.repo';
import { generateDemoDataset } from '@/services/demo/generator';
import { actionReview, fingerprint, runRules, RULES, type EngineInput } from '@/services/assistant/rules';
import { nextNote, syncNotes, unreadCount, type NoteRecord } from '@/services/assistant/notes';
import { modeFor, noteThreshold, parseAssistantPrefs } from '@/features/assistant/preferences';
import { DEFAULT_CALC_CONFIG as cfg } from '@/validators/calc-config.schema';
import { freshDb } from './helpers/setup';

const ANCHOR = '2026-11-30';
const TODAY = '2026-12-02';
let db: NodeAdapter;
let input: EngineInput;
let inv: number;
let overdueCode: string;
let unownedCode: string;

beforeAll(async () => {
  db = await freshDb();
  await loadDemoData(db, generateDemoDataset(ANCHOR));
  const bounds = await dataBounds(db, { today: TODAY, lagDays: cfg.dataLagDays });
  input = { db, cfg, targets: await listTargets(db, TODAY), today: TODAY, latestProduction: bounds.lastDate, lagDays: cfg.dataLagDays, deadlineDays: 3, now: '2026-12-02T15:00:00.000Z' };
  inv = (await createInvestigation(db, { title: 'Scratches in assembly', problemDescription: null, programId: null, machineId: null, defectId: null, subprogramId: null, orderIds: [], financialImpact: 0, recurrence: 'unknown', detectionDate: '2026-11-10', dueDate: null, ownerName: 'Luis', priority: 'medium', sourceType: 'manual' })).id;
  await setTbpStep(db, inv, 6);
  overdueCode = (await createAction(db, { title: 'Replace guide roller', investigationId: inv, kind: 'countermeasure', dueDate: '2026-11-20', ownerName: 'Ana' }, TODAY)).code;
  unownedCode = (await createAction(db, { title: 'Train night shift', kind: 'action', dueDate: '2026-12-20' }, TODAY)).code;
  const done = await createAction(db, { title: 'Clamp the tension sensor', investigationId: inv, kind: 'countermeasure', dueDate: '2026-11-15', ownerName: 'Ana' }, '2026-11-10');
  await patchAction(db, done.id, { requiresValidation: false }, '2026-11-10');
  await moveAction(db, done.id, 'completed', 0, '2026-11-18');
});

describe('MORI local rules', () => {
  it('produces traceable findings with known rules, unique ids and every field filled', async () => {
    const r = await runRules(input);
    expect(r.insights.length).toBeGreaterThan(0);
    const known = new Set(RULES.map((x) => x.id));
    expect(new Set(r.insights.map((i) => i.id)).size).toBe(r.insights.length);
    for (const i of r.insights) {
      expect(known.has(i.ruleId)).toBe(true);
      for (const v of [i.title, i.scope, i.trigger, i.explanation, i.nextStep, i.fingerprint, i.module]) expect(v.length).toBeGreaterThan(0);
      expect(['rule', 'calculation']).toContain(i.origin);
      expect(i.createdAt).toBe(input.now);
    }
  });

  it('flags the overdue countermeasure, the action without owner, the unverified one and the missing root cause', async () => {
    const r = await runRules(input);
    const by = (id: string) => r.insights.filter((i) => i.ruleId === id);
    expect(by('overdue-action')[0]!.evidence.some((e) => e.startsWith(overdueCode))).toBe(true);
    expect(by('overdue-action')[0]!.severity).toBe('act');
    expect(by('missing-owner')[0]!.evidence.some((e) => e.startsWith(unownedCode))).toBe(true);
    const eff = by('missing-effectiveness')[0]!;
    expect(eff.explanation).toContain('Completed is not the same as effective');
    const root = by('investigation-no-root-cause').find((i) => i.entity.id === inv)!;
    expect(root.link?.to).toBe(`/investigations/${inv}?step=4`);
    expect(r.review!.overdue.map((x) => x.code)).toContain(overdueCode);
    expect(r.review!.unverified.length).toBeGreaterThan(0);
  });

  it('gives the same fingerprints for the same data and changes them when the data changes', async () => {
    const a = await runRules(input);
    const b = await runRules(input);
    expect(b.insights.map((i) => [i.id, i.fingerprint])).toEqual(a.insights.map((i) => [i.id, i.fingerprint]));
    const extra = await createAction(db, { title: 'Second late item', kind: 'action', dueDate: '2026-11-25', ownerName: 'Carla' }, TODAY);
    const c = await runRules(input);
    const before = a.insights.find((i) => i.ruleId === 'overdue-action')!;
    const after = c.insights.find((i) => i.ruleId === 'overdue-action')!;
    expect(after.id).toBe(before.id);
    expect(after.fingerprint).not.toBe(before.fingerprint);
    expect(after.evidence.some((e) => e.startsWith(extra.code))).toBe(true);
  });

  it('never writes to the database', async () => {
    const count = async () => Promise.all(['actions', 'investigations', 'settings', 'audit_logs', 'investigation_tbp'].map(async (t) => (await db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))[0]!.n));
    const before = await count();
    await runRules(input);
    expect(await count()).toEqual(before);
  });

  it('says when there is no Workloss data instead of judging the plant', async () => {
    const empty = await freshDb();
    const r = await runRules({ ...input, db: empty, latestProduction: null, targets: [] });
    expect(r.insights.map((i) => i.ruleId)).toContain('stale-workloss');
    expect(r.insights.some((i) => i.type === 'performance')).toBe(false);
  });
});

describe('notes: what MORI announces and when', () => {
  const ins = (id: string, severity: 'watch' | 'act' | 'critical', fp = 'f1') => ({
    id, ruleId: id.split(':')[0]!, type: 'actions', severity, origin: 'rule' as const, module: 'Action Tracker', entity: { kind: 'action' as const, id: null, label: 'x' },
    range: null, scope: 's', trigger: 't', evidence: [], explanation: 'e', nextStep: 'n', createdAt: '', fingerprint: fp, read: false, dismissed: false, title: id,
  });
  const H = 3600_000;
  const gate = { threshold: 'act' as const, disabled: new Set<string>(), cooldownMs: 24 * H, quiet: false };

  it('keeps one record per finding, resets it when the numbers change and resolves what no longer applies', () => {
    let n: NoteRecord[] = syncNotes([], [ins('a:1', 'act'), ins('b:1', 'watch')], 0);
    n = n.map((x) => (x.id === 'a:1' ? { ...x, read: true, dismissed: true } : x));
    n = syncNotes(n, [ins('a:1', 'act', 'f2')], H);
    const a = n.find((x) => x.id === 'a:1')!;
    expect([a.read, a.dismissed, a.firstSeen]).toEqual([false, false, 0]);
    expect(n.find((x) => x.id === 'b:1')!.resolvedAt).toBe(H);
  });

  it('announces only above the threshold, once per cooldown, never after dismissal or in quiet time', () => {
    const list = [ins('w:1', 'watch'), ins('a:1', 'act')];
    let notes = syncNotes([], list, 0);
    expect(nextNote(list, notes, gate, 0)?.id).toBe('a:1');
    expect(nextNote(list, notes, { ...gate, threshold: null }, 0)).toBeNull();
    expect(nextNote(list, notes, { ...gate, quiet: true }, 0)).toBeNull();
    notes = notes.map((x) => (x.id === 'a:1' ? { ...x, shownAt: 0, shownFingerprint: 'f1', shownSeverity: 'act' as const } : x));
    expect(nextNote(list, notes, gate, 2 * H)).toBeNull();
    expect(nextNote(list, notes, gate, 25 * H)?.id).toBe('a:1');
    expect(nextNote(list, notes.map((x) => ({ ...x, dismissed: true })), gate, 99 * H)).toBeNull();
    expect(nextNote(list, notes, { ...gate, disabled: new Set(['a']) }, 25 * H)).toBeNull();
    expect(nextNote(list, notes, { ...gate, threshold: 'watch' }, 2 * H)?.id).toBe('w:1');
  });

  it('counts unread findings from watch up', () => {
    const list = [ins('w:1', 'watch'), ins('a:1', 'act')];
    const notes = syncNotes([], list, 0).map((x) => (x.id === 'w:1' ? { ...x, read: true } : x));
    expect(unreadCount(list, notes, new Set())).toBe(1);
    expect(unreadCount(list, notes, new Set(['a']))).toBe(0);
  });

  it('applies modes per module: more help on investigations and actions, quiet in settings, the user choice wins', () => {
    const p = parseAssistantPrefs({});
    expect(p.mode).toBe('coach');
    expect([modeFor(p, 'investigations'), modeFor(p, 'actions'), modeFor(p, 'settings'), modeFor(p, 'overview')]).toEqual(['proactive', 'proactive', 'silent', 'coach']);
    expect(modeFor({ ...p, mode: 'observer' }, 'investigations')).toBe('observer');
    expect(modeFor({ ...p, moduleModes: { overview: 'hidden' } }, 'overview')).toBe('hidden');
    expect([noteThreshold('silent', 'watch'), noteThreshold('observer', 'watch'), noteThreshold('coach', 'watch'), noteThreshold('proactive', 'watch'), noteThreshold('proactive', 'critical')]).toEqual([null, null, 'act', 'watch', 'critical']);
  });
});

describe('action review', () => {
  it('keeps completion and effectiveness apart', () => {
    const row = (o: Record<string, unknown>) => ({ id: 1, code: 'A-1', title: 't', status: 'pending', owner: 'x', overdue: false, dueDate: null, openDependencies: 0, effectiveness: 'pending', requiresValidation: false, kind: 'action', completionDate: null, evidence: null, ...o }) as never;
    const r = actionReview([
      row({ id: 1, status: 'completed', kind: 'countermeasure', completionDate: '2026-11-01' }),
      row({ id: 2, status: 'completed', effectiveness: 'effective', completionDate: '2026-11-01', evidence: 'photo' }),
      row({ id: 3, status: 'in_progress', overdue: true, dueDate: '2026-11-20' }),
      row({ id: 4, status: 'pending', owner: null, dueDate: '2026-12-03' }),
    ], TODAY, 3, new Set([1]));
    expect([r.pendingVerification, r.effective, r.inProgress, r.open]).toEqual([1, 1, 1, 1]);
    expect(r.unverified.map((x) => x.id)).toEqual([1]);
    expect(r.noEvidence).toEqual([]);
    expect(r.overdue.map((x) => x.id)).toEqual([3]);
    expect(r.dueSoon.map((x) => x.id)).toEqual([4]);
    expect(r.noOwner.map((x) => x.id)).toEqual([4]);
  });
  it('hashes the same numbers the same way', () => {
    expect(fingerprint(['a', 1])).toBe(fingerprint(['a', 1]));
    expect(fingerprint(['a', 1])).not.toBe(fingerprint(['a', 2]));
  });
});
