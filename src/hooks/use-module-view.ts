import { useCallback, useLayoutEffect } from 'react';
const lastView = new Map<string, string>();
import { useSearchParams } from 'react-router';
import { MODULE_VIEWS, VIEW_PARAM, type ModuleWithViews, type ViewOf } from '@/app/module-views';

/** Selected sub-view of a module, read from and written to the URL. The first view is the default. */
export function useModuleView<M extends ModuleWithViews>(module: M): [ViewOf<M>, (v: ViewOf<M>) => void, (typeof MODULE_VIEWS)[M]] {
  const [params, setParams] = useSearchParams();
  const items = MODULE_VIEWS[module];
  const key = VIEW_PARAM[module];
  const fallback = items[0]!.value as ViewOf<M>;
  const raw = params.get(key) ?? lastView.get(module);
  const value = (items.some((i) => i.value === raw) ? raw : fallback) as ViewOf<M>;
  useLayoutEffect(() => { lastView.set(module, value); }, [module, value]);
  const set = useCallback(
    (v: ViewOf<M>) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          n.set(key, v);
          return n;
        },
        { replace: true },
      ),
    [setParams, key],
  );
  return [value, set, items];
}
