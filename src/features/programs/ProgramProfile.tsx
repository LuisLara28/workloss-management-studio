import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useSettings } from '@/app/queries';
import { CaptureEvidenceButton } from '@/features/evidence/CaptureEvidence';
import { getDb } from '@/database/client';
import { programDashboard, type ProgramCard } from '@/repositories/program-explorer.repo';
import { beforeAfter, previousPeriod, type CompareItem } from '@/repositories/program-compare.repo';
import { listMachines } from '@/repositories/masterdata.repo';
import { TextInput } from '@/components/ui/form';
import { useState } from 'react';
import { analyzeRecurrence } from '@/services/calc/engine';
import type { WorklossFilter } from '@/types/filters';
import { money, num, pct, shortDate } from '@/utils/format';
import { Sparkline, TargetBadge, Trend } from './ProgramCards';

function Bars({ rows, value, label, fmt }: { rows: { key: string; v: number; detail?: string }[]; value?: never; label: string; fmt: (v: number) => string }) {
  void value;
  const max = Math.max(...rows.map((r) => Math.abs(r.v)), 0) || 1;
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-ink">{label}</p>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[minmax(0,9rem)_1fr_5.5rem] items-center gap-2 text-xs" title={r.detail}>
            <span className="truncate" title={r.key}>{r.key}</span>
            <span className="relative h-2.5 rounded-sm bg-surface-2"><span className="absolute inset-y-0 left-0 rounded-[3px] bg-bad/65" style={{ width: `${(Math.max(0, r.v) / max) * 100}%` }} /></span>
            <span className="text-right tabular">{fmt(r.v)}</span>
          </li>
        ))}
        {!rows.length && <li className="text-2xs text-ink-3">Nothing in the period.</li>}
      </ul>
    </div>
  );
}

export function ProgramProfile({
  card, filter, periodLabel, onBack, siblings, onCompare,
}: { card: ProgramCard; filter: WorklossFilter; periodLabel: string; onBack: () => void; siblings: CompareItem[]; onCompare: (title: string, items: CompareItem[]) => void }) {
  const cfg = useSettings().data?.calcConfig;
  const machinesQ = useQuery({ queryKey: ['machines-list'], queryFn: async () => listMachines(await getDb()) });
  const [at, setAt] = useState('');
  const own: WorklossFilter = { ...filter, programIds: [card.programId], ...(card.cls !== null ? { classIdExact: card.classId } : {}) };
  const name = `${card.program}${card.cls === null ? '' : card.cls === 'Unclassified' ? ' · Unclassified' : ` · Class ${card.cls}`}`;
  const byMachine = (machinesQ.data ?? []).filter((m) => card.machines.includes(m.code)).map((m) => ({ label: m.code, filter: { ...own, machineIds: [m.id] } }));
  const q = useQuery({
    enabled: Boolean(cfg),
    queryKey: ['program-dashboard', card.key, filter, cfg],
    queryFn: async () => programDashboard(await getDb(), filter, cfg!, card.programId, card.program, card.cls === null ? undefined : card.classId),
  });
  const m = card.measures;
  const d = q.data;
  const rec = d && cfg ? analyzeRecurrence(d.orderLosses, cfg) : null;
  const weekly = d?.weekly.map((w) => ({ week: w.week, label: shortDate(w.week), net: w.measures.netWorkloss, rate: w.measures.rate })) ?? [];
  const tooltip = ({ active, payload }: RechartsTooltipProps<(typeof weekly)[number]>) => {
    const p = active ? payload?.[0]?.payload : undefined;
    if (!p) return null;
    return <ChartTooltipCard title={`Week of ${p.label}`} rows={[{ label: 'Net Workloss', value: money(p.net), color: 'var(--series-2)' }, { label: 'Workloss %', value: pct(p.rate), color: 'var(--series-1)' }, ...(card.target.target !== null ? [{ label: 'Target', value: pct(card.target.target) }] : [])]} />;
  };
  const kpis: [string, string, string?][] = [
    ['Workloss %', pct(m.rate), card.target.target !== null ? `Target ${pct(card.target.target)}` : undefined],
    ['Net Workloss', money(m.netWorkloss), `${num(card.orders)} orders`],
    ['Finished goods cost', money(m.finishedGoodsCost, { compact: true })],
    ['Unexplained', money(m.unexplainedCost, { compact: true }), pct(m.unexplainedRate)],
    ['Good · affected qty', `${num(card.produced - card.rejected)} · ${num(card.rejected)}`],
    ['Unplanned downtime', card.cls !== null ? 'Program level' : card.downtimeHours === null ? 'n/a' : `${card.downtimeHours.toFixed(1)} h`, 'Events linked through the program’s orders'],
  ];
  return (
    <div className="space-y-(--gap)">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Button size="sm" variant="ghost" onClick={onBack}><ArrowLeft size={13} /> All programs</Button>
          <h2 className="mt-1 text-2xl font-medium text-ink">{card.program}</h2>
          <p className="text-sm font-semibold text-ink-2">{card.cls === null ? 'Program total · every class' : card.cls === 'Unclassified' ? 'Unclassified orders' : `Class ${card.cls}`}{card.name && card.name !== card.program ? ` · ${card.name}` : ''}</p>
          <p className="text-2xs text-ink-3">{periodLabel} · machines {card.machines.join(', ') || '—'}</p>
        </div>
        <div className="flex items-center gap-2"><TargetBadge c={card} /><Trend delta={card.trend} /></div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-ink-3">Compare:</span>
        <Button size="sm" variant="ghost" disabled={byMachine.length < 2} onClick={() => onCompare(`${name} by machine`, byMachine)}>Machines</Button>
        <Button size="sm" variant="ghost" onClick={() => onCompare(`${name} by shift`, ['Day', 'Night'].map((s) => ({ label: `${s} shift`, filter: { ...own, shifts: [s] } })))}>Shifts</Button>
        <Button size="sm" variant="ghost" onClick={() => onCompare(`${name}: this period and the one before`, [{ label: 'Previous period', filter: previousPeriod(own) }, { label: 'This period', filter: own }])}>Previous period</Button>
        <Button size="sm" variant="ghost" disabled={siblings.length < 2} onClick={() => onCompare(`${card.program}: classes`, siblings)}>Classes</Button>
        <span className="ml-2 inline-flex items-center gap-1">
          <span className="w-36"><TextInput type="date" className="h-7" value={at} min={filter.from} max={filter.to} onChange={(e) => setAt(e.target.value)} aria-label="Countermeasure date" /></span>
          <Button size="sm" variant="ghost" disabled={!at || at <= filter.from || at > filter.to} onClick={() => { const [b, a] = beforeAfter(own, at); onCompare(`${name}: before and after ${at}`, [{ label: 'Before', filter: b }, { label: 'After', filter: a }]); }}>Before / after</Button>
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {kpis.map(([l, v, s]) => (
          <Card key={l} className="px-3 py-2">
            <p className="text-2xs text-ink-3">{l}</p>
            <p className="text-lg font-medium tabular">{v}</p>
            {s && <p className="truncate text-2xs text-ink-3" title={s}>{s}</p>}
            {l === 'Workloss %' && <Sparkline values={card.weekly.map((w) => w.rate)} target={card.target.target} className="mt-1 h-6" />}
          </Card>
        ))}
      </div>
      {!d ? <Skeleton className="h-80" /> : (
        <>
          <Card>
            <CardHeader
              title="Workloss by week"
              description="Net Workloss (bars) and Workloss % (line) of each Monday week; dashed line: the program target."
              actions={<CaptureEvidenceButton scope={{ filter: own, label: name, programCode: card.program }} recipe={{ builder: 'trend' }} />}
            />
            <div className="p-4">
              <ResponsiveContainer width="100%" height={240}>
                <ComposedChart data={weekly} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
                  <CartesianGrid vertical={false} stroke={gridStroke} />
                  <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} minTickGap={16} />
                  <YAxis yAxisId="net" tick={axisTick} tickLine={false} axisLine={false} width={60} tickFormatter={(v: number) => money(v, { compact: true })} />
                  <YAxis yAxisId="rate" orientation="right" tick={axisTick} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => pct(v, 1)} />
                  <Tooltip content={tooltip} cursor={{ fill: 'var(--surface-2)' }} />
                  <Bar yAxisId="net" dataKey="net" fill="var(--series-2)" fillOpacity={0.7} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Line yAxisId="rate" dataKey="rate" stroke="var(--series-1)" strokeWidth={2} dot={{ r: 2 }} connectNulls isAnimationActive={false} />
                  {card.target.target !== null && <ReferenceLine yAxisId="rate" y={card.target.target} stroke="var(--ink-3)" strokeDasharray="4 3" />}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <div className="grid gap-(--gap) xl:grid-cols-2">
            <Card className="p-4">
              <Bars label="Net Workloss by machine" rows={d.machines.map((x) => ({ key: x.machine, v: x.measures.netWorkloss, detail: `Workloss % ${pct(x.measures.rate)}` }))} fmt={(v) => money(v, { compact: true })} />
              <p className="mt-2 text-2xs text-ink-3">Workloss %: {d.machines.map((x) => `${x.machine} ${pct(x.measures.rate)}`).join(' · ') || '—'}</p>
            </Card>
            <Card className="p-4">
              <Bars label="Defects by cost (ranking scope of Settings › Calculation)" rows={d.defects.map((x) => ({ key: x.code, v: x.cost, detail: `${x.name} · ${num(x.quantity)} affected · ${x.orders} orders` }))} fmt={(v) => money(v, { compact: true })} />
            </Card>
            <Card className="p-4">
              <p className="mb-1 text-xs font-medium text-ink">Production orders</p>
              {rec && (
                <p className="mb-2 text-2xs text-ink-2">
                  {num(rec.ordersWithLoss)} of {num(rec.orders)} orders with loss · largest order {pct(rec.concentration, 0)} of the positive loss · {rec.pattern === 'recurrent' ? 'recurrent losses' : rec.pattern === 'isolated_high_impact' ? 'isolated, high-impact losses' : rec.pattern === 'mixed' ? 'mixed pattern' : rec.pattern === 'no_loss' ? 'no loss' : 'too few orders to judge'}
                </p>
              )}
              <Bars label="Largest-impact orders" rows={d.orders.map((o) => ({ key: o.order, v: o.net, detail: `${shortDate(o.date)} · ${o.machine} · FG cost ${money(o.fgc)}` }))} fmt={(v) => money(v)} />
            </Card>
            <Card className="p-4">
              {d.downtime === null ? (
                <p className="text-xs text-ink-3">No machine event log covers this period, so the program has no downtime figures.</p>
              ) : (
                <Bars label="Unplanned downtime of the program by reason (h)" rows={d.downtime.slice(0, 10).map((x) => ({ key: x.reason, v: x.hours, detail: `${num(x.events)} events` }))} fmt={(v) => `${v.toFixed(1)} h`} />
              )}
              <p className="mt-2 text-2xs text-ink-3">Only events linked to this program’s orders (Workloss order, roll records or stock item); machine downtime is not spread over programs.</p>
            </Card>
          </div>
          <Card>
            <CardHeader title="Related investigations and actions" />
            <div className="grid gap-4 p-4 md:grid-cols-2 text-xs">
              <ul className="space-y-1">{d.investigations.map((i) => <li key={i.id} className="flex justify-between gap-2"><Link to={`/investigations/${i.id}`} className="truncate hover:underline" title={`${i.code} · ${i.title}`}>{i.code} · {i.title}</Link><Badge tone={i.status === 'closed' ? 'neutral' : 'warn'}>{i.status.replace(/_/g, ' ')}</Badge></li>)}{!d.investigations.length && <li className="text-ink-3">No investigations for this program.</li>}</ul>
              <ul className="space-y-1">{d.actions.map((a) => <li key={a.id} className="flex justify-between gap-2"><Link to="/actions" className="truncate hover:underline" title={`${a.code} · ${a.title}`}>{a.code} · {a.title}</Link><span className="shrink-0 text-ink-3">{a.status.replace(/_/g, ' ')}{a.due ? ` · due ${shortDate(a.due)}` : ''}</span></li>)}{!d.actions.length && <li className="text-ink-3">No actions for this program.</li>}</ul>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
