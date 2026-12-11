import { useState } from 'react';
import { useBounds, useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Field, TextInput } from '@/components/ui/form';
import { runValidation, type Check, type ValidationResult } from '@/repositories/data-validation.repo';
import { csvLine, encodeCsv } from '@/services/csv';
import { saveFile } from '@/services/export';
import { PERSONNEL_TRACKING_START } from '@/services/validation/data-checks';
import { shiftISO } from '@/utils/dates';
import { date, money, num } from '@/utils/format';
import { cn } from '@/utils/cn';

const TONE = { error: 'bad', warning: 'warn', info: 'outline' } as const;
const safe = (v: unknown) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

function cellText(col: string, v: string | number | null) {
  if (v == null) return '—';
  if (typeof v === 'number' && /cost|workloss/i.test(col)) return money(v, { decimals: 2 });
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return date(v);
  return String(v);
}

function CheckCard({ c }: { c: Check }) {
  const [open, setOpen] = useState(false);
  const passed = c.count === 0;
  return (
    <li className="border-t border-line first:border-t-0">
      <button type="button" className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-surface-2" onClick={() => !passed && setOpen(!open)} aria-expanded={open}>
        <Badge tone={passed ? 'good' : TONE[c.severity]} className="mt-0.5 w-20 shrink-0 justify-center">{passed ? 'Passed' : c.severity === 'info' ? 'Review' : c.severity === 'warning' ? 'Warning' : 'Error'}</Badge>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-ink">{c.title}</span>
          {!passed && <span className="block text-2xs text-ink-3">{c.hint}</span>}
        </span>
        <span className="shrink-0 text-right text-xs tabular">
          {num(c.count)}
          {c.netWorkloss ? <span className="block text-2xs text-ink-3">{money(c.netWorkloss, { decimals: 2 })} Net Workloss</span> : null}
        </span>
      </button>
      {open && (
        <div className="px-4 pb-3">
          <p className="mb-2 text-2xs text-ink-2">Fix: {c.fix}</p>
          <div className="max-h-72 overflow-auto rounded-md border border-line">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-surface text-ink-3">
                <tr>{c.columns.map((h) => <th key={h} className="p-1.5 text-left font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {c.rows.map((r, i) => (
                  <tr key={i} className="border-t border-line">
                    {r.map((v, j) => <td key={j} className={cn('p-1.5', typeof v === 'number' && 'tabular')}>{cellText(c.columns[j] ?? '', v)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {c.rows.length < c.count && <p className="mt-1 text-2xs text-ink-3">Showing the first {num(c.rows.length)}; export the CSV for the list.</p>}
        </div>
      )}
    </li>
  );
}

export function ValidationPanel() {
  const bounds = useBounds();
  const cfg = useSettings().data?.calcConfig;
  const last = bounds.data?.lastDate ?? '';
  const [range, setRange] = useState({ from: '', to: '' });
  const to = range.to || last;
  const from = range.from || (to ? shiftISO(to, -89) : '');
  const [result, setResult] = useState<ValidationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    setBusy(true);
    setError('');
    try {
      if (!cfg) throw new Error('Settings are still loading.');
      if (!from || !to || from > to) throw new Error('Choose a period.');
      setResult(await runValidation(await getDb(), from, to, cfg));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    if (!result) return;
    const lines = [csvLine(['Check', 'Severity', 'Count', 'Net Workloss', 'Fix'])];
    for (const c of result.checks) lines.push(csvLine([c.title, c.count ? c.severity : 'passed', c.count, c.netWorkloss ?? '', c.fix]));
    for (const c of result.checks.filter((x) => x.rows.length)) {
      lines.push(csvLine([]), csvLine([c.title]), csvLine(c.columns));
      for (const r of c.rows) lines.push(csvLine(r.map(safe) as (string | number | null)[]));
    }
    if (result.schedule.length) {
      lines.push(csvLine([]), csvLine(['Crew schedule']), csvLine(['Issue', 'Role', 'Shift', 'Machine', 'From', 'To', 'Days', 'Names']));
      for (const s of result.schedule) lines.push(csvLine([s.kind, s.role, s.shift, s.machine ?? '', s.from, s.to, s.days, safe(s.names.join(' / ')) as string]));
    }
    try {
      await saveFile(`data-validation-${result.from}-to-${result.to}.csv`, encodeCsv(lines));
    } catch (e) {
      setError(String(e));
    }
  }

  const failing = result?.checks.filter((c) => c.count > 0) ?? [];
  const sorted = result ? [...failing.sort((a, b) => ['error', 'warning', 'info'].indexOf(a.severity) - ['error', 'warning', 'info'].indexOf(b.severity)), ...result.checks.filter((c) => c.count === 0)] : [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Data validation"
          description="Read-only checks on the imported orders, cost rows, crew schedule and master data for a period. Nothing is changed; each finding says where to fix it."
          actions={result ? <Button size="sm" variant="ghost" onClick={() => void exportCsv()}>Export CSV</Button> : undefined}
        />
        <div className="flex flex-wrap items-end gap-3 p-4">
          <Field label="From"><TextInput type="date" value={from} onChange={(e) => { setRange({ ...range, from: e.target.value }); setResult(null); }} /></Field>
          <Field label="To"><TextInput type="date" value={to} onChange={(e) => { setRange({ ...range, to: e.target.value }); setResult(null); }} /></Field>
          <Button variant="primary" disabled={busy || !cfg} onClick={() => void run()}>{busy ? 'Checking…' : 'Run checks'}</Button>
          {result && <span className="text-xs text-ink-3">{failing.length ? `${failing.length} of ${result.checks.length} checks need a look` : `All ${result.checks.length} checks passed`}</span>}
          {error && <span className="text-xs text-bad-ink">{error}</span>}
        </div>
        {result && <ul className="border-t border-line">{sorted.map((c) => <CheckCard key={c.id} c={c} />)}</ul>}
      </Card>

      {result && (
        <Card>
          <CardHeader
            title="Crew schedule coverage"
            description={`Days from ${date(result.from < PERSONNEL_TRACKING_START ? PERSONNEL_TRACKING_START : result.from)} to ${date(result.to)} where a shift has no supervisor, or more than one, and where SLF01 or SLF02 has no leader, or more than one. Same rules as the personnel breakdowns.`}
          />
          <div className="overflow-x-auto p-4">
            {result.schedule.length ? (
              <table className="w-full text-xs">
                <thead className="text-ink-3">
                  <tr>{['Issue', 'Role', 'Shift', 'Machine', 'Days', 'Period', 'Names'].map((h) => <th key={h} className="p-1.5 text-left font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {result.schedule.map((s, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="p-1.5">{s.kind === 'gap' ? <Badge tone="warn">No one</Badge> : <Badge tone="bad">Overlap</Badge>}</td>
                      <td className="p-1.5">{s.role === 'supervisor' ? 'Supervisor' : 'Leader'}</td>
                      <td className="p-1.5">{s.shift}</td>
                      <td className="p-1.5">{s.machine ?? 'All'}</td>
                      <td className="p-1.5 tabular">{num(s.days)}</td>
                      <td className="p-1.5 whitespace-nowrap">{date(s.from)}{s.to !== s.from ? ` – ${date(s.to)}` : ''}</td>
                      <td className="p-1.5">{s.names.join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-xs text-ink-3">Every tracked day has one supervisor per shift and one leader per shift on SLF01 and SLF02.</p>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
