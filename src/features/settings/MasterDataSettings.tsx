import { useQuery, useQueryClient } from '@tanstack/react-query';
import { num } from '@/utils/format';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, TextInput } from '@/components/ui/form';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { listCatalog, saveDepartment, saveOwner, updateMachine, updatePriority, type DepartmentRow, type MachineRow, type OwnerRow, type PriorityRow } from '@/repositories/catalog.repo';
import { cn } from '@/utils/cn';
import { errorMessage } from '@/utils/errors';
import { SettingsCard } from './GeneralSettings';
import { ProgramsSettings, UsagePopover } from './ProgramsSettings';

const cell = 'px-3 py-1.5';
const input = 'h-7 text-xs';

function useCatalog() {
  return useQuery({ queryKey: ['catalog'], queryFn: async () => listCatalog(await getDb()) });
}

function useSave() {
  const qc = useQueryClient();
  const toast = useToast();
  return async (fn: () => Promise<void>, done: string) => {
    try {
      await fn();
      await qc.invalidateQueries();
      toast.success(done);
      return true;
    } catch (e) {
      toast.error('Not saved', errorMessage(e));
      return false;
    }
  };
}

function Active({ value, onChange, disabled }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-center gap-1.5 text-xs">
      <input type="checkbox" checked={value} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> Active
    </label>
  );
}

function MachineLine({ m }: { m: MachineRow }) {
  const save = useSave();
  const [v, setV] = useState({ name: m.name, processType: m.processType, displayOrder: m.displayOrder, active: m.active, inAnalysis: m.inAnalysis, listed: m.listed });
  const dirty =
    v.name !== m.name ||
    v.processType !== m.processType ||
    v.displayOrder !== m.displayOrder ||
    v.active !== m.active ||
    v.inAnalysis !== m.inAnalysis ||
    v.listed !== m.listed;
  const mode = !v.inAnalysis ? 'excluded' : v.listed ? 'counted' : 'hidden';
  return (
    <tr className="border-t border-line">
      <td className={cn(cell, 'font-mono')}>
        {m.code} {m.isDemo ? <Badge>Demo</Badge> : null}
      </td>
      <td className={cell}>
        <TextInput className={input} value={v.name} disabled={m.isDemo} onChange={(e) => setV({ ...v, name: e.target.value })} aria-label={`Name of ${m.code}`} />
      </td>
      <td className={cell}>
        <Select className={input} value={v.processType} disabled={m.isDemo} onChange={(e) => setV({ ...v, processType: e.target.value as MachineRow['processType'] })} aria-label={`Process of ${m.code}`}>
          <option value="flame">Flame</option>
          <option value="bake">Bake</option>
          <option value="other">Other</option>
        </Select>
      </td>
      <td className={cell}>
        <TextInput className={cn(input, 'max-w-16')} inputMode="numeric" value={v.displayOrder} disabled={m.isDemo} onChange={(e) => setV({ ...v, displayOrder: Number(e.target.value.replace(/\D/g, '') || 0) })} aria-label={`Order of ${m.code}`} />
      </td>
      <td className={cn(cell, 'text-right text-ink-3 tabular')}>{num(m.orders)}</td>
      <td className={cell}>
        <Select
          className={input}
          value={mode}
          disabled={m.isDemo}
          aria-label={`Workloss use of ${m.code}`}
          onChange={(e) => {
            const next = e.target.value;
            setV({ ...v, inAnalysis: next !== 'excluded', listed: next === 'counted' });
          }}
        >
          <option value="counted">Counted</option>
          <option value="hidden">Counted, hidden in lists</option>
          <option value="excluded">Not counted</option>
        </Select>
      </td>
      <td className={cell}>
        <Active value={v.active} disabled={m.isDemo} onChange={(active) => setV({ ...v, active })} />
      </td>
      <td className={cn(cell, 'text-right')}>
        <span className="inline-flex items-center gap-1">
          <UsagePopover entity="machine" id={m.id} code={m.code} disabled={m.isDemo} effective={{ from: m.effectiveFrom, to: m.effectiveTo }} />
          <Button size="sm" variant={dirty ? 'primary' : 'ghost'} disabled={!dirty || m.isDemo} onClick={() => void save(async () => updateMachine(await getDb(), m.id, v), `${m.code} saved`)}>
            Save
          </Button>
        </span>
      </td>
    </tr>
  );
}

function NamedLine({ row, onSave }: { row: DepartmentRow; onSave: (v: { name: string; active: boolean }) => Promise<boolean> }) {
  const [v, setV] = useState({ name: row.name, active: row.active });
  const dirty = v.name !== row.name || v.active !== row.active;
  return (
    <li className="flex items-center gap-2 border-t border-line px-3 py-1.5">
      <TextInput className={cn(input, 'flex-1')} value={v.name} disabled={row.isDemo} onChange={(e) => setV({ ...v, name: e.target.value })} aria-label="Department name" />
      {row.isDemo ? <Badge>Demo</Badge> : null}
      <Active value={v.active} disabled={row.isDemo} onChange={(active) => setV({ ...v, active })} />
      <UsagePopover entity="department" id={row.id} code={row.name} disabled={row.isDemo} />
      <Button size="sm" variant={dirty ? 'primary' : 'ghost'} disabled={!dirty || row.isDemo} onClick={() => void onSave(v)}>
        Save
      </Button>
    </li>
  );
}

function OwnerLine({ row, departments }: { row: OwnerRow; departments: DepartmentRow[] }) {
  const save = useSave();
  const [v, setV] = useState({ name: row.name, email: row.email ?? '', departmentId: row.departmentId, active: row.active });
  const dirty = v.name !== row.name || v.email !== (row.email ?? '') || v.departmentId !== row.departmentId || v.active !== row.active;
  return (
    <tr className="border-t border-line">
      <td className={cell}>
        <TextInput className={input} value={v.name} disabled={row.isDemo} onChange={(e) => setV({ ...v, name: e.target.value })} aria-label="Owner name" />
      </td>
      <td className={cell}>
        <TextInput className={input} value={v.email} disabled={row.isDemo} onChange={(e) => setV({ ...v, email: e.target.value })} aria-label="Owner email" placeholder="name@company.com" />
      </td>
      <td className={cell}>
        <Select className={input} value={v.departmentId ?? ''} disabled={row.isDemo} onChange={(e) => setV({ ...v, departmentId: e.target.value ? Number(e.target.value) : null })} aria-label="Owner department">
          <option value="">No department</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      </td>
      <td className={cell}>
        <span className="flex items-center gap-2">
          <Active value={v.active} disabled={row.isDemo} onChange={(active) => setV({ ...v, active })} />
          {row.isDemo ? <Badge>Demo</Badge> : null}
        </span>
      </td>
      <td className={cn(cell, 'text-right')}>
        <span className="inline-flex items-center gap-1">
          <UsagePopover entity="owner" id={row.id} code={row.name} disabled={row.isDemo} />
          <Button size="sm" variant={dirty ? 'primary' : 'ghost'} disabled={!dirty || row.isDemo} onClick={() => void save(async () => saveOwner(await getDb(), row.id, v), `${v.name} saved`)}>
            Save
          </Button>
        </span>
      </td>
    </tr>
  );
}

function PriorityLine({ row }: { row: PriorityRow }) {
  const save = useSave();
  const [v, setV] = useState({ label: row.label, rank: row.rank, active: row.active });
  const dirty = v.label !== row.label || v.rank !== row.rank || v.active !== row.active;
  return (
    <li className="flex items-center gap-2 border-t border-line px-3 py-1.5">
      <span className="w-16 shrink-0 font-mono text-xs text-ink-3">{row.code}</span>
      <TextInput className={cn(input, 'min-w-0 flex-1')} value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} aria-label={`Label of ${row.code}`} />
      <TextInput className={cn(input, 'max-w-14 shrink-0')} inputMode="numeric" value={v.rank} onChange={(e) => setV({ ...v, rank: Number(e.target.value.replace(/\D/g, '') || 0) })} aria-label={`Order of ${row.code}`} />
      <Active value={v.active} onChange={(active) => setV({ ...v, active })} />
      <Button size="sm" variant={dirty ? 'primary' : 'ghost'} disabled={!dirty} onClick={() => void save(async () => updatePriority(await getDb(), row.code, v), `${row.code} saved`)}>
        Save
      </Button>
    </li>
  );
}

export function MasterDataSettings() {
  const q = useCatalog();
  const save = useSave();
  const [newDept, setNewDept] = useState('');
  const [newOwner, setNewOwner] = useState('');
  const c = q.data;
  if (!c) return null;
  const head = (cols: string[]) => (
    <thead className="text-2xs text-ink-3">
      <tr>
        {cols.map((h, i) => (
          <th key={h || i} className={cn('px-3 py-1.5 text-left font-medium', h === 'Orders' && 'text-right')}>
            {h}
          </th>
        ))}
      </tr>
    </thead>
  );
  return (
    <div className="space-y-(--gap)">
      <p className="text-xs text-ink-3">
        Records in use are deactivated or archived instead of deleted, because imports, orders and history refer to them; Usage shows what refers to a
        record, and a record nothing refers to can be deleted. Demo records are read-only. Classes and defects come from the imported files and the defect catalog.
      </p>
      <SettingsCard
        title="Machines"
        description="Name, process (flame or bake) and display order. Workloss: “Counted, hidden in lists” keeps the amounts in totals (as Cognos does) but leaves the machine out of order lists, order counts and machine charts, as for UNKNOWN (orders without a machine); “Not counted” leaves it out of every figure. Orders always stay stored. Inactive machines leave the filters but keep their history."
      >
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full text-xs">
            {head(['Code', 'Name', 'Process', 'Order', 'Orders', 'Workloss', 'Status', ''])}
            <tbody>
              {c.machines.map((m) => (
                <MachineLine key={`${m.id}-${m.name}-${m.processType}-${m.displayOrder}-${m.active}-${m.inAnalysis}-${m.listed}`} m={m} />
              ))}
            </tbody>
          </table>
        </div>
      </SettingsCard>
      <ProgramsSettings />
      <div className="grid grid-cols-1 gap-(--gap) xl:grid-cols-2">
        <SettingsCard title="Departments" description="Used by investigations, actions, projects and owners.">
          <ul className="-mx-5">
            {c.departments.map((d) => (
              <NamedLine key={`${d.id}-${d.name}-${d.active}`} row={d} onSave={(v) => save(async () => saveDepartment(await getDb(), d.id, v), `${v.name} saved`)} />
            ))}
          </ul>
          <form
            className="mt-3 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await save(async () => saveDepartment(await getDb(), null, { name: newDept, active: true }), `${newDept} added`)) setNewDept('');
            }}
          >
            <TextInput value={newDept} onChange={(e) => setNewDept(e.target.value)} placeholder="New department" aria-label="New department" />
            <Button type="submit" size="sm" className="h-8" disabled={!newDept.trim()}>
              <Plus size={12} /> Add
            </Button>
          </form>
        </SettingsCard>
        <SettingsCard title="Priorities" description="Label and order of each priority level. The code is kept because records refer to it.">
          <ul className="-mx-5">
            {c.priorities.map((p) => (
              <PriorityLine key={`${p.code}-${p.label}-${p.rank}-${p.active}`} row={p} />
            ))}
          </ul>
        </SettingsCard>
      </div>
      <SettingsCard title="Owners" description="People who own investigations, actions and projects.">
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full text-xs">
            {head(['Name', 'Email', 'Department', 'Status', ''])}
            <tbody>
              {c.owners.map((o) => (
                <OwnerLine key={`${o.id}-${o.name}-${o.email}-${o.departmentId}-${o.active}`} row={o} departments={c.departments} />
              ))}
            </tbody>
          </table>
        </div>
        <form
          className="mt-3 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save(async () => saveOwner(await getDb(), null, { name: newOwner, email: '', departmentId: null, active: true }), `${newOwner} added`)) setNewOwner('');
          }}
        >
          <TextInput value={newOwner} onChange={(e) => setNewOwner(e.target.value)} placeholder="New owner" aria-label="New owner" className="max-w-xs" />
          <Button type="submit" size="sm" className="h-8" disabled={!newOwner.trim()}>
            <Plus size={12} /> Add
          </Button>
        </form>
      </SettingsCard>
    </div>
  );
}
