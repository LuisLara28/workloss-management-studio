import { Badge } from '@/components/ui/badge';
import type { ProjectHealth } from '@/services/calc/engine';
import { cn } from '@/utils/cn';
import { PROJECT_STATUS_LABEL, type ProjectStatus } from '@/validators/improvement.schema';

const HEALTH: Record<ProjectHealth, { label: string; tone: 'good' | 'warn' | 'bad' | 'neutral' | 'outline'; hint: string }> = {
  on_track: { label: 'On track', tone: 'good', hint: 'Progress is at or near the schedule expectation' },
  at_risk: { label: 'At risk', tone: 'warn', hint: 'Progress is behind the schedule expectation by more than the tolerance' },
  late: { label: 'Late', tone: 'bad', hint: 'Target date has passed and the project is not completed' },
  not_started: { label: 'Not started', tone: 'outline', hint: 'Start date is in the future' },
  unscheduled: { label: 'No dates', tone: 'outline', hint: 'Add a start and target date to track the schedule' },
  on_hold: { label: 'On hold', tone: 'neutral', hint: 'Paused; the schedule is not evaluated' },
  done: { label: 'Done', tone: 'good', hint: 'Completed' },
  cancelled: { label: 'Cancelled', tone: 'neutral', hint: 'Cancelled; savings are left out of totals' },
};

export function HealthBadge({ health }: { health: ProjectHealth }) {
  const h = HEALTH[health];
  return (
    <Badge tone={h.tone} title={h.hint}>
      {h.label}
    </Badge>
  );
}

export const healthLabel = (h: ProjectHealth) => HEALTH[h].label;

const STATUS_DOT: Record<ProjectStatus, string> = {
  idea: 'bg-series-neutral',
  planned: 'bg-series-neutral-strong',
  in_progress: 'bg-series-1',
  on_hold: 'bg-warn',
  completed: 'bg-good',
  cancelled: 'bg-line-strong',
};

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-ink-2">
      <span className={cn('h-1.5 w-1.5 rounded-full', STATUS_DOT[status])} aria-hidden />
      {PROJECT_STATUS_LABEL[status]}
    </span>
  );
}

/** Progress bar with a tick at the schedule expectation, so a gap is visible without reading numbers. */
export function ProgressMeter({ progress, expected, className }: { progress: number; expected: number | null; className?: string }) {
  return (
    <span className={cn('relative block h-1.5 rounded-full bg-surface-3', className)} role="img" aria-label={`${progress} % done${expected !== null ? `, ${Math.round(expected * 100)} % expected` : ''}`}>
      <span className="absolute inset-y-0 left-0 rounded-full bg-series-1" style={{ width: `${Math.min(100, progress)}%` }} />
      {expected !== null ? <span className="absolute -top-0.5 -bottom-0.5 w-0.5 rounded-full bg-ink" style={{ left: `calc(${Math.min(100, expected * 100)}% - 1px)` }} /> : null}
    </span>
  );
}
