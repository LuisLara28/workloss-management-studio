import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useBounds, useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { useImportRun } from '@/features/productivity/state';
import { listTargets } from '@/repositories/performance-targets.repo';
import { runRules } from '@/services/assistant/rules';
import { todayISO } from '@/utils/dates';
import { useAssistant } from '../AssistantProvider';

/**
 * Runs MORI's local rules: a few seconds after the app opens, when it comes back to the foreground after a while,
 * every 30 minutes while open, and when asked (panel, "Run checks now"). Never during a productivity import, never
 * on a route change, and never with an external service.
 */
export function AssistantEngine() {
  const a = useAssistant();
  const settings = useSettings();
  const bounds = useBounds();
  const importing = useImportRun().running;
  const cfg = settings.data?.calcConfig;
  const latest = bounds.data?.lastDate ?? null;
  const deadlineDays = a.prefs.deadlineDays;
  const q = useQuery({
    queryKey: ['assistant-engine', latest, cfg, deadlineDays, a.refreshKey],
    enabled: Boolean(cfg && bounds.isSuccess) && !importing,
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: true,
    refetchInterval: 30 * 60 * 1000,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      // Let the page that just opened load first.
      if (a.refreshKey === 0) await new Promise((r) => setTimeout(r, 3000));
      const db = await getDb();
      const today = todayISO();
      const targets = await listTargets(db, today);
      const r = await runRules({ db, cfg: cfg!, targets, today, latestProduction: latest, lagDays: cfg!.dataLagDays, deadlineDays, now: new Date().toISOString() });
      return { ...r, ranAt: Date.now() };
    },
  });
  const setRun = a.setRun;
  useEffect(() => { if (q.data) setRun(q.data); }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
