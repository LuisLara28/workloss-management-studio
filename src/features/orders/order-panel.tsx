import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeft, ArrowUpRight, ClipboardList, Link2 } from 'lucide-react';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useSettings } from '@/app/queries';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { CopyButton, Sheet } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { useStartInvestigation } from '@/features/investigations/start-investigation';
import { getOrderDetail, listOrders, type OrderQuery, type OrderRow } from '@/repositories/orders.repo';
import { topDefects } from '@/repositories/workloss.repo';
import { scopeLabel, useDefectScope } from '@/features/filters/DefectScope';
import { CATEGORY_LABEL, type DefectCategory } from '@/services/calc/defect-categories';
import { useFilters } from '@/features/filters/filters-context';
import { shiftISO } from '@/utils/dates';
import { date, money, num, pct } from '@/utils/format';
import type { CalcConfig } from '@/validators/calc-config.schema';

interface DrillDown {
  title: string;
  subtitle?: string;
  query: OrderQuery;
  investigation?: { title: string; programId?: number | null; machineId?: number | null; defectId?: number | null; subprogramId?: number | null; sourceType: 'program' | 'defect' | 'order' | 'manual' };
}

interface Ctx {
  openOrder: (id: number) => void;
  openDrillDown: (d: DrillDown) => void;
}

const PanelCtx = createContext<Ctx | null>(null);

/** One side panel for order details and chart drill-downs, available on every page. */
export function OrderPanelProvider({ children }: { children: ReactNode }) {
  const [drill, setDrill] = useState<DrillDown | null>(null);
  const [orderId, setOrderId] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const value = useMemo<Ctx>(
    () => ({
      openOrder: (id) => {
        setDrill(null);
        setOrderId(id);
        setOpen(true);
      },
      openDrillDown: (d) => {
        setDrill(d);
        setOrderId(null);
        setOpen(true);
      },
    }),
    [],
  );
  const close = () => setOpen(false);
  return (
    <PanelCtx.Provider value={value}>
      {children}
      <Sheet
        open={open}
        onClose={close}
        width={orderId ? 820 : 1050}
        panelId={orderId ? 'order' : 'drill-down'}
        label={orderId ? 'Production order' : drill?.title}
        copy={orderId ? null : drill ? drill.title.replace(/^[^:]+:\s*/, '') : null}
        title={orderId ? <OrderTitle id={orderId} onBack={drill ? () => setOrderId(null) : undefined} /> : (drill?.title ?? '')}
        subtitle={orderId ? undefined : drill?.subtitle}
      >
        {orderId ? <OrderDetailView id={orderId} /> : drill ? <DrillDownList drill={drill} onOpen={setOrderId} /> : null}
      </Sheet>
    </PanelCtx.Provider>
  );
}

export function useOrderPanel(): Ctx {
  const ctx = useContext(PanelCtx);
  if (!ctx) throw new Error('useOrderPanel outside OrderPanelProvider');
  return ctx;
}

function OrderTitle({ id, onBack }: { id: number; onBack?: () => void }) {
  const settings = useSettings();
  const detail = useOrderDetail(id, settings.data?.calcConfig);
  return (
    <span className="flex items-start gap-2">
      {onBack ? (
        <button type="button" onClick={onBack} aria-label="Back to the list" className="mt-0.5 rounded p-0.5 text-ink-3 hover:text-ink">
          <ArrowLeft size={14} />
        </button>
      ) : null}
      <span className="min-w-0">
        <span className="block">
          Order <span className="font-mono">{detail.data?.order.orderNumber ?? '…'}</span>
        </span>
        {detail.data?.order.program ? (
          <span className="mt-0.5 flex items-start gap-1 text-xs font-normal text-ink-2">
            <span className="min-w-0 break-words" title={detail.data.order.program}>
              {detail.data.order.program}
            </span>
            <CopyButton text={detail.data.order.program} label="Copy program name" />
          </span>
        ) : null}
      </span>
    </span>
  );
}

function useOrderDetail(id: number, cfg: CalcConfig | undefined) {
  return useQuery({
    queryKey: ['order-detail', id, cfg],
    enabled: Boolean(cfg),
    queryFn: async () => getOrderDetail(await getDb(), id, cfg!),
  });
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <p className="text-2xs text-ink-3">{label}</p>
      <p className="text-sm font-medium tabular">{value}</p>
      {hint ? <p className="text-2xs text-ink-3">{hint}</p> : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line px-5 py-4">
      <h3 className="mb-2.5 text-xs font-medium">{title}</h3>
      {children}
    </section>
  );
}

export function OrderDetailView({ id }: { id: number }) {
  const { filters } = useFilters();
  const settings = useSettings();
  const detail = useOrderDetail(id, settings.data?.calcConfig);
  const start = useStartInvestigation();
  const panel = useOrderPanel();
  const d = detail.data;
  if (!d) {
    return (
      <div className="space-y-3 p-5">
        <Skeleton className="h-16" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  const o = d.order;
  // One line per defect code, largest cost first (an order can have many rows of the same defect, one per roll).
  const defectGroups = [
    ...d.defects
      .reduce((m, x) => {
        const g = m.get(x.code) ?? { code: x.code, category: x.category, rows: 0, quantity: 0, cost: 0 };
        g.rows += 1;
        g.quantity += x.quantity;
        g.cost += x.cost;
        return m.set(x.code, g);
      }, new Map<string, { code: string; category: DefectCategory; rows: number; quantity: number; cost: number }>())
      .values(),
  ].sort((a, b) => b.cost - a.cost);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 px-5 pt-4">
        <Badge tone="outline">{o.machineName} ({o.machine})</Badge>
        <Badge tone="outline">{o.program}</Badge>
        {o.cls ? <Badge tone="outline">Class {o.cls}</Badge> : null}
        {o.subprogram ? <Badge tone="outline">{o.subprogram}</Badge> : null}
        {o.processStep === 'consecutive' ? <Badge>Consecutive process</Badge> : null}
        {o.isDemo ? <Badge>Demo</Badge> : null}
        <Button
          size="sm"
          variant="primary"
          className="ml-auto"
          onClick={() =>
            start({
              title: `${o.program}: Workloss above normal`,
              context: `Started from order ${o.orderNumber}, ${date(o.date)}, ${o.machine}. The investigation is about the program; choose which orders to link.`,
              programId: o.programId,
              machineId: o.machineId,
              subprogramId: null,
              orderIds: [o.id],
              financialImpact: o.m.netWorkloss,
              recurrence: 'unknown',
              sourceType: 'order',
              period:
                filters && o.date >= filters.from && o.date <= filters.to
                  ? { from: filters.from, to: filters.to, through: filters.through ?? null }
                  : { from: shiftISO(o.date, -27), to: o.date, through: null },
              order: { id: o.id, number: o.orderNumber },
            })
          }
        >
          <ClipboardList size={13} /> Start investigation
        </Button>
      </div>
      <div className="grid grid-cols-4 gap-4 px-5 py-4">
        <Metric label="Net Workloss" value={money(o.m.netWorkloss, { decimals: 2 })} />
        <Metric label="Workloss Rate" value={pct(o.m.rate)} />
        <Metric label="Finished goods cost" value={money(o.m.finishedGoodsCost, { decimals: 2 })} />
        <Metric label="Workloss base" value={money(o.m.base, { decimals: 2 })} hint="FGC − adjusted Pre-Lam" />
        <Metric label="Production date" value={date(o.date)} hint={o.shift ? `${o.shift} shift` : undefined} />
        <Metric label="Produced" value={`${num(o.produced, 1)}`} />
        <Metric label="Rejected (explained)" value={`${num(o.rejected, 1)}`} />
        <Metric label="Unexplained" value={money(o.m.unexplainedCost, { decimals: 2 })} hint={pct(o.m.unexplainedRate)} />
      </div>

      <Section title="Shift and personnel">
        <div className="grid grid-cols-2 gap-3 py-2 sm:grid-cols-3">
          <Metric label="Run time (Clinton)" value={o.runDatetime?.replace('T',' ') ?? '—'} />
          <Metric label="Run time (Leon)" value={o.localDatetime?.replace('T',' ') ?? '—'} />
          <Metric label="Shift date" value={o.shiftDate ?? '—'} />
          <Metric label="Shift" value={o.shift ?? 'Unknown'} />
          <Metric label="Supervisor" value={o.supervisor} />
          <Metric label="Leader" value={o.leader} />
        </div>
        <p className="text-xs text-ink-3">Personnel refers to the original production machine, not the attributed flame machine.</p>
        {(o.supervisor==='Unassigned'||o.leader==='Unassigned'||o.supervisor==='Conflict'||o.leader==='Conflict')&&<p className="mt-2 rounded-xl border border-line bg-surface-2 p-3 text-xs text-ink-2">Check the saved schedule in this database for {o.shiftDate??'the shift date'} / {o.shift??'Unknown'}. <Link to="/settings?section=personnel" className="font-semibold text-accent-strong underline">Open Personnel Management</Link>.</p>}
      </Section>
      <Section title={`Components (${d.components.length})`}>
        <table className="w-full text-xs">
          <thead className="text-2xs text-ink-3">
            <tr>
              <th className="pb-1 text-left font-medium">Raw stock item</th>
              <th className="pb-1 text-right font-medium">FGC</th>
              <th className="pb-1 text-right font-medium">Net WL</th>
              <th className="pb-1 text-right font-medium">Adj. Pre-Lam</th>
              <th className="pb-1 text-right font-medium">Unexplained</th>
            </tr>
          </thead>
          <tbody className="tabular">
            {d.components.map((c) => (
              <tr key={c.id} className="border-t border-line">
                <td className="py-1.5 font-mono text-2xs">{c.component}</td>
                <td className="text-right">{money(c.m.finishedGoodsCost, { decimals: 2 })}</td>
                <td className="text-right">{money(c.m.netWorkloss, { decimals: 2 })}</td>
                <td className="text-right">{money(c.m.preLam, { decimals: 2 })}</td>
                <td className="text-right">{money(c.m.unexplainedCost, { decimals: 2 })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title={`Defects (${defectGroups.length} types, ${d.defects.length} rows)`}>
        {d.defects.length === 0 ? (
          <p className="text-xs text-ink-3">
            No defect rows for this order. Jomar rows of an order still in process arrive with later exports; Jomar files imported before version 1.0.4
            and before their Cognos file need to be imported again.
          </p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-2xs text-ink-3">
                <th className="pb-1 text-left font-normal">Defect</th>
                <th className="pb-1 text-right font-normal">Rows</th>
                <th className="pb-1 text-right font-normal">Qty</th>
                <th className="pb-1 text-right font-normal">Cost</th>
              </tr>
            </thead>
            <tbody>
              {defectGroups.map((g) => (
                <tr key={g.code}>
                  <td className="break-words whitespace-normal py-1 pr-2">
                    {g.code} <span className="text-2xs text-ink-3">{CATEGORY_LABEL[g.category]}</span>
                  </td>
                  <td className="py-0.5 text-right text-ink-3 tabular">{num(g.rows)}</td>
                  <td className="py-0.5 text-right text-ink-3 tabular">{num(g.quantity, 2)}</td>
                  <td className="py-0.5 text-right tabular">{money(g.cost, { decimals: 2 })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Linked process orders">
        {d.links.length === 0 ? (
          <p className="text-xs text-ink-3">Not linked to an upstream or downstream order.</p>
        ) : (
          <ul className="space-y-1.5 text-xs">
            {d.links.map((l) => (
              <li key={l.id}>
                <button type="button" onClick={() => panel.openOrder(l.id)} className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-surface-2">
                  <Link2 size={12} className="text-ink-3" />
                  <span className="text-ink-3">{l.direction === 'upstream' ? 'From' : 'Continues in'}</span>
                  <span className="font-mono">{l.orderNumber}</span>
                  <span className="text-ink-3">
                    {l.machine}, {date(l.date)}
                  </span>
                  <span className="ml-auto tabular">{money(l.net, { decimals: 2 })}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-2xs text-ink-3">Each order keeps its own quantities and costs; links never copy or add them twice.</p>
      </Section>

      <Section title={`Investigations (${d.investigations.length})`}>
        {d.investigations.length === 0 ? (
          <p className="text-xs text-ink-3">No investigation references this order.</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {d.investigations.map((i) => (
              <li key={i.id} className="flex gap-2">
                <span className="font-mono text-ink-3">{i.code}</span>
                <span className="flex-1 truncate">{i.title}</span>
                <Badge>{i.status.replace(/_/g, ' ')}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Source">
        <p className="text-xs text-ink-3">
          {o.importFile ? `Imported from ${o.importFile} (batch #${o.importBatchId}), snapshot ${date(o.latestReportDate)}.` : o.isDemo ? 'Synthetic demo record.' : 'Created in the app.'}
          {o.runDatetime ? ` Run started ${o.runDatetime.replace('T', ' ')}.` : ''}
        </p>
      </Section>
    </div>
  );
}

function DrillDownList({ drill, onOpen }: { drill: DrillDown; onOpen: (id: number) => void }) {
  const settings = useSettings();
  const start = useStartInvestigation();
  const cfg = settings.data?.calcConfig;
  const result = useQuery({
    queryKey: ['drill', drill.query, cfg],
    enabled: Boolean(cfg),
    queryFn: async () => listOrders(await getDb(), { ...drill.query, sort: { id: 'net', desc: true }, limit: 500 }, cfg!),
  });
  // Largest defects of the selection (a defect drill-down already names its defect).
  const defectScope = useDefectScope(cfg);
  const defects = useQuery({
    queryKey: ['drill-defects', drill.query, defectScope.scoped],
    enabled: Boolean(cfg) && !drill.query.defectIds?.length && !drill.query.subprogramIds?.length,
    queryFn: async () => topDefects(await getDb(), drill.query, defectScope.scoped!, 6),
  });
  const columns: ColumnDef<OrderRow, unknown>[] = [
    { header: 'Order', accessorKey: 'orderNumber', cell: (c) => <span className="font-mono">{c.row.original.orderNumber}</span> },
    { header: 'Date', accessorKey: 'date', cell: (c) => date(c.row.original.date, 'MMM d') },
    { header: 'Program', accessorKey: 'program', size: 340, minSize: 240, cell: (c) => <span className="block whitespace-normal break-words">{c.row.original.program}</span> },
    { header: 'Machine', accessorKey: 'machine' },
    { id: 'net', header: 'Net WL', accessorFn: (r) => r.m.netWorkloss, meta: { align: 'right' }, cell: (c) => money(c.row.original.m.netWorkloss, { decimals: 0 }) },
    { id: 'rate', header: 'Rate', accessorFn: (r) => r.m.rate ?? -Infinity, meta: { align: 'right' }, cell: (c) => pct(c.row.original.m.rate) },
    { id: 'unexpl', header: 'Unexpl.', accessorFn: (r) => r.m.unexplainedCost, meta: { align: 'right' }, cell: (c) => money(c.row.original.m.unexplainedCost, { decimals: 0 }) },
    { id: 'defects', header: 'Defects', accessorFn: (r) => r.defectCost, meta: { align: 'right' }, cell: (c) => (c.row.original.defectRows ? money(c.row.original.defectCost, { decimals: 0 }) : '—') },
  ];
  const data = result.data;
  return (
    <div className="p-5">
      <div className="mb-3 flex items-center gap-4 text-xs">
        <span>
          <span className="font-medium tabular">{num(data?.total ?? 0)}</span> <span className="text-ink-3">orders</span>
        </span>
        <span>
          <span className="font-medium tabular">{money(data?.totals.netWorkloss ?? 0)}</span> <span className="text-ink-3">Net Workloss</span>
        </span>
        <span>
          <span className="font-medium tabular">{pct(data?.totals.rate ?? null)}</span> <span className="text-ink-3">rate</span>
        </span>
        <span title="Loss without a defect record, and its share of the Workloss base">
          <span className="font-medium tabular">{money(data?.totals.unexplainedCost ?? 0)}</span>{' '}
          <span className="text-ink-3">unexplained ({pct(data?.totals.unexplainedRate ?? null, 1)})</span>
        </span>
        {drill.investigation ? (
          <Button
            size="sm"
            variant="primary"
            className="ml-auto"
            disabled={!data}
            onClick={() =>
              data &&
              start({
                title: drill.investigation!.title,
                context: `${drill.title}${drill.subtitle ? `, ${drill.subtitle}` : ''}`,
                period: { from: drill.query.from, to: drill.query.to, through: drill.query.through ?? null },
                programId: drill.investigation!.programId ?? null,
                machineId: drill.investigation!.machineId ?? null,
                defectId: drill.investigation!.defectId ?? null,
                subprogramId: drill.investigation!.subprogramId ?? null,
                orderIds: data.rows.filter((r) => r.m.netWorkloss > 0).map((r) => r.id),
                financialImpact: data.totals.netWorkloss,
                recurrence: 'unknown',
                sourceType: drill.investigation!.sourceType,
              })
            }
          >
            Start investigation
          </Button>
        ) : null}
      </div>
      {defects.data ? (
        <div className="mb-3 rounded-lg border border-line px-3 py-2">
          <p className="mb-1.5 text-2xs text-ink-3">Largest defects of these orders ({scopeLabel(defectScope.categories).toLowerCase()})</p>
          {defects.data.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {defects.data.map((d) => (
                <li key={d.defectId} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs" title={`${num(d.orders)} orders, ${num(d.quantity, 1)} qty`}>
                  <span className="font-medium">{d.code}</span> <span className="text-ink-2 tabular">{money(d.cost)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-ink-3">No defect rows for these orders. If the Jomar files were imported before the Cognos files, import them again in Data Management.</p>
          )}
        </div>
      ) : null}
      <DataTable
        data={data?.rows ?? []}
        columns={columns}
        rowKey={(r) => r.id}
        loading={result.isLoading}
        onRowClick={(r) => onOpen(r.id)}
        maxHeight="calc(100vh - 250px)"
        dense
        empty={<EmptyState icon={ArrowUpRight} title="No orders for this selection" />}
      />
      {data && data.total > data.rows.length ? <p className="mt-2 text-2xs text-ink-3">Showing the {num(data.rows.length)} orders with the highest loss.</p> : null}
    </div>
  );
}
