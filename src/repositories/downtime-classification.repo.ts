/**
 * Downtime Classification Studio: standardized reasons and the mapping of imported DownTime descriptions to them
 * (migration 015). Mappings are never edited in place: a retroactive change supersedes the rows it replaces, a
 * prospective one ends them the day before; both keep the old rows as history and write audit_logs.
 */
import { z } from 'zod';
import type { DbAdapter, SqlValue, Statement } from '@/database/adapter';
import { auditStatement } from './entity.repo';
import { classJoin, mappedReasonId } from './downtime-class-sql';

export type Treatment = 'availability_loss' | 'performance_loss' | 'excluded';
export type LossCategory = 'equipment_failure' | 'setup_adjustment' | 'minor_stops' | 'reduced_speed' | 'process_defects' | 'startup' | 'none';

export const TREATMENT_LABEL: Record<Treatment, string> = {
  availability_loss: 'Availability loss',
  performance_loss: 'Performance loss',
  excluded: 'Excluded from planned time',
};
export const LOSS_LABEL: Record<LossCategory, string> = {
  equipment_failure: 'Equipment failure',
  setup_adjustment: 'Setup and adjustments',
  minor_stops: 'Idling and minor stops',
  reduced_speed: 'Reduced speed',
  process_defects: 'Process defects',
  startup: 'Startup losses',
  none: 'None',
};

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date').nullable();
const text = (max: number) => z.string().trim().max(max).nullable().transform((v) => (v ? v : null));

export const ReasonSchema = z
  .object({
    code: z.string().trim().min(1, 'Write a code').max(40).transform((v) => v.toUpperCase().replace(/\s+/g, '_')),
    name: z.string().trim().min(1, 'Write a name').max(120),
    description: text(1000),
    category: text(80),
    subcategory: text(80),
    planned: z.boolean(),
    treatment: z.enum(['availability_loss', 'performance_loss', 'excluded']),
    lossCategory: z.enum(['equipment_failure', 'setup_adjustment', 'minor_stops', 'reduced_speed', 'process_defects', 'startup', 'none']),
    departmentId: z.number().int().positive().nullable(),
    ownerId: z.number().int().positive().nullable(),
    machines: z.array(z.string().trim().min(1).max(40)).max(200),
    processes: z.array(z.string().trim().min(1).max(40)).max(50),
    effectiveFrom: date,
    effectiveTo: date,
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a color like #3366cc').nullable(),
    icon: text(40),
    active: z.boolean(),
  })
  .refine((v) => !v.effectiveFrom || !v.effectiveTo || v.effectiveFrom <= v.effectiveTo, { message: 'The end date is before the start date', path: ['effectiveTo'] });
export type ReasonInput = z.input<typeof ReasonSchema>;

export interface ReasonRow {
  id: number;
  code: string;
  name: string;
  description: string | null;
  category: string | null;
  subcategory: string | null;
  planned: boolean;
  treatment: Treatment;
  lossCategory: LossCategory;
  departmentId: number | null;
  department: string | null;
  ownerId: number | null;
  owner: string | null;
  machines: string[];
  processes: string[];
  effectiveFrom: string | null;
  effectiveTo: string | null;
  color: string | null;
  icon: string | null;
  active: boolean;
  /** Imported descriptions currently mapped to it. */
  descriptions: number;
}

const json = (v: unknown): string[] => {
  try {
    const a = JSON.parse(String(v ?? '[]')) as unknown;
    return Array.isArray(a) ? a.map(String) : [];
  } catch {
    return [];
  }
};

export async function listReasons(db: DbAdapter): Promise<ReasonRow[]> {
  const rows = await db.select<Record<string, unknown>>(`
    SELECT r.*, d.name AS department, o.name AS owner,
      (SELECT COUNT(DISTINCT m.source_key) FROM downtime_reason_mappings m WHERE m.reason_id = r.id AND m.superseded_at IS NULL AND m.effective_to IS NULL) AS descriptions
    FROM downtime_reasons r LEFT JOIN departments d ON d.id = r.department_id LEFT JOIN owners o ON o.id = r.owner_id
    ORDER BY r.is_active DESC, r.planned, r.name`);
  return rows.map((r) => ({
    id: Number(r.id),
    code: String(r.code),
    name: String(r.name),
    description: (r.description as string | null) ?? null,
    category: (r.category as string | null) ?? null,
    subcategory: (r.subcategory as string | null) ?? null,
    planned: Number(r.planned) === 1,
    treatment: r.oee_treatment as Treatment,
    lossCategory: r.loss_category as LossCategory,
    departmentId: r.department_id == null ? null : Number(r.department_id),
    department: (r.department as string | null) ?? null,
    ownerId: r.owner_id == null ? null : Number(r.owner_id),
    owner: (r.owner as string | null) ?? null,
    machines: json(r.machines),
    processes: json(r.processes),
    effectiveFrom: (r.effective_from as string | null) ?? null,
    effectiveTo: (r.effective_to as string | null) ?? null,
    color: (r.color as string | null) ?? null,
    icon: (r.icon as string | null) ?? null,
    active: Number(r.is_active) === 1,
    descriptions: Number(r.descriptions ?? 0),
  }));
}

/** Creates (id null) or updates a standardized reason. Changing it reclassifies every event mapped to it. */
export async function saveReason(db: DbAdapter, id: number | null, input: ReasonInput): Promise<number> {
  const v = ReasonSchema.parse(input);
  const cols = [v.code, v.name, v.description, v.category, v.subcategory, v.planned ? 1 : 0, v.treatment, v.lossCategory, v.departmentId, v.ownerId,
    JSON.stringify(v.machines), JSON.stringify(v.processes), v.effectiveFrom, v.effectiveTo, v.color, v.icon, v.active ? 1 : 0];
  if (id == null) {
    const res = await db.transaction([
      {
        sql: `INSERT INTO downtime_reasons (code, name, description, category, subcategory, planned, oee_treatment, loss_category, department_id, owner_id,
                machines, processes, effective_from, effective_to, color, icon, is_active) VALUES (${cols.map(() => '?').join(', ')})`,
        params: cols,
      },
      { sql: "INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes) VALUES ('downtime_reason', ?, 'create', ?, ?)", params: [{ $insertId: 0 }, `Downtime reason added: ${v.name}`, JSON.stringify(v)] },
    ]);
    return Number(res[0]!.lastInsertId);
  }
  const [before] = await db.select<Record<string, unknown>>('SELECT * FROM downtime_reasons WHERE id = ?', [id]);
  if (!before) throw new Error('Reason not found.');
  await db.transaction([
    {
      sql: `UPDATE downtime_reasons SET code = ?, name = ?, description = ?, category = ?, subcategory = ?, planned = ?, oee_treatment = ?, loss_category = ?,
              department_id = ?, owner_id = ?, machines = ?, processes = ?, effective_from = ?, effective_to = ?, color = ?, icon = ?, is_active = ?,
              updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      params: [...cols, id],
    },
    auditStatement('downtime_reason', id, 'update', `Downtime reason updated: ${v.name}`, { before, after: v }),
  ]);
  return id;
}

/** Removes a reason no mapping has ever used; otherwise deactivate it. */
export async function deleteReason(db: DbAdapter, id: number): Promise<void> {
  const [used] = await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM downtime_reason_mappings WHERE reason_id = ?', [id]);
  if (Number(used?.n ?? 0) > 0) throw new Error('This reason is used by mappings (now or in their history). Deactivate it instead.');
  const [r] = await db.select<Record<string, unknown>>('SELECT * FROM downtime_reasons WHERE id = ?', [id]);
  if (!r) return;
  await db.transaction([
    { sql: 'DELETE FROM downtime_reasons WHERE id = ?', params: [id] },
    auditStatement('downtime_reason', id, 'delete', `Downtime reason deleted: ${String(r.name)}`, r),
  ]);
}

// ── Imported descriptions ───────────────────────────────────────────────────

export const sourceKeyOf = (text: string | null) => (text ?? '').trim().toUpperCase();

export interface SourceDescription {
  key: string;
  /** As imported; '' = DownTime without a reason. */
  text: string;
  events: number;
  hours: number;
  firstDay: string | null;
  lastDay: string | null;
  machines: number;
  unclassifiedEvents: number;
  unclassifiedHours: number;
  /** Mapping that applies to new events (all machines, open-ended), if any. */
  current: { mappingId: number; reasonId: number; from: string | null } | null;
  /** Standardized reasons its events resolve to (more than one: dated or machine mappings). */
  reasonIds: number[];
  status: 'classified' | 'unclassified' | 'partial';
}

/** Every imported DownTime description of the active event snapshots, plus mapped descriptions with no events yet. */
export async function listSourceDescriptions(db: DbAdapter): Promise<SourceDescription[]> {
  const stats = await db.select<Record<string, unknown>>(`
    SELECT upper(trim(COALESCE(f.downtime_reason, ''))) AS k, MIN(COALESCE(f.downtime_reason, '')) AS text, COUNT(*) AS events,
      COALESCE(SUM(f.elapsed_hours), 0) AS hours, MIN(f.start_date) AS first_day, MAX(f.start_date) AS last_day, COUNT(DISTINCT f.machine) AS machines,
      SUM(CASE WHEN dr.id IS NULL THEN 1 ELSE 0 END) AS u_events, COALESCE(SUM(CASE WHEN dr.id IS NULL THEN f.elapsed_hours END), 0) AS u_hours,
      group_concat(DISTINCT dr.id) AS reason_ids
    FROM prod_v_events f ${classJoin()}
    WHERE f.status = 'DownTime' GROUP BY k`);
  const maps = await db.select<Record<string, unknown>>(
    `SELECT id, source_key, source_text, reason_id, effective_from FROM downtime_reason_mappings
     WHERE superseded_at IS NULL AND machine IS NULL AND effective_to IS NULL ORDER BY effective_from IS NULL, effective_from DESC, id DESC`,
  );
  const current = new Map<string, { mappingId: number; reasonId: number; from: string | null; text: string }>();
  for (const m of maps) {
    const k = String(m.source_key);
    if (!current.has(k)) current.set(k, { mappingId: Number(m.id), reasonId: Number(m.reason_id), from: (m.effective_from as string | null) ?? null, text: String(m.source_text) });
  }
  const out: SourceDescription[] = stats.map((r) => {
    const k = String(r.k);
    const events = Number(r.events);
    const u = Number(r.u_events);
    const cur = current.get(k);
    return {
      key: k,
      text: String(r.text ?? ''),
      events,
      hours: Number(r.hours),
      firstDay: (r.first_day as string | null) ?? null,
      lastDay: (r.last_day as string | null) ?? null,
      machines: Number(r.machines),
      unclassifiedEvents: u,
      unclassifiedHours: Number(r.u_hours),
      current: cur ? { mappingId: cur.mappingId, reasonId: cur.reasonId, from: cur.from } : null,
      reasonIds: r.reason_ids ? String(r.reason_ids).split(',').map(Number) : [],
      status: u === 0 ? 'classified' : u === events ? 'unclassified' : 'partial',
    };
  });
  for (const [k, c] of current) {
    if (!out.some((o) => o.key === k)) {
      out.push({ key: k, text: c.text, events: 0, hours: 0, firstDay: null, lastDay: null, machines: 0, unclassifiedEvents: 0, unclassifiedHours: 0, current: { mappingId: c.mappingId, reasonId: c.reasonId, from: c.from }, reasonIds: [c.reasonId], status: 'classified' });
    }
  }
  return out.sort((a, b) => b.unclassifiedHours - a.unclassifiedHours || b.hours - a.hours || a.text.localeCompare(b.text));
}

// ── Apply a classification ──────────────────────────────────────────────────

export interface ApplyInput {
  /** Imported descriptions (as shown); their keys are derived. */
  descriptions: string[];
  /** Standardized reason, or null to leave them unclassified. */
  reasonId: number | null;
  /** First event date the change applies to; null = every date (retroactive). */
  from: string | null;
  /** One machine only; null = every machine. */
  machine?: string | null;
  note?: string;
}

const ApplySchema = z.object({
  descriptions: z.array(z.string()).min(1, 'Choose at least one description').max(500),
  reasonId: z.number().int().positive().nullable(),
  from: date,
  machine: z.string().trim().min(1).max(40).nullable().optional(),
  note: z.string().trim().max(500).optional(),
});

export interface Transition {
  fromId: number | null;
  fromName: string;
  fromPlanned: boolean | null;
  fromTreatment: Treatment | null;
  toId: number | null;
  toName: string;
  toPlanned: boolean | null;
  toTreatment: Treatment | null;
  events: number;
  hours: number;
}
export interface ApplyPreview {
  /** Events of the chosen descriptions in the active snapshots. */
  events: number;
  hours: number;
  /** Groups of events whose standardized reason changes, with before and after. */
  changes: Transition[];
  changedEvents: number;
  changedHours: number;
}

function scopeSql(v: z.infer<typeof ApplySchema>): { sql: string; params: SqlValue[] } {
  const keys = [...new Set(v.descriptions.map(sourceKeyOf))];
  const parts = [`f.status = 'DownTime'`, `upper(trim(COALESCE(f.downtime_reason, ''))) IN (${keys.map(() => '?').join(', ')})`];
  const params: SqlValue[] = [...keys];
  if (v.from) {
    parts.push('f.start_date >= ?');
    params.push(v.from);
  }
  if (v.machine) {
    parts.push('upper(f.machine) = upper(?)');
    params.push(v.machine);
  } else {
    // A machine-specific mapping keeps winning over a change for every machine.
    parts.push(`NOT EXISTS (SELECT 1 FROM downtime_reason_mappings m WHERE m.superseded_at IS NULL AND m.machine IS NOT NULL
      AND upper(m.machine) = upper(f.machine) AND m.source_key = upper(trim(COALESCE(f.downtime_reason, '')))
      AND (m.effective_from IS NULL OR m.effective_from <= f.start_date) AND (m.effective_to IS NULL OR m.effective_to >= f.start_date))`);
  }
  return { sql: parts.join(' AND '), params };
}

/** What a change would do to the events already imported: which standardized reason they move from and to. */
export async function previewApply(db: DbAdapter, input: ApplyInput): Promise<ApplyPreview> {
  const v = ApplySchema.parse(input);
  const keys = [...new Set(v.descriptions.map(sourceKeyOf))];
  const scope = scopeSql(v);
  const [all] = await db.select<{ n: number; h: number | null }>(
    `SELECT COUNT(*) AS n, SUM(f.elapsed_hours) AS h FROM prod_v_events f WHERE f.status = 'DownTime' AND upper(trim(COALESCE(f.downtime_reason, ''))) IN (${keys.map(() => '?').join(', ')})`,
    keys,
  );
  const rows = await db.select<Record<string, unknown>>(
    `SELECT dr.id AS from_id, dr.name AS from_name, dr.planned AS from_planned, dr.oee_treatment AS from_treatment,
       nr.id AS to_id, nr.name AS to_name, nr.planned AS to_planned, nr.oee_treatment AS to_treatment,
       COUNT(*) AS events, COALESCE(SUM(f.elapsed_hours), 0) AS hours
     FROM prod_v_events f ${classJoin()} LEFT JOIN downtime_reasons nr ON nr.id = ?
     WHERE ${scope.sql} AND COALESCE(dr.id, 0) <> COALESCE(?, 0)
     GROUP BY dr.id, nr.id ORDER BY hours DESC`,
    [v.reasonId, ...scope.params, v.reasonId],
  );
  const changes = rows.map<Transition>((r) => ({
    fromId: r.from_id == null ? null : Number(r.from_id),
    fromName: (r.from_name as string | null) ?? 'Unclassified',
    fromPlanned: r.from_planned == null ? null : Number(r.from_planned) === 1,
    fromTreatment: (r.from_treatment as Treatment | null) ?? null,
    toId: r.to_id == null ? null : Number(r.to_id),
    toName: (r.to_name as string | null) ?? 'Unclassified',
    toPlanned: r.to_planned == null ? null : Number(r.to_planned) === 1,
    toTreatment: (r.to_treatment as Treatment | null) ?? null,
    events: Number(r.events),
    hours: Number(r.hours),
  }));
  return {
    events: Number(all?.n ?? 0),
    hours: Number(all?.h ?? 0),
    changes,
    changedEvents: changes.reduce((n, c) => n + c.events, 0),
    changedHours: changes.reduce((n, c) => n + c.hours, 0),
  };
}

const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * Classifies descriptions from a date (prospective) or for every date (retroactive), in one transaction. Rows it
 * replaces are superseded (retroactive, or starting on or after the date) or end the day before; nothing is deleted.
 */
export async function applyClassification(db: DbAdapter, input: ApplyInput): Promise<ApplyPreview> {
  const v = ApplySchema.parse(input);
  if (v.reasonId != null) {
    const [r] = await db.select<{ id: number }>('SELECT id FROM downtime_reasons WHERE id = ?', [v.reasonId]);
    if (!r) throw new Error('Choose an existing standardized reason.');
  }
  const preview = await previewApply(db, v);
  const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
  const machine = v.machine ?? null;
  const sameScope = machine ? 'upper(machine) = upper(?)' : 'machine IS NULL';
  const s: Statement[] = [];
  const texts = new Map<string, string>();
  for (const d of v.descriptions) if (!texts.has(sourceKeyOf(d))) texts.set(sourceKeyOf(d), d.trim());
  for (const [key, text] of texts) {
    const scope: SqlValue[] = machine ? [key, machine] : [key];
    if (!v.from) {
      s.push({ sql: `UPDATE downtime_reason_mappings SET superseded_at = ${now} WHERE superseded_at IS NULL AND source_key = ? AND ${sameScope}`, params: scope });
    } else {
      s.push({
        sql: `UPDATE downtime_reason_mappings SET superseded_at = ${now} WHERE superseded_at IS NULL AND source_key = ? AND ${sameScope} AND effective_from IS NOT NULL AND effective_from >= ?`,
        params: [...scope, v.from],
      });
      s.push({
        sql: `UPDATE downtime_reason_mappings SET effective_to = ? WHERE superseded_at IS NULL AND source_key = ? AND ${sameScope}
                AND (effective_from IS NULL OR effective_from < ?) AND (effective_to IS NULL OR effective_to >= ?)`,
        params: [dayBefore(v.from), ...scope, v.from, v.from],
      });
    }
    if (v.reasonId != null) {
      s.push({
        sql: 'INSERT INTO downtime_reason_mappings (source_key, source_text, machine, reason_id, effective_from, note) VALUES (?, ?, ?, ?, ?, ?)',
        params: [key, text, machine, v.reasonId, v.from, v.note ?? ''],
      });
    }
  }
  s.push({
    sql: "INSERT INTO audit_logs (entity_type, operation, summary, changes) VALUES ('downtime_mapping', 'update', ?, ?)",
    params: [
      `${texts.size} downtime description${texts.size === 1 ? '' : 's'} ${v.reasonId == null ? 'set to unclassified' : 'classified'}${v.from ? ` from ${v.from}` : ' for every date'}`,
      JSON.stringify({ ...v, changedEvents: preview.changedEvents, changedHours: preview.changedHours }),
    ],
  });
  await db.transaction(s);
  return preview;
}

export interface MappingHistoryRow {
  id: number;
  key: string;
  text: string;
  machine: string | null;
  reason: string;
  from: string | null;
  to: string | null;
  note: string;
  createdAt: string;
  supersededAt: string | null;
}

export async function mappingHistory(db: DbAdapter, description?: string): Promise<MappingHistoryRow[]> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT m.*, r.name AS reason FROM downtime_reason_mappings m JOIN downtime_reasons r ON r.id = m.reason_id
     ${description !== undefined ? 'WHERE m.source_key = ?' : ''} ORDER BY m.created_at DESC, m.id DESC LIMIT 500`,
    description !== undefined ? [sourceKeyOf(description)] : [],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    key: String(r.source_key),
    text: String(r.source_text),
    machine: (r.machine as string | null) ?? null,
    reason: String(r.reason),
    from: (r.effective_from as string | null) ?? null,
    to: (r.effective_to as string | null) ?? null,
    note: String(r.note ?? ''),
    createdAt: String(r.created_at),
    supersededAt: (r.superseded_at as string | null) ?? null,
  }));
}

/** Standardized reason of a single event, for checks and tests. */
export async function reasonOfEvent(db: DbAdapter, snapshotId: number, rowNumber: number): Promise<number | null> {
  const [r] = await db.select<{ id: number | null }>(`SELECT ${mappedReasonId('f')} AS id FROM prod_v_events f WHERE f.snapshot_id = ? AND f.row_number = ?`, [snapshotId, rowNumber]);
  return r?.id == null ? null : Number(r.id);
}
