import { usePageSession } from '@/hooks/use-page-session';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { GanttView } from '@/features/actions/GanttView';
import { Tabs } from '@/components/ui/tabs';
import { getDb } from '@/database/client';
import { CompleteActionDialog } from '@/features/actions/ActionSheet';
import { CalendarView, KanbanView, TableView, TimelineView } from '@/features/actions/views';
import { MultiSelect } from '@/features/filters/MultiSelect';
import { useImprovementLookups, useImprovementPanel, useRefreshImprovement } from '@/features/improvement/improvement-panel';
import { useToast } from '@/features/notifications/toast';
import { createAction, getAction, listActions, moveAction, updateAction, type ActionRecord } from '@/repositories/actions.repo';
import { num } from '@/utils/format';
import type { ActionStatus } from '@/validators/improvement.schema';
import { errorMessage } from '@/utils/errors';
import { useModuleView } from '@/hooks/use-module-view';

const msg = errorMessage;

export function ActionTrackerPage() {
  const panel = useImprovementPanel();
  const lk = useImprovementLookups();
  const refresh = useRefreshImprovement();
  const toast = useToast();
  const [view, setView, views] = useModuleView('actions');
  const [search, setSearch] = usePageSession('actions.search', '');
  const [scope, setScope] = usePageSession<'all' | 'mine' | 'overdue'>('actions.scope', 'all');
  const [owners, setOwners] = usePageSession<number[]>('actions.owners', []);
  const [priorities, setPriorities] = usePageSession<number[]>('actions.priorities', []);
  const [title, setTitle] = useState('');
  const [completing, setCompleting] = useState<{ record: ActionRecord; order: number } | null>(null);
  const quick = useRef<HTMLInputElement>(null);

  const ownerNames = lk.owners ?? [];
  const priorityCodes = (lk.priorities ?? []).map((p) => p.code);
  const me = typeof localStorage !== 'undefined' ? localStorage.getItem('wms.author') : null;
  const filters = useMemo(
    () => ({
      search,
      overdueOnly: scope === 'overdue',
      owner: scope === 'mine' ? me : owners.length === 1 ? (ownerNames[owners[0]!] ?? null) : null,
      priorities: priorities.map((i) => priorityCodes[i]!).filter(Boolean),
    }),
    [search, scope, me, owners, ownerNames, priorities, priorityCodes],
  );
  const q = useQuery({ queryKey: ['actions', filters], placeholderData: (p) => p, queryFn: async () => listActions(await getDb(), filters) });
  const rows = useMemo(() => {
    const all = q.data ?? [];
    return owners.length > 1 ? all.filter((r) => r.owner && owners.some((i) => ownerNames[i] === r.owner)) : all;
  }, [q.data, owners, ownerNames]);
  const overdue = rows.filter((r) => r.overdue).length;
  const open = rows.filter((r) => r.status !== 'completed' && r.status !== 'cancelled').length;

  const onMove = async (id: number, status: ActionStatus, order: number) => {
    try {
      const db = await getDb();
      const rec = await getAction(db, id);
      if (!rec) return;
      if (status === 'completed' && rec.status !== 'completed' && rec.requiresValidation && (!rec.actualResult?.trim() || rec.effectiveness === 'pending')) {
        setCompleting({ record: rec, order });
        return;
      }
      await moveAction(db, id, status, order);
      await refresh();
    } catch (e) {
      toast.error('Action not moved', msg(e));
    }
  };

  const create = async () => {
    try {
      const created = await createAction(await getDb(), { title, status: 'backlog', ownerName: me });
      setTitle('');
      await refresh();
      toast.success(`${created.code} created`, 'Added to Backlog.');
    } catch (e) {
      toast.error('Action not created', msg(e));
    }
  };

  return (
    <div className="mx-auto max-w-[1800px] px-6 pt-3 pb-6">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs
          value={view}
          onChange={setView}
          className="mr-2 border-b-0"
          items={[...views]}
        />
        <label className="flex h-7 w-56 items-center gap-2 rounded-md border border-line bg-surface px-2.5 focus-within:border-line-strong">
          <Search size={13} className="text-ink-3" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search actions" aria-label="Search actions" className="flex-1 bg-transparent text-xs outline-none placeholder:text-ink-3" />
        </label>
        <Segmented
          label="Scope"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'all', label: 'All' },
            ...(me ? [{ value: 'mine' as const, label: 'Mine' }] : []),
            { value: 'overdue', label: `Overdue${overdue && scope !== 'overdue' ? ` (${overdue})` : ''}` },
          ]}
        />
        <MultiSelect label="Owner" allLabel="Anyone" searchable options={ownerNames.map((o, i) => ({ id: i, label: o }))} value={owners} onChange={setOwners} />
        <MultiSelect label="Priority" allLabel="Any" options={(lk.priorities ?? []).map((p, i) => ({ id: i, label: p.label }))} value={priorities} onChange={setPriorities} />
        <span className="text-xs text-ink-3">
          <span className="font-medium text-ink tabular">{num(open)}</span> open, <span className="font-medium text-bad-ink tabular">{num(overdue)}</span> overdue
        </span>
        <form
          className="ml-auto flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <input
            ref={quick}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Quick add: type a title and press Enter"
            aria-label="Quick add action"
            className="h-7 w-72 rounded-md border border-line bg-surface px-2.5 text-xs outline-none focus:border-line-strong"
          />
          <Button type="submit" size="sm" variant="primary" disabled={title.trim().length < 3}>
            <Plus size={13} /> Add
          </Button>
        </form>
      </div>
      {view === 'kanban' ? <KanbanView rows={rows} onOpen={panel.openAction} onMove={(id, s, o) => void onMove(id, s, o)} /> : null}
      {view === 'table' ? <TableView rows={rows} onOpen={panel.openAction} /> : null}
      {view === 'calendar' ? <CalendarView rows={rows} onOpen={panel.openAction} /> : null}
      {view === 'timeline' ? <TimelineView rows={rows} onOpen={panel.openAction} /> : null}
      {view === 'gantt' ? <GanttView rows={rows} onOpen={panel.openAction} /> : null}
      {completing ? (
        <CompleteActionDialog
          open
          action={completing.record}
          onClose={() => setCompleting(null)}
          onComplete={async (p) => {
            try {
              const db = await getDb();
              await updateAction(db, completing.record.id, { ...completing.record, ...p, status: 'completed' });
              await moveAction(db, completing.record.id, 'completed', completing.order);
              setCompleting(null);
              await refresh();
              toast.success(`${completing.record.code} completed`);
            } catch (e) {
              toast.error('Action not completed', msg(e));
            }
          }}
        />
      ) : null}
    </div>
  );
}
