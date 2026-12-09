import type { DbAdapter } from '@/database/adapter';
import { shiftISO } from '@/utils/dates';

export interface Alert {
  key: string;
  kind: `${'action' | 'investigation' | 'milestone'}_${'overdue' | 'due_soon'}`;
  /** For milestones the entity is the project, so the alert opens the project. */
  entityType: 'action' | 'investigation' | 'milestone';
  entityId: number;
  code: string;
  title: string;
  dueDate: string;
  owner: string | null;
  read: boolean;
}

/** Commitment-date alerts: overdue items and items due within `horizonDays`. */
export async function listAlerts(db: DbAdapter, today: string, horizonDays = 3): Promise<Alert[]> {
  const horizon = shiftISO(today, horizonDays);
  const rows = await db.select<Record<string, unknown>>(
    `SELECT 'action' AS entity_type, a.id, a.id AS key_id, a.code, a.title, a.due_date, o.name AS owner
       FROM actions a LEFT JOIN owners o ON o.id = a.owner_id
      WHERE a.status NOT IN ('completed','cancelled') AND a.due_date IS NOT NULL AND a.due_date <= ?
     UNION ALL
     SELECT 'investigation', i.id, i.id, i.code, i.title, i.due_date, o.name
       FROM investigations i LEFT JOIN owners o ON o.id = i.owner_id
      WHERE i.status <> 'closed' AND i.due_date IS NOT NULL AND i.due_date <= ?
     UNION ALL
     SELECT 'milestone', p.id, m.id, p.code, m.title, m.due_date, o.name
       FROM milestones m JOIN projects p ON p.id = m.project_id LEFT JOIN owners o ON o.id = p.owner_id
      WHERE m.status IN ('pending','in_progress') AND p.status IN ('idea','planned','in_progress')
        AND m.due_date IS NOT NULL AND m.due_date <= ?
     ORDER BY 6`,
    [horizon, horizon, horizon],
  );
  const reads = new Set(
    (await db.select<{ key: string }>('SELECT key FROM notification_reads')).map((r) => r.key),
  );
  return rows.map((r) => {
    const entityType = r.entity_type as Alert['entityType'];
    const due = String(r.due_date);
    const overdue = due < today;
    const kind = `${entityType}_${overdue ? 'overdue' : 'due_soon'}` as Alert['kind'];
    const key = `${kind}:${String(r.key_id)}:${due}`;
    return {
      key,
      kind,
      entityType,
      entityId: Number(r.id),
      code: String(r.code),
      title: String(r.title),
      dueDate: due,
      owner: (r.owner as string | null) ?? null,
      read: reads.has(key),
    };
  });
}

export async function markAlertsRead(db: DbAdapter, keys: string[]): Promise<void> {
  if (!keys.length) return;
  await db.transaction(keys.map((key) => ({ sql: 'INSERT OR IGNORE INTO notification_reads (key) VALUES (?)', params: [key] })));
}
