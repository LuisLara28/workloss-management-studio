import { beforeEach, describe, expect, it } from 'vitest';
import {
  addDependency,
  addSubtask,
  createAction,
  deleteAction,
  getAction,
  listActions,
  listDependencies,
  listSubtasks,
  moveAction,
  patchAction,
  toggleSubtask,
  updateAction,
} from '@/repositories/actions.repo';
import { addComment, listComments, listHistory } from '@/repositories/entity.repo';
import {
  createInvestigation,
  deleteInvestigation,
  getInvestigation,
  linkOrderByNumber,
  listInvestigationOrders,
  listInvestigations,
  unlinkOrder,
  updateInvestigation,
} from '@/repositories/investigations.repo';
import { listAlerts } from '@/repositories/notifications.repo';
import { freshDb } from './helpers/setup';
import type { NodeAdapter } from './helpers/node-adapter';

const TODAY = '2026-12-01';
let db: NodeAdapter;

async function newInvestigation(title = 'Creases on Flame 1') {
  return createInvestigation(db, {
    title, problemDescription: null, programId: null, machineId: null, defectId: null, subprogramId: null, orderIds: [],
    financialImpact: 500, recurrence: 'recurrent', detectionDate: '2026-11-20', dueDate: '2026-11-25', ownerName: 'Ana', priority: 'high', sourceType: 'manual',
  });
}

beforeEach(async () => {
  db = await freshDb();
  await db.executeBatch(`
    INSERT INTO machines (id, code, name) VALUES (1, 'SLF01', 'Flame 1');
    INSERT INTO programs (id, code) VALUES (1, 'PRG');
    INSERT INTO production_orders (id, order_number, program_id, machine_id, production_date) VALUES (1, '1200000001', 1, 1, '2026-11-18');
  `);
});

describe('investigations', () => {
  it('lists, edits with history, and stores the analysis tools', async () => {
    const inv = await newInvestigation();
    const rec = (await getInvestigation(db, inv.id))!;
    const saved = await updateInvestigation(db, inv.id, {
      ...rec,
      status: 'under_investigation',
      rootCause: 'Winder ratio',
      analysis: { fiveWhys: ['Why 1', 'Why 2'], ishikawa: { Machine: ['Winder B'] }, eightD: { D3: { text: 'Contained', done: true } }, pdca: { plan: 'Plan it' } },
    }, TODAY);
    expect(saved.analysis.fiveWhys).toEqual(['Why 1', 'Why 2']);
    expect(saved.analysis.eightD?.D3?.done).toBe(true);
    const list = await listInvestigations(db, { search: 'Creases' }, TODAY);
    expect(list).toHaveLength(1);
    const history = await listHistory(db, 'investigation', inv.id);
    expect(history[0]!.operation).toBe('status_change');
    expect(history[0]!.changes.map((c) => c.field)).toContain('rootCause');
  });

  it('closes only with validation results and no open actions, and reopens on edit', async () => {
    const inv = await newInvestigation();
    const rec = (await getInvestigation(db, inv.id))!;
    await expect(updateInvestigation(db, inv.id, { ...rec, status: 'closed' }, TODAY)).rejects.toThrow(/validation results/);
    const act = await createAction(db, { title: 'Fix the winder', investigationId: inv.id }, TODAY);
    await expect(updateInvestigation(db, inv.id, { ...rec, status: 'closed', validationResults: 'OK for 4 weeks' }, TODAY)).rejects.toThrow(/still open/);
    const a = (await getAction(db, act.id))!;
    await updateAction(db, act.id, { ...a, status: 'cancelled' }, TODAY);
    const closed = await updateInvestigation(db, inv.id, { ...rec, status: 'closed', validationResults: 'OK for 4 weeks' }, TODAY);
    expect(closed).toMatchObject({ status: 'closed', closureDate: TODAY });
    const reopened = await updateInvestigation(db, inv.id, { ...closed, status: 'in_validation' }, TODAY);
    expect(reopened).toMatchObject({ status: 'reopened', closureDate: null });
    expect((await listHistory(db, 'investigation', inv.id))[0]!.operation).toBe('reopen');
  });

  it('links and unlinks orders, keeps actions when deleted', async () => {
    const inv = await newInvestigation();
    await linkOrderByNumber(db, inv.id, '1200000001');
    await expect(linkOrderByNumber(db, inv.id, '999')).rejects.toThrow(/not in the database/);
    expect((await listInvestigationOrders(db, inv.id)).map((o) => o.orderNumber)).toEqual(['1200000001']);
    await unlinkOrder(db, inv.id, 1);
    expect(await listInvestigationOrders(db, inv.id)).toEqual([]);
    const act = await createAction(db, { title: 'Keep me', investigationId: inv.id }, TODAY);
    await addComment(db, 'investigation', inv.id, 'Ana', 'Note');
    await deleteInvestigation(db, inv.id);
    expect(await getAction(db, act.id)).toMatchObject({ investigationId: null });
    expect(await listComments(db, 'investigation', inv.id)).toEqual([]);
  });
});

describe('actions', () => {
  it('quick-creates with sequential codes and lists overdue without changing status', async () => {
    const a = await createAction(db, { title: 'First action', dueDate: '2026-11-20', status: 'in_progress', ownerName: 'Luis' }, TODAY);
    const b = await createAction(db, { title: 'Second action' }, TODAY);
    expect([a.code, b.code]).toEqual(['ACT-0001', 'ACT-0002']);
    const rows = await listActions(db, { overdueOnly: true }, TODAY);
    expect(rows.map((r) => r.code)).toEqual(['ACT-0001']);
    expect(rows[0]).toMatchObject({ status: 'in_progress', overdue: true, owner: 'Luis' });
    const alerts = await listAlerts(db, TODAY);
    expect(alerts.some((x) => x.code === 'ACT-0001' && x.kind === 'action_overdue')).toBe(true);
  });

  it('does not complete without the actual result and effectiveness when validation is required', async () => {
    const { id } = await createAction(db, { title: 'Validate me' }, TODAY);
    const a = (await getAction(db, id))!;
    await expect(updateAction(db, id, { ...a, status: 'completed' }, TODAY)).rejects.toThrow(/actual result/);
    await expect(updateAction(db, id, { ...a, status: 'completed', actualResult: 'Defect gone' }, TODAY)).rejects.toThrow(/effective/);
    const done = await updateAction(db, id, { ...a, status: 'completed', actualResult: 'Defect gone', effectiveness: 'effective' }, TODAY);
    expect(done).toMatchObject({ status: 'completed', completionDate: TODAY, progress: 100 });
    const noValidation = await createAction(db, { title: 'No validation needed' }, TODAY);
    const nv = (await getAction(db, noValidation.id))!;
    expect(await updateAction(db, noValidation.id, { ...nv, requiresValidation: false, status: 'completed' }, TODAY)).toMatchObject({ status: 'completed' });
  });

  it('reopens a completed action and records it', async () => {
    const { id } = await createAction(db, { title: 'Reopen me' }, TODAY);
    const a = (await getAction(db, id))!;
    const done = await updateAction(db, id, { ...a, status: 'completed', actualResult: 'Done', effectiveness: 'not_effective' }, TODAY);
    const again = await updateAction(db, id, { ...done, status: 'in_progress' }, TODAY);
    expect(again).toMatchObject({ status: 'in_progress', completionDate: null, effectiveness: 'pending', reopenedCount: 1 });
    expect((await listHistory(db, 'action', id))[0]!.summary).toBe('Action reopened');
  });

  it('follows a countermeasure: done and validating, then the verdict with its check date', async () => {
    const { id } = await createAction(db, { title: 'Change the guide roll', investigationId: null, dueDate: '2026-11-25', status: 'in_progress' }, TODAY);
    // Done on time: waits for its verdict In Validation, keeps the completion date and is not overdue.
    const done = await patchAction(db, id, { status: 'in_validation', completionDate: '2026-11-24' }, TODAY);
    expect(done).toMatchObject({ status: 'in_validation', completionDate: '2026-11-24', effectiveness: 'pending', effectivenessDate: null });
    expect((await listActions(db, {}, TODAY)).find((r) => r.id === id)).toMatchObject({ overdue: false, completionDate: '2026-11-24' });
    // The verdict needs the observed result.
    await expect(patchAction(db, id, { status: 'completed', effectiveness: 'effective' }, TODAY)).rejects.toThrow(/actual result/);
    const ok = await patchAction(db, id, { status: 'completed', effectiveness: 'effective', actualResult: 'No creases in 5 runs' }, TODAY);
    expect(ok).toMatchObject({ status: 'completed', completionDate: '2026-11-24', effectiveness: 'effective', effectivenessDate: TODAY });
    // The check date can be corrected but not set before the completion date.
    expect(await patchAction(db, id, { effectivenessDate: '2026-11-30' }, TODAY)).toMatchObject({ effectivenessDate: '2026-11-30' });
    await expect(patchAction(db, id, { effectivenessDate: '2026-11-20' }, TODAY)).rejects.toThrow(/before the completion date/);
    // Clearing the verdict sends it back to validation; not done clears both dates.
    expect(await patchAction(db, id, { effectiveness: 'pending', status: 'in_validation' }, TODAY)).toMatchObject({ status: 'in_validation', effectivenessDate: null, completionDate: '2026-11-24' });
    expect(await patchAction(db, id, { status: 'in_progress' }, TODAY)).toMatchObject({ completionDate: null, effectiveness: 'pending' });
  });

  it('enforces dependencies and refuses cycles', async () => {
    const a = await createAction(db, { title: 'Order the part' }, TODAY);
    const b = await createAction(db, { title: 'Install the part' }, TODAY);
    await addDependency(db, b.id, a.code);
    await expect(addDependency(db, a.id, b.code)).rejects.toThrow(/loop/);
    await expect(addDependency(db, a.id, a.code)).rejects.toThrow(/itself/);
    const rec = (await getAction(db, b.id))!;
    await expect(updateAction(db, b.id, { ...rec, requiresValidation: false, status: 'completed' }, TODAY)).rejects.toThrow(/ACT-0001/);
    expect((await listDependencies(db, b.id))[0]).toMatchObject({ code: 'ACT-0001', direction: 'blocked_by' });
    expect((await listActions(db, {}, TODAY)).find((r) => r.id === b.id)?.openDependencies).toBe(1);
  });

  it('manages subtasks, moves on the board and deletes', async () => {
    const { id } = await createAction(db, { title: 'Board card' }, TODAY);
    await addSubtask(db, id, 'Step one');
    await addSubtask(db, id, 'Step two');
    const subs = await listSubtasks(db, id);
    await toggleSubtask(db, subs[0]!.id, true);
    expect((await listActions(db, {}, TODAY))[0]).toMatchObject({ subtasksDone: 1, subtasksTotal: 2 });
    await moveAction(db, id, 'in_progress', 0.5, TODAY);
    expect(await getAction(db, id)).toMatchObject({ status: 'in_progress', boardOrder: 0.5 });
    await expect(moveAction(db, id, 'completed', 1, TODAY)).rejects.toThrow(/actual result/);
    await deleteAction(db, id);
    expect(await getAction(db, id)).toBeNull();
    expect(await listSubtasks(db, id)).toEqual([]);
  });
});
