import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { AppearanceSchema, DEFAULT_APPEARANCE, DEFAULT_TUNING, applyAppearance, nextAppearance, resetSection, switchStyle, type Appearance } from '@/features/appearance/appearance';
import { effectiveCharts } from '@/features/appearance/theme-identities';
import { checkColors, customColorCss, distance, normalHex } from '@/features/appearance/custom-colors';
import { linePath, stepPath } from '@/services/reports/presentation/scene';

/** Preferences saved by 1.17 (no tuning, colours or series mode): must read without losing anything. */
const SAVED_117 = { ...DEFAULT_APPEARANCE, style: 'carbon', accent: 'violet', density: 'compact', chartMode: 'custom', barStyle: 'segmented', lineStyle: 'straight', material: 'smoked-glass', pdfMode: 'dark' } as Record<string, unknown>;
delete SAVED_117.chartTuning; delete SAVED_117.colors; delete SAVED_117.seriesMode;

function fake() {
  const props: Record<string, string> = {};
  const el = { dataset: {} as Record<string, string>, style: { setProperty: (k: string, v: string) => { props[k] = v; } } };
  return { el, props };
}

describe('Appearance preferences: resolution and persistence', () => {
  it('reads preferences saved before chart tuning and custom colours existed, unchanged', () => {
    const a = AppearanceSchema.parse(SAVED_117);
    expect([a.style, a.accent, a.density, a.chartMode, a.barStyle, a.lineStyle, a.material, a.pdfMode]).toEqual(['carbon', 'violet', 'compact', 'custom', 'segmented', 'straight', 'smoked-glass', 'dark']);
    expect(a.chartTuning).toEqual(DEFAULT_TUNING);
    expect(a.seriesMode).toBe('theme');
    expect(a.colors).toEqual({ series: [], presets: [] });
  });

  it('keeps custom chart values while following the theme, and restores them with Custom', () => {
    const custom = nextAppearance(AppearanceSchema.parse(SAVED_117), { barStyle: 'track', lineStyle: 'step', chartTuning: { ...DEFAULT_TUNING, lineWidth: 3, grid: 'none' } });
    const followed = nextAppearance(custom, { chartMode: 'theme' });
    expect(effectiveCharts(followed).barStyle).toBe('segmented'); // carbon's own preset
    expect([followed.barStyle, followed.lineStyle, followed.chartTuning.lineWidth]).toEqual(['track', 'step', 3]);
    const back = nextAppearance(followed, { chartMode: 'custom' });
    expect(effectiveCharts(back)).toMatchObject({ barStyle: 'track', lineStyle: 'step' });
  });

  it('changing theme leaves charts, colours, tuning and PDF choices alone', () => {
    const a = nextAppearance(AppearanceSchema.parse(SAVED_117), { seriesMode: 'custom', colors: { accent: '#345fe0', series: ['#345fe0', '#439c92'], presets: [] }, chartTuning: { ...DEFAULT_TUNING, barRadius: 2 } });
    const b = switchStyle(a, 'nordic');
    expect(b.style).toBe('nordic');
    for (const k of ['chartMode', 'barStyle', 'lineStyle', 'chartTuning', 'seriesMode', 'colors', 'pdfMode', 'material'] as const) expect(b[k], k).toEqual(a[k]);
  });

  it('resets one section and keeps saved presets and custom picks', () => {
    const a = nextAppearance(AppearanceSchema.parse(SAVED_117), { accent: 'custom', seriesMode: 'custom', colors: { accent: '#b3a1ff', series: ['#b3a1ff'], presets: [{ name: 'Mine', series: ['#112233'] }] } });
    const colors = nextAppearance(a, resetSection(a, 'colors'));
    expect([colors.accent, colors.seriesMode]).toEqual(['theme', 'theme']);
    expect(colors.colors).toEqual(a.colors);
    expect(colors.material).toBe('smoked-glass');
    const charts = nextAppearance(a, resetSection(a, 'charts'));
    expect([charts.chartMode, charts.chartTuning]).toEqual(['theme', DEFAULT_TUNING]);
    expect(charts.colors).toEqual(a.colors);
    const reports = nextAppearance(a, resetSection(a, 'reports'));
    expect(reports.pdfMode).toBe('light');
    expect(reports.chartMode).toBe('custom');
  });

  it('writes the same chart and colour switches before React (theme-init.js) as the app does', () => {
    const saved = nextAppearance(AppearanceSchema.parse(SAVED_117), { lineStyle: 'step', barStyle: 'track', accent: 'custom', seriesMode: 'custom', colors: { accent: '#345fe0', series: ['#345fe0', '#439c92'], presets: [] }, chartTuning: { ...DEFAULT_TUNING, grid: 'dotted', markers: false, lineWidth: 3 } });
    const boot = fake();
    const head: unknown[] = [];
    vm.runInNewContext(readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8'), {
      document: { documentElement: boot.el, head: { appendChild: (n: unknown) => head.push(n) }, createElement: () => ({}) },
      localStorage: { getItem: (k: string) => (k === 'wms.appearance' ? JSON.stringify(saved) : k === 'wms.customColorsCss' ? 'html{}' : 'dark') },
      matchMedia: () => ({ matches: true }),
    });
    const app = fake();
    const g = globalThis as unknown as { document?: unknown; localStorage?: unknown };
    const before = g.document;
    g.document = { documentElement: app.el };
    try { applyAppearance(saved); } finally { g.document = before; }
    for (const k of ['barStyle', 'lineStyle', 'accent', 'series', 'chartTuned', 'chartGrid', 'chartMarkers', 'chartTarget', 'chartTooltips']) expect(boot.el.dataset[k], k).toBe(app.el.dataset[k]);
    expect(boot.props['--chart-line-w']).toBe(app.props['--chart-line-w']);
    expect([app.el.dataset.lineStyle, app.el.dataset.barStyle, app.el.dataset.series, app.el.dataset.chartGrid]).toEqual(['step', 'track', 'custom', 'dotted']);
    expect(head).toHaveLength(1); // the saved custom colours painted before the first frame
  });

  it('turns tuning off while following the theme', () => {
    const app = fake();
    const g = globalThis as unknown as { document?: unknown };
    const before = g.document;
    g.document = { documentElement: app.el };
    try { applyAppearance(nextAppearance(DEFAULT_APPEARANCE, { chartTuning: { ...DEFAULT_TUNING, grid: 'none' } })); } finally { g.document = before; }
    expect(app.el.dataset.chartTuned).toBe('off');
    expect(app.el.dataset.chartGrid).toBe('dashed');
  });
});

describe('Custom colours', () => {
  it('accepts HEX in the usual spellings and rejects the rest', () => {
    expect(['#ABC', 'aabbcc', ' #A1B2C3 ', '#12345', 'blue'].map(normalHex)).toEqual(['#aabbcc', '#aabbcc', '#a1b2c3', null, null]);
  });

  it('writes accent tokens per mode and series that outrank the theme palette, and nothing when off', () => {
    const css = customColorCss('#345fe0', ['#345fe0', '#439c92', 'nope']);
    expect(css).toContain("html[data-accent='custom'][data-theme='light'] { --accent: #345fe0; --accent-ink: #ffffff;");
    expect(css).toContain("html[data-accent='custom'][data-theme='dark']");
    expect(css).toContain("html[data-series='custom'][data-theme] { --series-1: #345fe0; --viz-cat-1: #345fe0; --series-2: #439c92;");
    expect(css).toContain('--chart-line: #439c92;');
    expect(css).not.toContain('nope');
    expect(css).not.toMatch(/--chart-over|--good|--bad|--warn/); // semantic colours stay the theme's
    expect(customColorCss(undefined, [])).toBe('');
  });

  it('warns about low contrast in the mode in use and about a series close to the above-target colour', () => {
    const dark = checkColors({ series: ['#b3a1ff', '#c4475f'] }, '#c75278', true).map((c) => c.message);
    expect(dark.some((m) => m.includes('above-target'))).toBe(true);
    expect(dark.some((m) => m.includes('contrast'))).toBe(false);
    const light = checkColors({ series: ['#b3a1ff'] }, null, false).map((c) => c.message);
    expect(light[0]).toMatch(/light mode series 1 has 2\.\d:1/);
    expect(distance('#345fe0', '#345fe0')).toBe(0);
  });
});

describe('Step lines', () => {
  it('hold each value until the next observation, through every point', () => {
    const pts = [[0, 10], [10, 4], [20, 8]] as const;
    expect(stepPath(pts)).toEqual([['M', 0, 10], ['L', 10, 10], ['L', 10, 4], ['L', 20, 4], ['L', 20, 8]]);
    expect(linePath('straight', pts)).toEqual([['M', 0, 10], ['L', 10, 4], ['L', 20, 8]]);
    expect(linePath('step', [])).toEqual([]);
  });
});

export type { Appearance };
