import { invoke } from '@tauri-apps/api/core';
import type { DbAdapter, ExecResult, Row, SqlValue, Statement } from './adapter';

/** Desktop adapter: every call goes to the Rust backend, which owns the SQLite connection. */
export class TauriAdapter implements DbAdapter {
  readonly kind = 'tauri' as const;

  select<T = Row>(sql: string, params: SqlValue[] = []): Promise<T[]> {
    return invoke<T[]>('db_select', { sql, params });
  }

  execute(sql: string, params: SqlValue[] = []): Promise<ExecResult> {
    return invoke<ExecResult>('db_execute', { sql, params });
  }

  executeBatch(sql: string): Promise<void> {
    return invoke<void>('db_execute_batch', { sql });
  }

  transaction(statements: Statement[]): Promise<ExecResult[]> {
    return invoke<ExecResult[]>('db_transaction', {
      statements: statements.map((s) => ({ sql: s.sql, params: s.params ?? [] })),
    });
  }
}

export interface DbInfo {
  dbPath: string;
  dataDir: string;
  backupsDir: string;
  attachmentsDir: string;
  sizeBytes: number;
  sqliteVersion: string;
}

export const desktopDb = {
  info: () => invoke<DbInfo>('db_info'),
  backup: (destDir?: string) => invoke<string>('db_backup', { destDir: destDir ?? null }),
  restore: (source: string) => invoke<string>('db_restore', { source }),
};
