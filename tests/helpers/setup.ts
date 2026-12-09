import { MIGRATIONS } from '@/database/migrations';
import { migrate } from '@/database/migrator';
import { seedDefaults } from '@/repositories/settings.repo';
import { NodeAdapter } from './node-adapter';

export async function freshDb(path?: string): Promise<NodeAdapter> {
  const db = new NodeAdapter(path);
  await migrate(db, MIGRATIONS);
  await seedDefaults(db);
  return db;
}
