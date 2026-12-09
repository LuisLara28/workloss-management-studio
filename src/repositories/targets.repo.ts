import type { DbAdapter } from '@/database/adapter';
import { TargetInputSchema, type TargetInput } from '@/validators/settings.schema';

export interface ActiveTarget {
  period: string;
  targetRate: number | null;
  targetAmount: number | null;
  /** 'month' when a target exists for that exact month, 'default' when the fallback applies. */
  source: 'month' | 'default';
}

/** Global target for a month (YYYY-MM): the month's own target, else the default target. */
export async function getGlobalTarget(db: DbAdapter, month: string): Promise<ActiveTarget | null> {
  const rows = await db.select<{ period: string; target_rate: number | null; target_amount: number | null }>(
    `SELECT period, target_rate, target_amount FROM workloss_targets
     WHERE scope_type = 'global' AND period IN (?, 'default')
     ORDER BY CASE WHEN period = 'default' THEN 1 ELSE 0 END LIMIT 1`,
    [month],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    period: r.period,
    targetRate: r.target_rate === null ? null : Number(r.target_rate),
    targetAmount: r.target_amount === null ? null : Number(r.target_amount),
    source: r.period === 'default' ? 'default' : 'month',
  };
}

/** Creates or replaces the global target for a period, atomically, with an audit entry. */
export async function saveGlobalTarget(db: DbAdapter, input: TargetInput): Promise<void> {
  const t = TargetInputSchema.parse(input);
  await db.transaction([
    { sql: "DELETE FROM workloss_targets WHERE scope_type = 'global' AND period = ?", params: [t.period] },
    {
      sql: `INSERT INTO workloss_targets (scope_type, scope_id, period, target_rate, target_amount)
            VALUES ('global', NULL, ?, ?, ?)`,
      params: [t.period, t.targetRate, t.targetAmount],
    },
    {
      sql: `INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes)
            VALUES ('workloss_target', ?, 'update', ?, ?)`,
      params: [{ $insertId: 1 }, `Global target ${t.period} saved`, JSON.stringify(t)],
    },
  ]);
}
