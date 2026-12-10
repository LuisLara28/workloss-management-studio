import type { Appearance } from '@/features/appearance/appearance';
import { THEME_IDENTITIES, effectiveCharts } from '@/features/appearance/theme-identities';
import type { ChartStyle } from './charts';
import { printIdentity, PRINT_STYLES, type BarStyle, type LineStyle, type PrintStyle, type TrendStyle, type Mode } from './identity';

/**
 * Print preferences, resolved from the Appearance settings. Changing any of them changes presentation only;
 * the report model (and therefore every figure) is the same.
 */
export type PrintDensity = 'compact' | 'comfortable' | 'spacious';
export type PrintProfile = 'executive' | 'detailed';
export type PrintLabels = 'smart' | 'all' | 'none';

export interface PrintOptions {
  style: PrintStyle;
  mode?: Mode;
  material?: Appearance['pdfMaterial'];
  chart: ChartStyle;
  density: PrintDensity;
  profile: PrintProfile;
}

export const PRINT_DEFAULTS = { pdfDensity: 'comfortable', pdfProfile: 'executive', pdfLabels: 'smart', pdfTrend: 'theme' } as const;

/** Spacing scale per density; type sizes stay the same so nothing becomes too small to read. */
export function spacing(d: PrintDensity) {
  return d === 'compact' ? { gap: 8, pad: 10, row: 15 } : d === 'spacious' ? { gap: 13, pad: 14, row: 19 } : { gap: 10, pad: 12, row: 17 };
}

type PrintPrefs = Pick<Appearance, 'style' | 'pdfStyle' | 'pdfCharts' | 'chartMode' | 'barStyle' | 'lineStyle' | 'heroStyle'> & {
  pdfMode?: Appearance['pdfMode'];
  pdfMaterial?: Appearance['pdfMaterial'];
  pdfBarStyle?: BarStyle | 'theme';
  pdfLineStyle?: LineStyle | 'theme';
  pdfTrend?: TrendStyle | 'theme';
  pdfLabels?: PrintLabels;
  pdfDensity?: PrintDensity;
  pdfProfile?: PrintProfile;
};

export function resolvePrintOptions(a: PrintPrefs, override: Partial<Pick<PrintOptions, 'profile' | 'style' | 'mode'>> = {}): PrintOptions {
  const style: PrintStyle = override.style ?? (a.pdfStyle === 'active' ? a.style : PRINT_STYLES.includes(a.pdfStyle as PrintStyle) ? (a.pdfStyle as PrintStyle) : a.style);
  const id = printIdentity(style);
  let bar: BarStyle = id.chart.bar, line: LineStyle = id.chart.line, trend: TrendStyle = id.chart.trend;
  if (a.pdfCharts === 'current') {
    // Chart Studio: the app's effective bar/line treatment (theme presets or the user's custom ones).
    const eff = effectiveCharts({ ...a, style: a.style });
    bar = eff.barStyle; line = eff.lineStyle;
    trend = eff.heroStyle === 'area' || eff.heroStyle === 'line' ? 'area' : eff.heroStyle === 'dots' ? 'points' : 'bars';
  } else if (a.pdfCharts === 'custom') {
    const preset = THEME_IDENTITIES[style];
    bar = a.pdfBarStyle && a.pdfBarStyle !== 'theme' ? a.pdfBarStyle : preset.barStyle;
    line = a.pdfLineStyle && a.pdfLineStyle !== 'theme' ? a.pdfLineStyle : preset.lineStyle;
    trend = a.pdfTrend && a.pdfTrend !== 'theme' ? a.pdfTrend : id.chart.trend;
  }
  return {
    style,
    mode: override.mode ?? (a.pdfMode === 'dark' ? 'dark' : 'light'),
    material: a.pdfMaterial ?? 'theme',
    chart: { bar, line, trend, labels: a.pdfLabels ?? 'smart' },
    density: a.pdfDensity ?? 'comfortable',
    profile: override.profile ?? a.pdfProfile ?? 'executive',
  };
}
