import { labelGeometry } from './value-label-geometry';

/**
 * A legible value label, independent of the mark colour: interface ink on the card surface, never a status colour
 * (an above-target value is shown by the colour of its bar). Coordinates come from Recharts; `cy` places the
 * label at a vertical centre chosen by planComboLabels.
 */
export function ValueLabel({ data, text, rate = false, cy }: { data: unknown; text: string; rate?: boolean; cy?: number }) {
  const g = labelGeometry(data, rate, text);
  if (!g) return null;
  const { cx, w } = g;
  const y = cy ?? g.cy;
  return (
    <g className="wms-value-label" pointerEvents="none">
      <rect x={cx - w / 2} y={y - 8} width={w} height={17} rx={6} fill="var(--surface)" stroke="var(--line-strong)" strokeWidth={1} />
      <text x={cx} y={y + 3.5} textAnchor="middle" fill="var(--ink)" fontSize={10.5} fontWeight={650}>
        {text}
      </text>
    </g>
  );
}
