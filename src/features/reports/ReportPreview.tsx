import type { CSSProperties } from 'react';
import { ProgramDetail } from './ProgramDetail';
import { formatCell } from '@/services/reports/format';
import { kpiAccent } from '@/services/reports/kpi-accents';
import { REPORT_INFO, type Drill, type Report, type ReportSection } from '@/services/reports/model';
import { cn } from '@/utils/cn';
import { date } from '@/utils/format';
import { BarsView, ComboView, FocusView, TONE_TEXT } from './report-charts';

/** Sections in rows: two consecutive half-width charts share a row. */
function layout(sections: ReportSection[]): ReportSection[][] {
  const rows: ReportSection[][] = [];
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i]!;
    const n = sections[i + 1];
    const half = (x: ReportSection | undefined) => Boolean(x && (x.kind === 'bars' || x.kind === 'combo') && x.half);
    if (half(s) && half(n)) {
      rows.push([s, n!]);
      i++;
    } else rows.push([s]);
  }
  return rows;
}

function ChartSection({ s, onDrill }: { s: Extract<ReportSection, { kind: 'bars' | 'combo' }>; onDrill?: (d: Drill) => void }) {
  return (
    <>
      {s.headline ? <p className="mb-2 text-2xs font-semibold tracking-wide text-accent-strong uppercase">{s.headline}</p> : null}
      {s.kind === 'combo' ? (
        <>
          <ComboView chart={s} />
          {s.verdict ? <p className={cn('mt-2 text-xs font-medium', TONE_TEXT[s.verdict.tone])}>{s.verdict.text}</p> : null}
        </>
      ) : (
        <><p className="mb-1 text-right text-2xs text-ink-3">{s.markerLabel}</p><BarsView items={s.items} format={s.format} markerFormat={s.markerFormat} onDrill={onDrill} half={s.half} /></>
      )}
    </>
  );
}

/** On-screen rendering of the same report model the PDF, Excel and CSV files use. Drill targets call onDrill. */
export function ReportPreview({ report, onDrill }: { report: Report; onDrill?: (d: Drill) => void }) {
  const h = report.header;
  return (
    <article className="mx-auto max-w-[980px] rounded-lg border border-line bg-surface px-5 py-6 shadow-card xl:px-8" aria-label="Report preview">
      <header className="border-b border-line pb-4">
        <h2 className="text-[22px] font-semibold tracking-tight">{h.title}</h2>
        <p className="mt-1 text-xs text-ink-3">
          {[
            REPORT_INFO[report.kind].label,
            h.plant ? `Plant: ${h.plant}` : '',
            h.period ? `${date(h.period.from, 'MMM d, yyyy')} – ${date(h.period.to, 'MMM d, yyyy')}` : 'Status on the generation date',
            h.filters,
            h.author ? `Prepared by ${h.author}` : '',
          ]
            .filter(Boolean)
            .join('  |  ')}
        </p>
        {h.notes ? <p className="mt-2 text-sm">{h.notes}</p> : null}
      </header>
      {layout(report.sections).map((row) =>
        row.length === 2 ? (
          <div key={row[0]!.id} className="mt-6 grid gap-6 lg:grid-cols-2">
            {row.map((s) => (
              <section key={s.id} className="min-w-0">
                <h3 className="mb-2 text-[13px] font-semibold">{s.title}</h3>
                {s.kind === 'bars' || s.kind === 'combo' ? <ChartSection s={s} onDrill={onDrill} /> : null}
                {'note' in s && s.note ? <p className="mt-1.5 text-2xs text-ink-3">{s.note}</p> : null}
              </section>
            ))}
          </div>
        ) : (
          <Section key={row[0]!.id} s={row[0]!} onDrill={onDrill} />
        ),
      )}
      <footer className="mt-8 border-t border-line pt-2 text-2xs text-ink-3">Generated {h.generatedAt.replace('T', ' ').slice(0, 16)} UTC by Workloss Management Studio</footer>
    </article>
  );
}

function Section({ s, onDrill }: { s: ReportSection; onDrill?: (d: Drill) => void }) {
  if (s.kind === 'program-detail') return <ProgramDetail d={s.detail} note={s.note}/>;
  if (s.kind === 'focus') {
    return (
      <section className="mt-6">
        <h3 className="mb-2 text-[13px] font-semibold">{s.title}</h3>
        <FocusView card={s.card} note={s.note} onDrill={onDrill} />
      </section>
    );
  }
  if (s.kind === 'combo' || (s.kind === 'bars' && (s.headline || s.markerFormat))) {
    return (
      <section className="mt-6">
        <h3 className="mb-2 text-[13px] font-semibold">{s.title}</h3>
        <ChartSection s={s} onDrill={onDrill} />
        {s.note ? <p className="mt-1.5 text-2xs text-ink-3">{s.note}</p> : null}
      </section>
    );
  }
  return (
        <section className="mt-6">
          <h3 className="mb-2 text-[13px] font-semibold">{s.title}</h3>
          {s.kind === 'kpis' ? (
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {s.items.map((k) => (
                <div
  key={k.label}
  className="wms-metric-tile flex min-h-[92px] min-w-0 flex-col justify-start gap-1 rounded-xl border border-line px-3 py-3"
  style={{'--metric-accent': kpiAccent(k.label)} as CSSProperties}
>
                  <p className="flex items-center gap-1.5 text-2xs font-medium text-ink-2"><span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{background:kpiAccent(k.label)}}/>{k.label}</p>
                  <p className={cn('text-xl font-semibold tracking-tight tabular', k.tone === 'good' && 'text-good-ink', k.tone === 'bad' && 'text-bad-ink')}>{formatCell(k.value, k.format)}</p>
                  {k.sub ? <p className={cn('whitespace-normal break-words text-2xs leading-tight', k.subTone ? TONE_TEXT[k.subTone] : 'text-ink-3')} title={k.sub}>{k.sub}</p> : null}
                </div>
              ))}
            </div>
          ) : s.kind === 'bars' ? (
            <ul className="space-y-1">
              {s.items.map((it) => {
                const max = Math.max(1, ...s.items.map((x) => Math.max(0, x.value)));
                return (
                  <li key={it.label} className="grid grid-cols-[12rem_1fr_6rem_3.5rem] items-center gap-3 text-xs">
                    <span className="min-w-0 whitespace-normal break-words">{it.label}</span>
                    <span className="h-2.5 rounded-sm bg-surface-3">
                      <span className="block h-full rounded-sm bg-series-1" style={{ width: `${(Math.max(0, it.value) / max) * 100}%` }} />
                    </span>
                    <span className="text-right tabular">{formatCell(it.value, s.format)}</span>
                    <span className="text-right text-2xs text-ink-3 tabular">{it.marker === undefined || it.marker === null ? '' : formatCell(it.marker, 'pct1')}</span>
                  </li>
                );
              })}
            </ul>
          ) : s.kind === 'text' ? (
            s.lines.map((l) => (
              <p key={l} className="text-sm">
                {l}
              </p>
            ))
          ) : s.rows.length === 0 ? (
            <p className="text-xs text-ink-3">Nothing to report.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular">
                <thead className="text-2xs text-ink-3">
                  <tr className="border-b border-line bg-surface-2">
                    {s.columns.map((c) => (
                      <th key={c.key} className={cn('px-1.5 py-1.5 align-bottom font-medium leading-tight', c.format === 'text' || c.format === 'date' ? 'text-left' : 'text-right')}>
                        {c.label}
                        {c.pending ? <span title="Pending business validation"> *</span> : null}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...s.rows, ...(s.summary ? [s.summary] : [])].map((row, i) => {
                    const t = s.tone?.(row) ?? null;
                    const isSummary = Boolean(s.summary) && i === s.rows.length;
                    return (
                      <tr key={i} className={cn('border-b border-line', isSummary && 'bg-surface-3 font-semibold')}>
                        {s.columns.map((c) => (
                          <td
                            key={c.key}
                            className={cn(
                              'px-1.5 py-1 whitespace-nowrap',
                              c.format === 'text' || c.format === 'date' ? 'text-left' : 'text-right',
                              (c.key === 'rate' || c.key === 'status') && t === 'bad' && 'text-bad-ink',
                              (c.key === 'rate' || c.key === 'status') && t === 'good' && 'text-good-ink',
                            )}
                          >
                            {formatCell(row[c.key] ?? null, c.format)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {s.columns.some((c) => c.pending) ? <p className="mt-1 text-2xs text-ink-3">* Pending business validation.</p> : null}
            </div>
          )}
          {'note' in s && s.note ? <p className="mt-1.5 text-2xs text-ink-3">{s.note}</p> : null}
        </section>
  );
}
