import { ExternalLink, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Select, TextInput } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { getDb } from '@/database/client';
import { Gantt, type GanttScale } from '@/features/activities/Gantt';
import { StatusBadge } from '@/features/improvement/badges';
import { useImprovementPanel } from '@/features/improvement/improvement-panel';
import { useToast } from '@/features/notifications/toast';
import { createAction } from '@/repositories/actions.repo';
import { updatePlan, type PlanPatch, type TbpHeader, type WorkItem } from '@/repositories/tbp.repo';
import { EVAL_CRITERIA, MARK_SYMBOL, TBP_STEPS, type Cause, type Mark, type TbpData } from '@/services/tbp/model';
import { cn } from '@/utils/cn';
import { todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { date, money } from '@/utils/format';
import { ACTION_KIND_LABEL, type ActionKind } from '@/validators/improvement.schema';
import { useRefreshTbp } from './doc';
import { Group, Note, StepSection } from './ui';

const SCORE = [1, 2, 3, 4, 5];
const slip = (w: WorkItem) => (w.baselineDue && w.dueDate ? Math.round((Date.parse(w.dueDate) - Date.parse(w.baselineDue)) / 86400000) : null);
const isOpen = (w: WorkItem) => w.status !== 'completed' && w.status !== 'cancelled';

function AddWork({ investigationId, kinds, step, causes, label }: { investigationId: number; kinds: ActionKind[]; step: number; causes?: Cause[]; label: string }) {
  const toast = useToast();
  const refresh = useRefreshTbp(investigationId);
  const [v, setV] = useState({ title: '', kind: kinds[0]!, causeId: '', owner: '', start: '', due: '' });
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      await createAction(await getDb(), {
        title: v.title, investigationId, kind: v.kind, tbpStep: step, causeId: v.causeId ? Number(v.causeId) : null,
        ownerName: v.owner || null, startDate: v.start || null, dueDate: v.due || null, status: 'pending',
      });
      setV((x) => ({ ...x, title: '', causeId: '' }));
      await refresh();
    } catch (e) { toast.error('Not added', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <form className="grid gap-2 md:grid-cols-[1fr_150px_180px_140px_130px_130px_auto] md:items-end" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <Field label={label}><TextInput value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="What will be done" /></Field>
      <Field label="Type">
        <Select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as ActionKind })}>
          {kinds.map((k) => <option key={k} value={k}>{ACTION_KIND_LABEL[k]}</option>)}
        </Select>
      </Field>
      {causes ? (
        <Field label="Root cause addressed">
          <Select value={v.causeId} onChange={(e) => setV({ ...v, causeId: e.target.value })}>
            <option value="">None</option>
            {causes.map((c) => <option key={c.id} value={c.id}>{c.text.slice(0, 60)}</option>)}
          </Select>
        </Field>
      ) : <span className="hidden md:block" />}
      <Field label="Owner"><TextInput value={v.owner} onChange={(e) => setV({ ...v, owner: e.target.value })} /></Field>
      <Field label="Start"><TextInput type="date" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} /></Field>
      <Field label="Due"><TextInput type="date" value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })} /></Field>
      <Button type="submit" variant="primary" disabled={busy || v.title.trim().length < 3}><Plus size={13} /> Add</Button>
    </form>
  );
}

// Step 5 -----------------------------------------------------------------------------------------

type Patch = <K extends keyof TbpData>(section: K, p: Partial<TbpData[K]>) => void;
const MARK_LABEL: Record<Mark, string> = { good: 'Good', fair: 'Fair', poor: 'Not viable' };
const MARK_INK: Record<Mark, string> = { good: 'text-good-ink', fair: 'text-warn-ink', poor: 'text-bad-ink' };
const CRITERION_LABEL: Record<(typeof EVAL_CRITERIA)[number] | 'judgment', string> = { safety: 'Safety', quality: 'Quality', productivity: 'Productivity', cost: 'Cost', judgment: 'Judgment' };

/**
 * The TBP evaluation of each proposal: safety, quality, productivity and cost, then the team's judgment, each
 * ○ good, △ fair or ✕ not viable. Clicking the chosen mark again clears it. It records the team's call and changes
 * nothing else: no action is approved, closed or created from here.
 */
function EvaluationMatrix({ items, doc, patch }: { items: WorkItem[]; doc: TbpData; patch: Patch }) {
  const set = (id: number, k: (typeof EVAL_CRITERIA)[number] | 'judgment', m: Mark) => {
    const cur = doc.evaluation[String(id)] ?? {};
    patch('evaluation', { [String(id)]: { ...cur, [k]: cur[k] === m ? undefined : m } });
  };
  const cols = [...EVAL_CRITERIA, 'judgment'] as const;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-xs">
        <thead className="text-2xs text-ink-3">
          <tr><th className="py-1.5 pr-2 text-left font-normal">Proposal</th>{cols.map((k) => <th key={k} className={cn('px-2 text-center font-normal', k === 'judgment' && 'border-l border-line')}>{CRITERION_LABEL[k]}</th>)}</tr>
        </thead>
        <tbody>
          {items.map((w, i) => {
            const ev = doc.evaluation[String(w.id)] ?? {};
            return (
              <tr key={w.id} className="border-t border-line">
                <td className="py-2 pr-2"><span className="tabular text-ink-3">{String.fromCharCode(65 + i)}.</span> <span className="font-medium text-ink">{w.title}</span>{w.kind === 'containment' ? <span className="ml-1 text-2xs text-ink-3">containment</span> : null}</td>
                {cols.map((k) => (
                  <td key={k} className={cn('px-2 py-1.5 text-center', k === 'judgment' && 'border-l border-line')}>
                    <span className="inline-flex overflow-hidden rounded-md border border-line" role="group" aria-label={`${CRITERION_LABEL[k]} of ${w.title}`}>
                      {(['good', 'fair', 'poor'] as const).map((m) => (
                        <button key={m} type="button" title={MARK_LABEL[m]} aria-label={MARK_LABEL[m]} aria-pressed={ev[k] === m} onClick={() => set(w.id, k, m)}
                          className={cn('h-6 w-6 text-sm leading-none transition-colors', ev[k] === m ? cn('bg-surface-3 font-semibold', MARK_INK[m]) : 'text-ink-3/60 hover:text-ink-2')}>
                          {MARK_SYMBOL[m]}
                        </button>
                      ))}
                    </span>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-1.5 text-2xs text-ink-3">○ good · △ fair · ✕ not viable. The A3 draws this matrix in step 5.</p>
    </div>
  );
}

export function CountermeasuresStep({ h, causes, work, doc, patch }: { h: TbpHeader; causes: Cause[]; work: WorkItem[]; doc: TbpData; patch: Patch }) {
  const toast = useToast();
  const refresh = useRefreshTbp(h.id);
  const { openAction } = useImprovementPanel();
  const verified = causes.filter((c) => c.status === 'verified');
  const roots = verified.filter((c) => c.isRoot);
  const items = work.filter((w) => w.kind === 'containment' || w.kind === 'countermeasure');
  const uncovered = roots.filter((r) => !items.some((w) => w.kind === 'countermeasure' && w.causeId === r.id));
  const plan = async (id: number, p: PlanPatch) => {
    try { await updatePlan(await getDb(), id, p); await refresh(); } catch (e) { toast.error('Not saved', errorMessage(e)); }
  };
  const causeText = (id: number | null) => causes.find((c) => c.id === id)?.text ?? null;
  const Table = ({ kind }: { kind: 'containment' | 'countermeasure' }) => {
    const list = items.filter((w) => w.kind === kind);
    if (!list.length) return <p className="py-3 text-xs text-ink-3">{kind === 'containment' ? 'No containment. Add one if customers or the next process must be protected while the permanent fix is made.' : 'No countermeasures yet.'}</p>;
    return (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-xs">
          <thead className="text-left text-2xs text-ink-3">
            <tr><th className="py-1.5 pr-2 font-normal">Countermeasure</th>{kind === 'countermeasure' ? <th className="px-2 font-normal">Root cause</th> : null}<th className="px-2 font-normal">Impact</th><th className="px-2 font-normal">Effort</th><th className="px-2 font-normal">Cost</th><th className="px-2 font-normal">Risk</th><th className="px-2 font-normal">Owner · due</th><th className="px-2 font-normal">Status</th><th /></tr>
          </thead>
          <tbody>
            {list.map((w) => (
              <tr key={w.id} className="border-t border-line align-top">
                <td className="py-2 pr-2"><span className="font-medium text-ink">{w.title}</span>{w.expectedResult ? <p className="text-2xs text-ink-3">Expected: {w.expectedResult}</p> : null}{w.verificationMethod ? <p className="text-2xs text-ink-3">Validation: {w.verificationMethod}</p> : null}</td>
                {kind === 'countermeasure' ? (
                  <td className="px-2 py-1.5">
                    <Select value={w.causeId ?? ''} onChange={(e) => void plan(w.id, { causeId: e.target.value ? Number(e.target.value) : null })} aria-label="Root cause addressed" className="max-w-52">
                      <option value="">None</option>
                      {verified.map((c) => <option key={c.id} value={c.id}>{c.isRoot ? '★ ' : ''}{c.text.slice(0, 50)}</option>)}
                      {w.causeId && !verified.some((c) => c.id === w.causeId) ? <option value={w.causeId}>{causeText(w.causeId)?.slice(0, 50)} (not verified)</option> : null}
                    </Select>
                  </td>
                ) : null}
                {(['impact', 'effort'] as const).map((k) => (
                  <td key={k} className="px-2 py-1.5">
                    <Select value={w[k] ?? ''} onChange={(e) => void plan(w.id, { [k]: e.target.value ? Number(e.target.value) : null })} aria-label={k} className="w-16">
                      <option value="">—</option>{SCORE.map((s) => <option key={s} value={s}>{s}</option>)}
                    </Select>
                  </td>
                ))}
                <td className="px-2 py-1.5"><TextInput type="number" min={0} defaultValue={w.cost ?? ''} onBlur={(e) => { const n = e.target.value === '' ? null : Number(e.target.value); if (n !== w.cost) void plan(w.id, { cost: n }); }} className="tabular w-24" aria-label="Cost" /></td>
                <td className="px-2 py-1.5">
                  <Select value={w.risk ?? ''} onChange={(e) => void plan(w.id, { risk: (e.target.value || null) as WorkItem['risk'] })} aria-label="Risk" className="w-24">
                    <option value="">—</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
                  </Select>
                </td>
                <td className="px-2 py-2 text-ink-2">{w.ownerName ?? '—'}<br /><span className="text-ink-3">{w.dueDate ? date(w.dueDate) : 'no date'}</span></td>
                <td className="px-2 py-2"><StatusBadge status={w.status} /></td>
                <td className="py-1.5 pl-2"><Button size="sm" variant="ghost" onClick={() => openAction(w.id)} aria-label={`Open ${w.code}`}><ExternalLink size={12} /></Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };
  return (
    <StepSection title={TBP_STEPS[4].title} question={TBP_STEPS[4].question}>
      {!roots.length ? <Note tone="warn">No verified root cause yet. Countermeasures can be planned, but they should address a cause verified in step 4.</Note> : null}
      {uncovered.length ? <Note tone="warn">Verified root causes without a countermeasure: {uncovered.map((c) => c.text).join('; ')}.</Note> : null}
      <Group title="Containment" description="Temporary protection while the permanent countermeasure is put in place. It is not a fix.">
        <Table kind="containment" />
      </Group>
      <Group title="Permanent countermeasures" description="Each removes a verified root cause. Expected result and validation method are edited in the action (open it).">
        <Table kind="countermeasure" />
      </Group>
      <Group>
        <AddWork investigationId={h.id} kinds={['countermeasure', 'containment']} step={5} causes={verified} label="New countermeasure" />
      </Group>
      {items.length ? (
        <Group title="Evaluate the proposals" description="Judge each proposal on safety, quality, productivity and cost before choosing it, as in the TBP guide.">
          <EvaluationMatrix items={items} doc={doc} patch={patch} />
        </Group>
      ) : null}
      {items.some((w) => w.impact && w.effort) ? (
        <Group title="Impact versus effort" description="Scores 1 (low) to 5 (high). Hover a dot to see the countermeasure.">
          <ImpactEffort items={items.filter((w) => w.impact && w.effort)} onOpen={openAction} />
        </Group>
      ) : null}
    </StepSection>
  );
}

export function ImpactEffort({ items, onOpen, size = 320 }: { items: WorkItem[]; onOpen?: (id: number) => void; size?: number }) {
  const pad = 34;
  const s = (v: number) => pad + ((v - 0.5) / 5) * (size - pad * 2);
  const quads = [
    { x: 0, y: 0, label: 'Major projects', tone: 'var(--surface-2)' }, { x: 1, y: 0, label: 'Quick wins', tone: 'var(--good-soft)' },
    { x: 0, y: 1, label: 'Thankless', tone: 'var(--surface-2)' }, { x: 1, y: 1, label: 'Fill-ins', tone: 'var(--surface-2)' },
  ];
  const mid = (size) / 2;
  const groups = new Map<string, WorkItem[]>();
  for (const w of items) { const k = `${w.effort}|${w.impact}`; groups.set(k, [...(groups.get(k) ?? []), w]); }
  return (
    <svg viewBox={`0 0 ${size + 220} ${size}`} className="h-auto w-full max-w-2xl" role="img" aria-label="Impact versus effort matrix">
      {quads.map((q) => (
        <g key={q.label}>
          <rect x={q.x ? mid : pad} y={q.y ? mid : pad} width={mid - pad} height={mid - pad} fill={q.tone} opacity={0.7} />
          <text x={(q.x ? mid : pad) + 6} y={(q.y ? mid : pad) + 14} fontSize={10} fill="var(--ink-3)">{q.label}</text>
        </g>
      ))}
      <text x={size / 2} y={size - 6} textAnchor="middle" fontSize={10.5} fill="var(--ink-2)">Effort → lower</text>
      <text x={10} y={size / 2} textAnchor="middle" fontSize={10.5} fill="var(--ink-2)" transform={`rotate(-90 10 ${size / 2})`}>Impact → higher</text>
      {[...groups.values()].flatMap((g) => g.map((w, i) => {
        // Low effort on the right, high impact at the top.
        const cx = s(6 - w.effort!) + (i - (g.length - 1) / 2) * 9;
        const cy = s(6 - w.impact!);
        return (
          <g key={w.id} onClick={onOpen ? () => onOpen(w.id) : undefined} className={onOpen ? 'cursor-pointer' : undefined}>
            <circle cx={cx} cy={cy} r={7} fill={w.kind === 'containment' ? 'var(--warn)' : 'var(--series-1)'} opacity={0.85} />
            <title>{w.title} · impact {w.impact}, effort {w.effort}</title>
          </g>
        );
      }))}
      <g transform={`translate(${size + 16}, ${pad})`}>
        {items.slice(0, 12).map((w, i) => (
          <text key={w.id} y={i * 16} fontSize={10.5} fill="var(--ink-2)">
            <tspan fill={w.kind === 'containment' ? 'var(--warn)' : 'var(--series-1)'}>●</tspan> {w.title.length > 30 ? `${w.title.slice(0, 29)}…` : w.title}
          </text>
        ))}
      </g>
    </svg>
  );
}

// Step 6 -----------------------------------------------------------------------------------------

export function ImplementStep({ h, work }: { h: TbpHeader; work: WorkItem[] }) {
  const { openAction } = useImprovementPanel();
  const [scale, setScale] = useState<GanttScale>('week');
  const today = todayISO();
  const late = work.filter((w) => isOpen(w) && w.dueDate && w.dueDate < today);
  const blocked = work.filter((w) => w.status === 'blocked');
  const done = work.filter((w) => w.status === 'completed').length;
  const progress = work.length ? Math.round(work.reduce((a, w) => a + (w.status === 'completed' ? 100 : w.progress), 0) / work.length) : 0;
  return (
    <StepSection title={TBP_STEPS[5].title} question={TBP_STEPS[5].question} aside={<Segmented label="Scale" value={scale} onChange={setScale} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />}>
      <div className="grid grid-cols-2 gap-(--gap) md:grid-cols-4">
        {[['Items', String(work.length)], ['Completed', `${done}`], ['Overall progress', `${progress}%`], ['Late or blocked', `${late.length} · ${blocked.length}`]].map(([l, v]) => (
          <div key={l} className="rounded-xl border border-line bg-surface px-4 py-3"><p className="text-2xs text-ink-3">{l}</p><p className={cn('tabular text-lg font-semibold', l === 'Late or blocked' && (late.length || blocked.length) ? 'text-bad' : 'text-ink')}>{v}</p></div>
        ))}
      </div>
      <Gantt
        scale={scale}
        onOpen={openAction}
        rows={work.map((w) => ({
          id: w.id, label: `${w.code} ${w.title}`, sub: ACTION_KIND_LABEL[w.kind], start: w.startDate ?? w.baselineStart, end: w.dueDate, baselineStart: w.baselineStart, baselineEnd: w.baselineDue,
          done: w.completionDate, progress: w.status === 'completed' ? 100 : w.progress, status: w.status, milestone: w.kind === 'milestone', deps: w.dependsOn,
        }))}
      />
      <p className="text-2xs text-ink-3">Bars: current plan, filled by progress; thin line below: baseline (the plan when the item was created); green tick: actual finish; dashed red line: today. Dependencies are set in each action.</p>
      <Group title="Planned versus actual">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-xs">
            <thead className="text-left text-2xs text-ink-3"><tr><th className="py-1.5 pr-2 font-normal">Item</th><th className="px-2 font-normal">Owner</th><th className="px-2 font-normal">Baseline</th><th className="px-2 font-normal">Plan</th><th className="px-2 font-normal">Finished</th><th className="px-2 text-right font-normal">Slip</th><th className="px-2 font-normal">Progress</th><th className="px-2 font-normal">Status</th></tr></thead>
            <tbody>
              {work.map((w) => {
                const d = slip(w);
                const overdue = isOpen(w) && w.dueDate && w.dueDate < today;
                return (
                  <tr key={w.id} className="cursor-pointer border-t border-line hover:bg-surface-2" onClick={() => openAction(w.id)}>
                    <td className="py-2 pr-2"><span className="font-mono text-ink-3">{w.code}</span> {w.title}<span className="ml-1 text-2xs text-ink-3">{ACTION_KIND_LABEL[w.kind]}</span></td>
                    <td className="px-2 text-ink-2">{w.ownerName ?? '—'}</td>
                    <td className="tabular px-2 text-ink-3">{w.baselineDue ? date(w.baselineDue) : '—'}</td>
                    <td className={cn('tabular px-2', overdue && 'font-medium text-bad')}>{w.dueDate ? date(w.dueDate) : '—'}{overdue ? ' · overdue' : ''}</td>
                    <td className="tabular px-2">{w.completionDate ? date(w.completionDate) : '—'}</td>
                    <td className={cn('tabular px-2 text-right', d && d > 0 ? 'text-bad' : 'text-ink-3')}>{d == null ? '—' : d > 0 ? `+${d} d` : d < 0 ? `${d} d` : '0'}</td>
                    <td className="px-2"><span className="block h-1.5 w-24 rounded-full bg-surface-3"><span className="block h-full rounded-full bg-series-1" style={{ width: `${w.status === 'completed' ? 100 : w.progress}%` }} /></span></td>
                    <td className="px-2"><StatusBadge status={w.status} /></td>
                  </tr>
                );
              })}
              {!work.length ? <tr><td colSpan={8} className="py-4 text-center text-ink-3">No countermeasures or activities yet.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </Group>
      <Group>
        <AddWork investigationId={h.id} kinds={['activity', 'milestone', 'countermeasure', 'containment']} step={6} label="New activity" />
      </Group>
      {work.some((w) => w.cost) ? <p className="text-2xs text-ink-3">Planned cost of countermeasures: {money(work.reduce((a, w) => a + (w.cost ?? 0), 0))}.</p> : null}
    </StepSection>
  );
}
