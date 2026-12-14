import type { ColumnDef } from '@tanstack/react-table';
import { Files } from 'lucide-react';
import { useState } from 'react';
import { Card, CardHeader } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Segmented } from '@/components/ui/segmented';
import type { SnapshotListRow } from '@/repositories/productivity.repo';
import { fullMonth } from '@/services/productivity/validate';
import { SnapshotSheet } from './Drilldowns';
import { SOURCE_LABEL, TrustBadge, count, monthLabel, trustOf } from './labels';
import { useSnapshots } from './state';

type Show = 'all' | 'active' | 'superseded' | 'review' | 'rejected';

/** Every file the importer has seen, with its status and reason. Diagnostics files are never imported or listed. */
export function SnapshotsPanel() {
  const snaps = useSnapshots();
  const [show, setShow] = useState<Show>('all');
  const [open, setOpen] = useState<SnapshotListRow | null>(null);
  const rows = (snaps.data ?? []).filter((s) => show === 'all' || s.status === show);
  const columns: ColumnDef<SnapshotListRow, unknown>[] = [
    { header: 'Source', accessorFn: (s) => SOURCE_LABEL[s.source], id: 'source' },
    { header: 'Month', accessorFn: (s) => s.period_key ?? `${s.period_start ?? '?'} to ${s.period_end ?? '?'}`, id: 'month', cell: (c) => {
      const s = c.row.original;
      if (!s.period_key) return <span className="text-ink-3">{c.getValue() as string}</span>;
      // A month to date counts until a longer one or the full month replaces it: say how far it reaches.
      const partial = s.period_start && s.period_end && !fullMonth(s.period_start, s.period_end);
      return partial ? <span>{monthLabel(s.period_key)} <span className="text-ink-3">· to {s.period_end!.slice(8).replace(/^0/, '')}</span></span> : monthLabel(s.period_key);
    } },
    { header: 'Status', accessorFn: (s) => trustOf(s), id: 'status', cell: (c) => <TrustBadge trust={trustOf(c.row.original)} /> },
    { header: 'Detail rows', accessorKey: 'detail_rows', meta: { align: 'right' }, cell: (c) => count(c.row.original.detail_rows) },
    { header: 'Kept out', accessorKey: 'excluded_rows', meta: { align: 'right' }, cell: (c) => count(c.row.original.excluded_rows) },
    {
      header: 'Warnings', id: 'warnings', meta: { align: 'right' }, accessorFn: (s) => s.anomalies_critical + s.anomalies_warning,
      cell: (c) => {
        const s = c.row.original;
        return <span className={s.anomalies_critical ? 'text-bad-ink' : s.anomalies_warning ? 'text-warn-ink' : 'text-ink-3'}>{count(s.anomalies_critical + s.anomalies_warning)}</span>;
      },
    },
    { header: 'Notes', accessorKey: 'anomalies_info', meta: { align: 'right' }, cell: (c) => count(c.row.original.anomalies_info) },
    { header: 'Downloaded', accessorKey: 'downloaded_at', cell: (c) => <span className="tabular">{c.row.original.downloaded_at?.replace('T', ' ').slice(0, 16) ?? '—'}</span> },
    { header: 'SHA-256', accessorKey: 'sha256', cell: (c) => <span className="font-mono text-[11px] text-ink-3">{c.row.original.sha256?.slice(0, 10) ?? '—'}</span> },
    { header: 'Reason', accessorKey: 'status_reason', cell: (c) => <span className="block max-w-[28rem] truncate text-ink-2" title={c.row.original.status_reason ?? undefined}>{c.row.original.status_reason ?? ''}</span> },
  ];
  const n = (st: Show) => (snaps.data ?? []).filter((s) => st === 'all' || s.status === st).length;
  return (
    <Card>
      <CardHeader
        title="Snapshots"
        description="One row per downloaded file. Select one for its manifest, header, checks, rows kept out of the facts and import history."
        actions={
          <Segmented<Show>
            label="Show"
            value={show}
            onChange={setShow}
            options={[
              { value: 'all', label: `All ${n('all')}` },
              { value: 'active', label: `Active ${n('active')}` },
              { value: 'superseded', label: `Superseded ${n('superseded')}` },
              { value: 'review', label: `Held ${n('review')}` },
              { value: 'rejected', label: `Rejected ${n('rejected')}` },
            ]}
          />
        }
      />
      <div className="p-4">
        <DataTable
          data={rows}
          columns={columns}
          rowKey={(s) => s.id}
          loading={snaps.isLoading}
          onRowClick={setOpen}
          selectedKey={open?.id ?? null}
          maxHeight="calc(100vh - 260px)"
          empty={<EmptyState icon={Files} title="No snapshots in this view" />}
        />
      </div>
      <SnapshotSheet snapshot={open} onClose={() => setOpen(null)} />
    </Card>
  );
}
