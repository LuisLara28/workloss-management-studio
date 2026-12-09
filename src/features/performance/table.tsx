import { AlertTriangle, ArrowDown, ArrowUp, Columns3, Download, Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Popover } from '@/components/ui/popover';
import { Segmented } from '@/components/ui/segmented';
import { useToast } from '@/features/notifications/toast';
import { DAY_STATUS_LABEL, type PerformanceData, type PerformanceRow } from '@/services/performance.service';
import { saveFile, toCsv, toXlsx, type ExportColumn } from '@/services/export';
import { cn } from '@/utils/cn';
import { errorMessage } from '@/utils/errors';
import { date, money } from '@/utils/format';
import { EvaluationDot } from './daily-details';
import { acct, pct1 } from './format';

type Summary = PerformanceData['summary'];
type Line = (PerformanceRow & { summary?: false }) | (Summary & { summary: true; date: 'Summary' });

interface Col {
  key: string;
  label: string;
  /** Shown as a marker in the header: the formula is not validated yet. */
  pending?: string;
  note?: string;
  sort?: (r: PerformanceRow) => number | string | null;
  cell: (r: Line) => ReactNode;
  exp: (r: Line) => number | string | null;
}

const neg = (n: number | null | undefined, text: string) => <span className={cn(n !== null && n !== undefined && n < 0 && 'text-neg')}>{text}</span>;

const COLUMNS: Col[] = [
  { key: 'alloc', label: 'AllocCost', note: 'Finished $ + Net Workloss $ (validated against the Cognos report)', sort: (r) => r.allocCost, cell: (r) => neg(r.allocCost, money(r.allocCost)), exp: (r) => r.allocCost },
  { key: 'finished', label: 'Finished $', sort: (r) => r.finished, cell: (r) => money(r.finished), exp: (r) => r.finished },
  {
    key: 'gross',
    label: 'Gross Workloss $',
    note: 'Cognos “Gross Worklss $”. Empty when the source file has no such column; * when only some rows carry it.',
    sort: (r) => r.gross,
    cell: (r) => (r.gross === null ? <span className="text-ink-3" title="Not in the imported source data">—</span> : <>{neg(r.gross, acct(r.gross))}{r.grossPartial ? <span title="Only part of the cost rows carry Gross Workloss">*</span> : null}</>),
    exp: (r) => r.gross,
  },
  { key: 'net', label: 'Net Workloss $', sort: (r) => r.net, cell: (r) => neg(r.net, acct(r.net)), exp: (r) => r.net },
  { key: 'prelam', label: 'PreLam $', note: 'Adjusted Pre-Lam (Pre-Lam − Net WL when Pre-Lam ≠ 0), matches the report', sort: (r) => r.preLam, cell: (r) => neg(r.preLam, acct(r.preLam)), exp: (r) => r.preLam },
  { key: 'closed', label: 'Closed %', pending: 'Pending validation: the report’s formula can not be derived yet. Order Status is imported from Cognos files.', cell: () => <span className="text-ink-3">—</span>, exp: () => null },
  {
    key: 'rate',
    label: 'Net Work Cost %',
    note: 'Net Workloss ÷ (Finished − PreLam). Summary: ratio of the sums, not an average of days.',
    sort: (r) => r.rate,
    cell: (r) => {
      const ev = r.evaluation;
      return (
        <span
          className={cn('rounded px-1 py-0.5 font-medium', ev.status === 'above_target' && 'bg-bad-soft text-bad-ink', ev.status === 'on_target' && 'text-good-ink')}
          title={ev.target === null ? undefined : `Target ≤ ${pct1(ev.target)} (${ev.gapPp !== null ? `${ev.gapPp >= 0 ? '+' : '−'}${Math.abs(ev.gapPp).toFixed(2)} pp` : 'no rate'})`}
        >
          {neg(r.rate, pct1(r.rate))}
        </span>
      );
    },
    exp: (r) => r.rate,
  },
  {
    key: 'mtd',
    label: 'MTD Avg',
    pending: 'Month-to-date ratio of sums from the 1st of the month through the row. Pending validation: the Cognos sample shows one value (2.9 %) on every row, equal to the 28-day ratio.',
    sort: (r) => r.mtdRate,
    cell: (r) => <span className={cn(r.mtdEvaluation.status === 'above_target' && 'text-bad-ink')}>{neg(r.mtdRate, pct1(r.mtdRate))}</span>,
    exp: (r) => r.mtdRate,
  },
  { key: 'unexpl', label: 'Unexplained $', sort: (r) => r.unexplained, cell: (r) => neg(r.unexplained, acct(r.unexplained)), exp: (r) => r.unexplained },
  { key: 'unexplPct', label: 'Unexplained %', note: 'Unexplained $ ÷ (Finished − PreLam)', sort: (r) => r.unexplainedRate, cell: (r) => neg(r.unexplainedRate, pct1(r.unexplainedRate)), exp: (r) => r.unexplainedRate },
  {
    key: 'tbr',
    label: 'To Be Reworked $',
    pending: 'Pending validation: Cognos gives To Be Reworked Qty; the $ formula is not confirmed.',
    cell: (r) => <span className="text-ink-3" title={r.toBeReworkedQty !== null ? `To Be Reworked Qty ${r.toBeReworkedQty}` : undefined}>—</span>,
    exp: () => null,
  },
];

type Filter = 'production' | 'all' | 'above' | 'on' | 'incomplete';
const HIDDEN_KEY = 'wms.perf.hidden';

export function PerformanceTable({ data, onDay }: { data: PerformanceData; onDay: (d: string) => void }) {
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('production');
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: 'date', desc: false });
  const [compact, setCompact] = useState(false);
  const [max, setMax] = useState(false);
  const [hidden, setHidden] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') as string[];
    } catch {
      return [];
    }
  });
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
    } catch {
      /* visibility still applies for this session */
    }
  }, [hidden]);
  useEffect(() => {
    if (!max) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMax(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [max]);

  const cols = COLUMNS.filter((c) => !hidden.includes(c.key));
  const rows = useMemo(() => {
    const f = data.rows.filter((r) =>
      filter === 'all' ? true : filter === 'production' ? r.orders > 0 : filter === 'incomplete' ? r.status === 'incomplete' : r.evaluation.status === (filter === 'above' ? 'above_target' : 'on_target'),
    );
    const col = COLUMNS.find((c) => c.key === sort.key);
    const key = (r: PerformanceRow) => (col?.sort ? col.sort(r) : r.date);
    return [...f].sort((a, b) => {
      const x = key(a);
      const y = key(b);
      if (x === y) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return (x < y ? -1 : 1) * (sort.desc ? -1 : 1);
    });
  }, [data.rows, filter, sort]);

  const summary: Line = { ...data.summary, summary: true, date: 'Summary' };
  const cellY = compact ? 'py-1' : 'py-(--cell-py)';

  const exportAs = async (kind: 'xlsx' | 'csv') => {
    const columns: ExportColumn<Line>[] = [
      { key: 'date', label: 'RunDate', value: (r) => r.date },
      ...COLUMNS.map((c) => ({ key: c.key, label: c.pending ? `${c.label} (pending validation)` : c.label, value: c.exp })),
      { key: 'status', label: 'Day status', value: (r) => (r.summary ? '' : DAY_STATUS_LABEL[r.status]) },
      { key: 'target', label: 'Target', value: (r) => r.target },
    ];
    const lines: Line[] = [...rows, summary];
    const name = `Workloss_Performance_${data.from}_${data.to}.${kind}`;
    try {
      const saved = await saveFile(name, kind === 'xlsx' ? await toXlsx(lines, columns, 'Performance') : toCsv(lines, columns));
      if (saved) toast.success('Exported', saved);
    } catch (e) {
      toast.error('Export failed', errorMessage(e));
    }
  };

  const onKey = (e: React.KeyboardEvent, i: number, d: string) => {
    const go = (n: number) => {
      e.preventDefault();
      rowRefs.current[Math.max(0, Math.min(rows.length - 1, n))]?.focus();
    };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(rows.length - 1);
    else if (e.key === 'Enter' && rows[i]!.orders > 0) onDay(d);
  };

  const header = (key: string, label: string, col?: Col, first = false) => {
    const active = sort.key === key;
    return (
      <th
        key={key}
        scope="col"
        aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}
        className={cn('sticky top-0 z-20 border-b border-line bg-surface-2 px-2.5 py-2 font-medium whitespace-nowrap text-ink-3', first ? 'left-0 z-30 text-left' : 'text-right')}
      >
        <button
          type="button"
          disabled={!first && !col?.sort}
          onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== 'date' }))}
          className={cn('inline-flex items-center gap-1', (first || col?.sort) && 'hover:text-ink')}
          title={col?.pending ?? col?.note}
        >
          {label}
          {col?.pending ? <span className="rounded bg-warn-soft px-1 text-[9px] font-semibold text-warn-ink">PV</span> : null}
          {active ? sort.desc ? <ArrowDown size={11} /> : <ArrowUp size={11} /> : null}
        </button>
      </th>
    );
  };

  const table = (
    <div className={cn('overflow-auto rounded-lg border border-line', max ? 'min-h-0 flex-1' : 'max-h-[460px]')}>
      <table className="w-full border-separate border-spacing-0 text-xs tabular">
        <thead>
          <tr>
            {header('date', 'RunDate', undefined, true)}
            {cols.map((c) => header(c.key, c.label, c))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const muted = r.orders === 0;
            return (
              <tr
                key={r.date}
                ref={(el) => {
                  rowRefs.current[i] = el;
                }}
                tabIndex={0}
                onKeyDown={(e) => onKey(e, i, r.date)}
                onClick={() => r.orders > 0 && onDay(r.date)}
                aria-label={`${date(r.date, 'MMMM d')}${muted ? `, ${DAY_STATUS_LABEL[r.status]}` : ''}`}
                className={cn('group outline-none', r.orders > 0 && 'cursor-pointer', muted && 'text-ink-3')}
              >
                <td className={cn('sticky left-0 z-10 border-b border-line bg-surface px-2.5 whitespace-nowrap group-hover:bg-surface-2 group-focus:bg-accent-soft', cellY)}>
                  <span className="flex items-center gap-2">
                    {r.status === 'incomplete' ? (
                      <AlertTriangle size={11} className="text-warn" aria-label="Incomplete data" />
                    ) : (
                      <EvaluationDot ev={r.evaluation} />
                    )}
                    {date(r.date, 'M/d/yy')}
                    {muted ? <span className="text-2xs">{DAY_STATUS_LABEL[r.status]}</span> : null}
                  </span>
                </td>
                {cols.map((c) => (
                  <td key={c.key} title={r.status === 'incomplete' ? r.issues.join('; ') : undefined} className={cn('border-b border-line px-2.5 text-right whitespace-nowrap group-hover:bg-surface-2 group-focus:bg-accent-soft', cellY)}>
                    {muted ? '—' : c.cell(r)}
                  </td>
                ))}
              </tr>
            );
          })}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={cols.length + 1} className="py-6 text-center text-ink-3">
                No days match this filter.
              </td>
            </tr>
          ) : null}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className="sticky bottom-0 left-0 z-30 border-t border-line-strong bg-surface-3 px-2.5 py-2">Summary</td>
            {cols.map((c) => (
              <td key={c.key} className="sticky bottom-0 z-20 border-t border-line-strong bg-surface-3 px-2.5 py-2 text-right whitespace-nowrap">
                {c.cell(summary)}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );

  return (
    <div className={cn(max ? 'fixed inset-0 z-50 flex flex-col gap-3 bg-canvas p-5' : 'space-y-2.5')}>
      <div className="flex flex-wrap items-center gap-2">
        {max ? <h2 className="mr-2 text-sm font-semibold">Daily Performance Table</h2> : null}
        <Segmented
          label="Days shown"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'production', label: 'Production days' },
            { value: 'all', label: 'All days' },
            { value: 'above', label: 'Above target' },
            { value: 'on', label: 'On target' },
            { value: 'incomplete', label: 'Incomplete' },
          ]}
        />
        <label className="flex items-center gap-1.5 text-xs text-ink-2">
          <input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} /> Compact
        </label>
        <span className="flex-1" />
        <Popover
          align="end"
          className="w-60 p-2"
          trigger={({ toggle }) => (
            <Button size="sm" variant="ghost" onClick={toggle}>
              <Columns3 size={13} /> Columns{hidden.length ? ` (${COLUMNS.length - hidden.length}/${COLUMNS.length})` : ''}
            </Button>
          )}
        >
          {() => (
            <div className="space-y-0.5">
              {COLUMNS.map((c) => (
                <label key={c.key} className="flex items-center gap-2 rounded px-2 py-1 text-xs hover:bg-surface-2">
                  <input type="checkbox" checked={!hidden.includes(c.key)} onChange={(e) => setHidden((h) => (e.target.checked ? h.filter((k) => k !== c.key) : [...h, c.key]))} />
                  {c.label}
                </label>
              ))}
            </div>
          )}
        </Popover>
        <Button size="sm" variant="ghost" onClick={() => void exportAs('xlsx')}>
          <Download size={13} /> Excel
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void exportAs('csv')}>
          <Download size={13} /> CSV
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setMax((m) => !m)} aria-label={max ? 'Restore table size' : 'Maximize table'}>
          {max ? <Minimize2 size={13} /> : <Maximize2 size={13} />} {max ? 'Restore' : 'Maximize'}
        </Button>
      </div>
      {table}
      <p className="text-2xs text-ink-3">
        Arrow keys move between days, Enter opens the day. Negative values are in parentheses. PV marks columns pending validation.
      </p>
    </div>
  );
}
