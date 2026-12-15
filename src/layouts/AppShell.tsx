import { Suspense, useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { ROUTES } from '@/app/routes';
import { PageErrorBoundary } from '@/components/page-error-boundary';
import { Skeleton } from '@/components/ui/skeleton';
import { CommandPalette } from '@/features/command-palette/command-palette';
import { usePalette } from '@/features/command-palette/palette-context';
import { ShortcutsDialog } from '@/features/command-palette/shortcuts-dialog';
import { AssistantCompanion } from '@/features/assistant/components/AssistantCompanion';
import { useFilters } from '@/features/filters/filters-context';
import { AnimatedBackground } from '@/features/motion/AnimatedBackground';
import { showsBackground, useMotion } from '@/features/motion/prefs';
import { useTheme } from '@/features/theme/theme';
import { useHotkeys } from '@/hooks/use-hotkeys';
import { useLayout } from './layout-context';
import { Navigation } from './Sidebar';
import { Topbar } from './Topbar';
import { WorkspaceDock } from './WorkspaceDock';
import { isProductivityDemoPreview } from '@/services/demo/preview-mode';

/** Shown for the moment a page module loads from disk on its first visit. */
function PageLoading() {
  return (
    <div className="space-y-4 p-6" role="status" aria-label="Loading page">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

const PRESETS = ['7d', '14d', '28d', '90d', 'mtd', 'prev_month'] as const;

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const scroller = useRef<HTMLElement>(null);
  useLayoutEffect(() => { if(scroller.current){scroller.current.scrollTop=0;scroller.current.scrollLeft=0;} }, [location.pathname, location.search]);
  const palette = usePalette();
  const layout = useLayout();
  const theme = useTheme();
  const filters = useFilters();
  const motion = useMotion();
  // Every page, or the Overview only (Settings › Appearance › Background and motion › Show on).
  const motionPage = showsBackground(motion.store, location.pathname);
  const motionSurface = motionPage && motion.prefs.background !== 'static';

  useHotkeys([
    { keys: 'mod+k', allowInInputs: true, handler: () => palette.setOpen(!palette.open) },
    { keys: 'mod+b', handler: layout.toggle },
    { keys: 'mod+shift+l', handler: () => theme.toggle() },
    { keys: '?', handler: () => palette.setShortcutsOpen(true) },
    ...ROUTES.map((r) => ({ keys: `g ${r.key}`, handler: () => navigate(r.path) })),
    ...PRESETS.map((p, i) => ({ keys: String(i + 1), handler: () => filters.setPreset(p) })),
  ]);

  return (
    <div className="wms-shell flex h-full" data-workspace={layout.immersive ? "immersive" : "classic"}>
      <Navigation />
      <div className="wms-workspace relative flex min-w-0 flex-1 flex-col">
        <Topbar />
        {isProductivityDemoPreview && <div role="status" className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs border border-warn/40 bg-warn-soft text-warn-ink"><span><strong>PRODUCTIVITY DEMO · SYNTHETIC DATA ONLY</strong> — Temporary browser database. Nothing is saved to the normal preview or desktop database. Do not import plant files here.</span><a href={window.location.pathname + '#/flame'} className="underline underline-offset-2">Exit demo</a></div>}
        <div
          className="wms-main-frame"
          data-motion-surface={motionSurface ? 'on' : 'off'}
          data-motion-glass={motionSurface && motion.prefs.glass ? 'on' : 'off'}
        >
          {/* Painted behind the page, outside its scroll container: scrolling and data never repaint it. */}
          {motionSurface && <AnimatedBackground prefs={motion.prefs} motionAllowed={motion.motionAllowed} lowPower={motion.lowPower} />}
          <main ref={scroller} className="wms-main relative min-h-0 flex-1 overflow-y-auto">
            {/* CSS fade-in: the page stays visible even when the webview skips the animation (seen in WebKitGTK). */}
            <div key={location.pathname} className="page-enter min-h-full">
              <PageErrorBoundary resetKey={location.pathname}>
                <Suspense fallback={<PageLoading />}>
                  <Outlet />
                </Suspense>
              </PageErrorBoundary>
            </div>
          </main>
        </div>
        {layout.immersive && <WorkspaceDock />}
        {/* One MORI for the session: outside the routed page, so navigation never remounts it. */}
        <AssistantCompanion />
      </div>
      <CommandPalette />
      <ShortcutsDialog />
    </div>
  );
}
