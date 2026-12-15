import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router';
import { ROUTES, routeByPath } from '@/app/routes';
import { NAV_AREAS, areaForRoute, type NavigationAreaId } from '@/app/navigation-areas';

/** Each area returns to its last visited route during this session. */
export function WorkspaceDock() {
  const { pathname, search } = useLocation();
  const current = areaForRoute(routeByPath(pathname));
  const last = useRef<Partial<Record<NavigationAreaId, string>>>({});
  useEffect(() => {
    if (ROUTES.some(r => r.path === pathname)) last.current[current.id] = pathname + search;
  }, [pathname, search, current.id]);
  return <nav data-surface="nav" className="wms-dock" aria-label="Operational areas">
    {NAV_AREAS.map(area => {
      const active = current.id === area.id;
      const route = routeByPath(area.defaultPath);
      return <Link key={area.id} to={active ? pathname + search : last.current[area.id] ?? area.defaultPath} className="wms-dock-link" data-active={active ? 'true' : 'false'} aria-current={active ? 'true' : undefined} title={area.label} aria-label={area.label}><route.icon size={15} strokeWidth={1.8} aria-hidden/><span>{area.dockLabel}</span></Link>;
    })}
  </nav>;
}
