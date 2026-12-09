/**
 * Color and axis scales shared by every chart. Pure functions (no React) so they are unit tested.
 */

/** Display bins of a rate against its target (multiples of the target). Bins only color cells; no figure uses them. */
export const DIVERGING_BINS = [0.5, 0.75, 1, 1.25, 1.5] as const;

export const DIVERGING_FILLS = [
  'var(--div-cool-3)',
  'var(--div-cool-2)',
  'var(--div-cool-1)',
  'var(--div-warm-1)',
  'var(--div-warm-2)',
  'var(--div-warm-3)',
] as const;

export interface CellPaint {
  fill: string;
  /** Text color for a label inside the cell. */
  ink: string;
}

const STRONG = new Set([0, DIVERGING_FILLS.length - 1]);
const paint = (i: number): CellPaint => ({ fill: DIVERGING_FILLS[i]!, ink: STRONG.has(i) ? 'var(--div-on-strong)' : 'var(--ink)' });
export const NEUTRAL_PAINT: CellPaint = { fill: 'var(--div-mid)', ink: 'var(--ink-2)' };

/**
 * Blue at or below the target (deeper blue = further below), red above it (deeper red = further above).
 * A negative rate (a gain) is never "on target" (see targets.service), so it gets the neutral gray.
 * Without a target there is nothing to diverge from: neutral gray as well.
 */
export function rateVsTargetPaint(rate: number | null, target: number | null): CellPaint | null {
  if (rate === null) return null;
  if (rate < 0 || target === null || target <= 0) return NEUTRAL_PAINT;
  const ratio = rate / target;
  const i = DIVERGING_BINS.findIndex((k) => ratio <= k);
  return paint(i === -1 ? DIVERGING_FILLS.length - 1 : i);
}

/**
 * Amounts without a target (Net Workloss $): red arm by share of the largest loss in view, blue for a gain.
 * Zero is neutral.
 */
export function amountPaint(value: number | null, maxPositive: number): CellPaint | null {
  if (value === null) return null;
  if (value < 0) return paint(1);
  if (value === 0 || maxPositive <= 0) return NEUTRAL_PAINT;
  const share = value / maxPositive;
  return paint(share <= 1 / 3 ? 3 : share <= 2 / 3 ? 4 : 5);
}

export const DIVERGING_LEGEND = [
  { fill: DIVERGING_FILLS[0], label: '≤ 50 %' },
  { fill: DIVERGING_FILLS[1], label: '≤ 75 %' },
  { fill: DIVERGING_FILLS[2], label: '≤ 100 %' },
  { fill: DIVERGING_FILLS[3], label: '≤ 125 %' },
  { fill: DIVERGING_FILLS[4], label: '≤ 150 %' },
  { fill: DIVERGING_FILLS[5], label: '> 150 %' },
] as const;

// Axes ---------------------------------------------------------------------------------------------

/** Smallest round step (1, 1.5, 2, 2.5, 3, 4, 5, 6 or 8 × 10^k) that is at least `x`. */
export function niceCeil(x: number): number {
  if (!(x > 0) || !Number.isFinite(x)) return 1;
  const p = 10 ** Math.floor(Math.log10(x));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= x * (1 - 1e-9)) return m * p;
  return 10 * p;
}

export interface AxisScale {
  domain: [number, number];
  ticks: number[];
}

function finite(values: readonly (number | null | undefined)[]): number[] {
  return values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
}

/**
 * One axis that always contains every value (nothing drawn outside the plot) with round ticks and zero included.
 */
export function axisScale(values: readonly (number | null | undefined)[], steps = 4): AxisScale {
  const v = finite(values);
  const max = Math.max(0, ...v);
  const min = Math.min(0, ...v);
  const step = niceCeil(Math.max(max, -min, 1e-9) / steps);
  const top = Math.max(1, Math.ceil(max / step));
  const bottom = Math.ceil(-min / step);
  return scaleFrom(step, top, bottom);
}

/**
 * Two axes (left and right) that share their gridlines and their zero line: both get the same number of steps
 * above and below zero, so a bar at $0 and a line at 0 % sit on the same line.
 * `maxRightBottom` caps how many steps below zero a right-axis value can claim (left-axis values always fit): an
 * outlier such as a −8 % day would otherwise push every bar into the top half. Right values below the cap are drawn
 * on the bottom edge by the caller, marked as cut, with their value.
 */
export function alignedAxes(
  left: readonly (number | null | undefined)[],
  right: readonly (number | null | undefined)[],
  steps = 4,
  maxRightBottom = Number.POSITIVE_INFINITY,
): { left: AxisScale; right: AxisScale } {
  const l = finite(left);
  const r = finite(right);
  const lMax = Math.max(0, ...l);
  const rMax = Math.max(0, ...r);
  const lMin = Math.min(0, ...l);
  const rMin = Math.min(0, ...r);
  const top = steps;
  const lStep = niceCeil(Math.max(lMax, -lMin, 1e-9) / top);
  const rStep = niceCeil(Math.max(rMax, -rMin, 1e-9) / top);
  const bottom = Math.max(Math.ceil(-lMin / lStep), Math.min(Math.ceil(-rMin / rStep), maxRightBottom));
  return { left: scaleFrom(lStep, top, bottom), right: scaleFrom(rStep, top, bottom) };
}

function scaleFrom(step: number, top: number, bottom: number): AxisScale {
  const ticks: number[] = [];
  for (let i = -bottom; i <= top; i++) ticks.push(Math.round(i * step * 1e9) / 1e9);
  return { domain: [ticks[0]!, ticks.at(-1)!], ticks };
}
