import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { getDb } from '@/database/client';
import { activeCounts, anomalyGroups, importLog, listSnapshots } from '@/repositories/productivity.repo';
import { activePeriods, programMapping } from '@/repositories/productivity-kpi.repo';
import { importProductivity, type ImportReport } from '@/services/productivity/importer';
import type { ProductivityFiles } from '@/services/productivity/files';

/** Every productivity query starts with this key, so one invalidation refreshes the whole section after an import. */
export const PQ = ['productivity'] as const;

export function useSnapshots() {
  return useQuery({ queryKey: [...PQ, 'snapshots'], queryFn: async () => listSnapshots(await getDb()) });
}
export function useActiveCounts() {
  return useQuery({ queryKey: [...PQ, 'active-counts'], queryFn: async () => activeCounts(await getDb()) });
}
export function useAnomalyGroups() {
  return useQuery({ queryKey: [...PQ, 'anomaly-groups'], queryFn: async () => anomalyGroups(await getDb()) });
}
export function useImportLog(limit = 100) {
  return useQuery({ queryKey: [...PQ, 'log', limit], queryFn: async () => importLog(await getDb(), limit) });
}
export function useActivePeriods() {
  return useQuery({ queryKey: [...PQ, 'periods'], queryFn: async () => activePeriods(await getDb()) });
}
export function useProgramMapping() {
  return useQuery({ queryKey: [...PQ, 'program-mapping'], queryFn: async () => programMapping(await getDb()) });
}

// One import at a time for the whole app; its progress and last report survive navigation between pages. ---------

export interface ImportRunState {
  running: boolean;
  progress: { done: number; total: number; current: string } | null;
  report: ImportReport | null;
  error: string | null;
  finishedAt: string | null;
}
let state: ImportRunState = { running: false, progress: null, report: null, error: null, finishedAt: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<ImportRunState>) => {
  state = { ...state, ...patch };
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useImportRun(): ImportRunState {
  return useSyncExternalStore(subscribe, () => state);
}

/** Runs one import of the folder and refreshes every productivity query. Never throws: errors land in the state. */
export async function runImport(files: ProductivityFiles, qc: QueryClient): Promise<ImportReport | null> {
  if (state.running) return null;
  set({ running: true, error: null, progress: { done: 0, total: 0, current: 'Reading the folder…' } });
  try {
    const report = await importProductivity(await getDb(), files, { onProgress: (done, total, current) => set({ progress: { done, total, current } }) });
    set({ report, finishedAt: new Date().toISOString() });
    return report;
  } catch (e) {
    set({ error: e instanceof Error ? e.message : String(e) });
    return null;
  } finally {
    set({ running: false, progress: null });
    await qc.invalidateQueries({ queryKey: PQ });
  }
}

/** Counts of a report by outcome, for one-line summaries. */
export function outcomeCounts(report: ImportReport): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of report.results) out[r.outcome] = (out[r.outcome] ?? 0) + 1;
  return out;
}
