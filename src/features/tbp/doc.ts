import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { getCauseCategories, getTbp, getTbpHeader, listCauses, listWork, saveTbp, workCounts } from '@/repositories/tbp.repo';
import { stepStatus, type TbpData } from '@/services/tbp/model';
import type { WorklossFilter } from '@/types/filters';
import { shiftISO } from '@/utils/dates';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

/**
 * The investigation's TBP narrative as an editable document: edits apply at once on screen and are saved about a
 * second after the last keystroke (and when the page closes), so long texts are never lost by forgetting Save.
 */
export function useTbpDocument(id: number) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['tbp', id], queryFn: async () => getTbp(await getDb(), id) });
  const [doc, setDoc] = useState<TbpData | null>(null);
  const [state, setState] = useState<SaveState>('idle');
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<TbpData | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (q.data && doc === null) setDoc(q.data);
  }, [q.data, doc]);

  const flush = useCallback(async () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    setState('saving');
    try {
      const saved = await saveTbp(await getDb(), id, next);
      qc.setQueryData(['tbp', id], saved);
      setState(pending.current ? 'saving' : 'saved');
      setError(null);
    } catch (e) {
      pending.current = pending.current ?? next;
      setState('error');
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [id, qc]);

  const update = useCallback(
    (fn: (d: TbpData) => TbpData) => {
      setDoc((d) => {
        if (!d) return d;
        const next = fn(d);
        pending.current = next;
        setState('saving');
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => void flush(), 900);
        return next;
      });
    },
    [flush],
  );

  useEffect(() => () => void flush(), [flush]);

  /** Shallow patch of one section. */
  const patch = useCallback(<K extends keyof TbpData>(section: K, p: Partial<TbpData[K]>) => update((d) => ({ ...d, [section]: { ...(d[section] as object), ...p } })), [update]);

  return { doc, patch, update, state, error, flush, loading: q.isLoading };
}

export function useTbpContext(id: number) {
  const header = useQuery({ queryKey: ['tbp-header', id], queryFn: async () => getTbpHeader(await getDb(), id) });
  const causes = useQuery({ queryKey: ['tbp-causes', id], queryFn: async () => listCauses(await getDb(), id) });
  const work = useQuery({ queryKey: ['tbp-work', id], queryFn: async () => listWork(await getDb(), id) });
  const categories = useQuery({ queryKey: ['tbp-categories'], queryFn: async () => getCauseCategories(await getDb()) });
  return { header, causes, work, categories };
}

export function useStepStatus(doc: TbpData | null, ctx: ReturnType<typeof useTbpContext>) {
  if (!doc || !ctx.causes.data || !ctx.work.data) return null;
  return stepStatus(doc, ctx.causes.data, workCounts(ctx.work.data));
}

/** Refreshes everything the workspace shows after a change to causes or work items. */
export function useRefreshTbp(id: number) {
  const qc = useQueryClient();
  return useCallback(async () => {
    await Promise.all(['tbp-header', 'tbp-causes', 'tbp-work'].map((k) => qc.invalidateQueries({ queryKey: [k, id] })));
    await Promise.all(['actions', 'investigations', 'investigation', 'notifications'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  }, [id, qc]);
}

/**
 * Scope of the investigation for data views: its program and machine, over the baseline period. When no baseline is
 * set, the three months before detection.
 */
export function investigationScope(h: { programId: number | null; machineId: number | null; detectionDate: string }, doc: TbpData): WorklossFilter {
  const to = doc.clarify.baselineTo ?? h.detectionDate;
  const from = doc.clarify.baselineFrom ?? shiftISO(to, -91);
  return { from, to, machineIds: h.machineId ? [h.machineId] : [], programIds: h.programId ? [h.programId] : [], classIds: [] };
}

export function useCalcConfig() {
  return useSettings().data?.calcConfig;
}
