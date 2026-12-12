import { CalendarClock, CalendarDays, Info, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMasterData } from '@/app/queries';
import { Button } from '@/components/ui/button';
import { Popover } from '@/components/ui/popover';
import { Segmented } from '@/components/ui/segmented';
import type { DatePreset } from '@/types/filters';
import { cn } from '@/utils/cn';
import { date, shortDate } from '@/utils/format';
import { DataStatusList } from './DataStatus';
import { useFilters } from './filters-context';
import { MultiSelect } from './MultiSelect';
import { PersonnelFilter } from './PersonnelFilter';

const PRESETS: { value: Exclude<DatePreset, 'custom'>; label: string }[] = [
  { value: '7d', label: '7D' },
  { value: '14d', label: '14D' },
  { value: '28d', label: '28D' },
  { value: '90d', label: '90D' },
  { value: 'mtd', label: 'MTD' },
  { value: 'prev_month', label: 'Prev. month' },
];

/** Where preset periods end: the latest production date (default) or a date the user picks. */
function EndControl() {
  const f = useFilters();
  const [picked, setPicked] = useState(f.end.mode === 'date' ? f.end.date : (f.latestProduction ?? ''));
  const latest = f.end.mode === 'latest';
  return (
    <Popover
      className="w-72 p-3"
      trigger={({ toggle }) => (
        <button
          type="button"
          onClick={toggle}
          title="End date of the period"
          className={cn(
            'flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs',
            latest ? 'border-line bg-surface text-ink-2 hover:border-line-strong' : 'border-line-strong bg-surface text-ink',
          )}
        >
          <CalendarClock size={13} className="text-ink-3" />
          {latest ? 'Ends on latest production' : `Ends ${shortDate(f.anchor)}`}
        </button>
      )}
    >
      {(close) => (
        <div className="space-y-2.5 text-xs">
          <p className="font-medium">Period end date</p>
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name="end-anchor"
              checked={latest}
              onChange={() => {
                f.setEnd({ mode: 'latest' });
                close();
              }}
              className="mt-0.5"
            />
            <span>
              Latest complete production date
              <span className="block text-2xs text-ink-3">{f.latestProduction ? date(f.latestProduction, 'EEE, MMM d, yyyy') : 'No production data yet'}</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name="end-anchor" checked={!latest} onChange={() => picked && f.setEnd({ mode: 'date', date: picked })} className="mt-0.5" />
            <span className="flex-1">
              A date I choose
              <input
                type="date"
                value={picked}
                onChange={(e) => {
                  setPicked(e.target.value);
                  if (e.target.value) f.setEnd({ mode: 'date', date: e.target.value });
                }}
                className="mt-1 h-8 w-full rounded-md border border-line bg-surface-2 px-2 text-xs text-ink"
              />
            </span>
          </label>
          <p className="text-2xs text-ink-3">Presets count calendar days back from this date, the date itself included.</p>
        </div>
      )}
    </Popover>
  );
}

function DatesInfo() {
  const f = useFilters();
  return (
    <Popover
      align="end"
      className="w-64 p-3.5"
      trigger={({ toggle }) => (
        <button type="button" onClick={toggle} className="ml-auto flex items-center gap-1.5 rounded-md px-1.5 py-1 text-2xs text-ink-3 hover:bg-surface-3 hover:text-ink">
          <Info size={12} /> Data through {f.latestProduction ? date(f.latestProduction, 'MMM d, yyyy') : '—'}
        </button>
      )}
    >
      {() => <DataStatusList />}
    </Popover>
  );
}

function CustomRange() {
  const { filters, setRange } = useFilters();
  const [from, setFrom] = useState(filters?.from ?? '');
  const [to, setTo] = useState(filters?.to ?? '');
  useEffect(() => {
    if (filters) {
      setFrom(filters.from);
      setTo(filters.to);
    }
  }, [filters]);
  if (!filters) return null;
  const custom = filters.preset === 'custom';
  return (
    <Popover
      className="w-64 p-3"
      trigger={({ toggle }) => (
        <button
          type="button"
          onClick={toggle}
          className={cn(
            'flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs tabular',
            custom ? 'border-line-strong bg-surface text-ink' : 'border-line bg-surface text-ink-2 hover:border-line-strong',
          )}
        >
          <CalendarDays size={13} className="text-ink-3" />
          {shortDate(filters.from)} – {shortDate(filters.to)}
        </button>
      )}
    >
      {(close) => (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (from && to) {
              setRange(from, to);
              close();
            }
          }}
          className="space-y-2.5"
        >
          <p className="text-xs font-medium">Custom range</p>
          <label className="block text-2xs text-ink-3">
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 h-8 w-full rounded-md border border-line bg-surface-2 px-2 text-xs text-ink" />
          </label>
          <label className="block text-2xs text-ink-3">
            To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 h-8 w-full rounded-md border border-line bg-surface-2 px-2 text-xs text-ink" />
          </label>
          <Button type="submit" variant="primary" size="sm" className="w-full justify-center" disabled={!from || !to}>
            Apply range
          </Button>
        </form>
      )}
    </Popover>
  );
}

export function FilterBar() {
  const f = useFilters();
  const master = useMasterData();
  if (!f.filters) return <div className="h-7" />;
  const m = master.data;
  return (
    <div data-surface="filters" className="flex flex-wrap items-center gap-2">
      <Segmented
        label="Date range"
        value={f.filters.preset === 'custom' ? ('' as Exclude<DatePreset, 'custom'>) : f.filters.preset}
        options={PRESETS}
        onChange={f.setPreset}
      />
      <CustomRange />
      {f.filters.preset !== 'custom' ? <EndControl /> : null}
      <span className="mx-1 h-4 w-px bg-line" />
      <MultiSelect
        label="Machines"
        allLabel="All"
        options={(m?.machines ?? []).map((x) => ({ id: x.id, label: x.code, hint: x.name }))}
        value={f.filters.machineIds}
        onChange={f.setMachines}
      />
      <MultiSelect
        label="Programs"
        allLabel="All"
        searchable
        options={(m?.programs ?? []).map((x) => ({ id: x.id, label: x.code }))}
        value={f.filters.programIds}
        onChange={f.setPrograms}
      />
      <MultiSelect
        label="Classes"
        allLabel="All"
        options={(m?.classes ?? []).map((x) => ({ id: x.id, label: x.code, hint: x.name }))}
        value={f.filters.classIds}
        onChange={f.setClasses}
      />
      <PersonnelFilter />
      {f.activeCount > 0 || f.filters.preset === 'custom' || f.end.mode === 'date' ? (
        <Button variant="ghost" size="sm" onClick={f.reset}>
          <RotateCcw size={12} /> Reset
        </Button>
      ) : null}
      <DatesInfo />
    </div>
  );
}
