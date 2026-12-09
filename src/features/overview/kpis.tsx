import { kpiAccent } from '@/services/reports/kpi-accents';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronDown, CircleAlert, Pencil, Settings2 } from 'lucide-react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Delta } from '@/components/ui/delta';
import { Popover } from '@/components/ui/popover';
import { HeroTrend, TargetGauge, MiniComposition } from './hero-visual';
import { Sparkline } from '@/components/charts/sparkline';
import { AnimatedNumber } from '@/features/motion/AnimatedNumber';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { saveGlobalTarget } from '@/repositories/targets.repo';
import { relativeChange } from '@/services/calc/engine';
import type { OverviewData } from '@/services/overview.service';
import { cn } from '@/utils/cn';
import { date, money, num, pct, pp, shortDate, signedPct } from '@/utils/format';

export function HeroTile({ data }: { data: OverviewData }) {
  const change = relativeChange(data.totals.netWorkloss, data.previous.netWorkloss);
  const rateGap = data.totals.rate !== null && data.previous.rate !== null ? data.totals.rate - data.previous.rate : null;
  return (
    <Card className="wms-hero col-span-12 flex flex-col gap-3 p-5 xl:col-span-6 xl:row-span-2">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-ink-3">
            Net Workloss, {shortDate(data.period.from)} – {shortDate(data.period.to)}
          </p>
          <p className="wms-hero-value mt-1.5 text-[44px] leading-none font-semibold tracking-[-0.03em] tabular">
            <AnimatedNumber value={data.totals.netWorkloss} format={(v) => money(v)} />
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <Delta value={change} text={`${signedPct(change)} vs previous ${dayCount(data)} days`} />
            <span className="text-xs text-ink-3">
              {money(data.previous.netWorkloss)} from {shortDate(data.period.previousFrom)} to {shortDate(data.period.previousTo)}
            </span>
          </div>
        </div>
        <div className="min-w-0 shrink-0 text-right">
          <p className="text-xs text-ink-3">Workloss Rate</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular">
            <AnimatedNumber value={data.totals.rate} format={(v) => pct(v)} />
          </p>
          <Delta value={rateGap} text={pp(rateGap)} className="mt-1 justify-end" />
          <Sparkline
            className="mt-2 ml-auto"
            values={data.daily.map((d) => d.rate)}
            reference={data.daily.map((d) => d.target)}
            label="Daily Workloss Rate, dashed line the target"
            format={(v) => pct(v)}
          />
        </div>
      </div>
      <div>
        <p className="label-meta mb-2">Daily Net Workloss · observed days</p>
        <HeroTrend days={data.daily} />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-line pt-3 text-xs">
        <Stat label="Finished goods cost" value={money(data.totals.finishedGoodsCost, { compact: true })} />
        <Stat label="Workloss base" value={money(data.totals.base, { compact: true })} hint="FGC − adjusted Pre-Lam" />
        <Stat label="Unexplained cost" value={money(data.totals.unexplainedCost)} />
        <Stat label="Unexplained %" value={pct(data.totals.unexplainedRate)} hint="of base" />
      </div>
    </Card>
  );
}

function dayCount(d: OverviewData) {
  return d.daily.length;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <p className="text-ink-3">{label}</p>
      <p className="mt-0.5 text-sm font-medium tabular">{value}</p>
      {hint ? <p className="text-2xs text-ink-3">{hint}</p> : null}
    </div>
  );
}

/** Drill-down wiring of a selectable KPI tile (Overview). */
export interface KpiDrill {
  selected: boolean;
  onToggle: () => void;
  /** id of the details panel the tile opens. */
  controls: string;
}

export function KpiTile({
  label,
  value,
  children,
  tone,
  className,
  action,
  drill,
}: {
  label: string;
  value: ReactNode;
  children?: ReactNode;
  tone?: 'bad' | 'good' | 'warn';
  className?: string;
  action?: ReactNode;
  drill?: KpiDrill;
}) {
  const Icon = tone === 'bad' ? CircleAlert : tone === 'warn' ? AlertTriangle : tone === 'good' ? CheckCircle2 : null;
  return (
    <Card
      className={cn('wms-kpi wms-metric-tile flex min-h-[100px] flex-col gap-2 p-4', drill && 'wms-kpi-button', drill?.selected && 'wms-kpi-selected', className)}
      style={{'--metric-accent':tone==='bad'?'var(--bad)':tone==='warn'?'var(--viz-alert)':kpiAccent(label)} as React.CSSProperties}
      onClick={
        drill
          ? (e) => {
              // Links, buttons and popovers inside the tile keep their own action.
              if ((e.target as HTMLElement).closest('a,button,input,select,textarea,label,[data-popover]')) return;
              drill.onToggle();
            }
          : undefined
      }
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-ink-3">{label}</p>
        <span className="flex items-center gap-1">
          {action ?? (Icon ? <Icon size={14} className={tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-bad' : 'text-good'} aria-hidden /> : null)}
          {drill ? (
            <button
              type="button"
              onClick={drill.onToggle}
              aria-expanded={drill.selected}
              aria-controls={drill.controls}
              aria-label={`${drill.selected ? 'Hide' : 'Show'} ${label} details`}
              title={drill.selected ? 'Hide details' : 'Show details'}
              className="-m-1 rounded-md p-1 text-ink-3 hover:bg-surface-3 hover:text-ink"
            >
              <ChevronDown size={13} className={cn('transition-transform duration-200', drill.selected && 'rotate-180')} aria-hidden />
            </button>
          ) : null}
        </span>
      </div>
      <div>
        <p className="text-[22px] leading-tight font-semibold tracking-tight tabular">{value}</p>
        {children ? <div className="mt-1 text-xs text-ink-3">{children}</div> : null}
      </div>
    </Card>
  );
}

/** Whole numbers (counts) for the number tween. */
const count = (v: number | null) => num(v === null ? null : Math.round(v));

export type KpiId = 'investigations' | 'target' | 'orders' | 'critical' | 'actions' | 'overdue' | 'estimated' | 'verified';
const UPPER: readonly KpiId[] = ['investigations', 'target', 'orders', 'critical'];
const DRILL_ID = 'overview-kpi-details';

interface KpiSelection {
  selected: KpiId | null;
  toggle: (id: KpiId) => void;
}
const drillFor = (sel: KpiSelection | undefined, id: KpiId): KpiDrill | undefined =>
  sel ? { selected: sel.selected === id, onToggle: () => sel.toggle(id), controls: DRILL_ID } : undefined;

export function KpiGrid({ data, sel }: { data: OverviewData; sel?: KpiSelection }) {
  const target = data.mtd.target;
  const monthLabel = date(`${data.mtd.month}-01`, 'MMMM');
  return (
    <>
      <KpiTile label="Open investigations" value={<AnimatedNumber value={data.investigations.open} format={count} />} className="col-span-6 md:col-span-3 xl:col-span-3" drill={drillFor(sel, 'investigations')}>
        {num(data.investigations.byStatus.closed ?? 0)} closed
        <MiniComposition label="Investigation status" items={[{label:'Open',value:data.investigations.open,color:'var(--series-1)'},{label:'Closed',value:data.investigations.byStatus.closed??0,color:'var(--good)'}]}/>
      </KpiTile>
      <KpiTile
        label="Workloss target"
        value={target?.targetRate !== null && target?.targetRate !== undefined ? `≤ ${pct(target.targetRate)}` : 'Not set'}
        className="col-span-6 md:col-span-3 xl:col-span-3"
        drill={drillFor(sel, 'target')}
        action={
          <span className="flex items-center gap-0.5">
            <Link to="/settings?section=targets" aria-label="Manage performance targets" title="Settings > Performance Targets" className="-m-1 rounded-md p-1 text-ink-3 hover:bg-surface-3 hover:text-ink">
              <Settings2 size={13} />
            </Link>
            <BudgetEditor month={data.mtd.month} current={target} />
          </span>
        }
      >
        {target?.targetRate !== null && target?.targetRate !== undefined ? `${target.targetName ?? 'Plant target'} on ${shortDate(data.period.to)}` : 'Add a plant target in Settings'}
        {target?.targetAmount !== null && target?.targetAmount !== undefined ? `, ${money(target.targetAmount)} ${monthLabel} budget` : ''}
        <div className="mt-2"><TargetGauge data={data}/></div>
      </KpiTile>
      <KpiTile label="Production orders" value={<AnimatedNumber value={data.orders.orders} format={count} />} className="col-span-6 md:col-span-3 xl:col-span-3" drill={drillFor(sel, 'orders')}>
        {num(data.orders.producedQty)} yd produced, {num(data.orders.rejectedQty)} yd rejected
        <MiniComposition label="Produced and rejected yards" items={[{label:'Produced',value:data.orders.producedQty,color:'var(--series-1)'},{label:'Rejected',value:data.orders.rejectedQty,color:'var(--chart-over)'}]} format={(v)=>`${num(v)} yd`}/>
      </KpiTile>
      <KpiTile
        label="Critical programs"
        value={<AnimatedNumber value={data.criticalPrograms.length} format={count} />}
        tone={data.criticalPrograms.length ? 'warn' : undefined}
        className="col-span-6 md:col-span-3 xl:col-span-3"
        drill={drillFor(sel, 'critical')}
      >
        {data.criticalPrograms.length ? <CriticalList programs={data.criticalPrograms} /> : 'No program meets the critical rule'}
      </KpiTile>
    </>
  );
}

/** Largest critical programs, each with its loss and Workloss %; the rest are counted, never drawn as unlabeled marks. */
function CriticalList({ programs, limit = 3 }: { programs: OverviewData['criticalPrograms']; limit?: number }) {
  const top = programs.slice(0, limit);
  const max = Math.max(1, ...top.map((p) => p.net));
  return (
    <div className="mt-1 space-y-1.5" title={programs.map((p) => `${p.code}: ${money(p.net)} (${pct(p.rate)})`).join('\n')}>
      {top.map((p) => (
        <div key={p.code}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 truncate text-ink-2" title={p.code}>{p.code}</span>
            <span className="shrink-0 text-ink-2 tabular">{money(p.net)} · {pct(p.rate)}</span>
          </div>
          <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
            <div className="h-full rounded-full" style={{ width: `${(Math.max(0, p.net) / max) * 100}%`, background: 'var(--viz-alert)' }} />
          </div>
        </div>
      ))}
      {programs.length > limit ? <p className="text-2xs">+{programs.length - limit} more in Workloss Analytics</p> : null}
    </div>
  );
}

export function ImprovementStrip({ data, sel }: { data: OverviewData; sel?: KpiSelection }) {
  const s = data.savings;
  const fy = date(s.fiscalYearStart, 'yyyy');
  return (
    <>
      <KpiTile label="Open actions" value={<AnimatedNumber value={data.actions.open} format={count} />} className="col-span-6 md:col-span-6 xl:col-span-3" drill={drillFor(sel, 'actions')}>
        {num(data.actions.completed)} completed
        <MiniComposition label="Action status" items={[{label:"Open",value:data.actions.open,color:"var(--series-1)"},{label:"Completed",value:data.actions.completed,color:"var(--good)"}]}/>
      </KpiTile>
      <KpiTile label="Overdue actions" value={<AnimatedNumber value={data.actions.overdue} format={count} />} tone={data.actions.overdue ? 'bad' : 'good'} className="col-span-6 md:col-span-6 xl:col-span-3" drill={drillFor(sel, 'overdue')}>
        {data.actions.overdue ? 'Past due date, status unchanged' : 'Nothing past due'}
      </KpiTile>
      <KpiTile label="Estimated savings" value={<AnimatedNumber value={s.estimatedOpen} format={(v) => money(v ?? 0)} />} className="col-span-6 md:col-span-6 xl:col-span-3" drill={drillFor(sel, 'estimated')}>
        FY{fy} open estimates, verified months excluded
      </KpiTile>
      <KpiTile label="Verified savings" value={<AnimatedNumber value={s.verified} format={(v) => money(v ?? 0)} />} className="col-span-6 md:col-span-6 xl:col-span-3" drill={drillFor(sel, 'verified')}>
        FY{fy} through {date(`${s.through}-01`, 'MMM')}, {money(s.combined)} combined
      </KpiTile>
    </>
  );
}

/**
 * The KPI widget of the Overview: hero, KPI tiles and improvement tiles. Selecting a tile opens its details under the
 * row it belongs to, built from the figures already loaded for the Overview (no other query, no new formula).
 */
export function KpiSection({ data }: { data: OverviewData }) {
  const [selected, setSelected] = useState<KpiId | null>(null);
  const sel: KpiSelection = { selected, toggle: (id) => setSelected((cur) => (cur === id ? null : id)) };
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSelected(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);
  const upper = selected !== null && UPPER.includes(selected);
  return (
    <div className="grid grid-cols-12 gap-(--gap)">
      <HeroTile data={data} />
      <KpiGrid data={data} sel={sel} />
      <DrillPanel open={upper} id={selected} data={data} onClose={() => setSelected(null)} />
      <ImprovementStrip data={data} sel={sel} />
      <DrillPanel open={selected !== null && !upper} id={selected} data={data} onClose={() => setSelected(null)} />
    </div>
  );
}

const EASE = [0.2, 0.7, 0.2, 1] as const;

/** Opens under its row; the negative margin cancels the grid gap while it is closed, so nothing jumps. */
function DrillPanel({ open, id, data, onClose }: { open: boolean; id: KpiId | null; data: OverviewData; onClose: () => void }) {
  return (
    <AnimatePresence initial={false}>
      {open && id ? (
        <motion.div
          key="drill"
          id={DRILL_ID}
          role="region"
          aria-label="KPI details"
          className="col-span-12 -mt-(--gap) overflow-hidden"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.3, ease: EASE }}
          onAnimationComplete={(def) => {
            // Bring the opened details into view when they open below the visible area.
            const el = document.getElementById(DRILL_ID);
            if (el && typeof def === 'object' && def !== null && 'height' in def && def.height === 'auto') el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }}
        >
          <div className="pt-(--gap)">
            <Card className="p-4">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18, ease: EASE }}>
                  <KpiDetails id={id} data={data} onClose={onClose} />
                </motion.div>
              </AnimatePresence>
            </Card>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function Figures({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-2xs text-ink-3">{k}</dt>
          <dd className="mt-0.5 text-sm font-medium tabular">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function KpiDetails({ id, data, onClose }: { id: KpiId; data: OverviewData; onClose: () => void }) {
  const a = data.actions;
  const s = data.savings;
  const fy = date(s.fiscalYearStart, 'yyyy');
  const target = data.mtd.target;
  const stats = data.targets.stats;
  let title: string;
  let note: string | null = null;
  let link: { to: string; label: string };
  let body: ReactNode;
  switch (id) {
    case 'investigations': {
      const statuses = Object.entries(data.investigations.byStatus).sort((x, y) => y[1] - x[1]);
      title = 'Investigations by status';
      link = { to: '/investigations', label: 'Open Investigations' };
      body = statuses.length ? <Figures items={statuses.map(([k, v]) => [k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), num(v)])} /> : <p className="text-xs text-ink-3">No investigations recorded.</p>;
      break;
    }
    case 'target':
      title = 'Target and month to date';
      link = { to: '/settings?section=targets', label: 'Performance Targets' };
      note = 'Monthly rate against the target in effect each month.';
      body = (
        <div className="flex flex-wrap items-end justify-between gap-6">
          <Figures
            items={[
              ['Target in effect', target?.targetRate !== null && target?.targetRate !== undefined ? `≤ ${pct(target.targetRate)}` : 'Not set'],
              ['Days on target', stats.evaluatedDays ? `${num(stats.daysOnTarget)} of ${num(stats.evaluatedDays)}` : 'No evaluated days'],
              [`${date(`${data.mtd.month}-01`, 'MMMM')} rate`, pct(data.mtd.totals.rate)],
              [`${date(`${data.mtd.month}-01`, 'MMMM')} Net Workloss`, money(data.mtd.totals.netWorkloss)],
              ['Budget used', data.mtd.amountUsed === null ? 'No budget' : pct(data.mtd.amountUsed, 0)],
            ]}
          />
          <Sparkline width={180} height={36} values={data.monthly.map((m) => m.rate)} reference={data.monthly.map((m) => m.target)} label="Monthly Workloss Rate, dashed line the target" format={(v) => pct(v)} />
        </div>
      );
      break;
    case 'orders':
      title = 'Production orders in the period';
      link = { to: '/orders', label: 'Open Production Orders' };
      body = <Figures items={[['Orders', num(data.orders.orders)], ['Produced', `${num(data.orders.producedQty)} yd`], ['Rejected', `${num(data.orders.rejectedQty)} yd`]]} />;
      break;
    case 'critical':
      title = `Critical programs (${num(data.criticalPrograms.length)})`;
      link = { to: '/analytics', label: 'Open Workloss Analytics' };
      body = data.criticalPrograms.length ? (
        <div className="grid grid-cols-1 gap-x-8 text-xs md:grid-cols-2">
          <CriticalList programs={data.criticalPrograms} limit={10} />
        </div>
      ) : (
        <p className="text-xs text-ink-3">No program meets the critical rule in this period.</p>
      );
      break;
    case 'actions':
    case 'overdue':
      title = 'Corrective actions';
      link = { to: '/actions', label: 'Open Action Tracker' };
      body = (
        <Figures
          items={[
            ['Total', num(a.total)],
            ['Open', num(a.open)],
            ['Overdue', num(a.overdue)],
            ['Completed', num(a.completed)],
            ['Completed on time', num(a.completedOnTime)],
            ['Completion rate', pct(a.completionRate, 0)],
          ]}
        />
      );
      break;
    case 'estimated':
    case 'verified':
      title = `Savings, FY${fy}`;
      link = { to: '/projects', label: 'Open Projects' };
      note = 'Combined counts each project-month once: verified where verified, otherwise its estimate.';
      body = (
        <Figures
          items={[
            ['Verified', money(s.verified)],
            ['Estimated, not verified', money(s.estimatedOpen)],
            ['Combined', money(s.combined)],
            ['All estimates', money(s.estimatedGross)],
            ['Verified through', date(`${s.through}-01`, 'MMMM')],
          ]}
        />
      );
      break;
  }
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[13px] font-medium">{title}</h3>
        <div className="flex items-center gap-1.5">
          <Link to={link.to} className="inline-flex h-7 items-center gap-1.5 rounded-(--r-button) border border-line bg-surface px-2.5 text-xs font-medium hover:border-line-strong">
            {link.label}
          </Link>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
      {body}
      {note ? <p className="mt-3 text-2xs text-ink-3">{note}</p> : null}
    </div>
  );
}

/** Monthly Net Workloss budget ($). The Workloss % target itself lives in Settings > Performance Targets. */
function BudgetEditor({ month, current }: { month: string; current: OverviewData['mtd']['target'] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [scope, setScope] = useState<'month' | 'default'>(current?.amountSource ?? 'month');
  const [amount, setAmount] = useState(current?.targetAmount !== null && current?.targetAmount !== undefined ? String(current.targetAmount) : '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (close: () => void) => {
    const a = amount.trim() === '' ? null : Number(amount);
    if (a === null || !Number.isFinite(a) || a < 0) {
      setError('Enter a non-negative amount.');
      return;
    }
    setSaving(true);
    try {
      await saveGlobalTarget(await getDb(), { period: scope === 'default' ? 'default' : month, targetRate: null, targetAmount: a });
      await qc.invalidateQueries({ queryKey: ['overview'] });
      toast.success('Budget saved', scope === 'default' ? 'Applies to every month without its own budget.' : `Applies to ${date(`${month}-01`, 'MMMM yyyy')}.`);
      setError(null);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Popover
      align="end"
      className="w-72 p-3.5"
      trigger={({ toggle }) => (
        <button type="button" onClick={toggle} aria-label="Edit monthly budget" title="Monthly Net Workloss budget" className="-m-1 rounded-md p-1 text-ink-3 hover:bg-surface-3 hover:text-ink">
          <Pencil size={13} />
        </button>
      )}
    >
      {(close) => (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(close);
          }}
        >
          <p className="text-xs font-medium">Monthly Net Workloss budget</p>
          <p className="text-2xs text-ink-3">The Workloss % target is managed in Settings, Performance Targets.</p>
          <div className="grid grid-cols-2 gap-1 rounded-md border border-line bg-surface-2 p-0.5 text-2xs">
            {(['month', 'default'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setScope(s)}
                className={cn('h-6 rounded-[5px]', scope === s ? 'bg-surface font-medium text-ink shadow-[0_0_0_1px_var(--line)]' : 'text-ink-3')}
              >
                {s === 'month' ? date(`${month}-01`, 'MMMM yyyy') : 'Every month'}
              </button>
            ))}
          </div>
          <label className="block text-2xs text-ink-3">
            Budget ($ per month)
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="18000" className="mt-1 h-8 w-full rounded-md border border-line bg-surface-2 px-2 text-xs text-ink tabular" />
          </label>
          {error ? <p className="text-2xs text-bad-ink">{error}</p> : null}
          <Button type="submit" variant="primary" size="sm" className="w-full justify-center" disabled={saving}>
            {saving ? 'Saving…' : 'Save budget'}
          </Button>
        </form>
      )}
    </Popover>
  );
}

export function PatternBadge({ pattern, share = null }: { pattern: string; share?: number | null }) {
  const suffix = share === null ? '' : ` ${pct(share, 0)}`;
  switch (pattern) {
    case 'recurrent':
      return <Badge tone="warn" title="Share of orders with positive loss">Recurrent{suffix}</Badge>;
    case 'isolated_high_impact':
      return <Badge tone="outline" title="Largest single order share of the loss">Isolated event{suffix}</Badge>;
    case 'mixed':
      return <Badge>Mixed</Badge>;
    case 'no_loss':
      return <Badge tone="good">No loss</Badge>;
    default:
      return <Badge>Few orders</Badge>;
  }
}
