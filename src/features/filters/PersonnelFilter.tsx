import { useQuery } from '@tanstack/react-query';
import { Check, ChevronDown } from 'lucide-react';
import { Popover } from '@/components/ui/popover';
import { getDb } from '@/database/client';
import { personnelOptions } from '@/repositories/personnel.repo';
import { cn } from '@/utils/cn';
import { useFilters } from './filters-context';

type Field = 'shifts' | 'supervisors' | 'leaders';
const GROUPS: { field: Field; label: string; options: 'shifts' | 'supervisors' | 'leaders' }[] = [
  { field: 'shifts', label: 'Shift', options: 'shifts' },
  { field: 'supervisors', label: 'Supervisor', options: 'supervisors' },
  { field: 'leaders', label: 'Leader', options: 'leaders' },
];

/**
 * Shift, supervisor and leader filter of the filter bar. Values are those Personnel Management resolves for the orders
 * (names, and the status labels Unassigned, Conflict, Not Tracked…), so a filter never invents an assignment.
 * It narrows every figure the same way as the machine, program and class filters.
 */
export function PersonnelFilter() {
  const f = useFilters();
  const q = useQuery({ queryKey: ['personnel-options'], queryFn: async () => personnelOptions(await getDb()) });
  if (!f.filters) return null;
  const picked = (field: Field) => f.filters?.[field] ?? [];
  const total = GROUPS.reduce((n, g) => n + picked(g.field).length, 0);
  const summary =
    total === 0
      ? 'All'
      : total === 1
        ? (GROUPS.map((g) => picked(g.field)[0]).find(Boolean) ?? '1 selected')
        : `${total} selected`;
  const toggle = (field: Field, value: string) => {
    const now = picked(field);
    f.setPersonnel({ [field]: now.includes(value) ? now.filter((v) => v !== value) : [...now, value] });
  };
  return (
    <Popover
      align="end"
      className="w-80"
      trigger={({ toggle: open, open: isOpen }) => (
        <button
          type="button"
          onClick={open}
          aria-label={`Personnel: ${summary}`}
          className={cn(
            'flex h-7 max-w-56 items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors',
            total ? 'border-line-strong bg-surface text-ink' : 'border-line bg-surface text-ink-2 hover:border-line-strong',
            isOpen && 'border-line-strong',
          )}
        >
          <span className="text-ink-3">Personnel</span>
          <span className="truncate font-medium">{summary}</span>
          <ChevronDown size={13} className="shrink-0 text-ink-3" />
        </button>
      )}
    >
      <div className="max-h-[22rem] overflow-y-auto p-1">
        {q.isLoading ? <p className="px-3 py-4 text-center text-xs text-ink-3">Loading personnel…</p> : null}
        {q.isError ? <p className="px-3 py-4 text-xs text-bad-ink">Personnel could not be loaded.</p> : null}
        {q.data
          ? GROUPS.map((g) => (
              <div key={g.field} className="py-1">
                <p className="px-2 pb-1 text-2xs font-medium text-ink-3">{g.label}</p>
                {q.data[g.options].length === 0 ? <p className="px-2 py-1 text-2xs text-ink-3">No values yet</p> : null}
                {q.data[g.options].map((v) => {
                  const on = picked(g.field).includes(v);
                  return (
                    <button
                      key={v}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={on}
                      onClick={() => toggle(g.field, v)}
                      className="flex min-h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-3"
                    >
                      <span className={cn('flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border', on ? 'border-ink bg-ink text-surface' : 'border-line-strong')}>
                        {on ? <Check size={10} strokeWidth={3} /> : null}
                      </span>
                      <span className="min-w-0 flex-1 whitespace-normal break-words">{v}</span>
                    </button>
                  );
                })}
              </div>
            ))
          : null}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs">
        <span className="text-2xs text-ink-3">Assignments from Settings › Personnel Management</span>
        <button type="button" disabled={!total} onClick={() => f.setPersonnel({ shifts: [], supervisors: [], leaders: [] })} className="text-ink-2 hover:text-ink disabled:opacity-40">
          Clear
        </button>
      </div>
    </Popover>
  );
}
