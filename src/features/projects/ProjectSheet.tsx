import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Save, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Sheet } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs } from '@/components/ui/tabs';
import { getDb } from '@/database/client';
import { useRecordForm } from '@/hooks/use-record-form';
import { DueDate, StatusBadge } from '@/features/improvement/badges';
import { Attachments, Comments, History } from '@/features/improvement/Discussion';
import { useImprovementLookups, useImprovementPanel, useRefreshImprovement } from '@/features/improvement/improvement-panel';
import { useToast } from '@/features/notifications/toast';
import { createAction, listActions } from '@/repositories/actions.repo';
import {
  addMilestone,
  deleteMilestone,
  deleteProject,
  deleteSavingsEntry,
  getProject,
  linkInvestigation,
  listMilestones,
  listProjectInvestigations,
  listSavingsEntries,
  saveSavingsEntry,
  unlinkInvestigation,
  updateMilestone,
  updateProject,
} from '@/repositories/projects.repo';
import { savingsTotals } from '@/services/calc/engine';
import { removeFiles } from '@/services/attachments';
import { cn } from '@/utils/cn';
import { monthOf, todayISO } from '@/utils/dates';
import { date, money, num } from '@/utils/format';
import { METHOD_PHASES, PROJECT_STATUSES, PROJECT_STATUS_LABEL, type ProjectEdit } from '@/validators/improvement.schema';
import { errorMessage } from '@/utils/errors';

type Tab = 'details' | 'plan' | 'links' | 'savings' | 'discussion' | 'history';
const msg = errorMessage;

export function ProjectSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const rec = useQuery({ queryKey: ['project', id], enabled: id !== null, queryFn: async () => getProject(await getDb(), id!) });
  const qc = useQueryClient();
  const { form, dirty, patch, discard } = useRecordForm<ProjectEdit>(id, rec.data);
  const [tab, setTab] = useState<Tab>('details');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const refresh = useRefreshImprovement();
  const toast = useToast();

  useEffect(() => {
    setTab('details');
  }, [id]);

  const save = async () => {
    if (!form || id === null) return;
    setSaving(true);
    try {
      const saved = await updateProject(await getDb(), id, form);
      qc.setQueryData(['project', id], saved);
      discard();
      await refresh();
      toast.success(`${saved.code} saved`);
    } catch (e) {
      toast.error('Project not saved', msg(e));
    } finally {
      setSaving(false);
    }
  };

  const r = rec.data;
  return (
    <Sheet
      open={id !== null}
      onClose={onClose}
      width={860}
      label={r ? `${r.code} ${r.name}` : 'Project'}
      panelId="project"
      copy={r ? r.name : null}
      title={
        r ? (
          <span className="flex items-center gap-2">
            <span className="font-mono text-ink-3">{r.code}</span> {r.name}
          </span>
        ) : (
          'Project'
        )
      }
      subtitle={
        form ? (
          <span className="flex items-center gap-2">
            <Badge>{PROJECT_STATUS_LABEL[form.status]}</Badge> {form.methodology.toUpperCase()}
            {form.phase ? `, ${form.phase} phase` : ''}, {form.progress} % done
            {dirty ? <span className="text-warn-ink">Unsaved changes</span> : null}
          </span>
        ) : undefined
      }
      actions={
        r ? (
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="ghost" aria-label="Delete project" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={13} />
            </Button>
            <Button size="sm" variant="primary" disabled={!dirty || saving} onClick={() => void save()}>
              <Save size={12} /> {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        ) : null
      }
    >
      {rec.isError || (rec.isSuccess && !rec.data) ? (
        <p className="p-5 text-sm text-ink-3">{rec.isError ? `This project could not be loaded: ${msg(rec.error)}` : 'This project no longer exists. It may have been deleted.'}</p>
      ) : !form || !r ? (
        <div className="space-y-3 p-5">
          <Skeleton className="h-8" />
          <Skeleton className="h-64" />
        </div>
      ) : (
        <div className="px-5 pb-6">
          <Tabs
            value={tab}
            onChange={setTab}
            className="sticky top-0 z-10 -mx-5 mb-4 bg-surface px-5"
            items={[
              { value: 'details', label: 'Details' },
              { value: 'plan', label: 'Phases and milestones' },
              { value: 'links', label: 'Actions and investigations' },
              { value: 'savings', label: 'Savings' },
              { value: 'discussion', label: 'Comments and files' },
              { value: 'history', label: 'History' },
            ]}
          />
          {tab === 'details' ? <ProjectForm form={form} patch={patch} /> : null}
          {tab === 'plan' ? <PhasesAndMilestones id={r.id} form={form} patch={patch} /> : null}
          {tab === 'links' ? <Links id={r.id} /> : null}
          {tab === 'savings' ? <Savings id={r.id} /> : null}
          {tab === 'discussion' ? (
            <div className="space-y-6">
              <section>
                <h3 className="mb-2 text-xs font-medium">Attachments</h3>
                <Attachments type="project" id={r.id} />
              </section>
              <section>
                <h3 className="mb-2 text-xs font-medium">Comments</h3>
                <Comments type="project" id={r.id} />
              </section>
            </div>
          ) : null}
          {tab === 'history' ? <History type="project" id={r.id} /> : null}
        </div>
      )}
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${r?.code ?? ''}?`}
        description="The project, its milestones, savings entries, comments and files are deleted. Its actions stay in the Action Tracker without a link."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep project
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (id === null) return;
                try {
                  await removeFiles(await deleteProject(await getDb(), id));
                  setConfirmDelete(false);
                  onClose();
                  await refresh();
                  toast.success('Project deleted');
                } catch (e) {
                  toast.error('Not deleted', msg(e));
                }
              }}
            >
              Delete project
            </Button>
          </>
        }
      />
    </Sheet>
  );
}

export function ProjectForm({ form, patch, compact }: { form: ProjectEdit; patch: (p: Partial<ProjectEdit>) => void; compact?: boolean }) {
  const lk = useImprovementLookups();
  const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v));
  const text = (k: keyof ProjectEdit, label: string) => (
    <Field label={label} className="col-span-2">
      <TextArea value={(form[k] as string | null) ?? ''} onChange={(e) => patch({ [k]: e.target.value || null } as Partial<ProjectEdit>)} />
    </Field>
  );
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
      <Field label="Project name" className="col-span-2">
        <TextInput value={form.name} onChange={(e) => patch({ name: e.target.value })} autoFocus={compact} />
      </Field>
      {!compact ? text('description', 'Description') : null}
      {text('objective', 'Objective')}
      <Field label="Owner">
        <TextInput list="prj-owners" value={form.ownerName ?? ''} onChange={(e) => patch({ ownerName: e.target.value || null })} />
        <datalist id="prj-owners">
          {(lk.owners ?? []).map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      </Field>
      <Field label="Sponsor">
        <TextInput value={form.sponsor ?? ''} onChange={(e) => patch({ sponsor: e.target.value || null })} />
      </Field>
      <Field label="Team (comma separated)">
        <TextInput value={form.team.join(', ')} onChange={(e) => patch({ team: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
      </Field>
      <Field label="Department">
        <TextInput list="prj-departments" value={form.departmentName ?? ''} onChange={(e) => patch({ departmentName: e.target.value || null })} />
        <datalist id="prj-departments">
          {(lk.departments ?? []).map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      </Field>
      <Field label="Status">
        <Select value={form.status} onChange={(e) => patch({ status: e.target.value as ProjectEdit['status'] })}>
          {PROJECT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {PROJECT_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Priority">
        <Select value={form.priority} onChange={(e) => patch({ priority: e.target.value })}>
          {(lk.priorities ?? []).map((p) => (
            <option key={p.code} value={p.code}>
              {p.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Methodology">
        <Select value={form.methodology} onChange={(e) => patch({ methodology: e.target.value as ProjectEdit['methodology'], phase: METHOD_PHASES[e.target.value as ProjectEdit['methodology']][0] })}>
          <option value="pdca">PDCA</option>
          <option value="dmaic">DMAIC</option>
          <option value="other">Other</option>
        </Select>
      </Field>
      <Field label={`Progress ${form.progress} %`}>
        <input type="range" min={0} max={100} step={5} value={form.progress} onChange={(e) => patch({ progress: Number(e.target.value) })} className="mt-2 w-full accent-[var(--ink)]" />
      </Field>
      <Field label="Start date">
        <TextInput type="date" value={form.startDate ?? ''} onChange={(e) => patch({ startDate: e.target.value || null })} />
      </Field>
      <Field label="Target date">
        <TextInput type="date" value={form.targetDate ?? ''} onChange={(e) => patch({ targetDate: e.target.value || null })} />
      </Field>
      <div className="col-span-2 grid grid-cols-4 gap-3">
        <Field label="Baseline">
          <TextInput inputMode="decimal" value={form.baselineValue ?? ''} onChange={(e) => patch({ baselineValue: numOrNull(e.target.value) })} />
        </Field>
        <Field label="Target">
          <TextInput inputMode="decimal" value={form.targetValue ?? ''} onChange={(e) => patch({ targetValue: numOrNull(e.target.value) })} />
        </Field>
        <Field label="Actual result">
          <TextInput inputMode="decimal" value={form.actualValue ?? ''} onChange={(e) => patch({ actualValue: numOrNull(e.target.value) })} />
        </Field>
        <Field label="Unit">
          <TextInput value={form.metricUnit ?? ''} onChange={(e) => patch({ metricUnit: e.target.value || null })} placeholder="rate, USD / month" />
        </Field>
      </div>
      {!compact ? text('risks', 'Risks') : null}
      {!compact ? text('lessonsLearned', 'Lessons learned') : null}
    </div>
  );
}

function PhasesAndMilestones({ id, form, patch }: { id: number; form: ProjectEdit; patch: (p: Partial<ProjectEdit>) => void }) {
  const ms = useQuery({ queryKey: ['milestones', id], queryFn: async () => listMilestones(await getDb(), id) });
  const refresh = useRefreshImprovement();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const phases = METHOD_PHASES[form.methodology];
  const current = phases.findIndex((p) => p === form.phase);
  const today = todayISO();
  const reload = async () => {
    await refresh();
    await ms.refetch();
  };
  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-1 text-xs font-medium">{form.methodology === 'other' ? 'Phases' : form.methodology.toUpperCase()} phase</h3>
        <p className="mb-3 text-2xs text-ink-3">Click a phase to set where the project is. Save to keep the change.</p>
        <ol className="flex gap-1.5">
          {phases.map((p, i) => (
            <li key={p} className="flex-1">
              <button
                type="button"
                onClick={() => patch({ phase: p })}
                className={cn(
                  'flex h-10 w-full items-center justify-center gap-1.5 rounded-md border text-xs transition-colors',
                  i === current ? 'border-ink bg-ink font-medium text-surface' : i < current ? 'border-line bg-surface-3 text-ink-2' : 'border-line text-ink-3 hover:border-line-strong',
                )}
              >
                {i < current ? <Check size={12} /> : <span className="tabular">{i + 1}</span>} {p}
              </button>
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h3 className="mb-2 text-xs font-medium">
          Milestones <span className="text-ink-3 tabular">{(ms.data ?? []).filter((m) => m.status === 'done').length}/{ms.data?.length ?? 0}</span>
        </h3>
        <ul className="mb-2 divide-y divide-line rounded-lg border border-line">
          {(ms.data ?? []).map((m) => (
            <li key={m.id} className="grid grid-cols-[1fr_8rem_8rem_auto] items-center gap-2 px-3 py-1.5 text-xs">
              <span className={cn(m.status === 'done' && 'text-ink-3 line-through')}>{m.title}</span>
              <DueDate due={m.dueDate} overdue={Boolean(m.dueDate && m.dueDate < today && (m.status === 'pending' || m.status === 'in_progress'))} compact />
              <Select
                value={m.status}
                aria-label={`Status of ${m.title}`}
                className="h-7"
                onChange={async (e) => {
                  try {
                    await updateMilestone(await getDb(), m.id, { ...m, status: e.target.value as typeof m.status });
                    await reload();
                  } catch (err) {
                    toast.error('Milestone not saved', msg(err));
                  }
                }}
              >
                <option value="pending">Pending</option>
                <option value="in_progress">In progress</option>
                <option value="done">Done</option>
                <option value="missed">Missed</option>
              </Select>
              <button
                type="button"
                aria-label={`Delete ${m.title}`}
                className="text-ink-3 hover:text-ink"
                onClick={async () => {
                  await deleteMilestone(await getDb(), m.id);
                  await reload();
                }}
              >
                <X size={12} />
              </button>
            </li>
          ))}
          {ms.data?.length === 0 ? <li className="px-3 py-3 text-center text-xs text-ink-3">No milestones yet.</li> : null}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await addMilestone(await getDb(), id, { title, dueDate: due || null, status: 'pending', completedDate: null });
              setTitle('');
              setDue('');
              await reload();
            } catch (err) {
              toast.error('Milestone not added', msg(err));
            }
          }}
        >
          <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New milestone" aria-label="Milestone title" />
          <TextInput type="date" value={due} onChange={(e) => setDue(e.target.value)} className="w-40" aria-label="Milestone due date" />
          <Button type="submit" size="sm" className="h-8" disabled={title.trim().length < 2}>
            <Plus size={12} /> Add
          </Button>
        </form>
      </section>
    </div>
  );
}

function Links({ id }: { id: number }) {
  const actions = useQuery({ queryKey: ['actions', { projectId: id }], queryFn: async () => listActions(await getDb(), { projectId: id }) });
  const invs = useQuery({ queryKey: ['project-investigations', id], queryFn: async () => listProjectInvestigations(await getDb(), id) });
  const panel = useImprovementPanel();
  const refresh = useRefreshImprovement();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-2 text-xs font-medium">Actions</h3>
        <ul className="mb-2 divide-y divide-line rounded-lg border border-line">
          {(actions.data ?? []).map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => panel.openAction(a.id)} className="grid w-full grid-cols-[5.5rem_1fr_7rem_6rem_7rem] items-center gap-3 px-3 py-2 text-left text-xs hover:bg-surface-2">
                <span className="font-mono text-ink-3">{a.code}</span>
                <span className="truncate">{a.title}</span>
                <span className="truncate text-ink-3">{a.owner ?? 'No owner'}</span>
                <DueDate due={a.dueDate} overdue={a.overdue} compact />
                <span className="flex justify-end">
                  <StatusBadge status={a.status} />
                </span>
              </button>
            </li>
          ))}
          {actions.data?.length === 0 ? <li className="px-3 py-3 text-center text-xs text-ink-3">No actions linked.</li> : null}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const c = await createAction(await getDb(), { title, projectId: id, status: 'pending' });
              setTitle('');
              await refresh();
              await actions.refetch();
              toast.success(`${c.code} added`);
            } catch (err) {
              toast.error('Action not added', msg(err));
            }
          }}
        >
          <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New action for this project" aria-label="Action title" />
          <Button type="submit" size="sm" className="h-8" disabled={title.trim().length < 3}>
            <Plus size={12} /> Add action
          </Button>
        </form>
      </section>
      <section>
        <h3 className="mb-2 text-xs font-medium">Investigations</h3>
        <ul className="mb-2 divide-y divide-line rounded-lg border border-line">
          {(invs.data ?? []).map((i) => (
            <li key={i.id} className="flex items-center gap-3 px-3 py-2 text-xs">
              <button type="button" className="font-mono text-ink-3 hover:underline" onClick={() => panel.openInvestigation(i.id)}>
                {i.code}
              </button>
              <span className="min-w-0 flex-1 truncate">{i.title}</span>
              <span className="tabular">{money(i.impact)}</span>
              <button
                type="button"
                aria-label={`Unlink ${i.code}`}
                className="text-ink-3 hover:text-ink"
                onClick={async () => {
                  await unlinkInvestigation(await getDb(), id, i.id);
                  await invs.refetch();
                  await refresh();
                }}
              >
                <X size={12} />
              </button>
            </li>
          ))}
          {invs.data?.length === 0 ? <li className="px-3 py-3 text-center text-xs text-ink-3">No investigations linked.</li> : null}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await linkInvestigation(await getDb(), id, code);
              setCode('');
              await invs.refetch();
              await refresh();
            } catch (err) {
              toast.error('Investigation not linked', msg(err));
            }
          }}
        >
          <TextInput value={code} onChange={(e) => setCode(e.target.value)} placeholder="Investigation ID, e.g. INV-0003" aria-label="Investigation ID" />
          <Button type="submit" size="sm" className="h-8" disabled={!code.trim()}>
            <Plus size={12} /> Link
          </Button>
        </form>
      </section>
    </div>
  );
}

function Savings({ id }: { id: number }) {
  const entries = useQuery({ queryKey: ['savings', id], queryFn: async () => listSavingsEntries(await getDb(), id) });
  const refresh = useRefreshImprovement();
  const toast = useToast();
  const [form, setForm] = useState({ period: monthOf(todayISO()), kind: 'estimated' as 'estimated' | 'verified', amount: '', basis: '', verifiedBy: '', verifiedDate: '' });
  const list = entries.data ?? [];
  const totals = savingsTotals(list);
  const months = [...new Set(list.map((e) => e.period))].sort();
  const byKey = new Map(list.map((e) => [`${e.period}|${e.kind}`, e]));
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-4 gap-3">
        {[
          ['Verified', totals.verified],
          ['Estimated, open months', totals.estimatedOpen],
          ['Counted total', totals.combined],
          ['All estimates (reference)', totals.estimatedGross],
        ].map(([l, v]) => (
          <div key={String(l)} className="rounded-lg border border-line p-3">
            <p className="text-2xs text-ink-3">{l}</p>
            <p className="text-base font-semibold tabular">{money(Number(v))}</p>
          </div>
        ))}
      </div>
      <p className="text-2xs text-ink-3">
        Once a month has verified savings, its estimate stops counting. Each project can hold one estimated and one verified amount per month.
      </p>
      <table className="w-full text-xs">
        <thead className="text-2xs text-ink-3">
          <tr>
            <th className="pb-1 text-left font-medium">Month</th>
            <th className="pb-1 text-right font-medium">Estimated</th>
            <th className="pb-1 text-right font-medium">Verified</th>
            <th className="pb-1 text-left font-medium pl-4">Basis and verification</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => {
            const est = byKey.get(`${m}|estimated`);
            const ver = byKey.get(`${m}|verified`);
            const remove = (e: typeof est) =>
              e ? (
                <button
                  type="button"
                  aria-label={`Remove ${e.kind} savings for ${m}`}
                  title={`Remove ${e.kind} amount`}
                  className="rounded p-0.5 text-ink-3 hover:bg-surface-3 hover:text-ink"
                  onClick={async () => {
                    await deleteSavingsEntry(await getDb(), e.id);
                    await entries.refetch();
                    await refresh();
                  }}
                >
                  <X size={11} />
                </button>
              ) : null;
            return (
              <tr key={m} className="border-t border-line">
                <td className="py-1.5">{date(`${m}-01`, 'MMM yyyy')}</td>
                <td className="text-right tabular">
                  <span className="inline-flex items-center gap-1">
                    <span className={cn(ver && est && 'text-ink-3 line-through')}>{est ? money(est.amount) : '—'}</span>
                    {remove(est)}
                  </span>
                </td>
                <td className="text-right font-medium tabular">
                  <span className="inline-flex items-center gap-1">
                    {ver ? money(ver.amount) : '—'}
                    {remove(ver)}
                  </span>
                </td>
                <td className="pl-4 text-2xs text-ink-3">
                  {ver ? `Verified by ${ver.verifiedBy ?? '—'} on ${date(ver.verifiedDate)}. ` : ''}
                  {(ver ?? est)?.basis ?? ''}
                </td>
              </tr>
            );
          })}
          {months.length === 0 ? (
            <tr>
              <td colSpan={4} className="py-4 text-center text-ink-3">
                No savings recorded yet.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
      <form
        className="grid grid-cols-[8.5rem_8rem_8rem_1fr] gap-2 rounded-lg border border-line p-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await saveSavingsEntry(await getDb(), id, {
              period: form.period,
              kind: form.kind,
              amount: Number(form.amount),
              basis: form.basis.trim() || null,
              verifiedBy: form.verifiedBy.trim() || null,
              verifiedDate: form.verifiedDate || null,
            });
            setForm({ ...form, amount: '', basis: '' });
            await entries.refetch();
            await refresh();
            toast.success('Savings saved');
          } catch (err) {
            toast.error('Savings not saved', msg(err));
          }
        }}
      >
        <Field label="Month">
          <TextInput type="month" value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value })} />
        </Field>
        <Field label="Kind">
          <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as 'estimated' | 'verified' })}>
            <option value="estimated">Estimated</option>
            <option value="verified">Verified</option>
          </Select>
        </Field>
        <Field label="Amount ($)">
          <TextInput inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        </Field>
        <Field label="Basis">
          <TextInput value={form.basis} onChange={(e) => setForm({ ...form, basis: e.target.value })} placeholder="How the amount was calculated" />
        </Field>
        {form.kind === 'verified' ? (
          <>
            <Field label="Verified by" className="col-span-2">
              <TextInput value={form.verifiedBy} onChange={(e) => setForm({ ...form, verifiedBy: e.target.value })} />
            </Field>
            <Field label="Verification date">
              <TextInput type="date" value={form.verifiedDate} onChange={(e) => setForm({ ...form, verifiedDate: e.target.value })} />
            </Field>
          </>
        ) : null}
        <div className={cn('flex items-end justify-end', form.kind === 'verified' ? '' : 'col-span-4')}>
          <Button type="submit" size="sm" variant="primary" className="h-8" disabled={!form.amount}>
            Save {form.kind} savings
          </Button>
        </div>
      </form>
      <p className="text-2xs text-ink-3">{num(list.length)} entries. Saving a month and kind that already exists replaces its amount.</p>
    </div>
  );
}
