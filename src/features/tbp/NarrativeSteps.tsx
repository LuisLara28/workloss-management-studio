import { useQuery } from '@tanstack/react-query';
import { ChevronRight, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { Button } from '@/components/ui/button';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { breakdown, type BreakdownBar } from '@/repositories/tbp-breakdown.repo';
import type { TbpHeader } from '@/repositories/tbp.repo';
import {
  BREAKDOWN_DIMENSIONS, DIMENSION_LABEL, KPI_OPTIONS, TARGET_KINDS, TBP_STEPS, remainingGap,
  type BreakdownDimension, type BreakdownLevel, type TbpData,
} from '@/services/tbp/model';
import { cn } from '@/utils/cn';
import { date, money, num, pct } from '@/utils/format';
import { investigationScope, useCalcConfig } from './doc';
import { DateField, Group, Note, NumField, StepSection, Txt } from './ui';

type Patch = <K extends keyof TbpData>(section: K, p: Partial<TbpData[K]>) => void;
interface StepProps { h: TbpHeader; doc: TbpData; patch: Patch }

/** Plain number with decimals only when the value has them (targets are often 2.5 %, 1200 $…). */
export const plain = (v: number) => num(v, Number.isInteger(v) ? 0 : Math.abs(v) < 10 ? 2 : 1);
export const scopeText = (h: TbpHeader) => [h.programCode, h.machineCode].filter(Boolean).join(' · ') || 'Whole plant';

// Step 1 -----------------------------------------------------------------------------------------

export function ClarifyStep({ h, doc, patch }: StepProps) {
  const c = doc.clarify;
  const set = (p: Partial<TbpData['clarify']>) => patch('clarify', p);
  const scope = investigationScope(h, doc);
  return (
    <StepSection title={TBP_STEPS[0].title} question={TBP_STEPS[0].question}>
      <div className="grid gap-(--gap) xl:grid-cols-[minmax(0,1fr)_320px]">
        <Group>
          <div className="grid gap-4 md:grid-cols-2">
            <Txt label="Business background" value={c.background} onChange={(v) => set({ background: v })} placeholder="Why the team is looking at this now" className="md:col-span-2" />
            <Txt label="Current condition" value={c.current} onChange={(v) => set({ current: v })} placeholder="What happens today, with numbers" />
            <Txt label="Desired condition" value={c.desired} onChange={(v) => set({ desired: v })} placeholder="The standard or the ideal state" />
            <Txt label="Performance gap" value={c.gap} onChange={(v) => set({ gap: v })} placeholder="Desired minus current" />
            <Txt label="Financial or operational impact" value={c.impact} onChange={(v) => set({ impact: v })} placeholder="Cost, capacity, customer, safety" />
            <Txt label="Problem statement" value={c.statement} onChange={(v) => set({ statement: v })} placeholder="One sentence: what, where, when, how much. No cause and no solution." className="md:col-span-2" rows={2} />
            <Txt label="Why it matters" value={c.whyItMatters} onChange={(v) => set({ whyItMatters: v })} className="md:col-span-2" rows={2} />
          </div>
        </Group>
        <Group title="Measure and team">
          <div className="space-y-3">
            <Field label="Relevant KPI">
              <Select value={c.kpi ?? ''} onChange={(e) => set({ kpi: (e.target.value || undefined) as TbpData['clarify']['kpi'] })}>
                <option value="">Choose…</option>
                {KPI_OPTIONS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </Select>
            </Field>
            {c.kpi === 'other' ? <Txt label="KPI definition" value={c.kpiNote} onChange={(v) => set({ kpiNote: v })} rows={2} /> : null}
            <div className="grid grid-cols-2 gap-2">
              <DateField label="Baseline from" value={c.baselineFrom} onChange={(v) => set({ baselineFrom: v })} />
              <DateField label="Baseline to" value={c.baselineTo} onChange={(v) => set({ baselineTo: v })} />
            </div>
            <p className="text-2xs text-ink-3">Without dates the baseline is the three months before detection ({date(scope.from)} – {date(scope.to)}).</p>
            <Txt label="Responsible team" value={c.team} onChange={(v) => set({ team: v })} rows={2} placeholder="Leader, members, support" />
          </div>
        </Group>
      </div>
      <BaselineTrend h={h} doc={doc} />
    </StepSection>
  );
}

function BaselineTrend({ h, doc }: { h: TbpHeader; doc: TbpData }) {
  const cfg = useCalcConfig();
  const scope = investigationScope(h, doc);
  const q = useQuery({
    queryKey: ['tbp-trend', h.id, scope, doc.breakdown.levels],
    enabled: Boolean(cfg),
    queryFn: async () => breakdown(await getDb(), scope, cfg!, [], 'week', 'net_workloss'),
  });
  const data = (q.data?.bars ?? []).map((b) => ({ label: b.key.slice(5), week: b.key, net: b.value, rate: b.rate }));
  const tooltip = ({ active, payload }: RechartsTooltipProps<(typeof data)[number]>) => {
    const p = active ? payload?.[0]?.payload : undefined;
    if (!p) return null;
    return <ChartTooltipCard title={`Week of ${date(p.week)}`} rows={[{ label: 'Net Workloss', value: money(p.net), color: 'var(--series-2)' }, { label: 'Workloss %', value: pct(p.rate), color: 'var(--series-1)' }]} />;
  };
  return (
    <Group title={`Baseline: ${scopeText(h)}`} description={`Net Workloss (bars) and Workloss % (line) per Monday week, ${date(scope.from)} – ${date(scope.to)}.`}>
      {q.isLoading || !cfg ? <Skeleton className="h-56" /> : data.length === 0 ? <p className="py-10 text-center text-xs text-ink-3">No production in this scope and period.</p> : (
        <ResponsiveContainer width="100%" height={220}>
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
            <CartesianGrid vertical={false} stroke={gridStroke} />
            <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} minTickGap={12} />
            <YAxis yAxisId="net" tick={axisTick} tickLine={false} axisLine={false} width={60} tickFormatter={(v: number) => money(v, { compact: true })} />
            <YAxis yAxisId="rate" orientation="right" tick={axisTick} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => pct(v, 1)} />
            <Tooltip content={tooltip} cursor={{ fill: 'var(--surface-2)' }} />
            <Bar yAxisId="net" dataKey="net" fill="var(--series-2)" fillOpacity={0.7} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            <Line yAxisId="rate" dataKey="rate" stroke="var(--series-1)" strokeWidth={2} dot={{ r: 2 }} connectNulls isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      )}
    </Group>
  );
}

// Step 2 -----------------------------------------------------------------------------------------

const SUGGESTED_ORDER: BreakdownDimension[] = ['program', 'machine', 'class', 'defect', 'shift', 'stock_item', 'flame_setup', 'week', 'supervisor', 'leader', 'order'];

export function BreakdownStep({ h, doc, patch }: StepProps) {
  const cfg = useCalcConfig();
  const b = doc.breakdown;
  const used = new Set(b.levels.map((l) => l.dimension));
  const nextDim = SUGGESTED_ORDER.find((d) => !used.has(d) && !(d === 'program' && h.programId) && !(d === 'machine' && h.machineId)) ?? 'order';
  const [dim, setDim] = useState<BreakdownDimension>(nextDim);
  const [picked, setPicked] = useState<BreakdownBar | null>(null);
  const [why, setWhy] = useState('');
  const scope = investigationScope(h, doc);
  const q = useQuery({
    queryKey: ['tbp-breakdown', h.id, scope, b.levels, dim, b.metric],
    enabled: Boolean(cfg),
    queryFn: async () => breakdown(await getDb(), scope, cfg!, b.levels, dim, b.metric),
  });
  const setLevels = (levels: BreakdownLevel[]) => patch('breakdown', { levels });
  const choose = () => {
    if (!picked) return;
    setLevels([...b.levels, { dimension: dim, key: picked.key, label: picked.label, value: picked.value, share: picked.share, rationale: why.trim() }]);
    setPicked(null);
    setWhy('');
    const after = SUGGESTED_ORDER.find((d) => d !== dim && !used.has(d) && !(d === 'program' && h.programId) && !(d === 'machine' && h.machineId));
    if (after) setDim(after);
  };
  const value = (v: number) => money(v);
  const bars = q.data?.bars ?? [];
  const max = Math.max(1e-9, ...bars.map((x) => Math.abs(x.value)));
  let cum = 0;
  return (
    <StepSection
      title={TBP_STEPS[1].title}
      question={TBP_STEPS[1].question}
      aside={<Segmented label="Measure" value={b.metric} onChange={(m) => patch('breakdown', { metric: m })} options={[{ value: 'net_workloss', label: 'Net Workloss' }, { value: 'defect_cost', label: 'Defect cost' }]} />}
    >
      <Group>
        <nav aria-label="Breakdown path" className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded-md bg-surface-2 px-2 py-1 text-ink-2">{scopeText(h)} · {date(scope.from)} – {date(scope.to)}</span>
          {b.levels.map((l, i) => (
            <span key={`${l.dimension}-${l.key}`} className="flex items-center gap-1.5">
              <ChevronRight size={12} className="text-ink-3" />
              <span className="flex items-center gap-1 rounded-md bg-accent-soft px-2 py-1 text-ink">
                <span className="text-ink-3">{DIMENSION_LABEL[l.dimension]}</span> {l.label}
                {l.share != null ? <span className="tabular text-ink-3">{pct(l.share, 0)}</span> : null}
                <button type="button" aria-label={`Remove ${l.label} and the levels after it`} className="ml-0.5 rounded text-ink-3 hover:text-ink" onClick={() => setLevels(b.levels.slice(0, i))}><X size={12} /></button>
              </span>
            </span>
          ))}
        </nav>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs text-ink-3">Break down by</span>
          {BREAKDOWN_DIMENSIONS.filter((d) => !used.has(d)).map((d) => (
            <button key={d} type="button" onClick={() => { setDim(d); setPicked(null); }} className={cn('rounded-full border px-2.5 py-1 text-xs', d === dim ? 'border-transparent bg-primary text-primary-ink' : 'border-line text-ink-2 hover:border-line-strong')}>
              {DIMENSION_LABEL[d]}
            </button>
          ))}
        </div>
        <div className="mt-4">
          {q.isLoading || !cfg ? <Skeleton className="h-64" /> : bars.length === 0 ? <p className="py-10 text-center text-xs text-ink-3">Nothing to break down at this level.</p> : (
            <ol className="space-y-1" aria-label={`${b.metric === 'net_workloss' ? 'Net Workloss' : 'Defect cost'} by ${DIMENSION_LABEL[dim]}`}>
              {bars.map((x) => {
                cum += Math.max(0, x.share);
                const on = picked?.key === x.key;
                return (
                  <li key={x.key}>
                    <button type="button" onClick={() => setPicked(on ? null : x)} aria-pressed={on} disabled={dim === 'week'}
                      className={cn('grid w-full grid-cols-[minmax(90px,200px)_1fr_auto] items-center gap-3 rounded-md px-2 py-1 text-left text-xs', dim !== 'week' && 'hover:bg-surface-2', on && 'bg-surface-2 ring-1 ring-primary')}>
                      <span className="truncate font-medium text-ink" title={x.label}>{dim === 'week' ? `Week of ${date(x.key)}` : x.label}</span>
                      <span className="relative h-4">
                        <span className={cn('absolute inset-y-0 left-0 rounded-sm', x.value < 0 ? 'bg-good' : 'bg-series-2')} style={{ width: `${(Math.abs(x.value) / max) * 100}%`, opacity: 0.75 }} />
                      </span>
                      <span className="tabular flex gap-3 text-ink-2">
                        <span className="w-20 text-right">{value(x.value)}</span>
                        <span className="w-10 text-right text-ink-3">{pct(x.share, 0)}</span>
                        {dim !== 'week' ? <span className="w-10 text-right text-ink-3" title="Cumulative share">{pct(Math.min(1, cum), 0)}</span> : null}
                        {x.rate != null ? <span className="w-14 text-right" title="Workloss %">{pct(x.rate)}</span> : null}
                      </span>
                    </button>
                  </li>
                );
              })}
              {q.data && q.data.others ? <li className="px-2 pt-1 text-2xs text-ink-3">Others: {value(q.data.others)}</li> : null}
            </ol>
          )}
        </div>
        {picked ? (
          <div className="mt-4 rounded-lg border border-line bg-surface-2 p-3">
            <p className="text-xs font-medium text-ink">Narrow the problem to {DIMENSION_LABEL[dim].toLowerCase()} {picked.label}?</p>
            <TextArea value={why} onChange={(e) => setWhy(e.target.value)} rows={2} className="mt-2" placeholder="Why this area: recurrence, controllability, trend, data quality, customer impact…" />
            <div className="mt-2 flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>Cancel</Button>
              <Button size="sm" variant="primary" onClick={choose}>Narrow down</Button>
            </div>
          </div>
        ) : null}
      </Group>
      <Note>The largest bar shows where the loss concentrates, not why it happens. Choose the next area with a reason, and keep narrowing until the point of cause is specific enough to observe at the process.</Note>
      {b.levels.length ? (
        <Group title="Why each area was chosen">
          <ol className="space-y-3">
            {b.levels.map((l, i) => (
              <li key={`${l.dimension}-${l.key}`} className="grid gap-2 md:grid-cols-[220px_1fr]">
                <div className="text-xs"><span className="text-ink-3">{i + 1}. {DIMENSION_LABEL[l.dimension]}</span><br /><span className="font-medium text-ink">{l.label}</span>{l.value != null ? <span className="tabular text-ink-3"> · {money(l.value)}{l.share != null ? ` · ${pct(l.share, 0)}` : ''}</span> : null}</div>
                <TextArea value={l.rationale} rows={2} onChange={(e) => setLevels(b.levels.map((x, j) => (j === i ? { ...x, rationale: e.target.value } : x)))} placeholder="Reason for choosing it" />
              </li>
            ))}
          </ol>
        </Group>
      ) : null}
      <Group>
        <Txt label="Point of cause" value={b.conclusion} onChange={(v) => patch('breakdown', { conclusion: v })} rows={2} placeholder="The specific process point where the problem occurs, to go and see" />
      </Group>
    </StepSection>
  );
}

// Step 3 -----------------------------------------------------------------------------------------

export function TargetStep({ h, doc, patch }: StepProps) {
  const t = doc.target;
  const set = (p: Partial<TbpData['target']>) => patch('target', p);
  return (
    <StepSection title={TBP_STEPS[2].title} question={TBP_STEPS[2].question}>
      <div className="grid gap-(--gap) xl:grid-cols-[minmax(0,1fr)_360px]">
        <Group>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Target type">
              <Select value={t.kind ?? ''} onChange={(e) => set({ kind: (e.target.value || undefined) as TbpData['target']['kind'] })}>
                <option value="">Choose…</option>
                {TARGET_KINDS.map((k) => <option key={k} value={k}>{k === 'oee' ? 'OEE' : k[0]!.toUpperCase() + k.slice(1)}</option>)}
              </Select>
            </Field>
            <Field label="Metric"><TextInput value={t.metric ?? ''} onChange={(e) => set({ metric: e.target.value })} placeholder="Workloss % of the point of cause" /></Field>
            <Field label="Unit"><TextInput value={t.unit ?? ''} onChange={(e) => set({ unit: e.target.value })} placeholder="%, $, h, pcs" /></Field>
            <Field label="Better is">
              <Select value={t.direction} onChange={(e) => set({ direction: e.target.value as 'decrease' | 'increase' })}>
                <option value="decrease">Lower</option>
                <option value="increase">Higher</option>
              </Select>
            </Field>
            <NumField label="Baseline" value={t.baseline} onChange={(v) => set({ baseline: v })} />
            <NumField label="Target" value={t.target} onChange={(v) => set({ target: v })} />
            <DateField label="Target date" value={t.due} onChange={(v) => set({ due: v })} />
            <Field label="Owner"><TextInput value={t.owner ?? ''} onChange={(e) => set({ owner: e.target.value })} placeholder={h.ownerName ?? ''} /></Field>
            <Txt label="Expected improvement" value={t.expected} onChange={(v) => set({ expected: v })} rows={2} />
            <Txt label="Scope" value={t.scope} onChange={(v) => set({ scope: v })} rows={2} className="md:col-span-3" placeholder={doc.breakdown.conclusion || 'Where the target applies'} />
            <Txt label="Justification" value={t.justification} onChange={(v) => set({ justification: v })} rows={2} className="md:col-span-3" placeholder="Why this level and this date are right: standard, best period, benchmark, customer" />
          </div>
        </Group>
        <Group title="Baseline and target">
          <TargetVisual t={t} actual={doc.evaluate.afterValue ?? null} />
        </Group>
      </div>
    </StepSection>
  );
}

export function TargetVisual({ t, actual }: { t: TbpData['target']; actual: number | null }) {
  const rows = useMemo(() => [
    { label: 'Baseline', value: t.baseline ?? null, tone: 'var(--ink-3)' },
    { label: 'Target', value: t.target ?? null, tone: 'var(--series-1)' },
    ...(actual != null ? [{ label: 'After', value: actual, tone: 'var(--series-2)' }] : []),
  ], [t.baseline, t.target, actual]);
  const max = Math.max(1e-9, ...rows.map((r) => Math.abs(r.value ?? 0)));
  const unit = t.unit ? ` ${t.unit}` : '';
  if (t.baseline == null && t.target == null) return <p className="py-8 text-center text-xs text-ink-3">Set a baseline and a target to compare them.</p>;
  const gap = t.baseline != null && t.target != null ? Math.abs(t.baseline - t.target) : null;
  const left = remainingGap(t, actual);
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[64px_1fr_80px] items-center gap-2 text-xs">
          <span className="text-ink-3">{r.label}</span>
          <span className="h-5 rounded-sm bg-surface-2">
            {r.value != null ? <span className="block h-full rounded-sm" style={{ width: `${(Math.abs(r.value) / max) * 100}%`, background: r.tone, opacity: 0.8 }} /> : null}
          </span>
          <span className="tabular text-right font-medium text-ink">{r.value == null ? '—' : `${plain(r.value)}${unit}`}</span>
        </div>
      ))}
      <p className="text-xs text-ink-2">
        {gap != null ? <>Improvement sought: <span className="tabular font-medium">{plain(gap)}{unit}</span> ({t.direction === 'decrease' ? 'lower is better' : 'higher is better'}){t.due ? ` by ${date(t.due)}` : ''}.</> : 'Both values are needed to state the improvement.'}
        {left != null ? <> {left <= 0 ? ' Target reached in the after period.' : ` Still ${plain(left)}${unit} from target.`}</> : null}
      </p>
    </div>
  );
}
