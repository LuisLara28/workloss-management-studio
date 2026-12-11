/**
 * Master data maintained in Settings: machines, departments, owners and priorities.
 * Records are never deleted from here (history and imports reference them); they are deactivated instead.
 * Demo records are read-only, so removing the demo never takes a user's edits with it.
 */
import { z } from 'zod';
import type { DbAdapter } from '@/database/adapter';
import { auditStatement } from './entity.repo';

const name = z.string().trim().min(1, 'Write a name').max(120);

export const MachineEditSchema = z.object({
  name,
  processType: z.enum(['flame', 'bake', 'other']),
  displayOrder: z.number().int().min(0).max(999),
  active: z.boolean(),
  /** Amounts counted in Workloss figures. */
  inAnalysis: z.boolean().default(true),
  /** Shown in order lists, order counts and machine breakdowns (UNKNOWN: hidden, amounts still counted). */
  listed: z.boolean().default(true),
});
export const DepartmentEditSchema = z.object({ name, active: z.boolean() });
export const OwnerEditSchema = z.object({
  name,
  email: z.string().trim().email('Enter a valid email').or(z.literal('')).nullable(),
  departmentId: z.number().int().positive().nullable(),
  active: z.boolean(),
});
export const PriorityEditSchema = z.object({ label: name, rank: z.number().int().min(1).max(99), active: z.boolean() });

export interface MachineRow { id: number; code: string; name: string; processType: 'flame' | 'bake' | 'other'; displayOrder: number; active: boolean; inAnalysis: boolean; listed: boolean; isDemo: boolean; orders: number; effectiveFrom: string | null; effectiveTo: string | null }
export interface DepartmentRow { id: number; name: string; active: boolean; isDemo: boolean }
export interface OwnerRow { id: number; name: string; email: string | null; departmentId: number | null; department: string | null; active: boolean; isDemo: boolean }
export interface PriorityRow { code: string; label: string; rank: number; active: boolean }

const bool = (v: unknown) => Number(v) === 1;

export async function listCatalog(db: DbAdapter) {
  const [machines, departments, owners, priorities] = await Promise.all([
    db.select<Record<string, unknown>>(
      `SELECT m.*, (SELECT COUNT(*) FROM production_orders po WHERE po.machine_id = m.id) AS orders FROM machines m ORDER BY m.display_order, m.code`,
    ),
    db.select<Record<string, unknown>>('SELECT * FROM departments ORDER BY name'),
    db.select<Record<string, unknown>>('SELECT o.*, d.name AS department FROM owners o LEFT JOIN departments d ON d.id = o.department_id ORDER BY o.name'),
    db.select<Record<string, unknown>>('SELECT * FROM priority_levels ORDER BY rank'),
  ]);
  return {
    machines: machines.map<MachineRow>((r) => ({
      id: Number(r.id), code: String(r.code), name: String(r.name), processType: r.process_type as MachineRow['processType'],
      displayOrder: Number(r.display_order), active: bool(r.is_active), inAnalysis: bool(r.in_analysis), listed: bool(r.listed), isDemo: bool(r.is_demo), orders: Number(r.orders),
      effectiveFrom: (r.effective_from as string | null) ?? null, effectiveTo: (r.effective_to as string | null) ?? null,
    })),
    departments: departments.map<DepartmentRow>((r) => ({ id: Number(r.id), name: String(r.name), active: bool(r.is_active), isDemo: bool(r.is_demo) })),
    owners: owners.map<OwnerRow>((r) => ({
      id: Number(r.id), name: String(r.name), email: (r.email as string | null) ?? null, departmentId: r.department_id === null ? null : Number(r.department_id),
      department: (r.department as string | null) ?? null, active: bool(r.is_active), isDemo: bool(r.is_demo),
    })),
    priorities: priorities.map<PriorityRow>((r) => ({ code: String(r.code), label: String(r.label), rank: Number(r.rank), active: bool(r.is_active) })),
  };
}

async function assertEditable(db: DbAdapter, table: string, id: number) {
  const r = (await db.select<{ is_demo: number }>(`SELECT is_demo FROM ${table} WHERE id = ?`, [id]))[0];
  if (!r) throw new Error('Record not found.');
  if (Number(r.is_demo) === 1) throw new Error('Demo records are read-only. Remove the demo data or add your own record.');
}

export async function updateMachine(db: DbAdapter, id: number, input: z.input<typeof MachineEditSchema>): Promise<void> {
  const v = MachineEditSchema.parse(input);
  await assertEditable(db, 'machines', id);
  await db.transaction([
    {
      sql: "UPDATE machines SET name = ?, process_type = ?, display_order = ?, is_active = ?, in_analysis = ?, listed = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
      params: [v.name, v.processType, v.displayOrder, v.active ? 1 : 0, v.inAnalysis ? 1 : 0, v.listed ? 1 : 0, id],
    },
    auditStatement('machine', id, 'update', `Machine updated: ${v.name}`, v),
  ]);
}

export async function saveDepartment(db: DbAdapter, id: number | null, input: z.input<typeof DepartmentEditSchema>): Promise<void> {
  const v = DepartmentEditSchema.parse(input);
  if (id === null) {
    await db.execute('INSERT INTO departments (name, is_active) VALUES (?, ?)', [v.name, v.active ? 1 : 0]);
    return;
  }
  await assertEditable(db, 'departments', id);
  await db.execute("UPDATE departments SET name = ?, is_active = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [v.name, v.active ? 1 : 0, id]);
}

export async function saveOwner(db: DbAdapter, id: number | null, input: z.input<typeof OwnerEditSchema>): Promise<void> {
  const v = OwnerEditSchema.parse(input);
  const params = [v.name, v.email || null, v.departmentId, v.active ? 1 : 0];
  if (id === null) {
    await db.execute('INSERT INTO owners (name, email, department_id, is_active) VALUES (?, ?, ?, ?)', params);
    return;
  }
  await assertEditable(db, 'owners', id);
  await db.execute("UPDATE owners SET name = ?, email = ?, department_id = ?, is_active = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [...params, id]);
}

/** Priorities keep their code (records refer to it); label, order and availability can change. */
export async function updatePriority(db: DbAdapter, code: string, input: z.input<typeof PriorityEditSchema>): Promise<void> {
  const v = PriorityEditSchema.parse(input);
  const clash = await db.select('SELECT 1 FROM priority_levels WHERE rank = ? AND code <> ?', [v.rank, code]);
  if (clash.length) throw new Error(`Another priority already uses order ${v.rank}.`);
  await db.execute('UPDATE priority_levels SET label = ?, rank = ?, is_active = ? WHERE code = ?', [v.label, v.rank, v.active ? 1 : 0, code]);
}
