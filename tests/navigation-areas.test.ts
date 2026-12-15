import { describe, expect, it } from 'vitest';
import { ROUTES, routeByPath } from '@/app/routes';
import { NAV_AREAS, areaForRoute, routesInArea } from '@/app/navigation-areas';

describe('Omikora navigation areas', () => {
  it('assigns every existing route exactly once', () => {
    const routes = NAV_AREAS.flatMap(routesInArea);
    expect(routes.map(r => r.id).sort()).toEqual(ROUTES.map(r => r.id).sort());
    expect(new Set(routes.map(r => r.id)).size).toBe(routes.length);
    expect(NAV_AREAS.flatMap(a => [...a.routeIds]).sort()).toEqual(ROUTES.map(r => r.id).sort());
  });
  it('keeps each area landing route within its own area', () => {
    for (const area of NAV_AREAS) {
      expect(routesInArea(area).some(r => r.path === area.defaultPath)).toBe(true);
      expect(areaForRoute(routeByPath(area.defaultPath)).id).toBe(area.id);
    }
  });
  it('keeps deep links and Workloss within their expected areas', () => {
    expect(areaForRoute(routeByPath('/')).id).toBe('performance');
    expect(areaForRoute(routeByPath('/analytics')).id).toBe('quality');
    expect(areaForRoute(routeByPath('/investigations/12')).id).toBe('improvement');
    expect(areaForRoute(routeByPath('/reports')).id).toBe('intelligence');
    expect(areaForRoute(routeByPath('/settings')).id).toBe('administration');
  });
  it('preserves existing navigation shortcuts and routes', () => {
    expect(Object.fromEntries(ROUTES.map(r => [r.key, r.path]))).toEqual({
      o:'/', a:'/analytics', l:'/plant', w:'/orders', f:'/flame', n:'/downtime',
      m:'/programs', g:'/program-investigation', i:'/investigations', t:'/actions',
      p:'/projects', r:'/reports', d:'/data', u:'/productivity', s:'/settings',
    });
  });
});
