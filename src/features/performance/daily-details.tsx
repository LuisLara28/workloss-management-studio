import { useQueryClient } from '@tanstack/react-query';
import { ClipboardPlus, ListPlus } from 'lucide-react';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Sheet } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { ClassTag } from '@/features/analytics/class-tag';
import { getDb } from '@/database/client';
import { useFilters } from '@/features/filters/filters-context';
import { StatusBadge } from '@/features/improvement/badges';
import { useImprovementPanel } from '@/features/improvement/improvement-panel';
import { useStartInvestigation } from '@/features/investigations/start-investigation';
import { useToast } from '@/features/notifications/toast';
import { useOrderPanel } from '@/features/orders/order-panel';
import { createAction } from '@/repositories/actions.repo';
import type { DayBreakdownItem } from '@/services/performance.service';
import { EVALUATION_LABEL, type RateEvaluation } from '@/services/targets.service';
import { cn } from '@/utils/cn';
import { errorMessage } from '@/utils/errors';
import { date, money, num, pct } from '@/utils/format';
import { acct } from './format';
import { useDayDetail } from './use-performance';

const Ctx = createContext<((date: string) => void) | null>(null);

/** Opens "Daily Performance Details" for a date from any table, chart or calendar. */
export function DailyDetailsProvider({ children }: { children: ReactNode }) {
  const [day, setDay] = useState<string | null>(null);
  const open = useCallback((d: string) => setDay(d), []);
  return (
    <Ctx.Provider value={open}>
      {children}
      <DailyDetailsSheet date={day} onClose={() => setDay(null)} />
    </Ctx.Provider>
  );
}

export function useDailyDetails() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useDailyDetails outside DailyDetailsProvider');
  return ctx;
}

export function EvaluationDot({ ev, className }: { ev: RateEvaluation; className?: string }) {
  const title =
    ev.status === 'no_data'
      ? ev.reason === 'no_target'
        ? 'No Data: no target in effect'
        : ev.reason === 'negative_rate'
          ? `Not evaluated: negative Workloss (${pct(ev.rate)}), credits larger than the loss`
          : 'No Data: no valid rate'
      : `${EVALUATION_LABEL[ev.status]}: ${pct(ev.rate)} vs ≤ ${pct(ev.target)} (${ev.gapPp! >= 0 ? '+' : '−'}${Math.abs(ev.gapPp!).toFixed(2)} pp)`;
  return (
    <span
      title={title}
      aria-label={title}
      className={cn('inline-block h-2 w-2 shrink-0 rounded-full', ev.status === 'on_target' ? 'bg-good' : ev.status === 'above_target' ? 'bg-bad' : 'bg-series-neutral', className)}
    />
  );
}

function DailyDetailsSheet({ date: day, onClose }: { date: string | null; onClose: () => void }) {
  const { filters } = useFilters();
  const q = useDayDetail(filters, day);
  const startInvestigation = useStartInvestigation();
  const panel = useImprovementPanel();
  const orders = useOrderPanel();
  const toast = useToast();
  const qc = useQueryClient();
  const d = q.data;
  const label = day ? date(day, 'EEEE, MMMM d, yyyy') : '';

  const addAction = async (title: string, ref: { programId?: number | null; machineId?: number | null; text: string }) => {
    try {
      const a = await createAction(await getDb(), {
        title,
        status: 'pending',
        programId: ref.programId ?? null,
        machineId: ref.machineId ?? null,
        description: `Started from Daily Performance Details, ${label}. ${ref.text}`,
      });
      await qc.invalidateQueries();
      toast.success(`${a.code} created`, 'Opened in the action panel to add owner and due date.');
      onClose();
      panel.openAction(a.id);
    } catch (e) {
      toast.error('Action not created', errorMessage(e));
    }
  };

  const investigate = (
    title: string,
    ref: { programId?: number | null; machineId?: number | null; orderIds?: number[]; text: string; source: 'program' | 'order' | 'manual'; impact: number; order?: { id: number; number: string } },
  ) => {
    onClose();
    startInvestigation({
      title,
      context: `Daily Performance Details, ${label}. ${ref.text}`,
      programId: ref.programId ?? null,
      machineId: ref.machineId ?? null,
      orderIds: ref.orderIds ?? [],
      financialImpact: Math.max(0, ref.impact),
      sourceType: ref.source,
      period: day ? { from: day, to: day, through: null } : undefined,
      order: ref.order,
    });
  };

  const rowActions = (onInvestigate: () => void, onAction: () => void, what: string) => (
    <span className="flex shrink-0 gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
      <button type="button" onClick={onInvestigate} title={`Start investigation for ${what}`} aria-label={`Start investigation for ${what}`} className="rounded p-1 text-ink-3 hover:bg-surface-3 hover:text-ink">
        <ClipboardPlus size={13} />
      </button>
      <button type="button" onClick={onAction} title={`Create action for ${what}`} aria-label={`Create action for ${what}`} className="rounded p-1 text-ink-3 hover:bg-surface-3 hover:text-ink">
        <ListPlus size={13} />
      </button>
    </span>
  );

  const breakdown = (title: string, items: DayBreakdownItem[], scope: 'machine' | 'class' | 'program') => (
    <section className={cn('min-w-0', scope === 'program' && 'lg:col-span-2')}>
      <h3 className="mb-1.5 flex flex-wrap items-baseline justify-between gap-1 text-xs font-medium">
        {title}
        <span className="text-2xs font-normal text-ink-3">Net WL, rate (dot vs target), unexplained %</span>
      </h3>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {items.map((it) => (
          <li key={`${it.id}-${it.code}`} className="group flex items-center gap-2 px-3 py-1.5 text-xs">
            <EvaluationDot ev={it.evaluation} />
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              <span className="min-w-0 whitespace-normal break-words font-mono" title={it.code}>{it.code}</span>
              {it.classes ? <ClassTag classes={it.classes} /> : null}
            </span>
            <span className="w-20 shrink-0 text-right tabular">{acct(it.net)}</span>
            <span className="w-14 shrink-0 text-right tabular" title={it.target === null ? 'No target in effect' : `Target ≤ ${pct(it.target)}${it.inheritedTarget ? ' (plant target)' : ' (own target)'}`}>
              {pct(it.rate)}
            </span>
            <span className="w-14 shrink-0 text-right text-2xs text-ink-3 tabular" title={`Unexplained ${acct(it.unexplained)}, ${pct(it.unexplainedRate)} of the Workloss base`}>
              {pct(it.unexplainedRate, 1)}
            </span>
            {scope !== 'class' && it.id !== null
              ? rowActions(
                  () =>
                    investigate(`${it.code} Workloss ${pct(it.rate)} on ${date(day!, 'MMM d')}`, {
                      programId: scope === 'program' ? it.id : null,
                      machineId: scope === 'machine' ? it.id : null,
                      text: `${scope === 'program' ? 'Program' : 'Machine'} ${it.code}: Net Workloss ${acct(it.net)}, ${pct(it.rate)} against ${it.target === null ? 'no target' : `≤ ${pct(it.target)}`}.`,
                      source: scope === 'program' ? 'program' : 'manual',
                      impact: it.net,
                    }),
                  () =>
                    void addAction(`Follow up ${it.code} loss of ${date(day!, 'MMM d')}`, {
                      programId: scope === 'program' ? it.id : null,
                      machineId: scope === 'machine' ? it.id : null,
                      text: `${scope === 'program' ? 'Program' : 'Machine'} ${it.code}: Net Workloss ${acct(it.net)}, ${pct(it.rate)}.`,
                    }),
                  it.code,
                )
              : <span className="w-[50px] shrink-0" />}
          </li>
        ))}
        {items.length === 0 ? <li className="px-3 py-3 text-center text-xs text-ink-3">No production.</li> : null}
      </ul>
    </section>
  );

  return (
    <Sheet
      open={day !== null}
      onClose={onClose}
      width={1120}
      label={`Daily Performance Details, ${label}`}
      panelId="daily"
      copy={null}
      title="Daily Performance Details"
      subtitle={
        <span className="flex items-center gap-2">
          {label}
          {d ? (
            <Badge tone={d.evaluation.status === 'on_target' ? 'good' : d.evaluation.status === 'above_target' ? 'bad' : 'neutral'}>{EVALUATION_LABEL[d.evaluation.status]}</Badge>
          ) : null}
        </span>
      }
    >
      {!d ? (
        <div className="space-y-3 p-5">
          <Skeleton className="h-16" />
          <Skeleton className="h-48" />
        </div>
      ) : (
        <div className="space-y-5 px-5 pb-6">
          <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
            {(
              [
                ['Net Workloss', acct(d.kpis.netWorkloss)],
                ['Workloss %', pct(d.kpis.rate)],
                ['Target', d.target === null ? 'None' : `≤ ${pct(d.target)}`],
                ['Gap', d.evaluation.gapPp === null ? '—' : `${d.evaluation.gapPp >= 0 ? '+' : '−'}${Math.abs(d.evaluation.gapPp).toFixed(2)} pp`],
                ['Finished $', money(d.kpis.finishedGoodsCost)],
                ['Orders', num(d.kpis.orders)],
                ['AllocCost', money(d.kpis.allocCost)],
                ['PreLam $', acct(d.kpis.preLam)],
                ['Unexplained $', acct(d.kpis.unexplainedCost)],
                ['Unexplained %', pct(d.kpis.unexplainedRate)],
              ] as const
            ).map(([l, v]) => (
              <div key={l} className="rounded-lg border border-line px-2.5 py-2">
                <p className="text-2xs text-ink-3">{l}</p>
                <p className="text-sm font-semibold tabular">{v}</p>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {breakdown('Workloss by machine', d.byMachine, 'machine')}
            {breakdown('Workloss by class', d.byClass, 'class')}
            {breakdown('Top 5 programs', d.topPrograms, 'program')}
            <section className="min-w-0 lg:col-span-2">
              <h3 className="mb-1.5 text-xs font-medium">Top 5 defects</h3>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {d.topDefects.map((x) => (
                  <li key={x.defectId} className="flex items-center gap-2.5 px-3 py-1.5 text-xs">
                    <span className="min-w-0 flex-1 whitespace-normal break-words">{x.name || x.code}</span>
                    <span className="text-2xs text-ink-3 tabular">{num(x.orders)} orders</span>
                    <span className="w-20 shrink-0 text-right tabular">{money(x.cost)}</span>
                  </li>
                ))}
                {d.topDefects.length === 0 ? <li className="px-3 py-3 text-center text-xs text-ink-3">No defect records for this day.</li> : null}
              </ul>
            </section>
          </div>
          <section>
            <h3 className="mb-1.5 text-xs font-medium">
              Production orders <span className="text-ink-3 tabular">{num(d.orders.length)}</span>
            </h3>
            <div className="max-h-72 overflow-y-auto rounded-lg border border-line">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-surface-2 text-2xs text-ink-3">
                  <tr>
                    {['Order', 'Program', 'Machine', 'Finished $', 'Net Workloss $', 'Workloss %', ''].map((h, i) => (
                      <th key={h || i} className={cn('px-3 py-1.5 font-medium', i >= 3 && i <= 5 ? 'text-right' : 'text-left')}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.orders.map((o) => (
                    <tr key={o.id} className="group border-t border-line hover:bg-surface-2">
                      <td className="px-3 py-1">
                        <button
                          type="button"
                          className="font-mono hover:underline"
                          onClick={() => {
                            onClose();
                            orders.openOrder(o.id);
                          }}
                        >
                          {o.orderNumber}
                        </button>
                      </td>
                      <td className="whitespace-normal break-words px-3 font-mono">{o.program}</td>
                      <td className="px-3 font-mono">{o.machine}</td>
                      <td className="px-3 text-right tabular">{money(o.m.finishedGoodsCost)}</td>
                      <td className="px-3 text-right tabular">{acct(o.m.netWorkloss)}</td>
                      <td className="px-3 text-right tabular">{pct(o.m.rate)}</td>
                      <td className="px-2 text-right">
                        {rowActions(
                          () =>
                            investigate(`${o.program}: Workloss above normal`, {
                              programId: o.programId,
                              machineId: o.machineId,
                              orderIds: [o.id],
                              text: `Order ${o.orderNumber}, program ${o.program}, machine ${o.machine}: Net Workloss ${acct(o.m.netWorkloss)}.`,
                              source: 'order',
                              impact: o.m.netWorkloss,
                              order: { id: o.id, number: o.orderNumber },
                            }),
                          () =>
                            void addAction(`Follow up order ${o.orderNumber}`, {
                              programId: o.programId,
                              machineId: o.machineId,
                              text: `Order ${o.orderNumber}, program ${o.program}, machine ${o.machine}: Net Workloss ${acct(o.m.netWorkloss)}.`,
                            }),
                          `order ${o.orderNumber}`,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section>
              <h3 className="mb-1.5 text-xs font-medium">Related investigations</h3>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {d.investigations.map((i) => (
                  <li key={i.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        panel.openInvestigation(i.id);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-surface-2"
                    >
                      <span className="font-mono text-ink-3">{i.code}</span>
                      <span className="min-w-0 flex-1 truncate">{i.title}</span>
                      <span className="text-2xs text-ink-3">{i.reason === 'linked order' ? 'Linked order' : i.reason === 'program' ? 'Same program' : 'Same machine'}</span>
                    </button>
                  </li>
                ))}
                {d.investigations.length === 0 ? <li className="px-3 py-3 text-center text-xs text-ink-3">None linked to this day’s orders, programs or machines.</li> : null}
              </ul>
            </section>
            <section>
              <h3 className="mb-1.5 text-xs font-medium">Related actions</h3>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {d.actions.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        panel.openAction(a.id);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-surface-2"
                    >
                      <span className="font-mono text-ink-3">{a.code}</span>
                      <span className="min-w-0 flex-1 truncate">{a.title}</span>
                      {a.overdue ? <span className="text-2xs font-medium text-bad-ink">Overdue</span> : null}
                      <StatusBadge status={a.status as never} />
                    </button>
                  </li>
                ))}
                {d.actions.length === 0 ? <li className="px-3 py-3 text-center text-xs text-ink-3">No actions for the related investigations or programs.</li> : null}
              </ul>
            </section>
          </div>
          <p className="text-2xs text-ink-3">
            The icons on machine, program and order rows start an investigation or create an action that keeps the date, machine, program and order in
            its record.
          </p>
        </div>
      )}
    </Sheet>
  );
}
