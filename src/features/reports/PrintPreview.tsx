import { ChevronLeft, ChevronRight, Minus, PanelLeft, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { pageToSvg } from '@/services/reports/presentation/svg';
import type { SceneDocument } from '@/services/reports/presentation/scene';
import { cn } from '@/utils/cn';

type Zoom = 'width' | 'page' | number;
const ZOOMS: { value: string; label: string }[] = [
  { value: 'width', label: 'Fit width' },
  { value: 'page', label: 'Full page' },
  ...[0.5, 0.75, 1, 1.25, 1.5, 2].map((z) => ({ value: String(z), label: `${Math.round(z * 100)}%` })),
];

function useBox<T extends HTMLElement>() {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    ro.current?.disconnect();
    if (!el) return;
    const r = el.getBoundingClientRect();
    setSize({ w: r.width, h: r.height });
    if (typeof ResizeObserver === 'undefined') return;
    ro.current = new ResizeObserver(([e]) => e && setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.current.observe(el);
  }, []);
  useEffect(() => () => ro.current?.disconnect(), []);
  return { ref, ...size };
}

/**
 * Print preview of the exact pages the PDF export writes (same scene, same fonts): page navigation, thumbnails,
 * zoom, fit to width and full-page view.
 */
export function PrintPreview({ scene, stale }: { scene: SceneDocument; stale?: boolean }) {
  const [zoom, setZoom] = useState<Zoom>('width');
  const [thumbs, setThumbs] = useState(true);
  const [current, setCurrent] = useState(0);
  const view = useBox<HTMLDivElement>();
  const scroller = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const viewRef = view.ref;
  const setScroller = useCallback((el: HTMLDivElement | null) => { viewRef(el); scroller.current = el; }, [viewRef]);
  const n = scene.pages.length;
  const first = scene.pages[0];
  const pw = first?.width ?? 842, ph = first?.height ?? 595;
  const scale = zoom === 'width' ? Math.max(0.2, (view.w - 40) / pw) : zoom === 'page' ? Math.max(0.2, Math.min((view.w - 40) / pw, (view.h - 32) / ph)) : zoom;
  const svgs = useMemo(() => scene.pages.map((p, i) => pageToSvg(p, `pp${i}`, { width: '100%', height: '100%' })), [scene]);
  const thumbSvgs = useMemo(() => scene.pages.map((p, i) => pageToSvg(p, `pt${i}`, { width: '100%', height: '100%' })), [scene]);

  useEffect(() => { if (current >= n) setCurrent(Math.max(0, n - 1)); }, [n, current]);
  // Track the page in view.
  useEffect(() => {
    const root = scroller.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      const best = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (best) setCurrent(Number((best.target as HTMLElement).dataset.page));
    }, { root, threshold: [0.25, 0.5, 0.75] });
    pageRefs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, [svgs, scale]);
  const go = (i: number) => {
    const t = Math.max(0, Math.min(n - 1, i));
    setCurrent(t);
    pageRefs.current[t]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const step = (dir: 1 | -1) => {
    const levels = [0.5, 0.75, 1, 1.25, 1.5, 2];
    const next = dir > 0 ? levels.find((l) => l > scale + 0.01) : [...levels].reverse().find((l) => l < scale - 0.01);
    setZoom(next ?? (dir > 0 ? 2 : 0.5));
  };

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <Button size="sm" variant="ghost" aria-pressed={thumbs} onClick={() => setThumbs((t) => !t)} title="Show page thumbnails"><PanelLeft size={14} /> Pages</Button>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" disabled={current === 0} onClick={() => go(current - 1)} aria-label="Previous page"><ChevronLeft size={14} /></Button>
          <span className="min-w-[88px] text-center text-xs tabular text-ink-2" aria-live="polite">Page {Math.min(current + 1, n)} of {n}</span>
          <Button size="sm" variant="ghost" disabled={current >= n - 1} onClick={() => go(current + 1)} aria-label="Next page"><ChevronRight size={14} /></Button>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => step(-1)} aria-label="Zoom out"><Minus size={14} /></Button>
          <select aria-label="Zoom" className="h-7 rounded-md border border-line bg-surface px-2 text-xs" value={typeof zoom === 'number' ? String(zoom) : zoom} onChange={(e) => setZoom(e.target.value === 'width' || e.target.value === 'page' ? e.target.value : Number(e.target.value))}>
            {ZOOMS.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
            {typeof zoom === 'number' && !ZOOMS.some((z) => z.value === String(zoom)) ? <option value={String(zoom)}>{Math.round(zoom * 100)}%</option> : null}
          </select>
          <Button size="sm" variant="ghost" onClick={() => step(1)} aria-label="Zoom in"><Plus size={14} /></Button>
        </div>
      </div>
      <div className="flex h-[calc(100vh-190px)] min-h-[520px]">
        {thumbs ? (
          <nav aria-label="Report pages" className="w-[148px] shrink-0 space-y-3 overflow-y-auto border-r border-line bg-surface-2 p-3">
            {thumbSvgs.map((svg, i) => (
              <button key={i} type="button" onClick={() => go(i)} aria-current={i === current ? 'page' : undefined} className={cn('block w-full text-left', i === current ? 'opacity-100' : 'opacity-80 hover:opacity-100')}>
                <div className={cn('aspect-[842/595] overflow-hidden rounded-[4px] bg-white shadow-sm ring-1', i === current ? 'ring-2 ring-accent' : 'ring-line')} dangerouslySetInnerHTML={{ __html: svg }} />
                <span className="mt-1 block truncate text-2xs text-ink-3">{i + 1}. {scene.pages[i]!.label}</span>
              </button>
            ))}
          </nav>
        ) : null}
        <div ref={setScroller} className={cn('relative flex-1 overflow-auto bg-canvas', stale && 'opacity-70')}>
          <div className="flex min-w-fit flex-col items-center gap-5 px-5 py-4">
            {svgs.map((svg, i) => (
              <div
                key={i}
                ref={(el) => { pageRefs.current[i] = el; }}
                data-page={i}
                aria-label={`Page ${i + 1} of ${n}: ${scene.pages[i]!.label}`}
                className="shrink-0 bg-white shadow-[0_1px_3px_rgb(0_0_0/.12),0_8px_24px_-12px_rgb(0_0_0/.35)]"
                style={{ width: pw * scale, height: ph * scale }}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
