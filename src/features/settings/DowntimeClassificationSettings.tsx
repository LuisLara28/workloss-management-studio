import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { listCatalog } from '@/repositories/catalog.repo';
import {
  applyClassification,
  deleteReason,
  listReasons,
  listSourceDescriptions,
  LOSS_LABEL,
  mappingHistory,
  previewApply,
  saveReason,
  TREATMENT_LABEL,
  type ApplyPreview,
  type LossCategory,
  type ReasonInput,
  type ReasonRow,
  type SourceDescription,
  type Treatment,
} from '@/repositories/downtime-classification.repo';
import { cn } from '@/utils/cn';
import { errorMessage } from '@/utils/errors';
import { date, num } from '@/utils/format';
import { SettingsCard } from './GeneralSettings';

const cell = 'px-3 py-1.5';
const minutes = (h: number) => num(Math.round(h * 60));
const descriptionText = (t: string) => (t ? t : 'No reason given');

function Swatch({ color }: { color: string | null }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-line" style={{ background: color ?? 'transparent' }} />;
}

function PlannedBadge({ planned }: { planned: boolean | null }) {
  if (planned == null) return <span className="text-ink-3">—</span>;
  return planned ? <Badge tone="outline">Planned</Badge> : <Badge tone="warn">Unplanned</Badge>;
}

const EMPTY: ReasonInput = {
  code: '', name: '', description: null, category: null, subcategory: null, planned: false, treatment: 'availability_loss', lossCategory: 'none',
  departmentId: null, ownerId: null, machines: [], processes: [], effectiveFrom: null, effectiveTo: null, color: '#8c8c8c', icon: null, active: true,
};

function ReasonDialog({ reason, onClose }: { reason: ReasonRow | 'new'; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: async () => listCatalog(await getDb()) });
  const r = reason === 'new' ? null : reason;
  const [v, setV] = useState<ReasonInput>(
    r
      ? { code: r.code, name: r.name, description: r.description, category: r.category, subcategory: r.subcategory, planned: r.planned, treatment: r.treatment,
          lossCategory: r.lossCategory, departmentId: r.departmentId, ownerId: r.ownerId, machines: r.machines, processes: r.processes,
          effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo, color: r.color, icon: r.icon, active: r.active }
      : EMPTY,
  );
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof ReasonInput>(k: K, value: ReasonInput[K]) => setV((x) => ({ ...x, [k]: value }));
  const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
  async function save() {
    setError('');
    try {
      await saveReason(await getDb(), r?.id ?? null, v);
      await qc.invalidateQueries();
      toast.success(`${v.name} saved`);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function remove() {
    try {
      await deleteReason(await getDb(), r!.id);
      await qc.invalidateQueries();
      toast.success(`${r!.name} deleted`);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={r ? `Reason ${r.name}` : 'New standardized reason'}
      description={r ? `${r.descriptions} imported description${r.descriptions === 1 ? '' : 's'} mapped. Changes reclassify their events at once.` : 'Planned or unplanned and the OEE treatment are set independently.'}
      className="max-w-2xl"
      footer={
        <>
          {r && r.descriptions === 0 && (confirmDelete ? (
            <span className="mr-auto flex items-center gap-1.5 text-xs">Delete {r.name}? <Button size="sm" variant="danger" onClick={() => void remove()}>Delete</Button><Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Keep</Button></span>
          ) : (
            <Button variant="ghost" className="mr-auto" onClick={() => setConfirmDelete(true)}>Delete</Button>
          ))}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()}>Save reason</Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Code"><TextInput value={v.code} onChange={(e) => set('code', e.target.value)} /></Field>
        <Field label="Name"><TextInput value={v.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Category"><TextInput value={v.category ?? ''} onChange={(e) => set('category', e.target.value)} /></Field>
        <Field label="Subcategory"><TextInput value={v.subcategory ?? ''} onChange={(e) => set('subcategory', e.target.value)} /></Field>
        <Field label="Planned or unplanned">
          <Segmented label="Planned or unplanned" value={v.planned ? 'planned' : 'unplanned'} onChange={(x) => set('planned', x === 'planned')} options={[{ value: 'planned', label: 'Planned' }, { value: 'unplanned', label: 'Unplanned' }]} />
        </Field>
        <Field label="In OEE" hint="Independent of planned: a planned changeover is still an availability loss">
          <Select value={v.treatment} onChange={(e) => set('treatment', e.target.value as Treatment)}>
            {(Object.keys(TREATMENT_LABEL) as Treatment[]).map((t) => <option key={t} value={t}>{TREATMENT_LABEL[t]}</option>)}
          </Select>
        </Field>
        <Field label="OEE loss category (Six Big Losses)">
          <Select value={v.lossCategory} onChange={(e) => set('lossCategory', e.target.value as LossCategory)}>
            {(Object.keys(LOSS_LABEL) as LossCategory[]).map((t) => <option key={t} value={t}>{LOSS_LABEL[t]}</option>)}
          </Select>
        </Field>
        <Field label="Color"><TextInput type="color" className="h-8 p-0.5" value={v.color ?? '#8c8c8c'} onChange={(e) => set('color', e.target.value)} /></Field>
        <Field label="Responsible department">
          <Select value={v.departmentId ?? ''} onChange={(e) => set('departmentId', e.target.value ? Number(e.target.value) : null)}>
            <option value="">None</option>
            {catalog.data?.departments.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="Default owner">
          <Select value={v.ownerId ?? ''} onChange={(e) => set('ownerId', e.target.value ? Number(e.target.value) : null)}>
            <option value="">None</option>
            {catalog.data?.owners.filter((o) => o.active).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </Field>
        <Field label="Machines" hint="Comma separated; blank = every machine"><TextInput value={(v.machines ?? []).join(', ')} onChange={(e) => set('machines', list(e.target.value))} /></Field>
        <Field label="Processes (CC Group)" hint="Comma separated, e.g. FLM, INS; blank = all"><TextInput value={(v.processes ?? []).join(', ')} onChange={(e) => set('processes', list(e.target.value))} /></Field>
        <Field label="Effective from"><TextInput type="date" value={v.effectiveFrom ?? ''} onChange={(e) => set('effectiveFrom', e.target.value || null)} /></Field>
        <Field label="End date"><TextInput type="date" value={v.effectiveTo ?? ''} onChange={(e) => set('effectiveTo', e.target.value || null)} /></Field>
        <Field label="Icon" hint="Optional short name"><TextInput value={v.icon ?? ''} onChange={(e) => set('icon', e.target.value)} /></Field>
        <Field label="Status">
          <label className="flex h-8 items-center gap-1.5 text-xs"><input type="checkbox" checked={v.active} onChange={(e) => set('active', e.target.checked)} /> Active (offered when classifying)</label>
        </Field>
      </div>
      <Field label="Description" className="mt-3"><TextArea value={v.description ?? ''} onChange={(e) => set('description', e.target.value)} /></Field>
      {error && <p className="mt-2 text-xs text-bad-ink">{error}</p>}
    </Dialog>
  );
}

function Apply({ selected, reasons, onDone }: { selected: SourceDescription[]; reasons: ReasonRow[]; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [reasonId, setReasonId] = useState<string>('');
  const [mode, setMode] = useState<'all' | 'from'>('all');
  const [from, setFrom] = useState('');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<ApplyPreview | null>(null);
  const [error, setError] = useState('');
  const input = () => ({
    descriptions: selected.map((s) => s.text),
    reasonId: reasonId === 'none' ? null : Number(reasonId),
    from: mode === 'from' ? from || null : null,
    note,
  });
  const ready = reasonId !== '' && (mode === 'all' || /^\d{4}-\d{2}-\d{2}$/.test(from));
  async function run(apply: boolean) {
    setError('');
    try {
      const db = await getDb();
      if (!apply) {
        setPreview(await previewApply(db, input()));
        return;
      }
      const p = await applyClassification(db, input());
      await qc.invalidateQueries();
      toast.success(`${selected.length} description${selected.length === 1 ? '' : 's'} classified`, `${num(p.changedEvents)} events changed (${minutes(p.changedHours)} min)`);
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  return (
    <div className="mb-3 space-y-2 rounded-lg border border-line bg-surface-2 p-3">
      <p className="text-xs font-medium text-ink">Classify {selected.length} description{selected.length === 1 ? '' : 's'}: {selected.slice(0, 4).map((s) => descriptionText(s.text)).join(', ')}{selected.length > 4 ? '…' : ''}</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Standardized reason" className="min-w-64">
          <Select value={reasonId} onChange={(e) => { setReasonId(e.target.value); setPreview(null); }}>
            <option value="">Choose…</option>
            {reasons.filter((r) => r.active).map((r) => <option key={r.id} value={r.id}>{r.name} · {r.planned ? 'planned' : 'unplanned'} · {TREATMENT_LABEL[r.treatment].toLowerCase()}</option>)}
            <option value="none">Unclassified (remove the mapping)</option>
          </Select>
        </Field>
        <Field label="Applies to">
          <Segmented label="Applies to" value={mode} onChange={(m) => { setMode(m); setPreview(null); }} options={[{ value: 'all', label: 'Every date (retroactive)' }, { value: 'from', label: 'From a date' }]} />
        </Field>
        {mode === 'from' && <Field label="From"><TextInput type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPreview(null); }} /></Field>}
        <Field label="Note" className="min-w-56 flex-1"><TextInput value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (kept in the history)" /></Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!ready} onClick={() => void run(false)}>Preview impact</Button>
        <Button size="sm" variant="primary" disabled={!ready || !preview} onClick={() => void run(true)}>Apply</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
      {preview && (
        <div className="text-xs">
          <p className="text-ink-2">
            {num(preview.changedEvents)} of {num(preview.events)} imported events change ({minutes(preview.changedHours)} of {minutes(preview.hours)} min). New imports follow the same rule.
          </p>
          {preview.changes.length > 0 && (
            <table className="mt-1.5 w-full">
              <thead className="text-2xs text-ink-3"><tr><th className="p-1 text-left font-medium">From</th><th className="p-1 text-left font-medium">To</th><th className="p-1 text-right font-medium">Events</th><th className="p-1 text-right font-medium">Minutes</th></tr></thead>
              <tbody>
                {preview.changes.map((c, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="p-1">{c.fromName} <span className="text-ink-3">{c.fromPlanned == null ? '(counted as unplanned)' : c.fromPlanned ? '(planned)' : '(unplanned)'}</span></td>
                    <td className="p-1">{c.toName} <span className="text-ink-3">{c.toPlanned == null ? '(counted as unplanned)' : `(${c.toPlanned ? 'planned' : 'unplanned'}, ${TREATMENT_LABEL[c.toTreatment!].toLowerCase()})`}</span></td>
                    <td className="p-1 text-right tabular">{num(c.events)}</td>
                    <td className="p-1 text-right tabular">{minutes(c.hours)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {error && <p className="text-xs text-bad-ink">{error}</p>}
    </div>
  );
}

function History({ text }: { text: string }) {
  const h = useQuery({ queryKey: ['downtime-mapping-history', text], queryFn: async () => mappingHistory(await getDb(), text) });
  if (!h.data?.length) return <p className="px-3 pb-2 text-2xs text-ink-3">No mapping yet.</p>;
  return (
    <ul className="space-y-0.5 px-3 pb-2 text-2xs text-ink-2">
      {h.data.map((m) => (
        <li key={m.id} className={cn(m.supersededAt && 'text-ink-3 line-through')}>
          {m.reason} · {m.from ? `from ${date(m.from)}` : 'every date'}{m.to ? ` to ${date(m.to)}` : ''}{m.machine ? ` · ${m.machine} only` : ''} · set {date(m.createdAt.slice(0, 10))}{m.note ? ` · ${m.note}` : ''}
          {m.supersededAt ? ` · replaced ${date(m.supersededAt.slice(0, 10))}` : ''}
        </li>
      ))}
    </ul>
  );
}

export function DowntimeClassificationSettings() {
  const reasons = useQuery({ queryKey: ['downtime-reasons'], queryFn: async () => listReasons(await getDb()) });
  const sources = useQuery({ queryKey: ['downtime-sources'], queryFn: async () => listSourceDescriptions(await getDb()) });
  const [editing, setEditing] = useState<ReasonRow | 'new' | null>(null);
  const [params] = useSearchParams();
  const initialShow = params.get('show');
  const [show, setShow] = useState<'unclassified' | 'all' | 'classified' | 'no-category'>(initialShow === 'no-category' || initialShow === 'all' || initialShow === 'classified' ? initialShow : 'unclassified');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const byId = useMemo(() => new Map((reasons.data ?? []).map((r) => [r.id, r])), [reasons.data]);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    // A description classified to a reason with no Six Big Loss category lands in Other stops on the OEE pages.
    const noCategory = (x: SourceDescription) => x.reasonIds.some((id) => byId.get(id)?.lossCategory === 'none');
    return (sources.data ?? []).filter(
      (s) => (show === 'all' || (show === 'unclassified' ? s.status !== 'classified' : show === 'no-category' ? noCategory(s) : s.status === 'classified')) && (!q || descriptionText(s.text).toLowerCase().includes(q)),
    );
  }, [sources.data, show, query, byId]);
  const noCategoryCount = useMemo(() => (sources.data ?? []).filter((x) => x.reasonIds.some((id) => byId.get(id)?.lossCategory === 'none')).length, [sources.data, byId]);
  const queue = (sources.data ?? []).filter((s) => s.status !== 'classified');
  const selected = (sources.data ?? []).filter((s) => picked.has(s.key));
  const toggle = (k: string) => setPicked((p) => {
    const n = new Set(p);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });

  return (
    <div className="space-y-(--gap)">
      <SettingsCard
        title="Imported downtime descriptions"
        description="Map each DownTime description of the machine event log to a standardized reason. Several descriptions can share one reason. A description nobody has classified is counted as unplanned availability loss (plant decision of 2026-12-08) and stays in this queue until it is classified; nothing is assumed planned."
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Segmented
            label="Show"
            value={show}
            onChange={(v) => { setShow(v); setPicked(new Set()); }}
            options={[{ value: 'unclassified', label: `Unclassified (${queue.length})` }, { value: 'no-category', label: `No Six Big Loss (${noCategoryCount})` }, { value: 'classified', label: 'Classified' }, { value: 'all', label: 'All' }]}
          />
          <TextInput className="max-w-64" placeholder="Search descriptions" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search descriptions" />
          <span className="flex-1" />
          <Button size="sm" variant={picked.size ? 'primary' : 'secondary'} disabled={!picked.size} onClick={() => setApplying(true)}>Classify {picked.size || ''} selected</Button>
        </div>
        {queue.length > 0 && (
          <p className="mb-2 text-2xs text-warn-ink">
            {queue.length} description{queue.length === 1 ? '' : 's'} with {minutes(queue.reduce((a, s) => a + s.unclassifiedHours, 0))} unclassified minutes.
          </p>
        )}
        {show === 'no-category' && list.length > 0 && (
          <p className="mb-2 text-2xs text-ink-2">
            These descriptions are classified, but their reason has no Six Big Loss category, so their stops count under Other stops. Give the reason a category in Standardized reasons below, or classify the descriptions to another reason.
          </p>
        )}
                {applying && selected.length > 0 && <Apply selected={selected} reasons={reasons.data ?? []} onDone={() => { setApplying(false); setPicked(new Set()); }} />}
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-2xs text-ink-3">
              <tr>
                <th className={cn(cell, 'w-6')}>
                  <input type="checkbox" aria-label="Select every description shown" checked={list.length > 0 && list.every((s) => picked.has(s.key))} onChange={(e) => setPicked(e.target.checked ? new Set(list.map((s) => s.key)) : new Set())} />
                </th>
                {['Original description', 'Standardized reason', 'Category', 'Planned', 'In OEE', 'Department', 'Status', 'Records', 'Minutes', ''].map((h) => (
                  <th key={h} className={cn(cell, 'text-left font-medium', (h === 'Records' || h === 'Minutes') && 'text-right')}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((s) => {
                const r = s.current ? byId.get(s.current.reasonId) : s.reasonIds.length === 1 ? byId.get(s.reasonIds[0]!) : undefined;
                return [
                  <tr key={s.key} className={cn('border-t border-line', picked.has(s.key) && 'bg-surface-2')}>
                    <td className={cell}><input type="checkbox" aria-label={`Select ${descriptionText(s.text)}`} checked={picked.has(s.key)} onChange={() => toggle(s.key)} /></td>
                    <td className={cn(cell, !s.text && 'text-ink-3')}>{descriptionText(s.text)}</td>
                    <td className={cell}>{r ? <span className="inline-flex items-center gap-1.5"><Swatch color={r.color} />{r.name}{s.reasonIds.length > 1 ? <span className="text-ink-3"> +{s.reasonIds.length - 1}</span> : null}</span> : <span className="text-ink-3">—</span>}</td>
                    <td className={cell}>{r?.category ?? '—'}</td>
                    <td className={cell}><PlannedBadge planned={r ? r.planned : null} /></td>
                    <td className={cell}>{r ? TREATMENT_LABEL[r.treatment] : <span className="text-ink-3">Counted as availability loss</span>}</td>
                    <td className={cell}>{r?.department ?? '—'}</td>
                    <td className={cell}>{s.status === 'classified' ? <Badge tone="good">Classified</Badge> : s.status === 'partial' ? <Badge tone="warn">Partly</Badge> : <Badge tone="warn">Unclassified</Badge>}</td>
                    <td className={cn(cell, 'text-right tabular')}>{num(s.events)}</td>
                    <td className={cn(cell, 'text-right tabular')}>{minutes(s.hours)}</td>
                    <td className={cn(cell, 'text-right')}><Button size="sm" variant="ghost" onClick={() => setOpen(open === s.key ? null : s.key)}>{open === s.key ? 'Hide' : 'History'}</Button></td>
                  </tr>,
                  open === s.key ? (
                    <tr key={`${s.key}-h`}><td colSpan={11}><History text={s.text} /></td></tr>
                  ) : null,
                ];
              })}
              {list.length === 0 && <tr><td colSpan={11} className="px-3 py-3 text-ink-3">{show === 'unclassified' ? 'Every imported description is classified.' : show === 'no-category' ? 'Every classified description has a Six Big Loss category.' : 'No descriptions match.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Standardized reasons"
        description="Editable examples, not fixed rules. Planned or unplanned and the OEE treatment are separate: availability loss lowers Availability; performance loss stays inside operating time; excluded leaves Planned Production Time."
      >
        <div className="mb-3 flex justify-end">
          <Button size="sm" onClick={() => setEditing('new')}><Plus size={12} /> Add reason</Button>
        </div>
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-2xs text-ink-3">
              <tr>{['Reason', 'Code', 'Category', 'Planned', 'In OEE', 'Loss category', 'Department', 'Descriptions', 'Status', ''].map((h) => <th key={h} className={cn(cell, 'text-left font-medium')}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {(reasons.data ?? []).map((r) => (
                <tr key={r.id} className={cn('border-t border-line', !r.active && 'text-ink-3')}>
                  <td className={cell}><span className="inline-flex items-center gap-1.5"><Swatch color={r.color} />{r.name}</span></td>
                  <td className={cn(cell, 'font-mono')}>{r.code}</td>
                  <td className={cell}>{[r.category, r.subcategory].filter(Boolean).join(' › ') || '—'}</td>
                  <td className={cell}><PlannedBadge planned={r.planned} /></td>
                  <td className={cell}>{TREATMENT_LABEL[r.treatment]}</td>
                  <td className={cell}>{r.lossCategory === 'none' && r.descriptions > 0 ? <Badge tone="warn">{LOSS_LABEL[r.lossCategory]}</Badge> : LOSS_LABEL[r.lossCategory]}</td>
                  <td className={cell}>{r.department ?? '—'}</td>
                  <td className={cell}>{num(r.descriptions)}</td>
                  <td className={cell}>{r.active ? <Badge tone="good">Active</Badge> : <Badge>Inactive</Badge>}</td>
                  <td className={cn(cell, 'text-right')}><Button size="sm" variant="ghost" onClick={() => setEditing(r)}>Edit</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SettingsCard>
      {editing && <ReasonDialog key={editing === 'new' ? 'new' : editing.id} reason={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
