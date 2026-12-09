import { useLayoutEffect, useRef } from 'react';
import { useInMotionScope } from './scope';
import { useMotionOptional } from './prefs';

/**
 * A formatted number that eases from its previous value to the new one when the value changes (never on first
 * render). The text is written outside React's render cycle; screen readers get the final value only. The value that
 * settles is always exactly format(value): the tween is presentation and never feeds a calculation.
 */
export function AnimatedNumber({ value, format, className, duration = 650 }: { value: number | null; format: (v: number | null) => string; className?: string; duration?: number }) {
  const scoped = useInMotionScope();
  const m = useMotionOptional();
  const animate = scoped && Boolean(m?.motionAllowed);
  const node = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);
  const fmt = useRef(format);
  fmt.current = format;
  const final = format(value);

  useLayoutEffect(() => {
    const el = node.current;
    if (!el) return;
    const from = shown.current;
    const done = () => {
      shown.current = value;
      el.textContent = fmt.current(value);
    };
    if (!animate || from === null || value === null || from === value || !Number.isFinite(from) || !Number.isFinite(value)) {
      done();
      return;
    }
    const start = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const k = Math.min(1, (now - start) / duration);
      if (k >= 1) return done();
      const v = from + (value - from) * (1 - (1 - k) ** 3);
      shown.current = v;
      el.textContent = fmt.current(v);
      raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [value, final, animate, duration]);

  return (
    <span className={className}>
      <span ref={node} aria-hidden />
      <span className="sr-only">{final}</span>
    </span>
  );
}
