import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { amountPaint, DIVERGING_FILLS, DIVERGING_LEGEND, NEUTRAL_PAINT, rateVsTargetPaint } from '@/components/charts/scales';
import { Segmented } from '@/components/ui/segmented';
import { DAY_STATUS_LABEL, type PerformanceData, type PerformanceRow } from '@/services/performance.service';
import { evaluationLabel } from '@/services/targets.service';
import { cn } from '@/utils/cn';
import { fromISO, shiftISO, weekStartISO } from '@/utils/dates';
import { date, pct } from '@/utils/format';
import { acct } from './format';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Calendar of the period, one cell per day. Workloss % uses the diverging scale against each day's target (blue at
 * or below, red above, deeper is further away); Net Workloss uses the red arm by share of the largest day. Days without production, with incomplete data and after the latest production
 * date each have their own mark, so an empty day is never mistaken for a good one.
 * Click a day for details; drag across days to use them as the reporting period.
 */
export function PerformanceCalendar({ data, onDay, onRange }: { data: PerformanceData; onDay: (d: string) => void; onRange: (from: string, to: string) => void }) {
  const [measure, setMeasure] = useState<'rate' | 'net'>('rate');
  const [hover, setHover] = useState<PerformanceRow | null>(null);
  const [drag, setDrag] = useState<{ a: string; b: string; moved: boolean } | null>(null);
  const [selection, setSelection] = useState<{ from: string; to: string } | null>(null);
  const byDate = useMemo(() => new Map(data.rows.map((r) => [r.date, r])), [data.rows]);

  const weeks = useMemo(() => {
    const out: string[][] = [];
    let d = weekStartISO(data.from);
    while (d <= data.to) {
      out.push(Array.from({ length: 7 }, (_, i) => shiftISO(d, i)));
      d = shiftISO(d, 7);
    }
    return out;
  }, [data.from, data.to]);

  const maxNet = Math.max(0, ...data.rows.filter((r) => r.status === 'production').map((r) => r.net));
  const paintOf = (r: PerformanceRow) => {
    if (r.status !== 'production') return null;
    return measure === 'net' ? amountPaint(r.net, maxNet) : rateVsTargetPaint(r.rate, r.target);
  };

  const inRange = (d: string, a: string, b: string) => (a <= b ? d >= a && d <= b : d >= b && d <= a);
  const selected = (d: string) => (drag ? inRange(d, drag.a, drag.b) : selection ? inRange(d, selection.from, selection.to) : false);

  const finishDrag = () => {
    if (!drag) return;
    if (drag.moved) {
      const [from, to] = drag.a <= drag.b ? [drag.a, drag.b] : [drag.b, drag.a];
      setSelection({ from, to });
    } else {
      setSelection(null);
      if (byDate.get(drag.a)?.orders) onDay(drag.a);
    }
    setDrag(null);
  };

  return (
    <div className="space-y-2.5" onMouseLeave={() => setDrag(null)}>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Calendar measure"
          value={measure}
          onChange={setMeasure}
          options={[
            { value: 'rate', label: 'Workloss %' },
            { value: 'net', label: 'Net Workloss' },
          ]}
        />
        {selection ? (
          <span className="flex items-center gap-2 text-xs">
            <span className="tabular">
              {date(selection.from, 'MMM d')} – {date(selection.to, 'MMM d')} selected
            </span>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                onRange(selection.from, selection.to);
                setSelection(null);
              }}
            >
              Use as reporting period
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelection(null)}>
              Clear
            </Button>
          </span>
        ) : (
          <span className="text-2xs text-ink-3">Click a day for details. Drag across days to select a period.</span>
        )}
      </div>
      <div className="grid grid-cols-[repeat(7,minmax(0,1fr))] gap-1.5 select-none" role="grid" aria-label="Daily Workloss calendar">
        {WEEKDAYS.map((w) => (
          <div key={w} className="px-1 text-2xs text-ink-3" role="columnheader">
            {w}
          </div>
        ))}
        {weeks.flat().map((d) => {
          const r = byDate.get(d);
          if (!r) return <div key={d} aria-hidden className="h-[58px]" />;
          const paint = paintOf(r);
          return (
            <button
              key={d}
              type="button"
              role="gridcell"
              aria-label={`${date(d, 'EEEE, MMMM d')}: ${r.status === 'production' ? `${pct(r.rate)} Workloss, ${evaluationLabel(r.evaluation)}` : DAY_STATUS_LABEL[r.status]}`}
              aria-selected={selected(d)}
              onMouseDown={() => setDrag({ a: d, b: d, moved: false })}
              onMouseEnter={() => {
                setHover(r);
                if (drag && d !== drag.b) setDrag({ ...drag, b: d, moved: true });
              }}
              onMouseUp={finishDrag}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && r.orders) onDay(d);
              }}
              className={cn(
                'relative flex h-[58px] flex-col justify-between rounded-md border p-1.5 text-left transition-[box-shadow]',
                r.status === 'production' ? 'border-transparent' : 'border-dashed border-line-strong',
                r.status === 'incomplete' && 'border-warn',
                r.status === 'no_production' && 'bg-[repeating-linear-gradient(135deg,transparent_0_5px,var(--surface-3)_5px_6px)]',
                r.status === 'pending' && 'border-dotted bg-surface-2',
                selected(d) && 'ring-2 ring-accent-strong ring-offset-1 ring-offset-surface',
                hover?.date === d && 'shadow-[0_0_0_1px_var(--ink)]',
              )}
              style={{ background: paint?.fill }}
            >
              <span className="text-2xs tabular opacity-80" style={{ color: paint?.ink }}>
                {fromISO(d).getDate()}
              </span>
              <span className="text-[11px] leading-none font-medium tabular" style={{ color: paint?.ink }}>
                {r.status === 'production' ? (measure === 'rate' ? pct(r.rate, 1) : acct(r.net)) : r.status === 'incomplete' ? 'Incomplete' : r.status === 'pending' ? 'Pending' : '—'}
              </span>
              {r.evaluation.status === 'above_target' ? <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-bad ring-2 ring-surface" title="Above target" /> : null}
            </button>
          );
        })}
      </div>
      <div className="flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-ink-3">
        {hover ? (
          <span className="text-ink-2 tabular">
            {date(hover.date, 'EEE, MMM d')}:{' '}
            {hover.status === 'production'
              ? `${pct(hover.rate)} Workloss (target ${hover.target === null ? 'none' : `≤ ${pct(hover.target)}`}), ${acct(hover.net)} Net Workloss, ${hover.orders} orders, MTD ${pct(hover.mtdRate)}`
              : hover.status === 'incomplete'
                ? `Incomplete data: ${hover.issues.join('; ')}`
                : DAY_STATUS_LABEL[hover.status]}
          </span>
        ) : (
          <>
            {measure === 'rate' ? (
              <span className="flex items-center gap-1">
                Below target
                {DIVERGING_LEGEND.map((x) => (
                  <span key={x.label} title={`${x.label} of the target`} className="h-2.5 w-2.5 rounded-[2px]" style={{ background: x.fill }} />
                ))}
                Above target
                <span className="ml-1.5 h-2.5 w-2.5 rounded-[2px]" style={{ background: NEUTRAL_PAINT.fill }} /> Negative
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: DIVERGING_FILLS[1] }} /> Gain
                <span className="ml-1.5 flex gap-[2px]">
                  {DIVERGING_FILLS.slice(3).map((f) => (
                    <span key={f} className="h-2.5 w-2.5 rounded-[2px]" style={{ background: f }} />
                  ))}
                </span>
                Larger loss
              </span>
            )}
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-bad" /> Above target
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[2px] border border-dashed border-line-strong bg-[repeating-linear-gradient(135deg,transparent_0_3px,var(--line-strong)_3px_4px)]" /> No production
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[2px] border border-dashed border-warn" /> Incomplete data
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[2px] border border-dotted border-line-strong bg-surface-2" /> Pending refresh
            </span>
          </>
        )}
      </div>
    </div>
  );
}
