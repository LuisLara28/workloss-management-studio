import type { Database, SqlJsStatic } from 'sql.js';
import { resolveParams, type DbAdapter, type ExecResult, type Row, type SqlValue, type Statement } from './adapter';

const IDB_NAME = 'workloss-preview';
const IDB_STORE = 'db';
const IDB_KEY = 'main';

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadBytes(): Promise<Uint8Array | null> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(IDB_KEY);
    req.onsuccess = () => resolve((req.result as Uint8Array | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function saveBytes(bytes: Uint8Array): Promise<void> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Browser preview adapter (sql.js in WebAssembly, persisted to IndexedDB). Used only when the UI
 * runs outside the desktop shell; the app labels this mode in the interface.
 */
export class BrowserAdapter implements DbAdapter {
  readonly kind = 'browser' as const;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  private constructor(private readonly db: Database, private readonly transient = false) {
    this.db.exec('PRAGMA foreign_keys = ON;');
  }

  static async create({ transient = false }: { transient?: boolean } = {}): Promise<BrowserAdapter> {
    const [{ default: initSqlJs }, { default: wasmUrl }] = await Promise.all([
      import('sql.js'),
      import('sql.js/dist/sql-wasm.wasm?url'),
    ]);
    const SQL: SqlJsStatic = await initSqlJs({ locateFile: () => wasmUrl });
    const bytes = transient ? null : await loadBytes().catch(() => null);
    return new BrowserAdapter(bytes ? new SQL.Database(bytes) : new SQL.Database(), transient);
  }

  /** The whole database as a SQLite file, e.g. to restore it in the desktop app (Data Management > Backups). */
  exportFile(): Uint8Array {
    const bytes = this.db.export();
    this.db.exec('PRAGMA foreign_keys = ON;');
    return bytes;
  }

  private persist() {
    if (this.transient) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      void saveBytes(this.db.export());
    }, 250);
  }

  private run(sql: string, params: (string | number | null)[]): ExecResult {
    this.db.run(sql, params);
    const changes = this.db.getRowsModified();
    const id = this.db.exec('SELECT last_insert_rowid() AS id')[0]?.values[0]?.[0];
    return { rowsAffected: changes, lastInsertId: Number(id ?? 0) };
  }

  async select<T = Row>(sql: string, params: SqlValue[] = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(resolveParams(params));
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  }

  async execute(sql: string, params: SqlValue[] = []): Promise<ExecResult> {
    const result = this.run(sql, resolveParams(params));
    this.persist();
    return result;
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
    this.persist();
  }

  async transaction(statements: Statement[]): Promise<ExecResult[]> {
    const results: ExecResult[] = [];
    this.db.exec('BEGIN');
    try {
      statements.forEach((s, i) => {
        try {
          results.push(this.run(s.sql, resolveParams(s.params, results)));
        } catch (e) {
          throw new Error(`statement ${i} failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      });
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    this.persist();
    return results;
  }
}
