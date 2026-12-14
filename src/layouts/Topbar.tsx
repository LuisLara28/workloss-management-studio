import { ChevronRight, Moon, Search, Sun } from 'lucide-react';
import { useLocation } from 'react-router';
import { routeByPath } from '@/app/routes';
import { Kbd } from '@/components/ui/kbd';
import { usePalette } from '@/features/command-palette/palette-context';
import { DataFreshness } from '@/features/filters/DataFreshness';
import { useTheme } from '@/features/theme/theme';
import { AlertCenter } from './AlertCenter';
import { useLayout } from './layout-context';
import { Link } from 'react-router';

export function Topbar() {
  const location = useLocation();
  const route = routeByPath(location.pathname);
  const palette = usePalette();
  const theme = useTheme();
  const { immersive } = useLayout();

  return (
    <header data-surface="header" className="wms-topbar flex h-12 shrink-0 items-center gap-3 border-b border-line bg-canvas px-4">
      {immersive ? <><Link to="/" className="wms-workspace-brand" aria-label="Workloss Management Studio home"><span className="wms-brand-symbol" aria-hidden><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 18V10M10 18V5M15 18v-5M20 18V8" /></svg></span><span>Workloss <small>Management Studio</small></span></Link><div className="wms-workspace-title" title={route.label}>{route.label}</div></> : <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
        <span className="text-ink-3">{route.group}</span>
        <ChevronRight size={13} className="text-ink-3" />
        <span className="truncate font-medium text-ink">{route.label}</span>
      </nav>}
      {!immersive && <div className="flex-1" />}
      <div className="wms-topbar-tools flex items-center gap-2">
      <DataFreshness />
      <button
        type="button"
        onClick={() => palette.setOpen(true)}
        aria-label="Search or run a command (Ctrl K)" title="Search or run a command (Ctrl K)"
        className="wms-search-button flex h-7 w-64 items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-xs text-ink-3 transition-colors hover:border-line-strong"
      >
        <Search size={13} />
        <span className="flex-1 text-left">Search or run a command</span>
        <span className="flex gap-0.5">
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>
      <AlertCenter />
      <button
        type="button"
        onClick={(e) => theme.toggle({ x: e.clientX, y: e.clientY })}
        aria-label={theme.resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        title="Switch theme (Ctrl Shift L)"
        className="rounded-md p-1.5 text-ink-2 hover:bg-surface-3 hover:text-ink"
      >
        {theme.resolved === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
      </button>
      </div>
    </header>
  );
}
