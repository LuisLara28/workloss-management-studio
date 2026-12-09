import type { DbAdapter } from './adapter';

export interface Migration {
  version: number;
  name: string;
  up: string;
}

const BOOTSTRAP = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);`;

export interface MigrateOptions {
  /**
   * Called once before the first pending migration of a database that already has applied ones (not for a new
   * database), so the caller can back it up. A failure stops the update and leaves the database unchanged.
   */
  beforeUpdate?: (pending: Migration[]) => Promise<void>;
}

/** Applies pending migrations in order. Each migration and its version row commit atomically. */
export async function migrate(db: DbAdapter, migrations: Migration[], options: MigrateOptions = {}): Promise<number[]> {
  await db.executeBatch(BOOTSTRAP);
  const done = new Set(
    (await db.select<{ version: number }>('SELECT version FROM schema_migrations')).map((r) => Number(r.version)),
  );
  const ordered = [...migrations].sort((a, b) => a.version - b.version);
  const versions = new Set<number>();
  for (const m of ordered) {
    if (versions.has(m.version)) throw new Error(`Duplicate migration version ${m.version}`);
    versions.add(m.version);
  }
  const pending = ordered.filter((m) => !done.has(m.version));
  if (pending.length && done.size && options.beforeUpdate) await options.beforeUpdate(pending);
  const applied: number[] = [];
  for (const m of ordered) {
    if (done.has(m.version)) continue;
    const name = m.name.replace(/'/g, "''");
    await db.executeBatch(`${m.up}\nINSERT INTO schema_migrations (version, name) VALUES (${m.version}, '${name}');`);
    applied.push(m.version);
  }
  return applied;
}

export async function currentVersion(db: DbAdapter): Promise<number> {
  const rows = await db.select<{ v: number | null }>('SELECT MAX(version) AS v FROM schema_migrations');
  return Number(rows[0]?.v ?? 0);
}
