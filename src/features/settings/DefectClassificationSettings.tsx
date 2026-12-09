import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { CATEGORY_COLOR } from '@/features/filters/DefectScope';
import { listDefectClassification, saveDefectClassification, SOURCE_LABEL, type ClassifiedDefect } from '@/repositories/defect-classification.repo';
import { CATEGORY_HINT, CATEGORY_LABEL, DEFECT_CATEGORIES, type DefectCategory } from '@/services/calc/defect-categories';
import { cn } from '@/utils/cn';
import { errorMessage } from '@/utils/errors';
import { date, money, num } from '@/utils/format';
import { SettingsCard } from './GeneralSettings';

type View = DefectCategory | 'all';

/**
 * Settings > Defect classification: one category per defect, used by every defect ranking, trend and chart. Rules are
 * stored per normalized defect code (table defect_classification), so a defect keeps its category in later imports.
 * Changing a category never removes a record or changes the official Workloss.
 */
export function DefectClassificationSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['defect-classification'], queryFn: async () => listDefectClassification(await getDb()) });
  const [draft, setDraft] = useState<Map<string, DefectCategory>>(new Map());
  const [view, setView] = useState<View>('all');
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<DefectCategory>('process');
  const [saving, setSaving] = useState(false);

  const rows = q.data ?? [];
  const effective = (d: ClassifiedDefect) => draft.get(d.key) ?? d.category;
  const counts = useMemo(() => {
    const m = new Map<DefectCategory, { n: number; cost: number }>(DEFECT_CATEGORIES.map((c) => [c, { n: 0, cost: 0 }]));
    for (const d of rows) {
      const t = m.get(draft.get(d.key) ?? d.category)!;
      t.n += 1;
      t.cost += d.cost;
    }
    return m;
  }, [rows, draft]);
  const shown = useMemo(() => {
    const t = text.trim().toUpperCase();
    return rows
      .filter((d) => (view === 'all' || (draft.get(d.key) ?? d.category) === view) && (!t || d.code.toUpperCase().includes(t)))
      .sort((a, b) => Number(a.category !== 'unclassified') - Number(b.category !== 'unclassified') || b.cost - a.cost || a.code.localeCompare(b.code));
  }, [rows, view, text, draft]);

  const change = (keys: string[], category: DefectCategory) =>
    setDraft((prev) => {
      const next = new Map(prev);
      for (const k of keys) {
        const original = rows.find((d) => d.key === k)?.category;
        if (original === category) next.delete(k);
        else next.set(k, category);
      }
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      const previous = new Map(rows.map((d) => [d.key, d.category] as const));
      const n = await saveDefectClassification(await getDb(), [...draft].map(([key, category]) => ({ key, category })), previous);
      setDraft(new Map());
      setPicked(new Set());
      await qc.invalidateQueries();
      toast.success('Defect classification saved', `${n} defect${n === 1 ? '' : 's'} changed. Every defect view now uses the new categories.`);
    } catch (e) {
      toast.error('Classification not saved', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const allShownPicked = shown.length > 0 && shown.every((d) => picked.has(d.key));
  return (
    <SettingsCard
      title="Defect classification"
      description="The category of every defect. Rankings, trends and defect charts count the categories chosen in Calculation rules (Process-related by default); each defect view has a filter to show the others. The official Workloss always counts every defect."
      footer={
        <>
          <span className="mr-auto self-center text-xs text-ink-3">{draft.size ? `${draft.size} unsaved change${draft.size === 1 ? '' : 's'}` : 'No changes'}</span>
          <Button size="sm" variant="ghost" disabled={!draft.size || saving} onClick={() => setDraft(new Map())}>
            Discard
          </Button>
          <Button size="sm" variant="primary" disabled={!draft.size || saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save classification'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {(['all', ...DEFECT_CATEGORIES] as View[]).map((c) => {
          const t = c === 'all' ? { n: rows.length, cost: rows.reduce((s, d) => s + d.cost, 0) } : counts.get(c)!;
          return (
            <button
              key={c}
              type="button"
              onClick={() => setView(c)}
              aria-pressed={view === c}
              title={c === 'all' ? 'Every defect' : CATEGORY_HINT[c]}
              className={cn('rounded-lg border px-3 py-2 text-left', view === c ? 'border-ink bg-surface-2' : 'border-line hover:border-line-strong')}
            >
              <span className="flex items-center gap-1.5 text-2xs text-ink-3">
                {c !== 'all' ? <span className="h-2 w-2 rounded-full" style={{ background: CATEGORY_COLOR[c] }} /> : null}
                {c === 'all' ? 'All defects' : CATEGORY_LABEL[c]}
              </span>
              <span className="block text-sm font-semibold tabular">{num(t.n)}</span>
              <span className="block text-2xs text-ink-3 tabular">{money(t.cost, { compact: true })} all dates</span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="flex h-8 min-w-56 flex-1 items-center gap-2 rounded-md border border-line bg-surface-2 px-2.5 text-xs">
          <Search size={13} className="text-ink-3" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search defects" className="flex-1 bg-transparent outline-none placeholder:text-ink-3" />
        </label>
        <span className="text-xs text-ink-3">{picked.size} selected</span>
        <div className="w-48 shrink-0">
          <Select value={bulk} onChange={(e) => setBulk(e.target.value as DefectCategory)} aria-label="Category for the selected defects">
            {DEFECT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </Select>
        </div>
        <Button size="sm" disabled={!picked.size} onClick={() => change([...picked], bulk)}>
          Apply to selected
        </Button>
      </div>

      {q.isError ? <p role="alert" className="mt-3 text-sm text-bad-ink">Could not load defects: {errorMessage(q.error)}</p> : null}
      {q.isLoading ? <p className="mt-3 text-xs text-ink-3">Loading defects…</p> : null}
      {q.data ? (
        <div className="mt-3 max-h-[60vh] overflow-auto rounded-lg border border-line">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-surface-2 text-2xs text-ink-3">
              <tr>
                <th className="w-8 px-2 py-2">
                  <input
                    type="checkbox"
                    aria-label="Select every defect shown"
                    checked={allShownPicked}
                    onChange={(e) => setPicked(e.target.checked ? new Set([...picked, ...shown.map((d) => d.key)]) : new Set([...picked].filter((k) => !shown.some((d) => d.key === k))))}
                  />
                </th>
                <th className="px-2 py-2 font-medium">Defect</th>
                <th className="px-2 py-2 font-medium">Category</th>
                <th className="px-2 py-2 font-medium">From</th>
                <th className="px-2 py-2 text-right font-medium">Orders</th>
                <th className="px-2 py-2 text-right font-medium">Cost, all dates</th>
                <th className="px-2 py-2 text-right font-medium">Last production</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((d) => {
                const cat = effective(d);
                const changed = draft.has(d.key);
                return (
                  <tr key={d.key} className={cn('border-t border-line', changed && 'bg-surface-2')}>
                    <td className="px-2 py-1.5">
                      <input
                        type="checkbox"
                        aria-label={`Select ${d.code}`}
                        checked={picked.has(d.key)}
                        onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(d.key); else n.delete(d.key); return n; })}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <span className="font-medium break-words">{d.code}</span>
                      {d.isDemo ? <span className="ml-1.5 text-2xs text-ink-3">demo</span> : null}
                      {!d.records ? <span className="ml-1.5 text-2xs text-ink-3">no records yet</span> : null}
                    </td>
                    <td className="px-2 py-1.5">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: CATEGORY_COLOR[cat] }} />
                        <select
                          value={cat}
                          onChange={(e) => change([d.key], e.target.value as DefectCategory)}
                          aria-label={`Category of ${d.code}`}
                          className="h-7 rounded-md border border-line bg-surface px-1.5 text-xs text-ink"
                        >
                          {DEFECT_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {CATEGORY_LABEL[c]}
                            </option>
                          ))}
                        </select>
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-ink-3">{changed ? 'Unsaved change' : SOURCE_LABEL[d.source]}</td>
                    <td className="px-2 py-1.5 text-right tabular">{d.records ? num(d.orders) : '—'}</td>
                    <td className="px-2 py-1.5 text-right tabular">{d.records ? money(d.cost) : '—'}</td>
                    <td className="px-2 py-1.5 text-right tabular text-ink-3">{d.lastDate ? date(d.lastDate, 'MMM d, yyyy') : '—'}</td>
                  </tr>
                );
              })}
              {!shown.length ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-ink-3">
                    No defects match.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="mt-3 text-2xs text-ink-3">
        A category set here applies to the defect code in every import and comes first. Without one, a defect takes the Classification of an imported
        defect catalog (or Non-process when its rule is EXCLUDE), then the initial classification: the master workbook’s defect catalog and exclusion
        table, with the earlier exclusions of this application as Non-process. Anything else stays Unclassified.
      </p>
    </SettingsCard>
  );
}
