import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { getDb } from '@/database/client';
import { STYLES, useAppearance, type Appearance } from '@/features/appearance/appearance';
import { getRawSetting, setSetting } from '@/repositories/settings.repo';

/**
 * Motion and background preferences (Appearance Studio). Stored like the appearance itself: SQLite setting
 * `ui.motion`, mirrored to localStorage so the first frame is right. Each theme (style) can keep its own settings, or one
 * set can apply to every theme. The defaults keep every theme exactly as it was (Static background, no glass).
 */

export const BACKGROUNDS = ['aurora', 'topography', 'material', 'network', 'liquid-glass', 'obsidian-flow', 'ambient-particles', 'industrial-landscape', 'static', 'custom'] as const;
export type BackgroundStyle = (typeof BACKGROUNDS)[number];

export const BACKGROUND_INFO: Record<BackgroundStyle, { label: string; text: string }> = {
  aurora: { label: 'Aurora Flow', text: 'Slow mesh gradients in the theme colors' },
  topography: { label: 'Industrial Topography', text: 'Contour lines drifting like a survey map' },
  material: { label: 'Material Flow', text: 'Soft textile-like waves' },
  network: { label: 'Data Network', text: 'Sparse points and their connections' },
  'liquid-glass': { label: 'Liquid Glass', text: 'Translucent light and soft reflections' },
  'obsidian-flow': {label:'Obsidian Flow',text:'Sculptural obsidian with GPU surface lighting; Canvas fallback in low-power mode or when WebGL is unavailable'},
  'ambient-particles': {label:'Ambient Particles',text:'Soft luminous particles drifting through the theme colors'},
  'industrial-landscape': {label:'Industrial Landscape',text:'Conceptual isometric factory with moving logistics and illuminated architecture'},
  static: { label: 'Static', text: 'The theme background, no animation' },
  custom: { label: 'Custom media', text: 'Your own MP4, WebM or image, stored on this computer' },
};

/** A background that suits each theme; offered in Appearance Studio, never applied without a choice. */
export const SUGGESTED: Record<Appearance['style'], BackgroundStyle> = {
  glass: 'liquid-glass', studio: 'topography', field: 'topography', swiss: 'static', bento: 'aurora', command: 'network', verdant: 'material', aurora: 'aurora', blueprint: 'topography', 'ember-slate': 'material', dune: 'material', 'immersive-industrial':'industrial-landscape',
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
});
export type MotionPrefs = z.infer<typeof MotionPrefsSchema>;
export const DEFAULT_MOTION: MotionPrefs = MotionPrefsSchema.parse({});

export const MotionStoreSchema = z.object({
  /** One set of settings for every theme (true) or one per theme (false). */
  shared: z.boolean().default(false),
  all: MotionPrefsSchema.default(DEFAULT_MOTION),
  // Entries for retired styles are dropped instead of failing the whole record.
  themes: z.preprocess((v) => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => (STYLES as readonly string[]).includes(k))) : v), z.partialRecord(z.enum(STYLES), MotionPrefsSchema)).default({}),
  /** Low-performance mode: auto (detected), on or off. */
  lowPower: z.enum(['auto', 'on', 'off']).default('auto'),
  /** Where the background is drawn: every page (1.7.0 default) or the Overview only. */
  pages: z.enum(['all', 'overview']).default('all'),
  version: z.literal(1).default(1),
});
export type MotionStore = z.infer<typeof MotionStoreSchema>;
export const DEFAULT_STORE: MotionStore = MotionStoreSchema.parse({});

export const MOTION_SETTING_KEY = 'ui.motion';
const LOCAL_KEY = 'wms.motion';

/** Pages that draw the motion background when it is limited to the Overview (Background and motion › Show on). */
export const MOTION_ROUTES = ['/'] as const;
export function showsBackground(store: MotionStore, pathname: string): boolean {
  return store.pages === 'all' || (MOTION_ROUTES as readonly string[]).includes(pathname);
}

export function effectivePrefs(store: MotionStore, style: Appearance['style']): MotionPrefs {
  return store.shared ? store.all : (store.themes[style] ?? (style==='immersive-industrial'?{...DEFAULT_MOTION,background:'industrial-landscape',opacity:.9,intensity:.65,speed:.85}:DEFAULT_MOTION));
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
