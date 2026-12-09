/**
 * Fills shared by bar charts: the series colour fading toward the baseline. One id per series; repeating the
 * same <defs> in several charts of a page is harmless (identical content).
 */
export const BAR_FILL = 'url(#bar-fill-1)';

export function BarGradients() {
  return (
    <defs>
      <linearGradient id="bar-fill-1" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="var(--series-1)" stopOpacity={1} />
        <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0.82} />
      </linearGradient>
    </defs>
  );
}
