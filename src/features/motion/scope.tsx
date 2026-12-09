import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useMotionOptional } from './prefs';

/**
 * Pages that take part in dashboard motion (chart transitions, number tweens) wrap their content in MotionScope.
 * Shared chart components ask useChartMotion(); outside a scope they keep animations off, so every other page and
 * every export renders exactly as before.
 */
const ScopeCtx = createContext(false);

export function MotionScope({ children }: { children: ReactNode }) {
  return <ScopeCtx.Provider value>{children}</ScopeCtx.Provider>;
}

export function useInMotionScope(): boolean {
  return useContext(ScopeCtx);
}

const OFF = { isAnimationActive: false } as const;
const ON = { isAnimationActive: true, animationDuration: 450, animationEasing: 'ease-out' } as const;

/**
 * Recharts animation props. Armed one frame after the chart first renders, so a page visit shows the chart at once and
 * only later changes (filters, period) animate from the previous values to the new ones. Off with animations disabled,
 * reduced motion, or low-performance mode.
 */
export function useChartMotion(): typeof OFF | typeof ON {
  const scoped = useContext(ScopeCtx);
  const m = useMotionOptional();
  const enabled = scoped && Boolean(m?.motionAllowed) && !m?.lowPower;
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setArmed(false);
      return;
    }
    const id = requestAnimationFrame(() => setArmed(true));
    return () => cancelAnimationFrame(id);
  }, [enabled]);
  return enabled && armed ? ON : OFF;
}
