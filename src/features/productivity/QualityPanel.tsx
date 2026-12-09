import type { ColumnDef } from '@tanstack/react-table';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Segmented } from '@/components/ui/segmented';
import type { AnomalyGroup } from '@/repositories/productivity.repo';
import { AnomalySheet } from './Drilldowns';
import { SEVERITY_TONE, SOURCE_LABEL, anomalyLabel, count, monthLabel } from './labels';
import { useAnomalyGroups, useProgramMapping } from './state';

type Show = 'all' | 'critical' | 'warning' | 'info';

/**
 * Findings in the active snapshots. Nothing here was removed or corrected: every row stays in the facts as reported,
 * and these lists say which rows need a look before a figure that uses them is trusted.
 */
export function QualityPanel() {
  const groups = useAnomalyGroups();
  const programs = useProgramMapping();
  const [show, setShow] = useState<Show>('all');
  const [open, setOpen] = useState<AnomalyGroup | null>(null);
  const data = (groups.data ?? []).filter((g) => show === 'all' || g.severity === show);
  const total = (s: Show) => (groups.data ?? []).filter((g) => s === 'all' || g.severity === s).reduce((a, g) => a + Number(g.count), 0);
  const columns: ColumnDef<AnomalyGroup, unknown>[] = [
    { header: 'Severity', accessorKey: 'severity', cell: (c) => <Badge tone={SEVERITY_TONE[c.row.original.severity]}>{c.row.original.severity}</Badge>, size: 90 },
    { header: 'Source', accessorFn: (g) => SOURCE_LABEL[g.source], id: 'source' },
    { header: 'Month', accessorKey: 'period_key', cell: (c) => monthLabel(c.row.original.period_key) },
    { header: 'Finding', accessorFn: (g) => anomalyLabel(g.code), id: 'finding', cell: (c) => <span title={c.row.original.code}>{anomalyLabel(c.row.original.code)}</span> },
    { header: 'Rows', accessorKey: 'count', meta: { align: 'right' }, cell: (c) => count(c.row.original.count) },
    { header: 'Example', accessorKey: 'example', cell: (c) => <span className="block max-w-[34rem] truncate text-ink-2" title={c.row.original.example}>{c.row.original.example}</span> },
  ];
  const mapping = programs.data ?? [];
  return (
    <div className="space-y-(--gap)">
      <Card>
        <CardHeader
          title="Data quality findings"
          description="Grouped by source, month and finding. Rows are kept and counted as reported; select a group to see each row and its original values."
          actions={
            <Segmented<Show>
              label="Severity"
              value={show}
              onChange={setShow}
              options={[
                { value: 'all', label: `All ${count(total('all'))}` },
                { value: 'critical', label: `Critical ${count(total('critical'))}` },
                { value: 'warning', label: `Warnings ${count(total('warning'))}` },
                { value: 'info', label: `Notes ${count(total('info'))}` },
              ]}
            />
          }
        />
        <div className="p-4">
          <DataTable
            data={data}
            columns={columns}
            rowKey={(g) => `${g.source}|${g.code}|${g.severity}|${g.period_key}`}
            loading={groups.isLoading}
            onRowClick={setOpen}
            maxHeight="calc(100vh - 300px)"
            empty={<EmptyState icon={ShieldCheck} title="No findings in this view">Findings appear here after an import.</EmptyState>}
          />
        </div>
      </Card>
      {mapping.length ? (
        <Card>
          <CardHeader title="Program mapping from roll records" description="Each order and item should map to one program. Conflicts are shown, never resolved by picking one." />
          <div className="flex flex-wrap gap-6 p-4 text-xs">
            {mapping.map((m) => (
              <div key={m.mapping}>
                <p className="text-ink-3">{m.mapping === 'single' ? 'One program' : m.mapping === 'conflict' ? 'More than one program' : 'No program'}</p>
                <p className="text-lg font-medium tabular">{count(m.order_items)}</p>
                <p className="text-2xs text-ink-3">order / item keys</p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
      <AnomalySheet group={open} onClose={() => setOpen(null)} />
    </div>
  );
}
