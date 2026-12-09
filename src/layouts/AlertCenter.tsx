import { useQueryClient } from '@tanstack/react-query';
import { Bell, CalendarClock, CircleAlert } from 'lucide-react';
import { qk, useAlerts } from '@/app/queries';
import { Popover } from '@/components/ui/popover';
import { getDb } from '@/database/client';
import { markAlertsRead, type Alert } from '@/repositories/notifications.repo';
import { cn } from '@/utils/cn';
import { useImprovementPanel } from '@/features/improvement/improvement-panel';
import { shortDate } from '@/utils/format';

export function AlertCenter() {
  const alerts = useAlerts();
  const qc = useQueryClient();
  const list = alerts.data ?? [];
  const unread = list.filter((a) => !a.read).length;

  const markAll = async () => {
    await markAlertsRead(await getDb(), list.filter((a) => !a.read).map((a) => a.key));
    await qc.invalidateQueries({ queryKey: qk.alerts });
  };

  const overdue = list.filter((a) => a.kind.endsWith('overdue'));
  const soon = list.filter((a) => a.kind.endsWith('due_soon'));

  return (
    <Popover
      align="end"
      className="w-[360px]"
      trigger={({ toggle, open }) => (
        <button
          type="button"
          onClick={toggle}
          aria-label={`Alerts${unread ? `, ${unread} unread` : ''}`}
          className={cn('relative rounded-md p-1.5 text-ink-2 hover:bg-surface-3 hover:text-ink', open && 'bg-surface-3 text-ink')}
        >
          <Bell size={15} />
          {unread ? (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-bad px-1 text-[10px] font-semibold text-white tabular">
              {unread > 99 ? '99+' : unread}
            </span>
          ) : null}
        </button>
      )}
    >
      <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
        <p className="text-[13px] font-medium">Commitment dates</p>
        <button type="button" disabled={!unread} onClick={markAll} className="text-xs text-ink-3 hover:text-ink disabled:opacity-40">
          Mark all as read
        </button>
      </div>
      <div className="max-h-[380px] overflow-y-auto p-1.5">
        {list.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-ink-3">No actions, investigations or milestones are overdue or due in the next 3 days.</p>
        ) : (
          <>
            <Group title={`Overdue (${overdue.length})`} items={overdue} />
            <Group title={`Due in the next 3 days (${soon.length})`} items={soon} />
          </>
        )}
      </div>
    </Popover>
  );
}

function Group({ title, items }: { title: string; items: Alert[] }) {
  const panel = useImprovementPanel();
  if (!items.length) return null;
  return (
    <div className="mb-1">
      <p className="px-2 pt-1.5 pb-1 text-2xs font-medium text-ink-3">{title}</p>
      {items.map((a) => {
        const overdue = a.kind.endsWith('overdue');
        const Icon = overdue ? CircleAlert : CalendarClock;
        return (
          <button
            type="button"
            key={a.key}
            onClick={() => (a.entityType === 'action' ? panel.openAction(a.entityId) : a.entityType === 'milestone' ? panel.openProject(a.entityId) : panel.openInvestigation(a.entityId))}
            className="flex w-full gap-2.5 rounded-md px-2 py-2 text-left hover:bg-surface-2"
          >
            <Icon size={14} className={cn('mt-0.5 shrink-0', overdue ? 'text-bad' : 'text-warn')} />
            <div className="min-w-0 flex-1">
              <p className={cn('truncate text-xs', a.read ? 'text-ink-3' : 'text-ink')}>
                {a.entityType === 'milestone' ? <span className="text-ink-3">Milestone: </span> : null}
                {a.title}
              </p>
              <p className="mt-0.5 text-2xs text-ink-3">
                <span className="font-mono">{a.code}</span> {a.owner ? `· ${a.owner} ` : ''}· due {shortDate(a.dueDate)}
              </p>
            </div>
            {!a.read ? <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-focus" aria-label="Unread" /> : null}
          </button>
        );
      })}
    </div>
  );
}
