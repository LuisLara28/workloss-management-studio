import { describe, expect, it } from 'vitest';
import { createAction } from '@/repositories/actions.repo';
import { loadDemoData } from '@/repositories/demo.repo';
import { listHistory } from '@/repositories/entity.repo';
import { createInvestigation } from '@/repositories/investigations.repo';
import { listAlerts } from '@/repositories/notifications.repo';
import {
  addMilestone,
  createProject,
  deleteProject,
  getProject,
  linkInvestigation,
  listMilestones,
  listProjectInvestigations,
  listProjects,
  listSavingsEntries,
  saveSavingsEntry,
  updateMilestone,
  updateProject,
} from '@/repositories/projects.repo';
import { expectedProgress, projectHealth, realizationRate, savingsByMonth, savingsTotals } from '@/services/calc/engine';
import { generateDemoDataset } from '@/services/demo/generator';
import type { ProjectEdit } from '@/validators/improvement.schema';
import { freshDb } from './helpers/setup';

const TODAY = '2026-12-01';
const base: ProjectEdit = {
  name: 'Flame 2 alignment', description: null, objective: 'Cut ply loss', sponsor: 'Plant Manager', ownerName: 'Ana', team: ['Ana', 'Luis'],
  departmentName: 'Process Engineering', priority: 'high', status: 'in_progress', methodology: 'dmaic', phase: 'Measure', startDate: '2026-11-01',
  targetDate: '2026-12-31', progress: 40, baselineValue: 0.064, targetValue: 0.025, actualValue: null, metricUnit: 'rate', risks: null, lessonsLearned: null,
};

describe('project rules in the engine', () => {
  it('computes schedule health', () => {
    expect(expectedProgress('2026-11-01', '2026-12-01', '2026-11-16')).toBeCloseTo(0.5);
    expect(projectHealth({ status: 'in_progress', progress: 50, startDate: '2026-11-01', targetDate: '2026-12-01' }, '2026-11-16').health).toBe('on_track');
    expect(projectHealth({ status: 'in_progress', progress: 20, startDate: '2026-11-01', targetDate: '2026-12-01' }, '2026-11-16').health).toBe('at_risk');
    expect(projectHealth({ status: 'in_progress', progress: 90, startDate: '2026-11-01', targetDate: '2026-11-30' }, TODAY).health).toBe('late');
    expect(projectHealth({ status: 'completed', progress: 100, startDate: null, targetDate: '2026-11-30' }, TODAY).health).toBe('done');
    expect(projectHealth({ status: 'planned', progress: 0, startDate: '2027-01-01', targetDate: '2027-02-01' }, TODAY).health).toBe('not_started');
  });

  it('builds monthly savings without counting verified months twice', () => {
    const entries = [
      { projectId: 1, period: '2026-10', kind: 'estimated' as const, amount: 100 },
      { projectId: 1, period: '2026-10', kind: 'verified' as const, amount: 80 },
      { projectId: 1, period: '2026-11', kind: 'estimated' as const, amount: 100 },
      { projectId: 2, period: '2026-11', kind: 'verified' as const, amount: 30 },
    ];
    expect(savingsByMonth(entries)).toEqual([
      { period: '2026-10', verified: 80, estimatedOpen: 0, estimatedVerifiedMonths: 100 },
      { period: '2026-11', verified: 30, estimatedOpen: 100, estimatedVerifiedMonths: 0 },
    ]);
    expect(realizationRate(entries)).toBeCloseTo(0.8);
    const t = savingsTotals(entries);
    expect(t.combined).toBe(t.verified + t.estimatedOpen);
  });
});

describe('projects repository', () => {
  it('creates, lists with health and savings, and audits updates', async () => {
    const db = await freshDb();
    const p = await createProject(db, base);
    expect(p.code).toBe('PRJ-001');
    await saveSavingsEntry(db, p.id, { period: '2026-11', kind: 'estimated', amount: 6000, basis: 'Baseline × reduction', verifiedBy: null, verifiedDate: null });
    await saveSavingsEntry(db, p.id, { period: '2026-11', kind: 'estimated', amount: 6200, basis: 'Revised', verifiedBy: null, verifiedDate: null });
    await expect(saveSavingsEntry(db, p.id, { period: '2026-11', kind: 'verified', amount: 5000, basis: null, verifiedBy: null, verifiedDate: null })).rejects.toThrow();
    await saveSavingsEntry(db, p.id, { period: '2026-11', kind: 'verified', amount: 5000, basis: 'Actual', verifiedBy: 'Controller', verifiedDate: '2026-11-30' });
    expect(await listSavingsEntries(db, p.id)).toHaveLength(2);
    const [row] = await listProjects(db, {}, TODAY);
    expect(row).toMatchObject({ code: 'PRJ-001', owner: 'Ana', health: 'on_track' });
    expect(row!.savings).toMatchObject({ verified: 5000, estimatedOpen: 0, estimatedGross: 6200 });
    const rec = (await getProject(db, p.id))!;
    expect(rec.team).toEqual(['Ana', 'Luis']);
    await updateProject(db, p.id, { ...rec, phase: 'Analyze', progress: 55 });
    const h = await listHistory(db, 'project', p.id);
    expect(h[0]!.changes.map((c) => c.field).sort()).toEqual(['phase', 'progress']);
  });

  it('completes only when milestones are closed and links investigations and actions', async () => {
    const db = await freshDb();
    const p = await createProject(db, base);
    await addMilestone(db, p.id, { title: 'Baseline measured', dueDate: '2026-11-15', status: 'pending', completedDate: null }, TODAY);
    const rec = (await getProject(db, p.id))!;
    await expect(updateProject(db, p.id, { ...rec, status: 'completed' })).rejects.toThrow(/1 milestone is still open/);
    const [m] = await listMilestones(db, p.id);
    await updateMilestone(db, m!.id, { ...m!, status: 'done' }, TODAY);
    expect((await listMilestones(db, p.id))[0]).toMatchObject({ status: 'done', completedDate: TODAY });
    const done = await updateProject(db, p.id, { ...rec, status: 'completed' });
    expect(done.progress).toBe(100);

    const inv = await createInvestigation(db, { title: 'Ply drift', problemDescription: null, programId: null, machineId: null, defectId: null, subprogramId: null, orderIds: [], financialImpact: 0, recurrence: 'unknown', detectionDate: TODAY, dueDate: null, ownerName: null, priority: 'medium', sourceType: 'manual' });
    await linkInvestigation(db, p.id, inv.code);
    expect((await listProjectInvestigations(db, p.id)).map((i) => i.code)).toEqual([inv.code]);
    await createAction(db, { title: 'Project action', projectId: p.id }, TODAY);
    expect((await listProjects(db, {}, TODAY))[0]).toMatchObject({ actionsTotal: 1, investigations: 1, milestonesDone: 1 });

    await deleteProject(db, p.id);
    expect(await db.select('SELECT COUNT(*) AS n FROM milestones')).toEqual([{ n: 0 }]);
    expect(await db.select('SELECT project_id FROM actions')).toEqual([{ project_id: null }]);
  });

  it('reads the demo portfolio with consistent savings totals', async () => {
    const db = await freshDb();
    await loadDemoData(db, generateDemoDataset('2026-11-30'));
    const rows = await listProjects(db, {}, TODAY);
    expect(rows).toHaveLength(4);
    const all = savingsTotals(await listSavingsEntries(db));
    expect(rows.reduce((s, r) => s + r.savings.verified, 0)).toBeCloseTo(all.verified);
    expect(rows.reduce((s, r) => s + r.savings.estimatedOpen, 0)).toBeCloseTo(all.estimatedOpen);
  });

  it('keeps savings of a cancelled project visible in its own panel but out of portfolio totals', async () => {
    const db = await freshDb();
    const p = await createProject(db, base);
    await saveSavingsEntry(db, p.id, { period: '2026-11', kind: 'estimated', amount: 900, basis: null, verifiedBy: null, verifiedDate: null });
    const rec = (await getProject(db, p.id))!;
    await updateProject(db, p.id, { ...rec, status: 'cancelled' });
    expect(await listSavingsEntries(db, p.id)).toHaveLength(1);
    expect(await listSavingsEntries(db)).toHaveLength(0);
    expect((await listProjects(db, {}, TODAY))[0]!.savings.combined).toBe(0);
  });

  it('raises alerts for open milestones of active projects and opens the project', async () => {
    const db = await freshDb();
    const p = await createProject(db, base);
    await addMilestone(db, p.id, { title: 'Baseline measured', dueDate: '2026-11-20', status: 'pending', completedDate: null }, TODAY);
    await addMilestone(db, p.id, { title: 'Pilot run', dueDate: '2026-12-02', status: 'in_progress', completedDate: null }, TODAY);
    await addMilestone(db, p.id, { title: 'Closed one', dueDate: '2026-11-10', status: 'done', completedDate: null }, TODAY);
    const alerts = (await listAlerts(db, TODAY)).filter((a) => a.entityType === 'milestone');
    expect(alerts.map((a) => [a.kind, a.title, a.entityId, a.code])).toEqual([
      ['milestone_overdue', 'Baseline measured', p.id, 'PRJ-001'],
      ['milestone_due_soon', 'Pilot run', p.id, 'PRJ-001'],
    ]);
    expect(new Set(alerts.map((a) => a.key)).size).toBe(2);
    const rec = (await getProject(db, p.id))!;
    await updateProject(db, p.id, { ...rec, status: 'on_hold' });
    expect((await listAlerts(db, TODAY)).filter((a) => a.entityType === 'milestone')).toHaveLength(0);
  });
});
