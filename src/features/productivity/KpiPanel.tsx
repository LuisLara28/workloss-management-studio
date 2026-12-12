import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card, CardHeader } from '@/components/ui/card';
import { Segmented } from '@/components/ui/segmented';
import { getDb } from '@/database/client';
import type { ProdFilter } from '@/repositories/productivity-kpi.repo';
import { coverage, downtime, flameOee, inspectionKpis, rollQuantities, type FlameOee } from '@/services/productivity/kpi';
import { KpiStatusBadge, PreliminaryBadge, RatioCell, count, hours, monthLabel, useKpiApproved } from './labels';
import { PQ, useActivePeriods } from './state';
import { usePageSession } from '@/hooks/use-page-session';

const th = 'border-b border-line px-2.5 py-1.5 text-left font-medium text-ink-3 whitespace-nowrap';
const thr = `${th} text-right`;
const td = 'border-b border-line px-2.5 py-1.5 whitespace-nowrap';
const num = `${td} text-right tabular`;

function Table({ head, children, right = [] }: { head: string[]; children: ReactNode; right?: number[] }) {
  return (
    <div className="overflow-x-auto p-4">
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={right.includes(i) ? thr : th}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
const pctOf = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '—');

function OeeRow({ k, label, strong }: { k: FlameOee; label: ReactNode; strong?: boolean }) {
  const missing = Object.entries(k.missing).filter(([, n]) => n > 0).map(([c, n]) => `${n} ${({ R: 'RunHours', D: 'DownHours', B: 'BreakHours', Q: 'QtyRun', S: 'StdHours', F: 'FQRun' })[c as keyof FlameOee['missing']]}`);
  return (
    <tr className={strong ? 'font-medium' : undefined}>
      <td className={td}>{label}</td>
      <td className={num}>{count(k.rows)}</td>
      <td className={num}><RatioCell r={k.availability} /></td>
      <td className={num}><RatioCell r={k.performance} /></td>
      <td className={num}><RatioCell r={k.quality} /></td>
      <td className={num}><RatioCell r={k.oee} /></td>
      <td className={num}>{hours(k.components.R)}</td>
      <td className={num}>{hours(k.plannedHours)}</td>
      <td className={`${td} text-ink-3`}>{missing.join(', ') || 'none'}</td>
      <td className={num}>{count(k.flags.performanceOver100)} / {count(k.flags.qualityOver100)} / {count(k.flags.oeeOver100)}</td>
    </tr>
  );
}

/**
 * Phase 1 productivity figures, calculated from the active records every time this view opens. All preliminary:
 * the definitions replicate the Cognos reports and stay labelled so until the open business decisions are approved.
 */
export function KpiPanel() {
  const periods = useActivePeriods();
  const [month, setMonth] = usePageSession('productivity.kpi.month', 'all');
  const f: ProdFilter = month === 'all' ? {} : { periodKeys: [month] };
  const q = useQuery({
    queryKey: [...PQ, 'kpis', month],
    queryFn: async () => {
      const db = await getDb();
      const [byMachineMonth, byMachine, total, down, insp, inspTotal, rolls, cov] = await Promise.all([
        flameOee(db, f, 'machine_period'), flameOee(db, f, 'machine'), flameOee(db, f, 'all'), downtime(db, f), inspectionKpis(db, f, true), inspectionKpis(db, f, false), rollQuantities(db, f), coverage(db, f),
      ]);
      return { byMachineMonth, byMachine, total, down, insp, inspTotal, rolls, cov };
    },
  });
  const d = q.data;
  const months = new Set(d?.byMachineMonth.map((k) => k.periodKey)).size;
  const oeeApproved = useKpiApproved('flame_oee');

  return (
    <div className="space-y-(--gap)">
      <div className="flex flex-wrap items-start gap-3 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-xs text-warn-ink">
        <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
        <p className="min-w-0 flex-1">
          <strong className="font-medium">{oeeApproved ? 'Flame OEE is approved; the other figures are preliminary.' : 'Preliminary figures.'}</strong> Calculated now from the
          active snapshots; each table says whether its definition is approved (Settings › Productivity sources). Ratios are ratios of sums (never averages), are never
          clipped at 100%, and show a dash with the reason when they cannot be calculated. Open decisions (inspection breaks, YD/MT conversion, shift assignment) are
          listed in the specification, section 8.
        </p>
        <Segmented label="Month" value={month} onChange={setMonth} options={[{ value: 'all', label: 'All months' }, ...(periods.data ?? []).map((p) => ({ value: p, label: monthLabel(p) }))]} />
      </div>

      <Card>
        <CardHeader title="Flame OEE (SLF01, SLF02)" description="A = RunHours / (RunHours + DownHours − BreakHours): End Of Shift and Break are planned stops · P = StdHours / RunHours · Q = FQRun / QtyRun (yards) · OEE = A × P × Q, from sums of the non-blank values." actions={<KpiStatusBadge id="flame_oee" />} />
        <Table head={['Machine / month', 'Rows', 'Availability', 'Performance', 'Quality', 'OEE', 'Run h', 'Planned h', 'Blank components', 'Rows over 100% (P / Q / OEE)']} right={[1, 2, 3, 4, 5, 6, 7]}>
          {(d?.byMachine ?? []).map((m) => (
            <MachineRows key={m.machine} total={m} months={months > 1 ? d!.byMachineMonth.filter((x) => x.machine === m.machine) : []} />
          ))}
          {d?.total[0] && (d.byMachine.length > 1) ? <OeeRow k={d.total[0]} label="Both machines" strong /> : null}
        </Table>
      </Card>

      <Card>
        <CardHeader title="Machine event time (Machine Run Details)" description="Hours by status. Downtime is shown with and without End Of Shift; events with no duration are counted, not treated as 0." actions={<KpiStatusBadge id="event_time" />} />
        <Table head={['Machine', 'Month', 'Running h', 'Downtime h (all)', 'End Of Shift h', 'Downtime w/o End Of Shift', 'Break h', 'No reason h', 'Events > 24 h', 'No duration', 'Top reasons']} right={[2, 3, 4, 5, 6, 7, 8, 9]}>
          {(d?.down ?? []).map((x) => (
            <tr key={`${x.machine}|${x.periodKey}`}>
              <td className={td}>{x.machine}</td>
              <td className={td}>{monthLabel(x.periodKey)}</td>
              <td className={num}>{hours(x.runningHours)}</td>
              <td className={num}>{hours(x.totalDowntimeHours)}</td>
              <td className={num}>{hours(x.endOfShiftHours)}</td>
              <td className={num}>{hours(x.oeeScopeDowntimeHours)}</td>
              <td className={num}>{hours(x.breakHours)}</td>
              <td className={num}>{hours(x.unknownReasonHours)}</td>
              <td className={num}>{count(x.eventsOver24h)}</td>
              <td className={num}>{count(x.eventsWithoutDuration)}</td>
              <td className={`${td} text-ink-2`}>{x.byReason.slice(0, 3).map((r) => `${r.reason} ${hours(r.hours, 1)} h`).join(' · ')}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card>
        <CardHeader title="Inspection (SLI01–SLI08)" description="Standard-time ratio = (Web Moving HRS + Tasks @ Standard HRS) / Staffed HRS. Staffed hours include breaks; this is a candidate ratio, not official labor efficiency. Variance keeps its sign." actions={<KpiStatusBadge id="inspection_ratio" />} />
        <Table head={['Machine', 'Month', 'Rows', 'Staffed h', 'Web moving h', 'Tasks @ std h', 'Logged downtime h', 'Variance h', 'Standard-time ratio', 'Actual quantity', 'Blank quantity']} right={[2, 3, 4, 5, 6, 7, 8, 9, 10]}>
          {[...(d?.insp ?? []), ...(d?.inspTotal ?? []).map((t) => ({ ...t, machine: 'All SLI' }))].map((x) => (
            <tr key={`${x.machine}|${x.periodKey}`} className={x.machine === 'All SLI' ? 'font-medium' : undefined}>
              <td className={td}>{x.machine}</td>
              <td className={td}>{monthLabel(x.periodKey)}</td>
              <td className={num}>{count(x.rows)}</td>
              <td className={num}>{hours(x.staffedHours)}</td>
              <td className={num}>{hours(x.webMovingHours)}</td>
              <td className={num}>{hours(x.tasksAtStandardHours)}</td>
              <td className={num}>{hours(x.loggedDowntimeHours)}</td>
              <td className={num}>{hours(x.varianceHours)}</td>
              <td className={num}><RatioCell r={x.standardTimeRatio} /></td>
              <td className={num}>{hours(x.actualQuantity, 0)}</td>
              <td className={num}>{count(x.missingActualQuantity)}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <div className="grid gap-(--gap) xl:grid-cols-2">
        <Card>
          <CardHeader title="Inspection rolls by unit" description="Quantities stay in their own unit: yards and meters are never added together until the conversion is confirmed." actions={<PreliminaryBadge />} />
          <Table head={['Month', 'Unit', 'Rows', 'Distinct rolls', 'Gross', 'Net', 'Ship', 'No conversion']} right={[2, 3, 4, 5, 6, 7]}>
            {(d?.rolls.byUom ?? []).map((x) => (
              <tr key={`${x.period_key}|${x.uom}`}>
                <td className={td}>{monthLabel(x.period_key)}</td>
                <td className={td}>{x.uom ?? '(blank)'}</td>
                <td className={num}>{count(x.rows)}</td>
                <td className={num}>{count(x.distinct_rolls)}</td>
                <td className={num}>{hours(x.gross)}</td>
                <td className={num}>{hours(x.net)}</td>
                <td className={num}>{hours(x.ship)}</td>
                <td className={num}>{count(x.missing_conversion)}</td>
              </tr>
            ))}
          </Table>
          {d?.rolls.flame.length ? (
            <p className="px-4 pb-4 text-2xs text-ink-3">
              Flame-machine roll rows (kept apart from inspection output): {d.rolls.flame.map((x) => `${monthLabel(x.period_key)} ${count(x.rows)} rows, ${count(x.zero_net)} with net 0`).join(' · ')}.
            </p>
          ) : null}
        </Card>
        <Card>
          <CardHeader title="Source coverage" description="OEE order / item keys also found in each source in the same month. Order and item only: not proof of the same machine or day." actions={<PreliminaryBadge />} />
          <Table head={['Month', 'OEE keys', 'In events', 'In inspection', 'In rolls', 'In setup']} right={[1, 2, 3, 4, 5]}>
            {(d?.cov.keys ?? []).map((x) => (
              <tr key={x.period_key}>
                <td className={td}>{monthLabel(x.period_key)}</td>
                <td className={num}>{count(x.keys)}</td>
                <td className={num}>{count(x.events)} <span className="text-ink-3">({pctOf(Number(x.events), Number(x.keys))})</span></td>
                <td className={num}>{count(x.inspection)} <span className="text-ink-3">({pctOf(Number(x.inspection), Number(x.keys))})</span></td>
                <td className={num}>{count(x.rolls)} <span className="text-ink-3">({pctOf(Number(x.rolls), Number(x.keys))})</span></td>
                <td className={num}>{count(x.setup)} <span className="text-ink-3">({pctOf(Number(x.setup), Number(x.keys))})</span></td>
              </tr>
            ))}
          </Table>
          {d?.cov.setup.length ? (
            <Table head={['Setup month', 'Rows', 'Order / items', 'With document', 'Blank only', 'Documents', 'Negative qty']} right={[1, 2, 3, 4, 5, 6]}>
              {d.cov.setup.map((x) => (
                <tr key={x.period_key}>
                  <td className={td}>{monthLabel(x.period_key)}</td>
                  <td className={num}>{count(x.rows)}</td>
                  <td className={num}>{count(x.order_items)}</td>
                  <td className={num}>{count(x.order_items_with_document)}</td>
                  <td className={num}>{count(x.order_items_blank_only)}</td>
                  <td className={num}>{count(x.documents)}</td>
                  <td className={num}>{count(x.negative_qty)}</td>
                </tr>
              ))}
            </Table>
          ) : null}
        </Card>
      </div>
      {q.isError ? <p className="text-xs text-bad-ink">{String(q.error)}</p> : null}
    </div>
  );
}

function MachineRows({ total, months }: { total: FlameOee; months: FlameOee[] }) {
  return (
    <>
      {months.map((k) => <OeeRow key={k.periodKey} k={k} label={<span className="text-ink-2">{total.machine} · {monthLabel(k.periodKey)}</span>} />)}
      <OeeRow k={total} label={months.length ? `${total.machine} · selection` : `${total.machine}`} strong={months.length > 0} />
    </>
  );
}
