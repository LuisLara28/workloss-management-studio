/** Comments, attachments and modification history shared by investigations, actions and projects. */
import type { DbAdapter, Statement } from '@/database/adapter';

export type EntityType = 'investigation' | 'action' | 'project' | 'production_order';

export interface CommentRow {
  id: number;
  author: string | null;
  body: string;
  createdAt: string;
}

export async function listComments(db: DbAdapter, type: EntityType, id: number): Promise<CommentRow[]> {
  const rows = await db.select<{ id: number; author: string | null; body: string; created_at: string }>(
    'SELECT id, author, body, created_at FROM comments WHERE entity_type = ? AND entity_id = ? ORDER BY created_at, id',
    [type, id],
  );
  return rows.map((r) => ({ id: Number(r.id), author: r.author, body: r.body, createdAt: r.created_at }));
}

export async function addComment(db: DbAdapter, type: EntityType, id: number, author: string | null, body: string): Promise<void> {
  const text = body.trim();
  if (!text) throw new Error('Write a comment first');
  await db.transaction([
    { sql: 'INSERT INTO comments (entity_type, entity_id, author, body) VALUES (?, ?, ?, ?)', params: [type, id, author?.trim() || null, text] },
    { sql: 'INSERT INTO audit_logs (entity_type, entity_id, operation, summary, actor) VALUES (?, ?, ?, ?, ?)', params: [type, id, 'update', 'Comment added', author?.trim() || null] },
  ]);
}

export async function deleteComment(db: DbAdapter, commentId: number): Promise<void> {
  await db.execute('DELETE FROM comments WHERE id = ?', [commentId]);
}

export interface AttachmentRow {
  id: number;
  fileName: string;
  storedPath: string;
  mimeType: string | null;
  sizeBytes: number;
  createdAt: string;
}

export async function listAttachments(db: DbAdapter, type: EntityType, id: number): Promise<AttachmentRow[]> {
  const rows = await db.select<Record<string, unknown>>(
    'SELECT id, file_name, stored_path, mime_type, size_bytes, created_at FROM attachments WHERE entity_type = ? AND entity_id = ? ORDER BY id DESC',
    [type, id],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    fileName: String(r.file_name),
    storedPath: String(r.stored_path),
    mimeType: (r.mime_type as string | null) ?? null,
    sizeBytes: Number(r.size_bytes ?? 0),
    createdAt: String(r.created_at),
  }));
}

export async function addAttachmentRecord(
  db: DbAdapter,
  a: { type: EntityType; id: number; fileName: string; storedPath: string; mimeType: string | null; sizeBytes: number; sha256: string | null },
): Promise<void> {
  await db.transaction([
    {
      sql: 'INSERT INTO attachments (entity_type, entity_id, file_name, stored_path, mime_type, size_bytes, sha256) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [a.type, a.id, a.fileName, a.storedPath, a.mimeType, a.sizeBytes, a.sha256],
    },
    { sql: 'INSERT INTO audit_logs (entity_type, entity_id, operation, summary) VALUES (?, ?, ?, ?)', params: [a.type, a.id, 'update', `Attachment added: ${a.fileName}`] },
  ]);
}

/** Deletes the record and returns the stored path so the caller can remove the file. */
export async function deleteAttachmentRecord(db: DbAdapter, attachmentId: number): Promise<string | null> {
  const rows = await db.select<{ stored_path: string; entity_type: string; entity_id: number; file_name: string }>(
    'SELECT stored_path, entity_type, entity_id, file_name FROM attachments WHERE id = ?',
    [attachmentId],
  );
  const r = rows[0];
  if (!r) return null;
  await db.transaction([
    { sql: 'DELETE FROM attachments WHERE id = ?', params: [attachmentId] },
    { sql: 'INSERT INTO audit_logs (entity_type, entity_id, operation, summary) VALUES (?, ?, ?, ?)', params: [r.entity_type, r.entity_id, 'update', `Attachment removed: ${r.file_name}`] },
  ]);
  return r.stored_path;
}

export interface HistoryRow {
  id: number;
  operation: string;
  summary: string | null;
  changes: { field: string; from: unknown; to: unknown }[];
  createdAt: string;
}

export async function listHistory(db: DbAdapter, type: string, id: number): Promise<HistoryRow[]> {
  const rows = await db.select<{ id: number; operation: string; summary: string | null; changes: string | null; created_at: string }>(
    'SELECT id, operation, summary, changes, created_at FROM audit_logs WHERE entity_type = ? AND entity_id = ? ORDER BY id DESC LIMIT 300',
    [type, id],
  );
  return rows.map((r) => {
    let changes: HistoryRow['changes'] = [];
    try {
      const parsed = r.changes ? (JSON.parse(r.changes) as unknown) : null;
      if (Array.isArray(parsed)) changes = parsed as HistoryRow['changes'];
    } catch {
      /* free-form change payloads are shown as their summary only */
    }
    return { id: Number(r.id), operation: r.operation, summary: r.summary, changes, createdAt: r.created_at };
  });
}

/** Field-level differences between two records, for the audit log. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>, fields: string[]): { field: string; from: unknown; to: unknown }[] {
  const norm = (v: unknown) => (v === undefined || v === '' ? null : typeof v === 'object' && v !== null ? JSON.stringify(v) : v);
  return fields.filter((f) => norm(before[f]) !== norm(after[f])).map((f) => ({ field: f, from: before[f] ?? null, to: after[f] ?? null }));
}

export function auditStatement(type: string, id: number, operation: string, summary: string, changes: unknown): Statement {
  return {
    sql: 'INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes) VALUES (?, ?, ?, ?, ?)',
    params: [type, id, operation, summary, changes === null ? null : JSON.stringify(changes)],
  };
}
