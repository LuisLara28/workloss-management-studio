import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, gridStroke } from '@/components/charts/chart-tooltip';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { compareItems, type CompareItem, type CompareResult } from '@/repositories/program-compare.repo';
import { cn } from '@/utils/cn';
import { date, money, num, pct } from '@/utils/format';

/** Color follows the item's position in the comparison (stable while it is open). */
const COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-5)', 'var(--series-4)', 'var(--series-neutral-strong)'];

interface Row {
  label: string;
  kind: 'absolute' | 'normalized';
  value: (r: CompareResult) => number | null;
  fmt: (v: number | null) => string;
  /** Lower is better for every loss metric here. */
  better?: 'low';
}
const ROWS: Row[] = [
  { label: 'Net Workloss', kind: 'absolute', value: (r) => r.measures.netWorkloss, fmt: (v) => money(v), better: 'low' },
  { label: 'Finished goods cost', kind: 'absolute', value: (r) => r.measures.finishedGoodsCost, fmt: (v) => money(v, { compact: true }) },
  { label: 'Unexplained', kind: 'absolute', value: (r) => r.measures.unexplainedCost, fmt: (v) => money(v), better: 'low' },
  { label: 'Orders', kind: 'absolute', value: (r) => r.orders, fmt: (v) => num(v) },
  { label: 'Produced quantity', kind: 'absolute', value: (r) => r.produced, fmt: (v) => num(v) },
  { label: 'Workloss %', kind: 'normalized', value: (r) => r.measures.rate, fmt: (v) => pct(v), better: 'low' },
  { label: 'Unexplained %', kind: 'normalized', value: (r) => r.measures.unexplainedRate, fmt: (v) => pct(v), better: 'low' },
  { label: 'Net Workloss per 1,000 produced', kind: 'normalized', value: (r) => r.netPer1000, fmt: (v) => money(v, { decimals: 2 }), better: 'low' },
  { label: 'Net Workloss per order', kind: 'normalized', value: (r) => r.netPerOrder, fmt: (v) => money(v, { decimals: 2 }), better: 'low' },
  { label: 'Affected quantity share', kind: 'normalized', value: (r) => r.affectedShare, fmt: (v) => pct(v), better: 'low' },
];

function MetricTable({ data, kind }: { data: CompareResult[]; kind: Row['kind'] }) {
  return (
    <table className="w-full text-xs">
      <thead className="text-2xs text-ink-3">
        <tr>
          <th className="px-2.5 py-1.5 text-left font-medium">{kind === 'absolute' ? 'Absolute impact' : 'Normalized performance'}</th>
          {data.map((r, i) => <th key={r.label} className="px-2.5 py-1.5 text-right font-medium"><span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />{r.label}</span></th>)}
        </tr>
      </thead>
      <tbody>
        {ROWS.filter((x) => x.kind === kind).map((row) => {
          const vals = data.map(row.value);
          const known = vals.filter((v): v is number => v !== null);
          const best = row.better === 'low' && known.length > 1 ? Math.min(...known) : null;
          const max = Math.max(...known.map(Math.abs), 0) || 1;
          return (
            <tr key={row.label} className="border-t border-line">
              <td className="px-2.5 py-1.5 text-ink-2">{row.label}</td>
              {vals.map((v, i) => (
                <td key={i} className="px-2.5 py-1.5 text-right">
                  <span className={cn('tabular', best !== null && v === best && 'font-semibold text-good-ink')}>{row.fmt(v)}</span>
                  {/* Same scale for every item of the row. */}
                  <span className="mt-0.5 ml-auto block h-1 rounded-sm bg-surface-2" style={{ width: '100%' }}>
                    <span className="block h-1 rounded-sm" style={{ width: `${v === null ? 0 : (Math.abs(v) / max) * 100}%`, background: COLORS[i % COLORS.length], opacity: 0.8 }} />
                  </span>
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function ComparisonView({ title, items, onBack }: { title: string; items: CompareItem[]; onBack: () => void }) {
  const cfg = useSettings().data?.calcConfig;
  const q = useQuery({ enabled: Boolean(cfg) && items.length > 0, queryKey: ['program-compare', items, cfg], queryFn: async () => compareItems(await getDb(), cfg!, items) });
  const data = q.data ?? [];
  // Weekly Workloss % aligned by week number from each item's start, on one shared scale.
  const maxIndex = Math.max(0, ...data.flatMap((r) => r.weekly.map((w) => w.index)));
  const series = Array.from({ length: maxIndex + 1 }, (_, i) => {
    const point: Record<string, number | null | string> = { week: `Week ${i + 1}` };
    data.forEach((r) => { point[r.label] = r.weekly.find((w) => w.index === i)?.rate ?? null; });
    return point;
  });
  return (
    <div className="space-y-(--gap)">
      <div>
        <Button size="sm" variant="ghost" onClick={onBack}><ArrowLeft size={13} /> Back</Button>
        <h2 className="mt-1 text-xl font-medium text-ink">{title}</h2>
        <p className="text-2xs text-ink-3">{items.map((i) => `${i.label}: ${date(i.filter.from)} – ${date(i.filter.to)}`).join(' · ')}</p>
      </div>
      {!q.data ? <Skeleton className="h-80" /> : (
        <>
          <div className="grid gap-(--gap) xl:grid-cols-2">
            <Card><CardHeader title="Absolute impact" description="Money and volume. A larger program loses more dollars even at the same performance." /><div className="overflow-x-auto p-4"><MetricTable data={data} kind="absolute" /></div></Card>
            <Card><CardHeader title="Normalized performance" description="Per dollar of production, per 1,000 units and per order: comparable across volumes. Best value in green." /><div className="overflow-x-auto p-4"><MetricTable data={data} kind="normalized" /></div></Card>
          </div>
          <Card>
            <CardHeader title="Workloss % by week" description="Weeks counted from the start of each item’s period: items of one period share calendar weeks, different periods line up from their start. One scale for every line." />
            <div className="p-4">
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
                  <CartesianGrid vertical={false} stroke={gridStroke} />
                  <XAxis dataKey="week" tick={axisTick} tickLine={false} axisLine={false} minTickGap={16} />
                  <YAxis tick={axisTick} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => pct(v, 1)} />
                  <Tooltip formatter={(v) => pct(typeof v === 'number' ? v : null)} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {data.map((r, i) => <Line key={r.label} dataKey={r.label} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={{ r: 2 }} connectNulls isAnimationActive={false} />)}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
