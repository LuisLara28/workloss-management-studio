import { describe, expect, it } from 'vitest';
import { MIGRATIONS } from '@/database/migrations';
import { currentVersion, migrate } from '@/database/migrator';
import { freshDb } from './helpers/setup';

async function seedMaster(db: Awaited<ReturnType<typeof freshDb>>) {
  await db.executeBatch(`
    INSERT INTO machines (id, code, name, process_type) VALUES (1, 'SLF01', 'Flame 1', 'flame'), (2, 'SLO01', 'Bake', 'bake');
    INSERT INTO programs (id, code) VALUES (1, 'PRG-A');
    INSERT INTO production_orders (id, order_number, program_id, machine_id, production_date) VALUES
      (1, 'PO-1', 1, 1, '2026-11-02'), (2, 'PO-2', 1, 2, '2026-11-03'), (3, 'PO-3', 1, 2, '2026-11-03');
  `);
}

describe('migrations', () => {
  it('applies the schema once and records the version', async () => {
    const db = await freshDb();
    expect(await currentVersion(db)).toBe(MIGRATIONS.length);
    expect(await migrate(db, MIGRATIONS)).toEqual([]);
    const tables = await db.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
    const names = tables.map((t) => t.name);
    for (const t of ['programs', 'machines', 'production_orders', 'defects', 'workloss_records', 'investigations', 'actions',
      'projects', 'milestones', 'comments', 'attachments', 'import_batches', 'audit_logs', 'settings']) {
      expect(names).toContain(t);
    }
    expect(await db.select('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('rejects duplicate migration versions', async () => {
    const db = await freshDb();
    await expect(migrate(db, [...MIGRATIONS, { version: 1, name: 'dup', up: '' }])).rejects.toThrow(/Duplicate/);
  });

  it('rolls back a failing migration completely', async () => {
    const db = await freshDb();
    await expect(
      migrate(db, [...MIGRATIONS, { version: 99, name: 'broken', up: 'CREATE TABLE ok_table (id INTEGER); SELECT * FROM missing_table;' }]),
    ).rejects.toThrow(/missing_table/);
    expect(await currentVersion(db)).toBe(MIGRATIONS.length);
    expect(await db.select("SELECT name FROM sqlite_master WHERE name = 'ok_table'")).toEqual([]);
  });
});

describe('upgrades', () => {
  it('migrates a version 1 database to the latest version without losing data', async () => {
    const { NodeAdapter } = await import('./helpers/node-adapter');
    const db = new NodeAdapter();
    await migrate(db, MIGRATIONS.slice(0, 1));
    await db.executeBatch(`
      INSERT INTO import_batches (id, kind, file_name, file_hash, status) VALUES (1, 'workloss_detail', 'a.csv', 'h', 'completed');
      INSERT INTO import_changes (import_batch_id, table_name, record_id, operation) VALUES (1, 'production_orders', 5, 'insert');
    `);
    expect(await migrate(db, MIGRATIONS)).toEqual(MIGRATIONS.map((m) => m.version).filter((v) => v >= 2));
    expect((await db.select<{ target_rate: number }>('SELECT target_rate FROM performance_targets'))[0]?.target_rate).toBe(0.027);
    expect(await db.select('SELECT record_id, operation FROM import_changes')).toEqual([{ record_id: 5, operation: 'insert' }]);
    await db.execute("INSERT INTO import_changes (import_batch_id, table_name, record_id, operation) VALUES (1, 'workloss_records', 9, 'delete')");
    expect((await db.select('SELECT name FROM data_sources')).length).toBe(4);
    expect(await db.select('PRAGMA foreign_key_check')).toEqual([]);
  });
});

describe('integrity constraints', () => {
  it('enforces foreign keys and restrict on master data', async () => {
    const db = await freshDb();
    await seedMaster(db);
    await expect(db.execute("INSERT INTO production_orders (order_number, program_id, machine_id, production_date) VALUES ('X', 99, 1, '2026-11-01')")).rejects.toThrow(/FOREIGN KEY/);
    await expect(db.execute('DELETE FROM programs WHERE id = 1')).rejects.toThrow(/FOREIGN KEY/);
  });

  it('validates date formats', async () => {
    const db = await freshDb();
    await seedMaster(db);
    await expect(db.execute("UPDATE production_orders SET production_date = '11/02/2026' WHERE id = 1")).rejects.toThrow(/CHECK/);
  });

  it('keeps one workloss record per order and component', async () => {
    const db = await freshDb();
    await seedMaster(db);
    await db.execute("INSERT INTO workloss_records (production_order_id, component, net_workloss) VALUES (1, 'FAB', 10)");
    await expect(db.execute("INSERT INTO workloss_records (production_order_id, component, net_workloss) VALUES (1, 'FAB', 12)")).rejects.toThrow(/UNIQUE/);
  });

  it('allows a single upstream link per downstream order', async () => {
    const db = await freshDb();
    await seedMaster(db);
    await db.execute('INSERT INTO order_links (upstream_order_id, downstream_order_id) VALUES (1, 2)');
    await expect(db.execute('INSERT INTO order_links (upstream_order_id, downstream_order_id) VALUES (3, 2)')).rejects.toThrow(/UNIQUE/);
    await expect(db.execute('INSERT INTO order_links (upstream_order_id, downstream_order_id) VALUES (3, 3)')).rejects.toThrow(/CHECK/);
  });

  it('does not complete an action that requires validation without a result', async () => {
    const db = await freshDb();
    await db.execute("INSERT INTO actions (id, code, title, created_date, status) VALUES (1, 'ACT-1', 'Fix', '2026-11-01', 'in_progress')");
    await expect(db.execute("UPDATE actions SET status = 'completed', completion_date = '2026-11-05' WHERE id = 1")).rejects.toThrow(/CHECK/);
    await expect(db.execute("UPDATE actions SET status = 'completed', completion_date = '2026-11-05', actual_result = 'Worked' WHERE id = 1")).rejects.toThrow(/CHECK/);
    await db.execute("UPDATE actions SET status = 'completed', completion_date = '2026-11-05', actual_result = 'Worked', effectiveness = 'effective' WHERE id = 1");
    await expect(db.execute("UPDATE actions SET progress = 120 WHERE id = 1")).rejects.toThrow(/CHECK/);
  });

  it('requires a closure date to close an investigation', async () => {
    const db = await freshDb();
    await db.execute("INSERT INTO investigations (id, code, title, detection_date) VALUES (1, 'INV-1', 'Creases', '2026-11-01')");
    await expect(db.execute("UPDATE investigations SET status = 'closed' WHERE id = 1")).rejects.toThrow(/CHECK/);
    await db.execute("UPDATE investigations SET status = 'closed', closure_date = '2026-11-10' WHERE id = 1");
  });

  it('prevents double-counted savings rows and negative amounts', async () => {
    const db = await freshDb();
    await db.execute("INSERT INTO projects (id, code, name) VALUES (1, 'PRJ-1', 'Alignment')");
    await db.execute("INSERT INTO savings_entries (project_id, period, kind, amount) VALUES (1, '2026-11', 'estimated', 100)");
    await expect(db.execute("INSERT INTO savings_entries (project_id, period, kind, amount) VALUES (1, '2026-11', 'estimated', 50)")).rejects.toThrow(/UNIQUE/);
    await expect(db.execute("INSERT INTO savings_entries (project_id, period, kind, amount) VALUES (1, '2026-12', 'estimated', -5)")).rejects.toThrow(/CHECK/);
    await expect(db.execute("INSERT INTO savings_entries (project_id, period, kind, amount) VALUES (1, '2026-11', 'verified', 80)")).rejects.toThrow(/CHECK/);
  });

  it('removes comments and attachments with their parent', async () => {
    const db = await freshDb();
    await db.execute("INSERT INTO investigations (id, code, title, detection_date) VALUES (7, 'INV-7', 'Dirt', '2026-11-01')");
    await db.execute("INSERT INTO comments (entity_type, entity_id, body) VALUES ('investigation', 7, 'note')");
    await db.execute("INSERT INTO attachments (entity_type, entity_id, file_name, stored_path) VALUES ('investigation', 7, 'a.png', 'investigation/7/a.png')");
    await db.execute('DELETE FROM investigations WHERE id = 7');
    expect(await db.select('SELECT * FROM comments')).toEqual([]);
    expect(await db.select('SELECT * FROM attachments')).toEqual([]);
  });

  it('keeps one global target per period', async () => {
    const db = await freshDb();
    await db.execute("INSERT INTO workloss_targets (scope_type, period, target_rate) VALUES ('global', 'default', 0.02)");
    await expect(db.execute("INSERT INTO workloss_targets (scope_type, period, target_rate) VALUES ('global', 'default', 0.03)")).rejects.toThrow(/UNIQUE/);
    await expect(db.execute("INSERT INTO workloss_targets (scope_type, scope_id, period, target_rate) VALUES ('global', 1, '2026-11', 0.03)")).rejects.toThrow(/CHECK/);
  });
});
