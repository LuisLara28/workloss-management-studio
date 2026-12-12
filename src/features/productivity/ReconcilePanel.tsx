import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { Segmented } from '@/components/ui/segmented';
import { getDb } from '@/database/client';
import { reconcile, type RunDiscrepancy } from '@/services/productivity/kpi';
import { RunKeySheet } from './Drilldowns';
import { count, hours, monthLabel } from './labels';
import { PQ, useActivePeriods } from './state';
import { usePageSession } from '@/hooks/use-page-session';

const KIND_LABEL: Record<RunDiscrepancy['kind'], string> = { difference: 'Both sources, different hours', only_in_oee: 'Only in the OEE export', only_in_events: 'Only in the event log' };
const th = 'border-b border-line px-2.5 py-1.5 text-left font-medium text-ink-3 whitespace-nowrap';
const td = 'border-b border-line px-2.5 py-1.5';
const num = `${td} text-right tabular`;
const Diff = ({ a, b }: { a: number | null; b: number | null }) => {
  const raw = (a ?? 0) - (b ?? 0);
  const d = Math.abs(raw) < 0.005 ? 0 : raw;
  return <span className={Math.abs(d) >= 0.01 ? 'text-bad-ink' : 'text-ink-3'}>{hours(d)}</span>;
};

/** The OEE export against the machine event log. Differences are listed, never resolved in favour of either file. */
export function ReconcilePanel() {
  const periods = useActivePeriods();
  const [month, setMonth] = usePageSession('productivity.reconcile.month', 'all');
  const [open, setOpen] = useState<RunDiscrepancy | null>(null);
  const f = month === 'all' ? {} : { periodKeys: [month] };
  const q = useQuery({ queryKey: [...PQ, 'reconcile', month], queryFn: async () => reconcile(await getDb(), f) });
  const r = q.data;
  return (
    <div className="space-y-(--gap)">
      <Card>
        <CardHeader
          title="Run hours: OEE export against the machine event log"
          description={`SLF01 and SLF02, by machine, order and date (events attributed to their start date). Tolerance ${r ? r.tolerance : 0.01} h; a key missing on one side counts as 0 there.`}
          actions={
            <Segmented
              label="Month"
              value={month}
              onChange={setMonth}
              options={[{ value: 'all', label: 'All months' }, ...(periods.data ?? []).map((p) => ({ value: p, label: monthLabel(p) }))]}
            />
          }
        />
        <div className="flex flex-wrap gap-x-8 gap-y-2 px-4 pt-3 text-xs">
          <div><p className="text-2xs text-ink-3">Keys compared</p><p className="text-lg font-medium tabular">{r ? count(r.keys) : '…'}</p></div>
          <div><p className="text-2xs text-ink-3">Within tolerance</p><p className="text-lg font-medium tabular">{r ? count(r.matched) : '…'}</p></div>
          <div><p className="text-2xs text-ink-3">Differences to review</p><p className={`text-lg font-medium tabular ${r?.discrepancies.length ? 'text-bad-ink' : ''}`}>{r ? count(r.discrepancies.length) : '…'}</p></div>
        </div>
        <div className="overflow-x-auto p-4">
          {r && !r.discrepancies.length ? (
            <p className="text-xs text-ink-3">Every machine / order / date agrees within the tolerance.</p>
          ) : (
            <table className="w-full border-separate border-spacing-0 text-xs">
              <thead>
                <tr>
                  {['Month', 'Machine', 'Order', 'Date', 'OEE RunHours', 'Event Running h', 'OEE − events', 'Kind'].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {(r?.discrepancies ?? []).map((d) => (
                  <tr key={`${d.machine}|${d.orderNum}|${d.date}`} tabIndex={0} onClick={() => setOpen(d)} onKeyDown={(e) => e.key === 'Enter' && setOpen(d)} className="cursor-pointer hover:bg-surface-2">
                    <td className={td}>{monthLabel(d.periodKey)}</td>
                    <td className={td}>{d.machine}</td>
                    <td className={td}>{d.orderNum}</td>
                    <td className={`${td} whitespace-nowrap`}>{d.date}</td>
                    <td className={num}>{hours(d.oeeRunHours, 4)}</td>
                    <td className={num}>{hours(d.eventsRunHours, 4)}</td>
                    <td className={`${num} text-bad-ink`}>{hours(d.difference, 4)}</td>
                    <td className={td}><Badge tone="warn">{KIND_LABEL[d.kind]}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-2 text-2xs text-ink-3">Select a difference to see the rows of both files behind it.</p>
        </div>
      </Card>
      <Card>
        <CardHeader
          title="Monthly hours by machine"
          description="DownHours compared with DownTime events other than End Of Shift, and BreakHours with Break events: what the files show, pending the business decision on End Of Shift (specification section 8)."
        />
        <div className="overflow-x-auto p-4">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th scope="col" className={th}>Machine</th>
                <th scope="col" className={th}>Month</th>
                <th scope="col" className={`${th} text-right`}>OEE RunHours</th>
                <th scope="col" className={`${th} text-right`}>Event Running</th>
                <th scope="col" className={`${th} text-right`}>Δ</th>
                <th scope="col" className={`${th} text-right`}>OEE DownHours</th>
                <th scope="col" className={`${th} text-right`}>Event DownTime w/o End Of Shift</th>
                <th scope="col" className={`${th} text-right`}>Δ</th>
                <th scope="col" className={`${th} text-right`}>OEE BreakHours</th>
                <th scope="col" className={`${th} text-right`}>Event Break</th>
                <th scope="col" className={`${th} text-right`}>Δ</th>
              </tr>
            </thead>
            <tbody>
              {(r?.monthly ?? []).map((m) => (
                <tr key={`${m.machine}|${m.periodKey}`}>
                  <td className={td}>{m.machine}</td>
                  <td className={td}>{monthLabel(m.periodKey)}</td>
                  <td className={num}>{hours(m.oeeRun)}</td>
                  <td className={num}>{hours(m.eventsRun)}</td>
                  <td className={num}><Diff a={m.oeeRun} b={m.eventsRun} /></td>
                  <td className={num}>{hours(m.oeeDown)}</td>
                  <td className={num}>{hours(m.eventsDown)}</td>
                  <td className={num}><Diff a={m.oeeDown} b={m.eventsDown} /></td>
                  <td className={num}>{hours(m.oeeBreak)}</td>
                  <td className={num}>{hours(m.eventsBreak)}</td>
                  <td className={num}><Diff a={m.oeeBreak} b={m.eventsBreak} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <RunKeySheet item={open} onClose={() => setOpen(null)} />
    </div>
  );
}
