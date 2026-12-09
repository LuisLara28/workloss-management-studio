import { ExternalLink } from 'lucide-react';
import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { PROGRAM_SOURCE_LABEL } from '@/repositories/program-link';
import { Sheet } from '@/components/ui/sheet';
import { useOrderPanel } from '@/features/orders/order-panel';
import { SourceRowsView } from '@/features/productivity/Drilldowns';
import { RatioCell } from '@/features/productivity/labels';
import type { EventLite, OeeRowLite } from '@/repositories/productivity-flame.repo';
import { availabilityLossByReason, lossCascade, PLANNED_STOPS, type FlameOrder } from '@/services/productivity/flame';
import { flameOeeFrom } from '@/services/productivity/kpi';
import { h1, yd } from './sections';

const th = 'border-b border-line bg-surface-2 px-2.5 py-1.5 text-left font-medium whitespace-nowrap text-ink-3';
const thr = `${th} text-right`;
const td = 'border-b border-line px-2.5 py-1.5 whitespace-nowrap';
const tdr = `${td} text-right tabular`;

/** One flame order: its days, its downtime by reason, and the OEE rows it comes from. */
export function OrderSheet({ order, oeeRows, events, onClose }: { order: FlameOrder | null; oeeRows: OeeRowLite[]; events: EventLite[]; onClose: () => void }) {
  const panel = useOrderPanel();
  const o = order;
  const days = useMemo(
    () => (o ? oeeRows.filter((r) => r.machine === o.machine && r.order_num === o.order_num && r.stock_item === o.stock_item) : []),
    [o, oeeRows],
  );
  const orderEvents = useMemo(() => (o ? events.filter((e) => e.machine === o.machine && e.order_num === o.order_num) : []), [o, events]);
  const reasons = useMemo(() => availabilityLossByReason(orderEvents), [orderEvents]);
  const planned = orderEvents.filter((e) => e.status === 'DownTime' && (PLANNED_STOPS as readonly string[]).includes(e.reason ?? '')).reduce((a, e) => a + Number(e.hours ?? 0), 0);
  const bySnapshot = useMemo(() => {
    const m = new Map<number, number[]>();
    for (const r of days) m.set(r.snapshot_id, [...(m.get(r.snapshot_id) ?? []), r.row_number]);
    return [...m.entries()];
  }, [days]);
  const c = o ? lossCascade(o.kpi) : null;

  return (
    <Sheet
      open={Boolean(o)}
      onClose={onClose}
      panelId="flame-order"
      width={760}
      title={o ? `${o.machine} · order ${o.order_num}` : ''}
      subtitle={o ? `${o.stock_item ?? 'No item'} · ${o.program ?? 'no program'}${o.workloss_class ? ` · ${o.workloss_class}` : ''} · ${o.first_date === o.last_date ? o.first_date : `${o.first_date} to ${o.last_date}`}` : undefined}
      copy={o?.order_num ?? null}
      actions={
        o?.workloss_order_id ? (
          <Button size="sm" variant="ghost" onClick={() => panel.openOrder(o.workloss_order_id!)} title="The same order in Workloss (costs, defects, investigations)">
            <ExternalLink size={12} /> Workloss order
          </Button>
        ) : undefined
      }
    >
      {o && c ? (
        <div className="space-y-5 px-5 py-4">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-4">
            {[
              ['OEE', <RatioCell key="o" r={o.kpi.oee} decimals={1} />],
              ['Availability', <RatioCell key="a" r={o.kpi.availability} decimals={1} />],
              ['Performance', <RatioCell key="p" r={o.kpi.performance} decimals={1} />],
              ['Quality', <RatioCell key="q" r={o.kpi.quality} decimals={1} />],
              ['Planned', `${h1(c.hours.planned)} h`],
              ['Run', `${h1(c.hours.run)} h`],
              ['Standard', `${h1(c.hours.standard)} h`],
              ['Lost', `${h1(o.lostHours)} h`],
              ['Yards run', `${yd(o.kpi.components.Q)} yd`],
              ['Good yards', `${yd(o.kpi.components.F)} yd`],
              ['Program source', o.program_source ? PROGRAM_SOURCE_LABEL[o.program_source] : o.roll_mapping === 'conflict' ? 'Rolls disagree' : '—'],
              ['Planned stops', `${h1(planned)} h (events)`],
            ].map(([k, v]) => (
              <div key={String(k)}>
                <dt className="text-ink-3">{k}</dt>
                <dd className="font-medium tabular">{v}</dd>
              </div>
            ))}
          </dl>

          <section>
            <h3 className="mb-2 text-xs font-medium text-ink-2">By day</h3>
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-0 text-xs">
                <thead>
                  <tr>
                    <th className={th}>RunDate</th>
                    <th className={thr}>Run h</th>
                    <th className={thr}>Down h</th>
                    <th className={thr}>Break h</th>
                    <th className={thr}>Std h</th>
                    <th className={thr}>Yards run</th>
                    <th className={thr}>Good yd</th>
                    <th className={thr}>A</th>
                    <th className={thr}>P</th>
                    <th className={thr}>Q</th>
                    <th className={thr}>OEE</th>
                  </tr>
                </thead>
                <tbody>
                  {days.map((r) => {
                    const k = flameOeeFrom({
                      machine: r.machine, period_key: null, rows: 1, R: r.R, nR: r.R === null ? 0 : 1, D: r.D, nD: r.D === null ? 0 : 1, B: r.B, nB: r.B === null ? 0 : 1,
                      Q: r.Q, nQ: r.Q === null ? 0 : 1, S: r.S, nS: r.S === null ? 0 : 1, F: r.F, nF: r.F === null ? 0 : 1, nonpositive_run: 0, performance_over: 0, quality_over: 0, oee_over: 0,
                    });
                    return (
                      <tr key={`${r.snapshot_id}-${r.row_number}`}>
                        <td className={td}>{r.run_date}</td>
                        <td className={tdr}>{h1(r.R)}</td>
                        <td className={tdr}>{h1(r.D)}</td>
                        <td className={tdr}>{h1(r.B)}</td>
                        <td className={tdr}>{h1(r.S)}</td>
                        <td className={tdr}>{yd(r.Q)}</td>
                        <td className={tdr}>{yd(r.F)}</td>
                        <td className={tdr}><RatioCell r={k.availability} decimals={1} /></td>
                        <td className={tdr}><RatioCell r={k.performance} decimals={1} /></td>
                        <td className={tdr}><RatioCell r={k.quality} decimals={1} /></td>
                        <td className={tdr}><RatioCell r={k.oee} decimals={1} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-xs font-medium text-ink-2">Unplanned downtime by reason <span className="font-normal text-ink-3">· machine event log</span></h3>
            {reasons.length ? (
              <ul className="space-y-1 text-xs">
                {reasons.map((r) => (
                  <li key={r.reason} className="flex justify-between gap-3">
                    <span>{r.reason} <span className="text-ink-3">· {r.events} events</span></span>
                    <span className="tabular">{h1(r.hours)} h</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-ink-3">No unplanned downtime events for this order.</p>
            )}
          </section>

          <section>
            <h3 className="mb-2 text-xs font-medium text-ink-2">OEE rows as in the file</h3>
            <div className="space-y-3">
              {bySnapshot.map(([id, rows]) => (
                <SourceRowsView key={id} snapshotId={id} rowNumbers={rows} />
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </Sheet>
  );
}
