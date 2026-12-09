import { Check, Maximize2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { STYLES, useAppearance, type Appearance } from '@/features/appearance/appearance';
import { composeReport } from '@/services/reports/presentation/compose';
import { loadReportFonts, type ReportFonts } from '@/services/reports/presentation/fonts-browser';
import { coverScene, sampleReport, showcaseScene } from '@/services/reports/presentation/gallery';
import { printIdentity, type Mode } from '@/services/reports/presentation/identity';
import { resolvePrintOptions } from '@/services/reports/presentation/options';
import { pageToSvg } from '@/services/reports/presentation/svg';
import { cn } from '@/utils/cn';

type Style = Appearance['style'];

function useFonts() {
  const [fonts, setFonts] = useState<ReportFonts | null>(null);
  useEffect(() => { let alive = true; void loadReportFonts().then((f) => alive && setFonts(f)).catch(() => undefined); return () => { alive = false; }; }, []);
  return fonts;
}

function Svg({ markup, className, label }: { markup: string; className?: string; label?: string }) {
  return <div className={className} role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: markup }} />;
}

/** Enlarged preview of a theme: workspace and printed page, in light or dark, without applying anything. */
function ThemePreview({ style, fonts, onClose, onApply, active }: { style: Style; fonts: ReportFonts; onClose: () => void; onApply: () => void; active: boolean }) {
  const [mode, setMode] = useState<Mode>('light');
  const [view, setView] = useState<'workspace' | 'pdf'>('workspace');
  const id = printIdentity(style, mode);
  const { appearance } = useAppearance();
  const workspace = useMemo(() => pageToSvg(showcaseScene(style, mode, fonts.measurer), `sc-${style}-${mode}`, { width: '100%' }), [style, mode, fonts]);
  const pdf = useMemo(() => {
    const scene = composeReport({ report: sampleReport(), options: resolvePrintOptions({ ...appearance, pdfStyle: style }), measurer: fonts.measurer });
    return scene.pages[0] ? pageToSvg(scene.pages[0], `pdf-${style}`, { width: '100%' }) : '';
  }, [style, fonts, appearance]);
  return (
    <Dialog open onClose={onClose} title={`${id.name} · ${id.title}`} description={`${id.description} Texture: ${id.texture}. Sample data, appearance only.`} className="w-[min(1120px,95vw)]"
      footer={<div className="flex items-center justify-end gap-2"><Button size="sm" variant="ghost" onClick={onClose}>Close</Button><Button size="sm" variant="primary" disabled={active} onClick={onApply}>{active ? 'Current theme' : 'Use this theme'}</Button></div>}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Preview" value={view} onChange={setView} options={[{ value: 'workspace', label: 'Workspace' }, { value: 'pdf', label: 'PDF page' }]} />
          {view === 'workspace' ? <Segmented label="Preview mode" value={mode} onChange={setMode} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /> : <span className="text-2xs text-ink-3">Reports always print the light variant.</span>}
        </div>
        <div className="mx-auto overflow-hidden rounded-lg border border-line" style={{ width: view === 'workspace' ? 'min(100%, calc(58vh * 1.72))' : 'min(100%, calc(58vh * 1.415))' }}>
          <Svg markup={view === 'workspace' ? workspace : pdf} label={view === 'workspace' ? `${id.name} workspace, ${mode}` : `${id.name} printed page`} />
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Theme gallery: one card per theme with its cover art (gradient, motif and a workspace miniature drawn in its own
 * palette and chart style), description, palette and texture. Selecting a card applies the theme; the light or
 * dark preference is never changed by it.
 */
export function ThemeGallery() {
  const { appearance: a, setStyle } = useAppearance();
  const fonts = useFonts();
  const [mode, setMode] = useState<Mode>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  const [open, setOpen] = useState<Style | null>(null);
  const covers = useMemo(() => (fonts ? Object.fromEntries(STYLES.map((s) => [s, pageToSvg(coverScene(s, mode, fonts.measurer), `cv-${s}-${mode}`, { width: '100%' })])) as Record<Style, string> : null), [fonts, mode]);
  return (
    <div className="w-full space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-3">Covers show each theme's palette, motif and chart style. Open a theme for a larger preview.</p>
        <Segmented label="Gallery mode" value={mode} onChange={setMode} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
      </div>
      <div role="radiogroup" aria-label="Theme" className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        {STYLES.map((s) => {
          const id = printIdentity(s, mode);
          const selected = a.style === s;
          const swatches = [id.colors.accent, id.colors.workloss, id.colors.rate, id.colors.cat[2]!, id.colors.over, id.colors.unexplained];
          return (
            <div key={s} className={cn('group relative overflow-hidden rounded-xl border bg-surface transition-shadow', selected ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-line-strong hover:shadow-card')}>
              <button type="button" role="radio" aria-checked={selected} onClick={() => setStyle(s)} className="block w-full text-left">
                {covers ? <Svg markup={covers[s]} className="aspect-[320/184] w-full" label={`${id.name} cover`} /> : <Skeleton className="aspect-[320/184] w-full rounded-none" />}
                <div className="space-y-1.5 p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold">{id.name}</span>
                    <span className="text-2xs text-ink-3">{id.title}</span>
                    {selected ? <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-ink px-2 py-0.5 text-2xs font-medium text-surface"><Check size={11} /> Active</span> : null}
                  </div>
                  <p className="text-2xs text-ink-2">{id.description}</p>
                  <div className="flex items-center gap-2">
                    <span className="flex overflow-hidden rounded-md border border-line" aria-label="Palette">{swatches.map((c, i) => <span key={i} className="h-3.5 w-5" style={{ background: c }} />)}</span>
                    <span className="text-2xs text-ink-3">{id.texture}</span>
                  </div>
                </div>
              </button>
              <Button size="sm" variant="secondary" className="absolute top-2 right-2 opacity-90 group-hover:opacity-100" onClick={() => setOpen(s)} aria-label={`Preview ${id.name}`}><Maximize2 size={12} /> Preview</Button>
            </div>
          );
        })}
      </div>
      {open && fonts ? <ThemePreview style={open} fonts={fonts} active={a.style === open} onClose={() => setOpen(null)} onApply={() => { setStyle(open); setOpen(null); }} /> : null}
    </div>
  );
}
