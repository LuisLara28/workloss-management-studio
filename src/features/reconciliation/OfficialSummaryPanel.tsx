import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBounds, useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { date, money, num, pct } from '@/utils/format';
import { shiftISO } from '@/utils/dates';
import { parseNumber } from '@/services/import/normalize';
import { csvLine, encodeCsv } from '@/services/csv';
import { saveFile } from '@/services/export';
import {
  applicationBreakdown,
  applicationTotals,
  deleteCognosSummary,
  listCognosSummaries,
  periodCoverage,
  saveCognosSummary,
  type CognosSummary,
  type CognosSummaryInput,
  type PeriodCoverage,
} from '@/repositories/cognos-summary.repo';
import {
  compareBreakdown,
  compareSummary,
  DEFAULT_TOLERANCE,
  detectDimension,
  LABELS,
  parseBreakdown,
  VERDICT_TEXT,
  type AmountKey,
  type BreakdownDimension,
  type BreakdownLine,
  type FindingKind,
  type MeasureRow,
  type ParsedBreakdown,
  type PreLamKind,
  type SummaryComparison,
} from '@/services/reconciliation/cognos-summary';

interface Form {
  from: string;
  to: string;
  reportDate: string;
  extractedOn: string;
  fgc: string;
  prelam: string;
  prelamKind: PreLamKind;
  net: string;
  unexplained: string;
  rate: string;
  orders: string;
  source: string;
  note: string;
  dimension: BreakdownDimension;
  paste: string;
  tolerance: string;
}

const EMPTY: Form = {
  from: '', to: '', reportDate: '', extractedOn: '', fgc: '', prelam: '', prelamKind: 'raw', net: '', unexplained: '', rate: '', orders: '',
  source: 'Cognos Workloss summary', note: '', dimension: 'date', paste: '', tolerance: String(DEFAULT_TOLERANCE.amount),
};

interface Run {
  input: CognosSummaryInput;
  comparison: SummaryComparison;
  coverage: PeriodCoverage;
  breakdown: { parsed: ParsedBreakdown; lines: BreakdownLine[] } | null;
}

/** Amounts accept $, thousands commas and (negatives). Blank = not shown by Cognos. */
function amount(v: string, label: string): number | null {
  const n = parseNumber(v);
  if (n === undefined) throw new Error(`${label}: "${v}" is not a number.`);
  return n;
}
/** Typed as a percentage (2.30 or 2.30 %), stored as a fraction. */
function rateOf(v: string): number | null {
  if (!v.trim()) return null;
  const n = parseNumber(v.trim().endsWith('%') ? v : `${v}%`);
  if (n == null) throw new Error(`Workloss %: "${v}" is not a number.`);
  return n;
}

const KIND: Record<FindingKind, { label: string; tone: 'warn' | 'bad' | 'neutral' | 'outline' }> = {
  source: { label: 'Source / scope', tone: 'warn' },
  calculation: { label: 'Calculation', tone: 'bad' },
  entry: { label: 'Entry check', tone: 'outline' },
  info: { label: 'Note', tone: 'neutral' },
};

const cash = (n: number | null) => money(n, { decimals: 2 });
const show = (r: MeasureRow, v: number | null) => (r.key === 'workloss' ? pct(v, 2) : r.key === 'orders' ? num(v) : cash(v));
const showDiff = (r: MeasureRow) =>
  r.difference == null ? '—' : r.key === 'workloss' ? `${r.difference > 0 ? '+' : r.difference < 0 ? '−' : ''}${(Math.abs(r.difference) * 100).toFixed(3)} pp` : r.key === 'orders' ? num(r.difference) : cash(r.difference);
const safe = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

export function OfficialSummaryPanel() {
  const bounds = useBounds();
  const settings = useSettings();
  const cfg = settings.data?.calcConfig;
  const qc = useQueryClient();
  const history = useQuery({ queryKey: ['cognos-summaries'], queryFn: async () => listCognosSummaries(await getDb()) });
  const [form, setForm] = useState<Form>(EMPTY);
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [allLines, setAllLines] = useState(false);
  const [confirmId, setConfirmId] = useState<number | null>(null);

  const last = bounds.data?.lastDate ?? '';
  const to = form.to || last;
  const from = form.from || (to ? `${to.slice(0, 8)}01` : '');
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setRun(null);
    setSaved('');
  };
  const preview = useMemo(() => (form.paste.trim() ? parseBreakdown(form.paste, form.dimension) : null), [form.paste, form.dimension]);

  function readInput(): CognosSummaryInput {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error('Choose the period the official summary covers.');
    if (from > to) throw new Error('The period starts after it ends.');
    const orders = amount(form.orders, 'Orders');
    if (orders != null && (!Number.isInteger(orders) || orders < 0)) throw new Error('Orders must be a whole number.');
    return {
      periodFrom: from,
      periodTo: to,
      reportDate: form.reportDate || null,
      extractedOn: form.extractedOn || null,
      finishedGoodsCost: amount(form.fgc, LABELS.finishedGoodsCost),
      prelamAllocation: amount(form.prelam, LABELS.prelam),
      prelamKind: form.prelamKind,
      netWorkloss: amount(form.net, LABELS.netWorkloss),
      unexplainedCost: amount(form.unexplained, LABELS.unexplainedCost),
      workloss: rateOf(form.rate),
      orders,
      source: form.source.trim(),
      note: form.note.trim(),
      breakdownDimension: preview?.rows.length ? form.dimension : null,
      breakdown: preview?.rows.length ? preview.rows : null,
    };
  }

  async function compare(input?: CognosSummaryInput) {
    setBusy(true);
    setError('');
    setSaved('');
    try {
      if (!cfg) throw new Error('Settings are still loading.');
      const s = input ?? readInput();
      const tol = Number(form.tolerance);
      const tolerance = { ...DEFAULT_TOLERANCE, amount: Number.isFinite(tol) && tol >= 0 ? tol : DEFAULT_TOLERANCE.amount };
      const db = await getDb();
      const [app, coverage] = await Promise.all([
        applicationTotals(db, s.periodFrom, s.periodTo, cfg),
        periodCoverage(db, s.periodFrom, s.periodTo, s.reportDate, cfg),
      ]);
      const comparison = compareSummary(
        {
          finishedGoodsCost: s.finishedGoodsCost,
          prelam: s.prelamAllocation,
          prelamKind: s.prelamKind,
          netWorkloss: s.netWorkloss,
          unexplainedCost: s.unexplainedCost,
          workloss: s.workloss,
          orders: s.orders,
        },
        app,
        { ...coverage, periodFrom: s.periodFrom, periodTo: s.periodTo, reportDate: s.reportDate },
        { rateBase: cfg.rateBase, preLamAdjustment: cfg.preLamAdjustment },
        { money: cash, pct: (n) => pct(n, 2), date: (d) => date(d) },
        tolerance,
      );
      let breakdown: Run['breakdown'] = null;
      if (s.breakdown?.length && s.breakdownDimension) {
        const parsed: ParsedBreakdown = input
          ? { rows: s.breakdown, columns: (['finishedGoodsCost', 'prelam', 'netWorkloss', 'unexplainedCost'] as AmountKey[]).filter((k) => s.breakdown!.some((r) => r[k] != null)), problems: [] }
          : preview!;
        const appRows = await applicationBreakdown(db, s.periodFrom, s.periodTo, s.breakdownDimension, s.prelamKind, cfg);
        breakdown = { parsed, lines: compareBreakdown(parsed, appRows, tolerance) };
      }
      setRun({ input: s, comparison, coverage, breakdown });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!run) return;
    setBusy(true);
    setError('');
    try {
      await saveCognosSummary(await getDb(), run.input);
      await qc.invalidateQueries({ queryKey: ['cognos-summaries'] });
      setSaved('Saved to the history. Only the official values you typed were stored; no order or amount changed.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function load(h: CognosSummary) {
    const n = (v: number | null) => (v == null ? '' : String(v));
    setForm({
      ...form,
      from: h.periodFrom, to: h.periodTo, reportDate: h.reportDate ?? '', extractedOn: h.extractedOn ?? '',
      fgc: n(h.finishedGoodsCost), prelam: n(h.prelamAllocation), prelamKind: h.prelamKind, net: n(h.netWorkloss), unexplained: n(h.unexplainedCost),
      rate: h.workloss == null ? '' : String(+(h.workloss * 100).toFixed(6)), orders: n(h.orders), source: h.source, note: h.note,
      dimension: h.breakdownDimension ?? 'date', paste: '',
    });
    void compare({
      periodFrom: h.periodFrom, periodTo: h.periodTo, reportDate: h.reportDate, extractedOn: h.extractedOn, finishedGoodsCost: h.finishedGoodsCost,
      prelamAllocation: h.prelamAllocation, prelamKind: h.prelamKind, netWorkloss: h.netWorkloss, unexplainedCost: h.unexplainedCost, workloss: h.workloss,
      orders: h.orders, source: h.source, note: h.note, breakdownDimension: h.breakdownDimension, breakdown: h.breakdown,
    });
  }

  async function remove(h: CognosSummary) {
    setError('');
    try {
      await deleteCognosSummary(await getDb(), h.id);
      await qc.invalidateQueries({ queryKey: ['cognos-summaries'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function exportCsv() {
    if (!run) return;
    const lines = [csvLine(['Period from', run.input.periodFrom, 'Period to', run.input.periodTo, 'Official report date', run.input.reportDate ?? '', 'Source', safe(run.input.source)])];
    lines.push(csvLine(['Measure', 'Official', 'Application', 'Difference', 'Relative', 'Status']));
    for (const r of run.comparison.rows) lines.push(csvLine([LABELS[r.key], r.official, r.application, r.difference, r.relative, r.status]));
    lines.push(csvLine(['Verdict', VERDICT_TEXT[run.comparison.verdict]]));
    for (const f of run.comparison.findings) lines.push(csvLine([KIND[f.kind].label, safe(f.text)]));
    if (run.breakdown) {
      const cols = run.breakdown.parsed.columns;
      lines.push(csvLine(['Key', 'Presence', ...cols.flatMap((c) => [`Official ${LABELS[c]}`, `Application ${LABELS[c]}`, `Difference ${LABELS[c]}`])]));
      for (const l of run.breakdown.lines) lines.push(csvLine([safe(l.key), l.presence, ...cols.flatMap((c) => [l.values[c]?.official, l.values[c]?.application, l.values[c]?.difference])]));
    }
    try {
      await saveFile(`cognos-summary-reconciliation-${run.input.periodFrom}-to-${run.input.periodTo}.csv`, encodeCsv(lines));
    } catch (e) {
      setError(String(e));
    }
  }

  const c = run?.comparison;
  const verdictTone = !c ? 'neutral' : c.verdict === 'match' ? 'good' : c.verdict === 'calculation' ? 'bad' : c.verdict === 'nothing-entered' ? 'neutral' : 'warn';
  const shownLines = run?.breakdown ? (allLines ? run.breakdown.lines : run.breakdown.lines.filter((l) => l.status === 'difference')) : [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Official summary · Cognos vs application"
          description="Type the totals of the official Cognos summary for a period. The application compares them with its own figures for the same period, with the same scope and formula as every Workloss screen. Nothing is changed or deleted."
        />
        <div className="grid gap-4 p-4 lg:grid-cols-[1fr_1fr]">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Period from"><TextInput type="date" value={from} onChange={(e) => set('from', e.target.value)} /></Field>
              <Field label="Period to"><TextInput type="date" value={to} onChange={(e) => set('to', e.target.value)} /></Field>
              <Field label="Official report date" hint="Snapshot date printed on the Cognos report"><TextInput type="date" value={form.reportDate} onChange={(e) => set('reportDate', e.target.value)} /></Field>
              <Field label="Extracted on"><TextInput type="date" value={form.extractedOn} onChange={(e) => set('extractedOn', e.target.value)} /></Field>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {to && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => { set('from', `${to.slice(0, 8)}01`); }}>Month to date</Button>
                  <Button size="sm" variant="ghost" onClick={() => { set('from', shiftISO(to, -6)); }}>Last 7 days</Button>
                  <Button size="sm" variant="ghost" onClick={() => { set('from', shiftISO(to, -27)); }}>Last 28 days</Button>
                </>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Finished goods cost"><TextInput inputMode="decimal" placeholder="Not shown" value={form.fgc} onChange={(e) => set('fgc', e.target.value)} /></Field>
              <Field label="Net Workloss"><TextInput inputMode="decimal" placeholder="Not shown" value={form.net} onChange={(e) => set('net', e.target.value)} /></Field>
              <Field label="Pre-Lam">
                <div className="flex gap-1.5">
                  <TextInput inputMode="decimal" placeholder="Not shown" value={form.prelam} onChange={(e) => set('prelam', e.target.value)} />
                  <Select className="w-32" aria-label="Pre-Lam kind" value={form.prelamKind} onChange={(e) => set('prelamKind', e.target.value as PreLamKind)}>
                    <option value="raw">As allocated</option>
                    <option value="adjusted">Adjusted</option>
                  </Select>
                </div>
              </Field>
              <Field label="Unexplained"><TextInput inputMode="decimal" placeholder="Not shown" value={form.unexplained} onChange={(e) => set('unexplained', e.target.value)} /></Field>
              <Field label="Workloss %" hint="As printed, e.g. 2.30"><TextInput inputMode="decimal" placeholder="Not shown" value={form.rate} onChange={(e) => set('rate', e.target.value)} /></Field>
              <Field label="Orders"><TextInput inputMode="numeric" placeholder="Not shown" value={form.orders} onChange={(e) => set('orders', e.target.value)} /></Field>
              <Field label="Source"><TextInput value={form.source} onChange={(e) => set('source', e.target.value)} /></Field>
              <Field label="Rounding tolerance" hint="Amount differences up to this are a match"><TextInput inputMode="decimal" value={form.tolerance} onChange={(e) => set('tolerance', e.target.value)} /></Field>
            </div>
            <Field label="Note"><TextInput value={form.note} onChange={(e) => set('note', e.target.value)} /></Field>
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-2xs text-ink-3">Breakdown (optional) · paste the Cognos list with its header row</span>
              <Segmented
                label="Breakdown by"
                value={form.dimension}
                onChange={(v) => set('dimension', v)}
                options={[{ value: 'date', label: 'Date' }, { value: 'machine', label: 'Machine' }, { value: 'program', label: 'Program' }]}
              />
            </div>
            <TextArea
              className="min-h-52 font-mono"
              placeholder={'Date\tFinished goods cost\tNet Workloss\n12/01/2026\t95,388.24\t2,184.10\n12/02/2026\t…'}
              value={form.paste}
              onChange={(e) => {
                const text = e.target.value;
                const found = detectDimension(text);
                setForm((f) => ({ ...f, paste: text, dimension: found ?? f.dimension }));
                setRun(null);
                setSaved('');
              }}
            />
            {preview && (
              <div className="space-y-0.5 text-2xs text-ink-3">
                <p>
                  {preview.rows.length} row{preview.rows.length === 1 ? '' : 's'} read · columns: {preview.columns.map((k) => LABELS[k]).join(', ') || 'none'}
                </p>
                {preview.problems.slice(0, 5).map((p) => <p key={p} className="text-warn-ink">{p}</p>)}
                {preview.problems.length > 5 && <p className="text-warn-ink">…and {preview.problems.length - 5} more.</p>}
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="primary" disabled={busy || !cfg} onClick={() => void compare()}>{busy ? 'Comparing…' : 'Compare'}</Button>
              <Button disabled={busy || !run} onClick={() => void save()}>Save to history</Button>
              <Button variant="ghost" disabled={!run} onClick={() => void exportCsv()}>Export CSV</Button>
              <Button variant="ghost" onClick={() => { setForm({ ...EMPTY, tolerance: form.tolerance }); setRun(null); setError(''); setSaved(''); }}>Clear</Button>
            </div>
            {error && <p className="text-xs text-bad-ink">{error}</p>}
            {saved && <p className="text-xs text-good-ink">{saved}</p>}
          </div>
        </div>
      </Card>

      {run && c && (
        <>
          <Card>
            <CardHeader
              title={<span className="inline-flex items-center gap-2">Result <Badge tone={verdictTone}>{VERDICT_TEXT[c.verdict]}</Badge></span>}
              description={`${date(run.input.periodFrom)} – ${date(run.input.periodTo)} · Difference = application − official · tolerance ${cash(Number(form.tolerance) || DEFAULT_TOLERANCE.amount)}, Workloss % ±0.005 pp`}
            />
            <div className="overflow-x-auto p-4">
              <table className="w-full text-xs">
                <thead className="text-ink-3">
                  <tr>{['Measure', 'Official', 'Application', 'Difference', 'Relative', ''].map((h) => <th key={h} className="p-2 text-left font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {c.rows.map((r) => (
                    <tr key={r.key} className="border-t border-line">
                      <td className="p-2">{LABELS[r.key]}{r.key === 'prelam' ? <span className="text-ink-3"> · {run.input.prelamKind === 'raw' ? 'as allocated' : 'adjusted'}</span> : null}</td>
                      <td className="p-2 tabular">{show(r, r.official)}</td>
                      <td className="p-2 tabular">{show(r, r.application)}</td>
                      <td className="p-2 tabular">{showDiff(r)}</td>
                      <td className="p-2 tabular">{r.relative == null || r.key === 'workloss' ? '—' : pct(r.relative, 2)}</td>
                      <td className="p-2">
                        {r.status === 'match' ? <Badge tone="good">Match</Badge> : r.status === 'difference' ? <Badge tone="warn">Differs</Badge> : <span className="text-ink-3">Not entered</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {c.officialRecomputed != null && (
                <p className="mt-2 text-2xs text-ink-3">Workloss % from the official amounts with the application formula: {pct(c.officialRecomputed, 2)}.</p>
              )}
            </div>
            {c.findings.length > 0 && (
              <ul className="space-y-1.5 px-4 pb-4">
                {c.findings.map((f) => (
                  <li key={f.text} className="flex gap-2 text-xs text-ink-2">
                    <Badge tone={KIND[f.kind].tone} className="shrink-0">{KIND[f.kind].label}</Badge>
                    <span>{f.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="What the application holds for this period" description="Freshness and coverage of the imported data used in the comparison" />
            <div className="grid gap-2 p-4 sm:grid-cols-3 xl:grid-cols-6">
              {[
                { n: 'Days with production', v: `${run.coverage.daysWithData} of ${run.coverage.daysInPeriod}` },
                { n: 'First / last day', v: run.coverage.firstDay ? `${date(run.coverage.firstDay)} – ${date(run.coverage.lastDay)}` : '—' },
                { n: 'Orders in the figures', v: num(run.coverage.orders) },
                { n: 'Newest export for the period', v: date(run.coverage.newestSnapshot) || '—' },
                { n: 'Last import', v: run.coverage.lastImport ? date(run.coverage.lastImport.slice(0, 10)) : '—' },
                { n: 'Confirmed missing (kept out)', v: run.coverage.confirmedMissing.orders ? `${run.coverage.confirmedMissing.orders} · ${cash(run.coverage.confirmedMissing.netWorkloss)}` : 'None' },
              ].map((x) => (
                <div key={x.n} className="rounded-lg border border-line bg-surface-2 p-3">
                  <p className="text-2xs text-ink-3">{x.n}</p>
                  <strong className="text-sm tabular">{x.v}</strong>
                </div>
              ))}
            </div>
          </Card>

          {run.breakdown && (
            <Card>
              <CardHeader
                title={`Breakdown by ${run.input.breakdownDimension}`}
                description={`${run.breakdown.lines.filter((l) => l.status === 'difference').length} of ${run.breakdown.lines.length} lines differ · largest first · a line on one side only counts as zero on the other`}
                actions={<label className="text-xs"><input type="checkbox" checked={allLines} onChange={(e) => setAllLines(e.target.checked)} /> Show matching lines</label>}
              />
              <div className="max-h-[420px] overflow-auto p-4">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-surface text-ink-3">
                    <tr>
                      <th className="p-2 text-left font-medium">{run.input.breakdownDimension === 'date' ? 'Date' : run.input.breakdownDimension === 'machine' ? 'Machine' : 'Program'}</th>
                      <th className="p-2 text-left font-medium">Present in</th>
                      {run.breakdown.parsed.columns.map((k) => <th key={k} className="p-2 text-left font-medium">Δ {LABELS[k]}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {shownLines.map((l) => (
                      <tr key={l.key} className="border-t border-line">
                        <td className="p-2">{run.input.breakdownDimension === 'date' ? date(l.key) : l.key}</td>
                        <td className="p-2">{l.presence === 'both' ? 'Both' : l.presence === 'official-only' ? <Badge tone="warn">Cognos only</Badge> : <Badge tone="warn">Application only</Badge>}</td>
                        {run.breakdown!.parsed.columns.map((k) => {
                          const v = l.values[k];
                          return (
                            <td key={k} className="p-2 tabular" title={`Official ${cash(v?.official ?? null)} · Application ${cash(v?.application ?? null)}`}>
                              {cash(v?.difference ?? null)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                    {shownLines.length === 0 && (
                      <tr><td colSpan={2 + run.breakdown.parsed.columns.length} className="p-3 text-ink-3">Every line matches within the tolerance.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}

      <Card>
        <CardHeader title="Official summary history" description="Values entered earlier. Compare again after new imports to see whether a difference closed." />
        <div className="overflow-x-auto p-4">
          {history.data?.length ? (
            <table className="w-full text-xs">
              <thead className="text-ink-3">
                <tr>{['Period', 'Report date', 'Finished goods cost', 'Net Workloss', 'Workloss %', 'Breakdown', 'Source', 'Recorded', ''].map((h) => <th key={h} className="p-2 text-left font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {history.data.map((h) => (
                  <tr key={h.id} className="border-t border-line">
                    <td className="p-2">{date(h.periodFrom)} – {date(h.periodTo)}</td>
                    <td className="p-2">{date(h.reportDate) || '—'}</td>
                    <td className="p-2 tabular">{cash(h.finishedGoodsCost)}</td>
                    <td className="p-2 tabular">{cash(h.netWorkloss)}</td>
                    <td className="p-2 tabular">{pct(h.workloss, 2)}</td>
                    <td className="p-2">{h.breakdown?.length ? `${h.breakdown.length} by ${h.breakdownDimension}` : '—'}</td>
                    <td className="p-2">{h.source || '—'}</td>
                    <td className="p-2">{date(h.createdAt.slice(0, 10))}</td>
                    <td className="p-2 whitespace-nowrap">
                      {confirmId === h.id ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="text-ink-3">Remove this entry?</span>
                          <Button size="sm" variant="danger" onClick={() => { setConfirmId(null); void remove(h); }}>Remove</Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>Keep</Button>
                        </span>
                      ) : (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => load(h)}>Compare again</Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmId(h.id)}>Remove</Button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-xs text-ink-3">No official summaries yet. Compare one above and save it to keep a record.</p>
          )}
        </div>
      </Card>
    </div>
  );
}
