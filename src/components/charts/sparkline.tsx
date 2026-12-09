import { cn } from '@/utils/cn';

/**
 * Small trend line without axes: one series, an optional dashed reference (the target in effect), a dot on the last
 * value. Gaps stay gaps (no line across days without a value). The title says what is drawn and the first and last
 * values, so the figure is never color- or shape-only.
 */
export function Sparkline({
  values,
  reference,
  width = 132,
  height = 28,
  label,
  format = (v) => String(v),
  className,
}: {
  values: (number | null)[];
  reference?: (number | null)[];
  width?: number;
  height?: number;
  label: string;
  format?: (v: number) => string;
  className?: string;
}) {
  const known = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (known.length < 2) return null;
  const refs = (reference ?? []).filter((v): v is number => v !== null && Number.isFinite(v));
  const all = [...known, ...refs];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (hi === lo) {
    hi += 1;
    lo -= 1;
  }
  const pad = 3;
  const x = (i: number) => pad + (i * (width - pad * 2)) / Math.max(1, values.length - 1);
  const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (height - pad * 2);
  const path = (list: (number | null)[], step = false) => {
    let d = '';
    let open = false;
    list.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) {
        open = false;
        return;
      }
      if (!open) d += `M${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      else if (step) d += `H${x(i).toFixed(1)}V${y(v).toFixed(1)}`;
      else d += `L${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      open = true;
    });
    return d;
  };
  let last = values.length - 1;
  while (last > 0 && (values[last] === null || !Number.isFinite(values[last]!))) last--;
  const first = known[0]!;
  const end = values[last]!;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cn('wms-sparkline overflow-visible', className)} role="img" aria-label={`${label}: from ${format(first)} to ${format(end)}`}>
      <title>{`${label}: from ${format(first)} to ${format(end)}`}</title>
      {reference ? <path d={path(reference, true)} fill="none" stroke="var(--target)" strokeWidth={1} strokeDasharray="3 3" /> : null}
      <path className="wms-spark-line" pathLength={1} d={path(values)} fill="none" stroke="var(--chart-line)" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(last)} cy={y(end)} r={2.75} fill="var(--chart-line)" stroke="var(--surface)" strokeWidth={1.25} />
    </svg>
  );
}
