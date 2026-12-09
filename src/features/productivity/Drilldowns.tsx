import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Sheet } from '@/components/ui/sheet';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import {
  anomalies, excludedRows, importLog, runKeyRows, sourceRows, type AnomalyGroup, type AnomalyRow, type SnapshotListRow,
} from '@/repositories/productivity.repo';
import { confirmScope } from '@/services/productivity/importer';
import type { ValidationIssue } from '@/services/productivity/validate';
import type { RunDiscrepancy } from '@/services/productivity/kpi';
import { errorMessage } from '@/utils/errors';
import { SEVERITY_TONE, SOURCE_LABEL, TRUST_HELP, TrustBadge, anomalyLabel, count, hours, monthLabel, sourceReport, trustOf } from './labels';
import { PQ, useSnapshots } from './state';

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[9.5rem_1fr] gap-x-3 gap-y-1.5 text-xs">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-3">{k}</dt>
          <dd className="min-w-0 break-words text-ink">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-t border-line px-5 py-4 first:border-t-0">
    <h3 className="mb-2 text-xs font-medium text-ink-2">{title}</h3>
    {children}
  </section>
);
const parseJson = (s: string | null): unknown => {
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
};

/**
 * The original rows of a snapshot, header and value side by side, with where they came from: snapshot, file, row
 * number and hash. This is the end of every drill-down: a figure can always be traced back to these rows.
 */
export function SourceRowsView({ snapshotId, rowNumbers }: { snapshotId: number; rowNumbers: number[] }) {
  const q = useQuery({
    queryKey: [...PQ, 'source-rows', snapshotId, rowNumbers],
    queryFn: async () => {
      const db = await getDb();
      const [rows, snap] = await Promise.all([sourceRows(db, snapshotId, rowNumbers), db.select<{ file_name: string | null; sha256: string | null; status: string }>('SELECT file_name, sha256, status FROM prod_snapshots WHERE id = ?', [snapshotId])]);
      return { ...rows, file: snap[0]?.file_name ?? null, sha: snap[0]?.sha256 ?? null, status: snap[0]?.status ?? '' };
    },
  });
  if (q.isLoading) return <p className="text-xs text-ink-3">Loading source rows…</p>;
  if (!q.data?.rows.length) return <p className="text-xs text-ink-3">No stored source rows for this selection (rejected files keep their reasons only).</p>;
  const { header, folder, file, sha, rows } = q.data;
  const blank = <span className="text-ink-3">(blank)</span>;
  if (rows.length > 2) {
    // Several rows of one file: one line each, the file's columns across, so they can be compared.
    return (
      <div className="rounded-lg border border-line">
        <p className="border-b border-line bg-surface-2 px-3 py-1.5 text-2xs text-ink-3">
          Snapshot {snapshotId} · {folder}/{file ?? '?'} · {rows.length} data rows (header not counted) · SHA-256 {sha?.slice(0, 12) ?? '?'}…
        </p>
        <div className="max-h-[50vh] overflow-auto">
          <table className="border-separate border-spacing-0 text-xs">
            <thead className="sticky top-0">
              <tr>
                <th scope="col" className="border-b border-line bg-surface-2 px-2.5 py-1 text-left font-medium text-ink-3">Row</th>
                {header.map((h, i) => (
                  <th key={`${h}-${i}`} scope="col" className="border-b border-line bg-surface-2 px-2.5 py-1 text-left font-medium whitespace-nowrap text-ink-3">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.row_number} title={r.is_detail ? undefined : `Not a fact: ${r.exclusion ?? ''}`}>
                  <td className="border-b border-line px-2.5 py-1 tabular text-ink-3">{r.row_number}</td>
                  {header.map((h, i) => (
                    <td key={`${h}-${i}`} className="border-b border-line px-2.5 py-1 font-mono text-[11px] whitespace-nowrap">{r.fields[i] === '' ? blank : r.fields[i]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.row_number} className="rounded-lg border border-line">
          <p className="border-b border-line bg-surface-2 px-3 py-1.5 text-2xs text-ink-3">
            Snapshot {snapshotId} · {folder}/{file ?? '?'} · data row {r.row_number} (header not counted) · SHA-256 {sha?.slice(0, 12) ?? '?'}…
            {!r.is_detail ? <span className="text-warn-ink"> · not a fact: {r.exclusion}</span> : null}
          </p>
          <table className="w-full text-xs">
            <tbody>
              {header.map((h, i) => (
                <tr key={`${h}-${i}`}>
                  <th scope="row" className="w-48 border-b border-line px-3 py-1 text-left font-normal text-ink-3">{h}</th>
                  <td className="border-b border-line px-3 py-1 font-mono text-[11px] break-all">{r.fields[i] === '' ? blank : r.fields[i]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

/** Everything known about one snapshot: status and why, file identity, manifest, header, anomalies and its log. */
export function SnapshotSheet({ snapshot, onClose }: { snapshot: SnapshotListRow | null; onClose: () => void }) {
  const s = snapshot;
  const qc = useQueryClient();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const extra = useQuery({
    enabled: Boolean(s),
    queryKey: [...PQ, 'snapshot-extra', s?.id],
    queryFn: async () => {
      const db = await getDb();
      const [log, excluded, codes] = await Promise.all([
        importLog(db, 50, s!.folder),
        excludedRows(db, s!.id),
        db.select<{ code: string; severity: keyof typeof SEVERITY_TONE; n: number }>('SELECT code, severity, COUNT(*) AS n FROM prod_anomalies WHERE snapshot_id = ? GROUP BY code, severity ORDER BY n DESC', [s!.id]),
      ]);
      return { log, excluded, codes };
    },
  });
  const trust = s ? trustOf(s) : 'verified';
  const rawErrors = s ? parseJson(s.errors) : null;
  const errors: ValidationIssue[] = Array.isArray(rawErrors) ? rawErrors.map((e) => (typeof e === 'string' ? { message: e } : (e as ValidationIssue))) : [];
  const manifest = s ? parseJson(s.manifest) : null;
  const header = s ? (parseJson(s.header) as string[] | null) : null;
  const canConfirm = s?.status === 'review' && s.period_key !== null;

  const confirm = async () => {
    if (!s) return;
    setBusy(true);
    try {
      await confirmScope(await getDb(), s.id);
      await qc.invalidateQueries({ queryKey: PQ });
      toast.success('Snapshot activated', `${SOURCE_LABEL[s.source]} ${monthLabel(s.period_key)} now counts as manually confirmed.`);
      setConfirming(false);
      onClose();
    } catch (e) {
      toast.error('Not activated', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={Boolean(s)} onClose={onClose} panelId="prod-snapshot" width={640} title={s ? `${SOURCE_LABEL[s.source]} · ${s.period_start ?? '?'} to ${s.period_end ?? '?'}` : ''} subtitle={s ? `Snapshot ${s.id}` : undefined}>
      {s ? (
        <div>
          <Section title="Status">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <TrustBadge trust={trust} />
              <span className="text-xs text-ink-3">{TRUST_HELP[trust]}</span>
            </div>
            {s.status_reason && !errors.length ? <p className="text-xs text-ink-2">{s.status_reason}</p> : null}
            {errors.length ? (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-bad-ink">
                {errors.map((e, i) => (
                  <li key={`${i}-${e.message}`}>
                    {e.message}
                    {e.rows?.length ? (
                      <span className="block text-ink-3">
                        Lines of {s.file_name ?? 'the file'} (line 1 is the header): {e.rows.slice(0, 12).join(', ')}
                        {e.rows.length > 12 ? ` and ${count(e.rows.length - 12)} more` : ''}. A rejected file keeps its reasons, not its rows.
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {canConfirm ? (
              <div className="mt-3">
                <Button size="sm" onClick={() => setConfirming(true)}>Confirm scope and activate…</Button>
              </div>
            ) : null}
          </Section>
          <Section title="File">
            <Facts
              rows={[
                ['Report', s.report_name ?? sourceReport(s.source)],
                ['Folder', s.folder],
                ['File', s.file_name],
                ['SHA-256', <span key="sha" className="font-mono text-[11px]">{s.sha256}</span>],
                ['Size', s.size_bytes !== null ? `${count(s.size_bytes)} bytes` : null],
                ['Requested period', `${s.period_start ?? '?'} to ${s.period_end ?? '?'}`],
                ['Dates in rows', s.observed_date_min ? `${s.observed_date_min} to ${s.observed_date_max}` : s.status === 'rejected' ? 'Not recorded (file rejected)' : 'No row dates (scope confirmed by hand)'],
                ['Downloaded', s.downloaded_at],
                ['Imported', s.imported_at],
                ['Activated', s.activated_at],
                ['Superseded', s.superseded_at ? `${s.superseded_at}${s.superseded_by ? ` by snapshot ${s.superseded_by}` : ''}` : null],
                ['Rows', `${count(s.physical_rows)} in file · ${count(s.detail_rows)} detail · ${count(s.excluded_rows)} kept out of facts`],
                ['Parser / contract', `${s.parser_version} / v${s.contract_version}`],
              ]}
            />
          </Section>
          {extra.data?.codes.length ? (
            <Section title="Anomalies">
              <ul className="space-y-1 text-xs">
                {extra.data.codes.map((c) => (
                  <li key={`${c.code}-${c.severity}`} className="flex items-center gap-2">
                    <Badge tone={SEVERITY_TONE[c.severity]}>{c.severity}</Badge>
                    <span>{anomalyLabel(c.code)}</span>
                    <span className="ml-auto text-ink-3 tabular">{count(c.n)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-2xs text-ink-3">Open Data quality to see each row behind these counts.</p>
            </Section>
          ) : null}
          {extra.data?.excluded.length ? (
            <Section title="Rows kept out of the facts">
              <SourceRowsView snapshotId={s.id} rowNumbers={extra.data.excluded} />
            </Section>
          ) : null}
          {header?.length ? (
            <Section title={`Header (${header.length} columns, as in the file)`}>
              <p className="font-mono text-[11px] leading-relaxed text-ink-2 break-words">{header.map((h) => JSON.stringify(h)).join(' · ')}</p>
            </Section>
          ) : null}
          {manifest ? (
            <Section title="Manifest">
              <pre className="max-h-72 overflow-auto rounded-md bg-surface-2 p-3 font-mono text-[11px] leading-relaxed">{JSON.stringify(manifest, null, 2)}</pre>
            </Section>
          ) : null}
          {extra.data?.log.length ? (
            <Section title="Import log">
              <ul className="space-y-1.5 text-xs">
                {extra.data.log.map((l) => (
                  <li key={l.id}>
                    <span className="text-ink-3 tabular">{l.at.replace('T', ' ').slice(0, 19)}</span> <Badge tone="outline">{l.outcome}</Badge> {l.message}
                    {l.details ? (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-ink-3">Change log</summary>
                        <pre className="mt-1 max-h-60 overflow-auto rounded-md bg-surface-2 p-2 font-mono text-[11px]">{JSON.stringify(parseJson(l.details), null, 2)}</pre>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>
      ) : null}
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Confirm the scope of this snapshot?"
        description="The rows passed every check, but the manifest does not confirm the Cognos filter scope. Activate it only if you checked the export's filters (plant 12, Flame setup, this month)."
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void confirm()}>{busy ? 'Activating…' : 'Confirm and activate'}</Button>
          </>
        }
      />
    </Sheet>
  );
}

/** Opens a snapshot by id from anywhere in the section. */
export function useSnapshotById(id: number | null): SnapshotListRow | null {
  const snaps = useSnapshots();
  return id === null ? null : (snaps.data?.find((s) => s.id === id) ?? null);
}

const PAGE = 100;
/** One group of anomalies, row by row, each with its original source row one click away. */
export function AnomalySheet({ group, onClose }: { group: AnomalyGroup | null; onClose: () => void }) {
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<AnomalyRow | null>(null);
  const q = useQuery({
    enabled: Boolean(group),
    queryKey: [...PQ, 'anomalies', group?.source, group?.code, group?.period_key, page],
    queryFn: async () => anomalies(await getDb(), { source: group!.source, code: group!.code, periodKey: group!.period_key, limit: PAGE, offset: page * PAGE }),
  });
  const close = () => {
    setPage(0);
    setSelected(null);
    onClose();
  };
  return (
    <Sheet
      open={Boolean(group)}
      onClose={close}
      panelId="prod-anomaly"
      width={720}
      title={group ? anomalyLabel(group.code) : ''}
      subtitle={group ? `${SOURCE_LABEL[group.source]} · ${monthLabel(group.period_key)} · ${count(group.count)} rows · ${group.code}` : undefined}
    >
      {group ? (
        <div className="space-y-4 px-5 py-4">
          <div className="overflow-auto rounded-lg border border-line" style={{ maxHeight: selected ? '38vh' : '70vh' }}>
            <table className="w-full border-separate border-spacing-0 text-xs">
              <thead className="sticky top-0">
                <tr>
                  {['Row', 'Machine', 'Order', 'Item', 'Date', 'Value', 'Finding'].map((h) => (
                    <th key={h} scope="col" className="border-b border-line bg-surface-2 px-2.5 py-1.5 text-left font-medium text-ink-3">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(q.data ?? []).map((a) => (
                  <tr key={a.id} tabIndex={0} onClick={() => setSelected(a)} onKeyDown={(e) => e.key === 'Enter' && setSelected(a)} className={`cursor-pointer hover:bg-surface-2 ${selected?.id === a.id ? 'bg-surface-3' : ''}`}>
                    <td className="border-b border-line px-2.5 py-1 tabular">{a.row_number ?? '—'}</td>
                    <td className="border-b border-line px-2.5 py-1">{a.machine ?? '—'}</td>
                    <td className="border-b border-line px-2.5 py-1">{a.order_num ?? '—'}</td>
                    <td className="border-b border-line px-2.5 py-1">{a.item ?? '—'}</td>
                    <td className="border-b border-line px-2.5 py-1 whitespace-nowrap">{a.date ?? '—'}</td>
                    <td className="border-b border-line px-2.5 py-1 text-right tabular">{a.value === null ? '—' : hours(a.value, 4)}</td>
                    <td className="border-b border-line px-2.5 py-1 text-ink-2">{a.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-ink-3">
              Rows {page * PAGE + 1}–{Math.min((page + 1) * PAGE, group.count)} of {count(group.count)}. Select a row to see it as it is in the file.
            </span>
            <span className="flex gap-1.5">
              <Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button size="sm" disabled={(page + 1) * PAGE >= group.count} onClick={() => setPage(page + 1)}>Next</Button>
            </span>
          </div>
          {selected && selected.row_number !== null ? (
            <div>
              <h3 className="mb-2 text-xs font-medium text-ink-2">Source row {selected.row_number}</h3>
              <SourceRowsView snapshotId={selected.snapshot_id} rowNumbers={[selected.row_number]} />
            </div>
          ) : selected ? (
            <p className="text-xs text-ink-3">This finding is about the whole file, not one row.</p>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}

/** The OEE and event-log rows behind one run-hours difference. */
export function RunKeySheet({ item, onClose }: { item: RunDiscrepancy | null; onClose: () => void }) {
  const q = useQuery({
    enabled: Boolean(item),
    queryKey: [...PQ, 'run-key', item?.machine, item?.orderNum, item?.date],
    queryFn: async () => runKeyRows(await getDb(), { machine: item!.machine, orderNum: item!.orderNum, date: item!.date }),
  });
  const bySnap = (source: 'oee' | 'events') => {
    const rows = (q.data ?? []).filter((r) => r.source === source);
    const snaps = [...new Set(rows.map((r) => r.snapshot_id))];
    return snaps.map((id) => ({ id, rows: rows.filter((r) => r.snapshot_id === id).map((r) => r.row_number) }));
  };
  return (
    <Sheet open={Boolean(item)} onClose={onClose} panelId="prod-run-key" width={720} title={item ? `${item.machine} · order ${item.orderNum} · ${item.date}` : ''} subtitle="Run hours: OEE export against the machine event log">
      {item ? (
        <div className="space-y-4 px-5 py-4">
          <Facts
            rows={[
              ['OEE RunHours', hours(item.oeeRunHours, 6)],
              ['Event Running hours', hours(item.eventsRunHours, 6)],
              ['Difference (OEE − events)', <span key="d" className="text-bad-ink tabular">{hours(item.difference, 6)} h</span>],
            ]}
          />
          <p className="text-xs text-ink-3">Neither source overrides the other. The rows below are exactly what each file says for this machine, order and date.</p>
          {(['oee', 'events'] as const).map((src) => (
            <div key={src}>
              <h3 className="mb-2 text-xs font-medium text-ink-2">{src === 'oee' ? 'OEE export rows' : 'Running events (attributed to their start date)'}</h3>
              {bySnap(src).length ? bySnap(src).map((g) => <SourceRowsView key={g.id} snapshotId={g.id} rowNumbers={g.rows} />) : <p className="text-xs text-ink-3">No rows.</p>}
            </div>
          ))}
        </div>
      ) : null}
    </Sheet>
  );
}
