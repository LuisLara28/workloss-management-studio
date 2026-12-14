import { ValueLabel } from '@/components/charts/value-label';
import { GlobalBar } from '@/components/charts/global-bar';
import { useState, type ReactNode } from 'react';
import { Area, Bar, LabelList, Line } from 'recharts';

/** Recharts curve for the line geometry on <html>: straight, smooth, or step (each value holds until the next date). */
export function chartCurve(): 'linear' | 'monotone' | 'stepAfter' {
  const v = typeof document !== 'undefined' ? document.documentElement.dataset.lineStyle : undefined;
  return v === 'straight' ? 'linear' : v === 'step' ? 'stepAfter' : 'monotone';
}

export type ChartKind = 'auto' | 'bar' | 'line' | 'area' | 'dots';
export interface ChartPreferences {
  kind: ChartKind;
  grid: boolean;
  labels: boolean;
}
const KINDS: ChartKind[] = ['auto', 'bar', 'line', 'area', 'dots'];
const DEFAULTS: ChartPreferences = { kind: 'auto', grid: true, labels: false };

/** Presentation only. Preferences never enter the queries or calculation engine. */
export function useChartPreferences(id: string, defaultLabels = false) {
  const key = `wms.chart.v1.${id}`;
  const defaults = { ...DEFAULTS, labels: defaultLabels };
  const [prefs, setPrefs] = useState<ChartPreferences>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<ChartPreferences> | null;
      return {
        kind: raw?.kind && KINDS.includes(raw.kind) ? raw.kind : defaults.kind,
        grid: typeof raw?.grid === 'boolean' ? raw.grid : defaults.grid,
        labels: typeof raw?.labels === 'boolean' ? raw.labels : defaults.labels,
      };
    } catch { return defaults; }
  });
  function update(next: ChartPreferences) {
    setPrefs(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* preferences still work for this session */ }
  }
  return { prefs, update, reset: () => update(defaults) };
}

export function ChartControls({ state, label = 'Chart style', autoLabel = 'Default' }: {
  state: ReturnType<typeof useChartPreferences>;
  label?: string;
  autoLabel?: string;
}) {
  const { prefs, update, reset } = state;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-2 text-2xs text-ink-3">
      <label className="flex items-center gap-1.5">
        {label}
        <select className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink" value={prefs.kind}
          onChange={(e) => update({ ...prefs, kind: e.target.value as ChartKind })}>
          <option value="auto">{autoLabel}</option>
          <option value="bar">Bars</option>
          <option value="line">Line</option>
          <option value="area">Area</option>
          <option value="dots">Dots</option>
        </select>
      </label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={prefs.grid} onChange={(e) => update({ ...prefs, grid: e.target.checked })} /> Gridlines</label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={prefs.labels} onChange={(e) => update({ ...prefs, labels: e.target.checked })} /> Values</label>
      <button type="button" className="rounded-md border border-line px-2 py-1 hover:bg-surface-2" onClick={reset}>Reset</button>
    </div>
  );
}

export function chartKind(prefs: ChartPreferences, fallback: Exclude<ChartKind, 'auto'>): Exclude<ChartKind, 'auto'> {
  return prefs.kind === 'auto' ? fallback : prefs.kind;
}

/** Return native Recharts children, preserving the parent axes, tooltip and drill-down. */
export function chartSeries({ kind, dataKey, name, color = 'var(--series-1)', barFill, axisId, labels, formatter, maxBarSize = 22, children, partial = false, dashed = false }: {
  kind: Exclude<ChartKind, 'auto'>;
  dataKey: string;
  name?: string;
  color?: string;
  barFill?: string;
  axisId?: string;
  labels: boolean;
  formatter: (value: number) => string;
  maxBarSize?: number;
  children?: ReactNode;
  partial?: boolean;
  dashed?: boolean;
}) {
  const values = labels ? <LabelList dataKey={dataKey} content={p=><ValueLabel data={p} rate={kind!=='bar'} text={typeof p.value==='number'&&Number.isFinite(p.value)?formatter(p.value):''}/>} /> : null;
  const common = { dataKey, name, yAxisId: axisId, isAnimationActive: false as const };
  if (kind === 'bar') return <Bar shape={<GlobalBar />}  key={dataKey} {...common} fill={barFill ?? color} radius={[7, 7, 7, 7]} maxBarSize={maxBarSize}>{children}{values}</Bar>;
  if (kind === 'area') return <Area type={chartCurve()} key={dataKey} {...common} baseValue={0} stroke={color} fill={color} fillOpacity={partial ? 0.1 : 0.17} strokeWidth={2} strokeDasharray={dashed ? '4 3' : undefined} connectNulls dot={{ r: 2, fill: color, strokeWidth: 0 }}>{values}</Area>;
  return <Line type={chartCurve()} key={dataKey} {...common} stroke={kind === 'dots' ? 'none' : color} strokeWidth={2} strokeDasharray={dashed ? '4 3' : undefined} connectNulls dot={{ r: kind === 'dots' ? 4 : 2.5, fill: color, strokeWidth: 0 }} activeDot={{ r: 4.5, fill: color, stroke: 'var(--surface)', strokeWidth: 2 }}>{values}</Line>;
}
