import { describe, expect, it } from 'vitest';
import { alignedAxes, amountPaint, axisScale, DIVERGING_FILLS, NEUTRAL_PAINT, niceCeil, rateVsTargetPaint } from '@/components/charts/scales';

describe('diverging color against the target', () => {
  const t = 0.027;
  it('is blue at or below the target and red above, deeper further away', () => {
    expect(rateVsTargetPaint(0.01, t)?.fill).toBe(DIVERGING_FILLS[0]);
    expect(rateVsTargetPaint(0.02, t)?.fill).toBe(DIVERGING_FILLS[1]);
    expect(rateVsTargetPaint(0.027, t)?.fill).toBe(DIVERGING_FILLS[2]); // exactly on target is within
    expect(rateVsTargetPaint(0.0271, t)?.fill).toBe(DIVERGING_FILLS[3]);
    expect(rateVsTargetPaint(0.04, t)?.fill).toBe(DIVERGING_FILLS[4]);
    expect(rateVsTargetPaint(0.08, t)?.fill).toBe(DIVERGING_FILLS[5]);
  });
  it('never paints a negative day or a day without target as within', () => {
    expect(rateVsTargetPaint(-0.01, t)).toBe(NEUTRAL_PAINT);
    expect(rateVsTargetPaint(0.02, null)).toBe(NEUTRAL_PAINT);
    expect(rateVsTargetPaint(null, t)).toBeNull();
  });
  it('paints amounts by share of the largest loss, gains in blue', () => {
    expect(amountPaint(-50, 900)?.fill).toBe(DIVERGING_FILLS[1]);
    expect(amountPaint(100, 900)?.fill).toBe(DIVERGING_FILLS[3]);
    expect(amountPaint(900, 900)?.fill).toBe(DIVERGING_FILLS[5]);
  });
});

describe('axes', () => {
  it('rounds steps up to a readable value', () => {
    expect(niceCeil(4375)).toBe(5000);
    expect(niceCeil(0.0283)).toBeCloseTo(0.03);
    expect(niceCeil(0.0025)).toBeCloseTo(0.0025);
  });
  it('always contains every value', () => {
    const s = axisScale([0.112, -0.083, 0.03]);
    expect(s.domain[0]).toBeLessThanOrEqual(-0.083);
    expect(s.domain[1]).toBeGreaterThanOrEqual(0.112);
    expect(s.ticks).toContain(0);
  });
  it('caps how far below zero a right-axis outlier pushes the bars', () => {
    // A −8.5 % day (credits) next to bars that are never negative.
    const { left, right } = alignedAxes([12_000, 300], [0.06, -0.085, 0.027], 4, 2);
    expect(left.ticks.indexOf(0)).toBe(2); // two steps below zero, four above
    expect(right.ticks.indexOf(0)).toBe(2);
    expect(right.domain[0]).toBeGreaterThan(-0.085); // the day is drawn on the edge, marked as cut
    // Negative bars always fit.
    expect(alignedAxes([12_000, -11_000], [0.06], 4, 2).left.domain[0]).toBeLessThanOrEqual(-11_000);
  });

  it('handles all-negative data without allocating unbounded ticks', () => {
    const {left,right}=alignedAxes([-12000,-2000],[-0.085,-0.02]);
    expect(left.ticks.length).toBeLessThanOrEqual(10);
    expect(left.domain[0]).toBeLessThanOrEqual(-12000);
    expect(right.domain[0]).toBeLessThanOrEqual(-0.085);
  });
  it('shares the zero line and the gridlines of two axes', () => {
    const { left, right } = alignedAxes([17_500, -900, 12_000], [0.112, -0.074, 0.027]);
    expect(left.ticks.length).toBe(right.ticks.length);
    expect(left.ticks.indexOf(0)).toBe(right.ticks.indexOf(0));
    expect(left.domain[1]).toBeGreaterThanOrEqual(17_500);
    expect(right.domain[0]).toBeLessThanOrEqual(-0.074);
    expect(left.domain[0]).toBeLessThanOrEqual(-900);
  });
});
