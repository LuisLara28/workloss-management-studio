import { useState } from 'react';
import { ChevronDown, Check, Search, X } from 'lucide-react';
import { Popover } from '@/components/ui/popover';
import type { OrderSearchField } from '@/repositories/orders.repo';

export const SEARCH_CATEGORIES: { value: OrderSearchField; label: string }[] = [
  { value: 'order', label: 'Order' },
  { value: 'stockItem', label: 'Stock Item' },
  { value: 'program', label: 'Program' },
  { value: 'flameSetup', label: 'Flame Setup' },
  { value: 'nameplate', label: 'Program Nameplate' },
  { value: 'plm', label: 'PLM Code' },
  { value: 'machine', label: 'Machine' },
  { value: 'class', label: 'Class' },
];

export function OrderSearch({ field, value, onChange, options, loading, error }: {
  field: OrderSearchField; value: string; onChange: (value: string) => void;
  options: string[]; loading: boolean; error: boolean;
}) {
  const [search, setSearch] = useState('');
  const label = SEARCH_CATEGORIES.find(c => c.value === field)?.label ?? 'Value';
  const matches = options.filter(v => v.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="flex min-w-0 items-center gap-1">
      <Popover className="w-[min(30rem,80vw)]" trigger={({ toggle, open }) => (
        <button type="button" onClick={() => { setSearch(''); toggle(); }} aria-expanded={open} aria-label={`Select ${label}`}
          className="flex min-h-7 min-w-48 max-w-[30rem] items-center gap-2 rounded-md border border-line bg-surface px-3 py-1.5 text-left text-xs hover:border-line-strong">
          <span className="min-w-0 flex-1 whitespace-normal break-words">{value || `All ${label.toLowerCase()} values`}</span>
          <ChevronDown size={13} className="shrink-0 text-ink-3" />
        </button>
      )}>
        {close => <div className="p-2">
          <label className="flex items-center gap-2 rounded-md border border-line px-2 py-1.5">
            <Search size={14} className="shrink-0 text-ink-3" />
            <input autoFocus aria-label={`Find ${label}`} placeholder={`Find ${label.toLowerCase()}...`} className="min-w-0 flex-1 bg-transparent text-xs outline-none" value={search} onChange={e => setSearch(e.target.value)} />
          </label>
          <div className="my-1 max-h-72 overflow-y-auto" aria-label={`${label} values`}>
            <button type="button" onClick={() => { onChange(''); close(); }} className="flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-xs hover:bg-surface-2">All {label.toLowerCase()} values {!value && <Check size={13} />}</button>
            {loading ? <p className="p-2 text-xs text-ink-3">Loading values…</p> : error ? <p role="alert" className="p-2 text-xs text-bad-ink">Could not load values.</p> : matches.length ? matches.slice(0, 150).map(v => (
              <button key={v} type="button" onClick={() => { onChange(v); close(); }} className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-xs hover:bg-surface-2">
                <span className="min-w-0 flex-1 whitespace-normal break-words">{v}</span>{value === v && <Check size={13} className="shrink-0" />}
              </button>
            )) : <p className="p-2 text-xs text-ink-3">No matching values for these filters.</p>}
          </div>
          {!loading && !error && <p className="border-t border-line pt-2 text-2xs text-ink-3">{matches.length.toLocaleString()} matches{matches.length > 150 ? ' · Showing first 150; type to narrow the list.' : ''}</p>}
        </div>}
      </Popover>
      {value && <button type="button" aria-label="Clear selected value" title="Clear selection" onClick={() => onChange('')} className="rounded-full p-1.5 text-ink-3 hover:bg-surface-3"><X size={13} /></button>}
    </div>
  );
}
