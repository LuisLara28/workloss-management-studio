import type { DbAdapter, SqlValue, Statement } from '@/database/adapter';
import { covers, targetStatus, type TargetRecord } from '@/services/targets.service';
import { shiftISO, todayISO } from '@/utils/dates';
import { PerformanceTargetSchema, TARGET_SCOPE_LABEL, type PerformanceTargetInput, type TargetScope, type TargetStatus } from '@/validators/targets.schema';
import { auditStatement, diff } from './entity.repo';

const ENTITY = 'performance_target';
const pct = (r: number) => `${(r * 100).toFixed(2)} %`;

export interface TargetRow extends TargetRecord {
  status: TargetStatus;
  /** Machine, class or program code; null for plant. */
  scopeName: string | null;
  updatedAt: string;
}

type Raw = {
  id: number;
  name: string;
  target_rate: number;
  scope_type: TargetScope;
  scope_id: number | null;
  effective_from: string;
  effective_to: string | null;
  fiscal_year: number | null;
  comments: string | null;
  updated_at: string;
  scope_name: string | null;
};

const SELECT = `
  SELECT t.*, CASE t.scope_type
      WHEN 'machine' THEN (SELECT code FROM machines WHERE id = t.scope_id)
      WHEN 'class' THEN (SELECT code FROM workloss_classes WHERE id = t.scope_id)
      WHEN 'program' THEN (SELECT code FROM programs WHERE id = t.scope_id)
    END AS scope_name
  FROM performance_targets t`;

function toRecord(r: Raw): TargetRecord {
  return {
    id: Number(r.id),
    name: r.name,
    targetRate: Number(r.target_rate),
    scopeType: r.scope_type,
    scopeId: r.scope_id === null ? null : Number(r.scope_id),
    effectiveFrom: r.effective_from,
    effectiveTo: r.effective_to,
    fiscalYear: r.fiscal_year === null ? null : Number(r.fiscal_year),
    comments: r.comments,
  };
}

/** All targets, ordered by scope and start date. Used by the evaluation service and by Settings. */
export async function listTargets(db: DbAdapter, today = todayISO()): Promise<TargetRow[]> {
  const rows = await db.select<Raw>(`${SELECT} ORDER BY CASE t.scope_type WHEN 'plant' THEN 0 WHEN 'machine' THEN 1 WHEN 'class' THEN 2 ELSE 3 END, scope_name, t.effective_from DESC`);
  return rows.map((r) => ({ ...toRecord(r), status: targetStatus(toRecord(r), today), scopeName: r.scope_name, updatedAt: r.updated_at }));
}

export async function getTarget(db: DbAdapter, id: number, today = todayISO()): Promise<TargetRow | null> {
  const rows = await db.select<Raw>(`${SELECT} WHERE t.id = ?`, [id]);
  const r = rows[0];
  return r ? { ...toRecord(r), status: targetStatus(toRecord(r), today), scopeName: r.scope_name, updatedAt: r.updated_at } : null;
}

const scopeLabel = (t: { scopeType: TargetScope; scopeName?: string | null }) =>
  t.scopeType === 'plant' ? 'Plant' : `${TARGET_SCOPE_LABEL[t.scopeType]} ${t.scopeName ?? ''}`.trim();
const range = (t: { effectiveFrom: string; effectiveTo: string | null }) => `${t.effectiveFrom} – ${t.effectiveTo ?? 'open'}`;

async function assertScopeExists(db: DbAdapter, t: PerformanceTargetInput): Promise<void> {
  if (t.scopeType === 'plant') return;
  const table = t.scopeType === 'machine' ? 'machines' : t.scopeType === 'class' ? 'workloss_classes' : 'programs';
  const rows = await db.select(`SELECT 1 FROM ${table} WHERE id = ?`, [t.scopeId]);
  if (!rows.length) throw new Error(`The selected ${t.scopeType} does not exist.`);
}

async function overlapping(db: DbAdapter, t: PerformanceTargetInput, exceptId: number | null): Promise<TargetRow[]> {
  const all = await listTargets(db);
  return all.filter(
    (x) =>
      x.id !== exceptId &&
      x.scopeType === t.scopeType &&
      x.scopeId === t.scopeId &&
      x.effectiveFrom <= (t.effectiveTo ?? '9999-12-31') &&
      t.effectiveFrom <= (x.effectiveTo ?? '9999-12-31'),
  );
}

export interface CreateTargetOptions {
  /**
   * When the only conflict is a target of the same scope that started earlier and is still open (or ends later),
   * end it the day before the new target starts instead of rejecting. This is how a new target is scheduled
   * without editing past values.
   */
  endPrevious?: boolean;
}

export async function createTarget(db: DbAdapter, input: PerformanceTargetInput, opts: CreateTargetOptions = {}): Promise<TargetRow> {
  const t = PerformanceTargetSchema.parse(input);
  await assertScopeExists(db, t);
  const conflicts = await overlapping(db, t, null);
  const statements: Statement[] = [];
  if (conflicts.length) {
    const closable = conflicts.length === 1 && conflicts[0]!.effectiveFrom < t.effectiveFrom ? conflicts[0]! : null;
    if (!opts.endPrevious || !closable) {
      const c = conflicts[0]!;
      throw new Error(
        `Overlaps “${c.name}” (${scopeLabel(c)}, ${range(c)}). ${
          closable ? 'Choose to end it the day before, or change the dates.' : 'Change the dates so periods of the same scope do not overlap.'
        }`,
      );
    }
    const end = shiftISO(t.effectiveFrom, -1);
    statements.push(
      { sql: "UPDATE performance_targets SET effective_to = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", params: [end, closable.id] },
      auditStatement(ENTITY, closable.id, 'update', `Ended on ${end} because a new target starts on ${t.effectiveFrom}`, [
        { field: 'effectiveTo', from: closable.effectiveTo, to: end },
      ]),
    );
  }
  const insertIdx =
    statements.push({
      sql: `INSERT INTO performance_targets (name, target_rate, scope_type, scope_id, effective_from, effective_to, fiscal_year, comments)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [t.name, t.targetRate, t.scopeType, t.scopeId, t.effectiveFrom, t.effectiveTo, t.fiscalYear, t.comments || null],
    }) - 1;
  statements.push({
    sql: 'INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes) VALUES (?, ?, ?, ?, ?)',
    params: [ENTITY, { $insertId: insertIdx }, 'create', `${t.name}: ${pct(t.targetRate)} from ${t.effectiveFrom}`, JSON.stringify(t)] as SqlValue[],
  });
  const res = await db.transaction(statements);
  const id = Number(res[insertIdx]?.lastInsertId);
  return (await getTarget(db, id))!;
}

/**
 * Edits a target without rewriting history: once a target has applied (effective from ≤ today), its percentage,
 * scope and start date are locked; only the end date, name, fiscal year and comments can change.
 * To change the percentage from a date on, schedule a new target.
 */
export async function updateTarget(db: DbAdapter, id: number, input: PerformanceTargetInput, today = todayISO()): Promise<TargetRow> {
  const current = await getTarget(db, id, today);
  if (!current) throw new Error('Target not found.');
  const t = PerformanceTargetSchema.parse(input);
  if (current.effectiveFrom <= today) {
    const locked = current.targetRate !== t.targetRate || current.scopeType !== t.scopeType || current.scopeId !== t.scopeId || current.effectiveFrom !== t.effectiveFrom;
    if (locked) {
      throw new Error(
        'This target has already been applied, so its percentage, scope and start date are kept for past evaluations. Schedule a new target from the date the change starts.',
      );
    }
    if (t.effectiveTo !== null && t.effectiveTo < shiftISO(today, -1) && t.effectiveTo !== current.effectiveTo) {
      throw new Error('The end date can not be moved further into the past than yesterday, so past evaluations stay as they were.');
    }
  }
  await assertScopeExists(db, t);
  const conflicts = await overlapping(db, t, id);
  if (conflicts.length) {
    const c = conflicts[0]!;
    throw new Error(`Overlaps “${c.name}” (${scopeLabel(c)}, ${range(c)}). Change the dates so periods of the same scope do not overlap.`);
  }
  const changes = diff(current as unknown as Record<string, unknown>, t as unknown as Record<string, unknown>, [
    'name', 'targetRate', 'scopeType', 'scopeId', 'effectiveFrom', 'effectiveTo', 'fiscalYear', 'comments',
  ]);
  if (!changes.length) return current;
  await db.transaction([
    {
      sql: `UPDATE performance_targets SET name = ?, target_rate = ?, scope_type = ?, scope_id = ?, effective_from = ?, effective_to = ?,
              fiscal_year = ?, comments = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      params: [t.name, t.targetRate, t.scopeType, t.scopeId, t.effectiveFrom, t.effectiveTo, t.fiscalYear, t.comments || null, id],
    },
    auditStatement(ENTITY, id, 'update', `${changes.length} ${changes.length === 1 ? 'field' : 'fields'} updated`, changes),
  ]);
  return (await getTarget(db, id, today))!;
}

/** Ends an active target on `endDate` (default today). Past evaluations keep using it up to that date. */
export async function endTarget(db: DbAdapter, id: number, endDate = todayISO(), today = todayISO()): Promise<TargetRow> {
  const current = await getTarget(db, id, today);
  if (!current) throw new Error('Target not found.');
  if (current.status !== 'active') throw new Error('Only an active target can be ended. Scheduled targets can be deleted.');
  return updateTarget(db, id, { ...current, effectiveTo: endDate }, today);
}

/** Deletes a scheduled target. Targets that already applied can only be ended, so history never changes. */
export async function deleteTarget(db: DbAdapter, id: number, today = todayISO()): Promise<void> {
  const current = await getTarget(db, id, today);
  if (!current) return;
  if (current.status !== 'scheduled') throw new Error('Only scheduled targets can be deleted. End an active target instead, so past evaluations do not change.');
  await db.transaction([
    { sql: 'DELETE FROM performance_targets WHERE id = ?', params: [id] },
    auditStatement(ENTITY, id, 'delete', `${current.name} (${pct(current.targetRate)}, ${range(current)}) deleted before it started`, null),
  ]);
}

/** Target in effect for the plant on a date; convenience for single-value tiles. */
export async function plantTargetOn(db: DbAdapter, date: string): Promise<TargetRecord | null> {
  return (await listTargets(db)).find((t) => t.scopeType === 'plant' && covers(t, date)) ?? null;
}
