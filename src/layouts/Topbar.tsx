import { ChevronRight, Moon, Search, Sun } from 'lucide-react';
import { useLocation } from 'react-router';
import { routeByPath } from '@/app/routes';
import { areaForRoute } from '@/app/navigation-areas';
import { Kbd } from '@/components/ui/kbd';
import { BRAND } from '@/app/brand';
import { BrandMark } from '@/components/brand/BrandMark';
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
      {immersive ? <><Link to="/" className="wms-workspace-brand" aria-label={`${BRAND.name} home`}><span className="wms-brand-symbol" aria-hidden><BrandMark size={34} /></span><span>{BRAND.name} <small>{BRAND.descriptor}</small></span></Link><div className="wms-workspace-title" title={route.label}>{route.label}</div></> : <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
        <span className="text-ink-3">{areaForRoute(route).label}</span>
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
