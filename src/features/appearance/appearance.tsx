import { MotionConfig } from 'motion/react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { BAR_STYLES, effectiveCharts } from './theme-identities';
import { COMPONENT_SCOPES, DEFAULT_MATERIAL, MATERIAL_KEYS, MaterialPresetSchema, MaterialSchema, MAX_PRESETS, effectiveMaterials, materialVariables, pickMaterial } from './material-settings';
export { MATERIALS } from './material-settings';
import { getDb } from '@/database/client';
import { DASHBOARD_PRESETS } from '@/features/dashboard/layout';
import { getRawSetting, setSetting } from '@/repositories/settings.repo';

/**
 * Appearance preferences. Both styles share every page and component: a style only switches design
 * tokens (CSS variables on <html>) and the navigation frame (single sidebar or icon rail + context panel).
 * Stored in SQLite (setting `ui.appearance`) and mirrored to localStorage so the first paint is already right.
 */
export const STYLES = ['immersive-industrial', 'obsidian', 'nordic', 'ultraviolet', 'porcelain', 'deep-ocean', 'eucalyptus', 'cobalt', 'ember', 'glass', 'studio', 'field', 'data-flow', 'swiss', 'bento', 'command', 'frosted', 'verdant', 'carbon', 'aurora', 'blueprint', 'ember-slate', 'dune', 'midnight-neon'] as const;
/**
 * Styles that no longer exist move to the closest one, here and in public/theme-init.js. Every style ever shipped is
 * available again (1.18.0), so the map is empty; it stays for future renames.
 */
export const RETIRED_STYLES: Readonly<Record<string, (typeof STYLES)[number]>> = {};
export const currentStyle = (v: unknown): unknown => (typeof v === 'string' && Object.hasOwn(RETIRED_STYLES, v) ? RETIRED_STYLES[v] : v);
/** 'theme' takes the accent of the style's own palette (styles/palettes.css); the others are fixed colours. */
export const ACCENTS = ['theme', 'blue', 'ink', 'lime', 'violet', 'cyan'] as const;
export const DENSITIES = ['comfortable', 'compact', 'spacious'] as const;

export { BAR_STYLES };
export const LINE_STYLES = ['straight', 'smooth'] as const;
export const HERO_STYLES = ['area', 'bar', 'dots', 'line', 'matrix'] as const;

export const PRINT_MATERIALS = ['theme', 'flat', 'glass', 'neumorphism', 'soft-matte', 'brushed-metal'] as const;

export const AppearanceSchema = z.object({
  ...MaterialSchema.shape,
  /** Saved material presets (Material Studio). */
  materialPresets: z.array(MaterialPresetSchema).max(MAX_PRESETS).default([]),
  /** When on, each theme keeps its own material settings in materialProfiles. */
  materialPerTheme: z.boolean().default(false),
  materialProfiles: z.record(z.string(), MaterialSchema).default({}),
  pdfMode: z.enum(['light', 'dark', 'active']).default('light'),
  pdfMaterial: z.enum(PRINT_MATERIALS).default('theme'),
  workspaceLayout: z.enum(['theme','classic','immersive']).default('theme'),
  pdfStyle: z.preprocess(currentStyle, z.enum(['active', ...STYLES])).default('active'),
  pdfCharts: z.enum(['current','theme','custom']).default('current'),
  /** Print-only chart treatments, used when pdfCharts is 'custom'. 'theme' keeps the print theme's preset. */
  pdfBarStyle: z.enum(['theme', ...BAR_STYLES]).default('theme'),
  pdfLineStyle: z.enum(['theme', ...LINE_STYLES]).default('theme'),
  pdfTrend: z.enum(['theme', 'bars', 'area', 'points', 'lollipop']).default('theme'),
  pdfLabels: z.enum(['smart', 'all', 'none']).default('smart'),
  pdfDensity: z.enum(DENSITIES).default('comfortable'),
  pdfProfile: z.enum(['executive', 'detailed']).default('executive'),
  chartMode: z.enum(['theme','custom']).default('theme'),
  barStyle: z.enum(BAR_STYLES).default('gradient'),
  lineStyle: z.enum(LINE_STYLES).default('smooth'),
  heroStyle: z.enum(HERO_STYLES).default('area'),
  style: z.preprocess(currentStyle, z.enum(STYLES)),
  accent: z.enum(ACCENTS),
  density: z.enum(DENSITIES),
  /** Width of the main sidebar (Studio) or of the context panel (Field), in px. */
  sidebarWidth: z.number().int().min(200).max(320),
  animations: z.boolean(),
  /** Layout the Overview starts from and returns to on Reset. */
  dashboardLayout: z.enum(DASHBOARD_PRESETS).default('standard'),
  /** Design revision the preferences were saved under; older ones move once to the current default style. */
  revision: z.number().int().default(1),
});
export type Appearance = z.infer<typeof AppearanceSchema>;

export const STYLE_DEFAULTS: Record<Appearance['style'], Pick<Appearance, 'accent' | 'density' | 'sidebarWidth'>> = {
  glass: { accent: 'theme', density: 'comfortable', sidebarWidth: 240 },
  studio: { accent: 'theme', density: 'comfortable', sidebarWidth: 232 },
  field: { accent: 'theme', density: 'compact', sidebarWidth: 248 },
  swiss: { accent: 'theme', density: 'spacious', sidebarWidth: 232 },
  bento: { accent: 'theme', density: 'comfortable', sidebarWidth: 240 },
  command: { accent: 'theme', density: 'compact', sidebarWidth: 224 },
  verdant: { accent: 'theme', density: 'comfortable', sidebarWidth: 224 },
  aurora: { accent: 'theme', density: 'comfortable', sidebarWidth: 224 },
  'blueprint': { accent: 'theme', density: 'comfortable', sidebarWidth: 224 },
  'ember-slate': { accent: 'theme', density: 'comfortable', sidebarWidth: 224 },
  'dune': { accent: 'theme', density: 'comfortable', sidebarWidth: 224 },
  'immersive-industrial': { accent: 'theme', density: 'comfortable', sidebarWidth: 232 },
  'data-flow': { accent: 'theme', density: 'comfortable', sidebarWidth: 240 },
  carbon: { accent: 'theme', density: 'comfortable', sidebarWidth: 224 },
  frosted: { accent: 'theme', density: 'comfortable', sidebarWidth: 224 },
  'midnight-neon': { accent: 'theme', density: 'comfortable', sidebarWidth: 224 },
  obsidian: { accent: 'theme', density: 'comfortable', sidebarWidth: 232 },
  nordic: { accent: 'theme', density: 'spacious', sidebarWidth: 232 },
  ultraviolet: { accent: 'theme', density: 'comfortable', sidebarWidth: 232 },
  porcelain: { accent: 'theme', density: 'spacious', sidebarWidth: 232 },
  'deep-ocean': { accent: 'theme', density: 'compact', sidebarWidth: 224 },
  eucalyptus: { accent: 'theme', density: 'comfortable', sidebarWidth: 232 },
  cobalt: { accent: 'theme', density: 'comfortable', sidebarWidth: 232 },
  ember: { accent: 'theme', density: 'comfortable', sidebarWidth: 232 },
};
/**
 * Revision 2 (version 1.1.0) introduced Glass as the default style. Revision 3 gave every style its own palette
 * and the Theme accent, which follows it.
 */
export const APPEARANCE_REVISION = 3;
export const DEFAULT_APPEARANCE: Appearance = { style: 'glass', ...STYLE_DEFAULTS.glass, workspaceLayout: 'theme', ...DEFAULT_MATERIAL, materialPresets: [], materialPerTheme: false, materialProfiles: {}, pdfMode: 'light', pdfMaterial: 'theme', pdfStyle: 'active', pdfCharts: 'current', pdfBarStyle: 'theme', pdfLineStyle: 'theme', pdfTrend: 'theme', pdfLabels: 'smart', pdfDensity: 'comfortable', pdfProfile: 'executive', chartMode: 'theme', barStyle: 'gradient', lineStyle: 'smooth', heroStyle: 'area', animations: true, dashboardLayout: 'standard', revision: APPEARANCE_REVISION };

/**
 * Preferences saved under an older design revision are moved once (same rule as public/theme-init.js):
 * before revision 2 to the default style; from revision 2 the chosen style, density and layout are kept and the
 * accent becomes Theme, so the interface matches the palette of the style.
 */
export function upgradeAppearance(a: Appearance): Appearance {
  if (a.revision >= APPEARANCE_REVISION) return a;
  if (a.revision < 2) return { ...a, style: DEFAULT_APPEARANCE.style, ...STYLE_DEFAULTS[DEFAULT_APPEARANCE.style], revision: APPEARANCE_REVISION };
  return { ...a, accent: 'theme', revision: APPEARANCE_REVISION };
}

/**
 * Applies a change. With per-theme materials on, any material change (and switching the option on) is also stored
 * as the active theme's profile.
 */
export function nextAppearance(a: Appearance, patch: Partial<Appearance>): Appearance {
  const next = AppearanceSchema.parse({ ...a, ...patch });
  if (!next.materialPerTheme) return next;
  const touched = (patch.materialPerTheme === true && !a.materialPerTheme) || MATERIAL_KEYS.some((k) => k in patch);
  return touched ? { ...next, materialProfiles: { ...next.materialProfiles, [next.style]: pickMaterial(next) } } : next;
}

/**
 * Switches style with its default accent, density and width. With per-theme materials on, the current materials are
 * kept for the theme being left and the new theme's profile is loaded (the theme's own look if it has none yet).
 */
export function switchStyle(a: Appearance, style: Appearance['style']): Appearance {
  const next = { ...a, style, ...STYLE_DEFAULTS[style] };
  if (!a.materialPerTheme) return next;
  const profiles = { ...a.materialProfiles, [a.style]: pickMaterial(a) };
  return { ...next, ...(profiles[style] ?? DEFAULT_MATERIAL), materialProfiles: profiles };
}

export const SETTING_KEY = 'ui.appearance';
const LOCAL_KEY = 'wms.appearance';

function readLocal(): Appearance {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    const parsed = AppearanceSchema.safeParse(raw ? JSON.parse(raw) : null);
    return parsed.success ? upgradeAppearance(parsed.data) : DEFAULT_APPEARANCE;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

/** Writes the tokens' switches on <html>. Same logic as public/theme-init.js, which runs before React. */
export function applyAppearance(a: Appearance): void {
  const el = document.documentElement;
  el.dataset.style = a.style;
  el.dataset.material = a.material;
  const materials=effectiveMaterials(a);
  el.dataset.materialCards=materials.cards;
  el.dataset.materialKpis=materials.kpis;
  el.dataset.materialControls=materials.controls;
  for (const scope of COMPONENT_SCOPES) el.dataset[`material${scope[0]!.toUpperCase()}${scope.slice(1)}`] = materials[scope];
  el.dataset.materialRelief=a.materialRelief;
  for(const [name,value] of Object.entries(materialVariables(a)))el.style.setProperty(name,value);
  el.dataset.accent = a.accent;
  el.dataset.density = a.density;
  const chart = effectiveCharts(a);
  el.dataset.barStyle = chart.barStyle;
  el.dataset.lineStyle = chart.lineStyle;
  el.dataset.motion = a.animations ? 'on' : 'off';
  el.style.setProperty('--sidebar-w', `${a.sidebarWidth}px`);
}

interface AppearanceCtx {
  appearance: Appearance;
  update: (patch: Partial<Appearance>) => void;
  /** Switches style and applies its default accent, density and width. */
  setStyle: (style: Appearance['style']) => void;
  reset: () => void;
}

const Ctx = createContext<AppearanceCtx | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearance] = useState<Appearance>(readLocal);

  // The database is the source of truth; the local copy only avoids a flash at start-up.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const stored = AppearanceSchema.safeParse(await getRawSetting(await getDb(), SETTING_KEY));
        if (alive && stored.success) {
          const next = upgradeAppearance(stored.data);
          applyAppearance(next);
          setAppearance(next);
          if (next !== stored.data) await setSetting(await getDb(), SETTING_KEY, next);
        }
      } catch {
        /* database not ready: keep the local copy */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    applyAppearance(appearance);
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(appearance));
    } catch {
      /* storage unavailable: preferences still apply for this session */
    }
  }, [appearance]);

  const persist = useCallback((next: Appearance) => {
    void (async () => {
      try {
        await setSetting(await getDb(), SETTING_KEY, next);
      } catch {
        /* kept locally; saved again on the next change */
      }
    })();
  }, []);

  const value = useMemo<AppearanceCtx>(() => {
    const commit = (next: Appearance) => {
      applyAppearance(next);
      setAppearance(next);
      persist(next);
    };
    return {
      appearance: { ...appearance, ...effectiveCharts(appearance) },
      update: (patch) => commit(nextAppearance(appearance, patch)),
      setStyle: (style) => commit(switchStyle(appearance, style)),
      reset: () => commit(DEFAULT_APPEARANCE),
    };
  }, [appearance, persist]);

  return (
    <Ctx.Provider value={value}>
      <MotionConfig reducedMotion={appearance.animations ? 'user' : 'always'}>{children}</MotionConfig>
    </Ctx.Provider>
  );
}

/** Bar treatment of the charts; outside the provider (tests, exports) it reads the switch on <html>. */
export function useBarStyle(): Appearance['barStyle'] {
  const ctx = useContext(Ctx);
  if (ctx) return ctx.appearance.barStyle;
  const v = typeof document !== 'undefined' ? document.documentElement.dataset.barStyle : undefined;
  return (BAR_STYLES as readonly string[]).includes(v ?? '') ? (v as Appearance['barStyle']) : 'gradient';
}

export function useAppearance(): AppearanceCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAppearance outside AppearanceProvider');
  return ctx;
}
