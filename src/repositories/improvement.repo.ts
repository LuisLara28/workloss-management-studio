import type { DbAdapter } from '@/database/adapter';
import type { SavingsEntryInput } from '@/services/calc/engine';

export async function investigationStatusCounts(db: DbAdapter): Promise<Record<string, number>> {
  const rows = await db.select<{ status: string; n: number }>(
    'SELECT status, COUNT(*) AS n FROM investigations GROUP BY status',
  );
  return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
}

export interface ActionLite {
  status: string;
  due_date: string | null;
  completion_date: string | null;
}

export async function listActionsLite(db: DbAdapter): Promise<ActionLite[]> {
  return db.select<ActionLite>('SELECT status, due_date, completion_date FROM actions');
}

/** Savings entries whose month falls within [fromMonth, toMonth] (YYYY-MM, inclusive). */
export async function savingsEntries(db: DbAdapter, fromMonth: string, toMonth: string): Promise<SavingsEntryInput[]> {
  const rows = await db.select<{ project_id: number; period: string; kind: 'estimated' | 'verified'; amount: number }>(
    `SELECT s.project_id, s.period, s.kind, s.amount
     FROM savings_entries s JOIN projects p ON p.id = s.project_id
     WHERE s.period BETWEEN ? AND ? AND p.status <> 'cancelled'`,
    [fromMonth, toMonth],
  );
  return rows.map((r) => ({ projectId: Number(r.project_id), period: r.period, kind: r.kind, amount: Number(r.amount) }));
}
