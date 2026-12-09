import { usePageSession } from '@/hooks/use-page-session';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import { ChevronLeft, ChevronRight, ClipboardList, Download, Link2, PackageSearch, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSettings } from '@/app/queries';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Popover } from '@/components/ui/popover';
import { getDb } from '@/database/client';
import { FilterBar } from '@/features/filters/FilterBar';
import { useFilters } from '@/features/filters/filters-context';
import { useToast } from '@/features/notifications/toast';
import { useOrderPanel } from '@/features/orders/order-panel';
import { listOrders, listOrderSearchValues, type OrderSearchField, type OrderRow, type OrderSortKey } from '@/repositories/orders.repo';
import { OrderSearch, SEARCH_CATEGORIES } from '@/features/orders/OrderSearch';
import { saveFile, toCsv, toXlsx, type ExportColumn } from '@/services/export';
import { cn } from '@/utils/cn';
import { date, money, num, pct } from '@/utils/format';

const PAGE = 100;

const EXPORT: ExportColumn<OrderRow>[] = [
  { key: 'order', label: 'Processing Order', value: (r) => r.orderNumber },
  { key: 'date', label: 'Production Date', value: (r) => r.date },
  { key: 'program', label: 'Program', value: (r) => r.program },
  { key: 'stock_item', label: 'Stock Item', value: (r) => r.stockItem },
  { key: 'flame_setup', label: 'Flame Setup', value: (r) => r.flameSetup },
  { key: 'subprogram', label: 'Subprogram', value: (r) => r.subprogram },
  { key: 'machine', label: 'Machine', value: (r) => r.machine },
  { key: 'class', label: 'Class', value: (r) => r.cls },
  { key: 'shift', label: 'Shift', value: (r) => r.shift },
  { key: 'shift_date', label: 'Shift Date', value: (r) => r.shiftDate },
  { key: 'local_datetime', label: 'Run DateTime Leon', value: (r) => r.localDatetime },
  { key: 'supervisor', label: 'Supervisor', value: (r) => r.supervisor },
  { key: 'leader', label: 'Leader', value: (r) => r.leader },
  { key: 'produced', label: 'Produced Qty', value: (r) => r.produced },
  { key: 'rejected', label: 'Rejected Qty', value: (r) => r.rejected },
  { key: 'fgc', label: 'Finished Goods Cost', value: (r) => r.m.finishedGoodsCost },
  { key: 'prelam', label: 'Adjusted Pre-Lam', value: (r) => r.m.preLam },
  { key: 'net', label: 'Net Workloss', value: (r) => r.m.netWorkloss },
  { key: 'rate', label: 'Workloss Rate', value: (r) => r.m.rate },
  { key: 'unexplained', label: 'Unexplained Cost', value: (r) => r.m.unexplainedCost },
  { key: 'unexplained_pct', label: 'Unexplained %', value: (r) => r.m.unexplainedRate },
  { key: 'defects', label: 'Defect Cost', value: (r) => r.defectCost },
  { key: 'upstream', label: 'Upstream Order', value: (r) => r.upstream },
  { key: 'upstream_machine', label: 'Upstream Machine', value: (r) => r.upstreamMachine },
  { key: 'investigations', label: 'Investigations', value: (r) => r.investigations },
];

export function ProductionOrdersPage() {
  const { filters } = useFilters();
  const settings = useSettings();
  const panel = useOrderPanel();
  const toast = useToast();
  const [search, setSearch] = usePageSession('orders.search', '');
  const [searchField, setSearchField] = usePageSession<OrderSearchField | 'all'>('orders.searchField', 'program');
  const [searchValue, setSearchValue] = usePageSession('orders.searchValue', '');
  const [personnelShift,setPersonnelShift]=usePageSession('orders.personnelShift', '');
  const [supervisor,setSupervisor]=usePageSession('orders.supervisor', '');
  const [leader,setLeader]=usePageSession('orders.leader', '');
  const [debounced, setDebounced] = useState('');
  const [includeHiddenMachines,setIncludeHiddenMachines]=usePageSession('orders.includeHiddenMachines', false);
  const [onlyWithLoss, setOnlyWithLoss] = usePageSession('orders.onlyWithLoss', false);
  const [withInvestigation, setWithInvestigation] = usePageSession('orders.withInvestigation', false);
  const [sorting, setSorting] = usePageSession<SortingState>('orders.sorting', [{ id: 'date', desc: true }]);
  const [page, setPage] = useState(0);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(0), [debounced, searchField, searchValue, onlyWithLoss, includeHiddenMachines, withInvestigation, sorting, filters, personnelShift, supervisor, leader]);

  const cfg = settings.data?.calcConfig;
  const query = useMemo(
    () =>
      filters
        ? { ...filters, search: searchField === 'all' ? debounced : undefined, searchField: searchField === 'all' ? undefined : searchField, searchValue: searchField === 'all' ? undefined : searchValue, onlyWithLoss, includeHiddenMachines, withInvestigation, personnelShift, supervisor, leader, sort: { id: (sorting[0]?.id ?? 'date') as OrderSortKey, desc: sorting[0]?.desc ?? true } }
        : null,
    [filters, debounced, searchField, searchValue, onlyWithLoss, includeHiddenMachines, withInvestigation, sorting, personnelShift, supervisor, leader],
  );
  const optionsQuery = useMemo(() => filters ? { ...filters, onlyWithLoss, includeHiddenMachines, withInvestigation, personnelShift, supervisor, leader } : null,
    [filters, onlyWithLoss, includeHiddenMachines, withInvestigation, personnelShift, supervisor, leader]);
  const searchOptions = useQuery({
    queryKey: ['order-search-values', optionsQuery, searchField, cfg],
    enabled: Boolean(optionsQuery && cfg && searchField !== 'all'),
    queryFn: async () => listOrderSearchValues(await getDb(), optionsQuery!, cfg!, searchField as OrderSearchField),
  });
  const result = useQuery({
    queryKey: ['orders', query, page, cfg],
    enabled: Boolean(query && cfg),
    placeholderData: (prev) => prev,
    queryFn: async () => listOrders(await getDb(), { ...query!, limit: PAGE, offset: page * PAGE }, cfg!),
  });

  const exportAs = async (kind: 'csv' | 'xlsx') => {
    if (!query || !cfg) return;
    setExporting(true);
    try {
      const all = await listOrders(await getDb(), { ...query, limit: 200_000, offset: 0 }, cfg);
      const name = `production-orders_${query.from}_${query.to}.${kind}`;
      const bytes = kind === 'csv' ? toCsv(all.rows, EXPORT) : await toXlsx(all.rows, EXPORT, 'Production Orders');
      const saved = await saveFile(name, bytes);
      if (saved) toast.success(`${num(all.rows.length)} orders exported`, saved);
    } catch (e) {
      toast.error('Export failed', e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  };

  const columns: ColumnDef<OrderRow, unknown>[] = [
    {
      id: 'order',
      header: 'Order',
      cell: (c) => (
        <span className="flex items-center gap-1.5">
          <span className="font-mono">{c.row.original.orderNumber}</span>
          {c.row.original.upstream ? <Link2 size={11} className="text-ink-3" aria-label={`Continues order ${c.row.original.upstream}`} /> : null}
          {c.row.original.isDemo ? <Badge>Demo</Badge> : null}
        </span>
      ),
    },
    { id: 'date', header: 'Date', cell: (c) => date(c.row.original.date, 'MMM d, yyyy') },
    { id: 'program', header: 'Program', size: 340, minSize: 240, cell: (c) => <span className="block whitespace-normal break-words" title={c.row.original.program}>{c.row.original.program}</span> },
    {
      id: 'machine',
      header: 'Machine',
      cell: (c) =>
        c.row.original.upstreamMachine ? (
          <span title={`Laminate made on ${c.row.original.upstreamMachine}, order ${c.row.original.upstream}`}>
            {c.row.original.machine} <span className="text-ink-3">← {c.row.original.upstreamMachine}</span>
          </span>
        ) : (
          c.row.original.machine
        ),
    },
    { id: 'shift', header: 'Shift', enableSorting: false, cell: (c) => c.row.original.shift },
    { id: 'shiftDate', header: 'Shift date', enableSorting: false, cell: (c) => c.row.original.shiftDate ?? '—' },
    { id: 'supervisor', header: 'Supervisor', enableSorting: false, cell: (c) => c.row.original.supervisor },
    { id: 'leader', header: 'Leader', enableSorting: false, cell: (c) => c.row.original.leader },
    { id: 'class', header: 'Class', enableSorting: false, cell: (c) => c.row.original.cls ?? '—' },
    { id: 'stockItem', header: 'Stock Item', enableSorting: false, cell: (c) => c.row.original.stockItem ?? '—' },
    { id: 'flameSetup', header: 'Flame Setup', enableSorting: false, cell: (c) => c.row.original.flameSetup ?? '—' },
    { id: 'subprogram', header: 'Subprogram', enableSorting: false, cell: (c) => c.row.original.subprogram ?? '—' },
    { id: 'produced', header: 'Produced', meta: { align: 'right' }, cell: (c) => num(c.row.original.produced, 0) },
    { id: 'rejected', header: 'Rejected', meta: { align: 'right' }, enableSorting: false, cell: (c) => num(c.row.original.rejected, 1) },
    { id: 'fgc', header: 'FGC', meta: { align: 'right' }, cell: (c) => money(c.row.original.m.finishedGoodsCost) },
    {
      id: 'net',
      header: 'Net WL',
      meta: { align: 'right' },
      cell: (c) => <span className={cn('font-medium', c.row.original.m.netWorkloss < 0 && 'text-ink-3')}>{money(c.row.original.m.netWorkloss)}</span>,
    },
    { id: 'rate', header: 'Rate', meta: { align: 'right' }, cell: (c) => pct(c.row.original.m.rate) },
    {
      id: 'unexplained',
      header: 'Unexpl.',
      meta: { align: 'right' },
      enableSorting: false,
      cell: (c) => <span title={`${pct(c.row.original.m.unexplainedRate)} of the Workloss base`}>{money(c.row.original.m.unexplainedCost)}</span>,
    },
    { id: 'defectCost', header: 'Defects', meta: { align: 'right' }, cell: (c) => (c.row.original.defectRows ? money(c.row.original.defectCost) : '—') },
    {
      id: 'inv',
      header: '',
      enableSorting: false,
      cell: (c) =>
        c.row.original.investigations ? (
          <span className="inline-flex items-center gap-1 text-ink-3" title={`${c.row.original.investigations} investigation(s)`}>
            <ClipboardList size={12} /> {c.row.original.investigations}
          </span>
        ) : null,
    },
  ];

  const data = result.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;
  const toggle = (on: boolean, label: string, set: (v: boolean) => void) => (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => set(!on)}
      className={cn('h-7 rounded-md border px-2.5 text-xs', on ? 'border-line-strong bg-surface-3 text-ink' : 'border-line bg-surface text-ink-2 hover:border-line-strong')}
    >
      {label}
    </button>
  );

  return (
    <div className="mx-auto max-w-[1600px] px-6 pt-4 pb-8">
      <div className="sticky top-0 z-20 -mx-6 mb-3 border-b border-line bg-canvas/85 px-6 py-2.5 backdrop-blur">
        <FilterBar />
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select aria-label="Search by category" value={searchField} onChange={e => { setSearchField(e.target.value as OrderSearchField | 'all'); setSearchValue(''); setSearch(''); setDebounced(''); setPage(0); }} className="rounded-full border border-line bg-surface px-3 py-1 text-xs">
          {SEARCH_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          <option value="all">All fields (text)</option>
        </select>
        {searchField === 'all' ? (
          <label className="flex h-7 w-72 items-center gap-2 rounded-md border border-line bg-surface px-2.5 focus-within:border-line-strong">
            <Search size={13} className="text-ink-3" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Order, program, stock item or flame setup" aria-label="Search orders" className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-ink-3" />
          </label>
        ) : <OrderSearch key={searchField} field={searchField} value={searchValue} onChange={v => { setSearchValue(v); setPage(0); }} options={searchOptions.data ?? []} loading={searchOptions.isPending || searchOptions.isFetching} error={searchOptions.isError} />}
        <select aria-label="Shift" value={personnelShift} onChange={e=>setPersonnelShift(e.target.value)} className="rounded-full border border-line bg-surface px-3 py-1 text-xs"><option value="">All shifts</option><option>Day</option><option>Night</option><option>Unknown</option></select>
        <input aria-label="Supervisor filter" placeholder="Supervisor" value={supervisor} onChange={e=>setSupervisor(e.target.value)} className="w-32 rounded-full border border-line bg-surface px-3 py-1 text-xs" />
        <input aria-label="Leader filter" placeholder="Leader" value={leader} onChange={e=>setLeader(e.target.value)} className="w-32 rounded-full border border-line bg-surface px-3 py-1 text-xs" />
        {toggle(includeHiddenMachines, 'Include hidden machines (UNKNOWN)', setIncludeHiddenMachines)}
        {toggle(onlyWithLoss, 'With loss only', setOnlyWithLoss)}
        {toggle(withInvestigation, 'Linked to an investigation', setWithInvestigation)}
        <div className="ml-auto flex items-center gap-3 text-xs">
          {data ? (
            <span className="text-ink-3">
              <span className="font-medium text-ink tabular">{num(data.total)}</span> orders,{' '}
              <span className="font-medium text-ink tabular">{money(data.totals.netWorkloss)}</span> Net WL,{' '}
              <span className="font-medium text-ink tabular">{pct(data.totals.rate)}</span>, unexplained{' '}
              <span className="font-medium text-ink tabular">{money(data.totals.unexplainedCost)}</span> ({pct(data.totals.unexplainedRate)})
            </span>
          ) : null}
          <Popover
            align="end"
            className="w-44 p-1"
            trigger={({ toggle: t }) => (
              <Button size="sm" onClick={t} disabled={exporting || !data?.total}>
                <Download size={13} /> {exporting ? 'Exporting…' : 'Export'}
              </Button>
            )}
          >
            {(close) => (
              <>
                {(['xlsx', 'csv'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className="flex h-8 w-full items-center rounded-md px-2 text-left text-xs hover:bg-surface-3"
                    onClick={() => {
                      close();
                      void exportAs(k);
                    }}
                  >
                    {k === 'xlsx' ? 'Excel workbook (.xlsx)' : 'CSV (.csv)'}
                  </button>
                ))}
              </>
            )}
          </Popover>
        </div>
      </div>
      <DataTable
        data={data?.rows ?? []}
        columns={columns}
        rowKey={(r) => r.id}
        sorting={sorting}
        onSortingChange={setSorting}
        loading={result.isLoading}
        onRowClick={(r) => panel.openOrder(r.id)}
        maxHeight="calc(100vh - 250px)"
        empty={
          <EmptyState icon={PackageSearch} title="No orders match">
            Change the date range or filters, or import Workloss detail files in Data Management.
          </EmptyState>
        }
      />
      <div className="mt-2 flex items-center justify-end gap-2 text-xs text-ink-3">
        <span className="tabular">
          Page {page + 1} of {pages}
        </span>
        <Button size="icon" variant="ghost" aria-label="Previous page" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
          <ChevronLeft size={14} />
        </Button>
        <Button size="icon" variant="ghost" aria-label="Next page" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
          <ChevronRight size={14} />
        </Button>
      </div>
    </div>
  );
}
