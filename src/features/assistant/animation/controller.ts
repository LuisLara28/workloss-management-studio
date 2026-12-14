import type { MoriAnimation } from '../character/MoriCharacter';

/**
 * Life of the character between state changes (brief sections 9 and 10): irregular blinks, eyes that follow the
 * pointer, a glance now and then, and pausing when the window is hidden or not focused. It writes data attributes and
 * CSS variables on the SVG element directly, so none of it re-renders React.
 */

/** Seconds between blinks: irregular, mostly 2.5 to 6.5 s, sometimes a quick double blink (returned as two delays). */
export function nextBlinkDelays(rand: () => number = Math.random): number[] {
  const gap = 2500 + rand() * 4000 + (rand() < 0.2 ? rand() * 3000 : 0);
  return rand() < 0.12 ? [gap, 260 + rand() * 120] : [gap];
}

/** How long the lids stay closed, 150 to 230 ms. */
export const blinkLength = (rand: () => number = Math.random) => 150 + rand() * 80;

/** What the user and the system allow. Static mode and system reduced motion always win. */
export function animationMode(o: { enabled: boolean; staticMode: boolean; systemReduced: boolean; lowPower?: boolean }): MoriAnimation {
  if (o.staticMode || !o.enabled) return 'off';
  if (o.systemReduced) return 'reduced';
  return 'on';
}

/** Pupil offset toward a point, in viewBox units, limited to `max`. */
export function gazeOffset(eye: { x: number; y: number }, target: { x: number; y: number }, reach: number, max = 2.2): { x: number; y: number } {
  const dx = target.x - eye.x;
  const dy = target.y - eye.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return { x: 0, y: 0 };
  const k = (Math.min(d, reach) / reach) * max;
  return { x: (dx / d) * k, y: (dy / d) * k };
}

export interface LifeOptions {
  mode: MoriAnimation;
  blink: boolean;
  track: boolean;
  pauseUnfocused: boolean;
}

/** Starts blinking, gaze and pause handling on one character; returns the cleanup. */
export function startLife(el: SVGSVGElement, o: LifeOptions): () => void {
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => { const t = window.setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
  let alive = true;
  let frame = 0;
  let lastMove = 0;
  const setGaze = (x: number, y: number) => { el.style.setProperty('--mori-tx', `${x.toFixed(2)}px`); el.style.setProperty('--mori-ty', `${y.toFixed(2)}px`); };
  const paused = () => el.dataset.paused === 'on';

  const blinkLoop = () => {
    if (!alive) return;
    const delays = nextBlinkDelays();
    let at = 0;
    for (const d of delays) {
      at += d;
      later(() => {
        if (paused() || el.dataset.state === 'sleeping' || el.dataset.state === 'blinking') return;
        el.dataset.blink = 'on';
        later(() => { delete el.dataset.blink; }, blinkLength());
      }, at);
    }
    later(blinkLoop, at + 50);
  };

  const onMove = (e: PointerEvent) => {
    lastMove = performance.now();
    if (frame || paused()) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      // Eyes sit about a third of the way down the head; reach = a few character widths.
      const g = gazeOffset({ x: r.left + r.width / 2, y: r.top + r.height * 0.3 }, { x: e.clientX, y: e.clientY }, r.width * 4);
      setGaze(g.x, g.y);
    });
  };
  const glanceLoop = () => {
    if (!alive) return;
    later(() => {
      if (!paused() && performance.now() - lastMove > 4000) {
        const a = Math.random() * Math.PI * 2;
        const k = Math.random() < 0.35 ? 0 : 1.4;
        setGaze(Math.cos(a) * k, Math.sin(a) * k * 0.6);
      }
      glanceLoop();
    }, 3000 + Math.random() * 4000);
  };

  const syncPause = () => {
    const hidden = document.visibilityState === 'hidden' || (o.pauseUnfocused && !document.hasFocus());
    if (hidden) el.dataset.paused = 'on';
    else delete el.dataset.paused;
  };

  if (o.mode !== 'off') {
    if (o.blink) blinkLoop();
    if (o.track && o.mode === 'on') {
      window.addEventListener('pointermove', onMove, { passive: true });
      glanceLoop();
    }
  }
  document.addEventListener('visibilitychange', syncPause);
  window.addEventListener('blur', syncPause);
  window.addEventListener('focus', syncPause);
  syncPause();

  return () => {
    alive = false;
    for (const t of timers) window.clearTimeout(t);
    timers.clear();
    if (frame) cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', onMove);
    document.removeEventListener('visibilitychange', syncPause);
    window.removeEventListener('blur', syncPause);
    window.removeEventListener('focus', syncPause);
    delete el.dataset.blink;
    delete el.dataset.paused;
    setGaze(0, 0);
  };
}
