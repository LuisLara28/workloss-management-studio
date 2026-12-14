import { motion } from 'motion/react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { NavLink } from 'react-router';
import { useDbStatus } from '@/app/queries';
import { ROUTES } from '@/app/routes';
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

/** Navigation frame: one sidebar for every style (the Field icon rail retired with its theme in 1.16.0). */
export function Navigation() {
  return <StudioSidebar />;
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

