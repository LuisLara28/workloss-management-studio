import { useQuery } from '@tanstack/react-query';
import { useBounds, useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { useTargets } from '@/features/targets/use-targets';
import { loadDayDetail, loadPerformance } from '@/services/performance.service';
import type { WorklossFilter } from '@/types/filters';
import { todayISO } from '@/utils/dates';

export function usePerformance(filter: WorklossFilter | null) {
  const settings = useSettings();
  const bounds = useBounds();
  const targets = useTargets();
  const cfg = settings.data?.calcConfig;
  return useQuery({
    queryKey: ['performance', filter, cfg, targets.data, bounds.data?.lastDate],
    enabled: Boolean(filter && cfg && targets.data && bounds.data),
    placeholderData: (p) => p,
    queryFn: async () => loadPerformance(await getDb(), filter!, cfg!, targets.data!, bounds.data!.lastDate),
  });
}

export function useDayDetail(filter: WorklossFilter | null, date: string | null) {
  const settings = useSettings();
  const targets = useTargets();
  const cfg = settings.data?.calcConfig;
  return useQuery({
    queryKey: ['day-detail', date, filter?.machineIds, filter?.programIds, filter?.classIds, filter?.shifts, filter?.supervisors, filter?.leaders, cfg, targets.data],
    enabled: Boolean(filter && date && cfg && targets.data),
    queryFn: async () => loadDayDetail(await getDb(), filter!, date!, cfg!, targets.data!, todayISO()),
  });
}
