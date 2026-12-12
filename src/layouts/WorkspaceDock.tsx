import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router';
import { ROUTES, routeByPath, type RouteMeta } from '@/app/routes';
const groups = [
  { group: 'Monitor', label: 'Monitor', path: '/' },
  { group: 'Improve', label: 'Engineering', path: '/program-investigation' },
  { group: 'Output', label: 'Reports', path: '/reports' },
  { group: 'System', label: 'System', path: '/settings' },
] as const;
/** Each group returns to its last visited route during this session. */
export function WorkspaceDock() {
  const { pathname, search } = useLocation();
  const current = routeByPath(pathname);
  const last = useRef<Partial<Record<RouteMeta['group'], string>>>({});
  useEffect(() => { if (ROUTES.some(r => r.path === pathname)) last.current[current.group] = pathname + search; }, [pathname, search, current.group]);
  return <nav data-surface="nav" className="wms-dock" aria-label="Workspace groups">
    {groups.map(g => {
      const active = current.group === g.group;
      const route = routeByPath(g.path);
      return <Link key={g.group} to={active ? pathname + search : last.current[g.group] ?? g.path} className="wms-dock-link" data-active={active ? 'true' : 'false'} aria-current={active ? 'true' : undefined} title={g.label} aria-label={g.label}><route.icon size={15} strokeWidth={1.8} aria-hidden/><span>{g.label}</span></Link>;
    })}
  </nav>;
}
