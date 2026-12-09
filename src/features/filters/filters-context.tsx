import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useBounds, useSettings } from '@/app/queries';
import type { DatePreset, EndAnchor, GlobalFilters } from '@/types/filters';
import { presetRange, shiftISO, todayISO } from '@/utils/dates';

interface FiltersCtx {
  filters: GlobalFilters | null;
  /** End date of preset periods: the latest production date, or the date chosen in `end`. */
  anchor: string;
  /** Latest production date in the database (null when empty). */
  latestProduction: string | null;
  end: EndAnchor;
  setEnd: (end: EndAnchor) => void;
  setPreset: (p: Exclude<DatePreset, 'custom'>) => void;
  setRange: (from: string, to: string) => void;
  setMachines: (ids: number[]) => void;
  setPrograms: (ids: number[]) => void;
  setClasses: (ids: number[]) => void;
  /** Personnel: shift, supervisor and leader (names or status labels). */
  setPersonnel: (patch: Partial<Pick<GlobalFilters, 'shifts' | 'supervisors' | 'leaders'>>) => void;
  reset: () => void;
  activeCount: number;
}

const Ctx = createContext<FiltersCtx | null>(null);
const KEY = 'wms.filters';

type Stored = Pick<GlobalFilters, 'preset' | 'from' | 'to' | 'machineIds' | 'programIds' | 'classIds' | 'shifts' | 'supervisors' | 'leaders'> & { end?: EndAnchor };

function readStored(): Stored | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

export function FiltersProvider({ children }: { children: ReactNode }) {
  const bounds = useBounds();
  const settings = useSettings();
  const latestProduction = bounds.data?.lastDate ?? null;
  const defaultPreset = settings.data?.defaultPreset ?? '28d';
  const [state, setState] = useState<Stored | null>(readStored);
  const end: EndAnchor = state?.end ?? { mode: 'latest' };
  const anchor = end.mode === 'date' ? end.date : (latestProduction ?? todayISO());

  // Re-anchor preset ranges whenever the data window changes (for example after loading data).
  useEffect(() => {
    if (!bounds.data || !settings.data) return;
    setState((prev) => {
      if (!prev) return { preset: defaultPreset, ...presetRange(defaultPreset, anchor), machineIds: [], programIds: [], classIds: [] };
      if (prev.preset === 'custom') return prev;
      return { ...prev, ...presetRange(prev.preset, anchor) };
    });
  }, [anchor, bounds.data, settings.data, defaultPreset]);

  useEffect(() => {
    if (state) sessionStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);

  const update = useCallback((patch: Partial<Stored>) => setState((s) => (s ? { ...s, ...patch } : s)), []);

  const value = useMemo<FiltersCtx>(() => {
    // Production inside the data lag (for example the last two days) is still arriving: left out of every figure.
    const lag = settings.data?.calcConfig.dataLagDays ?? 0;
    const filters = state && bounds.data && settings.data ? { ...state, through: lag > 0 ? shiftISO(todayISO(), -lag) : null } : null;
    return {
      filters,
      anchor,
      latestProduction,
      end,
      setEnd: (e) =>
        setState((s) => {
          if (!s) return s;
          const a = e.mode === 'date' ? e.date : (latestProduction ?? todayISO());
          return { ...s, end: e, ...(s.preset === 'custom' ? {} : presetRange(s.preset, a)) };
        }),
      setPreset: (p) => update({ preset: p, ...presetRange(p, anchor) }),
      setRange: (from, to) => update(from <= to ? { preset: 'custom', from, to } : { preset: 'custom', from: to, to: from }),
      setMachines: (ids) => update({ machineIds: ids }),
      setPrograms: (ids) => update({ programIds: ids }),
      setClasses: (ids) => update({ classIds: ids }),
      setPersonnel: (patch) => update(patch),
      reset: () =>
        update({ preset: defaultPreset, end: { mode: 'latest' }, ...presetRange(defaultPreset, latestProduction ?? todayISO()), machineIds: [], programIds: [], classIds: [], shifts: [], supervisors: [], leaders: [] }),
      activeCount: state
        ? state.machineIds.length + state.programIds.length + state.classIds.length + (state.shifts?.length ?? 0) + (state.supervisors?.length ?? 0) + (state.leaders?.length ?? 0)
        : 0,
    };
  }, [state, bounds.data, settings.data, anchor, update, defaultPreset, end, latestProduction]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useFilters(): FiltersCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useFilters outside FiltersProvider');
  return ctx;
}
