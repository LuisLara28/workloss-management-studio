import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/utils/cn';

const GAP = 6;
const MARGIN = 8;

interface Place {
  top: number;
  left: number;
  maxHeight: number;
}

/**
 * Anchored popover with outside-click and Escape handling.
 *
 * The panel is drawn in a layer on <body>, positioned against its trigger. Drawn inside the page it could end up
 * under the next card: glass materials (backdrop-filter) give each surface its own stacking context, so a z-index
 * inside one surface cannot rise above the surface that follows it. The layer keeps the data-surface of the
 * trigger's filter strip so material styles for filter panels still apply.
 */
export function Popover({
  trigger,
  children,
  align = 'start',
  className,
  open: controlledOpen,
  onOpenChange,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'start' | 'end';
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [uncontrolled, setUncontrolled] = useState(false);
  const open = controlledOpen ?? uncontrolled;
  const setOpen = (v: boolean) => {
    if (onOpenChange) onOpenChange(v);
    else setUncontrolled(v);
  };
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // The mousedown that started inside this popover (trigger, panel or a popover opened from the panel). React events
  // from the layer bubble through this component, so nested popovers count as inside even though their DOM is apart.
  const inside = useRef<Event | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [surface, setSurface] = useState<string | null>(null);

  const measure = useCallback(() => {
    const a = anchor.current;
    const p = panel.current;
    if (!a || !p) return;
    const r = a.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const height = p.scrollHeight;
    const width = p.offsetWidth;
    const below = vh - r.bottom - GAP - MARGIN;
    const above = r.top - GAP - MARGIN;
    const up = height > below && above > below;
    const maxHeight = Math.max(120, up ? above : below);
    const top = up ? Math.max(MARGIN, r.top - GAP - Math.min(height, maxHeight)) : r.bottom + GAP;
    const wanted = align === 'end' ? r.right - width : r.left;
    const left = Math.min(Math.max(MARGIN, wanted), Math.max(MARGIN, vw - width - MARGIN));
    setPlace((old) => (old && old.top === top && old.left === left && old.maxHeight === maxHeight ? old : { top, left, maxHeight }));
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    const s = anchor.current?.closest<HTMLElement>('[data-surface]')?.dataset.surface ?? null;
    setSurface(s === 'filters' ? s : null);
    measure();
  }, [open, measure]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (e === inside.current) return;
      const t = e.target as Node;
      if (anchor.current?.contains(t) || panel.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const follow = () => measure();
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
    if (resized && panel.current) resized.observe(panel.current);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
      resized?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, measure]);

  const close = () => setOpen(false);
  const layer =
    typeof document === 'undefined'
      ? null
      : createPortal(
          <div
            data-popover-layer=""
            data-popover=""
            data-surface={surface ?? undefined}
            // A zero-size fixed box at the viewport origin: the panel's coordinates are viewport coordinates, and any
            // style a theme gives the filter strip itself has no area to paint here.
            style={{ position: 'fixed', top: 0, left: 0, width: 0, height: 0, padding: 0, border: 0, margin: 0, background: 'none', boxShadow: 'none', backdropFilter: 'none', zIndex: 55 }}
          >
            <AnimatePresence>
              {open ? (
                <motion.div
                  ref={panel}
                  data-popover-panel=""
                  initial={{ opacity: 0, y: -4, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.98 }}
                  transition={{ duration: 0.12 }}
                  style={{
                    position: 'absolute',
                    top: place?.top ?? 0,
                    left: place?.left ?? 0,
                    maxHeight: place?.maxHeight,
                    overflowY: 'auto',
                    visibility: place ? 'visible' : 'hidden',
                  }}
                  className={cn('min-w-56 rounded-lg border border-line bg-surface shadow-pop', className)}
                >
                  {typeof children === 'function' ? children(close) : children}
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>,
          document.body,
        );
  return (
    <div ref={anchor} className="relative" data-popover="" onMouseDownCapture={(e) => { inside.current = e.nativeEvent; }}>
      {trigger({ open, toggle: () => setOpen(!open) })}
      {layer}
    </div>
  );
}
