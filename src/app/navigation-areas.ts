import { ROUTES, type RouteMeta } from './routes';

/** Commercial information architecture. Legacy route groups, route IDs, paths and hotkeys stay unchanged. */
export const NAV_AREAS = [
  { id: 'performance', label: 'Performance', dockLabel: 'Performance', defaultPath: '/', routeIds: ['overview', 'flame', 'downtime', 'orders'] },
  { id: 'quality', label: 'Quality', dockLabel: 'Quality', defaultPath: '/analytics', routeIds: ['analytics', 'programs'] },
  { id: 'improvement', label: 'Continuous Improvement', dockLabel: 'Improvement', defaultPath: '/investigations', routeIds: ['program-investigation', 'investigations', 'actions', 'projects'] },
  { id: 'intelligence', label: 'Intelligence', dockLabel: 'Intelligence', defaultPath: '/plant', routeIds: ['plant', 'reports'] },
  { id: 'administration', label: 'Administration', dockLabel: 'Administration', defaultPath: '/data', routeIds: ['data', 'productivity', 'settings'] },
] as const;
export type NavigationArea = typeof NAV_AREAS[number];
export type NavigationAreaId = NavigationArea['id'];

export function routesInArea(area: NavigationArea): RouteMeta[] {
  return area.routeIds.flatMap(id => ROUTES.filter(route => route.id === id));
}
export function areaForRoute(route: Pick<RouteMeta, 'id'>): NavigationArea {
  return NAV_AREAS.find(area => area.routeIds.some(id => id === route.id)) ?? NAV_AREAS[0];
}
