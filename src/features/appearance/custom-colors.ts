import { contrast, mixHex, readableOn } from '@/services/reports/presentation/scene';

/**
 * Custom colours chosen by HEX or colour picker. Two independent dimensions:
 * - the brand accent (buttons, active navigation, selection; never data), used when accent is 'custom';
 * - the data series palette (series 1-5), used when seriesMode is 'custom'.
 * Semantic colours (above target, good, warning, bad, missing) always stay the theme's, so a custom palette cannot
 * change what a colour means. The values are kept while the theme's own colours are in use, so switching back to
 * Custom restores them.
 */
export const HEX_RE = /^#[0-9a-f]{6}$/i;
export const MAX_SERIES = 5;

/** Reference surfaces the accent is checked against in each mode (the themes' surfaces sit close to these). */
const LIGHT_SURFACE = '#ffffff';
const DARK_SURFACE = '#1b1f23';

export interface CustomColors { accent?: string; series: string[] }

export const normalHex = (v: string): string | null => {
  const t = v.trim().replace(/^([0-9a-f]{6})$/i, '#$1');
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(t);
  const full = short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : t;
  return HEX_RE.test(full) ? full.toLowerCase() : null;
};

/** Accent tokens for one mode: the fill as chosen, its text colour, a readable strong variant and a soft tint. */
export function accentTokens(hex: string, dark: boolean) {
  const surface = dark ? DARK_SURFACE : LIGHT_SURFACE;
  const ink = contrast(hex, '#ffffff') >= contrast(hex, '#0c0d0f') ? '#ffffff' : '#0c0d0f';
  return { accent: hex, ink, strong: readableOn(hex, surface, 4.5), soft: mixHex(hex, surface, dark ? 0.8 : 0.86) };
}

export interface ColorCheck { level: 'ok' | 'warn'; message: string }

/**
 * Plain checks shown next to the pickers, for the mode in use. They warn, they never block: the person decides.
 * Marks need 3:1 against the surface (WCAG 1.4.11) and series must stay apart from each other and from the
 * above-target colour, or a bar over target could pass for an ordinary one.
 */
export function checkColors(c: CustomColors, over: string | null, dark: boolean): ColorCheck[] {
  const out: ColorCheck[] = [];
  const surface = dark ? DARK_SURFACE : LIGHT_SURFACE, mode = dark ? 'dark' : 'light';
  if (c.accent) {
    const r = contrast(c.accent, surface);
    if (r < 3) out.push({ level: 'warn', message: `In ${mode} mode the accent has ${r.toFixed(1)}:1 contrast; button text stays readable, but thin outlines may fade.` });
  }
  c.series.forEach((s, i) => {
    const r = contrast(s, surface);
    if (r < 3) out.push({ level: 'warn', message: `In ${mode} mode series ${i + 1} has ${r.toFixed(1)}:1 contrast (3:1 recommended for marks).` });
    for (let j = 0; j < i; j++) if (distance(s, c.series[j]!) < 10) out.push({ level: 'warn', message: `Series ${j + 1} and ${i + 1} are hard to tell apart.` });
    if (over && distance(s, over) < 14) out.push({ level: 'warn', message: `Series ${i + 1} is close to the above-target colour; bars over target could be missed.` });
  });
  return out;
}

/** Rough perceptual distance (OKLab ×100): enough to flag near-identical picks. */
export function distance(a: string, b: string): number {
  const [l1, a1, b1] = oklab(a), [l2, a2, b2] = oklab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2) * 100;
}
function oklab(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const r = lin((n >> 16) & 255), g = lin((n >> 8) & 255), b = lin(n & 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/**
 * The style sheet that carries the custom colours. Selectors are scoped to <html> with a data switch and outrank the
 * theme palettes ([data-style][data-theme]), while theme miniatures (which carry their own data-style) keep theirs.
 * Empty when nothing custom is active.
 */
export function customColorCss(accent: string | undefined, series: readonly string[]): string {
  const css: string[] = [];
  if (accent && HEX_RE.test(accent)) {
    for (const dark of [false, true]) {
      const t = accentTokens(accent, dark);
      css.push(`html[data-accent='custom'][data-theme='${dark ? 'dark' : 'light'}'] { --accent: ${t.accent}; --accent-ink: ${t.ink}; --accent-strong: ${t.strong}; --accent-soft: ${t.soft}; }`);
    }
  }
  const s = series.filter((x) => HEX_RE.test(x)).slice(0, MAX_SERIES);
  if (s.length) {
    const vars = s.flatMap((c, i) => [`--series-${i + 1}: ${c};`, `--viz-cat-${i + 1}: ${c};`]);
    vars.push(`--viz-workloss: ${s[0]};`);
    if (s[1]) vars.push(`--chart-line: ${s[1]};`, `--viz-rate: ${s[1]};`);
    css.push(`html[data-series='custom'][data-theme] { ${vars.join(' ')} }`);
  }
  return css.join('\n');
}

/** Ready-made starting points: the brand palettes of the signature themes (accent and chart colours). */
export const COLOR_PRESETS: readonly { name: string; accent: string; series: string[] }[] = [
  { name: 'Obsidian', accent: '#c9f85b', series: ['#c9f85b', '#75b8e9', '#a998f5', '#f4af78', '#71d6ba'] },
  { name: 'Nordic', accent: '#4d8069', series: ['#4d8069', '#7195b8', '#b29acd', '#dba878', '#b4c99d'] },
  { name: 'Ultraviolet', accent: '#b3a1ff', series: ['#b3a1ff', '#67d7e8', '#e8a0c9', '#ebcb77', '#85d7a5'] },
  { name: 'Porcelain', accent: '#b85c3f', series: ['#b85c3f', '#668a83', '#b99b58', '#888db7', '#6f99be'] },
  { name: 'Deep Ocean', accent: '#61d7ed', series: ['#61d7ed', '#6b9ef0', '#a8e4bf', '#b3a2eb', '#f4bf79'] },
  { name: 'Eucalyptus', accent: '#9de7be', series: ['#9de7be', '#b6d4a0', '#81bfd4', '#d9b4e2', '#e6c494'] },
  { name: 'Cobalt', accent: '#345fe0', series: ['#345fe0', '#439c92', '#9275d4', '#ce875c', '#758fb8'] },
  { name: 'Ember', accent: '#f0a16c', series: ['#f0a16c', '#d4c28c', '#93c9bd', '#a3b9e4', '#d9a1bd'] },
];
