/**
 * OEE calculation settings (migration 016). A change to a scope from a date ends the row that was in force the day
 * before (or supersedes rows that start on or after that date) and adds the new row; nothing is edited or deleted, so
 * the settings of any past date can be read back. Every change writes audit_logs.
 */
import { z } from 'zod';
import type { DbAdapter, Statement } from '@/database/adapter';
import { scopeKey, type OeeContext, type OeeScope, type OeeSettingRow, type PerformancePolicy } from '@/services/productivity/oee-settings';

const rate = z.number().min(0).max(2).nullable();
export const OeeSettingSchema = z.object({
  scope: z.enum(['global', 'process', 'machine', 'program', 'program_class', 'stock_item', 'machine_program']),
  /** For global ''; otherwise the parts of the scope (machine, process, program, class, stock item). */
  context: z.object({
    machine: z.string().trim().max(40).nullable().optional(),
    process: z.string().trim().max(40).nullable().optional(),
    program: z.string().trim().max(120).nullable().optional(),
    cls: z.string().trim().max(40).nullable().optional(),
    stockItem: z.string().trim().max(60).nullable().optional(),
  }),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date the settings apply from'),
  oeeTarget: rate,
  availabilityTarget: rate,
  performanceTarget: rate,
  qualityTarget: rate,
  performanceOver100: z.enum(['show_flagged', 'not_available']).nullable(),
  decimals: z.number().int().min(0).max(3).nullable(),
  note: z.string().trim().max(500).default(''),
});
export type OeeSettingInput = z.input<typeof OeeSettingSchema>;

const row = (r: Record<string, unknown>): OeeSettingRow => ({
  id: Number(r.id),
  scope: r.scope_type as OeeScope,
  key: String(r.scope_key ?? ''),
  from: String(r.effective_from),
  to: (r.effective_to as string | null) ?? null,
  oeeTarget: r.oee_target == null ? null : Number(r.oee_target),
  availabilityTarget: r.availability_target == null ? null : Number(r.availability_target),
  performanceTarget: r.performance_target == null ? null : Number(r.performance_target),
  qualityTarget: r.quality_target == null ? null : Number(r.quality_target),
  performanceOver100: (r.performance_over_100 as PerformancePolicy | null) ?? null,
  decimals: r.decimals == null ? null : Number(r.decimals),
  note: String(r.note ?? ''),
  createdAt: String(r.created_at),
  supersededAt: (r.superseded_at as string | null) ?? null,
});

/** Every row, history included (superseded and ended rows), newest first. */
export async function listOeeSettings(db: DbAdapter): Promise<OeeSettingRow[]> {
  return (await db.select<Record<string, unknown>>('SELECT * FROM oee_settings ORDER BY scope_type, scope_key, effective_from DESC, id DESC')).map(row);
}

const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

function closing(scope: OeeScope, key: string, from: string): Statement[] {
  const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
  return [
    { sql: `UPDATE oee_settings SET superseded_at = ${now} WHERE superseded_at IS NULL AND scope_type = ? AND scope_key = ? AND effective_from >= ?`, params: [scope, key, from] },
    {
      sql: 'UPDATE oee_settings SET effective_to = ? WHERE superseded_at IS NULL AND scope_type = ? AND scope_key = ? AND effective_from < ? AND (effective_to IS NULL OR effective_to >= ?)',
      params: [dayBefore(from), scope, key, from, from],
    },
  ];
}

/** Sets the settings of a scope from a date on (until the next change). Returns the scope key. */
export async function saveOeeSetting(db: DbAdapter, input: OeeSettingInput): Promise<string> {
  const v = OeeSettingSchema.parse(input);
  const key = scopeKey(v.scope, v.context as OeeContext);
  if (key === null) throw new Error(`Choose the ${v.scope === 'program_class' ? 'program and class' : v.scope === 'machine_program' ? 'machine and program' : v.scope.replace('_', ' ')} these settings are for.`);
  const values = [v.oeeTarget, v.availabilityTarget, v.performanceTarget, v.qualityTarget, v.performanceOver100, v.decimals];
  if (values.every((x) => x === null)) throw new Error('Set at least one value; blank values inherit from the next level.');
  const t = v.oeeTarget, a = v.availabilityTarget, p = v.performanceTarget, q = v.qualityTarget;
  const note =
    t !== null && a !== null && p !== null && q !== null && Math.abs(a * p * q - t) > 0.0005
      ? `${v.note}${v.note ? ' · ' : ''}OEE target differs from A × P × Q targets (${(a * p * q * 100).toFixed(1)} %)`
      : v.note;
  await db.transaction([
    ...closing(v.scope, key, v.from),
    {
      sql: `INSERT INTO oee_settings (scope_type, scope_key, effective_from, oee_target, availability_target, performance_target, quality_target, performance_over_100, decimals, note)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [v.scope, key, v.from, ...values, note],
    },
    {
      sql: "INSERT INTO audit_logs (entity_type, operation, summary, changes) VALUES ('oee_settings', 'update', ?, ?)",
      params: [`OEE settings for ${v.scope}${key ? ` ${key}` : ''} from ${v.from}`, JSON.stringify({ ...v, key })],
    },
  ]);
  return key;
}

/** Ends the settings of a scope from a date (the next level applies again). History is kept. */
export async function endOeeSetting(db: DbAdapter, scope: OeeScope, key: string, from: string): Promise<void> {
  await db.transaction([
    ...closing(scope, key, from),
    { sql: "INSERT INTO audit_logs (entity_type, operation, summary, changes) VALUES ('oee_settings', 'update', ?, ?)", params: [`OEE settings for ${scope}${key ? ` ${key}` : ''} ended from ${from}`, JSON.stringify({ scope, key, from })] },
  ]);
}
