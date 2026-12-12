import type { ReactNode } from 'react';

export interface TooltipRow {
  label: string;
  value: string;
  color?: string;
}

/** Shared tooltip shell for every chart: title, rows with a color key, optional footnote. */
export function ChartTooltipCard({ title, rows, note }: { title: ReactNode; rows: TooltipRow[]; note?: ReactNode }) {
  return (
    <div data-surface="tooltip" className="pointer-events-none min-w-44 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-pop">
      <p className="mb-1.5 font-medium text-ink">{title}</p>
      <div className="space-y-1">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center gap-2">
            {r.color ? <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: r.color }} /> : null}
            <span className="flex-1 text-ink-3">{r.label}</span>
            <span className="font-medium text-ink tabular">{r.value}</span>
          </div>
        ))}
      </div>
      {note ? <p className="mt-1.5 border-t border-line pt-1.5 text-2xs text-ink-3">{note}</p> : null}
    </div>
  );
}

/** Minimal view of what Recharts passes to a custom tooltip. */
export interface RechartsTooltipProps<P> {
  active?: boolean;
  label?: unknown;
  payload?: ReadonlyArray<{ payload?: P; value?: unknown; dataKey?: unknown }>;
}

export const axisTick = { fill: 'var(--ink-3)', fontSize: 11 };
export const gridStroke = 'var(--line)';
export const MACHINE_COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-neutral-strong)'];

/** Color follows the machine (by display order), never its rank in a chart. */
export function machineColor(displayIndex: number): string {
  return MACHINE_COLORS[Math.min(displayIndex, MACHINE_COLORS.length - 1)] ?? 'var(--series-neutral-strong)';
}
