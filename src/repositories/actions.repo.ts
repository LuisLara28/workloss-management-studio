import type { DbAdapter, SqlValue, Statement } from '@/database/adapter';
import { isActionOverdue } from '@/services/calc/engine';
import { todayISO } from '@/utils/dates';
import { ActionEditSchema, QuickActionSchema, type ActionEdit, type ActionStatus, type QuickAction, type ActionKind } from '@/validators/improvement.schema';
import { auditStatement, diff } from './entity.repo';

export interface ActionQuery {
  search?: string;
  statuses?: string[];
  priorities?: string[];
  owner?: string | null;
  investigationId?: number | null;
  projectId?: number | null;
  overdueOnly?: boolean;
}

export interface ActionRow {
  id: number;
  code: string;
  title: string;
  status: ActionStatus;
  priority: string;
  priorityRank: number;
  owner: string | null;
  department: string | null;
  investigationId: number | null;
  investigationCode: string | null;
  projectId: number | null;
  projectCode: string | null;
  program: string | null;
  machine: string | null;
  createdDate: string;
  startDate: string | null;
  dueDate: string | null;
  completionDate: string | null;
  progress: number;
  requiresValidation: boolean;
  effectiveness: string;
  effectivenessDate: string | null;
  actualResult: string | null;
  evidence: string | null;
  boardOrder: number;
  subtasksDone: number;
  subtasksTotal: number;
  openDependencies: number;
  overdue: boolean;
  isDemo: boolean;
  /** Activity system fields (migration 017). */
  kind: ActionKind;
  tbpStep: number | null;
  baselineStart: string | null;
  baselineDue: string | null;
  dependsOn: number[];
}

const OPEN = "('completed','cancelled')";

export async function listActions(db: DbAdapter, q: ActionQuery = {}, today = todayISO()): Promise<ActionRow[]> {
  const where = ['1 = 1'];
  const params: SqlValue[] = [];
  if (q.search?.trim()) {
    const like = `%${q.search.trim()}%`;
    where.push("(a.code LIKE ? OR a.title LIKE ? OR IFNULL(a.description, '') LIKE ? OR IFNULL(i.code, '') LIKE ?)");
    params.push(like, like, like, like);
  }
  if (q.statuses?.length) {
    where.push(`a.status IN (${q.statuses.map(() => '?').join(', ')})`);
    params.push(...q.statuses);
  }
  if (q.priorities?.length) {
    where.push(`a.priority IN (${q.priorities.map(() => '?').join(', ')})`);
    params.push(...q.priorities);
  }
  if (q.owner) {
    where.push('o.name = ?');
    params.push(q.owner);
  }
  if (q.investigationId) {
    where.push('a.investigation_id = ?');
    params.push(q.investigationId);
  }
  if (q.projectId) {
    where.push('a.project_id = ?');
    params.push(q.projectId);
  }
  if (q.overdueOnly) {
    where.push(`a.status NOT IN ${OPEN} AND a.due_date < ?`);
    params.push(today);
  }
  const rows = await db.select<Record<string, unknown>>(
    `SELECT a.*, o.name AS owner, dp.name AS department, i.code AS investigation_code, pr.code AS project_code,
            p.code AS program, m.code AS machine, pl.rank AS priority_rank,
            (SELECT COUNT(*) FROM action_subtasks s WHERE s.action_id = a.id AND s.is_done = 1) AS subtasks_done,
            (SELECT COUNT(*) FROM action_subtasks s WHERE s.action_id = a.id) AS subtasks_total,
            (SELECT COUNT(*) FROM action_dependencies d JOIN actions b ON b.id = d.depends_on_action_id
              WHERE d.action_id = a.id AND b.status NOT IN ${OPEN}) AS open_deps,
            (SELECT group_concat(d.depends_on_action_id) FROM action_dependencies d WHERE d.action_id = a.id) AS deps
     FROM actions a
     LEFT JOIN owners o ON o.id = a.owner_id
     LEFT JOIN departments dp ON dp.id = a.department_id
     LEFT JOIN investigations i ON i.id = a.investigation_id
     LEFT JOIN projects pr ON pr.id = a.project_id
     LEFT JOIN programs p ON p.id = a.program_id
     LEFT JOIN machines m ON m.id = a.machine_id
     LEFT JOIN priority_levels pl ON pl.code = a.priority
     WHERE ${where.join(' AND ')}
     ORDER BY a.board_order, a.id`,
    params,
  );
  return rows.map((r) => {
    const status = r.status as ActionStatus;
    const due = (r.due_date as string | null) ?? null;
    return {
      id: Number(r.id),
      code: String(r.code),
      title: String(r.title),
      status,
      priority: String(r.priority),
      priorityRank: Number(r.priority_rank ?? 9),
      owner: (r.owner as string | null) ?? null,
      department: (r.department as string | null) ?? null,
      investigationId: r.investigation_id === null ? null : Number(r.investigation_id),
      investigationCode: (r.investigation_code as string | null) ?? null,
      projectId: r.project_id === null ? null : Number(r.project_id),
      projectCode: (r.project_code as string | null) ?? null,
      program: (r.program as string | null) ?? null,
      machine: (r.machine as string | null) ?? null,
      createdDate: String(r.created_date),
      startDate: (r.start_date as string | null) ?? null,
      dueDate: due,
      completionDate: (r.completion_date as string | null) ?? null,
      progress: Number(r.progress ?? 0),
      requiresValidation: Number(r.requires_validation) === 1,
      effectiveness: String(r.effectiveness),
      effectivenessDate: (r.effectiveness_date as string | null) ?? null,
      actualResult: (r.actual_result as string | null) ?? null,
      evidence: (r.evidence as string | null) ?? null,
      boardOrder: Number(r.board_order ?? 0),
      subtasksDone: Number(r.subtasks_done),
      subtasksTotal: Number(r.subtasks_total),
      openDependencies: Number(r.open_deps),
      overdue: isActionOverdue({ status, due_date: due, completion_date: (r.completion_date as string | null) ?? null }, today),
      isDemo: Number(r.is_demo) === 1,
      kind: (r.kind as ActionKind | undefined) ?? 'action',
      tbpStep: r.tbp_step == null ? null : Number(r.tbp_step),
      baselineStart: (r.baseline_start as string | null) ?? null,
      baselineDue: (r.baseline_due as string | null) ?? null,
      dependsOn: r.deps ? String(r.deps).split(',').map(Number) : [],
    };
  });
}

export interface ActionRecord extends ActionEdit {
  id: number;
  code: string;
  createdDate: string;
  reopenedCount: number;
  boardOrder: number;
  isDemo: boolean;
}

export async function getAction(db: DbAdapter, id: number): Promise<ActionRecord | null> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT a.*, o.name AS owner_name, dp.name AS department_name FROM actions a
     LEFT JOIN owners o ON o.id = a.owner_id LEFT JOIN departments dp ON dp.id = a.department_id WHERE a.id = ?`,
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const t = (v: unknown) => (v === null || v === undefined ? null : String(v));
  return {
    id: Number(r.id),
    code: String(r.code),
    title: String(r.title),
    description: t(r.description),
    investigationId: n(r.investigation_id),
    projectId: n(r.project_id),
    programId: n(r.program_id),
    machineId: n(r.machine_id),
    departmentName: t(r.department_name),
    ownerName: t(r.owner_name),
    priority: String(r.priority),
    status: r.status as ActionStatus,
    createdDate: String(r.created_date),
    startDate: t(r.start_date),
    dueDate: t(r.due_date),
    completionDate: t(r.completion_date),
    progress: Number(r.progress ?? 0),
    expectedResult: t(r.expected_result),
    verificationMethod: t(r.verification_method),
    actualResult: t(r.actual_result),
    evidence: t(r.evidence),
    requiresValidation: Number(r.requires_validation) === 1,
    effectiveness: r.effectiveness as ActionEdit['effectiveness'],
    effectivenessDate: t(r.effectiveness_date),
    reopenedCount: Number(r.reopened_count ?? 0),
    boardOrder: Number(r.board_order ?? 0),
    isDemo: Number(r.is_demo) === 1,
  };
}

async function nextBoardOrder(db: DbAdapter, status: string): Promise<number> {
  const r = await db.select<{ m: number | null }>('SELECT MAX(board_order) AS m FROM actions WHERE status = ?', [status]);
  return Number(r[0]?.m ?? 0) + 1;
}

/** Quick create: only a title is required. Returns the new id and code. */
export async function createAction(db: DbAdapter, input: QuickAction, today = todayISO()): Promise<{ id: number; code: string }> {
  const v = QuickActionSchema.parse(input);
  const order = await nextBoardOrder(db, v.status);
  const s: Statement[] = [];
  if (v.ownerName) s.push({ sql: 'INSERT OR IGNORE INTO owners (name) VALUES (?)', params: [v.ownerName] });
  const inv = v.investigationId
    ? (await db.select<{ program_id: number | null; machine_id: number | null }>('SELECT program_id, machine_id FROM investigations WHERE id = ?', [v.investigationId]))[0]
    : undefined;
  const idx =
    s.push({
      // The planned dates at creation are the baseline that planned versus actual is measured against.
      sql: `INSERT INTO actions (code, title, description, investigation_id, project_id, program_id, machine_id, owner_id, priority, status, created_date, due_date, board_order,
              kind, tbp_step, cause_id, start_date, baseline_start, baseline_due)
            VALUES ((SELECT printf('ACT-%04d', value + 1) FROM id_counters WHERE name = 'action'), ?, ?, ?, ?, ?, ?, (SELECT id FROM owners WHERE name = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [v.title, v.description, v.investigationId, v.projectId, v.programId ?? inv?.program_id ?? null, v.machineId ?? inv?.machine_id ?? null, v.ownerName, v.priority, v.status, today, v.dueDate, order,
        v.kind, v.tbpStep, v.causeId, v.startDate, v.startDate, v.dueDate],
    }) - 1;
  s.push({ sql: "UPDATE id_counters SET value = value + 1 WHERE name = 'action'" });
  s.push({ ...auditStatement('action', 0, 'create', `Action created: ${v.title}`, null), params: ['action', { $insertId: idx }, 'create', `Action created: ${v.title}`, null] });
  if (v.investigationId) s.push(auditStatement('investigation', v.investigationId, 'update', `Action added: ${v.title}`, null));
  const res = await db.transaction(s);
  const id = res[idx]!.lastInsertId;
  const code = (await db.select<{ code: string }>('SELECT code FROM actions WHERE id = ?', [id]))[0]?.code ?? '';
  return { id, code };
}

const FIELDS: (keyof ActionEdit)[] = [
  'title', 'description', 'investigationId', 'projectId', 'programId', 'machineId', 'departmentName', 'ownerName', 'priority', 'status',
  'startDate', 'dueDate', 'completionDate', 'progress', 'expectedResult', 'verificationMethod', 'actualResult', 'evidence', 'requiresValidation', 'effectiveness', 'effectivenessDate',
];

/**
 * Saves an action. Completing needs every dependency closed and, when validation is required, an
 * actual result and an effectiveness verdict. Leaving Completed counts as a reopen.
 */
export async function updateAction(db: DbAdapter, id: number, input: ActionEdit, today = todayISO()): Promise<ActionRecord> {
  const current = await getAction(db, id);
  if (!current) throw new Error('Action not found');
  const parsed = ActionEditSchema.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join(' '));
  const next = { ...parsed.data };
  let operation: 'update' | 'status_change' | 'reopen' = next.status !== current.status ? 'status_change' : 'update';
  let reopened = current.reopenedCount;
  // Work done: Completed, or In Validation (done, waiting for the effectiveness verdict). Both keep the completion date.
  const done = next.status === 'completed' || next.status === 'in_validation';
  if (done && !(current.status === 'completed' || current.status === 'in_validation')) {
    const deps = await db.select<{ code: string }>(
      `SELECT b.code FROM action_dependencies d JOIN actions b ON b.id = d.depends_on_action_id WHERE d.action_id = ? AND b.status NOT IN ${OPEN}`,
      [id],
    );
    if (deps.length) throw new Error(`This action depends on open actions: ${deps.map((d) => d.code).join(', ')}.`);
  }
  if (done) {
    next.completionDate = next.completionDate ?? today;
    if (next.status === 'completed') next.progress = 100;
  } else {
    if (current.status === 'completed' && next.status !== 'cancelled') {
      operation = 'reopen';
      reopened += 1;
    }
    next.completionDate = null;
    if (next.status !== 'cancelled') next.effectiveness = 'pending';
  }
  if (next.effectiveness === 'pending') next.effectivenessDate = null;
  else next.effectivenessDate = next.effectiveness !== current.effectiveness ? (next.effectivenessDate && next.effectivenessDate !== current.effectivenessDate ? next.effectivenessDate : today) : (next.effectivenessDate ?? current.effectivenessDate);
  const changes = diff(current as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>, FIELDS as string[]);
  if (!changes.length) return current;
  const s: Statement[] = [];
  if (next.ownerName) s.push({ sql: 'INSERT OR IGNORE INTO owners (name) VALUES (?)', params: [next.ownerName] });
  if (next.departmentName) s.push({ sql: 'INSERT OR IGNORE INTO departments (name) VALUES (?)', params: [next.departmentName] });
  const order = next.status !== current.status ? await nextBoardOrder(db, next.status) : current.boardOrder;
  s.push({
    sql: `UPDATE actions SET title = ?, description = ?, investigation_id = ?, project_id = ?, program_id = ?, machine_id = ?,
            department_id = (SELECT id FROM departments WHERE name = ?), owner_id = (SELECT id FROM owners WHERE name = ?), priority = ?, status = ?,
            start_date = ?, due_date = ?, completion_date = ?, progress = ?, expected_result = ?, verification_method = ?, actual_result = ?,
            evidence = ?, requires_validation = ?, effectiveness = ?, effectiveness_date = ?, reopened_count = ?, board_order = ?,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
          WHERE id = ?`,
    params: [next.title, next.description, next.investigationId, next.projectId, next.programId, next.machineId, next.departmentName, next.ownerName,
      next.priority, next.status, next.startDate, next.dueDate, next.completionDate, next.progress, next.expectedResult, next.verificationMethod,
      next.actualResult, next.evidence, next.requiresValidation ? 1 : 0, next.effectiveness, next.effectivenessDate, reopened, order, id],
  });
  const summary = operation === 'reopen' ? 'Action reopened' : operation === 'status_change' ? `Status: ${current.status} → ${next.status}` : `${changes.length} field(s) updated`;
  s.push(auditStatement('action', id, operation, summary, changes));
  await db.transaction(s);
  return (await getAction(db, id))!;
}

/** Saves a few fields of an action through the same rules as a full save (the follow-up controls use it). */
export async function patchAction(db: DbAdapter, id: number, changes: Partial<ActionEdit>, today = todayISO()): Promise<ActionRecord> {
  const current = await getAction(db, id);
  if (!current) throw new Error('Action not found');
  return updateAction(db, id, { ...current, ...changes }, today);
}

/** Kanban move: status change through the same rules as a full save, plus a position in the column. */
export async function moveAction(db: DbAdapter, id: number, status: ActionStatus, boardOrder: number, today = todayISO()): Promise<void> {
  const current = await getAction(db, id);
  if (!current) throw new Error('Action not found');
  if (status !== current.status) {
    await updateAction(db, id, { ...current, status }, today);
  }
  await db.execute('UPDATE actions SET board_order = ? WHERE id = ?', [boardOrder, id]);
}

export async function deleteAction(db: DbAdapter, id: number): Promise<string[]> {
  const files = (await db.select<{ stored_path: string }>("SELECT stored_path FROM attachments WHERE entity_type = 'action' AND entity_id = ?", [id])).map((r) => r.stored_path);
  const row = (await db.select<{ code: string; title: string }>('SELECT code, title FROM actions WHERE id = ?', [id]))[0];
  if (!row) throw new Error('Action not found');
  await db.transaction([{ sql: 'DELETE FROM actions WHERE id = ?', params: [id] }, auditStatement('action', id, 'delete', `Deleted ${row.code}: ${row.title}`, null)]);
  return files;
}

// Subtasks ---------------------------------------------------------------------------------------

export interface Subtask {
  id: number;
  title: string;
  done: boolean;
}

export async function listSubtasks(db: DbAdapter, actionId: number): Promise<Subtask[]> {
  const rows = await db.select<{ id: number; title: string; is_done: number }>('SELECT id, title, is_done FROM action_subtasks WHERE action_id = ? ORDER BY sort_order, id', [actionId]);
  return rows.map((r) => ({ id: Number(r.id), title: r.title, done: Number(r.is_done) === 1 }));
}

export async function addSubtask(db: DbAdapter, actionId: number, title: string): Promise<void> {
  if (!title.trim()) throw new Error('Write the subtask first');
  await db.transaction([
    {
      sql: 'INSERT INTO action_subtasks (action_id, title, sort_order) VALUES (?, ?, (SELECT IFNULL(MAX(sort_order), 0) + 1 FROM action_subtasks WHERE action_id = ?))',
      params: [actionId, title.trim(), actionId],
    },
    auditStatement('action', actionId, 'update', `Subtask added: ${title.trim()}`, null),
  ]);
}

export async function toggleSubtask(db: DbAdapter, subtaskId: number, done: boolean): Promise<void> {
  const row = (await db.select<{ action_id: number; title: string }>('SELECT action_id, title FROM action_subtasks WHERE id = ?', [subtaskId]))[0];
  if (!row) return;
  await db.transaction([
    { sql: 'UPDATE action_subtasks SET is_done = ? WHERE id = ?', params: [done ? 1 : 0, subtaskId] },
    auditStatement('action', row.action_id, 'update', `Subtask ${done ? 'done' : 'reopened'}: ${row.title}`, null),
  ]);
}

export async function deleteSubtask(db: DbAdapter, subtaskId: number): Promise<void> {
  await db.execute('DELETE FROM action_subtasks WHERE id = ?', [subtaskId]);
}

// Dependencies -----------------------------------------------------------------------------------

export interface Dependency {
  id: number;
  code: string;
  title: string;
  status: ActionStatus;
  direction: 'blocked_by' | 'blocks';
}

export async function listDependencies(db: DbAdapter, actionId: number): Promise<Dependency[]> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT 'blocked_by' AS direction, b.id, b.code, b.title, b.status FROM action_dependencies d JOIN actions b ON b.id = d.depends_on_action_id WHERE d.action_id = ?
     UNION ALL
     SELECT 'blocks', a.id, a.code, a.title, a.status FROM action_dependencies d JOIN actions a ON a.id = d.action_id WHERE d.depends_on_action_id = ?`,
    [actionId, actionId],
  );
  return rows.map((r) => ({ id: Number(r.id), code: String(r.code), title: String(r.title), status: r.status as ActionStatus, direction: r.direction as Dependency['direction'] }));
}

/** Adds "actionId depends on dependsOnCode", refusing self-references and cycles. */
export async function addDependency(db: DbAdapter, actionId: number, dependsOnCode: string): Promise<void> {
  const target = (await db.select<{ id: number }>('SELECT id FROM actions WHERE code = ?', [dependsOnCode.trim().toUpperCase()]))[0];
  if (!target) throw new Error(`Action ${dependsOnCode} not found`);
  if (target.id === actionId) throw new Error('An action cannot depend on itself');
  const cycle = await db.select(
    `WITH RECURSIVE chain(id) AS (
       SELECT depends_on_action_id FROM action_dependencies WHERE action_id = ?
       UNION SELECT d.depends_on_action_id FROM action_dependencies d JOIN chain c ON d.action_id = c.id)
     SELECT 1 FROM chain WHERE id = ? LIMIT 1`,
    [target.id, actionId],
  );
  if (cycle.length) throw new Error(`${dependsOnCode} already depends on this action; the link would create a loop`);
  await db.transaction([
    { sql: 'INSERT OR IGNORE INTO action_dependencies (action_id, depends_on_action_id) VALUES (?, ?)', params: [actionId, target.id] },
    auditStatement('action', actionId, 'update', `Depends on ${dependsOnCode.trim().toUpperCase()}`, null),
  ]);
}

export async function removeDependency(db: DbAdapter, actionId: number, dependsOnId: number): Promise<void> {
  await db.transaction([
    { sql: 'DELETE FROM action_dependencies WHERE action_id = ? AND depends_on_action_id = ?', params: [actionId, dependsOnId] },
    auditStatement('action', actionId, 'update', 'Dependency removed', null),
  ]);
}

export async function listLookups(db: DbAdapter): Promise<{ investigations: { id: number; code: string; title: string }[]; projects: { id: number; code: string; name: string }[]; departments: string[]; owners: string[] }> {
  const [investigations, projects, departments, owners] = await Promise.all([
    db.select<{ id: number; code: string; title: string }>('SELECT id, code, title FROM investigations ORDER BY id DESC'),
    db.select<{ id: number; code: string; name: string }>('SELECT id, code, name FROM projects ORDER BY id DESC'),
    db.select<{ name: string }>('SELECT name FROM departments WHERE is_active = 1 ORDER BY name'),
    db.select<{ name: string }>('SELECT name FROM owners WHERE is_active = 1 ORDER BY name'),
  ]);
  return { investigations, projects, departments: departments.map((d) => d.name), owners: owners.map((o) => o.name) };
}
