import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { cn } from '@/utils/cn';
import { onPauseChange, subscribe } from './clock';
import { loadMedia } from './media-store';
import { onThemeChange, readPalette, type MotionPalette } from './palette';
import type { BackgroundStyle, MediaRef, MotionPrefs } from './prefs';
import { isCanvasBackground, RENDERERS, type CanvasBackground } from './renderers';

export interface AnimatedBackgroundProps {
  prefs: MotionPrefs;
  /** Animations allowed (Appearance switch and system reduced-motion). */
  motionAllowed: boolean;
  lowPower: boolean;
  /** Draws another style than prefs.background (live previews). */
  styleOverride?: BackgroundStyle;
  /** Small preview: lower frame rate, blur scaled down, no adaptive quality. */
  preview?: boolean;
  className?: string;
}

/**
 * Background layer of the motion system. It never re-renders with data: drawing happens on a canvas (or CSS layers,
 * or a video) driven by the shared clock, which stops when the window is hidden or out of focus. With animations off
 * or reduced motion requested it shows a still frame of the same background.
 */
export const AnimatedBackground = memo(function AnimatedBackground({ prefs, motionAllowed, lowPower, styleOverride, preview, className }: AnimatedBackgroundProps) {
  const style = styleOverride ?? prefs.background;
  const running = motionAllowed && prefs.animate;
  if (style === 'static') return null;
  const layerStyle: CSSProperties = {
    opacity: prefs.opacity,
    filter: !lowPower && prefs.blur > 0 ? `blur(${preview ? Math.max(1, prefs.blur * 0.25) : prefs.blur}px)` : undefined,
    ['--motion-speed' as string]: String(prefs.speed),
    ['--motion-intensity' as string]: String(prefs.intensity),
  };
  return (
    <div className={cn('wms-motion-layer', className)} aria-hidden data-motion-bg={style}>
      <div className="wms-motion-paint" style={layerStyle}>
        {isCanvasBackground(style) ? (
          <CanvasLayer key={style} name={style} running={running} speed={prefs.speed} intensity={prefs.intensity} low={lowPower} preview={Boolean(preview)} />
        ) : style === 'liquid-glass' ? (
          <LiquidGlass running={running} />
        ) : style === 'custom' ? (
          <CustomMedia media={prefs.customMedia} running={running} speed={prefs.speed} />
        ) : null}
      </div>
    </div>
  );
});

function CanvasLayer({ name, running, speed, intensity, low, preview }: { name: CanvasBackground; running: boolean; speed: number; intensity: number; low: boolean; preview: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useMemo(() => RENDERERS[name](), [name]);
  const live = useRef({ speed, intensity, low });
  live.current = { speed, intensity, low };

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d', { alpha: false });
    if (!el || !ctx) return;
    let palette: MotionPalette = readPalette();
    // A seed so a still frame is never the trivial starting position.
    let t = 41;
    let last: number | null = null;
    let quality = renderer.scale(live.current.low);
    let cost = 0;
    let frames = 0;

    const size = () => {
      const r = el.parentElement?.getBoundingClientRect();
      if (!r || !r.width || !r.height) return false;
      const w = Math.max(16, Math.round(r.width * quality));
      const h = Math.max(16, Math.round(r.height * quality));
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      return true;
    };
    const paint = () => {
      if (!size()) return;
      const start = performance.now();
      renderer.draw(ctx, el.width, el.height, t, palette, { intensity: live.current.intensity, low: live.current.low });
      if (preview || !running) return;
      // Adaptive quality: a background that costs too much per frame lowers its own resolution.
      cost += performance.now() - start;
      if (++frames === 30) {
        if (cost / frames > 7 && quality > 0.14) {
          quality = Math.max(0.12, quality * 0.7);
          size();
        }
        cost = 0;
        frames = 0;
      }
    };

    paint();
    const ro = new ResizeObserver(() => paint());
    if (el.parentElement) ro.observe(el.parentElement);
    const offTheme = onThemeChange(() => {
      palette = readPalette();
      paint();
    });
    let unsubscribe = () => {};
    if (running) {
      const fps = Math.max(6, renderer.fps(live.current.low) * (preview ? 0.6 : 1));
      unsubscribe = subscribe(fps, (seconds) => {
        if (last !== null) t += Math.min(0.25, seconds - last) * live.current.speed;
        last = seconds;
        paint();
      });
    }
    return () => {
      unsubscribe();
      offTheme();
      ro.disconnect();
    };
  }, [renderer, running, preview, low]);

  // Still frames follow intensity and low-power changes at once.
  useEffect(() => {
    if (running) return;
    const el = canvas.current;
    const ctx = el?.getContext('2d', { alpha: false });
    if (el && ctx && el.width > 0) renderer.draw(ctx, el.width, el.height, 41, readPalette(), { intensity, low });
  }, [intensity, low, running, renderer]);

  return <canvas ref={canvas} className="wms-motion-canvas" />;
}

/** Liquid Glass: blurred color bodies and one slow reflection, moved only with GPU transforms (CSS). */
function LiquidGlass({ running }: { running: boolean }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => onPauseChange(setPaused), []);
  return (
    <div className="wms-liquid" data-running={running && !paused ? 'on' : 'off'}>
      <span className="wms-liquid-body wms-liquid-a" />
      <span className="wms-liquid-body wms-liquid-b" />
      <span className="wms-liquid-body wms-liquid-c" />
      <span className="wms-liquid-pane wms-liquid-pane-a" />
      <span className="wms-liquid-pane wms-liquid-pane-b" />
      <span className="wms-liquid-sheen" />
    </div>
  );
}

function CustomMedia({ media, running, speed }: { media: MediaRef | null; running: boolean; speed: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!media) return;
    let alive = true;
    let objectUrl: string | null = null;
    void loadMedia(media.id)
      .then((blob) => {
        if (!alive) return;
        if (!blob) return setMissing(true);
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => alive && setMissing(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl(null);
      setMissing(false);
    };
  }, [media]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.playbackRate = speed;
    return onPauseChange((paused) => {
      if (running && !paused) void v.play().catch(() => {});
      else v.pause();
    });
  }, [url, running, speed]);

  if (!media || missing) return null;
  if (!url) return null;
  return media.kind === 'video' ? (
    <video ref={video} className="wms-motion-media" src={url} muted loop playsInline preload="auto" disablePictureInPicture />
  ) : (
    <img className="wms-motion-media" src={url} alt="" draggable={false} />
  );
}
