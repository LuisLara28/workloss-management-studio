import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Download, GitCompare, Plus, RefreshCw, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/skeleton';
import { useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { Attachments } from '@/features/improvement/Discussion';
import { useToast } from '@/features/notifications/toast';
import { investigationScope } from '@/features/tbp/doc';
import { Group, StepSection } from '@/features/tbp/ui';
import {
  buildPayload, createEvidence, deleteEvidence, draftFor, evidenceCsv, evidenceJson, listEvidence, recipeOf, scopeOf, updateEvidenceMeta, verifyEvidence,
  type CaptureScope, type Recipe,
} from '@/repositories/evidence.repo';
import type { TbpHeader } from '@/repositories/tbp.repo';
import { saveFile } from '@/services/export';
import { canonical, seriesSummary, SOURCE_LABEL, UNITS, type Evidence, type EvidenceDraft, type Unit } from '@/services/evidence/model';
import { TBP_STEPS, type TbpData } from '@/services/tbp/model';
import { cn } from '@/utils/cn';
import { shiftISO, todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { date } from '@/utils/format';
import { CaptureEvidenceDialog } from './CaptureEvidence';
import { EvidenceChart, EvidenceLegend, fmtUnit } from './EvidenceChart';

const UNIT_LABEL: Record<Unit, string> = { money: '$', pct: '%', number: 'number', hours: 'hours' };

export function investigationCaptureScope(h: TbpHeader, doc: TbpData, atPoint = false): CaptureScope {
  const filter = investigationScope(h, doc);
  const base = [h.programCode, h.machineCode].filter(Boolean).join(' · ') || 'Whole plant';
  const levels = atPoint ? doc.breakdown.levels : [];
  return { filter, levels, label: levels.length ? `${base} › ${levels.map((l) => l.label).join(' › ')}` : base, programCode: h.programCode, machineCode: h.machineCode };
}

export function EvidenceStudio({ h, doc }: { h: TbpHeader; doc: TbpData }) {
  const cfg = useSettings().data?.calcConfig;
  const toast = useToast();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['evidence', h.id], queryFn: async () => listEvidence(await getDb(), h.id) });
  const [capture, setCapture] = useState(false);
  const [measure, setMeasure] = useState(false);
  const [compare, setCompare] = useState(false);
  const [step, setStep] = useState<number | 'all' | 'none'>('all');
  const [busy, setBusy] = useState(false);
  const atPoint = doc.breakdown.levels.length > 0;
  const refresh = () => qc.invalidateQueries({ queryKey: ['evidence', h.id] });

  const baseline = async () => {
    if (!cfg) return;
    setBusy(true);
    try {
      const db = await getDb();
      const sc = investigationCaptureScope(h, doc);
      const end = doc.clarify.baselineTo ?? h.detectionDate;
      sc.filter = { ...sc.filter, from: doc.clarify.baselineFrom ?? shiftISO(end, -91), to: end };
      const split: Recipe = h.programCode && h.machineCode ? { builder: 'breakdown', dimension: 'class', metric: 'net_workloss' } : h.programCode ? { builder: 'breakdown', dimension: 'machine', metric: 'net_workloss' } : { builder: 'breakdown', dimension: 'program', metric: 'net_workloss' };
      const recipes: Recipe[] = [{ builder: 'trend' }, split, { builder: 'breakdown', dimension: 'defect', metric: 'defect_cost' }, { builder: 'breakdown', dimension: 'shift', metric: 'net_workloss' }, { builder: 'downtime' }, { builder: 'oee' }];
      const drafts: EvidenceDraft[] = [];
      for (const r of recipes) {
        const d = await draftFor(db, cfg, sc, r, __APP_VERSION__, undefined);
        if (r.builder === 'trend' || (d.payload.type === 'chart' && d.payload.categories.length)) drafts.push({ ...d, title: `Baseline: ${d.title}` });
      }
      await createEvidence(db, h.id, drafts, 1, `Baseline captured when the investigation started (${date(sc.filter.from)} – ${date(sc.filter.to)}).`);
      await refresh();
      toast.success(`${drafts.length} baseline snapshots captured`, 'Workloss trend and breakdowns, defects, and downtime and OEE where there is data.');
    } catch (e) { toast.error('Baseline not captured', errorMessage(e)); } finally { setBusy(false); }
  };

  const shown = (list.data ?? []).filter((e) => step === 'all' || (step === 'none' ? e.tbpStep == null : e.tbpStep === step));
  return (
    <StepSection
      title="Evidence"
      question="Snapshots of the data as it was when it was captured, with their period, filters and calculation rules. They do not change when new data is imported."
      aside={
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void baseline()} disabled={busy || !cfg}><Camera size={13} /> {busy ? 'Capturing…' : 'Capture baseline (3 months)'}</Button>
          <Button onClick={() => setCapture(true)}><Plus size={13} /> Capture…</Button>
          <Button onClick={() => setMeasure(true)}><Plus size={13} /> Measurement</Button>
          <Button variant={compare ? 'primary' : 'secondary'} onClick={() => setCompare((c) => !c)} disabled={(list.data?.length ?? 0) < 2}><GitCompare size={13} /> Compare</Button>
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {(['all', ...TBP_STEPS.map((s) => s.n), 'none'] as const).map((k) => (
          <button key={k} type="button" onClick={() => setStep(k)} className={cn('rounded-full border px-2.5 py-1', step === k ? 'border-transparent bg-primary text-primary-ink' : 'border-line text-ink-2 hover:border-line-strong')}>
            {k === 'all' ? `All ${list.data?.length ?? ''}` : k === 'none' ? 'No step' : `${k}. ${TBP_STEPS[k - 1]!.short}`}
          </button>
        ))}
      </div>
      {compare && list.data ? <CompareSnapshots items={list.data} /> : null}
      {list.isLoading ? <Skeleton className="h-64" /> : shown.length ? (
        <div className="grid gap-(--gap) 2xl:grid-cols-2">{shown.map((e) => <EvidenceCard key={e.id} e={e} onChanged={refresh} />)}</div>
      ) : (
        <Group><p className="py-6 text-center text-xs text-ink-3">No evidence {step === 'all' ? 'yet' : 'for this filter'}. Start with the three-month baseline, or capture a specific view.</p></Group>
      )}
      <Group title="Files" description="Photos, PDFs, spreadsheets and videos of the investigation.">
        <Attachments type="investigation" id={h.id} />
      </Group>
      {capture ? <CaptureEvidenceDialog open onClose={() => { setCapture(false); void refresh(); }} scope={investigationCaptureScope(h, doc, atPoint)} investigationId={h.id} /> : null}
      {measure ? <MeasurementDialog investigationId={h.id} onClose={() => { setMeasure(false); void refresh(); }} /> : null}
    </StepSection>
  );
}

function EvidenceCard({ e, onChanged }: { e: Evidence; onChanged: () => void }) {
  const cfg = useSettings().data?.calcConfig;
  const toast = useToast();
  const intact = useQuery({ queryKey: ['evidence-intact', e.id, e.sha256], queryFn: () => verifyEvidence(e) });
  const [view, setView] = useState<'snapshot' | 'check' | 'live'>('snapshot');
  const [confirm, setConfirm] = useState(false);
  const recipe = recipeOf(e);
  const scope = scopeOf(e);
  const live = useQuery({
    queryKey: ['evidence-live', e.id, view],
    enabled: view !== 'snapshot' && Boolean(cfg && recipe && scope),
    queryFn: async () => {
      const s = scope!;
      const filter = view === 'live' ? { ...s.filter, to: todayISO(), from: shiftISO(todayISO(), -Math.round((Date.parse(s.filter.to) - Date.parse(s.filter.from)) / 86400000)) } : s.filter;
      return buildPayload(await getDb(), cfg!, { ...s, filter }, recipe!, e.context);
    },
  });
  const same = live.data && view === 'check' ? canonical(live.data.payload) === canonical(e.payload) : null;
  const meta = async (p: Parameters<typeof updateEvidenceMeta>[2]) => {
    try { await updateEvidenceMeta(await getDb(), e.id, p); onChanged(); } catch (err) { toast.error('Not saved', errorMessage(err)); }
  };
  const exportFile = async (kind: 'json' | 'csv') => {
    const name = `${e.title.replace(/[^\w.-]+/g, '_').slice(0, 60)}.${kind}`;
    try { await saveFile(name, new TextEncoder().encode(kind === 'json' ? evidenceJson(e) : evidenceCsv(e))); } catch (err) { toast.error('Not exported', errorMessage(err)); }
  };
  const summary = seriesSummary(view === 'snapshot' || !live.data ? e.payload : live.data.payload);
  const snapSummary = seriesSummary(e.payload);
  return (
    <article className="rounded-xl border border-line bg-surface p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <input defaultValue={e.title} onBlur={(ev) => { if (ev.target.value.trim() && ev.target.value !== e.title) void meta({ title: ev.target.value }); }} aria-label="Title" className="w-full truncate rounded bg-transparent text-[13px] font-medium text-ink outline-none focus:bg-surface-2" />
          <p className="mt-0.5 text-2xs text-ink-3">
            {SOURCE_LABEL[e.source]} · captured {date(e.capturedAt.slice(0, 10))} {e.capturedAt.slice(11, 16)} UTC{e.periodFrom ? ` · data ${date(e.periodFrom)} – ${date(e.periodTo!)}` : ''}{e.context.scope ? ` · ${e.context.scope}` : ''}
          </p>
        </div>
        <span title={`SHA-256 ${e.sha256}`} className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs font-medium', intact.data === false ? 'bg-bad-soft text-bad-ink' : 'bg-good-soft text-good-ink')}>
          {intact.data === false ? <><ShieldAlert size={11} /> Altered</> : <><ShieldCheck size={11} /> Intact</>}
        </span>
      </header>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="w-44">
          <Select value={e.tbpStep ?? ''} onChange={(ev) => void meta({ tbpStep: ev.target.value ? Number(ev.target.value) : null })} aria-label="Step">
            <option value="">No step</option>
            {TBP_STEPS.map((t) => <option key={t.n} value={t.n}>{t.n}. {t.short}</option>)}
          </Select>
        </span>
        {recipe && scope ? (
          <span className="inline-flex overflow-hidden rounded-md border border-line text-2xs">
            {(['snapshot', 'check', 'live'] as const).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)} className={cn('px-2 py-1', view === v ? 'bg-surface-3 text-ink' : 'text-ink-3 hover:text-ink')}>
                {v === 'snapshot' ? 'As captured' : v === 'check' ? 'Same period, today' : 'Live, to today'}
              </button>
            ))}
          </span>
        ) : null}
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => void exportFile('csv')} aria-label="Export CSV"><Download size={12} /> CSV</Button>
        <Button size="sm" variant="ghost" onClick={() => void exportFile('json')} aria-label="Export JSON"><Download size={12} /> JSON</Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirm(true)} aria-label="Remove evidence"><Trash2 size={12} /></Button>
      </div>
      <div className="mt-3">
        {view === 'snapshot' ? <EvidenceChart payload={e.payload} /> : live.isLoading ? <Skeleton className="h-52" /> : live.data ? <EvidenceChart payload={live.data.payload} /> : <p className="text-xs text-ink-3">Not available.</p>}
        <div className="mt-1"><EvidenceLegend payload={e.payload} /></div>
      </div>
      {view === 'check' && same !== null ? (
        <p className={cn('mt-2 flex items-center gap-1.5 text-xs', same ? 'text-good-ink' : 'text-warn-ink')}>
          <RefreshCw size={12} /> {same ? 'Rebuilt from today\'s data, this period gives exactly the captured result.' : 'Today\'s data for the same period differs from the snapshot (re-imported or corrected data). The snapshot keeps what was seen at capture.'}
        </p>
      ) : null}
      {view === 'live' ? <p className="mt-2 text-xs text-ink-3">Live view: same scope and length, ending today. It is not stored.</p> : null}
      {summary.length ? (
        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs">
          {summary.map((s, i) => (
            <div key={s.name}>
              <dt className="inline text-ink-3">{s.name} </dt>
              <dd className="tabular inline font-medium text-ink">{fmtUnit(s.value, s.unit)}</dd>
              {view !== 'snapshot' && snapSummary[i] && snapSummary[i]!.value !== s.value ? <dd className="tabular inline text-ink-3"> (captured {fmtUnit(snapSummary[i]!.value, s.unit)})</dd> : null}
            </div>
          ))}
        </dl>
      ) : null}
      {e.context.orders?.length ? <p className="mt-2 text-2xs text-ink-3">Top orders: {e.context.orders.join(', ')}</p> : null}
      <TextArea defaultValue={e.annotation ?? ''} onBlur={(ev) => { if ((ev.target.value || null) !== e.annotation) void meta({ annotation: ev.target.value }); }} rows={2} className="mt-3" placeholder="Annotation: what this shows" aria-label="Annotation" />
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Remove this evidence?" description="The snapshot is deleted from the investigation; the removal is recorded in its history with the snapshot's hash."
        footer={<><Button onClick={() => setConfirm(false)}>Keep it</Button><Button variant="danger" onClick={async () => { try { await deleteEvidence(await getDb(), e.id); setConfirm(false); onChanged(); } catch (err) { toast.error('Not removed', errorMessage(err)); } }}>Remove</Button></>} />
    </article>
  );
}

function CompareSnapshots({ items }: { items: Evidence[] }) {
  const charts = items.filter((e) => e.payload.type !== 'table');
  const [a, setA] = useState<number>(charts[charts.length - 1]?.id ?? 0);
  const [b, setB] = useState<number>(charts[0]?.id ?? 0);
  const A = charts.find((e) => e.id === a);
  const B = charts.find((e) => e.id === b);
  const rows = useMemo(() => {
    if (!A || !B) return [];
    const sb = new Map(seriesSummary(B.payload).map((s) => [s.name, s]));
    return seriesSummary(A.payload).filter((s) => sb.has(s.name)).map((s) => ({ name: s.name, unit: s.unit, a: s.value, b: sb.get(s.name)!.value }));
  }, [A, B]);
  const pick = (v: number, set: (n: number) => void, label: string) => (
    <Field label={label}><Select value={v} onChange={(e) => set(Number(e.target.value))}>{charts.map((e) => <option key={e.id} value={e.id}>{date(e.capturedAt.slice(0, 10))} · {e.title}</option>)}</Select></Field>
  );
  return (
    <Group title="Before and after" description="Two snapshots side by side. A difference over time is not by itself proof that a countermeasure caused it.">
      <div className="grid gap-3 md:grid-cols-2">{pick(a, setA, 'Before')}{pick(b, setB, 'After')}</div>
      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        {[A, B].map((e, i) => e ? <div key={i} className="rounded-lg border border-line p-3"><p className="mb-1 text-2xs text-ink-3">{i ? 'After' : 'Before'} · {e.periodFrom ? `${date(e.periodFrom)} – ${date(e.periodTo!)}` : ''}</p><EvidenceChart payload={e.payload} height={190} /></div> : null)}
      </div>
      {rows.length ? (
        <table className="mt-3 w-full max-w-xl text-xs">
          <thead className="text-left text-2xs text-ink-3"><tr><th className="py-1 font-normal" /><th className="px-2 text-right font-normal">Before</th><th className="px-2 text-right font-normal">After</th><th className="px-2 text-right font-normal">Change</th></tr></thead>
          <tbody className="tabular">{rows.map((r) => <tr key={r.name} className="border-t border-line"><td className="py-1">{r.name}</td><td className="px-2 text-right">{fmtUnit(r.a, r.unit)}</td><td className="px-2 text-right">{fmtUnit(r.b, r.unit)}</td><td className="px-2 text-right">{r.a != null && r.b != null ? fmtUnit(r.b - r.a, r.unit) : '—'}</td></tr>)}</tbody>
        </table>
      ) : <p className="mt-3 text-xs text-ink-3">These two snapshots have no figures in common to compare.</p>}
    </Group>
  );
}

function MeasurementDialog({ investigationId, onClose }: { investigationId: number; onClose: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<{ label: string; value: string; unit: Unit; note: string }[]>([{ label: '', value: '', unit: 'number', note: '' }]);
  const [title, setTitle] = useState('');
  const [step, setStep] = useState<number | ''>('');
  const [on, setOn] = useState(todayISO());
  const valid = title.trim() && items.every((i) => i.label.trim() && i.value.trim() !== '' && Number.isFinite(Number(i.value)));
  const save = async () => {
    try {
      await createEvidence(await getDb(), investigationId, [{
        title: title.trim(), source: 'measurement', periodFrom: on, periodTo: on, context: { appVersion: __APP_VERSION__, note: 'Recorded by hand' },
        payload: { type: 'kpi', items: items.map((i) => ({ label: i.label.trim(), value: Number(i.value) / (i.unit === 'pct' ? 100 : 1), unit: i.unit, ...(i.note.trim() ? { note: i.note.trim() } : {}) })) },
      }], step === '' ? null : step);
      onClose();
    } catch (e) { toast.error('Not saved', errorMessage(e)); }
  };
  return (
    <Dialog open onClose={onClose} title="Measurement" description="Values measured at the process (temperatures, tensions, gauge readings…), kept as evidence like any snapshot." className="w-[680px]!"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!valid} onClick={() => void save()}>Save</Button></>}>
      <div className="grid gap-3 md:grid-cols-[1fr_150px_150px]">
        <Field label="Title"><TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Laminator zone temperatures, night shift" /></Field>
        <Field label="Measured on"><TextInput type="date" value={on} onChange={(e) => setOn(e.target.value)} /></Field>
        <Field label="Step"><Select value={step} onChange={(e) => setStep(e.target.value ? Number(e.target.value) : '')}><option value="">Any</option>{TBP_STEPS.map((t) => <option key={t.n} value={t.n}>{t.n}. {t.short}</option>)}</Select></Field>
      </div>
      <ul className="mt-3 space-y-2">
        {items.map((it, i) => (
          <li key={i} className="grid gap-2 md:grid-cols-[1fr_110px_100px_1fr]">
            <TextInput value={it.label} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder="What" aria-label="What" />
            <TextInput value={it.value} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} placeholder="Value" inputMode="decimal" aria-label="Value" className="tabular" />
            <Select value={it.unit} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, unit: e.target.value as Unit } : x)))} aria-label="Unit">{UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</Select>
            <TextInput value={it.note} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} placeholder="Method or instrument" aria-label="Note" />
          </li>
        ))}
      </ul>
      <Button size="sm" variant="ghost" className="mt-2" onClick={() => setItems([...items, { label: '', value: '', unit: 'number', note: '' }])} disabled={items.length >= 12}><Plus size={12} /> Another value</Button>
    </Dialog>
  );
}
