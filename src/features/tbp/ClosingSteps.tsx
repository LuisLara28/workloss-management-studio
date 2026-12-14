import { useQuery } from '@tanstack/react-query';
import { Plus, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import { savingsEstimate } from '@/services/tbp/evaluate';
import { useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { axisTick, ChartTooltipCard, gridStroke, type RechartsTooltipProps } from '@/components/charts/chart-tooltip';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { useImprovementPanel } from '@/features/improvement/improvement-panel';
import { useToast } from '@/features/notifications/toast';
import { breakdown, scopeFigures, type ScopeFigures } from '@/repositories/tbp-breakdown.repo';
import { reopenInvestigation, updatePlan, type TbpHeader, type WorkItem } from '@/repositories/tbp.repo';
import { STANDARD_KIND_LABEL, TBP_STEPS, type StandardItem, type TbpData } from '@/services/tbp/model';
import { shiftISO, todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { date, money, pct } from '@/utils/format';
import { investigationScope, useCalcConfig, useRefreshTbp } from './doc';
import { TargetVisual, plain } from './NarrativeSteps';
import { DateField, Group, Note, NumField, StepSection, Txt } from './ui';

type Patch = <K extends keyof TbpData>(section: K, p: Partial<TbpData[K]>) => void;

/** Default "after" period: from the last countermeasure finished (or today minus 4 weeks) to today. */
function defaultAfter(work: WorkItem[]): { from: string; to: string } {
  const done = work.filter((w) => (w.kind === 'countermeasure' || w.kind === 'containment') && w.completionDate).map((w) => w.completionDate!).sort();
  const to = todayISO();
  const from = done.length ? done[done.length - 1]! : shiftISO(to, -28);
  return { from: from > to ? to : from, to };
}

// Step 7 -----------------------------------------------------------------------------------------

export function EvaluateStep({ h, doc, patch, work }: { h: TbpHeader; doc: TbpData; patch: Patch; work: WorkItem[] }) {
  const cfg = useCalcConfig();
  const toast = useToast();
  const refresh = useRefreshTbp(h.id);
  const e = doc.evaluate;
  const set = (p: Partial<TbpData['evaluate']>) => patch('evaluate', p);
  const base = investigationScope(h, doc);
  const after = defaultAfter(work);
  const before = { from: e.beforeFrom ?? base.from, to: e.beforeTo ?? base.to };
  const aft = { from: e.afterFrom ?? after.from, to: e.afterTo ?? after.to };
  const levels = doc.breakdown.levels;
  const figures = useQuery({
    queryKey: ['tbp-eval', h.id, before, aft, levels, base.programIds, base.machineIds],
    enabled: Boolean(cfg),
    queryFn: async () => {
      const db = await getDb();
      return Promise.all([scopeFigures(db, { ...base, ...before }, cfg!, levels), scopeFigures(db, { ...base, ...aft }, cfg!, levels)]);
    },
  });
  const trend = useQuery({
    queryKey: ['tbp-eval-trend', h.id, before.from, aft.to, levels, base.programIds, base.machineIds],
    enabled: Boolean(cfg),
    queryFn: async () => breakdown(await getDb(), { ...base, from: before.from < aft.from ? before.from : aft.from, to: aft.to > before.to ? aft.to : before.to }, cfg!, levels, 'week', 'net_workloss'),
  });
  const [reopen, setReopen] = useState<string | null>(null);
  const unit = doc.target.unit?.trim() ?? '';
  const applyRate = ([b, a]: ScopeFigures[]) => set({ beforeValue: b!.rate == null ? null : +(b!.rate * (unit === '%' ? 100 : 1)).toFixed(4), afterValue: a!.rate == null ? null : +(a!.rate * (unit === '%' ? 100 : 1)).toFixed(4) });
  const applyNet = ([b, a]: ScopeFigures[]) => set({ beforeValue: +(b!.net / Math.max(1, b!.weeks)).toFixed(2), afterValue: +(a!.net / Math.max(1, a!.weeks)).toFixed(2) });
  const cmDates = work.filter((w) => w.kind === 'countermeasure' && w.completionDate).map((w) => w.completionDate!);
  const data = (trend.data?.bars ?? []).map((b) => ({ week: b.key, label: b.key.slice(5), net: b.value, rate: b.rate }));
  const tip = ({ active, payload }: RechartsTooltipProps<(typeof data)[number]>) => {
    const p = active ? payload?.[0]?.payload : undefined;
    return p ? <ChartTooltipCard title={`Week of ${date(p.week)}`} rows={[{ label: 'Net Workloss', value: money(p.net), color: 'var(--series-2)' }, { label: 'Workloss %', value: pct(p.rate), color: 'var(--series-1)' }]} /> : null;
  };
  const estimate = figures.data ? savingsEstimate(figures.data[0]!, figures.data[1]!) : null;
  const verifiedIncomplete = e.verifiedSavings != null && (!e.verifiedBy?.trim() || !e.verifiedDate);
  const doReopen = async () => {
    try { await reopenInvestigation(await getDb(), h.id, reopen ?? ''); setReopen(null); await refresh(); toast.success('Investigation reopened', 'It is back at step 4, with everything recorded so far.'); } catch (err) { toast.error('Not reopened', errorMessage(err)); }
  };
  const mon = (d: string) => shiftISO(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
  // Shaded periods are clipped to the weeks on the chart (a category axis only knows the weeks it shows).
  const weeks = data.map((d) => d.week);
  const span = (from: string, to: string): [string, string] | null => {
    const inside = weeks.filter((w) => w >= mon(from) && w <= mon(to));
    return inside.length ? [inside[0]!, inside[inside.length - 1]!] : null;
  };
  const beforeSpan = span(before.from, before.to);
  const afterSpan = span(aft.from, aft.to);
  return (
    <StepSection title={TBP_STEPS[6].title} question={TBP_STEPS[6].question} aside={<Button variant="ghost" onClick={() => setReopen('')}><RotateCcw size={13} /> The problem came back</Button>}>
      <Group title="Before and after" description={`Point of cause: ${levels.length ? levels.map((l) => l.label).join(' › ') : 'the investigation scope'}${h.programCode || h.machineCode ? ` in ${[h.programCode, h.machineCode].filter(Boolean).join(' · ')}` : ''}.`}>
        <div className="grid gap-3 md:grid-cols-4">
          <DateField label="Before from" value={before.from} onChange={(v) => set({ beforeFrom: v })} hint={!e.beforeFrom ? 'Default: the baseline of step 1' : undefined} />
          <DateField label="Before to" value={before.to} onChange={(v) => set({ beforeTo: v })} />
          <DateField label="After from" value={aft.from} onChange={(v) => set({ afterFrom: v })} hint={!e.afterFrom ? 'Default: last countermeasure finished' : undefined} />
          <DateField label="After to" value={aft.to} onChange={(v) => set({ afterTo: v })} />
        </div>
        {figures.isLoading || !cfg ? <Skeleton className="mt-4 h-24" /> : figures.data ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-xs">
              <thead className="text-left text-2xs text-ink-3"><tr><th className="py-1 font-normal" /><th className="px-2 text-right font-normal">Weeks</th><th className="px-2 text-right font-normal">Net Workloss / week</th><th className="px-2 text-right font-normal">Workloss %</th><th className="px-2 text-right font-normal">Defect cost / week</th><th className="px-2 text-right font-normal">Orders</th></tr></thead>
              <tbody className="tabular">
                {figures.data.map((f, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="py-1.5 font-medium">{i ? 'After' : 'Before'} <span className="font-normal text-ink-3">{date(f.from)} – {date(f.to)}</span></td>
                    <td className="px-2 text-right">{f.weeks.toFixed(1)}</td>
                    <td className="px-2 text-right">{money(f.net / Math.max(1, f.weeks))}</td>
                    <td className="px-2 text-right">{pct(f.rate)}</td>
                    <td className="px-2 text-right">{money(f.defectCost / Math.max(1, f.weeks))}</td>
                    <td className="px-2 text-right">{f.orders}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => applyRate(figures.data)}>Use Workloss % as before and after</Button>
              <Button size="sm" onClick={() => applyNet(figures.data)}>Use Net Workloss per week</Button>
            </div>
            {estimate ? (
              <div className="mt-3 rounded-lg border border-line bg-surface-2 p-3 text-xs">
                <p className="text-ink-2">
                  Net Workloss per week {estimate.perWeek >= 0 ? 'fell' : 'rose'} by <span className="font-medium text-ink tabular">{money(Math.abs(estimate.perWeek))}</span>
                  {estimate.perWeek >= 0 ? <>: about <span className="font-medium text-ink tabular">{money(estimate.annual)}</span> a year if it holds (× 52 weeks).</> : '. There is no saving to record from the data yet.'}
                </p>
                {estimate.warnings.length ? (
                  <ul className="mt-1.5 space-y-0.5 text-warn-ink">{estimate.warnings.map((w) => <li key={w} className="flex gap-1.5"><TriangleAlert size={12} className="mt-0.5 shrink-0" /> {w}</li>)}</ul>
                ) : null}
                {estimate.perWeek > 0 ? (
                  <Button size="sm" className="mt-2" onClick={() => set({ observedSavings: estimate.annual })}>
                    Use as observed savings{estimate.warnings.length ? ' (with the warnings above)' : ''}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {data.length ? (
          <div className="mt-4">
            <ResponsiveContainer width="100%" height={220}>
              <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
                <CartesianGrid vertical={false} stroke={gridStroke} />
                <XAxis dataKey="week" tickFormatter={(v: string) => v.slice(5)} tick={axisTick} tickLine={false} axisLine={false} minTickGap={12} />
                <YAxis yAxisId="net" tick={axisTick} tickLine={false} axisLine={false} width={60} tickFormatter={(v: number) => money(v, { compact: true })} />
                <YAxis yAxisId="rate" orientation="right" tick={axisTick} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => pct(v, 1)} />
                {beforeSpan ? <ReferenceArea yAxisId="net" x1={beforeSpan[0]} x2={beforeSpan[1]} fill="var(--ink-3)" fillOpacity={0.07} label={{ value: 'Before', position: 'insideTopLeft', fontSize: 10, fill: 'var(--ink-3)' }} /> : null}
                {afterSpan ? <ReferenceArea yAxisId="net" x1={afterSpan[0]} x2={afterSpan[1]} fill="var(--series-1)" fillOpacity={0.09} label={{ value: 'After', position: 'insideTopLeft', fontSize: 10, fill: 'var(--ink-3)' }} /> : null}
                {cmDates.map((d) => mon(d)).filter((w) => weeks.includes(w)).map((w) => <ReferenceLine key={w} yAxisId="net" x={w} stroke="var(--good)" strokeDasharray="3 3" />)}
                <Tooltip content={tip} cursor={{ fill: 'var(--surface-2)' }} />
                <Bar yAxisId="net" dataKey="net" fill="var(--series-2)" fillOpacity={0.7} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Line yAxisId="rate" dataKey="rate" stroke="var(--series-1)" strokeWidth={2} dot={{ r: 2 }} connectNulls isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <p className="text-2xs text-ink-3">Green dashed lines: countermeasures completed.</p>
          </div>
        ) : null}
      </Group>
      <div className="grid gap-(--gap) xl:grid-cols-[minmax(0,1fr)_360px]">
        <Group title="Result against target">
          <div className="grid gap-3 md:grid-cols-2">
            <NumField label="Before value" value={e.beforeValue} onChange={(v) => set({ beforeValue: v })} suffix={unit || undefined} />
            <NumField label="After value" value={e.afterValue} onChange={(v) => set({ afterValue: v })} suffix={unit || undefined} />
          </div>
          {e.beforeValue != null && e.afterValue != null ? <p className="mt-2 text-xs text-ink-2">Change: <span className="tabular font-medium">{plain(e.afterValue - e.beforeValue)}{unit ? ` ${unit}` : ''}</span>{e.beforeValue ? ` (${pct((e.afterValue - e.beforeValue) / Math.abs(e.beforeValue), 1)})` : ''}.</p> : null}
        </Group>
        <Group title="Baseline, target and after"><TargetVisual t={doc.target} actual={e.afterValue ?? null} /></Group>
      </div>
      <Group title="Savings" description="Three different things, kept apart: what the plan expected, what the data shows, and what was checked and signed off.">
        <div className="grid gap-3 md:grid-cols-3">
          <NumField label="Projected" value={e.projectedSavings} onChange={(v) => set({ projectedSavings: v })} suffix="$ / year" hint="From the plan, before results" />
          <NumField label="Observed" value={e.observedSavings} onChange={(v) => set({ observedSavings: v })} suffix="$ / year" hint="From the before and after data" />
          <NumField label="Verified" value={e.verifiedSavings} onChange={(v) => set({ verifiedSavings: v })} suffix="$ / year" hint="Checked and signed off" />
          <Field label="Verified by" className="md:col-span-2"><TextInput value={e.verifiedBy ?? ''} onChange={(ev) => set({ verifiedBy: ev.target.value })} placeholder="Finance or controller" /></Field>
          <DateField label="Verified on" value={e.verifiedDate} onChange={(v) => set({ verifiedDate: v })} />
        </div>
        {verifiedIncomplete ? <p className="mt-2 text-xs text-warn-ink">Verified savings need who verified them and when; until then they are only observed.</p> : null}
      </Group>
      <Group>
        <div className="grid gap-4 md:grid-cols-2">
          <Txt label="Why we believe the countermeasure caused the change" value={e.causality} onChange={(v) => set({ causality: v })} className="md:col-span-2" placeholder="Mechanism, what else changed in the same period (mix, volume, material, people), whether the effect appeared where expected and nowhere else" />
          <Txt label="Side effects" value={e.sideEffects} onChange={(v) => set({ sideEffects: v })} rows={2} />
          <Txt label="Process stability" value={e.stability} onChange={(v) => set({ stability: v })} rows={2} placeholder="Is the result steady week to week?" />
          <Txt label="Recurrence of the defect or loss" value={e.recurrence} onChange={(v) => set({ recurrence: v })} rows={2} />
          <DateField label="Follow-up until" value={e.followUpUntil} onChange={(v) => set({ followUpUntil: v })} />
          <Txt label="Conclusion" value={e.conclusion} onChange={(v) => set({ conclusion: v })} className="md:col-span-2" rows={2} />
        </div>
      </Group>
      <Note>An improvement that appears after a countermeasure is not proof that the countermeasure caused it. Check what else changed, whether the effect is where the cause was, and whether it holds through the follow-up period.</Note>
      <Dialog open={reopen !== null} onClose={() => setReopen(null)} title="Reopen the investigation?" description="Its status becomes Reopened and the team goes back to root cause analysis (step 4). Nothing recorded so far is removed." footer={<><Button onClick={() => setReopen(null)}>Cancel</Button><Button variant="primary" disabled={!reopen?.trim()} onClick={() => void doReopen()}>Reopen</Button></>}>
        <Field label="What came back"><TextArea value={reopen ?? ''} onChange={(ev) => setReopen(ev.target.value)} rows={3} autoFocus /></Field>
      </Dialog>
    </StepSection>
  );
}

// Step 8 -----------------------------------------------------------------------------------------

export function StandardizeStep({ h, doc, patch, work }: { h: TbpHeader; doc: TbpData; patch: Patch; work: WorkItem[] }) {
  const toast = useToast();
  const refresh = useRefreshTbp(h.id);
  const { openInvestigation } = useImprovementPanel();
  const s = doc.standardize;
  const set = (p: Partial<TbpData['standardize']>) => patch('standardize', p);
  const setItem = (i: number, p: Partial<StandardItem>) => set({ items: s.items.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const [draft, setDraft] = useState<StandardItem>({ kind: 'work_instruction', text: '', owner: '', done: false });
  const cms = work.filter((w) => w.kind === 'countermeasure');
  const toggle = async (w: WorkItem) => {
    try { await updatePlan(await getDb(), w.id, { standardized: !w.standardized }); await refresh(); } catch (e) { toast.error('Not saved', errorMessage(e)); }
  };
  return (
    <StepSection title={TBP_STEPS[7].title} question={TBP_STEPS[7].question}>
      <Group title="Countermeasures standardized" description={`${cms.filter((w) => w.standardized).length} of ${cms.length} are part of the standard.`}>
        {cms.length ? (
          <ul className="space-y-1">
            {cms.map((w) => (
              <li key={w.id}><label className="flex items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-surface-2"><input type="checkbox" checked={w.standardized} onChange={() => void toggle(w)} /><span className="font-mono text-ink-3">{w.code}</span> {w.title}{w.status !== 'completed' ? <span className="text-2xs text-warn-ink">not completed</span> : null}</label></li>
            ))}
          </ul>
        ) : <p className="text-xs text-ink-3">No countermeasures yet.</p>}
      </Group>
      <Group title="Standard updates" description="Work instructions, SOPs, training, control plans and parameter changes that make the new way the normal way.">
        <ul className="space-y-1.5">
          {s.items.map((it, i) => (
            <li key={i} className="grid items-center gap-2 text-xs md:grid-cols-[24px_150px_1fr_150px_140px_32px]">
              <input type="checkbox" checked={it.done} onChange={(e) => setItem(i, { done: e.target.checked })} aria-label="Done" />
              <span className="text-ink-3">{STANDARD_KIND_LABEL[it.kind]}</span>
              <TextInput value={it.text} onChange={(e) => setItem(i, { text: e.target.value })} aria-label="Description" />
              <TextInput value={it.owner} onChange={(e) => setItem(i, { owner: e.target.value })} aria-label="Owner" placeholder="Owner" />
              <TextInput type="date" value={it.due ?? ''} onChange={(e) => setItem(i, { due: e.target.value || undefined })} aria-label="Due" />
              <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => set({ items: s.items.filter((_, j) => j !== i) })}><Trash2 size={12} /></Button>
            </li>
          ))}
        </ul>
        <form className="mt-3 grid gap-2 md:grid-cols-[170px_1fr_150px_140px_auto] md:items-end" onSubmit={(e) => { e.preventDefault(); if (!draft.text.trim()) return; set({ items: [...s.items, { ...draft, text: draft.text.trim() }] }); setDraft({ ...draft, text: '' }); }}>
          <Field label="Type">
            <Select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as StandardItem['kind'] })}>
              {(Object.keys(STANDARD_KIND_LABEL) as StandardItem['kind'][]).map((k) => <option key={k} value={k}>{STANDARD_KIND_LABEL[k]}</option>)}
            </Select>
          </Field>
          <Field label="What changes"><TextInput value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} placeholder="WI-SLF-012 rev C: thermocouple check every Monday" /></Field>
          <Field label="Owner"><TextInput value={draft.owner} onChange={(e) => setDraft({ ...draft, owner: e.target.value })} /></Field>
          <Field label="Due"><TextInput type="date" value={draft.due ?? ''} onChange={(e) => setDraft({ ...draft, due: e.target.value || undefined })} /></Field>
          <Button type="submit" disabled={!draft.text.trim()}><Plus size={13} /> Add</Button>
        </form>
      </Group>
      <Group>
        <div className="grid gap-4 md:grid-cols-2">
          <Txt label="Lessons learned" value={s.lessons} onChange={(v) => set({ lessons: v })} />
          <Txt label="Replication opportunities" value={s.replication} onChange={(v) => set({ replication: v })} placeholder="Other machines, programs or plants with the same cause" />
          <Txt label="Ownership transfer" value={s.ownershipTransfer} onChange={(v) => set({ ownershipTransfer: v })} rows={2} placeholder="Who owns the standard from now on" />
          <Txt label="Follow-up schedule" value={s.followUp} onChange={(v) => set({ followUp: v })} rows={2} />
          <Txt label="Next challenge" value={s.nextChallenge} onChange={(v) => set({ nextChallenge: v })} rows={2} placeholder="What the team takes on next; it closes the A3" />
          <Field label="Final approval by"><TextInput value={s.approvedBy ?? ''} onChange={(e) => set({ approvedBy: e.target.value })} /></Field>
          <DateField label="Approved on" value={s.approvedDate} onChange={(v) => set({ approvedDate: v })} />
        </div>
      </Group>
      {s.approvedDate && h.status !== 'closed' ? (
        <Note>Approved on {date(s.approvedDate)}. Close the investigation from its quick edit when the follow-up ends. <button type="button" className="font-medium text-primary hover:underline" onClick={() => openInvestigation(h.id)}>Open quick edit</button></Note>
      ) : null}
    </StepSection>
  );
}
