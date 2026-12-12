/**
 * Theme colors for the procedural backgrounds, read from the live CSS variables of the active theme (style, light or
 * dark, accent). Any CSS color the webview understands (hex, rgb, color-mix, oklch) is resolved by painting it once
 * on a 1×1 canvas, so the backgrounds always follow the theme and its palette without a copy of the colors in code.
 */
export type RGB = readonly [number, number, number];

export interface MotionPalette {
  base: RGB;
  surface: RGB;
  ink: RGB;
  /** Secondary text (--ink-3), for the contrast check. */
  muted: RGB;
  accent: RGB;
  series: RGB[];
  line: RGB;
  dark: boolean;
  /** Changes whenever any color changes; renderers cache gradients by it. */
  key: string;
}

const FALLBACK: MotionPalette = {
  base: [12, 13, 15], surface: [19, 21, 24], ink: [230, 232, 235], muted: [150, 156, 165], accent: [77, 114, 240],
  series: [[77, 114, 240], [11, 151, 182], [110, 86, 207], [199, 237, 69], [230, 120, 80]], line: [11, 151, 182], dark: true, key: 'fallback',
};

let probeCanvas: CanvasRenderingContext2D | null = null;
function pixel(color: string): RGB | null {
  if (!probeCanvas) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    probeCanvas = c.getContext('2d', { willReadFrequently: true });
  }
  const ctx = probeCanvas;
  if (!ctx) return null;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = '#000';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
  return d[3] === 0 ? null : [d[0]!, d[1]!, d[2]!];
}

/** Resolves CSS variables through a hidden probe inside `scope`, so color-mix and nested variables are evaluated. */
export function readPalette(scope: HTMLElement = document.documentElement): MotionPalette {
  if (typeof document === 'undefined') return FALLBACK;
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none';
  scope.appendChild(probe);
  const read = (name: string, fallback: RGB): RGB => {
    probe.style.color = '';
    probe.style.color = `var(${name})`;
    const computed = getComputedStyle(probe).color;
    return (computed && pixel(computed)) || fallback;
  };
  try {
    const base = read('--canvas', FALLBACK.base);
    const series = [1, 2, 3, 4, 5].map((i) => read(`--series-${i}`, FALLBACK.series[i - 1]!));
    const p = {
      base,
      surface: read('--surface', FALLBACK.surface),
      ink: read('--ink', FALLBACK.ink),
      muted: read('--ink-3', FALLBACK.muted),
      accent: read('--accent', FALLBACK.accent),
      series,
      line: read('--chart-line', series[1]!),
      dark: luminance(base) < 0.35,
    };
    return { ...p, key: JSON.stringify(p) };
  } finally {
    probe.remove();
  }
}

/** Relative luminance (WCAG) of an sRGB color, 0–1. */
export function luminance([r, g, b]: RGB): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a: RGB, b: RGB): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
}
export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
export const rgba = (c: RGB, a: number) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${Math.max(0, Math.min(1, a)).toFixed(3)})`;

/** Calls back when the theme switches on <html> change (style, light/dark, accent). */
export function onThemeChange(cb: () => void): () => void {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-style', 'data-theme', 'data-accent'] });
  return () => obs.disconnect();
}

/**
 * Accent influence (Background Studio): 0.5 returns the palette unchanged; lower values move accent and series toward a
 * neutral grey of the canvas, higher values pull the series toward the accent.
 */
export function tunePalette(p: MotionPalette, influence: number): MotionPalette {
  const k = Math.max(0, Math.min(1, influence));
  if (Math.abs(k - 0.5) < 0.001) return p;
  const neutral = mix(p.base, p.ink, p.dark ? 0.32 : 0.38);
  const gray = (c: RGB): RGB => { const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; return mix([l, l, l], neutral, 0.5); };
  let next: Omit<MotionPalette, 'key'>;
  if (k < 0.5) {
    const t = (0.5 - k) * 2 * 0.85;
    next = { ...p, accent: mix(p.accent, gray(p.accent), t), line: mix(p.line, gray(p.line), t), series: p.series.map((c) => mix(c, gray(c), t)) };
  } else {
    const t = (k - 0.5) * 2 * 0.6;
    next = { ...p, line: mix(p.line, p.accent, t), series: p.series.map((c) => mix(c, p.accent, t)) };
  }
  return { ...next, key: `${p.key}|a${k.toFixed(2)}` };
}
