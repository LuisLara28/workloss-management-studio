import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { h1, pct1 } from '@/features/flame/sections';
import { KpiStatusBadge } from '@/features/productivity/labels';
import { TIME_EXPLANATIONS, type MachineTime, type TimeBreakdown, type TimeModel } from '@/services/productivity/time-model';
import { num, shortDate } from '@/utils/format';
import { applyPerformancePolicy, pctWith, versusTarget, type ResolvedOee } from '@/services/productivity/oee-settings';

/** Time categories: losses on one warm ramp (darker = earlier in the cascade), time kept in cool tones. */
const C = {
  notRecorded: 'var(--series-neutral)',
  excluded: 'var(--series-neutral-strong)',
  availability: 'var(--div-warm-3)',
  performance: 'var(--div-warm-2)',
  quality: 'var(--div-warm-1)',
  productive: 'var(--series-1)',
  operating: 'var(--series-2)',
  subtotal: 'var(--series-2)',
} as const;

interface Step {
  name: string;
  base: number;
  value: number;
  color: string;
  kind: 'total' | 'loss';
  /** Signed size of the step for the tooltip (a loss is negative). */
  signed: number;
  how: string;
}

function steps(t: TimeBreakdown): Step[] {
  const how = (m: string) => TIME_EXPLANATIONS.find((x) => x.metric === m)?.how ?? '';
  const out: Step[] = [
    { name: 'Calendar', base: 0, value: t.calendar, color: C.subtotal, kind: 'total', signed: t.calendar, how: how('Calendar time') },
    { name: 'Not recorded', base: t.scheduled, value: t.notRecorded, color: C.notRecorded, kind: 'loss', signed: -t.notRecorded, how: how('Not recorded') },
    { name: 'Scheduled', base: 0, value: t.scheduled, color: C.subtotal, kind: 'total', signed: t.scheduled, how: how('Scheduled time') },
    { name: 'Excluded', base: t.ppt, value: t.excluded, color: C.excluded, kind: 'loss', signed: -t.excluded, how: how('Excluded nonproduction time') },
    { name: 'Planned time', base: 0, value: t.ppt, color: C.subtotal, kind: 'total', signed: t.ppt, how: how('Planned Production Time') },
    { name: 'Availability', base: t.operating, value: t.availabilityLoss, color: C.availability, kind: 'loss', signed: -t.availabilityLoss, how: how('Availability losses') },
    { name: 'Operating', base: 0, value: t.operating, color: C.subtotal, kind: 'total', signed: t.operating, how: how('Operating time') },
  ];
  if (t.performanceLoss !== null && t.qualityLoss !== null && t.productive !== null) {
    const net = t.operating - t.performanceLoss;
    out.push(
      { name: 'Performance', base: Math.min(net, t.operating), value: Math.abs(t.performanceLoss), color: C.performance, kind: 'loss', signed: -t.performanceLoss, how: how('Performance losses') },
      { name: 'Quality', base: t.productive, value: t.qualityLoss, color: C.quality, kind: 'loss', signed: -t.qualityLoss, how: how('Quality losses') },
      { name: 'Productive', base: 0, value: t.productive, color: C.productive, kind: 'total', signed: t.productive, how: how('Fully productive time') },
    );
  }
  return out;
}

function Waterfall({ t }: { t: TimeBreakdown }) {
  const data = useMemo(() => steps(t), [t]);
  const tooltip = ({ active, payload }: RechartsTooltipProps<Step>) => {
    const d = active ? payload?.[0]?.payload : undefined;
    if (!d) return null;
    return (
      <ChartTooltipCard
        title={d.name}
        rows={[{ label: d.kind === 'loss' ? 'Hours lost' : 'Hours', value: `${h1(Math.abs(d.signed))} h`, color: d.color }, { label: 'Share of calendar', value: pct1(t.calendar > 0 ? Math.abs(d.signed) / t.calendar : null) }]}
        note={d.how}
      />
    );
  };
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
        <CartesianGrid vertical={false} stroke={gridStroke} />
        <XAxis dataKey="name" tick={axisTick} tickLine={false} axisLine={false} interval={0} />
        <YAxis tick={axisTick} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => num(v)} />
        <Tooltip content={tooltip} cursor={{ fill: 'var(--surface-2)' }} />
        <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
        <Bar dataKey="value" stackId="w" radius={[3, 3, 0, 0]} isAnimationActive={false}>
          {data.map((d) => <Cell key={d.name} fill={d.color} fillOpacity={d.kind === 'total' ? 0.9 : 0.85} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function ProportionBar({ m }: { m: MachineTime }) {
  const parts: { label: string; hours: number; color: string }[] = [
    ...(m.productive !== null && m.performanceLoss !== null && m.qualityLoss !== null
      ? [
          { label: 'Productive', hours: m.productive, color: C.productive },
          { label: 'Quality loss', hours: m.qualityLoss, color: C.quality },
          { label: 'Performance loss', hours: Math.max(0, m.performanceLoss), color: C.performance },
        ]
      : [{ label: 'Operating (no standard to split it)', hours: m.operating, color: C.operating }]),
    { label: 'Availability loss', hours: m.availabilityLoss, color: C.availability },
    { label: 'Excluded', hours: m.excluded, color: C.excluded },
    { label: 'Not recorded', hours: Math.max(0, m.notRecorded), color: C.notRecorded },
  ];
  const total = parts.reduce((a, p) => a + p.hours, 0) || 1;
  return (
    <div className="flex h-3 w-full gap-px overflow-hidden rounded-sm" role="img" aria-label={`${m.machine}: ${parts.map((p) => `${p.label} ${h1(p.hours)} h`).join(', ')}`}>
      {parts.filter((p) => p.hours > 0).map((p) => (
        <span key={p.label} title={`${p.label}: ${h1(p.hours)} h (${pct1(p.hours / total)})`} style={{ width: `${(p.hours / total) * 100}%`, background: p.color }} />
      ))}
    </div>
  );
}

function DailyChart({ model }: { model: TimeModel }) {
  const data = model.byDay.map((d) => ({ ...d, label: shortDate(d.date) }));
  const tooltip = ({ active, payload }: RechartsTooltipProps<(typeof data)[number]>) => {
    const d = active ? payload?.[0]?.payload : undefined;
    if (!d) return null;
    return (
      <ChartTooltipCard
        title={d.label}
        rows={[
          { label: 'Running', value: `${h1(d.running)} h`, color: C.productive },
          ...(d.performanceStops ? [{ label: 'Stops counted as performance loss', value: `${h1(d.performanceStops)} h`, color: C.performance }] : []),
          { label: 'Availability loss', value: `${h1(d.availabilityLoss)} h`, color: C.availability },
          { label: 'Excluded', value: `${h1(d.excluded)} h`, color: C.excluded },
          { label: 'Not recorded', value: `${h1(d.notRecorded)} h`, color: C.notRecorded },
        ]}
      />
    );
  };
  return (
    <ResponsiveContainer width="100%" height={180}>
      <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 4 }} barCategoryGap={1}>
        <CartesianGrid vertical={false} stroke={gridStroke} />
        <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} minTickGap={24} />
        <YAxis tick={axisTick} tickLine={false} axisLine={false} width={40} />
        <Tooltip content={tooltip} cursor={{ fill: 'var(--surface-2)' }} />
        <Bar dataKey="running" stackId="d" fill={C.productive} isAnimationActive={false} />
        <Bar dataKey="performanceStops" stackId="d" fill={C.performance} isAnimationActive={false} />
        <Bar dataKey="availabilityLoss" stackId="d" fill={C.availability} isAnimationActive={false} />
        <Bar dataKey="excluded" stackId="d" fill={C.excluded} isAnimationActive={false} />
        <Bar dataKey="notRecorded" stackId="d" fill={C.notRecorded} fillOpacity={0.5} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

const Legend = () => (
  <div className="flex flex-wrap gap-x-3 gap-y-1 text-2xs text-ink-3">
    {[
      ['Productive / running', C.productive],
      ['Quality loss', C.quality],
      ['Performance loss', C.performance],
      ['Availability loss', C.availability],
      ['Excluded', C.excluded],
      ['Not recorded', C.notRecorded],
      ['Subtotal / operating without standard', C.subtotal],
    ].map(([l, c]) => (
      <span key={l} className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-[2px]" style={{ background: c }} />{l}</span>
    ))}
  </div>
);

export function TimeModelCard({ model, loading, settings }: { model: TimeModel | undefined; loading: boolean; settings?: ResolvedOee }) {
  if (loading || !model) return <Skeleton className="h-96" />;
  const t = model.total;
  const decimals = settings?.decimals ?? 1;
  const performance = applyPerformancePolicy(t.performance, settings?.performanceOver100 ?? 'show_flagged');
  // The policy only changes how performance above 100 % is shown; OEE becomes Not available with it, never capped.
  const oee = performance.value === null && t.performance.value !== null ? { value: null, reason: performance.reason } : t.oee;
  const target = versusTarget(oee.value, settings?.oeeTarget ?? null);
  const partial = model.withStandards.length > 0 && model.withStandards.length < model.machines.length;
  const kpis: { label: string; value: string; detail: string }[] = [
    { label: 'Planned Production Time', value: `${h1(t.ppt)} h`, detail: `${pct1(t.calendar > 0 ? t.ppt / t.calendar : null)} of calendar time` },
    { label: 'Operating time', value: `${h1(t.operating)} h`, detail: `Availability ${pct1(t.availability.value)}` },
    {
      label: 'Performance · Quality',
      value: `${performance.value === null ? 'n/a' : pctWith(performance.value, decimals)} · ${pctWith(t.quality.value, decimals)}`,
      detail: performance.value === null ? (performance.reason ?? 'Not available') : partial ? `Machines with standards only: ${model.withStandards.join(', ')}` : 'From the OEE export',
    },
    {
      label: 'OEE (time model)',
      value: oee.value === null ? 'Not available' : pctWith(oee.value, decimals),
      detail:
        oee.value === null
          ? (oee.reason ?? 'Not available')
          : `${partial ? `Over ${model.withStandards.join(', ')}` : 'Fully productive ÷ planned time'}${target ? ` · target ${pctWith(settings!.oeeTarget, decimals)} (${target.gap >= 0 ? '+' : '−'}${Math.abs(target.gap * 100).toFixed(decimals)} pp)` : ''}`,
    },
  ];
  return (
    <Card>
      <CardHeader
        title="Where the time went"
        description={`Production time model of the selection: ${model.machines.length} machine${model.machines.length === 1 ? '' : 's'} × ${model.days} days. Calendar → scheduled → planned → operating → productive; each overlapping stretch counted once.`}
        actions={<KpiStatusBadge id="event_time" />}
      />
      <div className="grid gap-2 px-4 pt-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-lg border border-line bg-surface-2 px-3 py-2">
            <p className="text-2xs text-ink-3">{k.label}</p>
            <p className="text-lg font-medium tabular">{k.value}</p>
            <p className="text-2xs text-ink-3">{k.detail}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 p-4 xl:grid-cols-[3fr_2fr]">
        <div>
          <Waterfall t={t} />
          {t.productive === null && (
            <p className="text-2xs text-ink-3">
              Performance, quality and productive time need production standards (OEE export){model.withStandards.length ? `; select ${model.withStandards.join(' or ')} to see them` : ''}. Nothing is estimated.
            </p>
          )}
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-ink">By machine (share of calendar time)</p>
          <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
            {[...model.machines].sort((a, b) => (b.oee.value ?? -1) - (a.oee.value ?? -1) || b.ppt - a.ppt).map((m) => (
              <div key={m.machine} className="grid grid-cols-[4.5rem_1fr_3.5rem] items-center gap-2 text-xs">
                <span className="font-mono">{m.machine}</span>
                <ProportionBar m={m} />
                <span className="text-right tabular text-ink-2" title={m.oee.value === null ? 'Availability (no standard for OEE)' : 'OEE'}>{pct1(m.oee.value ?? m.availability.value)}</span>
              </div>
            ))}
          </div>
          <p className="text-2xs text-ink-3">Right column: OEE where the machine has standards, otherwise availability.</p>
        </div>
      </div>
      <div className="px-4">
        <p className="mb-1 text-xs font-medium text-ink">By day</p>
        <DailyChart model={model} />
        <Legend />
      </div>
      <div className="grid gap-4 p-4 lg:grid-cols-2">
        <div>
          <p className="mb-1 text-xs font-medium text-ink">Checks</p>
          <ul className="space-y-1 text-xs">
            {model.warnings.map((w) => (
              <li key={w.code} className="flex gap-2">
                <Badge tone={w.severity === 'warning' ? 'warn' : 'outline'} className="mt-0.5 shrink-0">{w.severity === 'warning' ? 'Check' : 'Note'}</Badge>
                <span className="text-ink-2">
                  {w.text}
                  {w.hours !== undefined ? ` ${h1(w.hours)} h.` : ''}
                  {w.machines?.length ? <span className="text-ink-3"> {w.machines.slice(0, 8).join(', ')}{w.machines.length > 8 ? ` +${w.machines.length - 8}` : ''}</span> : null}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-2xs text-ink-3">
            Exported event time {h1(model.reconciliation.exported)} h · counted {h1(model.reconciliation.counted)} h · overlaps counted once {h1(model.reconciliation.overlap)} h · after the last selected day {h1(model.reconciliation.outside)} h.
          </p>
        </div>
        <details className="text-xs">
          <summary className="cursor-pointer font-medium text-ink">How each metric is calculated</summary>
          <dl className="mt-2 space-y-1">
            {TIME_EXPLANATIONS.map((x) => (
              <div key={x.metric}>
                <dt className="inline font-medium text-ink-2">{x.metric}: </dt>
                <dd className="inline text-ink-3">{x.how}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-2xs text-ink-3">
            Largest excluded: {model.topReasons.excluded.slice(0, 3).map((r) => `${r.reason} ${h1(r.hours)} h`).join(' · ') || '—'}. Largest availability losses:{' '}
            {model.topReasons.availability_loss.slice(0, 3).map((r) => `${r.reason} ${h1(r.hours)} h`).join(' · ') || '—'}.
          </p>
        </details>
      </div>
    </Card>
  );
}
