import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/database/client';
import { listOeeSettings } from '@/repositories/oee-settings.repo';
import { resolveOee, type OeeContext, type ResolvedOee } from '@/services/productivity/oee-settings';
import { todayISO } from '@/utils/dates';

/** OEE settings (targets, performance policy, decimals) that apply to a scope on a date (Settings › OEE calculation). */
export function useResolvedOee(c: OeeContext, date: string | null | undefined): ResolvedOee | undefined {
  const q = useQuery({ queryKey: ['oee-settings'], queryFn: async () => listOeeSettings(await getDb()) });
  const { machine, process, program, cls, stockItem } = c;
  return useMemo(
    () => (q.data ? resolveOee(q.data, { machine, process, program, cls, stockItem }, date || todayISO()) : undefined),
    [q.data, machine, process, program, cls, stockItem, date],
  );
}
