import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Area, Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { Select } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { getDb } from '@/database/client';
import { monthLabel } from '@/features/productivity/labels';
import type { DailyRow } from '@/repositories/productivity-flame.repo';
import { eventsDaily } from '@/repositories/productivity-downtime.repo';
import type { ProdFilter } from '@/repositories/productivity-kpi.repo';
import { trend, type Grain } from '@/services/productivity/flame';
import type { FlameOee } from '@/services/productivity/kpi';
import { pctWith, type ResolvedOee } from '@/services/productivity/oee-settings';
import { BIG_LOSS_LABEL, BIG_LOSS_PILLAR, sixBigLosses } from '@/services/productivity/six-big-losses';
import { shortDate } from '@/utils/format';
import { h1 } from './sections';

type Mode = 'pillars' | 'grouped' | 'lines' | 'area' | 'target';
const MODES: Record<Mode, string> = {
  pillars: 'Availability, Performance, Quality bars + OEE line',
  grouped: 'All four as grouped bars',
  lines: 'All four as lines',
  area: 'OEE area',
  target: 'OEE actual versus target',
};
const COLOR = { oee: 'var(--series-1)', availability: 'var(--series-2)', performance: 'var(--series-3)', quality: 'var(--series-5)' } as const;
const KEY = 'wms.oeeStudio.v1';
interface Prefs { mode: Mode; grain: Grain; split: 'together' | 'machine'; targets: boolean; curved: boolean }
const DEFAULTS: Prefs = { mode: 'pillars', grain: 'week', split: 'together', targets: true, curved: false };
function load(): Prefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) };
  } catch {
    return DEFAULTS;
  }
}

const label = (b: string, g: Grain) => (g === 'month' ? monthLabel(b) : g === 'week' ? `Wk ${shortDate(b)}` : shortDate(b));
interface Datum { bucket: string; label: string; oee: number | null; availability: number | null; performance: number | null; quality: number | null }
const datum = (bucket: string, g: Grain, k: FlameOee | undefined): Datum => ({
  bucket, label: label(bucket, g), oee: k?.oee.value ?? null, availability: k?.availability.value ?? null, performance: k?.performance.value ?? null, quality: k?.quality.value ?? null,
});

function Chart({ data, p, settings, max }: { data: Datum[]; p: Prefs; settings?: ResolvedOee; max: number }) {
  const d = settings?.decimals ?? 1;
  const curve = p.curved ? 'monotone' : 'linear';
  const target = settings?.oeeTarget ?? null;
  const tip = ({ active, payload }: RechartsTooltipProps<Datum>) => {
    const x = active ? payload?.[0]?.payload : undefined;
    if (!x) return null;
    return (
      <ChartTooltipCard
        title={x.label}
        rows={[
          { label: 'OEE', value: pctWith(x.oee, d), color: COLOR.oee },
          { label: 'Availability', value: pctWith(x.availability, d), color: COLOR.availability },
          { label: 'Performance', value: pctWith(x.performance, d), color: COLOR.performance },
          { label: 'Quality', value: pctWith(x.quality, d), color: COLOR.quality },
          ...(target !== null ? [{ label: 'OEE target', value: pctWith(target, d) }] : []),
        ]}
        note="OEE = Availability × Performance × Quality; the pillars multiply, they are never stacked."
      />
    );
  };
  const bar = (k: keyof typeof COLOR) => <Bar key={k} dataKey={k} fill={COLOR[k]} fillOpacity={0.8} radius={[2, 2, 0, 0]} isAnimationActive={false} />;
  const line = (k: keyof typeof COLOR, w = 2) => <Line key={k} dataKey={k} stroke={COLOR[k]} strokeWidth={w} type={curve} dot={{ r: 2 }} connectNulls isAnimationActive={false} />;
  return (
    <ResponsiveContainer width="100%" height={260}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }} barGap={1}>
        <CartesianGrid vertical={false} stroke={gridStroke} />
        <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} minTickGap={16} />
        <YAxis tick={axisTick} tickLine={false} axisLine={false} width={44} domain={[0, max]} tickFormatter={(v: number) => `${Math.round(v * 100)}%`} />
        <Tooltip content={tip} cursor={{ fill: 'var(--surface-2)' }} />
        {p.mode === 'pillars' && [bar('availability'), bar('performance'), bar('quality'), line('oee', 2.5)]}
        {p.mode === 'grouped' && [bar('oee'), bar('availability'), bar('performance'), bar('quality')]}
        {p.mode === 'lines' && [line('oee', 2.5), line('availability'), line('performance'), line('quality')]}
        {p.mode === 'area' && <Area dataKey="oee" stroke={COLOR.oee} fill={COLOR.oee} fillOpacity={0.25} type={curve} connectNulls isAnimationActive={false} />}
        {p.mode === 'target' && (
          <Bar dataKey="oee" radius={[2, 2, 0, 0]} isAnimationActive={false}>
            {data.map((x) => <Cell key={x.bucket} fill={target !== null && x.oee !== null && x.oee < target ? 'var(--div-warm-3)' : COLOR.oee} fillOpacity={0.85} />)}
          </Bar>
        )}
        <ReferenceLine y={1} stroke="var(--ink-3)" strokeOpacity={0.4} />
        {p.targets && target !== null && <ReferenceLine y={target} stroke="var(--ink-2)" strokeDasharray="4 3" label={{ value: `OEE target ${pctWith(target, d)}`, fill: 'var(--ink-3)', fontSize: 10, position: 'insideTopRight' }} />}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function OeeStudioCard({ daily, settings }: { daily: DailyRow[]; settings?: ResolvedOee }) {
  const [p, setP] = useState<Prefs>(load);
  const update = (patch: Partial<Prefs>) => {
    const next = { ...p, ...patch };
    setP(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* preferences are a convenience */
    }
  };
  const points = useMemo(() => trend(daily, p.grain), [daily, p.grain]);
  const machines = useMemo(() => [...new Set(daily.map((r) => r.machine!).filter(Boolean))].sort(), [daily]);
  const together = points.map((t) => datum(t.bucket, p.grain, t.all));
  const perMachine = machines.map((m) => ({ machine: m, data: points.map((t) => datum(t.bucket, p.grain, t.byMachine[m])) }));
  // One scale for every chart of the card; above 100 % stays visible (never capped).
  const max = Math.max(1, ...points.flatMap((t) => [t.all, ...Object.values(t.byMachine)].flatMap((k) => [k.performance.value ?? 0, k.availability.value ?? 0, k.quality.value ?? 0, k.oee.value ?? 0]))) * 1.05;
  return (
    <Card>
      <CardHeader
        title="OEE Studio"
        description="OEE and its pillars over time, as ratios of the summed hours and yards of each bucket (never averages of percentages). Your choices are kept on this computer."
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <span className="w-72"><Select className="h-7" aria-label="Chart" value={p.mode} onChange={(e) => update({ mode: e.target.value as Mode })}>{(Object.keys(MODES) as Mode[]).map((m) => <option key={m} value={m}>{MODES[m]}</option>)}</Select></span>
            <Segmented label="Grain" value={p.grain} onChange={(g) => update({ grain: g })} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
            <Segmented label="Machines" value={p.split} onChange={(s) => update({ split: s })} options={[{ value: 'together', label: 'Together' }, { value: 'machine', label: 'Side by side' }]} />
            <label className="flex items-center gap-1 text-2xs text-ink-2"><input type="checkbox" checked={p.targets} onChange={(e) => update({ targets: e.target.checked })} /> Target</label>
            <label className="flex items-center gap-1 text-2xs text-ink-2"><input type="checkbox" checked={p.curved} onChange={(e) => update({ curved: e.target.checked })} /> Smooth</label>
          </span>
        }
      />
      <div className="p-4">
        {p.split === 'together' || machines.length < 2 ? (
          <Chart data={together} p={p} settings={settings} max={max} />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {perMachine.map((m) => (
              <div key={m.machine}>
                <p className="mb-1 text-xs font-medium text-ink">{m.machine}</p>
                <Chart data={m.data} p={p} settings={settings} max={max} />
              </div>
            ))}
          </div>
        )}
        <div className="mt-1 flex flex-wrap gap-3 text-2xs text-ink-3">
          {(['oee', 'availability', 'performance', 'quality'] as const).map((k) => <span key={k} className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-[2px]" style={{ background: COLOR[k] }} />{k === 'oee' ? 'OEE' : k[0]!.toUpperCase() + k.slice(1)}</span>)}
          <span>Line at 100 %: performance above it is shown as it is.</span>
          {!settings?.oeeTarget && <Link to="/settings?section=oee" className="underline underline-offset-2">Set an OEE target</Link>}
        </div>
      </div>
    </Card>
  );
}

export function SixBigLossesCard({ filter, k }: { filter: ProdFilter; k: FlameOee }) {
  const machines = filter.machines?.length ? filter.machines : ['SLF01', 'SLF02'];
  const q = useQuery({ queryKey: ['six-big-losses', filter], queryFn: async () => eventsDaily(await getDb(), { ...filter, machines }) });
  const s = useMemo(() => (q.data ? sixBigLosses(q.data, k.components) : null), [q.data, k]);
  if (!s) return null;
  const max = Math.max(...s.rows.map((r) => Math.abs(r.hours)), 0) || 1;
  const unexplained = s.exportAvailabilityLoss === null ? null : s.exportAvailabilityLoss - s.measuredAvailability;
  return (
    <Card>
      <CardHeader
        title="Six Big Losses"
        description="Measured: stops of the machine event log by the Six Big Losses category of their standardized reason. Calculated: speed and quality losses from the OEE export. The two never overlap."
      />
      <div className="grid gap-4 p-4 xl:grid-cols-[3fr_2fr]">
        <ul className="space-y-1.5">
          {s.rows.map((r) => (
            <li key={`${r.loss}-${r.kind}`} className="grid grid-cols-[minmax(0,15rem)_1fr_5rem] items-center gap-2 text-xs">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate">{BIG_LOSS_LABEL[r.loss]}</span>
                <Badge tone={r.kind === 'measured' ? 'outline' : 'neutral'}>{r.kind}</Badge>
              </span>
              <span className="relative h-2.5 rounded-sm bg-surface-2" title={r.reasons.map((x) => `${x.reason} ${h1(x.hours)} h`).join(' · ') || BIG_LOSS_PILLAR[r.loss]}>
                <span className="absolute inset-y-0 left-0 rounded-[3px]" style={{ width: `${(Math.max(0, r.hours) / max) * 100}%`, background: BIG_LOSS_PILLAR[r.loss] === 'Availability' ? 'var(--div-warm-3)' : BIG_LOSS_PILLAR[r.loss] === 'Performance' ? 'var(--div-warm-2)' : 'var(--div-warm-1)' }} />
              </span>
              <span className="text-right tabular">{h1(r.hours)} h</span>
            </li>
          ))}
        </ul>
        <div className="space-y-2 text-xs text-ink-2">
          <p>Largest: {s.rows[0] ? `${BIG_LOSS_LABEL[s.rows[0].loss]} (${BIG_LOSS_PILLAR[s.rows[0].loss]}), ${h1(s.rows[0].hours)} h` : '—'}.</p>
          {s.rows.filter((r) => r.kind === 'measured' && r.reasons.length).slice(0, 3).map((r) => (
            <p key={r.loss} className="text-2xs text-ink-3">{BIG_LOSS_LABEL[r.loss]}: {r.reasons.map((x) => `${x.reason} ${h1(x.hours)} h`).join(' · ')}</p>
          ))}
          {unexplained !== null && (
            <p className="text-2xs text-ink-3">
              Availability loss in the OEE export {h1(s.exportAvailabilityLoss)} h; measured stops {h1(s.measuredAvailability)} h; difference {h1(unexplained)} h (not spread over the losses).
            </p>
          )}
          {s.other.unclassified + s.other.noCategory > 0.05 ? (
            <div className="rounded-lg border border-warn/40 bg-warn-soft p-2.5 text-2xs text-warn-ink">
              <p className="font-medium">Other stops can be classified ({h1(s.other.unclassified + s.other.noCategory)} h)</p>
              {s.other.unclassified > 0.05 ? (
                <p className="mt-1">
                  {h1(s.other.unclassified)} h from descriptions nobody has classified{s.other.topUnclassified.length ? ` (${s.other.topUnclassified.slice(0, 3).map((x) => `${x.reason} ${h1(x.hours)} h`).join(', ')})` : ''}.{' '}
                  <Link to="/settings?section=downtime&show=unclassified" className="font-medium underline underline-offset-2">Classify them</Link>
                </p>
              ) : null}
              {s.other.noCategory > 0.05 ? (
                <p className="mt-1">
                  {h1(s.other.noCategory)} h from reasons without a Six Big Loss category{s.other.topNoCategory.length ? ` (${s.other.topNoCategory.slice(0, 3).map((x) => `${x.reason} ${h1(x.hours)} h`).join(', ')})` : ''}.{' '}
                  <Link to="/settings?section=downtime&show=no-category" className="font-medium underline underline-offset-2">Give them a category</Link>
                </p>
              ) : null}
              {s.other.speedOrQuality > 0.05 ? <p className="mt-1 text-ink-3">{h1(s.other.speedOrQuality)} h are stops tagged reduced speed or process defects; those two losses are counted from the OEE export instead.</p> : null}
            </div>
          ) : null}
          <p className="text-2xs text-ink-3">
            Categories come from <Link to="/settings?section=downtime" className="underline underline-offset-2">Settings › Downtime classification</Link>. Unclassified stops count under Other stops.
          </p>
          <p><Link to="/investigations" className="text-xs underline underline-offset-2">Open an investigation</Link> <span className="text-2xs text-ink-3">for the largest loss</span></p>
        </div>
      </div>
    </Card>
  );
}
