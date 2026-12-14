import { useModuleView } from '@/hooks/use-module-view';
import { motion } from 'motion/react';
import { PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { MODULE_VIEWS, VIEW_PARAM, type ModuleWithViews } from '@/app/module-views';
import { useDbStatus } from '@/app/queries';
import { ROUTES, routeByPath } from '@/app/routes';
import { Badge } from '@/components/ui/badge';
import { useAppearance } from '@/features/appearance/appearance';
import { useAttention } from '@/features/attention/use-attention';
import { usePalette } from '@/features/command-palette/palette-context';
import { useFilters } from '@/features/filters/filters-context';
import { DataStatusList } from '@/features/filters/DataStatus';
import { cn } from '@/utils/cn';
import { useLayout } from './layout-context';

const GROUPS = ['Monitor', 'Improve', 'Output', 'System'] as const;

function Logo({ inverted }: { inverted?: boolean }) {
  const bg = inverted ? 'var(--rail-ink-active)' : 'var(--ink)';
  const fg = inverted ? 'var(--rail)' : 'var(--surface)';
  return (
    <svg width="22" height="22" viewBox="0 0 1024 1024" aria-hidden className="shrink-0">
      <rect x="64" y="64" width="896" height="896" rx="208" fill={bg} />
      <rect x="262" y="300" width="104" height="424" rx="20" fill={fg} />
      <rect x="414" y="400" width="104" height="324" rx="20" fill={fg} opacity="0.8" />
      <rect x="566" y="500" width="104" height="224" rx="20" fill={fg} opacity="0.6" />
      <rect x="718" y="600" width="104" height="124" rx="20" fill="var(--series-1)" />
    </svg>
  );
}

function useDbLabel() {
  const db = useDbStatus();
  return {
    ready: Boolean(db.data),
    label: db.data === 'tauri' ? 'Local SQLite database' : db.data === 'browser' ? 'Browser preview database' : 'Opening database…',
  };
}

/** Navigation frame for the selected style: one sidebar (Studio) or icon rail + context panel (Field). */
export function Navigation() {
  const { appearance } = useAppearance();
  const { immersive } = useLayout();
  return appearance.style === 'field' && !immersive ? <FieldNavigation /> : <StudioSidebar />;
}

function StudioSidebar() {
  const { collapsed, toggle, immersive } = useLayout();
  const db = useDbLabel();
  return (
    <aside
      style={{ width: collapsed ? (immersive ? 60 : 56) : 'var(--sidebar-w)' }}
      data-surface="nav"
      className={cn("wms-sidebar flex h-full shrink-0 flex-col border-r border-line bg-canvas transition-[width] duration-200 ease-out", collapsed && "wms-sidebar-collapsed")}
    >
      <div className={cn('flex h-12 items-center gap-2.5 px-[17px]', collapsed && 'justify-center px-0')}>
        <Logo inverted={immersive && collapsed} />
        {!collapsed ? (
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[13px] font-semibold tracking-tight">Workloss</p>
            <p className="truncate text-2xs text-ink-3">Management Studio</p>
          </div>
        ) : null}
      </div>
      <nav className="flex-1 overflow-y-auto px-2 pt-2" aria-label="Main">
        {GROUPS.map((group) => (
          <div key={group} className="mb-3">
            {!collapsed ? <p className="px-2.5 pb-1 text-2xs font-medium text-ink-3">{group}</p> : <div className="mx-auto mb-1 h-px w-5 bg-line" />}
            {ROUTES.filter((r) => r.group === group).map((r) => (
              <NavLink
                key={r.id}
                to={r.path}
                end={r.path === '/'}
                title={r.label}
                aria-label={r.label}
                className={({ isActive }) =>
                  cn(
                    'wms-nav-link group relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors',
                    collapsed && 'justify-center px-0',
                    isActive ? 'nav-active' : 'text-ink-2 hover:bg-surface-3/60 hover:text-ink',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive ? <motion.span layoutId="nav-active" className="nav-bar absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-accent-strong" /> : null}
                    <r.icon size={15} strokeWidth={1.9} className={cn('shrink-0', isActive ? 'text-current' : 'text-ink-3 group-hover:text-ink-2')} />
                    {!collapsed ? <span className="flex-1 truncate">{r.label}</span> : null}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className={cn('flex items-center gap-2 border-t border-line px-3 py-2.5', collapsed && 'justify-center px-0')}>
        {collapsed && immersive ? <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", db.ready ? "bg-good" : "bg-ink-3")} role="status" aria-label={db.label} title={db.label} /> : null}
        {!collapsed ? (
          <p className="flex min-w-0 flex-1 items-center gap-1.5 text-2xs text-ink-3" title={db.label}>
            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', db.ready ? 'bg-good' : 'bg-ink-3')} />
            <span className="truncate">{db.label}</span>
          </p>
        ) : null}
        <CollapseButton collapsed={collapsed} toggle={toggle} />
      </div>
    </aside>
  );
}

function CollapseButton({ collapsed, toggle, label = 'sidebar' }: { collapsed: boolean; toggle: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={collapsed ? `Expand ${label}` : `Collapse ${label}`}
      title={collapsed ? `Expand ${label} (Ctrl B)` : `Collapse ${label} (Ctrl B)`}
      className="rounded-md p-1 text-ink-3 hover:bg-surface-3 hover:text-ink"
    >
      {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
    </button>
  );
}

function FieldNavigation() {
  const { collapsed, toggle } = useLayout();
  const location = useLocation();
  const navigate = useNavigate();
  const route = routeByPath(location.pathname);
  const db = useDbLabel();
  const palette = usePalette();
  const { filters } = useFilters();
  const attention = useAttention(filters);
  const counts = attention.data?.counts;
  const live: { label: string; count: number | null; tone: 'accent' | 'bad' | 'neutral'; go: () => void }[] = [
    {
      label: 'Needs attention',
      count: attention.data ? attention.data.items.length : null,
      tone: 'accent',
      go: () => {
        navigate('/');
        setTimeout(() => document.getElementById('needs-attention')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
      },
    },
    { label: 'Overdue actions', count: counts?.overdue_action ?? null, tone: 'bad', go: () => navigate('/actions?view=table') },
    { label: 'High Workloss days', count: counts?.high_workloss_day ?? null, tone: 'neutral', go: () => navigate('/analytics') },
  ];
  return (
    <div className="flex h-full shrink-0 gap-2 py-2 pl-2">
      <nav aria-label="Main" data-surface="nav" className="flex w-[52px] shrink-0 flex-col items-center rounded-[26px] bg-rail py-2.5 shadow-card">
        <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/10">
          <Logo inverted />
        </div>
        <div className="flex flex-1 flex-col items-center gap-1 overflow-y-auto">
          {GROUPS.map((group, gi) => (
            <div key={group} className="flex flex-col items-center gap-1">
              {gi > 0 ? <span className="my-1.5 h-px w-5 bg-rail-line" aria-hidden /> : null}
              {ROUTES.filter((r) => r.group === group).map((r) => (
                <NavLink
                  key={r.id}
                  to={r.path}
                  end={r.path === '/'}
                  title={r.label}
                  aria-label={r.label}
                  className={({ isActive }) =>
                    cn(
                      'relative flex h-9 w-9 items-center justify-center rounded-full transition-colors',
                      isActive ? 'bg-white/12 text-rail-ink-active' : 'text-rail-ink hover:bg-white/6 hover:text-rail-ink-active',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive ? <motion.span layoutId="rail-active" className="absolute top-1/2 -left-[5px] h-4 w-1 -translate-y-1/2 rounded-full bg-accent" transition={{ duration: 0.18 }} /> : null}
                      <r.icon size={16} strokeWidth={1.9} className="relative" />
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </div>
        <span className={cn('mt-2 h-2 w-2 rounded-full', db.ready ? 'bg-accent' : 'bg-rail-ink')} title={db.label} aria-label={db.label} />
      </nav>
      <aside
        style={{ width: collapsed ? 0 : 'var(--sidebar-w)' }}
        aria-hidden={collapsed}
        className={cn(
          'flex h-full shrink-0 flex-col overflow-hidden rounded-[18px] bg-panel shadow-card transition-[width] duration-200 ease-out',
          !collapsed && 'border border-line',
        )}
      >
        <div className="flex h-14 shrink-0 items-center gap-2.5 px-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-ink text-xs font-semibold text-surface">W</span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[13px] font-semibold">Workloss Studio</span>
            <span className="block truncate text-2xs text-ink-3">{route.label}</span>
          </span>
          <CollapseButton collapsed={collapsed} toggle={toggle} label="panel" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          <button
            type="button"
            onClick={() => palette.setOpen(true)}
            className="mb-4 flex h-8 w-full items-center gap-2 rounded-[10px] border border-line bg-surface-2 px-2.5 text-xs text-ink-3 hover:border-line-strong"
          >
            <Search size={13} />
            <span className="flex-1 text-left">Search</span>
            <span className="label-meta">Ctrl K</span>
          </button>
          {route.id in MODULE_VIEWS ? (
            <>
              <p className="label-meta mb-1.5 px-1">Views</p>
              <ModuleViewLinks module={route.id as ModuleWithViews} path={route.path} />
            </>
          ) : (
            <p className="px-1 text-xs text-ink-3">{route.summary}</p>
          )}
          <p className="label-meta mt-5 mb-1.5 px-1">Live</p>
          <ul className="space-y-0.5">
            {live.map((l) => (
              <li key={l.label}>
                <button type="button" onClick={l.go} className="flex h-8 w-full items-center gap-2 rounded-[10px] px-2.5 text-[13px] text-ink-2 hover:bg-surface-2 hover:text-ink">
                  <span className="flex-1 text-left">{l.label}</span>
                  {l.count === null ? null : (
                    <Badge tone={l.count === 0 ? 'neutral' : l.tone === 'accent' ? 'accent' : l.tone === 'bad' ? 'bad' : 'neutral'} className="min-w-5 justify-center tabular">
                      {l.count}
                    </Badge>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {route.group === 'Monitor' ? (
            <section className="mt-5 rounded-[14px] border border-line bg-surface-2 p-3">
              <h3 className="label-meta mb-2">Data status</h3>
              <DataStatusList />
            </section>
          ) : null}
        </div>
        <p className="flex items-center gap-2 border-t border-line px-3 py-2.5 text-2xs text-ink-3" title={db.label}>
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', db.ready ? 'bg-good' : 'bg-ink-3')} />
          <span className="truncate">{db.label}</span>
        </p>
      </aside>
    </div>
  );
}

function ModuleViewLinks({ module, path }: { module: ModuleWithViews; path: string }) {
  const [current, , items] = useModuleView(module);
  const key = VIEW_PARAM[module];
  return (
    <ul className="space-y-0.5" aria-label="Views">
      {items.map((v) => {
        const active = current === v.value;
        return (
          <li key={v.value}>
            <NavLink
              to={`${path}?${key}=${v.value}`}
              className={cn(
                'flex h-8 items-center gap-2 rounded-[10px] px-2.5 text-[13px] transition-colors',
                active ? 'bg-surface-3 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
              )}
              aria-current={active ? 'page' : undefined}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', active ? 'bg-accent-strong' : 'bg-line-strong')} aria-hidden />
              {v.label}
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
}
