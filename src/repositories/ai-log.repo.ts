import type { DbAdapter } from '@/database/adapter';

/** AI Coach request log (migration 19). Local audit trail of what was sent, to whom, and what it cost. */
export interface AiLogEntry {
  id: number;
  at: string;
  providerId: string;
  providerName: string;
  endpointHost: string;
  external: boolean;
  model: string;
  purpose: string;
  context: string;
  items: number;
  redacted: boolean;
  prompt: string;
  promptSha256: string;
  response: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  estimated: boolean;
  cost: number;
  status: 'ok' | 'error' | 'blocked';
  error: string | null;
}

export type NewAiLog = Omit<AiLogEntry, 'id' | 'at'>;

export async function logAiRequest(db: DbAdapter, e: NewAiLog): Promise<number> {
  const r = await db.execute(
    `INSERT INTO ai_requests (provider_id, provider_name, endpoint_host, external, model, purpose, context, items, redacted, prompt, prompt_sha256, response, input_tokens, output_tokens, estimated, cost, status, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [e.providerId, e.providerName, e.endpointHost, e.external ? 1 : 0, e.model, e.purpose, e.context, e.items, e.redacted ? 1 : 0, e.prompt, e.promptSha256, e.response, e.inputTokens, e.outputTokens, e.estimated ? 1 : 0, Math.max(0, e.cost), e.status, e.error],
  );
  return Number(r.lastInsertId);
}

/** Cost recorded in a calendar month (YYYY-MM), all providers. */
export async function monthSpend(db: DbAdapter, month: string): Promise<number> {
  const r = await db.select<{ v: number | null }>("SELECT SUM(cost) AS v FROM ai_requests WHERE substr(at, 1, 7) = ? AND status = 'ok'", [month]);
  return Number(r[0]?.v ?? 0);
}

export async function listAiRequests(db: DbAdapter, limit = 200): Promise<AiLogEntry[]> {
  const rows = await db.select<Record<string, unknown>>('SELECT * FROM ai_requests ORDER BY id DESC LIMIT ?', [limit]);
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return rows.map((r) => ({
    id: Number(r.id), at: String(r.at), providerId: String(r.provider_id), providerName: String(r.provider_name), endpointHost: String(r.endpoint_host),
    external: Number(r.external) === 1, model: String(r.model), purpose: String(r.purpose), context: String(r.context), items: Number(r.items),
    redacted: Number(r.redacted) === 1, prompt: String(r.prompt), promptSha256: String(r.prompt_sha256), response: (r.response as string | null) ?? null,
    inputTokens: n(r.input_tokens), outputTokens: n(r.output_tokens), estimated: Number(r.estimated) === 1, cost: Number(r.cost),
    status: r.status as AiLogEntry['status'], error: (r.error as string | null) ?? null,
  }));
}

export async function clearAiLog(db: DbAdapter): Promise<void> {
  await db.execute('DELETE FROM ai_requests', []);
}

/** People names known to the app (owners, supervisors, leaders), for redaction before an external request. */
export async function knownPeople(db: DbAdapter): Promise<string[]> {
  const rows = await db.select<{ n: string | null }>(
    `SELECT name AS n FROM owners
     UNION SELECT trim(supervisor) FROM shift_crew_schedule WHERE supervisor IS NOT NULL
     UNION SELECT trim(leader) FROM shift_crew_schedule WHERE leader IS NOT NULL`,
    [],
  );
  const skip = new Set(['UNKNOWN', 'UNASSIGNED', 'CONFLICT']);
  return rows.map((r) => String(r.n ?? '').trim()).filter((n) => n.length >= 3 && !skip.has(n.toUpperCase()) && !n.toUpperCase().startsWith('CONFLICT:'));
}
