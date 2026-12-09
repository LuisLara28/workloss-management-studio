import type { DbAdapter, SqlValue, Statement } from '@/database/adapter';
import { projectHealth, savingsTotals, type ProjectHealth, type SavingsEntryInput, type SavingsTotals } from '@/services/calc/engine';
import { todayISO } from '@/utils/dates';
import {
  MilestoneSchema,
  PROJECT_STATUS_LABEL,
  ProjectEditSchema,
  SavingsEntrySchema,
  type MilestoneInput,
  type ProjectEdit,
  type ProjectStatus,
  type SavingsEntryInput as SavingsInput,
} from '@/validators/improvement.schema';
import { auditStatement, diff } from './entity.repo';
import { getRawSetting } from './settings.repo';
import { parseCalcConfig } from '@/validators/calc-config.schema';
import { SETTING_KEYS } from '@/validators/settings.schema';

export interface ProjectRow {
  id: number;
  code: string;
  name: string;
  owner: string | null;
  department: string | null;
  sponsor: string | null;
  status: ProjectStatus;
  priority: string;
  priorityRank: number;
  methodology: 'pdca' | 'dmaic' | 'other';
  phase: string | null;
  startDate: string | null;
  targetDate: string | null;
  progress: number;
  baselineValue: number | null;
  targetValue: number | null;
  actualValue: number | null;
  metricUnit: string | null;
  milestonesDone: number;
  milestonesTotal: number;
  milestonesOverdue: number;
  nextMilestone: { title: string; dueDate: string | null } | null;
  actionsOpen: number;
  actionsTotal: number;
  investigations: number;
  savings: SavingsTotals;
  health: ProjectHealth;
  expectedProgress: number | null;
  isDemo: boolean;
}

/** Savings rows. Without a project, cancelled projects are left out of the portfolio totals. */
export async function listSavingsEntries(db: DbAdapter, projectId?: number): Promise<(SavingsEntryInput & { id: number; basis: string | null; verifiedBy: string | null; verifiedDate: string | null })[]> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT s.id, s.project_id, s.period, s.kind, s.amount, s.basis, s.verified_by, s.verified_date
     FROM savings_entries s JOIN projects p ON p.id = s.project_id
     WHERE ${projectId ? 's.project_id = ?' : "p.status <> 'cancelled'"} ORDER BY s.period, s.kind`,
    projectId ? [projectId] : [],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    projectId: Number(r.project_id),
    period: String(r.period),
    kind: r.kind as 'estimated' | 'verified',
    amount: Number(r.amount),
    basis: (r.basis as string | null) ?? null,
    verifiedBy: (r.verified_by as string | null) ?? null,
    verifiedDate: (r.verified_date as string | null) ?? null,
  }));
}

export async function listProjects(db: DbAdapter, q: { search?: string; statuses?: string[]; tolerance?: number } = {}, today = todayISO()): Promise<ProjectRow[]> {
  // Schedule tolerance comes from the calculation rules (Settings > Calculation rules).
  const tolerance = q.tolerance ?? parseCalcConfig(await getRawSetting(db, SETTING_KEYS.calcConfig)).schedule.tolerance;
  const where = ['1 = 1'];
  const params: SqlValue[] = [today];
  if (q.search?.trim()) {
    const like = `%${q.search.trim()}%`;
    where.push("(p.code LIKE ? OR p.name LIKE ? OR IFNULL(o.name, '') LIKE ?)");
    params.push(like, like, like);
  }
  if (q.statuses?.length) {
    where.push(`p.status IN (${q.statuses.map(() => '?').join(', ')})`);
    params.push(...q.statuses);
  }
  const rows = await db.select<Record<string, unknown>>(
    `SELECT p.*, o.name AS owner, d.name AS department, pl.rank AS priority_rank,
            (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.status = 'done') AS ms_done,
            (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id) AS ms_total,
            (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.status IN ('pending','in_progress') AND m.due_date < ?1) AS ms_overdue,
            (SELECT m.title || '|' || IFNULL(m.due_date, '') FROM milestones m WHERE m.project_id = p.id AND m.status IN ('pending','in_progress')
              ORDER BY m.due_date IS NULL, m.due_date, m.sort_order LIMIT 1) AS next_ms,
            (SELECT COUNT(*) FROM actions a WHERE a.project_id = p.id AND a.status NOT IN ('completed','cancelled')) AS actions_open,
            (SELECT COUNT(*) FROM actions a WHERE a.project_id = p.id) AS actions_total,
            (SELECT COUNT(*) FROM project_investigations pi WHERE pi.project_id = p.id) AS investigations
     FROM projects p
     LEFT JOIN owners o ON o.id = p.owner_id
     LEFT JOIN departments d ON d.id = p.department_id
     LEFT JOIN priority_levels pl ON pl.code = p.priority
     WHERE ${where.join(' AND ')}
     ORDER BY CASE p.status WHEN 'in_progress' THEN 0 WHEN 'planned' THEN 1 WHEN 'on_hold' THEN 2 WHEN 'idea' THEN 3 WHEN 'completed' THEN 4 ELSE 5 END,
              pl.rank, p.target_date`,
    params,
  );
  const savings = await listSavingsEntries(db);
  return rows.map((r) => {
    const id = Number(r.id);
    const status = r.status as ProjectStatus;
    const progress = Number(r.progress ?? 0);
    const startDate = (r.start_date as string | null) ?? null;
    const targetDate = (r.target_date as string | null) ?? null;
    const h = projectHealth({ status, progress, startDate, targetDate }, today, tolerance);
    const next = r.next_ms ? String(r.next_ms).split('|') : null;
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return {
      id,
      code: String(r.code),
      name: String(r.name),
      owner: (r.owner as string | null) ?? null,
      department: (r.department as string | null) ?? null,
      sponsor: (r.sponsor as string | null) ?? null,
      status,
      priority: String(r.priority),
      priorityRank: Number(r.priority_rank ?? 9),
      methodology: r.methodology as ProjectRow['methodology'],
      phase: (r.phase as string | null) ?? null,
      startDate,
      targetDate,
      progress,
      baselineValue: n(r.baseline_value),
      targetValue: n(r.target_value),
      actualValue: n(r.actual_value),
      metricUnit: (r.metric_unit as string | null) ?? null,
      milestonesDone: Number(r.ms_done),
      milestonesTotal: Number(r.ms_total),
      milestonesOverdue: Number(r.ms_overdue),
      nextMilestone: next ? { title: next[0] ?? '', dueDate: next[1] || null } : null,
      actionsOpen: Number(r.actions_open),
      actionsTotal: Number(r.actions_total),
      investigations: Number(r.investigations),
      savings: savingsTotals(savings.filter((s) => s.projectId === id)),
      health: h.health,
      expectedProgress: h.expected,
      isDemo: Number(r.is_demo) === 1,
    };
  });
}

export interface ProjectRecord extends ProjectEdit {
  id: number;
  code: string;
  isDemo: boolean;
}

export async function getProject(db: DbAdapter, id: number): Promise<ProjectRecord | null> {
  const r = (
    await db.select<Record<string, unknown>>(
      `SELECT p.*, o.name AS owner_name, d.name AS department_name FROM projects p
       LEFT JOIN owners o ON o.id = p.owner_id LEFT JOIN departments d ON d.id = p.department_id WHERE p.id = ?`,
      [id],
    )
  )[0];
  if (!r) return null;
  const t = (v: unknown) => (v === null || v === undefined ? null : String(v));
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  let team: string[] = [];
  try {
    team = JSON.parse(String(r.team ?? '[]')) as string[];
  } catch {
    team = [];
  }
  return {
    id: Number(r.id),
    code: String(r.code),
    name: String(r.name),
    description: t(r.description),
    objective: t(r.objective),
    sponsor: t(r.sponsor),
    ownerName: t(r.owner_name),
    team,
    departmentName: t(r.department_name),
    priority: String(r.priority),
    status: r.status as ProjectStatus,
    methodology: r.methodology as ProjectEdit['methodology'],
    phase: t(r.phase),
    startDate: t(r.start_date),
    targetDate: t(r.target_date),
    progress: Number(r.progress ?? 0),
    baselineValue: n(r.baseline_value),
    targetValue: n(r.target_value),
    actualValue: n(r.actual_value),
    metricUnit: t(r.metric_unit),
    risks: t(r.risks),
    lessonsLearned: t(r.lessons_learned),
    isDemo: Number(r.is_demo) === 1,
  };
}

function masters(p: { ownerName: string | null; departmentName: string | null }): Statement[] {
  const s: Statement[] = [];
  if (p.ownerName) s.push({ sql: 'INSERT OR IGNORE INTO owners (name) VALUES (?)', params: [p.ownerName] });
  if (p.departmentName) s.push({ sql: 'INSERT OR IGNORE INTO departments (name) VALUES (?)', params: [p.departmentName] });
  return s;
}

export async function createProject(db: DbAdapter, input: ProjectEdit): Promise<{ id: number; code: string }> {
  const v = ProjectEditSchema.parse(input);
  const s = masters(v);
  const idx =
    s.push({
      sql: `INSERT INTO projects (code, name, description, objective, sponsor, owner_id, team, department_id, priority, status, methodology, phase,
              start_date, target_date, progress, baseline_value, target_value, actual_value, metric_unit, risks, lessons_learned)
            VALUES ((SELECT printf('PRJ-%03d', value + 1) FROM id_counters WHERE name = 'project'), ?, ?, ?, ?, (SELECT id FROM owners WHERE name = ?), ?,
              (SELECT id FROM departments WHERE name = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [v.name, v.description, v.objective, v.sponsor, v.ownerName, JSON.stringify(v.team), v.departmentName, v.priority, v.status, v.methodology,
        v.phase, v.startDate, v.targetDate, v.progress, v.baselineValue, v.targetValue, v.actualValue, v.metricUnit, v.risks, v.lessonsLearned],
    }) - 1;
  s.push({ sql: "UPDATE id_counters SET value = value + 1 WHERE name = 'project'" });
  s.push({ sql: "INSERT INTO audit_logs (entity_type, entity_id, operation, summary) VALUES ('project', ?, 'create', ?)", params: [{ $insertId: idx }, `Project created: ${v.name}`] });
  const res = await db.transaction(s);
  const id = res[idx]!.lastInsertId;
  return { id, code: (await db.select<{ code: string }>('SELECT code FROM projects WHERE id = ?', [id]))[0]?.code ?? '' };
}

const FIELDS: (keyof ProjectEdit)[] = [
  'name', 'description', 'objective', 'sponsor', 'ownerName', 'team', 'departmentName', 'priority', 'status', 'methodology', 'phase', 'startDate',
  'targetDate', 'progress', 'baselineValue', 'targetValue', 'actualValue', 'metricUnit', 'risks', 'lessonsLearned',
];

/** Saves a project. Completing requires every milestone done or missed and sets progress to 100 %. */
export async function updateProject(db: DbAdapter, id: number, input: ProjectEdit): Promise<ProjectRecord> {
  const current = await getProject(db, id);
  if (!current) throw new Error('Project not found');
  const parsed = ProjectEditSchema.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join(' '));
  const next = { ...parsed.data };
  if (next.status === 'completed' && current.status !== 'completed') {
    const open = await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM milestones WHERE project_id = ? AND status IN ('pending','in_progress')", [id]);
    const n = Number(open[0]?.n ?? 0);
    if (n > 0) throw new Error(`${n === 1 ? '1 milestone is' : `${n} milestones are`} still open. Mark ${n === 1 ? 'it' : 'them'} done or missed before completing the project.`);
    next.progress = 100;
  }
  const changes = diff(current as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>, FIELDS as string[]);
  if (!changes.length) return current;
  const s = masters(next);
  s.push({
    sql: `UPDATE projects SET name = ?, description = ?, objective = ?, sponsor = ?, owner_id = (SELECT id FROM owners WHERE name = ?), team = ?,
            department_id = (SELECT id FROM departments WHERE name = ?), priority = ?, status = ?, methodology = ?, phase = ?, start_date = ?, target_date = ?,
            progress = ?, baseline_value = ?, target_value = ?, actual_value = ?, metric_unit = ?, risks = ?, lessons_learned = ?,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    params: [next.name, next.description, next.objective, next.sponsor, next.ownerName, JSON.stringify(next.team), next.departmentName, next.priority,
      next.status, next.methodology, next.phase, next.startDate, next.targetDate, next.progress, next.baselineValue, next.targetValue, next.actualValue,
      next.metricUnit, next.risks, next.lessonsLearned, id],
  });
  const op = next.status !== current.status ? 'status_change' : 'update';
  s.push(auditStatement('project', id, op, op === 'status_change' ? `Status: ${PROJECT_STATUS_LABEL[current.status]} → ${PROJECT_STATUS_LABEL[next.status]}` : `${changes.length} ${changes.length === 1 ? 'field' : 'fields'} updated`, changes));
  await db.transaction(s);
  return (await getProject(db, id))!;
}

/** Deletes a project with its milestones and savings; its actions stay, unlinked. */
export async function deleteProject(db: DbAdapter, id: number): Promise<string[]> {
  const files = (await db.select<{ stored_path: string }>("SELECT stored_path FROM attachments WHERE entity_type = 'project' AND entity_id = ?", [id])).map((r) => r.stored_path);
  const row = (await db.select<{ code: string; name: string }>('SELECT code, name FROM projects WHERE id = ?', [id]))[0];
  if (!row) throw new Error('Project not found');
  await db.transaction([{ sql: 'DELETE FROM projects WHERE id = ?', params: [id] }, auditStatement('project', id, 'delete', `Deleted ${row.code}: ${row.name}`, null)]);
  return files;
}

// Milestones -------------------------------------------------------------------------------------

export interface Milestone extends MilestoneInput {
  id: number;
  projectId: number;
  sortOrder: number;
}

export async function listMilestones(db: DbAdapter, projectId?: number): Promise<Milestone[]> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT * FROM milestones ${projectId ? 'WHERE project_id = ?' : ''} ORDER BY project_id, due_date IS NULL, due_date, sort_order`,
    projectId ? [projectId] : [],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    projectId: Number(r.project_id),
    title: String(r.title),
    dueDate: (r.due_date as string | null) ?? null,
    status: r.status as Milestone['status'],
    completedDate: (r.completed_date as string | null) ?? null,
    sortOrder: Number(r.sort_order ?? 0),
  }));
}

function normalizeMilestone(m: MilestoneInput, today: string): MilestoneInput {
  const v = MilestoneSchema.parse(m);
  return { ...v, completedDate: v.status === 'done' ? (v.completedDate ?? today) : null };
}

export async function addMilestone(db: DbAdapter, projectId: number, m: MilestoneInput, today = todayISO()): Promise<void> {
  const v = normalizeMilestone(m, today);
  await db.transaction([
    {
      sql: `INSERT INTO milestones (project_id, title, due_date, status, completed_date, sort_order)
            VALUES (?, ?, ?, ?, ?, (SELECT IFNULL(MAX(sort_order), 0) + 1 FROM milestones WHERE project_id = ?))`,
      params: [projectId, v.title, v.dueDate, v.status, v.completedDate, projectId],
    },
    auditStatement('project', projectId, 'update', `Milestone added: ${v.title}`, null),
  ]);
}

export async function updateMilestone(db: DbAdapter, id: number, m: MilestoneInput, today = todayISO()): Promise<void> {
  const v = normalizeMilestone(m, today);
  const before = (await db.select<{ project_id: number; title: string; status: string }>('SELECT project_id, title, status FROM milestones WHERE id = ?', [id]))[0];
  if (!before) throw new Error('Milestone not found');
  await db.transaction([
    { sql: 'UPDATE milestones SET title = ?, due_date = ?, status = ?, completed_date = ?, updated_at = strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\') WHERE id = ?', params: [v.title, v.dueDate, v.status, v.completedDate, id] },
    auditStatement('project', before.project_id, 'update', before.status !== v.status ? `Milestone "${v.title}": ${before.status} → ${v.status}` : `Milestone updated: ${v.title}`, null),
  ]);
}

export async function deleteMilestone(db: DbAdapter, id: number): Promise<void> {
  const before = (await db.select<{ project_id: number; title: string }>('SELECT project_id, title FROM milestones WHERE id = ?', [id]))[0];
  if (!before) return;
  await db.transaction([{ sql: 'DELETE FROM milestones WHERE id = ?', params: [id] }, auditStatement('project', before.project_id, 'update', `Milestone removed: ${before.title}`, null)]);
}

// Investigations ---------------------------------------------------------------------------------

export async function listProjectInvestigations(db: DbAdapter, projectId: number): Promise<{ id: number; code: string; title: string; status: string; impact: number }[]> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT i.id, i.code, i.title, i.status, i.financial_impact FROM project_investigations pi JOIN investigations i ON i.id = pi.investigation_id
     WHERE pi.project_id = ? ORDER BY i.id`,
    [projectId],
  );
  return rows.map((r) => ({ id: Number(r.id), code: String(r.code), title: String(r.title), status: String(r.status), impact: Number(r.financial_impact ?? 0) }));
}

export async function linkInvestigation(db: DbAdapter, projectId: number, code: string): Promise<void> {
  const inv = (await db.select<{ id: number }>('SELECT id FROM investigations WHERE code = ?', [code.trim().toUpperCase()]))[0];
  if (!inv) throw new Error(`Investigation ${code} not found`);
  await db.transaction([
    { sql: 'INSERT OR IGNORE INTO project_investigations (project_id, investigation_id) VALUES (?, ?)', params: [projectId, inv.id] },
    auditStatement('project', projectId, 'update', `Investigation ${code.trim().toUpperCase()} linked`, null),
  ]);
}

export async function unlinkInvestigation(db: DbAdapter, projectId: number, investigationId: number): Promise<void> {
  await db.transaction([
    { sql: 'DELETE FROM project_investigations WHERE project_id = ? AND investigation_id = ?', params: [projectId, investigationId] },
    auditStatement('project', projectId, 'update', 'Investigation unlinked', null),
  ]);
}

// Savings ----------------------------------------------------------------------------------------

/**
 * Records the estimated or verified savings of a month. One row per project, month and kind
 * (the database enforces it), so a month can never be counted twice.
 */
export async function saveSavingsEntry(db: DbAdapter, projectId: number, input: SavingsInput): Promise<void> {
  const v = SavingsEntrySchema.parse(input);
  const existing = (await db.select<{ id: number; amount: number }>('SELECT id, amount FROM savings_entries WHERE project_id = ? AND period = ? AND kind = ?', [projectId, v.period, v.kind]))[0];
  const verifiedDate = v.kind === 'verified' ? v.verifiedDate : null;
  const verifiedBy = v.kind === 'verified' ? v.verifiedBy : null;
  await db.transaction([
    existing
      ? {
          sql: "UPDATE savings_entries SET amount = ?, basis = ?, verified_by = ?, verified_date = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
          params: [v.amount, v.basis, verifiedBy, verifiedDate, existing.id],
        }
      : {
          sql: 'INSERT INTO savings_entries (project_id, period, kind, amount, basis, verified_by, verified_date) VALUES (?, ?, ?, ?, ?, ?, ?)',
          params: [projectId, v.period, v.kind, v.amount, v.basis, verifiedBy, verifiedDate],
        },
    auditStatement('project', projectId, 'update', `${v.kind === 'verified' ? 'Verified' : 'Estimated'} savings ${v.period}: ${existing ? `${existing.amount} → ` : ''}${v.amount}`, null),
  ]);
}

export async function deleteSavingsEntry(db: DbAdapter, id: number): Promise<void> {
  const row = (await db.select<{ project_id: number; period: string; kind: string }>('SELECT project_id, period, kind FROM savings_entries WHERE id = ?', [id]))[0];
  if (!row) return;
  await db.transaction([
    { sql: 'DELETE FROM savings_entries WHERE id = ?', params: [id] },
    auditStatement('project', row.project_id, 'update', `${row.kind} savings ${row.period} removed`, null),
  ]);
}
