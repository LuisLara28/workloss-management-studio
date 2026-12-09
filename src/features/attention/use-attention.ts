import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { useBounds, useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { useFilters } from '@/features/filters/filters-context';
import { useImprovementPanel } from '@/features/improvement/improvement-panel';
import { useDailyDetails } from '@/features/performance/daily-details';
import { useTargets } from '@/features/targets/use-targets';
import { loadAttention, type AttentionLink } from '@/services/attention.service';
import type { WorklossFilter } from '@/types/filters';
import { todayISO } from '@/utils/dates';

export function useAttention(filter: WorklossFilter | null) {
  const settings = useSettings();
  const bounds = useBounds();
  const targets = useTargets();
  const cfg = settings.data?.calcConfig;
  return useQuery({
    queryKey: ['attention', filter, cfg, targets.data, bounds.data?.lastDate],
    enabled: Boolean(filter && cfg && targets.data && bounds.data),
    placeholderData: (p) => p,
    queryFn: async () => loadAttention(await getDb(), filter!, cfg!, targets.data!, bounds.data!.lastDate, todayISO(), cfg!.attention),
  });
}

/** Opens the record an attention item points to. */
export function useOpenAttention() {
  const panel = useImprovementPanel();
  const openDay = useDailyDetails();
  const filters = useFilters();
  const navigate = useNavigate();
  return useCallback(
    (link: AttentionLink) => {
      if (link.type === 'action') panel.openAction(link.id);
      else if (link.type === 'investigation') panel.openInvestigation(link.id);
      else if (link.type === 'project') panel.openProject(link.id);
      else if (link.type === 'day') openDay(link.date);
      else {
        filters.setPrograms([link.id]);
        navigate('/orders');
      }
    },
    [panel, openDay, filters, navigate],
  );
}
