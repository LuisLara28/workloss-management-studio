import type { DbAdapter } from '@/database/adapter';

export interface Machine {
  id: number;
  code: string;
  name: string;
  processType: 'flame' | 'bake' | 'other';
  displayOrder: number;
  isDemo: boolean;
}

export interface CodeItem {
  id: number;
  code: string;
  name: string | null;
  isDemo: boolean;
}

export async function listMachines(db: DbAdapter): Promise<Machine[]> {
  const rows = await db.select<Record<string, unknown>>(
    'SELECT id, code, name, process_type, display_order, is_demo FROM machines WHERE is_active = 1 AND in_analysis = 1 AND listed = 1 ORDER BY display_order, code',
  );
  return rows.map((r) => ({
    id: Number(r.id),
    code: String(r.code),
    name: String(r.name),
    processType: r.process_type as Machine['processType'],
    displayOrder: Number(r.display_order),
    isDemo: Number(r.is_demo) === 1,
  }));
}

function toCodeItems(rows: Record<string, unknown>[]): CodeItem[] {
  return rows.map((r) => ({
    id: Number(r.id),
    code: String(r.code),
    name: (r.name as string | null) ?? null,
    isDemo: Number(r.is_demo) === 1,
  }));
}

export async function listPrograms(db: DbAdapter): Promise<CodeItem[]> {
  return toCodeItems(await db.select('SELECT id, code, name, is_demo FROM programs WHERE is_active = 1 ORDER BY code'));
}

export async function listClasses(db: DbAdapter): Promise<CodeItem[]> {
  return toCodeItems(await db.select('SELECT id, code, name, is_demo FROM workloss_classes ORDER BY code'));
}

export async function listDefects(db: DbAdapter): Promise<CodeItem[]> {
  return toCodeItems(await db.select('SELECT id, code, name, is_demo FROM defects WHERE is_active = 1 ORDER BY code'));
}
