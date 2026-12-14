import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AppearanceSchema, DEFAULT_APPEARANCE, RETIRED_STYLES, STYLES } from '@/features/appearance/appearance';
import { MotionStoreSchema } from '@/features/motion/prefs';
import { THEME_IDENTITIES } from '@/features/appearance/theme-identities';
import { SUGGESTED } from '@/features/motion/prefs';

/** Every theme in STYLES must be registered everywhere a theme is listed by hand (Phase 0 audit, 2026-12-11). */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('theme registry', () => {
  it('has four themes (1.16.0), each with an identity and a suggested background', () => {
    expect(STYLES).toHaveLength(4);
    for (const s of STYLES) {
      expect(THEME_IDENTITIES[s], s).toBeDefined();
      expect(SUGGESTED[s], s).toBeDefined();
    }
  });

  it('pre-React theme script accepts every theme and has a chart preset for each', () => {
    const js = read('public/theme-init.js');
    const list = js.match(/el\.dataset\.style = \[([^\]]+)\]/)?.[1] ?? '';
    const presets = js.match(/var presets = \{([^}]+)\}/)?.[1] ?? '';
    for (const s of STYLES) {
      expect(list, `theme-init list: ${s}`).toContain(`'${s}'`);
      expect(presets, `theme-init preset: ${s}`).toMatch(new RegExp(`(^|[,{])'?${s}'?:`));
    }
  });

  it('every theme has light and dark palettes', () => {
    const css = read('src/styles/palettes.css');
    for (const s of STYLES) {
      expect(css, `palette ${s}`).toContain(`[data-style='${s}']`);
      expect(css, `dark palette ${s}`).toMatch(new RegExp(`\\[data-style='${s}'\\]\\[data-theme='dark'\\]|\\[data-theme='dark'\\]\\[data-style='${s}'\\]`));
    }
  });

  it('moves a saved retired theme to its replacement instead of rejecting the preferences', () => {
    for (const [old, next] of Object.entries(RETIRED_STYLES)) {
      expect(STYLES as readonly string[], old).not.toContain(old);
      const a = AppearanceSchema.parse({ ...DEFAULT_APPEARANCE, style: old, pdfStyle: old });
      expect(a.style).toBe(next);
      expect(a.pdfStyle).toBe(next);
    }
    const js = read('public/theme-init.js');
    const retired = js.match(/var retired = \{([^}]+)\}/)?.[1] ?? '';
    for (const [old, next] of Object.entries(RETIRED_STYLES)) expect(retired, old).toMatch(new RegExp(`'?${old}'?:'${next}'`));
  });

  it('drops per-theme motion settings of retired themes without losing the others', () => {
    const parsed = MotionStoreSchema.safeParse({ themes: { carbon: {}, glass: {} } });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(Object.keys(parsed.data.themes)).toEqual(['glass']);
  });
});
