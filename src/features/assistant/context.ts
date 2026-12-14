import { useLocation } from 'react-router';
import { routeByPath } from '@/app/routes';
import { useDataStatus } from '@/features/filters/DataStatus';
import { useFilters } from '@/features/filters/filters-context';

/**
 * What the assistant is looking at (brief section 14). Phase A fills the module, period, filters and freshness and
 * shows them in the panel; Phase B's insight engine and any AI request read the same object, so the scope the user
 * sees is the scope that gets used. Fields not known on a page stay null.
 */
export interface AssistantContext {
  route: string;
  module: string;
  group: string;
  range: { from: string; to: string } | null;
  filters: { machines: number; programs: number; classes: number };
  freshness: { workloss: string | null; today: string };
  investigationId: number | null;
  tbpStep: number | null;
}

export function useAssistantContext(): AssistantContext {
  const { pathname, search } = useLocation();
  const route = routeByPath(pathname);
  const { filters } = useFilters();
  const status = useDataStatus();
  const inv = /^\/investigations\/(\d+)/.exec(pathname);
  const step = Number(new URLSearchParams(search).get('step'));
  return {
    route: pathname,
    module: route.label,
    group: route.group,
    range: filters ? { from: filters.from, to: filters.to } : null,
    filters: { machines: filters?.machineIds.length ?? 0, programs: filters?.programIds.length ?? 0, classes: filters?.classIds.length ?? 0 },
    freshness: { workloss: status.latestProduction, today: status.today },
    investigationId: inv ? Number(inv[1]) : null,
    tbpStep: Number.isInteger(step) && step >= 1 && step <= 8 ? step : null,
  };
}

/** Contextual subtitle (brief section 3) for where the user is. */
export function subtitleFor(c: Pick<AssistantContext, 'route'>): string {
  if (c.route.startsWith('/investigations')) return 'Investigation Coach';
  if (c.route.startsWith('/actions') || c.route.startsWith('/projects')) return 'Action Tracker';
  if (c.route.startsWith('/flame') || c.route.startsWith('/productivity') || c.route.startsWith('/downtime')) return 'Productivity Analyst';
  if (c.route.startsWith('/reports')) return 'Evidence Reviewer';
  if (c.route.startsWith('/analytics') || c.route.startsWith('/plant') || c.route.startsWith('/programs') || c.route.startsWith('/orders')) return 'Data Observer';
  return 'Manufacturing Intelligence Companion';
}
