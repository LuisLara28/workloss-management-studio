import { usePageSession } from '@/hooks/use-page-session';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ClipboardList, Plus, Search } from 'lucide-react';
import { useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Segmented } from '@/components/ui/segmented';
import { getDb } from '@/database/client';
import { MultiSelect } from '@/features/filters/MultiSelect';
import { DueDate, PriorityLabel, StatusBadge } from '@/features/improvement/badges';
import { useFilters } from '@/features/filters/filters-context';
import { useStartInvestigation } from '@/features/investigations/start-investigation';
import { listInvestigations, type InvestigationRow } from '@/repositories/investigations.repo';
import { todayISO } from '@/utils/dates';
import { date, money, num } from '@/utils/format';
import { INVESTIGATION_STATUSES, STATUS_LABEL } from '@/validators/improvement.schema';
import { TBP_STEPS } from '@/services/tbp/model';
import { useNavigate } from 'react-router';

export function InvestigationsPage() {
  const navigate = useNavigate();
  const start = useStartInvestigation();
  const { filters } = useFilters();
  const [search, setSearch] = usePageSession('investigations.search', '');
  const [scope, setScope] = usePageSession<'open' | 'all'>('investigations.scope', 'open');
  const [statuses, setStatuses] = usePageSession<number[]>('investigations.statuses', []);
  const statusCodes = useMemo(() => statuses.map((i) => INVESTIGATION_STATUSES[i]!), [statuses]);
  const q = useQuery({
    queryKey: ['investigations', search, scope, statusCodes],
    placeholderData: (p) => p,
    queryFn: async () => listInvestigations(await getDb(), { search, openOnly: scope === 'open', statuses: statusCodes }),
  });
  const today = todayISO();
  const rows = q.data ?? [];
  const impact = rows.reduce((s, r) => s + r.financialImpact, 0);

  const columns: ColumnDef<InvestigationRow, unknown>[] = [
    { header: 'ID', accessorKey: 'code', cell: (c) => <span className="font-mono text-ink-3">{c.row.original.code}</span> },
    {
      header: 'Title',
      accessorKey: 'title',
      cell: (c) => (
        <span className="flex max-w-80 items-center gap-1.5">
          <span className="truncate font-medium">{c.row.original.title}</span>
          {c.row.original.isDemo ? <Badge>Demo</Badge> : null}
        </span>
      ),
    },
    { header: 'Program', accessorKey: 'program', cell: (c) => <span className="block min-w-48 max-w-80 whitespace-normal break-words">{c.row.original.program ?? '—'}</span> },
    { header: 'Machine', accessorKey: 'machine', cell: (c) => c.row.original.machine ?? '—' },
    { header: 'Defect', accessorKey: 'defect', cell: (c) => <span className="block max-w-36 truncate">{c.row.original.defect ?? '—'}</span> },
    { header: 'Owner', accessorKey: 'owner', cell: (c) => c.row.original.owner ?? <span className="text-ink-3">Unassigned</span> },
    { header: 'Priority', id: 'priority', accessorFn: (r) => r.priorityRank, cell: (c) => <PriorityLabel priority={c.row.original.priority} /> },
    { header: 'Status', accessorKey: 'status', cell: (c) => <StatusBadge status={c.row.original.status} /> },
    {
      header: 'TBP step',
      id: 'tbp',
      accessorFn: (r) => r.tbpStep,
      cell: (c) => (
        <span className="flex items-center gap-1.5 whitespace-nowrap text-xs">
          <span className="tabular text-ink-3">{c.row.original.tbpStep}</span> {TBP_STEPS[c.row.original.tbpStep - 1]?.short}
          {c.row.original.blockedReason ? <span className="rounded bg-bad-soft px-1 text-2xs font-medium text-bad-ink" title={c.row.original.blockedReason}>Blocked</span> : null}
        </span>
      ),
    },
    { header: 'Impact', accessorKey: 'financialImpact', meta: { align: 'right' }, cell: (c) => money(c.row.original.financialImpact) },
    {
      header: 'Actions',
      id: 'actions',
      accessorFn: (r) => r.actionsOpen,
      meta: { align: 'right' },
      cell: (c) => (
        <span className="tabular">
          {c.row.original.actionsOpen}/{c.row.original.actionsTotal} open
          {c.row.original.actionsOverdue ? <span className="ml-1 text-bad-ink">({c.row.original.actionsOverdue} overdue)</span> : null}
        </span>
      ),
    },
    {
      header: 'Due',
      id: 'due',
      accessorFn: (r) => r.dueDate ?? '9999',
      cell: (c) => <DueDate due={c.row.original.dueDate} overdue={c.row.original.status !== 'closed' && Boolean(c.row.original.dueDate && c.row.original.dueDate < today)} compact />,
    },
    { header: 'Detected', accessorKey: 'detectionDate', cell: (c) => date(c.row.original.detectionDate, 'MMM d') },
  ];

  return (
    <div className="mx-auto max-w-[1600px] px-6 pt-4 pb-8">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex h-7 w-72 items-center gap-2 rounded-md border border-line bg-surface px-2.5 focus-within:border-line-strong">
          <Search size={13} className="text-ink-3" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ID, title, program or defect" aria-label="Search investigations" className="flex-1 bg-transparent text-xs outline-none placeholder:text-ink-3" />
        </label>
        <Segmented label="Scope" value={scope} onChange={setScope} options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }]} />
        <MultiSelect label="Status" allLabel="Any" options={INVESTIGATION_STATUSES.map((s, i) => ({ id: i, label: STATUS_LABEL[s] }))} value={statuses} onChange={setStatuses} />
        <span className="ml-2 text-xs text-ink-3">
          <span className="font-medium text-ink tabular">{num(rows.length)}</span> investigations, <span className="font-medium text-ink tabular">{money(impact)}</span> impact
        </span>
        <Button
          variant="primary"
          size="sm"
          className="ml-auto"
          onClick={() =>
            start({
              title: '',
              context: filters
                ? `New investigation. Choose a program to rank its defects and link its orders with loss from ${filters.from} to ${filters.to} (the selected period).`
                : 'New investigation. Link orders and actions after creating it.',
              sourceType: 'manual',
              recurrence: 'unknown',
              period: filters ? { from: filters.from, to: filters.to, through: filters.through ?? null } : undefined,
            })
          }
        >
          <Plus size={13} /> New investigation
        </Button>
      </div>
      <DataTable
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        loading={q.isLoading}
        onRowClick={(r) => navigate(`/investigations/${r.id}`)}
        maxHeight="calc(100vh - 170px)"
        empty={
          <EmptyState icon={ClipboardList} title={scope === 'open' ? 'No open investigations' : 'No investigations yet'}>
            Start one from Workloss Analytics, a production order, or with New investigation.
          </EmptyState>
        }
      />
    </div>
  );
}
