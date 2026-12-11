import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import type { EvidencePayload, Unit } from '@/services/evidence/model';
import { date, money, num, pct } from '@/utils/format';

const COLORS = ['var(--series-2)', 'var(--series-1)', 'var(--series-3)', 'var(--series-neutral-strong)', 'var(--warn)', 'var(--good)'];

export function fmtUnit(v: number | null | undefined, unit: Unit | 'text', compact = false): string {
  if (v == null) return '—';
  if (unit === 'money') return money(v, compact ? { compact: true } : {});
  if (unit === 'pct') return pct(v, compact ? 1 : 2);
  if (unit === 'hours') return `${num(v, v < 10 ? 1 : 0)} h`;
  return num(v, Number.isInteger(v) ? 0 : 2);
}

/** Draws a snapshot again from its own data (never from the database), exactly as it was captured. */
export function EvidenceChart({ payload, height = 220 }: { payload: EvidencePayload; height?: number }) {
  if (payload.type === 'kpi') {
    return (
      <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {payload.items.map((i) => (
          <div key={i.label} className="rounded-lg bg-surface-2 px-3 py-2">
            <dt className="text-2xs text-ink-3">{i.label}</dt>
            <dd className="tabular text-base font-semibold text-ink">{fmtUnit(i.value, i.unit)}</dd>
            {i.note ? <dd className="text-2xs text-ink-3">{i.note}</dd> : null}
          </div>
        ))}
      </dl>
    );
  }
  if (payload.type === 'table') {
    return (
      <div className="max-h-72 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-surface text-left text-2xs text-ink-3"><tr>{payload.columns.map((c) => <th key={c.label} className="px-2 py-1 font-normal">{c.label}</th>)}</tr></thead>
          <tbody className="tabular">{payload.rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((v, j) => <td key={j} className="px-2 py-1">{typeof v === 'number' ? fmtUnit(v, payload.columns[j]!.unit) : v ?? '—'}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
  const p = payload;
  const first = p.series[0]!;
  const total = p.pareto ? first.values.reduce<number>((a, v) => a + Math.max(0, v ?? 0), 0) : 0;
  let cum = 0;
  const data = p.categories.map((c, i) => {
    const row: Record<string, number | string | null> = { cat: c };
    p.series.forEach((s, j) => { row[`s${j}`] = s.values[i] ?? null; });
    if (p.pareto && total > 0) { cum += Math.max(0, first.values[i] ?? 0); row.cum = cum / total; }
    return row;
  });
  const right = p.series.find((s) => s.axis === 'right');
  const tick = (v: string) => (p.axis === 'time' ? v.slice(5) : v.length > 14 ? `${v.slice(0, 13)}…` : v);
  const tip = ({ active, payload: pl }: RechartsTooltipProps<Record<string, number | string | null>>) => {
    const r = active ? pl?.[0]?.payload : undefined;
    if (!r) return null;
    return (
      <ChartTooltipCard
        title={p.axis === 'time' ? `Week of ${date(String(r.cat))}` : String(r.cat)}
        rows={[...p.series.map((s, j) => ({ label: s.name, value: fmtUnit(r[`s${j}`] as number | null, s.unit), color: COLORS[j] })), ...(p.pareto && r.cum != null ? [{ label: 'Cumulative', value: pct(r.cum as number, 0) }] : [])]}
      />
    );
  };
  if (!data.length) return <p className="py-8 text-center text-xs text-ink-3">No data in this period and scope when it was captured.</p>;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
        <CartesianGrid vertical={false} stroke={gridStroke} />
        <XAxis dataKey="cat" tickFormatter={tick} tick={axisTick} tickLine={false} axisLine={false} minTickGap={8} interval={p.axis === 'time' ? 'preserveStartEnd' : 0} angle={p.axis === 'category' && data.length > 6 ? -30 : 0} textAnchor={p.axis === 'category' && data.length > 6 ? 'end' : 'middle'} height={p.axis === 'category' && data.length > 6 ? 56 : 24} />
        <YAxis yAxisId="left" tick={axisTick} tickLine={false} axisLine={false} width={60} tickFormatter={(v: number) => fmtUnit(v, p.series.find((s) => s.axis === 'left')?.unit ?? first.unit, true)} />
        {right || p.pareto ? <YAxis yAxisId="right" orientation="right" tick={axisTick} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => fmtUnit(v, right?.unit ?? 'pct', true)} domain={p.pareto && !right ? [0, 1] : ['auto', 'auto']} /> : null}
        <Tooltip content={tip} cursor={{ fill: 'var(--surface-2)' }} />
        {p.series.map((s, j) => s.kind === 'bar'
          ? <Bar key={j} yAxisId={s.axis} dataKey={`s${j}`} name={s.name} fill={COLORS[j]} fillOpacity={0.75} radius={[3, 3, 0, 0]} maxBarSize={48} isAnimationActive={false} />
          : <Line key={j} yAxisId={s.axis} dataKey={`s${j}`} name={s.name} stroke={COLORS[j]} strokeWidth={2} dot={{ r: 2 }} connectNulls isAnimationActive={false} />)}
        {p.pareto && !right && total > 0 ? <Line yAxisId="right" dataKey="cum" stroke="var(--ink-3)" strokeDasharray="4 3" dot={false} isAnimationActive={false} /> : null}
        {p.reference ? <ReferenceLine yAxisId={p.series.find((s) => s.unit === p.reference!.unit)?.axis ?? 'left'} y={p.reference.value} stroke="var(--ink-3)" strokeDasharray="4 3" ifOverflow="extendDomain" label={{ value: p.reference.label, position: 'insideTopRight', fontSize: 10, fill: 'var(--ink-3)' }} /> : null}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Legend of a chart snapshot (series names with their colours). */
export function EvidenceLegend({ payload }: { payload: EvidencePayload }) {
  if (payload.type !== 'chart') return null;
  return (
    <ul className="flex flex-wrap gap-3 text-2xs text-ink-2">
      {payload.series.map((s, j) => <li key={s.name} className="flex items-center gap-1.5"><span className="inline-block h-2 w-3 rounded-sm" style={{ background: COLORS[j] }} />{s.name}</li>)}
      {payload.pareto && !payload.series.some((s) => s.axis === 'right') ? <li className="flex items-center gap-1.5"><span className="inline-block w-3 border-t border-dashed border-ink-3" />Cumulative share</li> : null}
      {payload.reference ? <li className="flex items-center gap-1.5"><span className="inline-block w-3 border-t border-dashed border-ink-3" />{payload.reference.label}</li> : null}
    </ul>
  );
}
