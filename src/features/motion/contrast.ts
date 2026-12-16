import { contrast, mix, type MotionPalette, type RGB } from './palette';
import type { BackgroundStyle, MotionPrefs } from './prefs';

/**
 * Estimated worst-case text contrast over a motion background, for the Appearance Studio check. It models the strongest
 * color each background can put behind text (its paint strength at the chosen intensity, then the layer opacity) and,
 * with glass on, the card fill mixed over it. Thin lines (topography, material, network) cover little of any text, so
 * they count at half strength. An estimate, not a measurement: custom media is not estimated (a veil covers it).
 */
export interface ContrastEstimate {
  /** Primary text drawn directly on the background (page headings, filter labels). */
  page: number;
  /** Primary text on cards. */
  card: number;
  /** Secondary text (--ink-3) on cards. */
  cardMuted: number;
}

/** Strongest share of a paint color at one pixel, 0–1, before the layer opacity. */
export function paintStrength(style: BackgroundStyle, dark: boolean, intensity: number): number | null {
  switch (style) {
    case 'static':
      return 0;
    case 'custom':
      return null;
    case 'aurora':
      return Math.min(0.95, 1.5 * (dark ? 0.62 : 0.38) * (0.35 + 0.65 * intensity));
    case 'liquid-glass':
      return Math.min(0.95, 1.3 * (dark ? 0.3 + 0.5 * intensity : 0.18 + 0.32 * intensity));
    case 'frost':
      // White frost strokes; the brightest needles reach about this share before the layer opacity.
      return Math.min(0.95, (dark ? 0.55 : 0.35) * (0.5 + 0.5 * intensity));
    case 'topography':
      return ((dark ? 0.1 : 0.12) + 0.16 * intensity) * 1.7 * 0.5;
    case 'material':
      return Math.min(0.9, (dark ? 0.34 : 0.26) * (0.4 + 0.6 * intensity) * 2 * 0.5);
    case 'industrial-landscape':
    case 'obsidian-flow':
      return null; // GPU specular lighting is not modeled by this estimator.
    case 'paper-mesh':
    case 'paper-warp':
    case 'paper-grain':
    case 'paper-rays':
    case 'technical-grid':
    case 'particle-wave':
      return null; // Layered marks need actual preview measurement, not a single-color estimate.
    case 'ambient-particles':
      return Math.min(.95,.25+.55*intensity);
    case 'network':
      return (dark ? 0.55 : 0.42) * (0.4 + 0.6 * intensity) * 1.8 * 0.5;
  }
}

/** Dark themes add light (screen blending); light themes tint toward the color. */
function blend(base: RGB, c: RGB, s: number, dark: boolean): RGB {
  if (!dark) return mix(base, c, s);
  return [0, 1, 2].map((i) => base[i]! + (255 - base[i]!) * (c[i]! / 255) * s) as unknown as RGB;
}

export function backgroundColors(p: MotionPalette, prefs: Pick<MotionPrefs, 'background' | 'intensity' | 'opacity'>, style: BackgroundStyle = prefs.background): RGB[] | null {
  const s = paintStrength(style, p.dark, prefs.intensity);
  if (s === null) return null;
  const paints = [p.accent, p.line, ...p.series];
  return [p.base, ...paints.map((c) => blend(p.base, c, s * prefs.opacity, p.dark))];
}

export function estimateContrast(
  p: MotionPalette,
  prefs: Pick<MotionPrefs, 'background' | 'intensity' | 'opacity' | 'glass' | 'cardOpacity'>,
  style: BackgroundStyle = prefs.background,
): ContrastEstimate | null {
  const bg = backgroundColors(p, prefs, style);
  if (!bg) return null;
  const cards = prefs.glass && style !== 'static' ? bg.map((c) => mix(c, p.surface, prefs.cardOpacity)) : [p.surface];
  const min = (fg: RGB, list: RGB[]) => Math.min(...list.map((c) => contrast(fg, c)));
  return { page: min(p.ink, bg), card: min(p.ink, cards), cardMuted: min(p.muted, cards) };
}

/** WCAG AA: 4.5:1 for body text; 3:1 is the floor for large or secondary text. */
export function contrastLevel(ratio: number): 'good' | 'fair' | 'low' {
  return ratio >= 4.5 ? 'good' : ratio >= 3 ? 'fair' : 'low';
}

/** Raises contrast in small steps (less background color, more opaque cards) until body text reaches 4.5:1. */
export function improveContrast(palette: MotionPalette, p: MotionPrefs): Pick<MotionPrefs, 'opacity' | 'intensity' | 'cardOpacity'> {
  let next = { ...p };
  for (let i = 0; i < 30; i++) {
    const e = estimateContrast(palette, next);
    if (!e || !needsFix(e)) break;
    if (e.page < 4.5) next = { ...next, opacity: Math.max(0.2, +(next.opacity * 0.88).toFixed(2)), intensity: Math.max(0.1, +(next.intensity * 0.9).toFixed(2)) };
    if (e.card < 4.5 || e.cardMuted < 3) next = { ...next, cardOpacity: Math.min(1, +(next.cardOpacity + 0.04).toFixed(2)) };
  }
  return { opacity: next.opacity, intensity: next.intensity, cardOpacity: next.cardOpacity };
}

export function needsFix(e: ContrastEstimate | null): boolean {
  return !!e && (e.page < 4.5 || e.card < 4.5 || e.cardMuted < 3);
}
