import { useMemo, useState } from 'react';
import { cn } from '@/utils/cn';
import { fromISO, shiftISO } from '@/utils/dates';
import { money, pct, shortDate } from '@/utils/format';

export interface HeatDay {
  date: string;
  rate: number | null;
  net: number | null;
  /** Target in effect that day; overrides the single `target` when present. */
  target?: number | null;
}

const STEPS = ['var(--seq-1)', 'var(--seq-2)', 'var(--seq-3)', 'var(--seq-4)', 'var(--seq-5)', 'var(--seq-6)'];

/**
 * Daily Workloss Rate as a one-row heat strip, one cell per day. Sequential single-hue ramp:
 * stronger = higher loss rate. Thresholds are multiples of the target when one exists.
 */
export function CalendarHeat({ days, target }: { days: HeatDay[]; target: number | null }) {
  const [hover, setHover] = useState<HeatDay | null>(null);

  const thresholds = useMemo(() => {
    const rates = days.map((d) => d.rate).filter((r): r is number => r !== null && r > 0).sort((a, b) => a - b);
    const ref = target ?? rates[Math.floor(rates.length * 0.6)] ?? 0.02;
    return [0.25, 0.5, 0.75, 1, 1.5].map((k) => k * ref);
  }, [days, target]);

  const color = (r: number | null) => {
    if (r === null) return 'transparent';
    if (r <= 0) return 'var(--seq-0)';
    const i = thresholds.findIndex((t) => r <= t);
    return STEPS[i === -1 ? STEPS.length - 1 : i];
  };

  const first = days[0]?.date;
  const last = days[days.length - 1]?.date;
  const dayTarget = (d: HeatDay) => (d.target !== undefined ? d.target : target);
  const above = days.some((d) => dayTarget(d) !== null) ? days.filter((d) => d.rate !== null && dayTarget(d) !== null && d.rate > dayTarget(d)!).length : null;

  return (
    <div>
      <div className="flex h-9 gap-[2px]" role="img" aria-label="Daily Workloss Rate, one cell per day" onMouseLeave={() => setHover(null)}>
        {days.map((d) => (
          <div
            key={d.date}
            onMouseEnter={() => setHover(d)}
            className={cn(
              'min-w-[3px] flex-1 rounded-[3px] transition-[outline-color]',
              d.rate === null && 'border border-dashed border-line-strong',
              hover?.date === d.date ? 'outline outline-1 outline-offset-1 outline-ink' : 'outline-transparent',
            )}
            style={{ background: color(d.rate) }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-2xs text-ink-3 tabular">
        <span>{first ? shortDate(first) : ''}</span>
        <span>{last ? shortDate(last) : ''}</span>
      </div>
      <div className="mt-1.5 flex h-4 items-center gap-3 text-2xs text-ink-3">
        {hover ? (
          <span className="text-ink-2 tabular">
            {fromISO(hover.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}:{' '}
            {hover.rate === null ? 'no production' : `${pct(hover.rate)} rate, ${money(hover.net)} Net Workloss`}
          </span>
        ) : (
          <>
            <span>Lower rate</span>
            <span className="flex gap-[3px]">
              {['var(--seq-0)', ...STEPS].map((c) => (
                <span key={c} className="h-2.5 w-2.5 rounded-[2px]" style={{ background: c }} />
              ))}
            </span>
            <span>Higher rate</span>
            <span className="ml-1 flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[2px] border border-dashed border-line-strong" /> No production
            </span>
            {above !== null ? <span className="ml-auto">{above} days above target</span> : null}
          </>
        )}
      </div>
    </div>
  );
}

export function lastNDays<T extends { date: string }>(days: T[], n: number): T[] {
  if (days.length <= n) return days;
  const last = days[days.length - 1]?.date;
  if (!last) return days;
  const from = shiftISO(last, -(n - 1));
  return days.filter((d) => d.date >= from);
}
