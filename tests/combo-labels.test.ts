import { describe, expect, it } from 'vitest';
import { labelWidth, planComboLabels, tickInterval, type ComboGeometry, type ComboLabelPoint } from '@/components/charts/combo-labels';

const geom = (width: number, leftDomain: [number, number] = [0, 100], rightDomain: [number, number] = [0, 0.05]): ComboGeometry => ({
  width,
  height: 238,
  margin: { top: 30, right: 8, left: 8, bottom: 8 },
  leftAxisWidth: 50,
  rightAxisWidth: 42,
  xAxisHeight: 34,
  leftDomain,
  rightDomain,
});

/** Rebuilds the label boxes the plan produced and checks that no two overlap. */
function boxes(points: ComboLabelPoint[], g: ComboGeometry) {
  const plan = planComboLabels(points, g);
  const plotLeft = g.margin.left + g.leftAxisWidth;
  const slot = (g.width - plotLeft - g.margin.right - g.rightAxisWidth) / points.length;
  const out: { x0: number; x1: number; y0: number; y1: number }[] = [];
  points.forEach((p, i) => {
    const x = plotLeft + slot * (i + 0.5);
    for (const [at, text] of [[plan.bar[i], p.barText], [plan.rate[i], p.rateText]] as const) {
      if (!at) continue;
      const w = labelWidth(text);
      out.push({ x0: x - w / 2, x1: x + w / 2, y0: at.cy - 8.5, y1: at.cy + 8.5 });
    }
  });
  return { plan, out };
}
const anyOverlap = (b: { x0: number; x1: number; y0: number; y1: number }[]) =>
  b.some((a, i) => b.some((c, j) => j > i && a.x0 < c.x1 && c.x0 < a.x1 && a.y0 < c.y1 && c.y0 < a.y1));

describe('combo chart value labels', () => {
  it('labels every bar and rate when the columns are wide, without overlaps, even when the point sits on the bar top', () => {
    // Rate 2.5% on a 0-5% axis and bar 50 on a 0-100 axis: the point is exactly at the bar top.
    const pts: ComboLabelPoint[] = [10, 50, 80, 30].map((v) => ({ bar: v, rate: v / 2000, barText: `$${v}k`, rateText: `${(v / 20).toFixed(2)}%` }));
    const { plan, out } = boxes(pts, geom(900));
    expect(plan.bar.every(Boolean)).toBe(true);
    expect(plan.rate.every(Boolean)).toBe(true);
    expect(anyOverlap(out)).toBe(false);
  });

  it('keeps the last point, the largest bar and above-target rates when 28 columns are narrow, and never overlaps', () => {
    const pts: ComboLabelPoint[] = Array.from({ length: 28 }, (_, i) => {
      const bar = 20 + ((i * 37) % 70);
      const rate = 0.01 + ((i * 13) % 30) / 1000;
      return { bar, rate, barText: `$${bar}.0k`, rateText: `${(rate * 100).toFixed(2)}%`, above: rate > 0.03 };
    });
    const { plan, out } = boxes(pts, geom(960));
    expect(anyOverlap(out)).toBe(false);
    expect(plan.rate[27]).not.toBeNull();
    expect(plan.bar[27]).not.toBeNull();
    const maxBar = pts.reduce((m, p, i) => (p.bar! > pts[m]!.bar! ? i : m), 0);
    expect(plan.bar[maxBar]).not.toBeNull();
    // Fewer labels than points: the tooltip carries the rest.
    expect(plan.rate.filter(Boolean).length).toBeLessThan(28);
  });

  it('puts the label of a short bar outside it and handles negative amounts', () => {
    const pts: ComboLabelPoint[] = [
      { bar: 2, rate: 0.01, barText: '$2k', rateText: '1.00%' },
      { bar: -40, rate: -0.01, barText: '−$40k', rateText: '−1.00%' },
    ];
    const g = geom(600, [-50, 100], [-0.02, 0.04]);
    const { plan, out } = boxes(pts, g);
    const plotTop = 30;
    const plotH = 238 - 30 - 8 - 34;
    const y = (v: number) => plotTop + ((100 - v) / 150) * plotH;
    expect(plan.bar[0]!.cy).toBeLessThan(y(2)); // above the short bar
    expect(plan.bar[1]!.cy).toBeGreaterThan(y(0)); // inside the negative bar, below the zero line
    expect(anyOverlap(out)).toBe(false);
  });

  it('thins category ticks only when they would collide', () => {
    expect(tickInterval(800, 6)).toBe(0);
    expect(tickInterval(800, 28, 46)).toBe(1);
    expect(tickInterval(400, 28, 46)).toBe(3);
  });
});
