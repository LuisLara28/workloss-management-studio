import { CalendarClock, CircleAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/utils/cn';
import { date } from '@/utils/format';
import { STATUS_LABEL, type ActionStatus, type InvestigationStatus } from '@/validators/improvement.schema';

export function StatusBadge({ status }: { status: InvestigationStatus | ActionStatus }) {
  const tone =
    status === 'completed' || status === 'closed'
      ? 'good'
      : status === 'blocked' || status === 'reopened'
        ? 'bad'
        : status === 'in_validation' || status === 'action_required'
          ? 'warn'
          : status === 'cancelled'
            ? 'outline'
            : 'neutral';
  return <Badge tone={tone}>{STATUS_LABEL[status]}</Badge>;
}

const PRIORITY_DOT: Record<string, string> = { critical: 'bg-bad', high: 'bg-warn', medium: 'bg-ink-3', low: 'bg-line-strong' };

export function PriorityLabel({ priority, label }: { priority: string; label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <span className={cn('h-1.5 w-1.5 rounded-full', PRIORITY_DOT[priority] ?? 'bg-ink-3')} />
      {label ?? priority.charAt(0).toUpperCase() + priority.slice(1)}
    </span>
  );
}

/** Due date with an overdue flag. Overdue is derived and never replaces the execution status. */
export function DueDate({ due, overdue, compact }: { due: string | null; overdue: boolean; compact?: boolean }) {
  if (!due) return <span className="text-ink-3">—</span>;
  return (
    <span className={cn('inline-flex items-center gap-1 tabular', overdue ? 'font-medium text-bad-ink' : 'text-ink-2')} title={overdue ? 'Overdue' : undefined}>
      {overdue ? <CircleAlert size={12} aria-label="Overdue" /> : compact ? <CalendarClock size={12} className="text-ink-3" /> : null}
      {date(due, compact ? 'MMM d' : undefined)}
    </span>
  );
}

/**
 * Effectiveness of a countermeasure. Only work that is done can be checked: while it is open the badge says so
 * instead of showing a verdict.
 */
export function EffectivenessBadge({ status, effectiveness }: { status: ActionStatus; effectiveness: string }) {
  if (status === 'cancelled') return <Badge tone="outline">Cancelled</Badge>;
  if (effectiveness === 'effective') return <Badge tone="good">Effective</Badge>;
  if (effectiveness === 'not_effective') return <Badge tone="bad">Not effective</Badge>;
  if (status === 'completed' || status === 'in_validation') return <Badge tone="warn">Check pending</Badge>;
  return <Badge tone="outline">Not done yet</Badge>;
}
