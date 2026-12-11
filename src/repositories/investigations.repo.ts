import type { DbAdapter, SqlValue, Statement } from '@/database/adapter';
import { NewInvestigationSchema, type NewInvestigation } from '@/validators/investigation.schema';
import { auditStatement, diff } from './entity.repo';
import {
  AnalysisSchema,
  InvestigationEditSchema,
  type InvestigationAnalysis,
  type InvestigationEdit,
  type InvestigationStatus,
} from '@/validators/improvement.schema';
import { todayISO } from '@/utils/dates';


export interface PriorityLevel {
  code: string;
  label: string;
  rank: number;
}

export async function listPriorities(db: DbAdapter): Promise<PriorityLevel[]> {
  return db.select<PriorityLevel>('SELECT code, label, rank FROM priority_levels WHERE is_active = 1 ORDER BY rank');
}

export async function listOwnerNames(db: DbAdapter): Promise<string[]> {
  return (await db.select<{ name: string }>('SELECT name FROM owners WHERE is_active = 1 ORDER BY name')).map((r) => r.name);
}

/** Creates an investigation (code from the shared counter) with its linked orders and an audit entry. */
export async function createInvestigation(db: DbAdapter, input: NewInvestigation): Promise<{ id: number; code: string }> {
  const v = NewInvestigationSchema.parse(input);
  const s: Statement[] = [];
  const owner = v.ownerName && v.ownerName.length ? v.ownerName : null;
  if (owner) s.push({ sql: 'INSERT OR IGNORE INTO owners (name) VALUES (?)', params: [owner] });
  const idx =
    s.push({
      sql: `INSERT INTO investigations (code, title, program_id, subprogram_id, machine_id, defect_id, problem_description,
              financial_impact, recurrence, detection_date, owner_id, priority, status, due_date, source_type)
            VALUES ((SELECT printf('INV-%04d', value + 1) FROM id_counters WHERE name = 'investigation'),
              ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT id FROM owners WHERE name = ?), ?, 'new', ?, ?)`,
      params: [v.title, v.programId, v.subprogramId, v.machineId, v.defectId, v.problemDescription, v.financialImpact, v.recurrence,
        v.detectionDate, owner, v.priority, v.dueDate, v.sourceType],
    }) - 1;
  const ref: SqlValue = { $insertId: idx };
  s.push({ sql: "UPDATE id_counters SET value = value + 1 WHERE name = 'investigation'" });
  for (let i = 0; i < v.orderIds.length; i += 300) {
    const part = v.orderIds.slice(i, i + 300);
    s.push({
      sql: `INSERT OR IGNORE INTO investigation_orders (investigation_id, production_order_id) VALUES ${part.map(() => '(?, ?)').join(', ')}`,
      params: part.flatMap((o) => [ref, o]),
    });
  }
  s.push({
    sql: "INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes) VALUES ('investigation', ?, 'create', ?, ?)",
    params: [ref, `Investigation created: ${v.title}`, JSON.stringify({ ...v, orderIds: v.orderIds.length })],
  });
  const results = await db.transaction(s);
  const id = results[idx]!.lastInsertId;
  const row = await db.select<{ code: string }>('SELECT code FROM investigations WHERE id = ?', [id]);
  return { id, code: row[0]?.code ?? '' };
}

// ------------------------------------------------------------------------------------------------
// Phase 3: list, detail, update, delete, linked orders
// ------------------------------------------------------------------------------------------------


export interface InvestigationListQuery {
  search?: string;
  statuses?: string[];
  priorities?: string[];
  openOnly?: boolean;
}

export interface InvestigationRow {
  id: number;
  code: string;
  title: string;
  program: string | null;
  machine: string | null;
  defect: string | null;
  owner: string | null;
  priority: string;
  priorityRank: number;
  status: InvestigationStatus;
  financialImpact: number;
  recurrence: string;
  detectionDate: string;
  dueDate: string | null;
  closureDate: string | null;
  actionsOpen: number;
  actionsTotal: number;
  actionsOverdue: number;
  orders: number;
  isDemo: boolean;
  /** TBP step the team is on (1–8) and the blocking reason, if any. */
  tbpStep: number;
  blockedReason: string | null;
}

export async function listInvestigations(db: DbAdapter, q: InvestigationListQuery, today = todayISO()): Promise<InvestigationRow[]> {
  const where: string[] = ['1 = 1'];
  const params: SqlValue[] = [];
  if (q.search?.trim()) {
    const like = `%${q.search.trim()}%`;
    where.push('(i.code LIKE ? OR i.title LIKE ? OR IFNULL(p.code, \'\') LIKE ? OR IFNULL(d.code, \'\') LIKE ?)');
    params.push(like, like, like, like);
  }
  if (q.statuses?.length) {
    where.push(`i.status IN (${q.statuses.map(() => '?').join(', ')})`);
    params.push(...q.statuses);
  }
  if (q.priorities?.length) {
    where.push(`i.priority IN (${q.priorities.map(() => '?').join(', ')})`);
    params.push(...q.priorities);
  }
  if (q.openOnly) where.push("i.status <> 'closed'");
  const rows = await db.select<Record<string, unknown>>(
    `SELECT i.*, p.code AS program, m.code AS machine, d.code AS defect, o.name AS owner, pl.rank AS priority_rank,
            (SELECT COUNT(*) FROM actions a WHERE a.investigation_id = i.id) AS actions_total,
            (SELECT COUNT(*) FROM actions a WHERE a.investigation_id = i.id AND a.status NOT IN ('completed','cancelled')) AS actions_open,
            (SELECT COUNT(*) FROM actions a WHERE a.investigation_id = i.id AND a.status NOT IN ('completed','cancelled') AND a.due_date < ?) AS actions_overdue,
            (SELECT COUNT(*) FROM investigation_orders io WHERE io.investigation_id = i.id) AS orders
     FROM investigations i
     LEFT JOIN programs p ON p.id = i.program_id
     LEFT JOIN machines m ON m.id = i.machine_id
     LEFT JOIN defects d ON d.id = i.defect_id
     LEFT JOIN owners o ON o.id = i.owner_id
     LEFT JOIN priority_levels pl ON pl.code = i.priority
     WHERE ${where.join(' AND ')}
     ORDER BY CASE WHEN i.status = 'closed' THEN 1 ELSE 0 END, pl.rank, i.due_date IS NULL, i.due_date, i.id DESC`,
    [today, ...params],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    code: String(r.code),
    title: String(r.title),
    program: (r.program as string | null) ?? null,
    machine: (r.machine as string | null) ?? null,
    defect: (r.defect as string | null) ?? null,
    owner: (r.owner as string | null) ?? null,
    priority: String(r.priority),
    priorityRank: Number(r.priority_rank ?? 9),
    status: r.status as InvestigationStatus,
    financialImpact: Number(r.financial_impact ?? 0),
    recurrence: String(r.recurrence),
    detectionDate: String(r.detection_date),
    dueDate: (r.due_date as string | null) ?? null,
    closureDate: (r.closure_date as string | null) ?? null,
    actionsOpen: Number(r.actions_open),
    actionsTotal: Number(r.actions_total),
    actionsOverdue: Number(r.actions_overdue),
    orders: Number(r.orders),
    isDemo: Number(r.is_demo) === 1,
    tbpStep: Number(r.tbp_step ?? 1),
    blockedReason: (r.blocked_reason as string | null) ?? null,
  }));
}

export interface InvestigationRecord extends InvestigationEdit {
  id: number;
  code: string;
  sourceType: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

function parseAnalysis(raw: unknown): InvestigationAnalysis {
  try {
    const parsed = AnalysisSchema.safeParse(typeof raw === 'string' ? JSON.parse(raw) : raw);
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export async function getInvestigation(db: DbAdapter, id: number): Promise<InvestigationRecord | null> {
  const rows = await db.select<Record<string, unknown>>(
    'SELECT i.*, o.name AS owner_name FROM investigations i LEFT JOIN owners o ON o.id = i.owner_id WHERE i.id = ?',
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
    programId: n(r.program_id),
    subprogramId: n(r.subprogram_id),
    machineId: n(r.machine_id),
    defectId: n(r.defect_id),
    problemDescription: t(r.problem_description),
    financialImpact: Number(r.financial_impact ?? 0),
    recurrence: r.recurrence as InvestigationEdit['recurrence'],
    detectionDate: String(r.detection_date),
    ownerName: t(r.owner_name),
    priority: String(r.priority),
    status: r.status as InvestigationStatus,
    rootCause: t(r.root_cause),
    containmentAction: t(r.containment_action),
    correctiveAction: t(r.corrective_action),
    preventiveAction: t(r.preventive_action),
    validationCriteria: t(r.validation_criteria),
    validationResults: t(r.validation_results),
    dueDate: t(r.due_date),
    closureDate: t(r.closure_date),
    analysis: parseAnalysis(r.analysis),
    sourceType: String(r.source_type),
    isDemo: Number(r.is_demo) === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

const EDIT_FIELDS: (keyof InvestigationEdit)[] = [
  'title', 'programId', 'subprogramId', 'machineId', 'defectId', 'problemDescription', 'financialImpact', 'recurrence', 'detectionDate',
  'ownerName', 'priority', 'status', 'rootCause', 'containmentAction', 'correctiveAction', 'preventiveAction', 'validationCriteria',
  'validationResults', 'dueDate', 'closureDate', 'analysis',
];

/**
 * Saves an investigation. Business rules: closing needs validation results and no open actions
 * (closure date defaults to today); editing a closed investigation reopens it.
 */
export async function updateInvestigation(db: DbAdapter, id: number, input: InvestigationEdit, today = todayISO()): Promise<InvestigationRecord> {
  const current = await getInvestigation(db, id);
  if (!current) throw new Error('Investigation not found');
  const next = InvestigationEditSchema.parse(input);
  let operation: 'update' | 'status_change' | 'reopen' = 'update';
  if (next.status === 'closed') {
    if (!next.validationResults?.trim()) throw new Error('Record the validation results before closing the investigation.');
    const open = await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM actions WHERE investigation_id = ? AND status NOT IN ('completed','cancelled')", [id]);
    if (Number(open[0]?.n ?? 0) > 0) throw new Error(`${open[0]?.n} linked actions are still open. Complete or cancel them before closing.`);
    next.closureDate = next.closureDate ?? today;
  } else {
    if (current.status === 'closed') {
      next.status = 'reopened';
      operation = 'reopen';
    }
    next.closureDate = null;
  }
  if (operation === 'update' && next.status !== current.status) operation = 'status_change';
  const changes = diff(current as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>, EDIT_FIELDS as string[]);
  if (!changes.length) return current;
  const owner = next.ownerName?.trim() || null;
  const s: Statement[] = [];
  if (owner) s.push({ sql: 'INSERT OR IGNORE INTO owners (name) VALUES (?)', params: [owner] });
  s.push({
    sql: `UPDATE investigations SET title = ?, program_id = ?, subprogram_id = ?, machine_id = ?, defect_id = ?, problem_description = ?,
            financial_impact = ?, recurrence = ?, detection_date = ?, owner_id = (SELECT id FROM owners WHERE name = ?), priority = ?, status = ?,
            root_cause = ?, containment_action = ?, corrective_action = ?, preventive_action = ?, validation_criteria = ?, validation_results = ?,
            due_date = ?, closure_date = ?, analysis = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
          WHERE id = ?`,
    params: [next.title, next.programId, next.subprogramId, next.machineId, next.defectId, next.problemDescription, next.financialImpact,
      next.recurrence, next.detectionDate, owner, next.priority, next.status, next.rootCause, next.containmentAction, next.correctiveAction,
      next.preventiveAction, next.validationCriteria, next.validationResults, next.dueDate, next.closureDate, JSON.stringify(next.analysis), id],
  });
  const summary =
    operation === 'reopen' ? 'Investigation reopened' : operation === 'status_change' ? `Status: ${current.status} → ${next.status}` : `${changes.length} field(s) updated`;
  s.push(auditStatement('investigation', id, operation, summary, changes.map((c) => (c.field === 'analysis' ? { field: 'analysis', from: '…', to: '…' } : c))));
  await db.transaction(s);
  return (await getInvestigation(db, id))!;
}

/** Deletes an investigation; its actions stay (unlinked). Returns attachment paths to delete from disk. */
export async function deleteInvestigation(db: DbAdapter, id: number): Promise<string[]> {
  const files = (await db.select<{ stored_path: string }>("SELECT stored_path FROM attachments WHERE entity_type = 'investigation' AND entity_id = ?", [id])).map((r) => r.stored_path);
  const row = (await db.select<{ code: string; title: string }>('SELECT code, title FROM investigations WHERE id = ?', [id]))[0];
  if (!row) throw new Error('Investigation not found');
  await db.transaction([
    { sql: 'DELETE FROM investigations WHERE id = ?', params: [id] },
    auditStatement('investigation', id, 'delete', `Deleted ${row.code}: ${row.title}`, null),
  ]);
  return files;
}

export interface LinkedOrder {
  id: number;
  orderNumber: string;
  date: string;
  program: string;
  machine: string;
  net: number;
}

export async function listInvestigationOrders(db: DbAdapter, id: number): Promise<LinkedOrder[]> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT po.id, po.order_number, po.production_date, p.code AS program, m.code AS machine,
            (SELECT IFNULL(SUM(net_workloss), 0) FROM workloss_records WHERE production_order_id = po.id) AS net
     FROM investigation_orders io JOIN production_orders po ON po.id = io.production_order_id
     JOIN programs p ON p.id = po.program_id JOIN machines m ON m.id = po.machine_id
     WHERE io.investigation_id = ? ORDER BY po.production_date DESC`,
    [id],
  );
  return rows.map((r) => ({ id: Number(r.id), orderNumber: String(r.order_number), date: String(r.production_date), program: String(r.program), machine: String(r.machine), net: Number(r.net) }));
}

export async function linkOrderByNumber(db: DbAdapter, investigationId: number, orderNumber: string): Promise<void> {
  const order = (await db.select<{ id: number }>('SELECT id FROM production_orders WHERE order_number = ?', [orderNumber.trim()]))[0];
  if (!order) throw new Error(`Order ${orderNumber} is not in the database`);
  await db.transaction([
    { sql: 'INSERT OR IGNORE INTO investigation_orders (investigation_id, production_order_id) VALUES (?, ?)', params: [investigationId, order.id] },
    auditStatement('investigation', investigationId, 'update', `Order ${orderNumber.trim()} linked`, null),
  ]);
}

export async function unlinkOrder(db: DbAdapter, investigationId: number, orderId: number): Promise<void> {
  await db.transaction([
    { sql: 'DELETE FROM investigation_orders WHERE investigation_id = ? AND production_order_id = ?', params: [investigationId, orderId] },
    auditStatement('investigation', investigationId, 'update', 'Order unlinked', null),
  ]);
}
