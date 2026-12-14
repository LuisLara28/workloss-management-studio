import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isTauri } from '@tauri-apps/api/core';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { useSettings } from '@/app/queries';
import { Popover } from '@/components/ui/popover';
import { getDb } from '@/database/client';
import { DataStatusList, useDataStatus } from '@/features/filters/DataStatus';
import { useToast } from '@/features/notifications/toast';
import { ImportControls } from '@/features/productivity/ImportControls';
import { SOURCE_LABEL } from '@/features/productivity/labels';
import { outcomeCounts, PQ, runImport } from '@/features/productivity/state';
import { productivityFreshness } from '@/repositories/productivity.repo';
import { desktopFiles } from '@/services/productivity/files';
import { cn } from '@/utils/cn';
import { daysBetweenInclusive } from '@/utils/dates';
import { date } from '@/utils/format';

type Tone = 'good' | 'warn' | 'bad' | 'none';
const DOT: Record<Tone, string> = { good: 'bg-good', warn: 'bg-warn', bad: 'bg-bad', none: 'bg-line-strong' };
const WORD: Record<Tone, string> = { good: 'current', warn: 'a few days behind', bad: 'out of date', none: 'no data yet' };

/** Days a date is behind the newest complete day the data can have (today minus the lag); 0 = as current as it gets. */
function behind(through: string | null, today: string, lagDays: number): number | null {
  if (!through) return null;
  return Math.max(0, daysBetweenInclusive(through, today) - 1 - lagDays);
}
function toneOf(days: number | null): Tone {
  if (days === null) return 'none';
  return days <= 1 ? 'good' : days <= 4 ? 'warn' : 'bad';
}

/**
 * How current the data is, on every page: the latest Workloss production day and the newest day of each
 * productivity source, with a colour for how far behind they are. Opens the dates in detail and an import button.
 */
export function DataFreshness() {
  const s = useDataStatus();
  const prod = useQuery({ queryKey: [...PQ, 'freshness'], queryFn: async () => productivityFreshness(await getDb()) });
  const workloss = behind(s.latestProduction, s.today, s.lagDays);
  const sources = (prod.data ?? []).filter((r) => r.source === 'oee' || r.source === 'events');
  const prodBehind = sources.length ? Math.max(...sources.map((r) => behind(r.through, s.today, 0) ?? 99)) : null;
  const tone: Tone = [toneOf(workloss), toneOf(prodBehind)].reduce<Tone>((a, b) => (a === 'bad' || b === 'bad' ? 'bad' : a === 'warn' || b === 'warn' ? 'warn' : a === 'none' ? b : a), 'none');
  return (
    <Popover
      align="end"
      className="w-80 p-3.5"
      trigger={({ toggle, open }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          title={`Data is ${WORD[tone]}`}
          className="wms-freshness flex h-7 items-center gap-1.5 rounded-md border border-line bg-surface px-2 text-2xs text-ink-2 hover:border-line-strong hover:text-ink"
        >
          <span className={cn('size-2 rounded-full', DOT[tone])} aria-hidden />
          <span className="tabular">Data through {s.latestProduction ? date(s.latestProduction, 'MMM d') : '—'}</span>
          <span className="sr-only">, {WORD[tone]}</span>
        </button>
      )}
    >
      {() => (
        <div className="space-y-3 text-xs">
          <section>
            <p className="mb-1.5 flex items-center gap-1.5 font-medium text-ink"><span className={cn('size-2 rounded-full', DOT[toneOf(workloss)])} aria-hidden /> Workloss (Cognos)</p>
            <DataStatusList />
          </section>
          <section className="border-t border-line pt-3">
            <p className="mb-1.5 flex items-center gap-1.5 font-medium text-ink"><span className={cn('size-2 rounded-full', DOT[toneOf(prodBehind)])} aria-hidden /> Productivity reports</p>
            {sources.length ? (
              <dl className="space-y-1.5">
                {sources.map((r) => (
                  <div key={r.source} className="flex items-baseline justify-between gap-2">
                    <dt className="text-ink-3">{SOURCE_LABEL[r.source]}</dt>
                    <dd className="text-right tabular">
                      through {r.through ? date(r.through, 'MMM d') : '—'}
                      {r.importedAt ? <span className="block text-2xs text-ink-3">imported {new Date(r.importedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span> : null}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : <p className="text-ink-3">No productivity snapshot imported yet.</p>}
            <div className="mt-2.5"><ImportControls compact /></div>
          </section>
          <p className="border-t border-line pt-2.5 text-2xs text-ink-3">
            Green: current; amber: 2 to 4 days behind; red: older. Today and the data lag in{' '}
            <Link to="/settings?section=rules" className="underline underline-offset-2">Settings › Rules</Link> set what current means.
          </p>
        </div>
      )}
    </Popover>
  );
}

let startedThisSession = false;

/**
 * Imports new files of the Productivity Reports folder once, a few seconds after the desktop app opens (Settings ›
 * Productivity sources can turn it off). Files already imported are recognised and left as they are; nothing is
 * deleted or replaced except by the importer's normal rules (a newer snapshot of the same period replaces an older one).
 */
export function AutoImportOnStart() {
  const settings = useSettings();
  const qc = useQueryClient();
  const toast = useToast();
  const root = settings.data?.productivityRoot ?? '';
  const on = settings.data?.autoImport ?? false;
  useEffect(() => {
    if (startedThisSession || !isTauri() || !root || !on) return;
    const t = window.setTimeout(() => {
      if (startedThisSession) return;
      startedThisSession = true;
      void runImport(desktopFiles(root), qc).then((report) => {
        if (!report) return;
        const c = outcomeCounts(report);
        const fresh = (c.activated ?? 0) + (c.replaced ?? 0);
        const bad = (c.failed ?? 0) + (c.rejected ?? 0) + (c.review ?? 0);
        if (bad) toast.warning('Productivity import at start: some files need a look', `${fresh} new, ${bad} not used or held for review. Details in Productivity › Sources.`);
        else if (fresh) toast.success('Productivity data updated', `${fresh} new snapshot${fresh === 1 ? '' : 's'} imported when the app opened.`);
      });
    }, 4000);
    return () => window.clearTimeout(t);
  }, [root, on, qc, toast]);
  return null;
}
