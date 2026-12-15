import { isTauri } from '@tauri-apps/api/core';
import type { DbAdapter } from './adapter';
import { MIGRATIONS } from './migrations';
import { migrate } from './migrator';
import { seedDefaults } from '@/repositories/settings.repo';
import { isProductivityDemoPreview } from '@/services/demo/preview-mode';

let instance: DbAdapter | null = null;
let pending: Promise<DbAdapter> | null = null;

async function open(): Promise<DbAdapter> {
  let db: DbAdapter;
  if (isTauri()) {
    const { TauriAdapter } = await import('./tauri-adapter');
    db = new TauriAdapter();
  } else {
    const { BrowserAdapter } = await import('./browser-adapter');
    db = await BrowserAdapter.create({ transient: isProductivityDemoPreview });
  }
  // Before changing the structure of a database that holds data, the desktop app saves a backup in its backups
  // folder (Data Management > Backups lists it). The browser preview has no files to back up.
  let backupPath: string | null = null;
  const applied = await migrate(db, MIGRATIONS, {
    beforeUpdate: async () => {
      if (!isTauri()) return;
      const { desktopDb } = await import('./tauri-adapter');
      try {
        backupPath = await desktopDb.backup();
      } catch (e) {
        throw new Error(`The database needs an update, but the automatic backup before it failed, so nothing was changed: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  });
  if (backupPath && applied.length) {
    await db.execute("INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes) VALUES ('database', NULL, 'backup', ?, ?)", [
      `Automatic backup before database update to version ${Math.max(...applied)}`,
      JSON.stringify({ path: backupPath, migrations: applied }),
    ]);
  }
  await seedDefaults(db);
  if (isProductivityDemoPreview && db.kind === 'browser') {
    const { seedProductivityPreview } = await import('@/repositories/productivity-demo.repo');
    const { todayISO, shiftISO } = await import('@/utils/dates');
    await seedProductivityPreview(db, shiftISO(todayISO(), -1));
  }
  return db;
}

/** Opens the database once (running migrations) and returns the shared adapter. */
export function getDb(): Promise<DbAdapter> {
  if (instance) return Promise.resolve(instance);
  pending ??= open().then((db) => {
    instance = db;
    return db;
  });
  return pending;
}

export function dbIfReady(): DbAdapter | null {
  return instance;
}
