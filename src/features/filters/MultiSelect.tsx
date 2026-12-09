import { Check, ChevronDown, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Popover } from '@/components/ui/popover';
import { cn } from '@/utils/cn';

export interface Option<T extends string | number = number> {
  id: T;
  label: string;
  hint?: string | null;
}

export function MultiSelect<T extends string | number = number>({
  label,
  allLabel,
  options,
  value,
  onChange,
  searchable = false,
}: {
  label: string;
  allLabel: string;
  options: Option<T>[];
  value: T[];
  onChange: (ids: T[]) => void;
  searchable?: boolean;
}) {
  const [query, setQuery] = useState('');
  const selected = new Set(value);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q)) : options;
  }, [options, query]);

  const summary =
    value.length === 0
      ? allLabel
      : value.length === 1
        ? (options.find((o) => o.id === value[0])?.label ?? '1 selected')
        : `${value.length} ${label.toLowerCase()}`;

  const toggle = (id: T) => onChange(selected.has(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <Popover
      className="w-72"
      trigger={({ toggle: open, open: isOpen }) => (
        <button
          type="button"
          onClick={open}
          aria-label={`${label}: ${summary}`}
          className={cn(
            'flex h-7 max-w-52 items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors',
            value.length ? 'border-line-strong bg-surface text-ink' : 'border-line bg-surface text-ink-2 hover:border-line-strong',
            isOpen && 'border-line-strong',
          )}
        >
          <span className="text-ink-3">{label}</span>
          <span className="truncate font-medium">{summary}</span>
          <ChevronDown size={13} className="shrink-0 text-ink-3" />
        </button>
      )}
    >
      {searchable ? (
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={13} className="text-ink-3" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${label.toLowerCase()}`}
            className="h-9 flex-1 bg-transparent text-xs outline-none placeholder:text-ink-3"
          />
        </div>
      ) : null}
      <div className="max-h-64 overflow-y-auto p-1">
        {filtered.length === 0 ? <p className="px-3 py-4 text-center text-xs text-ink-3">No matches</p> : null}
        {filtered.map((o) => {
          const on = selected.has(o.id);
          return (
            <button
              key={String(o.id)}
              type="button"
              role="menuitemcheckbox"
              aria-checked={on}
              onClick={() => toggle(o.id)}
              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-3"
            >
              <span className={cn('flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border', on ? 'border-ink bg-ink text-surface' : 'border-line-strong')}>
                {on ? <Check size={10} strokeWidth={3} /> : null}
              </span>
              <span className="min-w-0 flex-1 whitespace-normal break-words">{o.label}</span>
              {o.hint ? <span className="truncate text-2xs text-ink-3">{o.hint}</span> : null}
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between border-t border-line px-3 py-2 text-xs">
        <span className="text-ink-3">{value.length ? `${value.length} selected` : 'Showing all'}</span>
        <button type="button" disabled={!value.length} onClick={() => onChange([])} className="text-ink-2 hover:text-ink disabled:opacity-40">
          Clear
        </button>
      </div>
    </Popover>
  );
}
