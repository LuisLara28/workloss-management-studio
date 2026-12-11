import { CircleHelp, Eye, FlaskConical, Plus, Ruler, Star, Trash2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { createCause, deleteCause, updateCause, type CauseInput, type TbpHeader } from '@/repositories/tbp.repo';
import { CAUSE_STATUS_LABEL, CAUSE_STATUSES, TBP_STEPS, verificationGap, type Cause, type CauseCategory, type CauseKind, type CauseStatus, type TbpData } from '@/services/tbp/model';
import { cn } from '@/utils/cn';
import { errorMessage } from '@/utils/errors';
import { todayISO } from '@/utils/dates';
import { useRefreshTbp } from './doc';
import { Group, Note, StepSection } from './ui';

export const STATUS_STYLE: Record<CauseStatus, string> = {
  suspected: 'bg-surface-3 text-ink-2',
  supported: 'bg-warn-soft text-warn-ink',
  verified: 'bg-good-soft text-good-ink',
  rejected: 'bg-surface-2 text-ink-3 line-through',
};
const STATUS_INK: Record<CauseStatus, string> = { suspected: 'var(--ink-3)', supported: 'var(--warn)', verified: 'var(--good)', rejected: 'var(--line-strong)' };
const KIND_ICON: Record<CauseKind, ReactNode> = {
  cause: null, observation: <Eye size={11} />, question: <CircleHelp size={11} />, measurement: <Ruler size={11} />, experiment: <FlaskConical size={11} />,
};
const KIND_LABEL: Record<CauseKind, string> = { cause: 'Potential cause', observation: 'Observation', question: 'Question', measurement: 'Measurement', experiment: 'Experiment' };

export function StatusChip({ status, root }: { status: CauseStatus; root?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs font-medium', STATUS_STYLE[status])}>
      {root ? <Star size={10} className="fill-current" /> : null}
      {root ? 'Root cause' : CAUSE_STATUS_LABEL[status]}
    </span>
  );
}

type View = 'board' | 'fishbone' | 'whys';

export function RootCauseStep({ h, doc, causes, categories }: { h: TbpHeader; doc: TbpData; causes: Cause[]; categories: CauseCategory[] }) {
  const [view, setView] = useState<View>('board');
  const [edit, setEdit] = useState<{ cause: Partial<Cause> & { investigationId: number } } | null>(null);
  const counts = useMemo(() => Object.fromEntries(CAUSE_STATUSES.map((s) => [s, causes.filter((c) => c.status === s).length])) as Record<CauseStatus, number>, [causes]);
  const roots = causes.filter((c) => c.isRoot).length;
  const problem = doc.clarify.statement || doc.breakdown.conclusion || h.title;
  const open = (c: Partial<Cause>) => setEdit({ cause: { investigationId: h.id, ...c } });
  return (
    <StepSection
      title={TBP_STEPS[3].title}
      question={TBP_STEPS[3].question}
      aside={<Segmented label="View" value={view} onChange={setView} options={[{ value: 'board', label: 'Categories' }, { value: 'fishbone', label: 'Ishikawa' }, { value: 'whys', label: '5 Whys' }]} />}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
        {CAUSE_STATUSES.map((s) => <span key={s} className="flex items-center gap-1.5"><StatusChip status={s} /> <span className="tabular">{counts[s]}</span></span>)}
        <span className="flex items-center gap-1.5"><StatusChip status="verified" root /> <span className="tabular">{roots}</span></span>
      </div>
      {h.legacy.rootCause && !causes.length ? <Note>Root cause recorded before the TBP steps: {h.legacy.rootCause}. Add it as a cause and verify it to use it here.</Note> : null}
      {view === 'board' ? <Board causes={causes} categories={categories} onOpen={open} h={h} /> : null}
      {view === 'fishbone' ? <Group><Fishbone problem={problem} causes={causes} categories={categories} onOpen={(c) => open(c)} /></Group> : null}
      {view === 'whys' ? <Whys causes={causes} categories={categories} onOpen={open} problem={problem} /> : null}
      <Note>A cause is verified only by a test, measurement or check that confirms it, recorded with its result and date. Being on the diagram, or being suggested, is not verification. Only verified causes can be marked as root causes.</Note>
      {edit ? <CauseEditor key={edit.cause.id ?? 'new'} initial={edit.cause} causes={causes} categories={categories} onClose={() => setEdit(null)} investigationId={h.id} /> : null}
    </StepSection>
  );
}

function Board({ causes, categories, onOpen, h }: { causes: Cause[]; categories: CauseCategory[]; onOpen: (c: Partial<Cause>) => void; h: TbpHeader }) {
  const toast = useToast();
  const refresh = useRefreshTbp(h.id);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [showQ, setShowQ] = useState<string | null>(null);
  const known = new Set(categories.map((c) => c.key));
  const cols = [...categories, ...(causes.some((c) => !c.category || !known.has(c.category)) ? [{ key: '__other', label: 'Other', questions: [] }] : [])];
  const add = async (category: string, text: string, kind: CauseKind = 'cause') => {
    if (!text.trim()) return;
    try {
      await createCause(await getDb(), h.id, { category: category === '__other' ? null : category, text, kind });
      setDrafts((d) => ({ ...d, [category]: '' }));
      await refresh();
    } catch (e) { toast.error('Not added', errorMessage(e)); }
  };
  return (
    <div className="grid gap-(--gap) md:grid-cols-2 2xl:grid-cols-3">
      {cols.map((cat) => {
        const list = causes.filter((c) => c.parentId === null && (cat.key === '__other' ? !c.category || !known.has(c.category) : c.category === cat.key));
        return (
          <Group key={cat.key} title={cat.label} actions={cat.questions.length ? <Button size="sm" variant="ghost" onClick={() => setShowQ(showQ === cat.key ? null : cat.key)}>{showQ === cat.key ? 'Hide questions' : 'Questions to ask'}</Button> : undefined}>
            {showQ === cat.key ? (
              <ul className="mb-3 space-y-1">
                {cat.questions.map((q) => (
                  <li key={q} className="flex items-start justify-between gap-2 rounded-md bg-surface-2 px-2 py-1.5 text-xs text-ink-2">
                    <span>{q}</span>
                    <button type="button" className="shrink-0 text-2xs text-primary hover:underline" onClick={() => void add(cat.key, q, 'question')}>Add</button>
                  </li>
                ))}
              </ul>
            ) : null}
            <ul className="space-y-1">
              {list.map((c) => {
                const kids = causes.filter((k) => k.parentId === c.id).length;
                return (
                  <li key={c.id}>
                    <button type="button" onClick={() => onOpen(c)} className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-2">
                      <span className="mt-0.5 text-ink-3">{KIND_ICON[c.kind]}</span>
                      <span className={cn('min-w-0 flex-1', c.status === 'rejected' && 'text-ink-3 line-through')}>{c.text}</span>
                      {kids ? <span className="shrink-0 text-2xs text-ink-3">{kids} why</span> : null}
                      <StatusChip status={c.status} root={c.isRoot} />
                    </button>
                  </li>
                );
              })}
              {!list.length ? <li className="px-2 py-1 text-2xs text-ink-3">No entries yet.</li> : null}
            </ul>
            <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); void add(cat.key, drafts[cat.key] ?? ''); }}>
              <span className="min-w-0 flex-1"><TextInput value={drafts[cat.key] ?? ''} onChange={(e) => setDrafts((d) => ({ ...d, [cat.key]: e.target.value }))} placeholder="Add a potential cause" aria-label={`Add a cause to ${cat.label}`} /></span>
              <Button type="submit" size="sm" aria-label="Add"><Plus size={13} /></Button>
            </form>
          </Group>
        );
      })}
    </div>
  );
}

/** Ishikawa diagram: problem at the head on the right, one bone per category alternating above and below the spine. */
export function Fishbone({ problem, causes, categories, onOpen, width = 1000, compact = false }: { problem: string; causes: Cause[]; categories: CauseCategory[]; onOpen?: (c: Cause) => void; width?: number; compact?: boolean }) {
  const H = compact ? 300 : 420;
  const spineY = H / 2;
  const headW = 190;
  const spineEnd = width - headW - 10;
  const n = categories.length;
  const slots = Math.ceil(n / 2);
  // Cause labels sit left of their bone, so the first bone leaves room for them.
  const left = compact ? 150 : 210;
  const gap = (spineEnd - left) / Math.max(1, slots);
  const top = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
  return (
    <svg viewBox={`0 0 ${width} ${H}`} className="h-auto w-full" role="img" aria-label="Ishikawa diagram">
      <line x1={30} y1={spineY} x2={spineEnd} y2={spineY} stroke="var(--ink-2)" strokeWidth={2.5} />
      <path d={`M ${spineEnd} ${spineY - 8} L ${spineEnd + 12} ${spineY} L ${spineEnd} ${spineY + 8} Z`} fill="var(--ink-2)" />
      <rect x={spineEnd + 16} y={spineY - 44} width={headW - 20} height={88} rx={8} fill="var(--surface-2)" stroke="var(--line-strong)" />
      <foreignObject x={spineEnd + 24} y={spineY - 40} width={headW - 36} height={80}>
        <div className="flex h-full items-center text-[12px] leading-snug font-medium text-ink">{top(problem, 120)}</div>
      </foreignObject>
      {categories.map((cat, i) => {
        const above = i % 2 === 0;
        const slot = Math.floor(i / 2);
        const bx = left + slot * gap + gap * 0.62;
        const tipY = above ? 34 : H - 34;
        const tipX = bx - (spineY - 34) * 0.45;
        const list = causes.filter((c) => c.parentId === null && c.category === cat.key && c.kind !== 'question').slice(0, compact ? 3 : 5);
        return (
          <g key={cat.key}>
            <line x1={tipX} y1={tipY} x2={bx} y2={spineY} stroke="var(--ink-3)" strokeWidth={1.5} />
            <text x={tipX} y={above ? tipY - 10 : tipY + 18} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--ink)">{cat.label}</text>
            {list.map((c, j) => {
              const t = (j + 1) / (list.length + 1);
              const px = tipX + (bx - tipX) * t;
              const py = tipY + (spineY - tipY) * t;
              return (
                <g key={c.id} onClick={onOpen ? () => onOpen(c) : undefined} className={onOpen ? 'cursor-pointer' : undefined}>
                  <line x1={px} y1={py} x2={px - 14} y2={py} stroke={STATUS_INK[c.status]} strokeWidth={1.2} />
                  <circle cx={px} cy={py} r={c.isRoot ? 4.5 : 3} fill={STATUS_INK[c.status]} />
                  <text x={px - 18} y={py + 3.5} textAnchor="end" fontSize={10.5} fill={c.status === 'rejected' ? 'var(--ink-3)' : 'var(--ink-2)'} textDecoration={c.status === 'rejected' ? 'line-through' : undefined}>
                    {c.isRoot ? '★ ' : ''}{top(c.text, compact ? 26 : 34)}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

function Whys({ causes, categories, onOpen, problem }: { causes: Cause[]; categories: CauseCategory[]; onOpen: (c: Partial<Cause>) => void; problem: string }) {
  const label = (k: string | null) => categories.find((c) => c.key === k)?.label ?? 'Other';
  const tops = causes.filter((c) => c.parentId === null && c.kind !== 'question');
  const Node = ({ c, depth }: { c: Cause; depth: number }) => {
    const kids = causes.filter((k) => k.parentId === c.id);
    return (
      <li>
        <div className="flex items-start gap-2 py-1">
          <span className="mt-1 w-14 shrink-0 text-2xs font-medium text-ink-3">Why {depth}</span>
          <button type="button" onClick={() => onOpen(c)} className="flex min-w-0 flex-1 items-start gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-surface-2">
            <span className={cn('min-w-0 flex-1', c.status === 'rejected' && 'text-ink-3 line-through')}>{c.text}</span>
            <StatusChip status={c.status} root={c.isRoot} />
          </button>
          <Button size="sm" variant="ghost" onClick={() => onOpen({ parentId: c.id, category: c.category, kind: 'cause', status: 'suspected' })}>Why?</Button>
        </div>
        {kids.length ? <ul className="ml-6 border-l border-line pl-3">{kids.map((k) => <Node key={k.id} c={k} depth={depth + 1} />)}</ul> : null}
      </li>
    );
  };
  return (
    <Group>
      <p className="mb-3 rounded-md bg-surface-2 px-3 py-2 text-xs text-ink">{problem}</p>
      {tops.length ? (
        <ul className="space-y-3">
          {tops.map((c) => (
            <li key={c.id} className="rounded-lg border border-line p-2">
              <p className="mb-1 px-2 text-2xs text-ink-3">{label(c.category)}</p>
              <ul><Node c={c} depth={1} /></ul>
            </li>
          ))}
        </ul>
      ) : <p className="py-6 text-center text-xs text-ink-3">Add causes in Categories first; each can be followed with "Why?" until the answer is something the team can act on.</p>}
    </Group>
  );
}

function CauseEditor({ initial, causes, categories, onClose, investigationId }: { initial: Partial<Cause>; causes: Cause[]; categories: CauseCategory[]; onClose: () => void; investigationId: number }) {
  const toast = useToast();
  const refresh = useRefreshTbp(investigationId);
  const [v, setV] = useState<CauseInput & { text: string }>({
    parentId: initial.parentId ?? null, category: initial.category ?? categories[0]?.key ?? null, kind: initial.kind ?? 'cause', text: initial.text ?? '',
    status: initial.status ?? 'suspected', hypothesis: initial.hypothesis ?? '', testMethod: initial.testMethod ?? '', testResult: initial.testResult ?? '',
    evidence: initial.evidence ?? '', owner: initial.owner ?? '', verifiedDate: initial.verifiedDate ?? null, isRoot: initial.isRoot ?? false,
  });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const gap = verificationGap({ testResult: v.testResult ?? null, verifiedDate: v.verifiedDate ?? null });
  const parent = v.parentId ? causes.find((c) => c.id === v.parentId) : null;
  const save = async () => {
    setBusy(true);
    try {
      const db = await getDb();
      const input = { ...v, isRoot: v.status === 'verified' && v.isRoot };
      if (initial.id) await updateCause(db, initial.id, input);
      else await createCause(db, investigationId, input);
      await refresh();
      onClose();
    } catch (e) { toast.error('Not saved', errorMessage(e)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!initial.id) return;
    try { await deleteCause(await getDb(), initial.id); await refresh(); onClose(); } catch (e) { toast.error('Not removed', errorMessage(e)); }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={initial.id ? 'Cause' : parent ? `Why: ${parent.text.slice(0, 60)}` : 'New cause'}
      className="w-[680px]!"
      footer={
        <>
          {initial.id ? <Button variant="ghost" onClick={() => void remove()} aria-label="Remove cause"><Trash2 size={13} /> Remove</Button> : null}
          <span className="flex-1" />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || !v.text.trim()} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
        </>
      }
    >
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Text" className="md:col-span-3"><TextArea value={v.text} onChange={(e) => set({ text: e.target.value })} rows={2} autoFocus /></Field>
        <Field label="Category">
          <Select value={v.category ?? ''} onChange={(e) => set({ category: e.target.value || null })}>
            {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            <option value="">Other</option>
          </Select>
        </Field>
        <Field label="Type">
          <Select value={v.kind} onChange={(e) => set({ kind: e.target.value as CauseKind })}>
            {(Object.keys(KIND_LABEL) as CauseKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </Select>
        </Field>
        <Field label="Status">
          <Select value={v.status} onChange={(e) => set({ status: e.target.value as CauseStatus })}>
            {CAUSE_STATUSES.map((s) => <option key={s} value={s} disabled={s === 'verified' && Boolean(gap)}>{CAUSE_STATUS_LABEL[s]}{s === 'verified' && gap ? ' (needs a result and date)' : ''}</option>)}
          </Select>
        </Field>
        <Field label="Hypothesis" className="md:col-span-3"><TextArea value={v.hypothesis ?? ''} onChange={(e) => set({ hypothesis: e.target.value })} rows={2} placeholder="If this is the cause, then we should see…" /></Field>
        <Field label="Test or check" className="md:col-span-3"><TextArea value={v.testMethod ?? ''} onChange={(e) => set({ testMethod: e.target.value })} rows={2} placeholder="Go-and-see, measurement, trial, comparison of good and bad parts" /></Field>
        <Field label="Result" className="md:col-span-3"><TextArea value={v.testResult ?? ''} onChange={(e) => set({ testResult: e.target.value })} rows={2} placeholder="What the test showed" /></Field>
        <Field label="Evidence" className="md:col-span-2"><TextInput value={v.evidence ?? ''} onChange={(e) => set({ evidence: e.target.value })} placeholder="Photo, file, data, report reference" /></Field>
        <Field label="Responsible"><TextInput value={v.owner ?? ''} onChange={(e) => set({ owner: e.target.value })} /></Field>
        <Field label="Verified on"><TextInput type="date" value={v.verifiedDate ?? ''} max={todayISO()} onChange={(e) => set({ verifiedDate: e.target.value || null })} /></Field>
        <Field label="Why of">
          <Select value={v.parentId ?? ''} onChange={(e) => set({ parentId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">The problem (first why)</option>
            {causes.filter((c) => c.id !== initial.id).map((c) => <option key={c.id} value={c.id}>{c.text.slice(0, 70)}</option>)}
          </Select>
        </Field>
        <label className={cn('flex items-center gap-2 self-end pb-2 text-xs', v.status !== 'verified' && 'text-ink-3')}>
          <input type="checkbox" checked={v.isRoot && v.status === 'verified'} disabled={v.status !== 'verified'} onChange={(e) => set({ isRoot: e.target.checked })} />
          Root cause
        </label>
      </div>
      {v.status === 'verified' && gap ? <p className="mt-2 text-xs text-warn-ink">{gap}</p> : null}
    </Dialog>
  );
}
