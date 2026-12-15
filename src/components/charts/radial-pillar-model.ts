/** Shared, independent arcs. Scale expands rather than clipping an above-100% value or target. */
export interface RadialPillar {
  label: string;
  value: number | null;
  target: number | null;
  color: string;
  reason?: string;
}
export function radialScale(items: readonly RadialPillar[]): number {
  const values = items.flatMap(i => [i.value, i.target]).filter((v): v is number => v !== null && Number.isFinite(v) && v >= 0);
  const max = Math.max(1, ...values);
  return max === 1 ? 1 : Math.ceil(max * 10) / 10;
}
export function arcFraction(value: number | null, max: number): number | null {
  return value === null || !Number.isFinite(value) || value < 0 || !Number.isFinite(max) || max <= 0 ? null : value / max;
}
