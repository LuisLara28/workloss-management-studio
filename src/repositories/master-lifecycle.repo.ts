/**
 * Master data lifecycle: dependency view, archive and restore, safe delete, effective dates and program merges.
 *
 * Rules:
 * - history is never rewritten silently: a merge moves references in one transaction, records every moved id in
 *   master_merges and can be undone; the merged program stays as an archived record pointing at the survivor;
 * - delete is only allowed for records nothing refers to (by id or by code); everything else is archived instead;
 * - demo records are read-only, as in the rest of Master data;
 * - every change writes audit_logs.
 */
import { z } from 'zod';
import type { DbAdapter, SqlValue, Statement } from '@/database/adapter';
import { auditStatement } from './entity.repo';

export type LifecycleEntity = 'program' | 'machine' | 'owner' | 'department';

interface Reference {
  label: string;
  /** SQL returning one row with column n, with ? bound to the record's id (or its code when byCode). */
  sql: string;
  byCode?: boolean;
}

const TABLE: Record<LifecycleEntity, string> = { program: 'programs', machine: 'machines', owner: 'owners', department: 'departments' };

const REFERENCES: Record<LifecycleEntity, Reference[]> = {
  program: [
    { label: 'Production orders', sql: 'SELECT COUNT(*) AS n FROM production_orders WHERE program_id = ?' },
    { label: 'Subprograms', sql: 'SELECT COUNT(*) AS n FROM subprograms WHERE program_id = ?' },
    { label: 'Investigations', sql: 'SELECT COUNT(*) AS n FROM investigations WHERE program_id = ?' },
    { label: 'Actions', sql: 'SELECT COUNT(*) AS n FROM actions WHERE program_id = ?' },
    { label: 'Workloss targets', sql: "SELECT COUNT(*) AS n FROM workloss_targets WHERE scope_type = 'program' AND scope_id = ?" },
    { label: 'Performance targets', sql: "SELECT COUNT(*) AS n FROM performance_targets WHERE scope_type = 'program' AND scope_id = ?" },
    { label: 'Programs merged into it', sql: 'SELECT COUNT(*) AS n FROM programs WHERE merged_into_id = ?' },
    { label: 'Productivity rolls (by code)', sql: 'SELECT COUNT(*) AS n FROM prod_fact_rolls WHERE upper(trim(program)) = upper(trim(?))', byCode: true },
  ],
  machine: [
    { label: 'Production orders', sql: 'SELECT COUNT(*) AS n FROM production_orders WHERE machine_id = ?' },
    { label: 'Investigations', sql: 'SELECT COUNT(*) AS n FROM investigations WHERE machine_id = ?' },
    { label: 'Actions', sql: 'SELECT COUNT(*) AS n FROM actions WHERE machine_id = ?' },
    { label: 'Workloss targets', sql: "SELECT COUNT(*) AS n FROM workloss_targets WHERE scope_type = 'machine' AND scope_id = ?" },
    { label: 'Performance targets', sql: "SELECT COUNT(*) AS n FROM performance_targets WHERE scope_type = 'machine' AND scope_id = ?" },
    { label: 'Crew schedule (by code)', sql: 'SELECT COUNT(*) AS n FROM shift_crew_schedule WHERE upper(trim(machine)) = upper(trim(?))', byCode: true },
    { label: 'OEE rows (by code)', sql: 'SELECT COUNT(*) AS n FROM prod_fact_oee WHERE upper(trim(machine)) = upper(trim(?))', byCode: true },
    { label: 'Productivity rolls (by code)', sql: 'SELECT COUNT(*) AS n FROM prod_fact_rolls WHERE upper(trim(machine)) = upper(trim(?))', byCode: true },
    { label: 'Downtime events (by code)', sql: 'SELECT COUNT(*) AS n FROM prod_fact_events WHERE upper(trim(machine)) = upper(trim(?))', byCode: true },
  ],
  owner: [
    { label: 'Investigations', sql: 'SELECT COUNT(*) AS n FROM investigations WHERE owner_id = ?' },
    { label: 'Projects', sql: 'SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?' },
    { label: 'Actions', sql: 'SELECT COUNT(*) AS n FROM actions WHERE owner_id = ?' },
  ],
  department: [
    { label: 'Owners', sql: 'SELECT COUNT(*) AS n FROM owners WHERE department_id = ?' },
    { label: 'Projects', sql: 'SELECT COUNT(*) AS n FROM projects WHERE department_id = ?' },
    { label: 'Actions', sql: 'SELECT COUNT(*) AS n FROM actions WHERE department_id = ?' },
  ],
};

export interface Dependency {
  label: string;
  count: number;
}

async function tableExists(db: DbAdapter, sql: string): Promise<boolean> {
  const table = /FROM (\w+)/.exec(sql)?.[1];
  if (!table) return true;
  const r = await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?", [table]);
  return Number(r[0]?.n ?? 0) > 0;
}

async function record(db: DbAdapter, entity: LifecycleEntity, id: number): Promise<Record<string, unknown>> {
  const r = (await db.select<Record<string, unknown>>(`SELECT * FROM ${TABLE[entity]} WHERE id = ?`, [id]))[0];
  if (!r) throw new Error('Record not found.');
  return r;
}

const codeOf = (entity: LifecycleEntity, r: Record<string, unknown>) => String(entity === 'program' || entity === 'machine' ? r.code : r.name);

/** What refers to a record, by id and by code. Tables that do not exist in this database count as zero. */
export async function dependencies(db: DbAdapter, entity: LifecycleEntity, id: number): Promise<Dependency[]> {
  const r = await record(db, entity, id);
  const out: Dependency[] = [];
  for (const ref of REFERENCES[entity]) {
    if (!(await tableExists(db, ref.sql))) continue;
    const [row] = await db.select<{ n: number }>(ref.sql, [ref.byCode ? codeOf(entity, r) : id]);
    out.push({ label: ref.label, count: Number(row?.n ?? 0) });
  }
  return out;
}

function assertNotDemo(r: Record<string, unknown>) {
  if (Number(r.is_demo) === 1) throw new Error('Demo records are read-only. Remove the demo data or add your own record.');
}

/** Archived records are hidden from pickers and filters; their history keeps counting in every figure. */
export async function setArchived(db: DbAdapter, entity: LifecycleEntity, id: number, archived: boolean): Promise<void> {
  const r = await record(db, entity, id);
  assertNotDemo(r);
  if (!archived && entity === 'program' && r.merged_into_id != null) throw new Error('This program was merged into another one. Undo the merge to restore it.');
  await db.transaction([
    { sql: `UPDATE ${TABLE[entity]} SET is_active = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, params: [archived ? 0 : 1, id] },
    auditStatement(entity, id, 'status_change', `${label(entity)} ${archived ? 'archived' : 'restored'}: ${codeOf(entity, r)}`, { archived }),
  ]);
}

const label = (e: LifecycleEntity) => e[0]!.toUpperCase() + e.slice(1);

/** Deletes a record only when nothing refers to it. The removed row is kept whole in the audit log. */
export async function safeDelete(db: DbAdapter, entity: LifecycleEntity, id: number): Promise<void> {
  const r = await record(db, entity, id);
  assertNotDemo(r);
  const used = (await dependencies(db, entity, id)).filter((d) => d.count > 0);
  if (used.length) {
    throw new Error(`${label(entity)} ${codeOf(entity, r)} is still used (${used.map((d) => `${d.label}: ${d.count}`).join(', ')}). Archive it instead${entity === 'program' ? ', or merge it into another program' : ''}.`);
  }
  await db.transaction([
    { sql: `DELETE FROM ${TABLE[entity]} WHERE id = ?`, params: [id] },
    auditStatement(entity, id, 'delete', `${label(entity)} deleted: ${codeOf(entity, r)}`, r),
  ]);
}

export const EffectiveDatesSchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: 'The effective period ends before it starts.' });

export async function setEffectiveDates(db: DbAdapter, entity: 'program' | 'machine', id: number, input: z.input<typeof EffectiveDatesSchema>): Promise<void> {
  const v = EffectiveDatesSchema.parse(input);
  const r = await record(db, entity, id);
  assertNotDemo(r);
  await db.transaction([
    { sql: `UPDATE ${TABLE[entity]} SET effective_from = ?, effective_to = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, params: [v.from, v.to, id] },
    auditStatement(entity, id, 'update', `${label(entity)} effective dates: ${codeOf(entity, r)} ${v.from ?? '…'} – ${v.to ?? '…'}`, v),
  ]);
}

// ── Programs ────────────────────────────────────────────────────────────────

export const ProgramEditSchema = z.object({
  name: z.string().trim().max(160).nullable(),
  customer: z.string().trim().max(160).nullable(),
  notes: z.string().trim().max(2000).nullable(),
});

export interface ProgramRow {
  id: number;
  code: string;
  name: string | null;
  customer: string | null;
  notes: string | null;
  active: boolean;
  isDemo: boolean;
  mergedIntoId: number | null;
  mergedIntoCode: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  orders: number;
  firstDay: string | null;
  lastDay: string | null;
  /** Orders produced outside the effective dates. */
  outsideEffective: number;
}

export async function listProgramRows(db: DbAdapter): Promise<ProgramRow[]> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT p.*, t.code AS merged_into_code, s.orders, s.first_day, s.last_day,
       (SELECT COUNT(*) FROM production_orders o WHERE o.program_id = p.id
          AND ((p.effective_from IS NOT NULL AND o.production_date < p.effective_from) OR (p.effective_to IS NOT NULL AND o.production_date > p.effective_to))) AS outside
     FROM programs p
     LEFT JOIN programs t ON t.id = p.merged_into_id
     LEFT JOIN (SELECT program_id, COUNT(*) AS orders, MIN(production_date) AS first_day, MAX(production_date) AS last_day FROM production_orders GROUP BY program_id) s
       ON s.program_id = p.id
     ORDER BY p.is_active DESC, p.code`,
  );
  return rows.map((r) => ({
    id: Number(r.id),
    code: String(r.code),
    name: (r.name as string | null) ?? null,
    customer: (r.customer as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
    active: Number(r.is_active) === 1,
    isDemo: Number(r.is_demo) === 1,
    mergedIntoId: r.merged_into_id == null ? null : Number(r.merged_into_id),
    mergedIntoCode: (r.merged_into_code as string | null) ?? null,
    effectiveFrom: (r.effective_from as string | null) ?? null,
    effectiveTo: (r.effective_to as string | null) ?? null,
    orders: Number(r.orders ?? 0),
    firstDay: (r.first_day as string | null) ?? null,
    lastDay: (r.last_day as string | null) ?? null,
    outsideEffective: Number(r.outside ?? 0),
  }));
}

export async function updateProgram(db: DbAdapter, id: number, input: z.input<typeof ProgramEditSchema>): Promise<void> {
  const v = ProgramEditSchema.parse(input);
  const r = await record(db, 'program', id);
  assertNotDemo(r);
  const blank = (s: string | null) => (s && s.length ? s : null);
  await db.transaction([
    {
      sql: "UPDATE programs SET name = ?, customer = ?, notes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
      params: [blank(v.name), blank(v.customer), blank(v.notes), id],
    },
    auditStatement('program', id, 'update', `Program updated: ${String(r.code)}`, v),
  ]);
}

/** Ids moved by a merge, kept so it can be undone exactly. */
export interface MergeJournal {
  orders: number[];
  investigations: number[];
  actions: number[];
  /** Subprograms moved under the survivor. */
  subprograms: number[];
  /** Same-code subprograms: references re-pointed from the merged program's subprogram to the survivor's. */
  combined: { from: number; to: number; orders: number[]; investigations: number[] }[];
  /** Programs that pointed at the merged program and now point at the survivor. */
  chained: number[];
  /** Whether the merged program was active before the merge. */
  wasActive: boolean;
}

export interface MergePreview {
  source: { id: number; code: string };
  target: { id: number; code: string };
  orders: number;
  investigations: number;
  actions: number;
  subprogramsMoved: number;
  subprogramsCombined: string[];
  /** Targets stay on the merged program (periods could overlap); listed so they can be recreated. */
  targetsKept: number;
  /** Productivity rolls carry the program as text and are not changed. */
  rollsByCode: number;
  /** Production days of the two programs overlap (a hint that they really are the same program). */
  overlap: { source: [string | null, string | null]; target: [string | null, string | null] };
}

async function ids(db: DbAdapter, sql: string, params: SqlValue[]): Promise<number[]> {
  return (await db.select<{ id: number }>(sql, params)).map((r) => Number(r.id));
}

async function mergeParts(db: DbAdapter, sourceId: number, targetId: number) {
  const source = await record(db, 'program', sourceId);
  const target = await record(db, 'program', targetId);
  if (sourceId === targetId) throw new Error('Choose two different programs.');
  assertNotDemo(source);
  assertNotDemo(target);
  if (source.merged_into_id != null) throw new Error(`${String(source.code)} is already merged into another program.`);
  if (target.merged_into_id != null) throw new Error(`${String(target.code)} was merged into another program; merge into that one instead.`);
  const subs = await db.select<{ id: number; code: string }>('SELECT id, code FROM subprograms WHERE program_id = ?', [sourceId]);
  const targetSubs = new Map((await db.select<{ id: number; code: string }>('SELECT id, code FROM subprograms WHERE program_id = ?', [targetId])).map((s) => [s.code.toUpperCase(), Number(s.id)]));
  const moved = subs.filter((s) => !targetSubs.has(s.code.toUpperCase())).map((s) => Number(s.id));
  const combined: MergeJournal['combined'] = [];
  for (const s of subs) {
    const to = targetSubs.get(s.code.toUpperCase());
    if (to == null) continue;
    combined.push({
      from: Number(s.id),
      to,
      orders: await ids(db, 'SELECT id FROM production_orders WHERE subprogram_id = ?', [s.id]),
      investigations: await ids(db, 'SELECT id FROM investigations WHERE subprogram_id = ?', [s.id]),
    });
  }
  const journal: MergeJournal = {
    orders: await ids(db, 'SELECT id FROM production_orders WHERE program_id = ?', [sourceId]),
    investigations: await ids(db, 'SELECT id FROM investigations WHERE program_id = ?', [sourceId]),
    actions: await ids(db, 'SELECT id FROM actions WHERE program_id = ?', [sourceId]),
    subprograms: moved,
    combined,
    chained: await ids(db, 'SELECT id FROM programs WHERE merged_into_id = ?', [sourceId]),
    wasActive: Number(source.is_active) === 1,
  };
  return { source, target, journal, combinedCodes: subs.filter((s) => targetSubs.has(s.code.toUpperCase())).map((s) => s.code) };
}

export async function mergePreview(db: DbAdapter, sourceId: number, targetId: number): Promise<MergePreview> {
  const { source, target, journal, combinedCodes } = await mergeParts(db, sourceId, targetId);
  const range = async (id: number) => {
    const [r] = await db.select<{ a: string | null; b: string | null }>('SELECT MIN(production_date) AS a, MAX(production_date) AS b FROM production_orders WHERE program_id = ?', [id]);
    return [r?.a ?? null, r?.b ?? null] as [string | null, string | null];
  };
  const deps = await dependencies(db, 'program', sourceId);
  const count = (l: string) => deps.find((d) => d.label === l)?.count ?? 0;
  return {
    source: { id: sourceId, code: String(source.code) },
    target: { id: targetId, code: String(target.code) },
    orders: journal.orders.length,
    investigations: journal.investigations.length,
    actions: journal.actions.length,
    subprogramsMoved: journal.subprograms.length,
    subprogramsCombined: combinedCodes,
    targetsKept: count('Workloss targets') + count('Performance targets'),
    rollsByCode: count('Productivity rolls (by code)'),
    overlap: { source: await range(sourceId), target: await range(targetId) },
  };
}

const list = (n: number[]) => n.map(() => '?').join(', ');
function inList(sql: (marks: string) => string, idsToMove: number[], head: SqlValue[]): Statement[] {
  const out: Statement[] = [];
  for (let i = 0; i < idsToMove.length; i += 500) {
    const part = idsToMove.slice(i, i + 500);
    out.push({ sql: sql(list(part)), params: [...head, ...part] });
  }
  return out;
}

/**
 * Moves every reference of the source program to the target in one transaction. The source stays as an archived
 * record pointing at the target (imports of its code then land on the target). Returns the merge id.
 */
export async function mergePrograms(db: DbAdapter, sourceId: number, targetId: number, note = ''): Promise<number> {
  const { source, target, journal } = await mergeParts(db, sourceId, targetId);
  const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
  const s: Statement[] = [];
  for (const c of journal.combined) {
    s.push(...inList((m) => `UPDATE production_orders SET subprogram_id = ?, updated_at = ${now} WHERE id IN (${m})`, c.orders, [c.to]));
    s.push(...inList((m) => `UPDATE investigations SET subprogram_id = ? WHERE id IN (${m})`, c.investigations, [c.to]));
  }
  s.push(...inList((m) => `UPDATE subprograms SET program_id = ?, updated_at = ${now} WHERE id IN (${m})`, journal.subprograms, [targetId]));
  s.push(...inList((m) => `UPDATE production_orders SET program_id = ?, updated_at = ${now} WHERE id IN (${m})`, journal.orders, [targetId]));
  s.push(...inList((m) => `UPDATE investigations SET program_id = ? WHERE id IN (${m})`, journal.investigations, [targetId]));
  s.push(...inList((m) => `UPDATE actions SET program_id = ? WHERE id IN (${m})`, journal.actions, [targetId]));
  s.push(...inList((m) => `UPDATE programs SET merged_into_id = ?, updated_at = ${now} WHERE id IN (${m})`, journal.chained, [targetId]));
  s.push({ sql: `UPDATE programs SET merged_into_id = ?, is_active = 0, updated_at = ${now} WHERE id = ?`, params: [targetId, sourceId] });
  const idx = s.push({
    sql: "INSERT INTO master_merges (entity, source_id, target_id, source_code, target_code, moved, note) VALUES ('program', ?, ?, ?, ?, ?, ?)",
    params: [sourceId, targetId, String(source.code), String(target.code), JSON.stringify(journal), note],
  }) - 1;
  s.push(
    auditStatement('program', sourceId, 'update', `Program ${String(source.code)} merged into ${String(target.code)} (${journal.orders.length} orders)`, {
      targetId,
      orders: journal.orders.length,
      investigations: journal.investigations.length,
      actions: journal.actions.length,
      subprograms: journal.subprograms.length,
      combined: journal.combined.length,
    }),
  );
  const res = await db.transaction(s);
  return Number(res[idx]!.lastInsertId);
}

export interface MergeRow {
  id: number;
  sourceId: number;
  targetId: number;
  sourceCode: string;
  targetCode: string;
  orders: number;
  mergedAt: string;
  undoneAt: string | null;
  note: string;
}

export async function listMerges(db: DbAdapter): Promise<MergeRow[]> {
  const rows = await db.select<Record<string, unknown>>("SELECT * FROM master_merges WHERE entity = 'program' ORDER BY merged_at DESC, id DESC");
  return rows.map((r) => ({
    id: Number(r.id),
    sourceId: Number(r.source_id),
    targetId: Number(r.target_id),
    sourceCode: String(r.source_code),
    targetCode: String(r.target_code),
    orders: (JSON.parse(String(r.moved)) as MergeJournal).orders.length,
    mergedAt: String(r.merged_at),
    undoneAt: (r.undone_at as string | null) ?? null,
    note: String(r.note ?? ''),
  }));
}

/**
 * Puts back exactly what a merge moved, where it still points at the survivor (an order a later import re-assigned is
 * left as it is and counted). Only the latest open merge of a program into a survivor that was not merged further can
 * be undone.
 */
export async function undoMerge(db: DbAdapter, mergeId: number): Promise<{ restored: number; skipped: number }> {
  const [m] = await db.select<Record<string, unknown>>('SELECT * FROM master_merges WHERE id = ?', [mergeId]);
  if (!m) throw new Error('Merge not found.');
  if (m.undone_at) throw new Error('This merge was already undone.');
  const sourceId = Number(m.source_id);
  const targetId = Number(m.target_id);
  const [target] = await db.select<{ merged_into_id: number | null }>('SELECT merged_into_id FROM programs WHERE id = ?', [targetId]);
  if (target?.merged_into_id != null) throw new Error(`${String(m.target_code)} was merged into another program afterwards. Undo that merge first.`);
  const j = JSON.parse(String(m.moved)) as MergeJournal;
  const still = async (table: string, col: string, value: number, idsToCheck: number[]) => {
    const keep: number[] = [];
    for (let i = 0; i < idsToCheck.length; i += 500) {
      const part = idsToCheck.slice(i, i + 500);
      keep.push(...(await ids(db, `SELECT id FROM ${table} WHERE ${col} = ? AND id IN (${list(part)})`, [value, ...part])));
    }
    return keep;
  };
  const orders = await still('production_orders', 'program_id', targetId, j.orders);
  const investigations = await still('investigations', 'program_id', targetId, j.investigations);
  const actions = await still('actions', 'program_id', targetId, j.actions);
  const subs = await still('subprograms', 'program_id', targetId, j.subprograms);
  const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
  const s: Statement[] = [];
  s.push(...inList((x) => `UPDATE production_orders SET program_id = ?, updated_at = ${now} WHERE id IN (${x})`, orders, [sourceId]));
  s.push(...inList((x) => `UPDATE investigations SET program_id = ? WHERE id IN (${x})`, investigations, [sourceId]));
  s.push(...inList((x) => `UPDATE actions SET program_id = ? WHERE id IN (${x})`, actions, [sourceId]));
  s.push(...inList((x) => `UPDATE subprograms SET program_id = ?, updated_at = ${now} WHERE id IN (${x})`, subs, [sourceId]));
  let restoredCombined = 0;
  for (const c of j.combined) {
    const o = await still('production_orders', 'subprogram_id', c.to, c.orders);
    const inv = await still('investigations', 'subprogram_id', c.to, c.investigations);
    restoredCombined += o.length;
    s.push(...inList((x) => `UPDATE production_orders SET subprogram_id = ?, updated_at = ${now} WHERE id IN (${x})`, o, [c.from]));
    s.push(...inList((x) => `UPDATE investigations SET subprogram_id = ? WHERE id IN (${x})`, inv, [c.from]));
  }
  s.push(...inList((x) => `UPDATE programs SET merged_into_id = ?, updated_at = ${now} WHERE merged_into_id = ? AND id IN (${x})`, j.chained, [sourceId, targetId]));
  s.push({ sql: `UPDATE programs SET merged_into_id = NULL, is_active = ?, updated_at = ${now} WHERE id = ?`, params: [j.wasActive ? 1 : 0, sourceId] });
  s.push({ sql: `UPDATE master_merges SET undone_at = ${now} WHERE id = ?`, params: [mergeId] });
  const skipped = j.orders.length - orders.length;
  s.push(auditStatement('program', sourceId, 'reopen', `Merge of ${String(m.source_code)} into ${String(m.target_code)} undone`, { mergeId, restored: orders.length, skipped, subprogramOrders: restoredCombined }));
  await db.transaction(s);
  return { restored: orders.length, skipped };
}
