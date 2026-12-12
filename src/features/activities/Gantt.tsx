import { useMemo, type ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { todayISO } from '@/utils/dates';

/**
 * Gantt chart for the single activity system (actions, countermeasures, activities, milestones). Pure SVG + HTML so it
 * prints and scrolls like the rest of the app. Bars are the current plan; the thin line under a bar is the baseline
 * (the plan when the item was created), so slips show as the bar moving right of its baseline.
 */
export interface GanttRow {
  id: number;
  label: string;
  sub?: string;
  start: string | null;
  end: string | null;
  baselineStart?: string | null;
  baselineEnd?: string | null;
  /** Actual finish (completion date). */
  done?: string | null;
  progress: number;
  status: string;
  milestone?: boolean;
  critical?: boolean;
  deps?: number[];
  group?: string;
}

export type GanttScale = 'day' | 'week' | 'month';
const DAY_PX: Record<GanttScale, number> = { day: 28, week: 9, month: 3.2 };
const ROW = 30;
const HEAD = 40;
const BAND = 14;

const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(ms(d) + n * 86400000);
const days = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86400000);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface GanttProps {
  rows: GanttRow[];
  scale: GanttScale;
  /** Days that are not worked (weekends, holidays, rotation off-days), shaded. */
  isWorkingDay?: (iso: string) => boolean;
  onOpen?: (id: number) => void;
  today?: string;
  /** Label column width in px. */
  labelWidth?: number;
  empty?: ReactNode;
  showBaseline?: boolean;
  /** Fixed range to show (custom time scale); items outside it are clipped. */
  range?: { from: string; to: string };
  /** Labelled bands across the header (rotation blocks such as "Crew A"). */
  bands?: { from: string; to: string; label: string }[];
  /** Working days of an item, shown in its tooltip. */
  workDays?: (from: string, to: string) => number;
}

export function Gantt({ rows, scale, isWorkingDay, onOpen, today = todayISO(), labelWidth = 260, empty, showBaseline = true, range: fixed, bands = [], workDays }: GanttProps) {
  const dated = rows.filter((r) => r.start || r.end);
  const range = useMemo(() => {
    if (fixed && fixed.from <= fixed.to) return fixed;
    const all = dated.flatMap((r) => [r.start, r.end, r.baselineStart, r.baselineEnd, r.done].filter((x): x is string => Boolean(x)));
    all.push(today);
    const lo = all.reduce((a, b) => (b < a ? b : a));
    const hi = all.reduce((a, b) => (b > a ? b : a));
    const pad = scale === 'day' ? 2 : scale === 'week' ? 7 : 20;
    let from = addDays(lo, -pad);
    if (scale !== 'day') from = addDays(from, -((new Date(ms(from)).getUTCDay() + 6) % 7));
    return { from, to: addDays(hi, pad) };
  }, [dated, scale, today, fixed]);
  if (!dated.length) return <>{empty ?? <p className="py-8 text-center text-xs text-ink-3">Nothing scheduled yet: give the items a start or a due date.</p>}</>;

  const px = DAY_PX[scale];
  const head = HEAD + (bands.length ? BAND : 0);
  const span = days(range.from, range.to) + 1;
  const width = Math.max(320, span * px);
  const x = (d: string) => days(range.from, d) * px;
  const height = head + rows.length * ROW;
  const index = new Map(rows.map((r, i) => [r.id, i]));

  // Header ticks.
  const ticks: { x: number; label: string; major: boolean }[] = [];
  for (let i = 0; i < span; i++) {
    const d = addDays(range.from, i);
    const dt = new Date(ms(d));
    const dom = dt.getUTCDate();
    if (scale === 'day') ticks.push({ x: i * px, label: String(dom), major: dom === 1 });
    else if (scale === 'week' && dt.getUTCDay() === 1) ticks.push({ x: i * px, label: `${MONTHS[dt.getUTCMonth()]} ${dom}`, major: dom <= 7 });
    else if (scale === 'month' && dom === 1) ticks.push({ x: i * px, label: `${MONTHS[dt.getUTCMonth()]} ${String(dt.getUTCFullYear()).slice(2)}`, major: dt.getUTCMonth() === 0 });
  }
  const months: { x: number; label: string }[] = [];
  if (scale === 'day') for (let i = 0; i < span; i++) { const d = addDays(range.from, i); if (i === 0 || d.endsWith('-01')) { const dt = new Date(ms(d)); months.push({ x: i * px, label: `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}` }); } }

  const offDays = isWorkingDay && scale !== 'month' ? Array.from({ length: span }, (_, i) => addDays(range.from, i)).filter((d) => !isWorkingDay(d)) : [];
  const tx = today >= range.from && today <= range.to ? x(today) + px / 2 : null;

  return (
    <div className="flex overflow-hidden rounded-lg border border-line" role="figure" aria-label="Gantt chart">
      <div className="shrink-0 border-r border-line bg-surface" style={{ width: labelWidth }}>
        <div className="flex items-end border-b border-line px-3 pb-1.5 text-2xs text-ink-3" style={{ height: head }}>Item</div>
        {rows.map((r) => (
          <button key={r.id} type="button" onClick={onOpen ? () => onOpen(r.id) : undefined} className={cn('flex w-full items-center gap-2 border-b border-line/60 px-3 text-left text-xs', onOpen && 'hover:bg-surface-2')} style={{ height: ROW }}>
            <span className="min-w-0 flex-1 truncate" title={r.label}>{r.label}</span>
            {r.sub ? <span className="shrink-0 truncate text-2xs text-ink-3" style={{ maxWidth: 90 }}>{r.sub}</span> : null}
          </button>
        ))}
      </div>
      <div className="min-w-0 flex-1 overflow-x-auto">
        <svg width={width} height={height} className="block">
          {offDays.map((d) => <rect key={d} x={x(d)} y={head} width={px} height={height - head} fill="var(--surface-2)" />)}
          {bands.map((b) => {
            const bx = Math.max(0, x(b.from)), bw = Math.min(width, x(b.to) + px) - bx;
            return bw > 0 ? (
              <g key={b.from}>
                <rect x={bx + 1} y={2} width={Math.max(0, bw - 2)} height={BAND - 2} rx={3} fill="var(--surface-3)" />
                <text x={bx + 5} y={11.5} fontSize={9.5} fill="var(--ink-2)">{b.label}</text>
              </g>
            ) : null;
          })}
          {months.map((m) => <text key={m.x} x={m.x + 4} y={13 + (bands.length ? BAND : 0)} fontSize={10.5} fontWeight={600} fill="var(--ink-2)">{m.label}</text>)}
          {ticks.map((t) => (
            <g key={t.x}>
              <line x1={t.x} y1={head - 8} x2={t.x} y2={height} stroke="var(--line)" strokeWidth={t.major ? 1 : 0.5} />
              <text x={t.x + 3} y={head - 10} fontSize={10} fill="var(--ink-3)">{t.label}</text>
            </g>
          ))}
          <line x1={0} y1={head} x2={width} y2={head} stroke="var(--line)" />
          {rows.map((r, i) => {
            const y = head + i * ROW;
            const start = r.start ?? r.end!;
            const end = r.end ?? r.start!;
            const open = r.status !== 'completed' && r.status !== 'cancelled';
            const late = open && Boolean(r.end) && r.end! < today;
            const color = r.status === 'cancelled' ? 'var(--line-strong)' : late ? 'var(--bad)' : r.status === 'blocked' ? 'var(--warn)' : r.critical ? 'var(--series-3)' : 'var(--series-1)';
            const bx = x(start);
            const bw = Math.max(px, (days(start, end) + 1) * px);
            return (
              <g key={r.id}>
                <line x1={0} y1={y + ROW} x2={width} y2={y + ROW} stroke="var(--line)" strokeOpacity={0.5} />
                {showBaseline && r.baselineStart && r.baselineEnd && !r.milestone ? (
                  <rect x={x(r.baselineStart)} y={y + ROW - 8} width={Math.max(px, (days(r.baselineStart, r.baselineEnd) + 1) * px)} height={3} rx={1.5} fill="var(--ink-3)" opacity={0.45}>
                    <title>Baseline {r.baselineStart} – {r.baselineEnd}</title>
                  </rect>
                ) : null}
                {r.milestone ? (
                  <path d={`M ${x(end) + px / 2} ${y + 7} l 8 8 l -8 8 l -8 -8 Z`} fill={color}><title>{r.label}: {end}</title></path>
                ) : (
                  <g onClick={onOpen ? () => onOpen(r.id) : undefined} className={onOpen ? 'cursor-pointer' : undefined}>
                    <rect x={bx} y={y + 7} width={bw} height={13} rx={3} fill={color} opacity={0.28} />
                    <rect x={bx} y={y + 7} width={bw * Math.max(0, Math.min(1, r.progress / 100))} height={13} rx={3} fill={color} opacity={0.85} />
                    <title>{r.label}: {start} – {end}{workDays ? ` (${workDays(start, end)} working days)` : ''}{r.done ? `, finished ${r.done}` : ''} · {r.progress}%{late ? ' · overdue' : ''}</title>
                  </g>
                )}
                {r.done && !r.milestone ? <line x1={x(r.done) + px} y1={y + 5} x2={x(r.done) + px} y2={y + 22} stroke="var(--good)" strokeWidth={2} /> : null}
                {(r.deps ?? []).map((d) => {
                  const j = index.get(d);
                  const p = j === undefined ? null : rows[j]!;
                  if (j === undefined || !p || !(p.end ?? p.start)) return null;
                  const fx = x((p.end ?? p.start)!) + px;
                  const fy = head + j * ROW + 13;
                  const ty = y + 13;
                  const mid = Math.max(fx + 6, bx - 6);
                  return <path key={d} d={`M ${fx} ${fy} H ${mid} V ${ty} H ${bx - 1}`} fill="none" stroke="var(--ink-3)" strokeWidth={1} markerEnd="url(#gantt-arrow)" opacity={0.8} />;
                })}
              </g>
            );
          })}
          {tx != null ? <line x1={tx} y1={head - 4} x2={tx} y2={height} stroke="var(--bad)" strokeWidth={1.2} strokeDasharray="3 3"><title>Today</title></line> : null}
          <defs>
            <marker id="gantt-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="var(--ink-3)" /></marker>
          </defs>
        </svg>
      </div>
    </div>
  );
}
