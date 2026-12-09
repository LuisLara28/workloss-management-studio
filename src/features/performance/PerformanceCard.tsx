import { BarChart3, CalendarDays, Table2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Card, CardHeader } from '@/components/ui/card';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { useFilters } from '@/features/filters/filters-context';
import { EXCESS_COST_FORMULA_VALIDATED, type RateEvaluation } from '@/services/targets.service';
import type { GlobalFilters } from '@/types/filters';
import { cn } from '@/utils/cn';
import { date, num, pct } from '@/utils/format';
import { PerformanceCalendar } from './calendar';
import { ChartLegend, PerformanceChart } from './chart';
import { useDailyDetails } from './daily-details';
import { acct } from './format';
import { PerformanceTable } from './table';
import { usePerformance } from './use-performance';

type Mode = 'chart' | 'table' | 'calendar';
const MODE_KEY = 'wms.perf.mode';

const gapText = (ev: RateEvaluation) => (ev.gapPp === null ? '—' : `${ev.gapPp >= 0 ? '+' : '−'}${Math.abs(ev.gapPp).toFixed(2)} pp`);

function Stat({ label, value, sub, ev }: { label: string; value: ReactNode; sub?: ReactNode; ev?: RateEvaluation }) {
  return (
    <div className="min-w-0 px-3 py-2.5">
      <p className="truncate text-2xs text-ink-3">{label}</p>
      <p className={cn('mt-0.5 text-[17px] font-semibold tracking-tight tabular', ev?.status === 'above_target' && 'text-bad-ink', ev?.status === 'on_target' && 'text-good-ink')}>{value}</p>
      {sub ? <p className="truncate text-2xs text-ink-3">{sub}</p> : null}
    </div>
  );
}

/**
 * 28-Day Workloss Performance (any selected period): the Cognos 28-day summary as a chart, a table and a calendar,
 * evaluated against the targets in effect on each day.
 */
export function PerformanceCard({ filters, className }: { filters: GlobalFilters; className?: string }) {
  const q = usePerformance(filters);
  const { setRange } = useFilters();
  const openDay = useDailyDetails();
  const [mode, setModeState] = useState<Mode>(() => {
    const m = typeof localStorage !== 'undefined' ? localStorage.getItem(MODE_KEY) : null;
    return m === 'table' || m === 'calendar' ? m : 'chart';
  });
  const [rateAs, setRateAs] = useState<'line' | 'dots'>('line');
  const setMode = (m: Mode) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* mode still applies */
    }
  };
  const d = q.data;
  const days = d?.rows.length ?? 0;
  const title = days === 28 ? '28-Day Workloss Performance' : `Workloss Performance, ${days} days`;

  return (
    <Card className={cn('col-span-12', className)}>
      <CardHeader
        title={title}
        description={
          d
            ? `${date(d.from, 'MMM d')} – ${date(d.to, 'MMM d, yyyy')}: ${num(d.summary.productionDays)} production days, ${num(d.summary.noProductionDays)} without production${d.summary.incompleteDays ? `, ${num(d.summary.incompleteDays)} incomplete` : ''}${d.summary.pendingDays ? `, ${num(d.summary.pendingDays)} pending refresh` : ''}`
            : 'Loading…'
        }
        actions={
          <Segmented
            label="Performance view"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'chart', label: 'Chart', icon: BarChart3 },
              { value: 'table', label: 'Table', icon: Table2 },
              { value: 'calendar', label: 'Calendar', icon: CalendarDays },
            ]}
          />
        }
      />
      {!d ? (
        <div className="space-y-2 p-4">
          <Skeleton className="h-14" />
          <Skeleton className="h-64" />
        </div>
      ) : (
        <div className={cn('transition-opacity', q.isFetching && 'opacity-80')}>
          <div className="mx-4 mt-3 grid grid-cols-2 divide-line rounded-lg border border-line sm:grid-cols-3 lg:grid-cols-6 lg:divide-x">
            <Stat label="Net Workloss $" value={acct(d.summary.net)} sub={`${acct(d.summary.allocCost)} allocated cost`} />
            <Stat
              label="Net Work Cost %"
              value={pct(d.summary.rate)}
              ev={d.summary.evaluation}
              sub={d.summary.target === null ? 'No target in effect' : `${gapText(d.summary.evaluation)} vs ≤ ${pct(d.summary.target)}`}
            />
            <Stat
              label="Target achievement"
              value={d.stats.achievementRate === null ? '—' : pct(d.stats.achievementRate, 0)}
              sub={`${num(d.stats.daysOnTarget)} of ${num(d.stats.evaluatedDays)} days on target`}
            />
            <Stat
              label="Days above target"
              value={num(d.stats.daysAboveTarget)}
              sub={d.stats.currentAboveStreak ? `${num(d.stats.currentAboveStreak)} in a row to date` : `Longest run ${num(d.stats.longestAboveStreak)}`}
            />
            <Stat label="Unexplained cost" value={acct(d.summary.unexplained)} />
            <Stat label="Unexplained %" value={pct(d.summary.unexplainedRate)} sub="of base" />
          </div>
          <div className="px-4 pt-3 pb-4">
            {mode === 'chart' ? (
              <>
                <div className="mb-1 flex flex-wrap items-center gap-3">
                  <ChartLegend rateAs={rateAs} />
                  <span className="flex-1" />
                  <Segmented
                    label="Workloss % as"
                    value={rateAs}
                    onChange={setRateAs}
                    options={[
                      { value: 'line', label: 'Line' },
                      { value: 'dots', label: 'Dots' },
                    ]}
                  />
                </div>
                <PerformanceChart data={d} rateAs={rateAs} onDay={openDay} />
              </>
            ) : mode === 'table' ? (
              <PerformanceTable data={d} onDay={openDay} />
            ) : (
              <PerformanceCalendar data={d} onDay={openDay} onRange={setRange} />
            )}
            <p className="mt-2 text-2xs text-ink-3">
              {d.segments.length > 1
                ? `Target changes inside the period: ${d.segments.map((s) => `≤ ${pct(s.targetRate)} from ${date(s.from, 'MMM d')}`).join(', ')}. `
                : ''}
              Days without production or valid data are not counted as on target.
              {EXCESS_COST_FORMULA_VALIDATED ? '' : ' Estimated excess Workloss cost is not shown: no financial formula has been validated yet.'}
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}
