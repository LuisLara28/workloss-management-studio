import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, Download, Eye, EyeOff, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Field, Select, TextInput } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { useAppearance, STYLES } from '@/features/appearance/appearance';
import { PrintPreview } from '@/features/reports/PrintPreview';
import { useToast } from '@/features/notifications/toast';
import { useTbpContext, useTbpDocument } from '@/features/tbp/doc';
import { listEvidence } from '@/repositories/evidence.repo';
import { A3_SECTIONS, composeA3, EVIDENCE_SLOTS, sectionColumn, sectionOrder, slotEvidence, type A3Column, type A3Key } from '@/services/a3/compose';
import { saveFile } from '@/services/export';
import { loadReportFonts, type ReportFonts } from '@/services/reports/presentation/fonts-browser';
import { printIdentity, PRINT_STYLES, type PrintStyle } from '@/services/reports/presentation/identity';
import { sceneToPdf } from '@/services/reports/presentation/pdf';
import { cn } from '@/utils/cn';
import { todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';

/** A3 storyboard of an investigation: the TBP story on one page (executive) or as a detailed report. */
export function InvestigationA3Page() {
  const id = Number(useParams().id);
  if (!Number.isInteger(id) || id <= 0) return <p className="p-6 text-sm text-ink-3">This investigation does not exist.</p>;
  return <A3Builder key={id} id={id} />;
}

function A3Builder({ id }: { id: number }) {
  const toast = useToast();
  const { appearance } = useAppearance();
  const { doc, update, state } = useTbpDocument(id);
  const ctx = useTbpContext(id);
  const evidence = useQuery({ queryKey: ['evidence', id], queryFn: async () => listEvidence(await getDb(), id) });
  const [fonts, setFonts] = useState<ReportFonts | null>(null);
  const [mode, setMode] = useState<'executive' | 'detailed'>('executive');
  const initial = (appearance.pdfStyle !== 'active' ? appearance.pdfStyle : appearance.style) as PrintStyle;
  const [style, setStyle] = useState<PrintStyle>(PRINT_STYLES.includes(initial) ? initial : 'glass');
  const [mono, setMono] = useState<'light' | 'dark'>('light');
  useEffect(() => { let alive = true; void loadReportFonts().then((f) => alive && setFonts(f)).catch((e) => toast.error('Fonts not loaded', errorMessage(e))); return () => { alive = false; }; }, [toast]);

  const h = ctx.header.data;
  const input = useMemo(() => (h && doc && ctx.causes.data && ctx.work.data && ctx.categories.data && evidence.data
    ? { header: h, doc, causes: ctx.causes.data, categories: ctx.categories.data, work: ctx.work.data, evidence: evidence.data, today: todayISO() } : null),
  [h, doc, ctx.causes.data, ctx.work.data, ctx.categories.data, evidence.data]);
  const result = useMemo(() => (input && fonts ? composeA3(input, printIdentity(style, mono), fonts.measurer, mode) : null), [input, fonts, style, mono, mode]);

  if (ctx.header.isSuccess && !h) return <p className="p-6 text-sm text-ink-3">This investigation no longer exists.</p>;
  if (!doc || !input) return <div className="mx-auto max-w-[1500px] space-y-3 px-6 pt-4"><Skeleton className="h-12" /><Skeleton className="h-[600px]" /></div>;

  const order = sectionOrder(doc);
  const setA3 = (p: Partial<typeof doc.a3>) => update((d) => ({ ...d, a3: { ...d.a3, ...p } }));
  const move = (k: A3Key, dir: -1 | 1) => {
    const i = order.indexOf(k);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const next = order.slice();
    [next[i], next[j]] = [next[j]!, next[i]!];
    setA3({ order: next });
  };
  const toggle = (k: A3Key) => setA3({ hidden: doc.a3.hidden.includes(k) ? doc.a3.hidden.filter((x) => x !== k) : [...doc.a3.hidden, k] });
  const setColumn = (k: A3Key, c: A3Column) => setA3({ grid: 4, columns: { ...(doc.a3.grid === 4 ? doc.a3.columns : {}), [k]: c } });
  const setEvidence = (slot: string, v: string) => {
    const next = { ...doc.a3.evidence };
    if (v === 'auto') delete next[slot];
    else next[slot] = v === 'none' ? [] : [Number(v)];
    setA3({ evidence: next });
  };
  const exportPdf = async () => {
    if (!result || !fonts) return;
    try {
      const bytes = sceneToPdf(result.scene, fonts.binaries, { subject: `${input.header.code} ${input.header.title}`, author: input.header.ownerName ?? '' });
      await saveFile(`${input.header.code}-${mode === 'executive' ? 'A3' : 'report'}.pdf`, bytes);
    } catch (e) { toast.error('PDF not exported', errorMessage(e)); }
  };
  const charts = (evidence.data ?? []).filter((e) => e.payload.type === 'chart');

  return (
    <div className="mx-auto max-w-[1600px] px-6 pt-3 pb-10">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to={`/investigations/${id}`} className="mb-1 inline-flex items-center gap-1 text-xs text-ink-3 hover:text-ink"><ArrowLeft size={12} /> {input.header.code} workspace</Link>
          <h1 className="text-xl font-semibold tracking-tight text-ink">A3 storyboard</h1>
          <p className="text-xs text-ink-3">Assembled from the TBP steps and their evidence. Edit the content in the workspace; arrange it here.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Output" value={mode} onChange={setMode} options={[{ value: 'executive', label: 'Executive A3' }, { value: 'detailed', label: 'Detailed report' }]} />
          <span className="w-44"><Select value={style} onChange={(e) => setStyle(e.target.value as PrintStyle)} aria-label="Theme">{STYLES.filter((s) => PRINT_STYLES.includes(s as PrintStyle)).map((s) => <option key={s} value={s}>{printIdentity(s).name}</option>)}</Select></span>
          <Segmented label="Paper" value={mono} onChange={setMono} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
          <Button variant="primary" onClick={() => void exportPdf()} disabled={!result}><Download size={13} /> PDF</Button>
        </div>
      </header>
      <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="space-y-3">
          {mode === 'executive' && result?.overflow.length ? (
            <div className="rounded-xl border border-warn/40 bg-warn-soft p-3 text-xs text-warn-ink" role="status">
              <p className="flex items-center gap-1.5 font-medium"><TriangleAlert size={13} /> Does not fit on one page</p>
              <ul className="mt-1 space-y-0.5">{result.overflow.map((o) => <li key={o.section}><span className="font-medium">{o.title}:</span> {o.message}</li>)}</ul>
              <p className="mt-1.5">Shorten the text in the workspace, hide a section, move one to another column, or use the detailed report. Text is never shrunk to fit.</p>
            </div>
          ) : null}
          <div className="rounded-xl border border-line bg-surface p-3">
            <p className="mb-2 text-2xs text-ink-3">Header of the A3</p>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Manager"><TextInput value={doc.clarify.manager ?? ''} onChange={(e) => update((d) => ({ ...d, clarify: { ...d.clarify, manager: e.target.value } }))} /></Field>
              <Field label="Supervisor"><TextInput value={doc.clarify.supervisor ?? ''} onChange={(e) => update((d) => ({ ...d, clarify: { ...d.clarify, supervisor: e.target.value } }))} /></Field>
            </div>
            <p className="mt-1.5 text-2xs text-ink-3">Owner, status and the update date come from the investigation.</p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-3">
            <p className="mb-2 text-2xs text-ink-3">Sections {state === 'saving' ? '· saving…' : ''}</p>
            <ol className="space-y-1">
              {order.map((k, i) => {
                const sec = A3_SECTIONS.find((s) => s.key === k)!;
                const hidden = doc.a3.hidden.includes(k);
                const col = sectionColumn(doc, k);
                return (
                  <li key={k} className={cn('rounded-lg px-2 py-1.5', hidden ? 'opacity-55' : 'bg-surface-2')}>
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="min-w-6 rounded-full bg-surface-3 px-1 text-center text-2xs font-semibold text-ink-2 tabular">{sec.n || '·'}</span>
                      <span className={cn('min-w-0 flex-1 truncate', !hidden && 'font-medium')}>{sec.title}</span>
                      {mode === 'executive' ? (
                        <span className="inline-flex overflow-hidden rounded border border-line text-2xs" role="group" aria-label={`${sec.title} column`}>
                          {([1, 2, 3, 4] as const).map((c) => <button key={c} type="button" aria-label={`Column ${c}`} aria-pressed={col === c} onClick={() => setColumn(k, c)} className={cn('px-1.5 tabular', col === c ? 'bg-surface-3 text-ink' : 'text-ink-3')}>{c}</button>)}
                        </span>
                      ) : null}
                      <button type="button" aria-label={`Move ${sec.title} up`} onClick={() => move(k, -1)} className="rounded p-0.5 text-ink-3 hover:text-ink disabled:opacity-30" disabled={i === 0}><ArrowUp size={12} /></button>
                      <button type="button" aria-label={`Move ${sec.title} down`} onClick={() => move(k, 1)} className="rounded p-0.5 text-ink-3 hover:text-ink disabled:opacity-30" disabled={i === order.length - 1}><ArrowDown size={12} /></button>
                      <button type="button" aria-label={hidden ? `Show ${sec.title}` : `Hide ${sec.title}`} onClick={() => toggle(k)} className="rounded p-0.5 text-ink-3 hover:text-ink">{hidden ? <EyeOff size={12} /> : <Eye size={12} />}</button>
                    </div>
                    {!hidden ? (EVIDENCE_SLOTS[k] ?? []).map((slot) => {
                      const chosen = doc.a3.evidence[slot.slot];
                      const auto = chosen === undefined ? slotEvidence(input, { ...slot }) : [];
                      return (
                        <select key={slot.slot} value={chosen === undefined ? 'auto' : chosen.length ? String(chosen[0]) : 'none'} onChange={(e) => setEvidence(slot.slot, e.target.value)} aria-label={`${slot.label} chart in ${sec.title}`} className="mt-1 w-full rounded border border-line bg-surface px-1.5 py-1 text-2xs text-ink-2">
                          <option value="auto">{slot.label} chart: newest from step {slot.step}{auto[0] ? ` (${auto[0].title.slice(0, 28)})` : ' (none yet)'}</option>
                          <option value="none">{slot.label} chart: none</option>
                          {charts.map((e) => <option key={e.id} value={e.id}>{e.title.slice(0, 60)}</option>)}
                        </select>
                      );
                    }) : null}
                  </li>
                );
              })}
            </ol>
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setA3({ order: [], hidden: [], columns: {}, evidence: {}, grid: undefined })}>Reset layout</Button>
          </div>
        </aside>
        <div className="min-w-0">
          {result ? <div className="h-[calc(100vh-220px)] min-h-[560px]"><PrintPreview scene={result.scene} /></div> : <Skeleton className="h-[600px]" />}
        </div>
      </div>
    </div>
  );
}
