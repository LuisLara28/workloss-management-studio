import { useQuery } from '@tanstack/react-query';
import { num as fmtNum } from '@/utils/format';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { getDb } from '@/database/client';
import { h1 } from '@/features/flame/sections';
import { SourceRowsView } from '@/features/productivity/Drilldowns';
import { PQ } from '@/features/productivity/state';
import { eventList, topOrders, type EventListQuery, type EventRow } from '@/repositories/productivity-downtime.repo';
import { PROGRAM_SOURCE_LABEL, type ProgramSource } from '@/repositories/program-link';
import type { ProdFilter } from '@/repositories/productivity-kpi.repo';

const th = 'border-b border-line bg-surface-2 px-2.5 py-1.5 text-left font-medium whitespace-nowrap text-ink-3';
const thr = `${th} text-right`;
const td = 'border-b border-line px-2.5 py-1 whitespace-nowrap';
const tdr = `${td} text-right tabular`;
const PAGE = 100;
function ProgramCell({ program, source }: { program: string | null; source: ProgramSource | null }) {
  return program ? (
    <span title={source ? `Linked by ${PROGRAM_SOURCE_LABEL[source].toLowerCase()}` : undefined}>
      {program}
      {source === 'workloss_item' || source === 'roll_item' ? <span className="text-ink-3"> (item)</span> : null}
    </span>
  ) : (
    <span className="text-ink-3">—</span>
  );
}
const hms = (s: string | null) => (s ? (s.includes(':') ? s.slice(0, 5) : `${s.slice(0, 2)}:${s.slice(2, 4)}`) : '—');

export interface EventsOpen {
  query: EventListQuery;
  title: string;
  filter: ProdFilter;
  /** Words for the selection (period and machines). */
  scope: string;
}

/** The single events behind a reason or a data issue, longest first; each opens its row as in the file. */
export function EventsSheet({ open, onClose }: { open: EventsOpen | null; onClose: () => void }) {
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<EventRow | null>(null);
  const list = useQuery({
    enabled: Boolean(open),
    queryKey: [...PQ, 'event-list', open?.filter, open?.query, page],
    queryFn: async () => eventList(await getDb(), open!.filter, { ...open!.query, limit: PAGE, offset: page * PAGE }),
  });
  const orders = useQuery({
    enabled: open?.query.kind === 'reason' || open?.query.kind === 'program',
    queryKey: [...PQ, 'top-orders', open?.filter, open?.query],
    queryFn: async () => topOrders(await getDb(), open!.filter, open!.query, 10),
  });
  const close = () => {
    setPage(0);
    setSelected(null);
    onClose();
  };
  const total = list.data?.total ?? 0;
  return (
    <Sheet
      open={Boolean(open)}
      onClose={close}
      panelId="downtime-events"
      width={780}
      title={open?.title ?? ''}
      subtitle={open ? `${open.scope} · ${fmtNum(total)} events · ${h1(list.data?.hours ?? 0)} h` : undefined}
    >
      {open ? (
        <div className="space-y-5 px-5 py-4">
          {orders.data?.length ? (
            <section>
              <h3 className="mb-2 text-xs font-medium text-ink-2">Orders with the most hours</h3>
              <table className="w-full border-separate border-spacing-0 text-xs">
                <thead>
                  <tr>
                    <th className={th}>Machine</th>
                    <th className={th}>Order</th>
                    <th className={th}>Program</th>
                    <th className={th}>Item</th>
                    <th className={thr}>Events</th>
                    <th className={thr}>Hours</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.data.map((o) => (
                    <tr key={`${o.machine}|${o.order_num}|${o.item}`}>
                      <td className={td}>{o.machine}</td>
                      <td className={td}>{o.order_num ?? '—'}</td>
                      <td className={td}><ProgramCell program={o.program} source={o.program_source} /></td>
                      <td className={td} title={o.item_desc ?? undefined}>{o.item ?? '—'} <span className="text-ink-3">{o.item_desc ?? ''}</span></td>
                      <td className={tdr}>{o.events}</td>
                      <td className={tdr}>{h1(o.hours)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
          <section>
            <h3 className="mb-2 text-xs font-medium text-ink-2">Events, longest first</h3>
            <div className="overflow-auto rounded-lg border border-line" style={{ maxHeight: selected ? '34vh' : '62vh' }}>
              <table className="w-full border-separate border-spacing-0 text-xs">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th className={th}>Start date</th>
                    <th className={th}>Start</th>
                    <th className={th}>Stop</th>
                    <th className={thr}>Hours</th>
                    <th className={th}>Machine</th>
                    <th className={th}>Status</th>
                    <th className={th}>Reason</th>
                    <th className={th}>Order</th>
                    <th className={th}>Program</th>
                    <th className={th}>Item</th>
                  </tr>
                </thead>
                <tbody>
                  {(list.data?.rows ?? []).map((e) => (
                    <tr
                      key={`${e.snapshot_id}-${e.row_number}`}
                      tabIndex={0}
                      onClick={() => setSelected(e)}
                      onKeyDown={(k) => k.key === 'Enter' && setSelected(e)}
                      className={`cursor-pointer hover:bg-surface-2 ${selected?.row_number === e.row_number && selected.snapshot_id === e.snapshot_id ? 'bg-surface-3' : ''}`}
                    >
                      <td className={td}>{e.start_date}</td>
                      <td className={td}>{hms(e.start_hms)}</td>
                      <td className={td}>{hms(e.stop_hms)}{e.crosses_midnight ? <span className="text-ink-3" title="Stops after midnight"> +1</span> : null}</td>
                      <td className={tdr}>{e.hours === null ? <span className="text-ink-3">blank</span> : e.hours.toFixed(2)}</td>
                      <td className={td}>{e.machine}</td>
                      <td className={td}>{e.status ?? '—'}</td>
                      <td className={td}>{e.reason ?? <span className="text-ink-3">none</span>}</td>
                      <td className={td}>{e.order_num ?? '—'}</td>
                      <td className={td}><ProgramCell program={e.program} source={e.program_source} /></td>
                      <td className={td}>{e.item ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-2 flex items-center justify-between text-xs">
              <span className="text-ink-3">
                {total ? `${page * PAGE + 1}–${Math.min((page + 1) * PAGE, total)} of ${fmtNum(total)}` : 'No events'}. Times are as exported (event clock).
              </span>
              <span className="flex gap-1.5">
                <Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button size="sm" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>Next</Button>
              </span>
            </div>
          </section>
          {selected ? (
            <section>
              <h3 className="mb-2 text-xs font-medium text-ink-2">Source row</h3>
              <SourceRowsView snapshotId={selected.snapshot_id} rowNumbers={[selected.row_number]} />
            </section>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}
