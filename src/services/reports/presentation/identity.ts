import paletteCss from '@/styles/palettes.css?raw';
import signatureCss from '@/styles/signature-themes.css?raw';
import surfaceCss from '@/index.css?raw';
import { THEME_IDENTITIES, BAR_STYLES } from '@/features/appearance/theme-identities';
import { mixHex, readableOn, contrast, type FontKey, type Stop } from './scene';

/**
 * Print identities. Every theme keeps its own palette (read from the same CSS tokens the interface uses), display
 * typeface, header geometry, motif, card treatment and chart presets. Reports and theme gallery can draw either color mode.
 */
export type PrintStyle = keyof typeof THEME_IDENTITIES;
export const PRINT_STYLES = Object.keys(THEME_IDENTITIES) as PrintStyle[];
export type Mode = 'light' | 'dark';

export type MotifKind = 'pearl' | 'editorial' | 'gauge' | 'swiss' | 'modules' | 'trace' | 'canopy' | 'ribbons' | 'drafting' | 'shards' | 'contours' | 'beams';
export type HeaderKind = 'band' | 'editorial' | 'split' | 'tiles';
export type CardKind = 'glass' | 'outline' | 'soft' | 'tile' | 'notch' | 'leaf' | 'console' | 'rule' | 'slab' | 'neumorphism' | 'frame' | 'ember' | 'metal';
/** Composition of the headline KPIs: equal cards, ruled columns (Swiss), one focal metric (Studio) or technical frames. */
export type KpiLayout = 'cards' | 'ruled' | 'focal' | 'technical' | 'lead';
export type BarStyle = (typeof BAR_STYLES)[number];
export type LineStyle = 'straight' | 'smooth' | 'step';
export type TrendStyle = 'bars' | 'area' | 'points' | 'lollipop';

export interface PrintColors {
  paper: string; surface: string; surface2: string; line: string; lineStrong: string;
  ink: string; ink2: string; ink3: string; accent: string; accentSoft: string; target: string;
  workloss: string; rate: string; over: string; unexplained: string; unexplainedInk: string; unexplainedSoft: string;
  finished: string; prelam: string; orders: string; good: string; warn: string; bad: string; neutral: string; neutralSoft: string;
  cat: string[]; seq: string[];
}
export interface PrintIdentity {
  style: PrintStyle;
  mode: Mode;
  name: string;
  title: string;
  description: string;
  texture: string;
  colors: PrintColors;
  /** Short alias of colors. */
  c: PrintColors;
  fonts: { display: FontKey; numeric: FontKey; label: FontKey };
  header: { kind: HeaderKind; stops: Stop[]; ink: string; subInk: string; motifInk: string; motifAlt: string };
  motif: MotifKind;
  radius: { card: number; chip: number; bar: number };
  /** Corner radii of cards: uniform, or asymmetric for organic themes. */
  cardRadii: number | [number, number, number, number];
  card: CardKind;
  kpi: KpiLayout;
  chip: 'circle' | 'square' | 'squircle' | 'leaf' | 'none';
  chart: { bar: BarStyle; line: LineStyle; trend: TrendStyle };
  /** Letter spacing of small labels. */
  tracking: number;
}

// Token resolution -------------------------------------------------------------------------------

interface Rule { selectors: string[]; decls: Record<string, string> }
function parseRules(css: string): Rule[] {
  const out: Rule[] = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls: Record<string, string> = {};
    for (const d of m[2]!.matchAll(/--([\w-]+)\s*:\s*([^;]+);?/g)) decls[d[1]!] = d[2]!.trim();
    if (Object.keys(decls).length) out.push({ selectors: m[1]!.split(',').map((s) => s.trim()), decls });
  }
  return out;
}
const RULES = [...parseRules(surfaceCss), ...parseRules(paletteCss), ...parseRules(signatureCss)];

export function themeTokens(style: PrintStyle, mode: Mode): Record<string, string> {
  const order = [':root', ...(mode === 'dark' ? ["[data-theme='dark']"] : []), `[data-style='${style}']`, `[data-style='${style}'][data-theme='${mode}']`, `[data-style='${style}'][data-theme]`];
  const merged: Record<string, string> = {};
  for (const sel of order) for (const r of RULES) if (r.selectors.includes(sel)) Object.assign(merged, r.decls);
  const resolve = (v: string | undefined, depth = 0): string | undefined => {
    if (!v || depth > 6) return undefined;
    const ref = v.match(/^var\(--([\w-]+)(?:,\s*([^)]+))?\)$/);
    if (ref) return resolve(merged[ref[1]!], depth + 1) ?? resolve(ref[2], depth + 1);
    return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : /^#[0-9a-f]{3}$/i.test(v) ? '#' + v.slice(1).split('').map((c) => c + c).join('').toLowerCase() : undefined;
  };
  const out: Record<string, string> = {};
  for (const k of Object.keys(merged)) { const v = resolve(merged[k]); if (v) out[k] = v; }
  return out;
}

/** Salmon is the agreed colour of Unexplained cost in every report and theme. */
export const SALMON = '#f08f88';

function colors(style: PrintStyle, mode: Mode): PrintColors {
  const t = themeTokens(style, mode);
  const c = (k: string, fallback: string) => t[k] ?? fallback;
  const paper = mode === 'light' ? '#ffffff' : c('surface', '#1b1f27');
  const ink = c('ink', mode === 'light' ? '#1d2733' : '#eef2f6');
  const unexplained = mode === 'light' ? SALMON : mixHex(SALMON, '#ffffff', 0.05);
  return {
    paper,
    surface: c('surface', paper), surface2: c('surface-2', mixHex(paper, ink, 0.04)),
    line: c('line', mixHex(paper, ink, 0.14)), lineStrong: c('line-strong', mixHex(paper, ink, 0.3)),
    ink, ink2: c('ink-2', mixHex(ink, paper, 0.25)), ink3: readableOn(c('ink-3', mixHex(ink, paper, 0.4)), paper, 4.5),
    accent: c('theme-accent', c('viz-workloss', '#2076a4')), accentSoft: c('theme-accent-soft', mixHex(c('theme-accent', '#2076a4'), paper, 0.85)),
    target: c('target', ink),
    workloss: c('viz-workloss', '#2076a4'), rate: c('viz-rate', c('chart-line', '#35a085')), over: c('chart-over', '#bc435a'),
    unexplained, unexplainedInk: readableOn(mixHex(SALMON, mode === 'light' ? '#7a2b24' : '#ffffff', mode === 'light' ? 0.45 : 0.2), paper, 4.5),
    unexplainedSoft: mixHex(SALMON, paper, mode === 'light' ? 0.84 : 0.78),
    // Production value takes the third categorical hue so it never reads as a shade of the loss colour.
    finished: c('viz-cat-3', c('viz-finished', '#1c5b7d')), prelam: c('viz-prelam', '#2c778f'), orders: c('viz-orders', '#138680'),
    good: c('good-ink', '#17715e'), warn: c('warn-ink', '#98670d'), bad: c('bad-ink', '#af517e'),
    neutral: c('series-neutral-strong', '#84949d'), neutralSoft: c('series-neutral', '#c6cdcb'),
    cat: Array.from({ length: 8 }, (_, i) => c(`viz-cat-${i + 1}`, c('viz-workloss', '#2076a4'))),
    seq: Array.from({ length: 7 }, (_, i) => c(`seq-${i}`, '#cccccc')),
  };
}

// Identity table -----------------------------------------------------------------------------------

interface Spec {
  name: string;
  description: string;
  texture: string;
  display: FontKey;
  numeric?: FontKey;
  header: HeaderKind;
  motif: MotifKind;
  /** Second motif colour when the theme's rate colour is not the right light (amber edge light, ember glow). */
  alt?: (c: PrintColors) => string;
  card: CardKind;
  kpi?: KpiLayout;
  chip: PrintIdentity['chip'];
  radius: number;
  cardRadii?: [number, number, number, number];
  tracking?: number;
  /** Header colour stops, from the theme's own colours. */
  stops: (c: PrintColors) => string[];
}
const dark = (hex: string, t: number) => mixHex(hex, '#000000', t);
const light = (hex: string, t: number) => mixHex(hex, '#ffffff', t);

const SPECS: Record<PrintStyle, Spec> = {
  glass: { name: 'Glass', description: 'Pearl glass, emerald depth and luminous charts.', texture: 'Pearl curves', display: 'rounded', header: 'band', motif: 'pearl', card: 'glass', chip: 'circle', radius: 12,
    stops: (c) => [dark(c.accent, 0.28), c.accent, mixHex(c.rate, c.accent, 0.35)] },
  studio: { name: 'Studio', description: 'Editorial graphite with serif headlines and quiet rules.', texture: 'Editorial rules', display: 'serif', header: 'editorial', motif: 'editorial', card: 'rule', kpi: 'focal', chip: 'none', radius: 4,
    stops: (c) => [c.ink, mixHex(c.ink, c.rate, 0.25)] },
  field: { name: 'Field', description: 'Instrument panels, lime signals and compact figures.', texture: 'Gauge ticks', display: 'bold', numeric: 'mono', header: 'band', motif: 'gauge', card: 'slab', chip: 'square', radius: 4, tracking: 0.2,
    // Instrument black in both modes (in dark reports the ink is light, so it cannot be the base).
    stops: (c) => ['#151913', mixHex('#151913', c.accent, 0.32)] },
  swiss: { name: 'Swiss Minimal', description: 'Strict grid, solid blocks and strong type.', texture: 'Typographic grid', display: 'bold', header: 'split', motif: 'swiss', card: 'rule', kpi: 'ruled', chip: 'square', radius: 0, tracking: -0.1,
    stops: (c) => [c.accent, c.accent] },
  bento: { name: 'Bento Analytics', description: 'Rounded modules in lavender and sage.', texture: 'Rounded modules', display: 'rounded', header: 'tiles', motif: 'modules', card: 'tile', chip: 'squircle', radius: 14,
    stops: (c) => [dark(c.accent, 0.2), c.accent, mixHex(c.accent, c.cat[1]!, 0.45)] },
  command: { name: 'Command Center', description: 'Petrol console, signal traces and mono readouts.', texture: 'Signal trace', display: 'monoBold', numeric: 'monoBold', header: 'band', motif: 'trace', card: 'console', chip: 'square', radius: 2,
    stops: (c) => [dark(c.accent, 0.62), dark(c.accent, 0.38)] },
  verdant: { name: 'Verdant Canopy', description: 'Forest greens, leaf forms and organic contours.', texture: 'Leaf canopy', display: 'rounded', header: 'band', motif: 'canopy', card: 'leaf', chip: 'leaf', radius: 14, cardRadii: [14, 5, 14, 5],
    stops: (c) => [dark(c.accent, 0.42), c.accent, mixHex(c.rate, c.accent, 0.55)] },
  aurora: { name: 'Aurora Analytics', description: 'Atmospheric gradients and luminous ribbons.', texture: 'Aurora ribbons', display: 'rounded', header: 'band', motif: 'ribbons', card: 'glass', chip: 'circle', radius: 16,
    stops: (c) => [dark(c.accent, 0.45), c.accent, mixHex(c.cat[2]!, c.accent, 0.35), mixHex(c.rate, c.cat[2]!, 0.4)] },
  blueprint: { name: 'Blueprint', description: 'Engineering drawings, centre lines and precise marks.', texture: 'Drafting lines', display: 'monoBold', numeric: 'mono', header: 'band', motif: 'drafting', card: 'notch', chip: 'square', radius: 2,
    stops: (c) => [dark(c.accent, 0.3), c.accent] },
  'ember-slate': { name: 'Ember Slate', description: 'Volcanic slate with a warm ember glow.', texture: 'Slate shards', display: 'grotesk', header: 'band', motif: 'shards', alt: () => '#f39a63', card: 'ember', kpi: 'lead', chip: 'squircle', radius: 8,
    stops: () => ['#29232a', '#47313a', '#74452e'] },
  dune: { name: 'Dune', description: 'Sandstone tones and topographic contour lines.', texture: 'Topographic contours', display: 'serif', header: 'band', motif: 'contours', card: 'soft', chip: 'circle', radius: 12,
    stops: (c) => [dark(c.accent, 0.35), dark(c.accent, 0.08), light(c.accent, 0.12)] },
  'immersive-industrial': { name: 'Immersive Industrial', description: 'Graphite architecture, amber edge light and blue steel.', texture: 'Lit planes', display: 'grotesk', numeric:'mono', header:'band', motif:'beams', alt: () => '#f2b868', card:'frame', kpi:'technical', chip:'squircle', radius:6, stops:()=>['#14212c','#34404a','#795127'] },
  'data-flow': { name: 'Data Flow', description: 'Indigo to cyan network with a digital dot rhythm.', texture: 'Signal trace', display: 'grotesk', header: 'band', motif: 'trace', card: 'glass', chip: 'circle', radius: 14,
    stops: (c) => [dark(c.accent, 0.4), c.accent, mixHex(c.rate, c.accent, 0.25)] },
  frosted: { name: 'Frosted Industrial', description: 'Steel blue glass and cool light.', texture: 'Cold ribbons', display: 'bold', header: 'band', motif: 'ribbons', card: 'glass', chip: 'squircle', radius: 10,
    stops: (c) => [dark(c.accent, 0.45), dark(c.accent, 0.15), light(c.accent, 0.2)] },
  carbon: { name: 'Carbon Intelligence', description: 'Graphite composite, segmented bars and digital figures.', texture: 'Carbon shards', display: 'grotesk', numeric: 'mono', header: 'band', motif: 'shards', card: 'slab', chip: 'square', radius: 4,
    stops: () => ['#1b1e24', '#2c3140', '#3e4766'] },
  'midnight-neon': { name: 'Midnight Neon', description: 'Night circuitry in violet and cyan.', texture: 'Circuit trace', display: 'grotesk', header: 'band', motif: 'trace', card: 'glass', chip: 'circle', radius: 10,
    stops: (c) => [dark(c.accent, 0.62), dark(c.accent, 0.3)] },
  obsidian: { name: 'Obsidian', description: 'Graphite fintech, lime signal and soft matte modules.', texture: 'Dot grid', display: 'grotesk', numeric: 'grotesk', header: 'split', motif: 'modules', card: 'soft', kpi: 'lead', chip: 'squircle', radius: 12,
    stops: () => ['#101214', '#22282d'] },
  nordic: { name: 'Nordic', description: 'Scandinavian editorial in natural greens and light charts.', texture: 'Soft curves', display: 'rounded', header: 'band', motif: 'pearl', card: 'soft', chip: 'circle', radius: 10,
    stops: (c) => [dark(c.accent, 0.3), c.accent, light(c.accent, 0.25)] },
  ultraviolet: { name: 'Ultraviolet', description: 'Soft violet gradients, cyan accents and dot matrices.', texture: 'Light ribbons', display: 'grotesk', header: 'band', motif: 'ribbons', card: 'glass', chip: 'circle', radius: 14,
    stops: (c) => [dark(c.accent, 0.55), dark(c.accent, 0.2), mixHex(c.rate, c.accent, 0.5)] },
  porcelain: { name: 'Porcelain', description: 'Ivory and terracotta with precise Swiss typography.', texture: 'Editorial rules', display: 'serif', header: 'editorial', motif: 'editorial', card: 'rule', kpi: 'ruled', chip: 'none', radius: 2, tracking: 0.1,
    stops: (c) => [c.ink, mixHex(c.ink, c.accent, 0.35)] },
  'deep-ocean': { name: 'Deep Ocean', description: 'Instrument cyan on deep navy, precision lines and segmented bars.', texture: 'Gauge ticks', display: 'grotesk', numeric: 'mono', header: 'band', motif: 'gauge', card: 'slab', kpi: 'technical', chip: 'square', radius: 6,
    stops: () => ['#0b1826', '#143049', '#1d5d78'] },
  eucalyptus: { name: 'Eucalyptus', description: 'Forest green, organic forms, lollipop charts and contour lines.', texture: 'Topographic contours', display: 'rounded', header: 'band', motif: 'contours', card: 'leaf', chip: 'leaf', radius: 14, cardRadii: [14, 6, 14, 6],
    stops: () => ['#10211c', '#1c3e32', '#2f6b52'] },
  cobalt: { name: 'Cobalt', description: 'Clean contemporary SaaS surfaces and precise contrast.', texture: 'Modules', display: 'grotesk', header: 'band', motif: 'modules', card: 'tile', chip: 'squircle', radius: 10,
    stops: (c) => [dark(c.accent, 0.35), c.accent] },
  ember: { name: 'Ember', description: 'Copper, charcoal and brushed metal.', texture: 'Brushed shards', display: 'grotesk', header: 'band', motif: 'shards', alt: () => '#f0a16c', card: 'metal', kpi: 'lead', chip: 'squircle', radius: 8,
    stops: () => ['#201a18', '#3a2b25', '#7a4a2c'] },
};

const HERO_TO_TREND: Record<string, TrendStyle> = { area: 'area', bar: 'bars', dots: 'points', line: 'area', matrix: 'bars' };

export function printIdentity(style: string | undefined, mode: Mode = 'light'): PrintIdentity {
  const s: PrintStyle = PRINT_STYLES.includes(style as PrintStyle) ? (style as PrintStyle) : 'glass';
  const spec = SPECS[s];
  const c = colors(s, mode);
  // Dark reports take the band a step deeper: light accents built for dark UI read washed out behind white type.
  const raw = spec.stops(c).map((col) => (mode === 'dark' ? dark(col, 0.32) : col));
  // Header text is white: the first stops are darkened until it reaches 4.5:1 where the title sits.
  const first = readableOn(raw[0]!, '#ffffff', 4.5);
  const stops = raw.map((color, i) => ({ offset: raw.length === 1 ? 0 : i / (raw.length - 1), color: i === 0 ? first : i === 1 && contrast(color, '#ffffff') < 3 ? readableOn(color, '#ffffff', 3) : color }));
  const editorial = spec.header === 'editorial' || spec.header === 'split';
  const preset = THEME_IDENTITIES[s];
  return {
    style: s, mode, name: spec.name, title: preset.title, description: spec.description, texture: spec.texture, colors: c, c,
    fonts: { display: spec.display, numeric: spec.numeric ?? spec.display, label: 'semibold' },
    header: {
      kind: spec.header, stops,
      ink: editorial && spec.header === 'editorial' ? c.ink : '#ffffff',
      subInk: editorial && spec.header === 'editorial' ? c.ink2 : mixHex('#ffffff', first, 0.22),
      motifInk: '#ffffff',
      motifAlt: spec.alt?.(c) ?? light(c.rate, 0.35),
    },
    motif: spec.motif,
    radius: { card: spec.radius, chip: Math.min(spec.radius, 8), bar: Math.min(3, spec.radius / 3) },
    cardRadii: spec.cardRadii ?? spec.radius,
    card: spec.card, kpi: spec.kpi ?? 'cards', chip: spec.chip,
    chart: { bar: preset.barStyle, line: preset.lineStyle, trend: HERO_TO_TREND[preset.heroStyle] ?? 'bars' },
    tracking: spec.tracking ?? 0,
  };
}
