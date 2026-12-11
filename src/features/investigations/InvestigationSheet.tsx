import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RotateCcw, Save, Trash2, X, Workflow } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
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
import { useImprovementLookups, useRefreshImprovement } from '@/features/improvement/improvement-panel';
import { useToast } from '@/features/notifications/toast';
import { useOrderPanel } from '@/features/orders/order-panel';
import { CountermeasureFollowUp, FollowUpSummary } from '@/features/actions/follow-up';
import { createAction, listActions } from '@/repositories/actions.repo';
import {
  deleteInvestigation,
  getInvestigation,
  linkOrderByNumber,
  listInvestigationOrders,
  unlinkOrder,
  updateInvestigation,
} from '@/repositories/investigations.repo';
import { removeFiles } from '@/services/attachments';
import { date, money, num } from '@/utils/format';
import { INVESTIGATION_STATUSES, STATUS_LABEL, type InvestigationEdit } from '@/validators/improvement.schema';
import { AnalysisTools } from './AnalysisTools';
import { errorMessage } from '@/utils/errors';

type Tab = 'details' | 'analysis' | 'orders' | 'actions' | 'discussion' | 'history';
const msg = errorMessage;

export function InvestigationSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const rec = useQuery({ queryKey: ['investigation', id], enabled: id !== null, queryFn: async () => getInvestigation(await getDb(), id!) });
  const qc = useQueryClient();
  const { form, dirty, patch, discard } = useRecordForm<InvestigationEdit>(id, rec.data);
  const [tab, setTab] = useState<Tab>('details');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const refresh = useRefreshImprovement();
  const toast = useToast();

  useEffect(() => {
    setTab('details');
  }, [id]);


  const save = async (override?: Partial<InvestigationEdit>) => {
    if (!form || id === null) return;
    setSaving(true);
    try {
      const saved = await updateInvestigation(await getDb(), id, { ...form, ...override });
      qc.setQueryData(['investigation', id], saved);
      discard();
      await refresh();
      toast.success(`${saved.code} saved`, saved.status === 'reopened' && rec.data?.status === 'closed' ? 'Editing a closed investigation reopened it.' : undefined);
    } catch (e) {
      toast.error('Investigation not saved', msg(e));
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
      label={r ? `${r.code} ${r.title}` : 'Investigation'}
      panelId="investigation"
      copy={r ? r.title : null}
      title={
        r ? (
          <span className="flex items-center gap-2">
            <span className="font-mono text-ink-3">{r.code}</span> {r.title}
          </span>
        ) : (
          'Investigation'
        )
      }
      subtitle={
        r && form ? (
          <span className="flex items-center gap-2">
            <StatusBadge status={form.status} /> Detected {date(r.detectionDate)}, impact {money(form.financialImpact)}
            {dirty ? <span className="text-warn-ink">Unsaved changes</span> : null}
          </span>
        ) : undefined
      }
      actions={
        r ? (
          <div className="flex items-center gap-1.5">
            <Link to={`/investigations/${r.id}`} onClick={onClose} className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-ink-2 hover:bg-surface-3 hover:text-ink">
              <Workflow size={12} /> TBP workspace
            </Link>
            {form?.status === 'closed' ? (
              <Button size="sm" variant="ghost" onClick={() => void save({ status: 'reopened' })}>
                <RotateCcw size={12} /> Reopen
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" aria-label="Delete investigation" onClick={() => setConfirmDelete(true)}>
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
        <p className="p-5 text-sm text-ink-3">{rec.isError ? `This investigation could not be loaded: ${msg(rec.error)}` : 'This investigation no longer exists. It may have been deleted.'}</p>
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
              { value: 'analysis', label: 'Analysis' },
              { value: 'orders', label: 'Orders' },
              { value: 'actions', label: 'Actions' },
              { value: 'discussion', label: 'Comments and files' },
              { value: 'history', label: 'History' },
            ]}
          />
          {tab === 'details' ? <DetailsForm form={form} patch={patch} /> : null}
          {tab === 'analysis' ? <AnalysisTools value={form.analysis} onChange={(analysis) => patch({ analysis })} problem={form.problemDescription ?? form.title} /> : null}
          {tab === 'orders' ? <LinkedOrders id={r.id} /> : null}
          {tab === 'actions' ? <LinkedActions id={r.id} /> : null}
          {tab === 'discussion' ? (
            <div className="space-y-6">
              <section>
                <h3 className="mb-2 text-xs font-medium">Attachments</h3>
                <Attachments type="investigation" id={r.id} />
              </section>
              <section>
                <h3 className="mb-2 text-xs font-medium">Comments</h3>
                <Comments type="investigation" id={r.id} />
              </section>
            </div>
          ) : null}
          {tab === 'history' ? <History type="investigation" id={r.id} /> : null}
        </div>
      )}
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${r?.code ?? ''}?`}
        description="The investigation, its comments, attachments and order links are deleted. Its actions stay in the Action Tracker without a link."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep investigation
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (id === null) return;
                try {
                  await removeFiles(await deleteInvestigation(await getDb(), id));
                  setConfirmDelete(false);
                  onClose();
                  await refresh();
                  toast.success('Investigation deleted');
                } catch (e) {
                  toast.error('Not deleted', msg(e));
                }
              }}
            >
              Delete investigation
            </Button>
          </>
        }
      />
    </Sheet>
  );
}

function DetailsForm({ form, patch }: { form: InvestigationEdit; patch: (p: Partial<InvestigationEdit>) => void }) {
  const lk = useImprovementLookups();
  const subprograms = useQuery({
    queryKey: ['subprograms', form.programId],
    enabled: Boolean(form.programId),
    queryFn: async () => (await getDb()).select<{ id: number; code: string }>('SELECT id, code FROM subprograms WHERE program_id = ? ORDER BY code', [form.programId]),
  });
  const idOrNull = (v: string) => (v ? Number(v) : null);
  const text = (k: keyof InvestigationEdit, label: string, rows = 2) => (
    <Field label={label} className="col-span-2">
      <TextArea value={(form[k] as string | null) ?? ''} onChange={(e) => patch({ [k]: e.target.value || null } as Partial<InvestigationEdit>)} rows={rows} />
    </Field>
  );
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
      <Field label="Title" className="col-span-2">
        <TextInput value={form.title} onChange={(e) => patch({ title: e.target.value })} />
      </Field>
      <Field label="Status">
        <Select value={form.status} onChange={(e) => patch({ status: e.target.value as InvestigationEdit['status'] })}>
          {INVESTIGATION_STATUSES.map((s) => (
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
      <Field label="Program">
        <Select value={form.programId ?? ''} onChange={(e) => patch({ programId: idOrNull(e.target.value), subprogramId: null })}>
          <option value="">None</option>
          {(lk.master?.programs ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.code}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Subprogram">
        <Select value={form.subprogramId ?? ''} onChange={(e) => patch({ subprogramId: idOrNull(e.target.value) })} disabled={!form.programId}>
          <option value="">None</option>
          {(subprograms.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.code}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Machine">
        <Select value={form.machineId ?? ''} onChange={(e) => patch({ machineId: idOrNull(e.target.value) })}>
          <option value="">None</option>
          {(lk.master?.machines ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.code} {m.name !== m.code ? `(${m.name})` : ''}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Defect">
        <Select value={form.defectId ?? ''} onChange={(e) => patch({ defectId: idOrNull(e.target.value) })}>
          <option value="">None</option>
          {(lk.defects ?? []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.code}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Owner">
        <TextInput list="inv-owners" value={form.ownerName ?? ''} onChange={(e) => patch({ ownerName: e.target.value || null })} />
        <datalist id="inv-owners">
          {(lk.owners ?? []).map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      </Field>
      <Field label="Recurrence">
        <Select value={form.recurrence} onChange={(e) => patch({ recurrence: e.target.value as InvestigationEdit['recurrence'] })}>
          <option value="unknown">Unknown</option>
          <option value="isolated">Isolated event</option>
          <option value="recurrent">Recurrent</option>
          <option value="chronic">Chronic</option>
        </Select>
      </Field>
      <Field label="Financial impact ($)">
        <TextInput inputMode="decimal" value={String(form.financialImpact)} onChange={(e) => patch({ financialImpact: Number(e.target.value) || 0 })} />
      </Field>
      <Field label="Detection date">
        <TextInput type="date" value={form.detectionDate} onChange={(e) => patch({ detectionDate: e.target.value })} />
      </Field>
      <Field label="Due date">
        <TextInput type="date" value={form.dueDate ?? ''} onChange={(e) => patch({ dueDate: e.target.value || null })} />
      </Field>
      <Field label="Closure date" hint="Set automatically when the status is Closed">
        <TextInput type="date" value={form.closureDate ?? ''} onChange={(e) => patch({ closureDate: e.target.value || null })} disabled={form.status !== 'closed'} />
      </Field>
      {text('problemDescription', 'Problem description', 3)}
      {text('rootCause', 'Root cause')}
      {text('containmentAction', 'Containment action')}
      {text('correctiveAction', 'Corrective action')}
      {text('preventiveAction', 'Preventive action')}
      {text('validationCriteria', 'Validation criteria')}
      {text('validationResults', 'Validation results (required to close)')}
    </div>
  );
}

function LinkedOrders({ id }: { id: number }) {
  const orders = useQuery({ queryKey: ['investigation-orders', id], queryFn: async () => listInvestigationOrders(await getDb(), id) });
  const panel = useOrderPanel();
  const refresh = useRefreshImprovement();
  const toast = useToast();
  const [number, setNumber] = useState('');
  const total = (orders.data ?? []).reduce((s, o) => s + o.net, 0);
  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await linkOrderByNumber(await getDb(), id, number);
            setNumber('');
            await refresh();
          } catch (err) {
            toast.error('Order not linked', msg(err));
          }
        }}
      >
        <TextInput value={number} onChange={(e) => setNumber(e.target.value)} placeholder="Processing order number" className="w-56" aria-label="Order number to link" />
        <Button type="submit" size="sm" disabled={!number.trim()}>
          <Plus size={12} /> Link order
        </Button>
        <span className="ml-auto self-center text-xs text-ink-3">
          {num(orders.data?.length ?? 0)} orders, {money(total)} Net Workloss
        </span>
      </form>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {(orders.data ?? []).map((o) => (
          <li key={o.id} className="flex items-center gap-3 px-3 py-1.5 text-xs">
            <button type="button" className="font-mono hover:underline" onClick={() => panel.openOrder(o.id)}>
              {o.orderNumber}
            </button>
            <span className="text-ink-3">{date(o.date, 'MMM d')}</span>
            <span className="min-w-0 flex-1 whitespace-normal break-words">{o.program}</span>
            <span className="text-ink-3">{o.machine}</span>
            <span className="w-20 text-right tabular">{money(o.net)}</span>
            <button
              type="button"
              aria-label={`Unlink ${o.orderNumber}`}
              className="text-ink-3 hover:text-ink"
              onClick={async () => {
                await unlinkOrder(await getDb(), id, o.id);
                await refresh();
              }}
            >
              <X size={12} />
            </button>
          </li>
        ))}
        {orders.data?.length === 0 ? <li className="px-3 py-4 text-center text-xs text-ink-3">No orders linked yet.</li> : null}
      </ul>
    </div>
  );
}

function LinkedActions({ id }: { id: number }) {
  const actions = useQuery({ queryKey: ['actions', { investigationId: id }], queryFn: async () => listActions(await getDb(), { investigationId: id }) });
  const lk = useImprovementLookups();
  const refresh = useRefreshImprovement();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState('');
  return (
    <div className="space-y-3">
      <form
        className="grid grid-cols-[1fr_9rem_9rem_auto] gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const created = await createAction(await getDb(), { title, investigationId: id, ownerName: owner || null, dueDate: due || null, status: 'pending' });
            setTitle('');
            setDue('');
            await refresh();
            toast.success(`${created.code} added`);
          } catch (err) {
            toast.error('Action not added', msg(err));
          }
        }}
      >
        <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New countermeasure for this investigation" aria-label="Action title" />
        <TextInput list="act-owners" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Owner" aria-label="Owner" />
        <TextInput type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" />
        <Button type="submit" size="sm" variant="primary" disabled={title.trim().length < 3} className="h-8">
          <Plus size={12} /> Add action
        </Button>
        <datalist id="act-owners">
          {(lk.owners ?? []).map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      </form>
      {actions.data ? <FollowUpSummary actions={actions.data} /> : null}
      <ul className="divide-y divide-line rounded-lg border border-line">
        {(actions.data ?? []).map((a) => (
          <CountermeasureFollowUp key={a.id} action={a} />
        ))}
        {actions.data?.length === 0 ? <li className="px-3 py-4 text-center text-xs text-ink-3">No actions yet. Add the first countermeasure above.</li> : null}
      </ul>
    </div>
  );
}
