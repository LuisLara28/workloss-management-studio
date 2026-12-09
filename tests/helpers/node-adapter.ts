import { DatabaseSync } from 'node:sqlite';
import { appendFileSync } from 'node:fs';
import { resolveParams, type DbAdapter, type ExecResult, type Row, type SqlValue, type Statement } from '@/database/adapter';

/** WMS_SQL_LOG=<file>: every statement the tests prepare is appended there, to check it against the desktop SQLite. */
const SQL_LOG = process.env.WMS_SQL_LOG;
const logged = new Set<string>();
const log = (sql: string) => {
  if (!SQL_LOG || logged.has(sql)) return;
  logged.add(sql);
  appendFileSync(SQL_LOG, `${sql}\n\u0000\n`);
};

/** Test adapter backed by Node's built-in SQLite. Same SQL, migrations and repositories as the app. */
export class NodeAdapter implements DbAdapter {
  readonly kind = 'node' as const;
  readonly db: DatabaseSync;

  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  private run(sql: string, params: (string | number | null)[]): ExecResult {
    log(sql);
    const stmt = this.db.prepare(sql);
    // Same rule as the desktop (rusqlite): execute() and transaction() refuse a statement that returns rows.
    if (stmt.columns().length > 0) throw new Error('Execute returned results - did you mean to call query?');
    const r = stmt.run(...params);
    return { rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) };
  }

  async select<T = Row>(sql: string, params: SqlValue[] = []): Promise<T[]> {
    log(sql);
    return this.db.prepare(sql).all(...resolveParams(params)) as T[];
  }

  async execute(sql: string, params: SqlValue[] = []): Promise<ExecResult> {
    return this.run(sql, resolveParams(params));
  }

  async executeBatch(sql: string): Promise<void> {
    this.db.exec('BEGIN');
    try {
      this.db.exec(sql);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  async transaction(statements: Statement[]): Promise<ExecResult[]> {
    const results: ExecResult[] = [];
    this.db.exec('BEGIN');
    try {
      statements.forEach((s, i) => {
        try {
          results.push(this.run(s.sql, resolveParams(s.params, results)));
        } catch (e) {
          throw new Error(`statement ${i} failed: ${(e as Error).message}`);
        }
      });
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return results;
  }

  close() {
    this.db.close();
  }
}
