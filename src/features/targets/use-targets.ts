import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { getDb } from '@/database/client';
import { listTargets } from '@/repositories/performance-targets.repo';
import { todayISO } from '@/utils/dates';

export const TARGETS_KEY = ['performance-targets'] as const;

/** Every performance target; the evaluation service resolves the one in effect for a date and scope. */
export function useTargets() {
  return useQuery({ queryKey: TARGETS_KEY, queryFn: async () => listTargets(await getDb(), todayISO()), staleTime: 60_000 });
}

/** Targets feed most views (charts, tables, alerts), so a change refreshes every query. */
export function useRefreshAfterTargetChange() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries(), [qc]);
}

/** Percent text (2.70) to an exact fraction (0.027) without binary noise such as 0.027000000000000003. */
export function percentToFraction(text: string): number | null {
  const t = text.trim().replace('%', '').replace(',', '.');
  if (t === '') return null;
  const v = Number(t);
  if (!Number.isFinite(v)) return null;
  return Math.round(v * 1e8) / 1e10;
}
