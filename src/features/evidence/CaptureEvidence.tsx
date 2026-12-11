import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/skeleton';
import { useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { createEvidence, draftFor, type CaptureScope, type Recipe } from '@/repositories/evidence.repo';
import { listInvestigations } from '@/repositories/investigations.repo';
import { DIMENSION_LABEL, TBP_STEPS, type BreakdownDimension } from '@/services/tbp/model';
import { errorMessage } from '@/utils/errors';
import { EvidenceChart, EvidenceLegend } from './EvidenceChart';

export const RECIPE_OPTIONS: { value: string; label: string; recipe: Recipe }[] = [
  { value: 'trend', label: 'Weekly Workloss (Net Workloss and Workloss %)', recipe: { builder: 'trend' } },
  ...(['machine', 'program', 'class', 'shift', 'supervisor', 'leader', 'stock_item', 'flame_setup', 'order'] as BreakdownDimension[]).map((d) => ({ value: `wl-${d}`, label: `Net Workloss by ${DIMENSION_LABEL[d].toLowerCase()}`, recipe: { builder: 'breakdown' as const, dimension: d, metric: 'net_workloss' as const } })),
  { value: 'defects', label: 'Defect cost by defect', recipe: { builder: 'breakdown', dimension: 'defect', metric: 'defect_cost' } },
  { value: 'downtime', label: 'Downtime by reason', recipe: { builder: 'downtime' } },
  { value: 'oee', label: 'OEE by week (Flame)', recipe: { builder: 'oee' } },
];
const keyOf = (r: Recipe) => RECIPE_OPTIONS.find((o) => JSON.stringify(o.recipe) === JSON.stringify(r))?.value ?? 'trend';

/**
 * Capture a snapshot of a view into an investigation: what it shows now, with the context to trust it later. Used from
 * the TBP workspace and from analysis pages ("Add to investigation").
 */
export function CaptureEvidenceDialog({ open, onClose, scope, recipe, investigationId, step }: { open: boolean; onClose: () => void; scope: CaptureScope; recipe?: Recipe; investigationId?: number; step?: number | null }) {
  const cfg = useSettings().data?.calcConfig;
  const toast = useToast();
  const qc = useQueryClient();
  const [what, setWhat] = useState(keyOf(recipe ?? { builder: 'trend' }));
  const [from, setFrom] = useState(scope.filter.from);
  const [to, setTo] = useState(scope.filter.to);
  const [inv, setInv] = useState<number | ''>(investigationId ?? '');
  const [tbp, setTbp] = useState<number | ''>(step ?? '');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setFrom(scope.filter.from); setTo(scope.filter.to); setTitle(''); setNote(''); } }, [open, scope.filter.from, scope.filter.to]);
  const invs = useQuery({ queryKey: ['investigations', 'open-for-evidence'], enabled: open && investigationId === undefined, queryFn: async () => listInvestigations(await getDb(), { openOnly: true }) });
  const chosen = RECIPE_OPTIONS.find((o) => o.value === what)!.recipe;
  const s: CaptureScope = { ...scope, filter: { ...scope.filter, from, to } };
  const draft = useQuery({
    queryKey: ['evidence-draft', what, s.filter, s.levels, s.label],
    enabled: open && Boolean(cfg) && from <= to,
    queryFn: async () => draftFor(await getDb(), cfg!, s, chosen, __APP_VERSION__),
  });
  const save = async () => {
    if (!draft.data || inv === '') return;
    setBusy(true);
    try {
      await createEvidence(await getDb(), inv, [{ ...draft.data, title: title.trim() || draft.data.title }], tbp === '' ? null : tbp, note);
      await qc.invalidateQueries({ queryKey: ['evidence', inv] });
      toast.success('Evidence captured', 'Saved with its period, filters and calculation rules. It will not change when new data is imported.');
      onClose();
    } catch (e) { toast.error('Not captured', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Capture evidence"
      description={`Scope: ${scope.label}`}
      className="w-[760px]!"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || !draft.data || inv === ''} onClick={() => void save()}>{busy ? 'Saving…' : 'Save evidence'}</Button></>}
    >
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="What" className="md:col-span-2">
          <Select value={what} onChange={(e) => setWhat(e.target.value)}>{RECIPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>
        </Field>
        <Field label="From"><TextInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><TextInput type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        {investigationId === undefined ? (
          <Field label="Investigation" className="md:col-span-2">
            <Select value={inv} onChange={(e) => setInv(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Choose…</option>
              {(invs.data ?? []).map((i) => <option key={i.id} value={i.id}>{i.code} {i.title}</option>)}
            </Select>
          </Field>
        ) : null}
        <Field label="For step" className={investigationId === undefined ? 'md:col-span-2' : 'md:col-span-4'}>
          <Select value={tbp} onChange={(e) => setTbp(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Any</option>
            {TBP_STEPS.map((t) => <option key={t.n} value={t.n}>{t.n}. {t.short}</option>)}
          </Select>
        </Field>
        <Field label="Title" className="md:col-span-4"><TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder={draft.data?.title ?? ''} /></Field>
      </div>
      <div className="mt-3 rounded-lg border border-line p-3">
        {draft.isLoading || !cfg ? <Skeleton className="h-52" /> : draft.isError ? <p className="text-xs text-bad">{errorMessage(draft.error)}</p> : draft.data ? <><EvidenceChart payload={draft.data.payload} height={200} /><div className="mt-1"><EvidenceLegend payload={draft.data.payload} /></div></> : null}
      </div>
      <Field label="Annotation" className="mt-3"><TextArea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="What this shows and why it matters for the investigation" /></Field>
    </Dialog>
  );
}

/** "Add to investigation" for a chart on an analysis page. */
export function CaptureEvidenceButton({ scope, recipe, label = 'Add to investigation' }: { scope: CaptureScope; recipe: Recipe; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}><Camera size={12} /> {label}</Button>
      {open ? <CaptureEvidenceDialog open onClose={() => setOpen(false)} scope={scope} recipe={recipe} /> : null}
    </>
  );
}
