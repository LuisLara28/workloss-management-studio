import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useMasterData, useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { useFilters } from '@/features/filters/filters-context';
import { useToast } from '@/features/notifications/toast';
import { useStartInvestigation } from '@/features/investigations/start-investigation';
import { listTargets } from '@/repositories/performance-targets.repo';
import { plantInsights } from '@/services/coach/plant';
import { insightItems } from '@/services/coach/ai';
import { filterItem } from '@/services/coach/ai-items';
import type { WorklossFilter } from '@/types/filters';
import { todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { LiveMori } from '@/features/assistant/components/LiveMori';
import { AskAi } from './AskAi';
import { BasisLegend, InsightCard } from './InsightCard';

/** Findings for the active filters, computed on this computer, with the optional AI section under them. */
export type CoachSummary = 'pending' | 'act' | 'watch' | 'clear' | 'error';
export function PlantCoach({ filter, onLeave, onSummary }: {
  filter?: WorklossFilter;
  /** Called before the Start investigation form opens, so the sheet can close. */
  onLeave?: () => void;
  /** How the checks came out, for whoever shows it (MORI's expression). */
  onSummary?: (s: CoachSummary) => void;
}) {
  const startInvestigation = useStartInvestigation();
  const global = useFilters().filters;
  const filters = filter ?? global;
  const settings = useSettings();
  const toast = useToast();
  const cfg = settings.data?.calcConfig;
  const q = useQuery({
    queryKey: ['coach-plant', filters, cfg],
    enabled: Boolean(filters && cfg),
    queryFn: async () => {
      const db = await getDb();
      return plantInsights({ db, cfg: cfg!, filter: filters!, targets: await listTargets(db, todayISO()) });
    },
  });
  const summary: CoachSummary = q.isPending ? 'pending' : q.isError ? 'error' : q.data.some((i) => i.severity === 'act') ? 'act' : q.data.length ? 'watch' : 'clear';
  useEffect(() => { onSummary?.(summary); }, [summary, onSummary]);
  const master = useMasterData();
  const share = useMemo(() => {
    if (!q.data || !filters) return [];
    const m = master.data;
    const names = { machines: new Map((m?.machines ?? []).map((x) => [x.id, x.code])), programs: new Map((m?.programs ?? []).map((x) => [x.id, x.code])), classes: new Map((m?.classes ?? []).map((x) => [x.id, x.code])) };
    return [filterItem(filters, names), ...insightItems(q.data)];
  }, [q.data, filters, master.data]);
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => toast.success('Copied'), (e) => toast.error('Not copied', errorMessage(e)));
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-2">
        {filters ? `${filters.from} – ${filters.to}${filter ? '' : ', with the filters of this page'}.` : ''} Checks run on this computer with the app's own formulas; nothing is sent anywhere.
      </p>
      <BasisLegend />
      {q.isPending ? <><Skeleton className="h-28" /><Skeleton className="h-28" /></> : q.isError ? (
        <p role="alert" className="text-xs text-bad-ink">The checks could not run: {errorMessage(q.error)}</p>
      ) : q.data.length ? (
        q.data.map((i) => <InsightCard key={i.id} insight={i} onCopy={copy} onStart={(st) => { onLeave?.(); startInvestigation({ ...st }); }} />)
      ) : (
        <p className="rounded-lg border border-line p-3 text-xs text-ink-2">Nothing stands out for these filters: no unusual days, recurring defects or programs above target without an investigation.</p>
      )}
      {q.data && filters ? <AskAi key={`${filters.from}|${filters.to}|${q.data.length}`} scope="plant" context={`plant ${filters.from}..${filters.to}`} items={share} /> : null}
    </div>
  );
}

/** Button that opens the Coach beside the page. */
export function CoachButton({ filter }: { filter?: WorklossFilter }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><LiveMori size={18} variant="face" still decorative /> Coach</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Manufacturing Coach" subtitle="What stands out in this period, and why" panelId="coach" width={620}>
        <div className="p-4">{open ? <PlantCoach filter={filter} onLeave={() => setOpen(false)} /> : null}</div>
      </Sheet>
    </>
  );
}
