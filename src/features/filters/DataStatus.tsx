import { useBounds, useSettings } from '@/app/queries';
import { useFilters } from '@/features/filters/filters-context';
import { cn } from '@/utils/cn';
import { daysBetweenInclusive, todayISO } from '@/utils/dates';
import { date, num } from '@/utils/format';

/**
 * The four dates people confuse in a Workloss review, side by side:
 * today, the latest production date in the data, when the data was last refreshed, and the period on screen.
 */
export function useDataStatus() {
  const bounds = useBounds();
  const settings = useSettings();
  const { filters } = useFilters();
  const b = bounds.data;
  const today = todayISO();
  const refresh = b?.lastRefresh ?? (b?.demoOrders ? (settings.data?.demoMeta?.generatedAt ?? null) : null);
  return {
    today,
    latestProduction: b?.lastDate ?? null,
    newestProduction: b?.newestDate ?? null,
    lagDays: settings.data?.calcConfig.dataLagDays ?? 0,
    latestCosted: b?.lastCostedDate ?? null,
    lastRefresh: refresh,
    lastReportDate: b?.lastReportDate ?? null,
    demoOnly: Boolean(b && b.orders > 0 && b.orders === b.demoOrders),
    period: filters ? { from: filters.from, to: filters.to, days: daysBetweenInclusive(filters.from, filters.to) } : null,
  };
}

const stamp = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');

export function DataStatusList({ className }: { className?: string }) {
  const s = useDataStatus();
  const lag = s.latestProduction ? daysBetweenInclusive(s.latestProduction, s.today) - 1 : null;
  const items: [string, string, string | null][] = [
    ['Current date', date(s.today, 'EEE, MMM d, yyyy'), null],
    [
      s.lagDays > 0 ? 'Latest complete production date' : 'Latest production date',
      s.latestProduction ? date(s.latestProduction, 'MMM d, yyyy') : 'No data',
      [
        lag !== null && lag > 0 ? `${num(lag)} ${lag === 1 ? 'day' : 'days'} before today` : null,
        s.newestProduction && s.latestProduction && s.newestProduction > s.latestProduction
          ? `${date(s.newestProduction, 'MMM d')} still arriving, not counted`
          : null,
      ]
        .filter(Boolean)
        .join('; ') || null,
    ],
    ['Last data refresh', stamp(s.lastRefresh), s.demoOnly ? 'Demo data generated' : s.lastReportDate ? `Cognos report of ${date(s.lastReportDate, 'MMM d')}` : null],
    ['Selected reporting period', s.period ? `${date(s.period.from, 'MMM d')} – ${date(s.period.to, 'MMM d, yyyy')}` : '—', s.period ? `${num(s.period.days)} calendar days` : null],
  ];
  return (
    <dl className={cn('space-y-2', className)}>
      {items.map(([label, value, hint]) => (
        <div key={label}>
          <dt className="text-2xs text-ink-3">{label}</dt>
          <dd className="text-xs font-medium text-ink tabular">{value}</dd>
          {hint ? <dd className="text-2xs text-ink-3">{hint}</dd> : null}
        </div>
      ))}
    </dl>
  );
}
