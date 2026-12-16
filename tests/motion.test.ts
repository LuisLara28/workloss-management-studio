import { describe, expect, it } from 'vitest';
import { resolveMediaType } from '@/features/motion/media-store';
import { STYLES } from '@/features/appearance/appearance';
import { backgroundColors, estimateContrast, improveContrast, needsFix, paintStrength } from '@/features/motion/contrast';
import { contrast, type MotionPalette } from '@/features/motion/palette';
import { BACKGROUNDS, DEFAULT_MOTION, DEFAULT_STORE, effectivePrefs, MotionPrefsSchema, MotionStoreSchema, showsBackground, SUGGESTED } from '@/features/motion/prefs';
import { RENDERERS } from '@/features/motion/renderers';

const DARK: MotionPalette = {
  base: [14, 22, 21], surface: [24, 38, 36], ink: [233, 242, 239], muted: [150, 172, 166], accent: [94, 210, 170],
  series: [[94, 210, 170], [77, 160, 230], [160, 120, 230], [230, 180, 80], [230, 100, 120]], line: [94, 210, 170], dark: true, key: 'dark',
};
const LIGHT: MotionPalette = {
  base: [244, 246, 248], surface: [255, 255, 255], ink: [22, 25, 28], muted: [90, 100, 112], accent: [77, 114, 240],
  series: [[77, 114, 240], [11, 151, 182], [110, 86, 207], [199, 160, 40], [220, 90, 70]], line: [11, 151, 182], dark: false, key: 'light',
};

describe('motion preferences', () => {
  it('accepts supported extensions when Windows supplies no MIME and rejects unrelated MIME',()=>{
    expect(resolveMediaType('loop.MP4','')).toBe('video/mp4');
    expect(resolveMediaType('loop.webm','application/octet-stream')).toBe('video/webm');
    expect(()=>resolveMediaType('loop.mp4','application/pdf')).toThrow();
    expect(()=>resolveMediaType('loop.exe','')).toThrow();
  });
  it('preserves old media references and defaults new presentation settings',()=>{
    const p=MotionPrefsSchema.parse({background:'custom',customMedia:{id:'old',name:'loop.mp4',kind:'video',mime:'video/mp4',size:100}});
    expect(p.customMedia?.id).toBe('old');expect(p.mediaFit).toBe('cover');expect(p.mediaVeil).toBe(.32);expect(p.mediaEnd).toBeNull();
    expect(MotionPrefsSchema.safeParse({mediaVeil:1.5}).success).toBe(false);
  });
  it('keeps existing themes static and gives Immersive Industrial its own background', () => {
    expect(DEFAULT_MOTION.background).toBe('static');
    expect(DEFAULT_MOTION.glass).toBe(false);
    expect(DEFAULT_STORE.shared).toBe(false);
    for (const style of STYLES) expect(effectivePrefs(DEFAULT_STORE, style).background).toBe(style==='immersive-industrial'?'industrial-landscape':'static');
  });

  it('keeps per-theme settings apart and a shared set for every theme', () => {
    const store = MotionStoreSchema.parse({ themes: { glass: { background: 'aurora' } } });
    expect(effectivePrefs(store, 'glass').background).toBe('aurora');
    expect(effectivePrefs(store, 'swiss').background).toBe('static');
    const shared = MotionStoreSchema.parse({ shared: true, all: { background: 'network' }, themes: { glass: { background: 'aurora' } } });
    expect(effectivePrefs(shared, 'glass').background).toBe('network');
    expect(effectivePrefs(shared, 'swiss').background).toBe('network');
  });

  it('rejects values outside the safe ranges instead of storing them', () => {
    expect(MotionPrefsSchema.safeParse({ cardOpacity: 0.3 }).success).toBe(false);
    expect(MotionPrefsSchema.safeParse({ speed: 5 }).success).toBe(false);
    expect(MotionPrefsSchema.safeParse({ blur: 80 }).success).toBe(false);
    expect(MotionStoreSchema.safeParse({ lowPower: 'sometimes' }).success).toBe(false);
  });

  it('draws the background on every page unless limited to the Overview; settings saved by 1.6.0 read as every page', () => {
    expect(DEFAULT_STORE.pages).toBe('all');
    const saved160 = MotionStoreSchema.parse({ shared: false, all: {}, themes: { glass: { background: 'aurora' } }, lowPower: 'auto', version: 1 });
    expect(saved160.pages).toBe('all');
    for (const path of ['/', '/flame', '/downtime', '/settings']) expect(showsBackground(DEFAULT_STORE, path)).toBe(true);
    const overview = { ...DEFAULT_STORE, pages: 'overview' as const };
    expect(showsBackground(overview, '/')).toBe(true);
    expect(showsBackground(overview, '/downtime')).toBe(false);
    expect(MotionStoreSchema.safeParse({ pages: 'some' }).success).toBe(false);
  });

  it('suggests a procedural background for every theme, never custom media', () => {
    for (const style of STYLES) {
      expect(BACKGROUNDS).toContain(SUGGESTED[style]);
      expect(SUGGESTED[style]).not.toBe('custom');
    }
  });
});

describe('contrast estimate', () => {
  it('a static background leaves the theme contrast unchanged', () => {
    for (const p of [DARK, LIGHT]) {
      const e = estimateContrast(p, { ...DEFAULT_MOTION, background: 'static', glass: true })!;
      expect(e.page).toBeCloseTo(contrast(p.ink, p.base), 6);
      expect(e.card).toBeCloseTo(contrast(p.ink, p.surface), 6);
    }
  });

  it('custom media is not estimated', () => {
    expect(estimateContrast(DARK, { ...DEFAULT_MOTION, background: 'custom' })).toBeNull();
    expect(paintStrength('custom', true, 0.5)).toBeNull();
  });

  it('more color or more transparent cards never raise the estimate', () => {
    for (const p of [DARK, LIGHT]) {
      for (const background of ['aurora', 'liquid-glass', 'topography', 'material', 'network'] as const) {
        const soft = estimateContrast(p, { ...DEFAULT_MOTION, background, intensity: 0.2, opacity: 0.5, glass: true, cardOpacity: 0.95 })!;
        const strong = estimateContrast(p, { ...DEFAULT_MOTION, background, intensity: 1, opacity: 1, glass: true, cardOpacity: 0.55 })!;
        expect(strong.page).toBeLessThanOrEqual(soft.page + 1e-9);
        expect(strong.card).toBeLessThanOrEqual(soft.card + 1e-9);
      }
    }
  });

  it('opaque cards (glass off) keep the theme card contrast whatever the background', () => {
    const e = estimateContrast(LIGHT, { ...DEFAULT_MOTION, background: 'aurora', intensity: 1, opacity: 1, glass: false })!;
    expect(e.card).toBeCloseTo(contrast(LIGHT.ink, LIGHT.surface), 6);
    expect(backgroundColors(LIGHT, { background: 'aurora', intensity: 1, opacity: 1 })!.length).toBe(1 + 2 + LIGHT.series.length);
  });

  it('Improve contrast reaches 4.5:1 for body text from the strongest settings', () => {
    for (const p of [DARK, LIGHT]) {
      for (const background of ['aurora', 'liquid-glass'] as const) {
        const start = { ...DEFAULT_MOTION, background, intensity: 1, opacity: 1, glass: true, cardOpacity: 0.55 };
        const fixed = { ...start, ...improveContrast(p, start) };
        const e = estimateContrast(p, fixed)!;
        expect(needsFix(e)).toBe(false);
        expect(MotionPrefsSchema.safeParse(fixed).success).toBe(true);
      }
    }
  });
});

describe('procedural backgrounds', () => {
  /** A 2D context stand-in that records nothing: enough to run every drawing path without a browser. */
  function fakeContext() {
    const calls = { stroke: 0, fill: 0, fillRect: 0 };
    const ctx = {
      globalCompositeOperation: 'source-over',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      fillRect: () => void calls.fillRect++,
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      arc: () => {},
      stroke: () => void calls.stroke++,
      fill: () => void calls.fill++,
      createRadialGradient: () => ({ addColorStop: () => {} }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
  }

  it('every renderer draws at any time and size, in dark and light, normal and low-performance', () => {
    for (const [name, make] of Object.entries(RENDERERS)) {
      for (const p of [DARK, LIGHT]) {
        for (const low of [false, true]) {
          const r = make();
          const { ctx, calls } = fakeContext();
          for (const t of [0, 41, 1234.5]) r.draw(ctx, 320, 180, t, p, { intensity: 0.55, low });
          expect(calls.fillRect, name).toBeGreaterThan(0);
          expect(r.fps(low)).toBeLessThanOrEqual(24);
          expect(r.scale(low)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('Obsidian Flow renders continuous filled surfaces, not stroked wave lines',()=>{
    for(const palette of [DARK,LIGHT]){
      const {ctx,calls}=fakeContext();
      RENDERERS['obsidian-flow']().draw(ctx,960,540,41,palette,{intensity:.8,low:false});
      expect(calls.fill).toBeGreaterThan(80);
      expect(calls.stroke).toBe(0);
    }
  });
  it('every renderer accepts the scene parameters at their limits', async () => {
    const { SCENE_PARAM_INFO } = await import('@/features/motion/prefs');
    const { DEFAULT_SCENE } = await import('@/features/motion/renderers');
    const lows = Object.fromEntries(Object.entries(SCENE_PARAM_INFO).map(([k, v]) => [k, v.min]));
    const highs = Object.fromEntries(Object.entries(SCENE_PARAM_INFO).map(([k, v]) => [k, v.max]));
    for (const [name, make] of Object.entries(RENDERERS)) {
      for (const scene of [lows, highs]) {
        const { ctx, calls } = fakeContext();
        make().draw(ctx, 640, 360, 41, DARK, { intensity: 0.7, low: false, scene: { ...DEFAULT_SCENE, ...scene } });
        expect(calls.fillRect + calls.fill, name).toBeGreaterThan(0);
      }
    }
  });
  it('Aurora Flow draws layered ribbons and fibres with less geometry in low-power mode', () => {
    const normal=fakeContext(),low=fakeContext();
    RENDERERS.aurora().draw(normal.ctx,960,540,41,DARK,{intensity:.65,low:false});
    RENDERERS.aurora().draw(low.ctx,960,540,41,DARK,{intensity:.65,low:true});
    expect(normal.calls.fill).toBeGreaterThan(low.calls.fill);
    expect(normal.calls.stroke).toBeGreaterThan(low.calls.stroke);
    expect(low.calls.fill).toBeGreaterThan(0);
  });
  it('Material Flow is folded cloth (filled ribbons), not strokes', () => {
    const { ctx, calls } = fakeContext();
    RENDERERS.material().draw(ctx, 960, 540, 41, DARK, { intensity: 0.6, low: false });
    expect(calls.fill).toBeGreaterThan(10);
    expect(calls.stroke).toBe(0);
  });
  it('particle density changes the number of motes drawn', () => {
    const count = (density: number) => {
      const { ctx, calls } = fakeContext();
      RENDERERS['ambient-particles']().draw(ctx, 640, 360, 41, DARK, { intensity: 0.6, low: false, scene: { sceneScale: 1, lightAngle: 135, reflection: 0.5, atmosphere: 0.35, particleDensity: density, depthOfField: 0 } });
      return calls.fillRect;
    };
    expect(count(2)).toBeGreaterThan(count(0.5));
  });
  it.each(['technical-grid','particle-wave'] as const)('%s is opt-in, theme-aware and bounded in low-power mode', name => {
    expect(BACKGROUNDS).toContain(name);
    expect(MotionPrefsSchema.parse({background:name}).background).toBe(name);
    expect(paintStrength(name,true,.5)).toBeNull();
    const normal=fakeContext(),low=fakeContext();
    RENDERERS[name]().draw(normal.ctx,960,540,41,DARK,{intensity:.6,low:false});
    RENDERERS[name]().draw(low.ctx,960,540,41,DARK,{intensity:.6,low:true});
    expect(normal.calls.fill).toBeGreaterThan(0);
    expect(normal.calls.stroke).toBeGreaterThan(0);
    expect(low.calls.fill).toBeLessThan(normal.calls.fill);
    expect(low.calls.fill).toBeGreaterThan(0);
    expect(RENDERERS[name]().fps(true)).toBeLessThan(RENDERERS[name]().fps(false));
  });
  it('low-performance mode never draws at a higher rate or resolution', () => {
    for (const make of Object.values(RENDERERS)) {
      const r = make();
      expect(r.fps(true)).toBeLessThanOrEqual(r.fps(false));
      expect(r.scale(true)).toBeLessThanOrEqual(r.scale(false));
    }
  });
});

describe('Background Studio (1.13.0)', () => {
  it('keeps old settings, gives every background a parameter list and valid built-in presets', async () => {
    const m = await import('@/features/motion/prefs');
    const old = m.MotionPrefsSchema.parse({ background: 'industrial-landscape', speed: 0.8 });
    expect(old.lightAngle).toBe(135);
    expect(old.vignette).toBe(0);
    expect(old.accentInfluence).toBe(0.5);
    for (const b of m.BACKGROUNDS) expect(m.SCENE_PARAMS[b], b).toBeDefined();
    for (const k of Object.keys(m.SCENE_PARAM_INFO) as (keyof typeof m.SCENE_PARAM_INFO)[]) {
      const i = m.SCENE_PARAM_INFO[k];
      expect(m.DEFAULT_MOTION[k]).toBeGreaterThanOrEqual(i.min);
      expect(m.DEFAULT_MOTION[k]).toBeLessThanOrEqual(i.max);
    }
    expect(m.BUILTIN_BACKGROUND_PRESETS.length).toBeGreaterThan(3);
    for (const p of m.BUILTIN_BACKGROUND_PRESETS) expect(m.BUILTIN_BACKGROUND_PATCH[p.id]?.background).toBe(p.settings.background);
    expect(m.MotionPrefsSchema.safeParse({ particleDensity: 3 }).success).toBe(false);
  });

  it('stores background presets and drops damaged ones without losing the rest', async () => {
    const m = await import('@/features/motion/prefs');
    const P = await import('@/utils/named-presets');
    const rules = { builtins: m.BUILTIN_BACKGROUND_PRESETS, max: m.MAX_BACKGROUND_PRESETS, keep: (x: ReturnType<typeof m.MotionPrefsSchema.parse>) => m.MotionPrefsSchema.parse(x) };
    const r = P.save([], rules, 'Late shift', { ...m.DEFAULT_MOTION, background: 'aurora' }, 'x');
    if (!r.ok) throw new Error(r.error);
    expect(P.save(r.list, rules, 'Night shift campus', m.DEFAULT_MOTION).ok).toBe(false);
    const store = m.MotionStoreSchema.parse({ presets: [...r.list, { id: 'bad', name: '', settings: {} }] });
    expect(store.presets.map((p) => p.name)).toEqual(['Late shift']);
  });

  it('profile files carry background settings without local media', async () => {
    const m = await import('@/features/motion/prefs');
    const f = await import('@/features/appearance/profile-file');
    const { DEFAULT_APPEARANCE } = await import('@/features/appearance/appearance');
    const media = { id: 'm1', name: 'plant.mp4', kind: 'video' as const, mime: 'video/mp4', size: 10 };
    const store = m.MotionStoreSchema.parse({ themes: { glass: { background: 'custom', customMedia: media }, dune: { background: 'material', lightAngle: 60 } }, presets: [{ id: 'a', name: 'Mine', settings: { background: 'custom', customMedia: media } }] });
    const parsed = f.parseProfile(f.exportProfile(DEFAULT_APPEARANCE, '1.13.0', new Date(), store));
    if (!parsed.ok) throw new Error(parsed.error);
    const motion = parsed.profile.motion!;
    expect(motion.themes.glass?.background).toBe('static');
    expect(motion.themes.glass?.customMedia).toBeNull();
    expect(motion.themes.dune?.lightAngle).toBe(60);
    expect(motion.presets[0]!.settings.customMedia).toBeNull();
    expect(f.mergeBackgroundPresets(motion.presets, motion.presets)).toHaveLength(1);
  });

  it('accent influence leaves the palette as designed at 50% and neutralises it at 0', async () => {
    const { tunePalette } = await import('@/features/motion/palette');
    expect(tunePalette(DARK, 0.5)).toBe(DARK);
    const neutral = tunePalette(DARK, 0);
    const spread = (c: readonly number[]) => Math.max(...c) - Math.min(...c);
    expect(spread(neutral.accent)).toBeLessThan(spread(DARK.accent));
    expect(neutral.key).not.toBe(DARK.key);
    const strong = tunePalette(DARK, 1);
    expect(strong.series[1]).not.toEqual(DARK.series[1]);
    expect(strong.accent).toEqual(DARK.accent);
  });

  it('GPU scenes declare the uniforms the renderer sets', async () => {
    const { OBSIDIAN_FRAGMENT } = await import('@/features/motion/obsidian-shader');
    const { INDUSTRIAL_FRAGMENT } = await import('@/features/motion/industrial-scene');
    for (const src of [OBSIDIAN_FRAGMENT, INDUSTRIAL_FRAGMENT]) {
      for (const u of ['uCamTime', 'uCamHeight', 'uScale', 'uAmbient', 'uReflect', 'uFog', 'uLight']) expect(src, u).toContain(u);
    }
  });
});
