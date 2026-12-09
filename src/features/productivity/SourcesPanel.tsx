import { Gauge } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import type { SnapshotListRow } from '@/repositories/productivity.repo';
import { SOURCE_IDS, type SourceId } from '@/services/productivity/contracts';
import { cn } from '@/utils/cn';
import { SnapshotSheet } from './Drilldowns';
import { ImportControls, LastImport } from './ImportControls';
import { SOURCE_LABEL, TRUST_HELP, TRUST_LABEL, TrustBadge, count, monthLabel, sourceReport, trustOf, type Trust } from './labels';
import { useActiveCounts, useImportLog, useSnapshots } from './state';

const plural = (n: number, word: string) => `${count(n)} ${word}${Number(n) === 1 ? '' : 's'}`;

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-32" title={hint}>
      <p className="text-2xs text-ink-3">{label}</p>
      <p className="text-lg font-medium tabular">{value}</p>
    </div>
  );
}

/** Which months of which source are usable, at a glance, and what is waiting for a person. */
export function SourcesPanel() {
  const snaps = useSnapshots();
  const counts = useActiveCounts();
  const log = useImportLog(30);
  const [open, setOpen] = useState<SnapshotListRow | null>(null);

  const all = snaps.data ?? [];
  const months = useMemo(() => [...new Set(all.map((s) => s.period_key).filter((k): k is string => Boolean(k)))].sort(), [all]);
  const otherRanges = all.some((s) => !s.period_key && s.status !== 'rejected');
  const active = all.filter((s) => s.status === 'active');
  const records = (counts.data ?? []).reduce((a, r) => a + Number(r.rows), 0);
  const byTrust = (t: Trust) => all.filter((s) => trustOf(s) === t).length;
  const attention = all.filter((s) => s.status === 'review' || s.status === 'rejected');
  const factRows = (source: SourceId, month: string) => counts.data?.find((r) => r.source === source && r.period_key === month)?.rows;

  if (!snaps.isLoading && !all.length) {
    return (
      <Card>
        <EmptyState icon={Gauge} title="No productivity data yet" actions={<ImportControls />}>
          Import the Productivity Reports folder written by the Cognos downloader. Each valid monthly file becomes the active snapshot of its source and month; nothing
          else in Workloss changes.
        </EmptyState>
      </Card>
    );
  }

  return (
    <div className="space-y-(--gap)">
      <LastImport />
      <Card>
        <CardHeader title="Active data by source and month" description="One active snapshot per source and calendar month. Only active snapshots count in any figure; select a cell for its file, checks and history." />
        <div className="flex flex-wrap gap-x-8 gap-y-2 px-4 pt-3">
          <Stat label="Active snapshots" value={count(active.length)} />
          <Stat label="Detail records in use" value={count(records)} hint="Rows of the active snapshots' fact tables, counted from the facts themselves." />
          <Stat label={TRUST_LABEL.verified} value={count(byTrust('verified'))} hint={TRUST_HELP.verified} />
          <Stat label={TRUST_LABEL.confirmed} value={count(byTrust('confirmed'))} hint={TRUST_HELP.confirmed} />
          <Stat label={TRUST_LABEL.review} value={count(byTrust('review'))} hint={TRUST_HELP.review} />
          <Stat label={TRUST_LABEL.rejected} value={count(byTrust('rejected'))} hint={TRUST_HELP.rejected} />
        </div>
        <div className="overflow-x-auto p-4">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th scope="col" className="border-b border-line px-3 py-2 text-left font-medium text-ink-3">Source</th>
                {months.map((m) => (
                  <th key={m} scope="col" className="border-b border-line px-3 py-2 text-left font-medium text-ink-3">{monthLabel(m)}</th>
                ))}
                {otherRanges ? <th scope="col" className="border-b border-line px-3 py-2 text-left font-medium text-ink-3">Other ranges</th> : null}
              </tr>
            </thead>
            <tbody>
              {SOURCE_IDS.map((src) => (
                <tr key={src}>
                  <th scope="row" className="border-b border-line px-3 py-2.5 text-left align-top font-normal">
                    <span className="block font-medium text-ink">{SOURCE_LABEL[src]}</span>
                    <span className="text-2xs text-ink-3">{sourceReport(src)}</span>
                  </th>
                  {months.map((m) => {
                    const cell = all.filter((s) => s.source === src && s.period_key === m);
                    const act = cell.find((s) => s.status === 'active');
                    const others = cell.filter((s) => s !== act);
                    const issues = act ? act.anomalies_critical + act.anomalies_warning : 0;
                    return (
                      <td key={m} className="border-b border-line p-1.5 align-top">
                        <button
                          type="button"
                          disabled={!cell.length}
                          onClick={() => setOpen(act ?? cell[cell.length - 1] ?? null)}
                          className={cn('w-full min-w-40 rounded-lg border px-2.5 py-2 text-left transition-colors', act ? 'border-line bg-surface hover:border-line-strong hover:bg-surface-2' : 'border-dashed border-line text-ink-3', !cell.length && 'cursor-default')}
                        >
                          {act ? (
                            <>
                              <TrustBadge trust={trustOf(act)} short />
                              <span className="mt-1 block text-sm font-medium tabular text-ink">{count(factRows(src, m) ?? act.detail_rows)}</span>
                              <span className="block text-2xs text-ink-3">
                                records · {issues ? plural(issues, 'warning') : 'no warnings'}
                                {act.anomalies_info ? ` · ${plural(act.anomalies_info, 'note')}` : ''}
                              </span>
                            </>
                          ) : (
                            <span className="block py-1">{cell.length ? 'Nothing active' : 'No file'}</span>
                          )}
                          {others.length ? (
                            <span className="mt-1 flex flex-wrap gap-1">
                              {(['superseded', 'rejected', 'review'] as Trust[]).map((t) => {
                                const n = others.filter((s) => trustOf(s) === t).length;
                                return n ? <Badge key={t} tone={t === 'rejected' ? 'bad' : t === 'review' ? 'warn' : 'neutral'}>{n} {TRUST_LABEL[t].toLowerCase()}</Badge> : null;
                              })}
                            </span>
                          ) : null}
                        </button>
                      </td>
                    );
                  })}
                  {otherRanges ? (
                    <td className="border-b border-line p-1.5 align-top text-2xs text-ink-3">
                      {all.filter((s) => s.source === src && !s.period_key && s.status !== 'rejected').map((s) => (
                        <button key={s.id} type="button" onClick={() => setOpen(s)} className="block py-0.5 underline-offset-2 hover:underline">
                          {s.period_start} to {s.period_end}
                        </button>
                      ))}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
            {(['verified', 'confirmed', 'review', 'rejected', 'superseded'] as Trust[]).map((t) => (
              <span key={t} className="flex max-w-md items-start gap-1.5 text-2xs text-ink-3">
                <TrustBadge trust={t} />
                <span className="pt-0.5">{TRUST_HELP[t]}</span>
              </span>
            ))}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Needs attention" description="Files that did not become active. Rejected files keep their reasons; held files can be activated after a person confirms them." />
        <div className="p-4">
          {attention.length ? (
            <ul className="divide-y divide-line">
              {attention.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => setOpen(s)} className="flex w-full flex-wrap items-start gap-2 py-2 text-left text-xs hover:bg-surface-2">
                    <TrustBadge trust={trustOf(s)} />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{SOURCE_LABEL[s.source]}</span> · {s.period_start ?? '?'} to {s.period_end ?? '?'} <span className="break-all text-ink-3">· {s.folder}</span>
                      <span className="block text-ink-2">{s.status_reason}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-ink-3">Nothing waiting. Every imported file is active or kept as an older version.</p>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Import log" description="The latest decisions of the importer, newest first. Replacements carry a change log of totals before and after." />
        <div className="overflow-x-auto p-4">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                {['When', 'Source', 'Outcome', 'What happened'].map((h) => (
                  <th key={h} scope="col" className="border-b border-line px-2.5 py-1.5 text-left font-medium text-ink-3">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(log.data ?? []).map((l) => (
                <tr key={l.id}>
                  <td className="border-b border-line px-2.5 py-1.5 whitespace-nowrap text-ink-3 tabular">{l.at.replace('T', ' ').slice(0, 16)}</td>
                  <td className="border-b border-line px-2.5 py-1.5 whitespace-nowrap">{SOURCE_LABEL[l.source]}</td>
                  <td className="border-b border-line px-2.5 py-1.5"><Badge tone="outline">{l.outcome}</Badge></td>
                  <td className="border-b border-line px-2.5 py-1.5 text-ink-2">{l.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <SnapshotSheet snapshot={open} onClose={() => setOpen(null)} />
    </div>
  );
}
