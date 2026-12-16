import { useMemo, useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useSettings } from '@/app/queries';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { Card, CardHeader } from '@/components/ui/card';
import { Segmented } from '@/components/ui/segmented';
import { Select } from '@/components/ui/form';
import { h1, pct1 } from '@/features/flame/sections';
import { KpiStatusBadge, RatioCell, monthLabel } from '@/features/productivity/labels';
import type { DayRow, EventListQuery, HourRow, ProgramEventRow } from '@/repositories/productivity-downtime.repo';
import { PROGRAM_SOURCE_LABEL, PROGRAM_SOURCES } from '@/repositories/program-link';
import {
  byMachine, byProgram, downtimeTrend, linkCoverage, machineReasonMatrix, pareto, plannedStops, shiftSplit, type ParetoBy, type ParetoRow, type ProgramSummary, type Totals,
} from '@/services/productivity/downtime';
import { Link } from 'react-router';
import type { Grain } from '@/services/productivity/flame';
import { cn } from '@/utils/cn';
import { num as fmtNum, shortDate } from '@/utils/format';
import { usePageSession } from '@/hooks/use-page-session';
import {downtimeBars,type DowntimeChartEngine} from './downtime-chart-model';
import {DowntimeBarsSwitch} from './DowntimeChartSwitch';

const th = 'border-b border-line bg-surface-2 px-2.5 py-1.5 text-left font-medium whitespace-nowrap text-ink-3';
const thr = `${th} text-right`;
const td = 'border-b border-line px-2.5 py-1.5 whitespace-nowrap';
const tdr = `${td} text-right tabular`;
const num = (n: number) => fmtNum(n);

// Tiles -------------------------------------------------------------------------------------------------------

export function DowntimeTiles({ t }: { t: Totals }) {
  const tiles: { label: string; value: ReactNode; detail: ReactNode; badge?: ReactNode }[] = [
    { label: 'Unplanned downtime', value: `${h1(t.unplanned)} h`, detail: `${num(t.unplannedEvents)} events · ${t.unplannedEvents ? h1(t.unplanned / t.unplannedEvents) : '—'} h per event` },
    { label: 'Planned downtime', value: `${h1(t.planned)} h`, detail: `${h1(t.excluded)} h excluded from planned time; the rest still counts in OEE` },
    { label: 'Running', value: `${h1(t.running)} h`, detail: `${num(t.events)} events in the selection` },
    {
      label: 'Availability (event log)', value: pct1(t.availability.value),
      detail: t.performanceLoss > 0 ? 'Operating ÷ (operating + availability losses); operating includes performance-loss stops' : 'Running ÷ (running + downtime counted as availability loss)',
      badge: <KpiStatusBadge id="event_time" />,
    },
  ];
  return (
    <div className="space-y-2">
    {t.unclassified > 0 && (
      <p className="rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-xs text-warn-ink">
        {h1(t.unclassified)} h of downtime ({num(t.unclassifiedEvents)} events) have a description nobody has classified yet; they are counted as unplanned
        availability loss (plant decision of 2026-12-08).{' '}
        <Link to="/settings?section=downtime" className="underline underline-offset-2">Classify them</Link>
      </p>
    )}
    <div className="grid gap-(--gap) sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((x) => (
        <Card key={x.label} className="px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-ink-3">{x.label}</p>
            {x.badge}
          </div>
          <p className="mt-1 text-[28px] leading-none font-medium tabular">{x.value}</p>
          <p className="mt-1.5 text-2xs text-ink-3">{x.detail}</p>
        </Card>
      ))}
    </div>
    </div>
  );
}

// Pareto ------------------------------------------------------------------------------------------------------

export function ParetoCard({ rows, onOpen }: { rows: DayRow[]; onOpen: (q: EventListQuery, title: string) => void }) {
  const [by, setBy] = useState<ParetoBy>('source');
  const p = useMemo(() => pareto(rows, by), [rows, by]);
  const stops = useMemo(() => plannedStops(rows), [rows]);
  const max = p[0]?.hours ?? 1;
  const open = (r: ParetoRow) => onOpen(by === 'standard' ? { kind: 'standard', standardId: r.standardId ?? null, unplannedOnly:true } : { kind: 'reason', reason: r.raw, unplannedOnly:true }, r.reason);
  return (
    <Card>
      <CardHeader
        title="Unplanned downtime by reason"
        description="Downtime classified as unplanned, plus descriptions not classified yet, largest first. Select a reason for its events, machines and orders."
        actions={
          <span className="flex items-center gap-2">
            <Segmented label="Group by" value={by} onChange={setBy} options={[{ value: 'source', label: 'Imported description' }, { value: 'standard', label: 'Standardized reason' }]} />
            <KpiStatusBadge id="event_time" />
          </span>
        }
      />
      <div className="overflow-x-auto p-4 pt-3">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className={th}>Reason</th>
              <th className={th} style={{ width: '32%' }}>Hours</th>
              <th className={thr}>Hours</th>
              <th className={thr}>Share</th>
              <th className={thr}>Cumulative</th>
              <th className={thr}>Events</th>
              <th className={thr}>h per event</th>
            </tr>
          </thead>
          <tbody>
            {p.map((r) => (
              <tr key={r.reason} tabIndex={0} onClick={() => open(r)} onKeyDown={(e) => e.key === 'Enter' && open(r)} className="cursor-pointer hover:bg-surface-2">
                <td className={cn(td, r.raw === null && 'text-ink-3')}>{r.reason}</td>
                <td className={td}>
                  <span className="relative block h-2.5 rounded-sm bg-surface-2">
                    <span className="absolute inset-y-0 left-0 rounded-[3px] bg-bad/65" style={{ width: `${(r.hours / max) * 100}%` }} />
                  </span>
                </td>
                <td className={tdr}>{h1(r.hours)}</td>
                <td className={tdr}>{pct1(r.share)}</td>
                <td className={cn(tdr, r.cumulative <= 0.8001 ? 'text-ink' : 'text-ink-3')}>{pct1(r.cumulative)}</td>
                <td className={tdr}>{num(r.events)}</td>
                <td className={tdr}>{r.averageHours === null ? '—' : r.averageHours.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {stops.length ? (
          <p className="mt-3 text-2xs text-ink-3">
            Planned downtime, not in the Pareto: {stops.map((s) => `${s.reason} ${h1(s.hours)} h (${num(s.events)} events${s.treatment === 'excluded' ? ', excluded from planned time' : s.treatment === 'availability_loss' ? ', availability loss' : s.treatment === 'performance_loss' ? ', performance loss' : ''})`).join(' · ')}.
          </p>
        ) : null}
      </div>
    </Card>
  );
}

// Trend -------------------------------------------------------------------------------------------------------

const bucketLabel = (b: string, grain: Grain) => (grain === 'month' ? monthLabel(b) : grain === 'week' ? `Wk ${shortDate(b)}` : shortDate(b));

export function DowntimeTrendCard({ rows,engine='classic' }: { rows: DayRow[];engine?:DowntimeChartEngine }) {
  const [grain, setGrain] = usePageSession<Grain>('downtime.trend.grain', 'week');
  const reasons = useMemo(() => pareto(rows).map((p) => p.reason), [rows]);
  const [reason, setReason] = useState<string>('');
  const focus = reason && reasons.includes(reason) ? reason : '';
  const data = useMemo(() => downtimeTrend(rows, grain, focus || undefined), [rows, grain, focus]);
  const bars=downtimeBars(data,rows.map(r=>r.date),grain,r=>r.focus).map(b=>({...b,details:b.row?['Unplanned: '+h1(b.row.unplanned)+' h','Planned: '+h1(b.row.planned)+' h','Running: '+h1(b.row.running)+' h','Event availability: '+pct1(b.row.availability.value)]:[]}));
  const tooltip = ({ active, payload }: RechartsTooltipProps<(typeof data)[number]>) => {
    const d = active ? payload?.[0]?.payload : undefined;
    if (!d) return null;
    return (
      <ChartTooltipCard
        title={bucketLabel(d.bucket, grain)}
        rows={[
          ...(focus ? [{ label: focus, value: `${h1(d.focus)} h`, color: 'var(--series-2)' }] : []),
          { label: 'Unplanned downtime', value: `${h1(d.unplanned)} h`, color: focus ? undefined : 'var(--series-2)' },
          { label: 'Planned downtime', value: `${h1(d.planned)} h` },
          { label: 'Running', value: `${h1(d.running)} h` },
          { label: 'Availability', value: pct1(d.availability.value) },
        ]}
      />
    );
  };
  return (
    <Card>
      <CardHeader
        title={focus ? `${focus} by ${grain}` : `Unplanned downtime by ${grain}`}
        description="Recorded hours by event start date, configured calendar week or month. In ECharts, * marks weeks with fewer than seven observed dates."
        actions={
          <>
            <div className="w-52">
              <Select value={focus} onChange={(e) => setReason(e.target.value)} className="h-7" aria-label="Reason">
                <option value="">All unplanned reasons</option>
                {reasons.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </Select>
            </div>
            <Segmented label="Grain" value={grain} onChange={setGrain} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
          </>
        }
      />
      <div className="h-64 px-2 pt-3 pb-3">
        <DowntimeBarsSwitch engine={engine} data={bars} grain={grain} label={focus||"Unplanned downtime"} bucketLabel={b=>bucketLabel(b,grain)} fallback={<ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 0 }} barCategoryGap="18%">
            <CartesianGrid vertical={false} stroke={gridStroke} />
            <XAxis dataKey="bucket" tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(b: string) => bucketLabel(b, grain)} minTickGap={20} />
            <YAxis tick={axisTick} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => `${Math.round(v)} h`} />
            <Tooltip content={tooltip} cursor={{ fill: 'var(--surface-3)', opacity: 0.5 }} />
            <Bar dataKey="focus" fill="var(--series-2)" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>}/>
      </div>
    </Card>
  );
}

// Programs ----------------------------------------------------------------------------------------------------

const pctShort = (v: number) => (v > 0 && v < 0.001 ? '<0.1%' : pct1(v));

/**
 * Unplanned downtime per program. The program comes from records already imported (program-link.ts): the Workloss order
 * with the same number, the roll records of the order, or a stock item that always belongs to one program.
 */
export function ProgramsCard({ rows, orderCounts, onOpen }: { rows: ProgramEventRow[]; orderCounts: { program: string | null; orders: number }[]; onOpen: (q: EventListQuery, title: string) => void }) {
  const programs = useMemo(() => byProgram(rows, orderCounts), [rows, orderCounts]);
  const coverage = useMemo(() => linkCoverage(rows), [rows]);
  const [all, setAll] = useState(false);
  const linked = programs.filter((p) => p.program !== null);
  const none = programs.find((p) => p.program === null);
  const shown = all ? linked : linked.slice(0, 15);
  const max = linked[0]?.unplanned ?? 1;
  const open = (p: ProgramSummary) => onOpen({ kind: 'program', program: p.program }, p.label);
  const sourceTitle = (p: ProgramSummary) =>
    `Linked by ${PROGRAM_SOURCES.filter((k) => p.sources[k]).map((k) => `${PROGRAM_SOURCE_LABEL[k].toLowerCase()} (${h1(p.sources[k]!)} h)`).join(', ')}`;
  if (!programs.length) return null;
  const row = (p: ProgramSummary) => (
    <tr key={p.label} tabIndex={0} onClick={() => open(p)} onKeyDown={(e) => e.key === 'Enter' && open(p)} className="cursor-pointer hover:bg-surface-2">
      <td className={cn(td, p.program === null && 'text-ink-3')} title={p.program === null ? 'No Workloss order, roll record or single-program stock item matches these events' : sourceTitle(p)}>
        {p.label}
      </td>
      <td className={td}>
        {p.program === null ? null : (
          <span className="relative block h-2.5 rounded-sm bg-surface-2">
            <span className="absolute inset-y-0 left-0 rounded-[3px] bg-bad/65" style={{ width: `${(p.unplanned / max) * 100}%` }} />
          </span>
        )}
      </td>
      <td className={tdr}>{h1(p.unplanned)}</td>
      <td className={tdr}>{pctShort(p.share)}</td>
      <td className={tdr}>{num(p.unplannedEvents)}</td>
      <td className={tdr}>{num(p.orders)}</td>
      <td className={tdr}><RatioCell r={p.availability} decimals={1} /></td>
      <td className={cn(td, 'max-w-[280px] truncate text-ink-2')} title={p.reasons.map((r) => `${r.reason}: ${h1(r.hours)} h`).join('\n')}>
        {p.reasons.map((r) => `${r.reason} ${h1(r.hours)}`).join(' · ')}
      </td>
      <td className={cn(td, 'max-w-[180px] truncate text-ink-2')} title={p.machines.map((m) => `${m.machine}: ${h1(m.hours)} h`).join('\n')}>
        {p.machines.slice(0, 3).map((m) => m.machine).join(', ')}
        {p.machines.length > 3 ? ` +${p.machines.length - 3}` : ''}
      </td>
    </tr>
  );
  const parts = PROGRAM_SOURCES.filter((k) => coverage.hours[k]).map((k) => `${PROGRAM_SOURCE_LABEL[k].toLowerCase()} ${pctShort((coverage.hours[k] ?? 0) / coverage.total)}`);
  return (
    <Card>
      <CardHeader
        title="Unplanned downtime by program"
        description="Program of each event's order (Workloss order, then the roll records of the order) or, when the order does not match, of its stock item. Select a program for its events."
        actions={linked.length > 15 ? <Segmented label="Programs shown" value={all ? 'all' : 'top'} onChange={(v) => setAll(v === 'all')} options={[{ value: 'top', label: 'Top 15' }, { value: 'all', label: `All ${linked.length}` }]} /> : undefined}
      />
      <div className="overflow-x-auto p-4 pt-3">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className={th}>Program</th>
              <th className={th} style={{ width: '22%' }}>Hours</th>
              <th className={thr}>Unplanned h</th>
              <th className={thr}>Share</th>
              <th className={thr}>Events</th>
              <th className={thr}>Orders</th>
              <th className={thr} title="Running ÷ (running + unplanned downtime) of the program's events">Availability</th>
              <th className={th}>Largest reasons (h)</th>
              <th className={th}>Machines</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(row)}
            {none ? row(none) : null}
          </tbody>
        </table>
        <p className="mt-3 text-2xs text-ink-3">
          Program found for {pct1(coverage.linked)} of the unplanned hours{parts.length ? ` (${parts.join(' · ')})` : ''}.
          {coverage.hours.none > 0
            ? ` Without a program: ${h1(coverage.hours.none)} h, mostly ${coverage.unlinkedMachines.slice(0, 3).map((m) => `${m.machine} ${h1(m.hours)} h`).join(', ')}.`
            : ''}
        </p>
      </div>
    </Card>
  );
}

// Machines ----------------------------------------------------------------------------------------------------

export function MachinesCard({ rows, onMachine }: { rows: DayRow[]; onMachine: (m: string) => void }) {
  const machines = useMemo(() => byMachine(rows), [rows]);
  return (
    <Card>
      <CardHeader title="By machine" description="Largest unplanned downtime first. Select a machine to look at it alone." actions={<KpiStatusBadge id="event_time" />} />
      <div className="overflow-x-auto p-4 pt-3">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className={th}>Machine</th>
              <th className={thr}>Running h</th>
              <th className={thr}>Unplanned h</th>
              <th className={thr}>Planned stops h</th>
              <th className={thr}>Availability</th>
              <th className={thr}>Unplanned events</th>
              <th className={th}>Largest reason</th>
            </tr>
          </thead>
          <tbody>
            {machines.map((m) => (
              <tr key={m.machine} tabIndex={0} onClick={() => onMachine(m.machine)} onKeyDown={(e) => e.key === 'Enter' && onMachine(m.machine)} className="cursor-pointer hover:bg-surface-2">
                <td className={td}>{m.machine}</td>
                <td className={tdr}>{h1(m.running)}</td>
                <td className={tdr}>{h1(m.unplanned)}</td>
                <td className={tdr}>{h1(m.planned)}</td>
                <td className={tdr}><RatioCell r={m.availability} decimals={1} /></td>
                <td className={tdr}>{num(m.unplannedEvents)}</td>
                <td className={td}>{m.topReason ? `${m.topReason.reason} · ${h1(m.topReason.hours)} h` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Machines × largest reasons: where each loss happens. Cell shade follows the hours (one hue, light to dark). */
export function MatrixCard({ rows, onCell }: { rows: DayRow[]; onCell: (machine: string, reason: string) => void }) {
  const m = useMemo(() => machineReasonMatrix(rows, 8), [rows]);
  const max = Math.max(1, ...m.machines.flatMap((x) => Object.values(x.cells)));
  if (m.machines.length < 2) return null;
  return (
    <Card>
      <CardHeader title="Machine and reason" description="Unplanned hours of the eight largest reasons on each machine; the machine total includes the other reasons. Select a cell for its events." />
      <div className="overflow-x-auto p-4 pt-3">
        <table className="w-full border-separate border-spacing-0.5 text-xs">
          <thead>
            <tr>
              <th className="px-2 py-1 text-left font-medium text-ink-3">Machine</th>
              {m.reasons.map((r) => (
                <th key={r} className="px-2 py-1 text-right font-medium whitespace-nowrap text-ink-3">{r}</th>
              ))}
              <th className="px-2 py-1 text-right font-medium text-ink-3">Total</th>
            </tr>
          </thead>
          <tbody>
            {m.machines.map((x) => (
              <tr key={x.machine}>
                <td className="px-2 py-1 whitespace-nowrap">{x.machine}</td>
                {m.reasons.map((r) => {
                  const v = x.cells[r] ?? 0;
                  return (
                    <td key={r} className="p-0 text-right">
                      <button
                        type="button"
                        disabled={!v}
                        onClick={() => onCell(x.machine, r)}
                        title={`${x.machine} · ${r}: ${h1(v)} h`}
                        className="block w-full rounded-[4px] px-2 py-1 text-right tabular disabled:cursor-default"
                        style={{ background: v ? `color-mix(in srgb, var(--bad) ${Math.round(8 + (v / max) * 62)}%, transparent)` : undefined, color: v / max > 0.55 ? 'white' : undefined }}
                      >
                        {v ? h1(v) : <span className="text-ink-3">·</span>}
                      </button>
                    </td>
                  );
                })}
                <td className="px-2 py-1 text-right font-medium tabular">{h1(x.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// Shifts (preliminary) ----------------------------------------------------------------------------------------

export function DowntimeShiftsCard({ hourly }: { hourly: HourRow[] }) {
  const clock = useSettings().data?.eventClock ?? 'us_central';
  const split = useMemo(() => shiftSplit(hourly, clock), [hourly, clock]);
  const reasons = useMemo(() => {
    const total = new Map<string, number>();
    for (const s of split) for (const [r, h] of Object.entries(s.reasons)) total.set(r, (total.get(r) ?? 0) + h);
    return [...total.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([r]) => r);
  }, [split]);
  return (
    <Card>
      <CardHeader
        title="By shift"
        description={`Each event in the shift where it started, on the plant clock (event clock: ${clock === 'us_central' ? 'US Central time, converted' : 'plant time'}; Day 07:00–19:00).`}
        actions={<KpiStatusBadge id="flame_shifts" />}
      />
      <div className="overflow-x-auto p-4 pt-3">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className={th}>Shift</th>
              <th className={thr}>Running h</th>
              <th className={thr}>Unplanned h</th>
              <th className={thr}>Planned stops h</th>
              <th className={thr}>Availability</th>
              {reasons.map((r) => (
                <th key={r} className={thr}>{r}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {split.map((s) => (
              <tr key={s.shift}>
                <td className={td}>{s.shift}</td>
                <td className={tdr}>{h1(s.totals.running)}</td>
                <td className={tdr}>{h1(s.totals.unplanned)}</td>
                <td className={tdr}>{h1(s.totals.planned)}</td>
                <td className={tdr}><RatioCell r={s.totals.availability} decimals={1} /></td>
                {reasons.map((r) => (
                  <td key={r} className={tdr}>{h1(s.reasons[r] ?? 0)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// Data issues -------------------------------------------------------------------------------------------------

export function IssuesCard({ counts, onOpen }: { counts: { long: number; noDuration: number; noReason: number; noReasonHours: number }; onOpen: (q: EventListQuery, title: string) => void }) {
  const items: { key: EventListQuery['kind']; label: string; value: string; note: string }[] = [
    { key: 'long', label: 'Events longer than 24 h', value: num(counts.long), note: 'Counted as reported; review before treating them as loss.' },
    { key: 'no_reason', label: 'Downtime without a reason', value: `${num(counts.noReason)} · ${h1(counts.noReasonHours)} h`, note: 'Counted as unplanned downtime.' },
    { key: 'no_duration', label: 'Events without a duration', value: num(counts.noDuration), note: 'Counted as events, no hours.' },
  ];
  return (
    <Card>
      <CardHeader title="Check before using" description="Events kept in every figure as exported. Select one to see the events and their source rows." />
      <div className="grid gap-3 p-4 pt-3 md:grid-cols-3">
        {items.map((i) => (
          <button key={i.key} type="button" onClick={() => onOpen({ kind: i.key }, i.label)} className="rounded-lg border border-line px-3 py-2.5 text-left hover:border-line-strong hover:bg-surface-2">
            <p className="text-xs text-ink-2">{i.label}</p>
            <p className="mt-0.5 text-lg font-medium tabular">{i.value}</p>
            <p className="text-2xs text-ink-3">{i.note}</p>
          </button>
        ))}
      </div>
    </Card>
  );
}
