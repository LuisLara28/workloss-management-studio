import { ArrowDownRight, ArrowRight, ArrowUpRight, FileSearch } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import type { ProgramCard } from '@/repositories/program-explorer.repo';
import { cn } from '@/utils/cn';
import { money, num, pct } from '@/utils/format';

/** Tiny SVG line of weekly Workloss % (no chart library per card: hundreds of cards stay light). */
export function Sparkline({ values, target, className }: { values: (number | null)[]; target?: number | null; className?: string }) {
  const pts = values.map((v, i) => ({ i, v })).filter((p): p is { i: number; v: number } => p.v !== null);
  if (pts.length < 2) return <div className={cn('h-8', className)} />;
  const all = [...pts.map((p) => p.v), ...(target != null ? [target] : [])];
  const min = Math.min(...all), max = Math.max(...all);
  const span = max - min || 1;
  const x = (i: number) => (i / Math.max(1, values.length - 1)) * 100;
  const y = (v: number) => 30 - ((v - min) / span) * 28 - 1;
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={cn('h-8 w-full', className)} aria-hidden>
      {target != null && <line x1="0" x2="100" y1={y(target)} y2={y(target)} stroke="var(--ink-3)" strokeDasharray="2 2" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />}
      <polyline points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(' ')} fill="none" stroke="var(--series-1)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      <circle cx={x(pts[pts.length - 1]!.i)} cy={y(pts[pts.length - 1]!.v)} r="1.8" fill="var(--series-1)" />
    </svg>
  );
}

export function Trend({ delta }: { delta: number | null }) {
  if (delta === null) return <span className="text-2xs text-ink-3">—</span>;
  const flat = Math.abs(delta) < 0.0005;
  const Icon = flat ? ArrowRight : delta > 0 ? ArrowUpRight : ArrowDownRight;
  // Workloss %: going up is worse.
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-2xs tabular', flat ? 'text-ink-3' : delta > 0 ? 'text-bad-ink' : 'text-good-ink')} title="Second half of the weeks against the first half">
      <Icon size={12} /> {flat ? 'flat' : `${delta > 0 ? '+' : '−'}${Math.abs(delta * 100).toFixed(2)} pp`}
    </span>
  );
}

export function TargetBadge({ c }: { c: ProgramCard }) {
  const t = c.target;
  if (t.status === 'no_data') return t.reason === 'no_target' ? <Badge tone="outline">No target</Badge> : null;
  return t.status === 'on_target' ? <Badge tone="good">On target</Badge> : <Badge tone="bad">Above target</Badge>;
}

const PATTERN: Record<string, string> = { recurrent: 'Recurrent', isolated_high_impact: 'Isolated, high impact', mixed: 'Mixed', no_loss: 'No loss', insufficient_data: 'Few orders' };

const open = (fn: () => void) => ({ role: 'button' as const, tabIndex: 0, onClick: fn, onKeyDown: (e: KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && fn() });

export function KpiProgramCard({ c, plm, onOpen }: { c: ProgramCard; plm: string[]; onOpen: () => void }) {
  const m = c.measures;
  const good = c.produced - c.rejected;
  return (
    <Card className="flex cursor-pointer flex-col gap-2 p-4 transition-colors hover:border-line-strong" {...open(onOpen)}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-medium text-ink" title={c.name ?? c.program}>{c.program}</h3>
          <p className="truncate text-xs font-semibold text-ink-2">{c.cls === null ? 'Program total' : c.cls === 'Unclassified' ? 'Unclassified' : `Class ${c.cls}`}</p>
          {(c.name && c.name !== c.program) || plm.length ? <p className="truncate text-2xs text-ink-3" title={[c.name !== c.program ? c.name : null, plm.length ? `PLM ${plm.join(', ')}` : null].filter(Boolean).join(' · ')}>{[c.name !== c.program ? c.name : null, plm.length ? `PLM ${plm.slice(0, 2).join(', ')}${plm.length > 2 ? '…' : ''}` : null].filter(Boolean).join(' · ')}</p> : null}
        </div>
        <TargetBadge c={c} />
      </div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-2xl leading-none font-medium tabular">{pct(m.rate)}</p>
          <p className="mt-1 text-2xs text-ink-3">Workloss % · Net {money(m.netWorkloss, { compact: true })}</p>
        </div>
        <div className="w-28"><Sparkline values={c.weekly.map((w) => w.rate)} target={c.target.target} /></div>
      </div>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-1 text-2xs">
        <div><dt className="text-ink-3">FG cost</dt><dd className="tabular">{money(m.finishedGoodsCost, { compact: true })}</dd></div>
        <div><dt className="text-ink-3">Unexplained</dt><dd className="tabular">{money(m.unexplainedCost, { compact: true })}</dd></div>
        <div><dt className="text-ink-3">Orders</dt><dd className="tabular">{num(c.orders)}</dd></div>
        <div><dt className="text-ink-3">Good qty</dt><dd className="tabular">{num(good)}</dd></div>
        <div><dt className="text-ink-3">Affected qty</dt><dd className="tabular">{num(c.rejected)}</dd></div>
        <div>
          <dt className="text-ink-3">Downtime</dt>
          <dd className="tabular" title={c.cls !== null ? 'Downtime is linked per program, not per class: see Program total' : undefined}>
            {c.cls !== null ? '—' : c.downtimeHours === null ? 'n/a' : `${c.downtimeHours.toFixed(1)} h`}
          </dd>
        </div>
      </dl>
      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2 text-2xs text-ink-3">
        <Trend delta={c.trend} />
        <span>{PATTERN[c.recurrence.pattern] ?? c.recurrence.pattern}</span>
        {c.mainDefect && <span className="truncate" title={`Main defect by cost: ${c.mainDefect.code}`}>Main defect {c.mainDefect.code}</span>}
        <span className="truncate" title={c.machines.join(', ')}>{c.machines.join(', ')}</span>
        {c.openInvestigations > 0 && <span className="inline-flex items-center gap-0.5 text-warn-ink"><FileSearch size={11} /> {c.openInvestigations} open</span>}
      </div>
    </Card>
  );
}

export function CompactProgramCard({ c, onOpen }: { c: ProgramCard; onOpen: () => void }) {
  return (
    <Card className="cursor-pointer px-3 py-2 hover:border-line-strong" {...open(onOpen)}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="line-clamp-2 text-xs font-medium break-words" title={c.program}>{c.program}</p>
          <p className="truncate text-2xs font-semibold text-ink-3">{c.cls === null ? 'Program total' : c.cls === 'Unclassified' ? 'Unclassified' : `Class ${c.cls}`}</p>
        </div>
        <div className="text-right">
          <p className="text-sm font-medium tabular">{pct(c.measures.rate)}</p>
          <p className="text-2xs text-ink-3 tabular">{money(c.measures.netWorkloss, { compact: true })}</p>
        </div>
      </div>
      <Sparkline values={c.weekly.map((w) => w.rate)} target={c.target.target} className="mt-1 h-5" />
    </Card>
  );
}

export function ProgramListRow({ c, onOpen }: { c: ProgramCard; onOpen: () => void }) {
  const td = 'px-2.5 py-1.5 whitespace-nowrap';
  return (
    <tr className="cursor-pointer border-t border-line hover:bg-surface-2" {...open(onOpen)}>
      <td className={td}><span className="font-medium">{c.program}</span>{c.cls !== null && <span className="ml-1.5 font-semibold text-ink-3">{c.cls === 'Unclassified' ? 'Unclassified' : `Class ${c.cls}`}</span>}</td>
      <td className={cn(td, 'text-right tabular')}>{money(c.measures.netWorkloss)}</td>
      <td className={cn(td, 'text-right tabular')}>{pct(c.measures.rate)}</td>
      <td className={cn(td, 'text-right tabular')}>{money(c.measures.finishedGoodsCost, { compact: true })}</td>
      <td className={cn(td, 'text-right tabular')}>{money(c.measures.unexplainedCost, { compact: true })}</td>
      <td className={cn(td, 'text-right tabular')}>{num(c.orders)}</td>
      <td className={td}><Trend delta={c.trend} /></td>
      <td className={td}><TargetBadge c={c} /></td>
      <td className={cn(td, 'w-28')}><Sparkline values={c.weekly.map((w) => w.rate)} className="h-5" /></td>
    </tr>
  );
}
