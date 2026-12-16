import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { PAPER_BACKGROUNDS } from './paper-model';
import { getDb } from '@/database/client';
import { STYLES, useAppearance, type Appearance } from '@/features/appearance/appearance';
import { getRawSetting, setSetting } from '@/repositories/settings.repo';

/**
 * Motion and background preferences (Appearance Studio). Stored like the appearance itself: SQLite setting
 * `ui.motion`, mirrored to localStorage so the first frame is right. Each theme (style) can keep its own settings, or one
 * set can apply to every theme. The defaults keep every theme exactly as it was (Static background, no glass).
 */

export const BACKGROUNDS = ['aurora', 'topography', 'material', 'network', 'liquid-glass', 'obsidian-flow', 'ambient-particles', 'frost', 'industrial-landscape', 'technical-grid', 'particle-wave', ...PAPER_BACKGROUNDS, 'static', 'custom'] as const;
export type BackgroundStyle = (typeof BACKGROUNDS)[number];

export const BACKGROUND_INFO: Record<BackgroundStyle, { label: string; text: string }> = {
  aurora: { label: 'Aurora Flow', text: 'Slow mesh gradients in the theme colors' },
  topography: { label: 'Industrial Topography', text: 'Contour lines drifting like a survey map' },
  material: { label: 'Material Flow', text: 'Soft textile-like waves' },
  network: { label: 'Data Network', text: 'Sparse points and their connections' },
  'liquid-glass': { label: 'Liquid Glass', text: 'Translucent light and soft reflections' },
  'obsidian-flow': {label:'Obsidian Flow',text:'Sculptural obsidian with GPU surface lighting; Canvas fallback in low-power mode or when WebGL is unavailable'},
  'ambient-particles': {label:'Ambient Particles',text:'Soft luminous particles drifting through the theme colors'},
  frost: { label: 'Frost', text: 'Frosted conifers seen from above, drawn on this computer (no photo)' },
  'industrial-landscape': {label:'Industrial Landscape',text:'Conceptual isometric factory with moving logistics and illuminated architecture'},
  'technical-grid': {label:'Technical Grid',text:'Precision engineering grid with sparse scanning traces and illuminated intersections'},
  'particle-wave': {label:'Particle Wave',text:'Layered flowing fields of fine particles with perspective and depth'},
  'paper-mesh': {label:'Paper · Mesh Gradient',text:'Original Paper Shaders fluid gradient'},
  'paper-warp': {label:'Paper · Warp',text:'Original Paper Shaders folded ribbons'},
  'paper-grain': {label:'Paper · Grain Gradient',text:'Original Paper Shaders textured waves'},
  'paper-rays': {label:'Paper · God Rays',text:'Original Paper Shaders atmospheric beams'},
  static: { label: 'Static', text: 'The theme background, no animation' },
  custom: { label: 'Custom media', text: 'Your own MP4, WebM or image, stored on this computer' },
};

/** A background that suits each theme; offered in Appearance Studio, never applied without a choice. */
export const SUGGESTED: Record<Appearance['style'], BackgroundStyle> = {
  glass: 'liquid-glass', studio: 'topography', field: 'topography', swiss: 'static', bento: 'aurora', command: 'network', verdant: 'material', aurora: 'aurora', blueprint: 'topography', 'ember-slate': 'material', dune: 'material', 'immersive-industrial':'industrial-landscape',
  'data-flow': 'network', frosted: 'liquid-glass', carbon: 'obsidian-flow', 'midnight-neon': 'network',
  obsidian: 'obsidian-flow', nordic: 'static', ultraviolet: 'aurora', porcelain: 'static', 'deep-ocean': 'topography', eucalyptus: 'topography', cobalt: 'static', ember: 'ambient-particles',
};

export const MediaRefSchema = z.object({ id: z.string(), name: z.string(), kind: z.enum(['video', 'image']), mime: z.string(), size: z.number(), width:z.number().positive().optional(), height:z.number().positive().optional(), duration:z.number().positive().optional() });
export type MediaRef = z.infer<typeof MediaRefSchema>;

export const MotionPrefsSchema = z.object({
  background: z.enum(BACKGROUNDS).default('static'),
  /** Background animation; off keeps a still frame of the same background. */
  animate: z.boolean().default(true),
  speed: z.number().min(0.25).max(2).default(1),
  intensity: z.number().min(0).max(1).default(0.55),
  /** Opacity of the background layer over the theme canvas. */
  opacity: z.number().min(0).max(1).default(0.85),
  /** Blur of the background layer, px. */
  blur: z.number().min(0).max(40).default(0),
  glass: z.boolean().default(false),
  /** Card opacity when glass is on (text contrast is checked in the studio). */
  cardOpacity: z.number().min(0.55).max(1).default(0.86),
  /** Strength of the hover and selection edge light. */
  glow: z.number().min(0).max(1).default(0.35),
  customMedia: MediaRefSchema.nullable().default(null),
  mediaFit:z.enum(['cover','contain','fill']).default('cover'),
  mediaX:z.number().min(0).max(100).default(50),
  mediaY:z.number().min(0).max(100).default(50),
  mediaVeil:z.number().min(0).max(0.9).default(0.32),
  mediaBrightness:z.number().min(0.5).max(1.5).default(1),
  mediaContrast:z.number().min(0.5).max(1.5).default(1),
  mediaSaturation:z.number().min(0).max(2).default(1),
  mediaStart:z.number().min(0).default(0),
  mediaEnd:z.number().min(0).nullable().default(null),
  // Scene parameters (1.13.0). Defaults keep each background as it was; each background uses the ones that apply to
  // it (SCENE_PARAMS) and ignores the rest.
  cameraSpeed: z.number().min(0).max(2).default(1),
  cameraHeight: z.number().min(-1).max(1).default(0),
  sceneScale: z.number().min(0.6).max(1.6).default(1),
  lightAngle: z.number().min(0).max(360).default(135),
  ambient: z.number().min(0).max(1).default(0.5),
  reflection: z.number().min(0).max(1).default(0.5),
  atmosphere: z.number().min(0).max(1).default(0.35),
  particleDensity: z.number().min(0.25).max(2).default(1),
  depthOfField: z.number().min(0).max(1).default(0),
  vignette: z.number().min(0).max(1).default(0),
  /** How much the theme accent colours the scene: 0 neutral, 0.5 as designed, 1 strongly tinted. */
  accentInfluence: z.number().min(0).max(1).default(0.5),
});
export type MotionPrefs = z.infer<typeof MotionPrefsSchema>;
export const DEFAULT_MOTION: MotionPrefs = MotionPrefsSchema.parse({});

export type SceneParam = 'cameraSpeed' | 'cameraHeight' | 'sceneScale' | 'lightAngle' | 'ambient' | 'reflection' | 'atmosphere' | 'particleDensity' | 'depthOfField' | 'vignette' | 'accentInfluence';
export const SCENE_PARAM_INFO: Record<SceneParam, { label: string; min: number; max: number; step: number; format: (v: number) => string }> = {
  cameraSpeed: { label: 'Camera speed', min: 0, max: 2, step: 0.05, format: (v) => `${v.toFixed(2)}×` },
  cameraHeight: { label: 'Camera height', min: -1, max: 1, step: 0.05, format: (v) => (v === 0 ? 'Default' : v > 0 ? `+${Math.round(v * 100)}` : `${Math.round(v * 100)}`) },
  sceneScale: { label: 'Scene scale', min: 0.6, max: 1.6, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  lightAngle: { label: 'Light direction', min: 0, max: 360, step: 5, format: (v) => `${Math.round(v)}°` },
  ambient: { label: 'Ambient light', min: 0, max: 1, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  reflection: { label: 'Reflections', min: 0, max: 1, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  atmosphere: { label: 'Atmosphere', min: 0, max: 1, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  particleDensity: { label: 'Particle density', min: 0.25, max: 2, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
  depthOfField: { label: 'Depth of field', min: 0, max: 1, step: 0.05, format: (v) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`) },
  vignette: { label: 'Vignette', min: 0, max: 1, step: 0.05, format: (v) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`) },
  accentInfluence: { label: 'Accent influence', min: 0, max: 1, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
};
/** Scene parameters each background actually uses (only these are shown for it). */
export const SCENE_PARAMS: Record<BackgroundStyle, SceneParam[]> = {
  aurora: ['atmosphere', 'accentInfluence', 'vignette'],
  topography: ['sceneScale', 'accentInfluence', 'vignette'],
  material: ['lightAngle', 'reflection', 'sceneScale', 'accentInfluence', 'vignette'],
  network: ['particleDensity', 'accentInfluence', 'vignette'],
  'liquid-glass': ['lightAngle', 'reflection', 'accentInfluence', 'vignette'],
  'obsidian-flow': ['cameraSpeed', 'cameraHeight', 'sceneScale', 'lightAngle', 'ambient', 'reflection', 'atmosphere', 'accentInfluence', 'vignette'],
  'ambient-particles': ['particleDensity', 'depthOfField', 'atmosphere', 'accentInfluence', 'vignette'],
  frost: ['sceneScale', 'atmosphere', 'particleDensity', 'vignette'],
  'industrial-landscape': ['cameraSpeed', 'cameraHeight', 'sceneScale', 'lightAngle', 'ambient', 'reflection', 'atmosphere', 'accentInfluence', 'vignette'],
  'technical-grid': ['sceneScale','particleDensity','atmosphere','accentInfluence','vignette'],
  'particle-wave': ['sceneScale','particleDensity','atmosphere','depthOfField','accentInfluence','vignette'],
  'paper-mesh':['sceneScale','atmosphere','accentInfluence','vignette'],
  'paper-warp':['sceneScale','accentInfluence','vignette'],
  'paper-grain':['sceneScale','atmosphere','accentInfluence','vignette'],
  'paper-rays':['sceneScale','atmosphere','accentInfluence','vignette'],
  static: [],
  custom: ['vignette'],
};

/** Background presets the user saves (background, motion and scene settings; custom media stays a local reference). */
export const MAX_BACKGROUND_PRESETS = 40;
export const BackgroundPresetSchema = z.object({ id: z.string().min(1).max(48), name: z.string().trim().min(1).max(60), settings: MotionPrefsSchema });
export type BackgroundPreset = z.infer<typeof BackgroundPresetSchema>;
/** Built-in starting points; read-only, can be applied or duplicated. */
const BUILTIN_PATCHES = ([
  ['Night shift campus', { background: 'industrial-landscape', ambient: 0.3, atmosphere: 0.55, lightAngle: 220, cameraSpeed: 0.6, vignette: 0.35 }],
  ['Daylight campus', { background: 'industrial-landscape', ambient: 0.75, atmosphere: 0.25, lightAngle: 120, cameraHeight: 0.3 }],
  ['Obsidian studio', { background: 'obsidian-flow', reflection: 0.8, ambient: 0.35, vignette: 0.3, accentInfluence: 0.3 }],
  ['Quiet particles', { background: 'ambient-particles', particleDensity: 0.6, depthOfField: 0.6, speed: 0.6 }],
  ['Satin', { background: 'material', reflection: 0.75, lightAngle: 60, intensity: 0.5 }],
  ['Frosted forest', { background: 'frost', atmosphere: 0.45, sceneScale: 1, particleDensity: 0.6, vignette: 0.35 }],
  ['Precision grid', {background:'technical-grid',sceneScale:1.1,particleDensity:0.8,atmosphere:0.25,speed:0.65,intensity:0.5}],
  ['Quiet wave', {background:'particle-wave',particleDensity:0.9,depthOfField:0.35,atmosphere:0.45,speed:0.6,intensity:0.55}],
  ['Paper · Quiet mesh',{background:'paper-mesh',speed:.6,intensity:.48,atmosphere:.18}],
  ['Paper · Satin warp',{background:'paper-warp',speed:.5,intensity:.55}],
  ['Paper · Grain waves',{background:'paper-grain',speed:.45,intensity:.55,atmosphere:.3}],
  ['Paper · Studio rays',{background:'paper-rays',speed:.5,intensity:.5,atmosphere:.3}],
  ['Polar aurora', { background: 'aurora', atmosphere: 0.7, accentInfluence: 0.75, intensity: 0.7 }],
] as const).map(([name, patch]) => ({ id: `builtin:${name.toLowerCase().replace(/\W+/g, '-')}`, name, patch: patch as Partial<MotionPrefs> }));
/**
 * Built-in starting points; read-only, can be applied or duplicated. Applying one changes only the background, motion
 * and scene settings it names, so glass cards, opacity and media stay as the user set them.
 */
export const BUILTIN_BACKGROUND_PATCH: Readonly<Record<string, Partial<MotionPrefs>>> = Object.fromEntries(BUILTIN_PATCHES.map((b) => [b.id, b.patch]));
export const BUILTIN_BACKGROUND_PRESETS: BackgroundPreset[] = BUILTIN_PATCHES.map((b) => ({ id: b.id, name: b.name, settings: MotionPrefsSchema.parse(b.patch) }));

export const MotionStoreSchema = z.object({
  /** One set of settings for every theme (true) or one per theme (false). */
  shared: z.boolean().default(false),
  all: MotionPrefsSchema.default(DEFAULT_MOTION),
  // Entries for retired styles are dropped instead of failing the whole record.
  themes: z.preprocess((v) => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => (STYLES as readonly string[]).includes(k))) : v), z.partialRecord(z.enum(STYLES), MotionPrefsSchema)).default({}),
  /** Low-performance mode: auto (detected), on or off. */
  lowPower: z.enum(['auto', 'on', 'off']).default('auto'),
  /** Saved background presets; damaged entries are dropped one by one. */
  presets: z.preprocess((v) => (Array.isArray(v) ? v.filter((p) => BackgroundPresetSchema.safeParse(p).success).slice(0, MAX_BACKGROUND_PRESETS) : v), z.array(BackgroundPresetSchema)).default([]),
  /** Where the background is drawn: every page (1.7.0 default) or the Overview only. */
  pages: z.enum(['all', 'overview']).default('all'),
  version: z.literal(1).default(1),
});
export type MotionStore = z.infer<typeof MotionStoreSchema>;
export const DEFAULT_STORE: MotionStore = MotionStoreSchema.parse({});

/**
 * Motion settings for an appearance profile file: custom media only exists on this computer, so references to it are
 * dropped (a background that used it falls back to Static).
 */
export function portableMotion(store: MotionStore): MotionStore {
  const strip = (p: MotionPrefs): MotionPrefs => (p.customMedia ? { ...p, customMedia: null, background: p.background === 'custom' ? 'static' : p.background } : p);
  return {
    ...store,
    all: strip(store.all),
    themes: Object.fromEntries(Object.entries(store.themes).map(([k, v]) => [k, strip(v!)])),
    presets: store.presets.map((p) => ({ ...p, settings: strip(p.settings) })),
  };
}

export const MOTION_SETTING_KEY = 'ui.motion';
const LOCAL_KEY = 'wms.motion';

/** Pages that draw the motion background when it is limited to the Overview (Background and motion › Show on). */
export const MOTION_ROUTES = ['/'] as const;
export function showsBackground(store: MotionStore, pathname: string): boolean {
  return store.pages === 'all' || (MOTION_ROUTES as readonly string[]).includes(pathname);
}

export function effectivePrefs(store: MotionStore, style: Appearance['style']): MotionPrefs {
  if (store.shared) return store.all;
  const own = store.themes[style];
  if (own) return own;
  // Immersive Industrial is defined by its scene. Every other theme starts on Static: a suggested background is
  // offered in Background Studio, never switched on without the user.
  // Closer camera and some haze: the campus fills the frame at dusk, like an architectural night view.
  if (style === 'immersive-industrial') return { ...DEFAULT_MOTION, background: 'industrial-landscape', opacity: 0.9, intensity: 0.65, speed: 0.85, sceneScale: 1.3, atmosphere: 0.45 };
  return DEFAULT_MOTION;
}

function readLocal(): MotionStore {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    const parsed = MotionStoreSchema.safeParse(raw ? JSON.parse(raw) : null);
    return parsed.success ? parsed.data : DEFAULT_STORE;
  } catch {
    return DEFAULT_STORE;
  }
}

/** Weak or busy hardware: few cores or little memory (Chromium reports deviceMemory). */
export function detectLowPower(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4;
}

/** Writes the motion switches and variables on <html>; consumed by styles/motion.css. */
export function applyMotion(p: MotionPrefs, lowPower: boolean): void {
  const el = document.documentElement;
  el.dataset.motionLow = lowPower ? 'on' : 'off';
  el.style.setProperty('--motion-card-opacity', String(p.cardOpacity));
  el.style.setProperty('--motion-glow', String(p.glow));
  el.style.setProperty('--motion-bg-opacity', String(p.opacity));
  el.style.setProperty('--motion-bg-blur', `${lowPower ? 0 : p.blur}px`);
}

interface MotionCtx {
  store: MotionStore;
  /** Settings of the active theme (or the shared ones). */
  prefs: MotionPrefs;
  style: Appearance['style'];
  /** Low-performance mode in effect (manual, or detected when on Auto). */
  lowPower: boolean;
  /** Animations allowed at all: the Appearance animations switch and the system reduced-motion setting. */
  motionAllowed: boolean;
  update: (patch: Partial<MotionPrefs>) => void;
  setShared: (shared: boolean) => void;
  setLowPower: (v: MotionStore['lowPower']) => void;
  setPages: (v: MotionStore['pages']) => void;
  setPresets: (presets: BackgroundPreset[]) => void;
  /** Replaces the whole store (appearance profile import). */
  replaceStore: (store: MotionStore) => void;
  /** Back to the defaults for the active theme (or the shared set). */
  resetCurrent: () => void;
  resetAll: () => void;
}
const Ctx = createContext<MotionCtx | null>(null);

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

export function MotionProvider({ children }: { children: ReactNode }) {
  const { appearance } = useAppearance();
  const [store, setStore] = useState<MotionStore>(readLocal);
  const reduced = useReducedMotion();
  const [detected] = useState(detectLowPower);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const stored = MotionStoreSchema.safeParse(await getRawSetting(await getDb(), MOTION_SETTING_KEY));
        if (alive && stored.success) setStore(stored.data);
      } catch {
        /* database not ready: keep the local copy */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const lowPower = store.lowPower === 'on' || (store.lowPower === 'auto' && detected);
  const prefs = effectivePrefs(store, appearance.style);

  useEffect(() => {
    applyMotion(prefs, lowPower);
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(store));
    } catch {
      /* storage unavailable */
    }
  }, [store, prefs, lowPower]);

  // Sliders change the store on every step; the database gets the settled value once dragging pauses.
  const pending = useRef<{ timer: number; next: MotionStore } | null>(null);
  const flush = useCallback(() => {
    const job = pending.current;
    if (!job) return;
    window.clearTimeout(job.timer);
    pending.current = null;
    void (async () => {
      try {
        await setSetting(await getDb(), MOTION_SETTING_KEY, job.next);
      } catch {
        /* kept locally; saved again on the next change */
      }
    })();
  }, []);
  const commit = useCallback(
    (next: MotionStore) => {
      setStore(next);
      if (pending.current) window.clearTimeout(pending.current.timer);
      pending.current = { next, timer: window.setTimeout(flush, 350) };
    },
    [flush],
  );
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  const value = useMemo<MotionCtx>(() => {
    const style = appearance.style;
    const write = (p: MotionPrefs) => commit(store.shared ? { ...store, all: p } : { ...store, themes: { ...store.themes, [style]: p } });
    return {
      store, prefs, style, lowPower,
      motionAllowed: appearance.animations && !reduced,
      update: (patch) => write(MotionPrefsSchema.parse({ ...prefs, ...patch })),
      setShared: (shared) => commit({ ...store, shared, all: shared && !store.shared ? prefs : store.all }),
      setLowPower: (v) => commit({ ...store, lowPower: v }),
      setPages: (v) => commit({ ...store, pages: v }),
      setPresets: (presets) => commit({ ...store, presets }),
      replaceStore: (next) => commit(MotionStoreSchema.parse(next)),
      resetCurrent: () => write(DEFAULT_MOTION),
      resetAll: () => commit(DEFAULT_STORE),
    };
  }, [store, prefs, appearance.style, appearance.animations, reduced, lowPower, commit]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMotion(): MotionCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useMotion outside MotionProvider');
  return ctx;
}

/** Outside the provider (tests, exports): motion off. */
export function useMotionOptional(): MotionCtx | null {
  return useContext(Ctx);
}
