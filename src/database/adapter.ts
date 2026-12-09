/** Value types accepted as SQL parameters. `{ $insertId: n }` refers to statement n of a transaction. */
export type InsertIdRef = { $insertId: number };
export type SqlValue = string | number | boolean | null | InsertIdRef;
export type Row = Record<string, unknown>;

export interface Statement {
  sql: string;
  params?: SqlValue[];
}

export interface ExecResult {
  rowsAffected: number;
  lastInsertId: number;
}

export type AdapterKind = 'tauri' | 'browser' | 'node';

/** The single gateway to SQLite. Repositories depend on this interface only. */
export interface DbAdapter {
  readonly kind: AdapterKind;
  select<T = Row>(sql: string, params?: SqlValue[]): Promise<T[]>;
  execute(sql: string, params?: SqlValue[]): Promise<ExecResult>;
  /** Runs a multi-statement script inside one transaction. */
  executeBatch(sql: string): Promise<void>;
  /** Runs statements inside one transaction; all succeed or none are applied. */
  transaction(statements: Statement[]): Promise<ExecResult[]>;
}

export function isInsertIdRef(value: unknown): value is InsertIdRef {
  return typeof value === 'object' && value !== null && '$insertId' in value;
}

/** Converts parameters to primitives SQLite drivers accept, resolving `$insertId` references. */
export function resolveParams(
  params: SqlValue[] | undefined,
  previous: ExecResult[] = [],
): (string | number | null)[] {
  return (params ?? []).map((p) => {
    if (isInsertIdRef(p)) {
      const result = previous[p.$insertId];
      if (!result) throw new Error(`$insertId ${p.$insertId} refers to a statement that has not run`);
      return result.lastInsertId;
    }
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (p === undefined) return null;
    return p;
  });
}
