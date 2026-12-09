import { useQuery } from '@tanstack/react-query';
import { Check, ChevronDown } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { useSettings } from '@/app/queries';
import { Popover } from '@/components/ui/popover';
import { getDb } from '@/database/client';
import { defectCategoryTotals } from '@/repositories/defect-classification.repo';
import { CATEGORY_HINT, CATEGORY_LABEL, DEFECT_CATEGORIES, type DefectCategory } from '@/services/calc/defect-categories';
import type { WorklossFilter } from '@/types/filters';
import { cn } from '@/utils/cn';
import { money } from '@/utils/format';
import type { CalcConfig } from '@/validators/calc-config.schema';

/**
 * Defect category filter shared by every defect view (Pareto of defects, Defects, Heatmap of defect cost, Cost flow,
 * Program Investigation). One choice for the session; until the user picks, the ranked categories of the calculation
 * rules (Process-related by default). Presentation only: it narrows defect figures, never the official Workloss.
 */
const KEY = 'wms.defectScope';
let current: DefectCategory[] | null = read();
const listeners = new Set<() => void>();

function read(): DefectCategory[] | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as unknown;
    if (!Array.isArray(raw)) return null;
    const cats = DEFECT_CATEGORIES.filter((c) => raw.includes(c));
    return cats.length ? cats : null;
  } catch {
    return null;
  }
}

function write(next: DefectCategory[] | null) {
  current = next && next.length ? DEFECT_CATEGORIES.filter((c) => next.includes(c)) : null;
  try {
    if (current) sessionStorage.setItem(KEY, JSON.stringify(current));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* session storage unavailable: the choice lasts until the page reloads */
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useDefectScope(cfg: CalcConfig | undefined) {
  const picked = useSyncExternalStore(subscribe, () => current, () => current);
  const ranked = cfg?.rankingCategories ?? ['process'];
  const categories = picked ?? ranked;
  return {
    categories,
    /** True while the view follows the calculation rules (no category picked in this session). */
    isDefault: picked === null,
    set: (cats: DefectCategory[]) => write(cats),
    reset: () => write(null),
    /** Calculation rules with the picked categories: pass this to defect queries (and their query keys). */
    scoped: cfg ? { ...cfg, rankingCategories: [...categories] } : undefined,
  };
}

/**
 * Colour of each category where a chart or list draws categories (cost flow, Settings): process in the bar colour,
 * non-process neutral, the others in hues of the style's palette that stay distinct from each other.
 */
export const CATEGORY_COLOR: Record<DefectCategory, string> = {
  process: 'var(--series-1)',
  non_process: 'var(--series-neutral-strong)',
  operational: 'var(--series-3)',
  unexplained: 'var(--viz-unexplained)',
  /** Extra categorical hue of the style, distinct from the other four (scripts/palettes.py). */
  unclassified: 'var(--viz-cat-7)',
};

export function scopeLabel(categories: readonly DefectCategory[]): string {
  if (categories.length === DEFECT_CATEGORIES.length) return 'All categories';
  if (categories.length === 1) return CATEGORY_LABEL[categories[0]!];
  return `${categories.length} categories`;
}

/** The control: categories with their cost in the current filters, plus shortcuts and a link to the classification. */
export function DefectScopeFilter({ filters, className }: { filters: WorklossFilter; className?: string }) {
  const cfg = useSettings().data?.calcConfig;
  const scope = useDefectScope(cfg);
  const totals = useQuery({
    queryKey: ['defect-category-totals', filters, cfg],
    enabled: Boolean(cfg),
    placeholderData: (p) => p,
    queryFn: async () => defectCategoryTotals(await getDb(), filters, cfg!),
  });
  const byCat = new Map((totals.data ?? []).map((t) => [t.category, t]));
  const unclassified = byCat.get('unclassified');
  const toggle = (c: DefectCategory) => {
    const on = scope.categories.includes(c);
    const next = on ? scope.categories.filter((x) => x !== c) : [...scope.categories, c];
    if (next.length) scope.set(next);
  };
  return (
    <Popover
      align="end"
      className="w-80"
      trigger={({ toggle: open, open: isOpen }) => (
        <button
          type="button"
          onClick={open}
          aria-label={`Defect categories: ${scopeLabel(scope.categories)}`}
          className={cn(
            'flex h-7 max-w-60 items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors',
            scope.isDefault ? 'border-line bg-surface text-ink-2 hover:border-line-strong' : 'border-line-strong bg-surface text-ink',
            isOpen && 'border-line-strong',
            className,
          )}
        >
          <span className="text-ink-3">Defects</span>
          <span className="truncate font-medium">{scopeLabel(scope.categories)}</span>
          {unclassified && unclassified.defects > 0 && !scope.categories.includes('unclassified') ? (
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" title={`${unclassified.defects} unclassified defects in this period`} />
          ) : null}
          <ChevronDown size={13} className="shrink-0 text-ink-3" />
        </button>
      )}
    >
      {(close) => (
        <div>
          <div className="p-1">
            {DEFECT_CATEGORIES.map((c) => {
              const on = scope.categories.includes(c);
              const t = byCat.get(c);
              return (
                <button
                  key={c}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={on}
                  title={CATEGORY_HINT[c]}
                  onClick={() => toggle(c)}
                  className="flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-surface-3"
                >
                  <span className={cn('flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border', on ? 'border-ink bg-ink text-surface' : 'border-line-strong')}>
                    {on ? <Check size={10} strokeWidth={3} /> : null}
                  </span>
                  <span className="min-w-0 flex-1">{CATEGORY_LABEL[c]}</span>
                  <span className="text-2xs text-ink-3 tabular">{t ? money(t.cost, { compact: true }) : '—'}</span>
                </button>
              );
            })}
          </div>
          {unclassified && unclassified.defects > 0 ? (
            <p className="border-t border-line px-3 py-2 text-2xs text-ink-2">
              {unclassified.defects} defect{unclassified.defects === 1 ? '' : 's'} in this period have no category.{' '}
              <Link to="/settings?section=defects" onClick={close} className="font-medium text-accent-strong underline">
                Classify them
              </Link>
            </p>
          ) : null}
          <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs">
            <button type="button" onClick={() => scope.set([...DEFECT_CATEGORIES])} className="text-ink-2 hover:text-ink">
              All categories
            </button>
            <button type="button" disabled={scope.isDefault} onClick={() => scope.reset()} className="text-ink-2 hover:text-ink disabled:opacity-40">
              Ranked default ({scopeLabel(cfg?.rankingCategories ?? ['process'])})
            </button>
          </div>
          <p className="border-t border-line px-3 py-2 text-2xs text-ink-3">Narrows defect figures only. The official Workloss counts every defect.</p>
        </div>
      )}
    </Popover>
  );
}
