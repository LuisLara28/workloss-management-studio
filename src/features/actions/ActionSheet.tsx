import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Link2, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Sheet } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs } from '@/components/ui/tabs';
import { getDb } from '@/database/client';
import { useRecordForm } from '@/hooks/use-record-form';
import { StatusBadge } from '@/features/improvement/badges';
import { Attachments, Comments, History } from '@/features/improvement/Discussion';
import { useImprovementLookups, useImprovementPanel, useRefreshImprovement } from '@/features/improvement/improvement-panel';
import { useToast } from '@/features/notifications/toast';
import {
  addDependency,
  addSubtask,
  deleteAction,
  deleteSubtask,
  getAction,
  listDependencies,
  listSubtasks,
  removeDependency,
  toggleSubtask,
  updateAction,
  type ActionRecord,
} from '@/repositories/actions.repo';
import { isActionOverdue } from '@/services/calc/engine';
import { removeFiles } from '@/services/attachments';
import { cn } from '@/utils/cn';
import { todayISO } from '@/utils/dates';
import { ACTION_STATUSES, STATUS_LABEL, type ActionEdit } from '@/validators/improvement.schema';
import { errorMessage } from '@/utils/errors';

type Tab = 'details' | 'tasks' | 'discussion' | 'history';
const msg = errorMessage;

export function ActionSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const rec = useQuery({ queryKey: ['action', id], enabled: id !== null, queryFn: async () => getAction(await getDb(), id!) });
  const qc = useQueryClient();
  const { form, dirty, patch, discard } = useRecordForm<ActionEdit>(id, rec.data);
  const [tab, setTab] = useState<Tab>('details');
  const [saving, setSaving] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const refresh = useRefreshImprovement();
  const toast = useToast();

  useEffect(() => {
    setTab('details');
  }, [id]);


  const save = async (override?: Partial<ActionEdit>) => {
    if (!form || id === null) return false;
    setSaving(true);
    try {
      const saved = await updateAction(await getDb(), id, { ...form, ...override });
      qc.setQueryData(['action', id], saved);
      discard();
      await refresh();
      toast.success(`${saved.code} saved`);
      return true;
    } catch (e) {
      toast.error('Action not saved', msg(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const r = rec.data;
  const overdue = form ? isActionOverdue({ status: form.status, due_date: form.dueDate, completion_date: form.completionDate }, todayISO()) : false;
  return (
    <Sheet
      open={id !== null}
      onClose={onClose}
      width={720}
      label={r ? `${r.code} ${r.title}` : 'Action'}
      panelId="action"
      copy={r ? r.title : null}
      title={
        r ? (
          <span className="flex items-center gap-2">
            <span className="font-mono text-ink-3">{r.code}</span> {r.title}
          </span>
        ) : (
          'Action'
        )
      }
      subtitle={
        form ? (
          <span className="flex items-center gap-2">
            <StatusBadge status={form.status} />
            {overdue ? <span className="font-medium text-bad-ink">Overdue</span> : null}
            {r && r.reopenedCount > 0 ? <span>Reopened {r.reopenedCount}×</span> : null}
            {dirty ? <span className="text-warn-ink">Unsaved changes</span> : null}
          </span>
        ) : undefined
      }
      actions={
        r && form ? (
          <div className="flex items-center gap-1.5">
            {form.status === 'completed' ? (
              <Button size="sm" variant="ghost" onClick={() => void save({ status: 'in_progress' })}>
                <RotateCcw size={12} /> Reopen
              </Button>
            ) : form.status !== 'cancelled' ? (
              <Button size="sm" variant="ghost" onClick={() => setCompleting(true)}>
                <CheckCircle2 size={12} /> Complete
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" aria-label="Delete action" onClick={() => setConfirmDelete(true)}>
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
        <p className="p-5 text-sm text-ink-3">{rec.isError ? `This action could not be loaded: ${msg(rec.error)}` : 'This action no longer exists. It may have been deleted.'}</p>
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
              { value: 'tasks', label: 'Subtasks and dependencies' },
              { value: 'discussion', label: 'Comments and evidence' },
              { value: 'history', label: 'History' },
            ]}
          />
          {tab === 'details' ? <ActionForm form={form} patch={patch} createdDate={r.createdDate} /> : null}
          {tab === 'tasks' ? <TasksAndDeps id={r.id} /> : null}
          {tab === 'discussion' ? (
            <div className="space-y-6">
              <section>
                <h3 className="mb-2 text-xs font-medium">Evidence files</h3>
                <Attachments type="action" id={r.id} />
              </section>
              <section>
                <h3 className="mb-2 text-xs font-medium">Comments</h3>
                <Comments type="action" id={r.id} />
              </section>
            </div>
          ) : null}
          {tab === 'history' ? <History type="action" id={r.id} /> : null}
        </div>
      )}
      {r && form ? (
        <CompleteActionDialog
          open={completing}
          action={{ ...r, ...form }}
          onClose={() => setCompleting(false)}
          onComplete={async (p) => {
            if (await save({ ...p, status: 'completed' })) setCompleting(false);
          }}
        />
      ) : null}
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${r?.code ?? ''}?`}
        description="The action, its subtasks, dependencies, comments and evidence files are deleted."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep action
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (id === null) return;
                try {
                  await removeFiles(await deleteAction(await getDb(), id));
                  setConfirmDelete(false);
                  onClose();
                  await refresh();
                  toast.success('Action deleted');
                } catch (e) {
                  toast.error('Not deleted', msg(e));
                }
              }}
            >
              Delete action
            </Button>
          </>
        }
      />
    </Sheet>
  );
}

/** Completion with effectiveness validation: required result and verdict when the action needs validation. */
export function CompleteActionDialog({
  open,
  action,
  onClose,
  onComplete,
}: {
  open: boolean;
  action: Pick<ActionRecord, 'code' | 'title' | 'requiresValidation' | 'actualResult' | 'effectiveness' | 'expectedResult' | 'verificationMethod'>;
  onClose: () => void;
  onComplete: (p: { actualResult: string | null; effectiveness: ActionEdit['effectiveness']; evidence?: string | null }) => void | Promise<void>;
}) {
  const [result, setResult] = useState(action.actualResult ?? '');
  const [eff, setEff] = useState<ActionEdit['effectiveness']>(action.effectiveness === 'pending' ? 'effective' : action.effectiveness);
  useEffect(() => {
    if (open) {
      setResult(action.actualResult ?? '');
      setEff(action.effectiveness === 'pending' ? 'effective' : action.effectiveness);
    }
  }, [open, action.actualResult, action.effectiveness]);
  const missing = action.requiresValidation && !result.trim();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Complete ${action.code}`}
      description={action.requiresValidation ? 'This action requires validation: record what happened and whether it worked.' : 'Optionally record the result.'}
      className="w-[520px]"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={missing} onClick={() => void onComplete({ actualResult: result.trim() || null, effectiveness: action.requiresValidation ? eff : eff })}>
            Mark as completed
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {action.expectedResult ? (
          <p className="rounded-md bg-surface-2 px-3 py-2 text-xs">
            <span className="text-ink-3">Expected:</span> {action.expectedResult}
            {action.verificationMethod ? <span className="block text-ink-3">Verified by: {action.verificationMethod}</span> : null}
          </p>
        ) : null}
        <Field label="Actual result" error={missing ? 'Required for actions that need validation' : undefined}>
          <TextArea value={result} onChange={(e) => setResult(e.target.value)} placeholder="What changed, with numbers if possible" autoFocus />
        </Field>
        <Field label="Effectiveness">
          <div className="flex gap-2">
            {(['effective', 'not_effective'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setEff(v)}
                className={cn('h-8 flex-1 rounded-md border text-xs', eff === v ? 'border-ink bg-surface-3 text-ink' : 'border-line text-ink-2')}
              >
                {v === 'effective' ? 'Effective' : 'Not effective'}
              </button>
            ))}
          </div>
        </Field>
      </div>
    </Dialog>
  );
}

function ActionForm({ form, patch, createdDate }: { form: ActionEdit; patch: (p: Partial<ActionEdit>) => void; createdDate: string }) {
  const lk = useImprovementLookups();
  const panel = useImprovementPanel();
  const idOrNull = (v: string) => (v ? Number(v) : null);
  const text = (k: keyof ActionEdit, label: string) => (
    <Field label={label} className="col-span-2">
      <TextArea value={(form[k] as string | null) ?? ''} onChange={(e) => patch({ [k]: e.target.value || null } as Partial<ActionEdit>)} />
    </Field>
  );
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
      <Field label="Title" className="col-span-2">
        <TextInput value={form.title} onChange={(e) => patch({ title: e.target.value })} />
      </Field>
      {text('description', 'Description')}
      <Field label="Status" hint={form.status === 'completed' ? undefined : 'Use Complete to close with its validation'}>
        <Select value={form.status} onChange={(e) => patch({ status: e.target.value as ActionEdit['status'] })}>
          {ACTION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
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
      <Field label="Related investigation">
        <div className="flex gap-1">
          <Select value={form.investigationId ?? ''} onChange={(e) => patch({ investigationId: idOrNull(e.target.value) })}>
            <option value="">None</option>
            {(lk.investigations ?? []).map((i) => (
              <option key={i.id} value={i.id}>
                {i.code} {i.title.slice(0, 40)}
              </option>
            ))}
          </Select>
          {form.investigationId ? (
            <Button size="icon" variant="ghost" aria-label="Open investigation" className="h-8 w-8" onClick={() => panel.openInvestigation(form.investigationId!)}>
              <Link2 size={13} />
            </Button>
          ) : null}
        </div>
      </Field>
      <Field label="Related project">
        <Select value={form.projectId ?? ''} onChange={(e) => patch({ projectId: idOrNull(e.target.value) })}>
          <option value="">None</option>
          {(lk.projects ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} {p.name.slice(0, 40)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Program">
        <Select value={form.programId ?? ''} onChange={(e) => patch({ programId: idOrNull(e.target.value) })}>
          <option value="">None</option>
          {(lk.master?.programs ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.code}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Machine">
        <Select value={form.machineId ?? ''} onChange={(e) => patch({ machineId: idOrNull(e.target.value) })}>
          <option value="">None</option>
          {(lk.master?.machines ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.code}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Owner">
        <TextInput list="action-owners" value={form.ownerName ?? ''} onChange={(e) => patch({ ownerName: e.target.value || null })} />
        <datalist id="action-owners">
          {(lk.owners ?? []).map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      </Field>
      <Field label="Department">
        <TextInput list="action-departments" value={form.departmentName ?? ''} onChange={(e) => patch({ departmentName: e.target.value || null })} />
        <datalist id="action-departments">
          {(lk.departments ?? []).map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      </Field>
      <Field label="Created">
        <TextInput type="date" value={createdDate} disabled />
      </Field>
      <Field label="Start date">
        <TextInput type="date" value={form.startDate ?? ''} onChange={(e) => patch({ startDate: e.target.value || null })} />
      </Field>
      <Field label="Due date (commitment)">
        <TextInput type="date" value={form.dueDate ?? ''} onChange={(e) => patch({ dueDate: e.target.value || null })} />
      </Field>
      <Field label="Completion date" hint={form.status === 'completed' || form.status === 'in_validation' ? undefined : 'Set when the work is done'}>
        <TextInput
          type="date"
          value={form.completionDate ?? ''}
          onChange={(e) => patch({ completionDate: e.target.value || null })}
          disabled={form.status !== 'completed' && form.status !== 'in_validation'}
        />
      </Field>
      <Field label={`Progress ${form.progress} %`} className="col-span-2">
        <input type="range" min={0} max={100} step={5} value={form.progress} onChange={(e) => patch({ progress: Number(e.target.value) })} className="w-full accent-[var(--ink)]" />
      </Field>
      {text('expectedResult', 'Expected result')}
      {text('verificationMethod', 'Verification method')}
      {text('actualResult', 'Actual result')}
      {text('evidence', 'Evidence (notes; attach files in Comments and evidence)')}
      <label className="col-span-2 flex items-center gap-2 text-xs">
        <input type="checkbox" checked={form.requiresValidation} onChange={(e) => patch({ requiresValidation: e.target.checked })} />
        Requires effectiveness validation before it can be completed
      </label>
      <Field label="Effectiveness">
        <Select value={form.effectiveness} onChange={(e) => patch({ effectiveness: e.target.value as ActionEdit['effectiveness'] })}>
          <option value="pending">Not checked yet</option>
          <option value="effective">Effective</option>
          <option value="not_effective">Not effective</option>
        </Select>
      </Field>
      <Field label="Effectiveness checked on" hint={form.effectiveness === 'pending' ? 'Set with the verdict' : undefined}>
        <TextInput
          type="date"
          value={form.effectivenessDate ?? ''}
          onChange={(e) => patch({ effectivenessDate: e.target.value || null })}
          disabled={form.effectiveness === 'pending'}
        />
      </Field>
    </div>
  );
}

function TasksAndDeps({ id }: { id: number }) {
  const subtasks = useQuery({ queryKey: ['subtasks', id], queryFn: async () => listSubtasks(await getDb(), id) });
  const deps = useQuery({ queryKey: ['dependencies', id], queryFn: async () => listDependencies(await getDb(), id) });
  const refresh = useRefreshImprovement();
  const panel = useImprovementPanel();
  const toast = useToast();
  const [task, setTask] = useState('');
  const [dep, setDep] = useState('');
  const done = (subtasks.data ?? []).filter((s) => s.done).length;
  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-2 text-xs font-medium">
          Subtasks <span className="text-ink-3 tabular">{done}/{subtasks.data?.length ?? 0}</span>
        </h3>
        <ul className="mb-2 space-y-1">
          {(subtasks.data ?? []).map((s) => (
            <li key={s.id} className="group flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={s.done}
                aria-label={s.title}
                onChange={async (e) => {
                  await toggleSubtask(await getDb(), s.id, e.target.checked);
                  await refresh();
                }}
              />
              <span className={cn('flex-1', s.done && 'text-ink-3 line-through')}>{s.title}</span>
              <button
                type="button"
                aria-label={`Delete ${s.title}`}
                className="text-ink-3 opacity-0 group-hover:opacity-100"
                onClick={async () => {
                  await deleteSubtask(await getDb(), s.id);
                  await refresh();
                }}
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await addSubtask(await getDb(), id, task);
              setTask('');
              await refresh();
            } catch (err) {
              toast.error('Subtask not added', msg(err));
            }
          }}
        >
          <TextInput value={task} onChange={(e) => setTask(e.target.value)} placeholder="Add a subtask" aria-label="New subtask" />
          <Button type="submit" size="sm" className="h-8" disabled={!task.trim()}>
            <Plus size={12} /> Add
          </Button>
        </form>
      </section>
      <section>
        <h3 className="mb-2 text-xs font-medium">Dependencies</h3>
        <ul className="mb-2 divide-y divide-line rounded-lg border border-line">
          {(deps.data ?? []).map((d) => (
            <li key={`${d.direction}-${d.id}`} className="flex items-center gap-2 px-3 py-1.5 text-xs">
              <span className="w-24 text-ink-3">{d.direction === 'blocked_by' ? 'Waits for' : 'Blocks'}</span>
              <button type="button" className="font-mono hover:underline" onClick={() => panel.openAction(d.id)}>
                {d.code}
              </button>
              <span className="min-w-0 flex-1 truncate">{d.title}</span>
              <StatusBadge status={d.status} />
              {d.direction === 'blocked_by' ? (
                <button
                  type="button"
                  aria-label={`Remove dependency on ${d.code}`}
                  className="text-ink-3 hover:text-ink"
                  onClick={async () => {
                    await removeDependency(await getDb(), id, d.id);
                    await refresh();
                  }}
                >
                  <X size={12} />
                </button>
              ) : null}
            </li>
          ))}
          {deps.data?.length === 0 ? <li className="px-3 py-3 text-center text-xs text-ink-3">No dependencies.</li> : null}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await addDependency(await getDb(), id, dep);
              setDep('');
              await refresh();
            } catch (err) {
              toast.error('Dependency not added', msg(err));
            }
          }}
        >
          <TextInput value={dep} onChange={(e) => setDep(e.target.value)} placeholder="Waits for action code, e.g. ACT-0004" aria-label="Action code this action waits for" />
          <Button type="submit" size="sm" className="h-8" disabled={!dep.trim()}>
            <Plus size={12} /> Add dependency
          </Button>
        </form>
        <p className="mt-1.5 text-2xs text-ink-3">An action cannot be completed while an action it waits for is still open.</p>
      </section>
    </div>
  );
}
