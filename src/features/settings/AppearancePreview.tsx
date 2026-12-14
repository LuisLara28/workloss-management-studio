import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Segmented } from '@/components/ui/segmented';
import { GlobalBar } from '@/components/charts/global-bar';
import { Sparkline } from '@/components/charts/sparkline';
import { KpiTile } from '@/features/overview/kpis';
import { useAppearance } from '@/features/appearance/appearance';
import { useElementWidth } from '@/hooks/use-element-width';

/**
 * Live preview of Settings > Appearance, built from the same components and tokens as the app (KpiTile, Card, Badge,
 * Button, GlobalBar, Sparkline), so every change shows here exactly as on the pages. Illustrative values only:
 * no plant data, and the reference is a sample, not a real target.
 */
const BARS = [42, 61, 38, 74, 55, 83, 47].map((v, i) => ({ d: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i]!, v, rate: [2.1, 2.6, 1.9, 3.2, 2.4, 3.6, 2.2][i]! }));
const REF = 2.8;
const SPARK = [3.1, 2.9, 3.3, 2.7, 2.6, 2.8, 2.4, 2.3, 2.5, 2.1];

function MiniChart() {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const { appearance: a } = useAppearance();
  const curve = a.lineStyle === 'straight' ? 'linear' : a.lineStyle === 'step' ? 'stepAfter' : 'monotone';
  return (
    <div ref={ref} className="min-w-0" role="img" aria-label="Sample bar and trend chart in the current chart style">
      {width > 0 ? (
        <ComposedChart width={width} height={132} data={BARS} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 5" />
          <XAxis dataKey="d" tick={{ fill: 'var(--ink-3)', fontSize: 10 }} tickLine={false} axisLine={false} height={16} />
          <YAxis yAxisId="a" hide domain={[0, 100]} />
          <YAxis yAxisId="r" hide orientation="right" domain={[0, 4.5]} />
          <ReferenceLine yAxisId="r" y={REF} stroke="var(--target)" strokeDasharray="5 4" strokeWidth={1.5} />
          <Bar yAxisId="a" dataKey="v" shape={<GlobalBar />} maxBarSize={20} isAnimationActive={false}>
            {BARS.map((b) => <Cell key={b.d} fill={b.rate > REF ? 'var(--chart-over)' : 'var(--series-1)'} />)}
          </Bar>
          <Line yAxisId="r" dataKey="rate" type={curve} stroke="var(--chart-line)" strokeWidth={2.25} dot={{ r: 2.5, fill: 'var(--chart-line)', stroke: 'var(--surface)', strokeWidth: 1.2 }} isAnimationActive={false} />
        </ComposedChart>
      ) : <div style={{ height: 132 }} />}
    </div>
  );
}

export function AppearancePreview() {
  return (
    <div className="space-y-2.5" aria-label="Live preview">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium">Live preview</p>
        <span className="text-2xs text-ink-3">Sample values</span>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <KpiTile label="Net Workloss" value={<span className="text-xl font-semibold tabular">$48.2k</span>}>
          <Sparkline values={SPARK} width={120} height={24} label="Sample trend, 3.1 to 2.1" />
        </KpiTile>
        <KpiTile label="Over target days" tone="bad" value={<span className="text-xl font-semibold tabular">2</span>}>
          <span className="text-2xs text-ink-3">of 7 days</span>
        </KpiTile>
      </div>
      <Card className="p-3">
        <div className="mb-1 flex items-center justify-between gap-2">
          <p className="text-xs font-medium">Daily loss and rate</p>
          <Badge tone="bad">2 over target</Badge>
        </div>
        <MiniChart />
      </Card>
      <Card className="space-y-2.5 p-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-ink-2">Countermeasures done</span>
          <span className="tabular text-ink">7 of 10</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={70} aria-valuemin={0} aria-valuemax={100} aria-label="Sample progress">
          <div className="h-full w-[70%] rounded-full bg-accent" />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="good">✓ On target</Badge>
          <Badge tone="warn">△ Watch</Badge>
          <Badge tone="neutral">No data</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="primary">Apply</Button>
          <Button size="sm">Export</Button>
          <Segmented label="Sample filter" value="28d" onChange={() => undefined} options={[{ value: '7d', label: '7 days' }, { value: '28d', label: 'Rolling 28' }]} />
        </div>
      </Card>
    </div>
  );
}
