/**
 * Value labels of a combo chart (amount bars on the left axis, a rate line on the right axis), placed so that no
 * two labels overlap. Pure functions: positions come from the same domains and margins the chart is drawn with.
 *
 * Bar label: inside the top of the bar when the bar is tall enough, otherwise just outside its end.
 * Rate label: above its point, else below it, else just above the bar label of the same column.
 * When the columns are narrow, labels are kept by priority (last point, largest bar, highest rate, points above
 * target, then the rest in order) and a label that would overlap one already placed is left out; the tooltip
 * still shows every value.
 */

export interface ComboLabelPoint {
  bar: number | null;
  rate: number | null;
  barText: string;
  rateText: string;
  /** Rate above its target (drawn as an above-target bar); such points are labelled first. */
  above?: boolean;
}

export interface ComboGeometry {
  /** Width and height of the drawing (the Recharts surface), in px. */
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
  leftAxisWidth: number;
  rightAxisWidth: number;
  xAxisHeight: number;
  leftDomain: readonly [number, number];
  rightDomain: readonly [number, number];
}

export interface PlacedLabel {
  /** Vertical centre of the label, in px from the top of the drawing. */
  cy: number;
}

export interface LabelPlan {
  bar: (PlacedLabel | null)[];
  rate: (PlacedLabel | null)[];
}

const LABEL_H = 17;
const GAP = 3;

export function labelWidth(text: string): number {
  return Math.max(26, text.length * 6.2 + 10);
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 + GAP && b.x0 < a.x1 + GAP && a.y0 < b.y1 + GAP && b.y0 < a.y1 + GAP;

function scaleY(domain: readonly [number, number], top: number, height: number) {
  const [d0, d1] = domain;
  const span = d1 - d0 || 1;
  return (v: number) => top + ((d1 - v) / span) * height;
}

export function planComboLabels(points: readonly ComboLabelPoint[], g: ComboGeometry): LabelPlan {
  const n = points.length;
  const plan: LabelPlan = { bar: points.map(() => null), rate: points.map(() => null) };
  const plotLeft = g.margin.left + g.leftAxisWidth;
  const plotWidth = g.width - plotLeft - g.margin.right - g.rightAxisWidth;
  const plotTop = g.margin.top;
  const plotHeight = g.height - g.margin.top - g.margin.bottom - g.xAxisHeight;
  if (!n || plotWidth <= 0 || plotHeight <= 0) return plan;
  const slot = plotWidth / n;
  const yBar = scaleY(g.leftDomain, plotTop, plotHeight);
  const yRate = scaleY(g.rightDomain, plotTop, plotHeight);
  const y0 = yBar(0);
  const plotBottom = plotTop + plotHeight;
  const minCy = LABEL_H / 2 + 1;

  const xOf = (i: number) => plotLeft + slot * (i + 0.5);
  const box = (i: number, cy: number, text: string): Box => {
    const w = labelWidth(text);
    return { x0: xOf(i) - w / 2, x1: xOf(i) + w / 2, y0: cy - LABEL_H / 2, y1: cy + LABEL_H / 2 };
  };
  const placed: Box[] = [];
  const fits = (b: Box) => !placed.some((p) => overlaps(p, b));

  /** Candidate centres of the bar label, best first. */
  const barSpots = (v: number): number[] => {
    const end = yBar(v);
    const tall = Math.abs(end - y0) >= LABEL_H + 6;
    if (v >= 0) return tall ? [end + LABEL_H / 2 + 3] : [end - LABEL_H / 2 - 3];
    return tall ? [y0 + LABEL_H / 2 + 3] : [end + LABEL_H / 2 + 3];
  };
  const rateSpots = (i: number, v: number): number[] => {
    const y = yRate(v);
    const spots = [y - 14, y + 16];
    const bar = plan.bar[i];
    if (bar) spots.push(Math.min(y - 14, bar.cy - LABEL_H - GAP));
    return spots.filter((cy) => cy >= minCy && cy + LABEL_H / 2 <= plotBottom + 2);
  };

  const order = priority(points);
  for (const { i, kind } of order) {
    const p = points[i]!;
    if (kind === 'bar') {
      if (p.bar === null || !p.barText) continue;
      const cy = barSpots(p.bar).find((c) => c >= minCy && fits(box(i, c, p.barText)));
      if (cy !== undefined) {
        plan.bar[i] = { cy };
        placed.push(box(i, cy, p.barText));
      }
    } else {
      if (p.rate === null || !p.rateText) continue;
      const cy = rateSpots(i, p.rate).find((c) => fits(box(i, c, p.rateText)));
      if (cy !== undefined) {
        plan.rate[i] = { cy };
        placed.push(box(i, cy, p.rateText));
      }
    }
  }
  return plan;
}

/** Label order: for each column the bar label is placed before its rate label so the rate can avoid it. */
function priority(points: readonly ComboLabelPoint[]): { i: number; kind: 'bar' | 'rate' }[] {
  const n = points.length;
  const idx = points.map((_, i) => i);
  const first: number[] = [];
  const push = (i: number | undefined) => {
    if (i !== undefined && i >= 0 && !first.includes(i)) first.push(i);
  };
  push(n - 1);
  push(maxBy(idx, (i) => points[i]!.bar));
  push(maxBy(idx, (i) => points[i]!.rate));
  idx
    .filter((i) => points[i]!.above)
    .sort((a, b) => (points[b]!.rate ?? 0) - (points[a]!.rate ?? 0))
    .forEach(push);
  idx.forEach(push);
  return first.flatMap((i) => [
    { i, kind: 'bar' as const },
    { i, kind: 'rate' as const },
  ]);
}

function maxBy(idx: number[], f: (i: number) => number | null): number | undefined {
  let best: number | undefined;
  let bestV = -Infinity;
  for (const i of idx) {
    const v = f(i);
    if (v !== null && v > bestV) {
      bestV = v;
      best = i;
    }
  }
  return best;
}

/** Every k-th category label so ticks never collide: k = 1 when a column has room for its label. */
export function tickInterval(plotWidth: number, n: number, labelPx = 44): number {
  if (n <= 1 || plotWidth <= 0) return 0;
  const slot = plotWidth / n;
  return slot >= labelPx ? 0 : Math.ceil(labelPx / slot) - 1;
}
