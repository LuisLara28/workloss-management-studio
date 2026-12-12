import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardHeader } from '@/components/ui/card';
import { useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { Button } from '@/components/ui/button';
import { saveFile } from '@/services/export';
import { csvLine, encodeCsv } from '@/services/csv';
import { personnelAudit, loadPersonnel, loadPersonnelWeekly, type PersonnelDimension } from '@/repositories/personnel.repo';
import { resolveTarget } from '@/services/targets.service';
import { useTargets } from '@/features/targets/use-targets';
import type { GlobalFilters } from '@/types/filters';
import { money, pct, num, shortDate } from '@/utils/format';
import { usePageSession } from '@/hooks/use-page-session';

const GROUP_LABEL: Record<PersonnelDimension, string> = { shift: 'shift', supervisor: 'supervisor', leader: 'leader', machineShift: 'machine and shift' };
/** Groups that are not a person (no schedule, not applicable, conflicts): shown, but muted and after the people. */
const STATUS = /^(Unassigned|Conflict|Not Tracked|Not Applicable|Unknown Date|Unknown)\b/;

export function PersonnelSection({ filters }: { filters: GlobalFilters }) {
  const cfg = useSettings().data?.calcConfig;
  const targets = useTargets();
  const [dimension, setDimension] = useState<PersonnelDimension>('supervisor');
  const [auditMessage, setAuditMessage] = useState('');
  const [exporting, setExporting] = useState(false);
  // Workloss % by default: it compares groups that ran very different volumes on equal terms.
  const [metric, setMetric] = usePageSession<'net' | 'rate'>('analytics.personnel.metric', 'rate');
  const exportAudit = async () => {
    if (!cfg) return;
    setExporting(true);
    setAuditMessage('');
    try {
      const data = await personnelAudit(await getDb(), filters, cfg);
      const columns = Object.keys(data[0] ?? {});
      if (!columns.length) { setAuditMessage('No orders to audit.'); return; }
      const saved = await saveFile('personnel-assignment-audit.csv', encodeCsv([csvLine(columns), ...data.map((r) => csvLine(columns.map((c) => r[c])))]));
      setAuditMessage(saved ? `Audit exported: ${data.length} orders.` : 'Export cancelled.');
    } catch (e) {
      setAuditMessage(String(e));
    } finally {
      setExporting(false);
    }
  };
  const q = useQuery({ queryKey: ['personnel-analysis', filters, cfg, dimension], enabled: Boolean(cfg), queryFn: async () => loadPersonnel(await getDb(), filters, cfg!, dimension) });
  const weekly = useQuery({ queryKey: ['personnel-weekly', filters, cfg, dimension], enabled: Boolean(cfg), queryFn: async () => loadPersonnelWeekly(await getDb(), filters, cfg!, dimension) });
  const rows = q.data ?? [];
  const target = resolveTarget(targets.data ?? [], filters.to, null)?.target.targetRate ?? null;
  const value = (r: (typeof rows)[number]) => (metric === 'net' ? r.m.netWorkloss : r.m.rate);
  const max = Math.max(1e-9, ...rows.map((r) => Math.abs(value(r) ?? 0)));

  return (
    <Card>
      <CardHeader title="Shift and personnel analysis" description="Assignments follow shift date + original machine. Leader rows show their supervisor, machine and shift so the relationship is visible; the view is analytical and does not assign responsibility." />
      <div className="flex flex-wrap gap-2 p-4 text-xs">
        <select aria-label="Group by" className="rounded-full border border-line bg-surface-2 px-3 py-2" value={dimension} onChange={(e) => setDimension(e.target.value as PersonnelDimension)}>
          <option value="shift">Shift</option>
          <option value="supervisor">Supervisor · Shift</option>
          <option value="leader">Leader · Supervisor · Machine · Shift</option>
          <option value="machineShift">Machine × shift</option>
        </select>
        <select aria-label="Metric" className="rounded-full border border-line bg-surface-2 px-3 py-2" value={metric} onChange={(e) => setMetric(e.target.value as 'net' | 'rate')}>
          <option value="rate">Workloss %</option>
          <option value="net">Net Workloss $</option>
        </select>
        <Button size="sm" disabled={!cfg || exporting} onClick={() => void exportAudit()}>{exporting ? 'Exporting…' : 'Export assignment audit'}</Button>
      </div>
      {auditMessage && <p role="status" className="px-4 text-xs">{auditMessage}</p>}
      {q.isError ? <p className="p-4 text-sm" role="alert">{String(q.error)}</p> : q.isLoading ? <p className="p-4 text-sm">Loading…</p> : null}
      {rows.length ? (
        <div className="grid grid-cols-1 gap-4 px-4 pb-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Comparison rows={rows} metric={metric} target={target} group={GROUP_LABEL[dimension]} />
          <WeeklyMultiples weeks={weekly.data ?? []} rows={rows} target={target} group={GROUP_LABEL[dimension]} />
        </div>
      ) : null}
      <div className="overflow-auto px-4 pb-4">
        <table className="w-full text-left text-xs">
          <thead className="text-ink-3"><tr>{['Group', 'Distribution', 'Net Workloss', 'Workloss %', 'Produced', 'Orders'].map((x) => <th className="p-2" key={x}>{x}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-line">
                <td className="p-2 break-words">{r.label}</td>
                <td className="min-w-40 p-2">
                  <div className="relative h-4 rounded-full bg-surface-3">
                    <div className="absolute top-0 h-full rounded-full" style={{ width: `${(Math.abs(value(r) ?? 0) / max) * 50}%`, left: (value(r) ?? 0) >= 0 ? '50%' : `${50 - (Math.abs(value(r) ?? 0) / max) * 50}%`, background: (value(r) ?? 0) < 0 ? 'var(--ink-3)' : 'var(--series-1)' }} />
                    <div className="absolute left-1/2 h-full border-l border-line-strong" />
                  </div>
                </td>
                <td className="p-2 tabular">{money(r.m.netWorkloss)}</td>
                <td className="p-2 tabular">{pct(r.m.rate)}</td>
                <td className="p-2 tabular">{num(r.produced)}</td>
                <td className="p-2 tabular">{num(r.orders)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {q.data && !rows.length ? <p className="py-4 text-ink-3">No orders in this period.</p> : null}
      </div>
      <p className="px-4 pb-4 text-xs text-ink-3">Scope: orders visible in Production Orders, with the selected global filters. Missing or conflicting personnel stay in separate groups (muted in the charts). Supervisor rows are split by shift; leader rows include supervisor + machine + shift so the hierarchy is not mixed together. Target: plant target on {shortDate(filters.to)}.</p>
    </Card>
  );
}

type Row = Awaited<ReturnType<typeof loadPersonnel>>[number];

/** Ranked bars per group: people first, status groups muted after them; Workloss % with the plant target. */
function Comparison({ rows, metric, target, group }: { rows: Row[]; metric: 'net' | 'rate'; target: number | null; group: string }) {
  const val = (r: Row) => (metric === 'net' ? r.m.netWorkloss : r.m.rate);
  const sorted = [...rows].sort((a, b) => Number(STATUS.test(a.label)) - Number(STATUS.test(b.label)) || (val(b) ?? -Infinity) - (val(a) ?? -Infinity));
  const hi = Math.max(1e-9, ...sorted.map((r) => Math.max(0, val(r) ?? 0)), metric === 'rate' && target !== null ? target * 1.15 : 0);
  return (
    <div className="rounded-2xl border border-line p-3">
      <p className="text-sm font-medium">{metric === 'net' ? 'Net Workloss' : 'Workloss %'} by {group}</p>
      <p className="mb-3 text-2xs text-ink-3">{metric === 'rate' ? `Highest first. Bars above the plant target (${pct(target)}) in the alert colour.` : 'Largest loss first. Credits stay at zero length.'}</p>
      <div className="space-y-2">
        {sorted.map((r) => {
          const v = val(r);
          const status = STATUS.test(r.label);
          const over = metric === 'rate' && target !== null && v !== null && v > target;
          const color = status ? 'var(--series-neutral)' : over ? 'var(--chart-over)' : 'var(--series-1)';
          return (
            <div key={r.label} title={`${r.label}: ${money(r.m.netWorkloss)}, ${pct(r.m.rate)}, ${num(r.orders)} orders`}>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className={status ? 'min-w-0 truncate text-ink-3' : 'min-w-0 truncate font-medium'}>{r.label}</span>
                <span className="shrink-0 tabular">{metric === 'rate' ? pct(v) : money(v)} <span className="text-2xs text-ink-3">{metric === 'rate' ? money(r.m.netWorkloss) : pct(r.m.rate)}</span></span>
              </div>
              <div className="relative mt-1 h-2 rounded-full bg-surface-3">
                <div className="h-full rounded-full" style={{ width: `${(Math.max(0, v ?? 0) / hi) * 100}%`, background: color }} />
                {metric === 'rate' && target !== null ? <div className="absolute -top-0.5 h-3 border-l border-dashed border-ink-2" style={{ left: `${(target / hi) * 100}%` }} aria-hidden /> : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** One small Workloss % chart per group, same scale, so weekly patterns compare at a glance. */
function WeeklyMultiples({ weeks, rows, target, group }: { weeks: Awaited<ReturnType<typeof loadPersonnelWeekly>>; rows: Row[]; target: number | null; group: string }) {
  const people = useMemo(() => rows.filter((r) => !STATUS.test(r.label)).slice(0, 8), [rows]);
  const allWeeks = useMemo(() => [...new Set(weeks.map((w) => w.week))].sort(), [weeks]);
  const series = useMemo(() => people.map((p) => {
    const by = new Map(weeks.filter((w) => w.label === p.label).map((w) => [w.week, w.m.rate]));
    return { row: p, points: allWeeks.map((week) => ({ week, rate: by.get(week) ?? null })) };
  }), [people, weeks, allWeeks]);
  const top = Math.max(target ?? 0, ...series.flatMap((s) => s.points.map((p) => p.rate ?? 0))) * 1.12 || 0.01;
  if (!people.length) return <div className="rounded-2xl border border-line p-3 text-xs text-ink-3">No named {group} in the period.</div>;
  return (
    <div className="rounded-2xl border border-line p-3">
      <p className="text-sm font-medium">Weekly Workloss % by {group}</p>
      <p className="mb-3 text-2xs text-ink-3">Same scale in every chart; dashed line: plant target. Up to eight {group}s with the largest loss.</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {series.map(({ row, points }) => {
          const over = target !== null && row.m.rate !== null && row.m.rate > target;
          return (
            <div key={row.label} className="min-w-0 rounded-xl bg-surface-2 p-2">
              <p className="truncate text-2xs font-medium" title={row.label}>{row.label}</p>
              <p className="text-sm font-semibold tabular" style={{ color: over ? 'var(--chart-over)' : undefined }}>{pct(row.m.rate)}</p>
              <div className="h-16">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={points} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                    <XAxis dataKey="week" hide />
                    <YAxis domain={[0, top]} hide />
                    {target !== null ? <ReferenceLine y={target} stroke="var(--ink-3)" strokeDasharray="3 3" /> : null}
                    <Tooltip labelFormatter={(w) => `Week of ${shortDate(String(w))}`} formatter={(v) => (typeof v === 'number' ? pct(v) : '—')} contentStyle={{ background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--line)', borderRadius: 10, fontSize: 11 }} />
                    <Line dataKey="rate" name="Workloss %" stroke={over ? 'var(--chart-over)' : 'var(--series-1)'} strokeWidth={1.8} dot={{ r: 2 }} connectNulls isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
