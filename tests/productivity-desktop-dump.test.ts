import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { SqlValue, Statement } from '@/database/adapter';
import { importProductivity } from '@/services/productivity/importer';
import { diskFiles } from './helpers/productivity-files';
import { freshDb } from './helpers/setup';

/**
 * Desktop write-path check. With WMS_PRODUCTIVITY_ROOT and WMS_REPLAY_DIR set, imports the real folder and writes every
 * execute / transaction call (in order) plus an empty schema database to WMS_REPLAY_DIR. Then
 *   WMS_REPLAY=<dir> cargo test --manifest-path src-tauri/Cargo.toml replay_dump -- --ignored
 * replays them through the desktop database code (rusqlite) and checks 15 active snapshots and 80,091 records.
 */
const root = process.env.WMS_PRODUCTIVITY_ROOT;
const out = process.env.WMS_REPLAY_DIR;

it.skipIf(!root || !out)('writes the database calls of a full import for the desktop replay', async () => {
  rmSync(out!, { recursive: true, force: true });
  mkdirSync(out!, { recursive: true });
  const base = join(out!, 'node.db');
  (await freshDb(base)).close();
  copyFileSync(base, join(out!, 'schema.db'));
  const db = await freshDb(base);
  let n = 0;
  const dump = (kind: string, statements: Statement[]) => writeFileSync(join(out!, `${String(n++).padStart(4, '0')}-${kind}.json`), JSON.stringify(statements));
  const execute = db.execute.bind(db);
  const transaction = db.transaction.bind(db);
  db.execute = async (sql: string, params: SqlValue[] = []) => {
    dump('execute', [{ sql, params }]);
    return execute(sql, params);
  };
  db.transaction = async (statements: Statement[]) => {
    dump('transaction', statements);
    return transaction(statements);
  };
  try {
    const r = await importProductivity(db, diskFiles(root!));
    expect(r.results.filter((x) => x.outcome === 'activated')).toHaveLength(15);
  } finally {
    db.close();
  }
}, 120_000);
