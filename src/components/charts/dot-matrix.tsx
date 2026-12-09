import { useMemo, useState } from 'react';
import { cn } from '@/utils/cn';
import { shortDate } from '@/utils/format';

export interface DotDay {
  date: string;
  net: number | null;
  rate: number | null;
  target: number | null;
}

const NICE = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000];

/**
 * Daily Net Workloss as columns of dots (one dot = a fixed dollar amount). Days above their target are drawn in
 * the above-target colour of the style, the latest day is marked, and days without production stay as an empty column.
 */
export function DotMatrix({ days, rows = 12, money, pct }: { days: DotDay[]; rows?: number; money: (n: number) => string; pct: (n: number | null) => string }) {
  const [hover, setHover] = useState<DotDay | null>(null);
  const max = Math.max(0, ...days.map((d) => d.net ?? 0));
  const unit = useMemo(() => NICE.find((u) => max / u <= rows) ?? Math.ceil(max / rows), [max, rows]);
  const latest = [...days].reverse().find((d) => d.net !== null)?.date ?? null;
  // Long periods (60, 90 days) must fit the tile: columns get narrower and dots become short bars.
  const dense = days.length > 40;

  return (
    <div>
      <div className={cn('flex h-[132px] items-end', dense ? 'gap-px' : 'gap-[3px]')} role="img" aria-label={`Daily Net Workloss, one dot per ${money(unit)}`} onMouseLeave={() => setHover(null)}>
        {days.map((d) => {
          const n = d.net === null || d.net <= 0 ? 0 : Math.max(1, Math.round(d.net / unit));
          const above = d.rate !== null && d.rate >= 0 && d.target !== null && d.rate > d.target;
          return (
            <div
              key={d.date}
              onMouseEnter={() => setHover(d)}
              className={cn('relative flex min-w-0 flex-1 flex-col-reverse items-center gap-[3px]', !dense && 'min-w-[6px]', hover?.date === d.date && 'rounded-sm bg-surface-3')}
              tabIndex={0}
              onFocus={() => setHover(d)}
              onBlur={() => setHover(null)}
              aria-label={`${shortDate(d.date)}: ${d.net===null?'no production':money(d.net)}`}
            >
              {d.net !== null && d.net < 0 ? <span title={`${money(d.net)} credit`} className="h-[6px] w-full max-w-[8px] rounded-sm border border-[var(--series-neutral-strong)]"/> : null}
              {d.net === null ? <span className={cn('h-[5px] rounded-full border border-dashed border-line-strong', dense ? 'w-full max-w-[5px]' : 'w-[5px]')} /> : null}
              {Array.from({ length: Math.min(rows, n) }, (_, i) => (
                <span key={i} className={cn('h-[6px]', dense ? 'w-full max-w-[6px] rounded-[1.5px]' : 'w-[6px] rounded-full', above ? 'bg-[var(--chart-over)]' : 'dot-ok')} />
              ))}
              {d.date === latest ? <span className="absolute -top-1 bottom-0 left-1/2 w-px -translate-x-1/2 bg-accent-strong" aria-hidden /> : null}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-2xs text-ink-3 tabular">
        <span>{days[0] ? shortDate(days[0].date) : ''}</span>
        {latest ? <span className="label-meta text-accent-strong">Latest {shortDate(latest)}</span> : null}
      </div>
      <p className="mt-1 h-4 text-2xs text-ink-3 tabular">
        {hover
          ? hover.net === null
            ? `${shortDate(hover.date)}: no production`
            : `${shortDate(hover.date)}: ${money(hover.net)} Net Workloss, ${pct(hover.rate)} (target ${hover.target === null ? 'none' : `≤ ${pct(hover.target)}`})`
          : `One dot = ${money(unit)}. Highlighted columns exceed target. Outlined mark = negative amount (see value).`}
      </p>
    </div>
  );
}
