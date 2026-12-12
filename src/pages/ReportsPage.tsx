import { useTheme } from '@/features/theme/theme';
import { useAppearance } from '@/features/appearance/appearance';
import { usePageSession } from '@/hooks/use-page-session';
import { useQuery } from '@tanstack/react-query';
import { Download, FileText } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useBounds, useMasterData, useSettings } from '@/app/queries';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Field, Select, TextArea, TextInput } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { useFilters } from '@/features/filters/filters-context';
import { useImprovementPanel } from '@/features/improvement/improvement-panel';
import { useStartInvestigation } from '@/features/investigations/start-investigation';
import { useToast } from '@/features/notifications/toast';
import { ReportPreview } from '@/features/reports/ReportPreview';
import { PrintOptionsPanel } from '@/features/reports/PrintOptionsPanel';
import { PrintPreview } from '@/features/reports/PrintPreview';
import { useReportScene } from '@/features/reports/use-report-scene';
import { useA3Scene } from '@/features/reports/use-a3-scene';
import { listInvestigations } from '@/repositories/investigations.repo';
import { listProjects } from '@/repositories/projects.repo';
import type { ReportSubject } from '@/services/reports/builders-extra';
import { Segmented } from '@/components/ui/segmented';
import { reportScenePdf } from '@/services/reports/presentation/compose';
import { resolvePrintOptions } from '@/services/reports/presentation/options';
import { useTargets } from '@/features/targets/use-targets';
import { saveFile } from '@/services/export';
import { DEFAULT_REPORT_PRIORITY, type ReportPriority } from '@/services/reports/priority';
import { buildReport, defaultDailyRollingEnd, reportPeriod } from '@/services/reports/builders';
import { REPORT_INFO, REPORT_KINDS, REPORT_SUBJECT, type Drill, type Report, type ReportKind } from '@/services/reports/model';
import type { ExecutiveOptions } from '@/services/executive.service';
import { cn } from '@/utils/cn';
import { shiftISO, todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { date } from '@/utils/format';

/** Headings that start each group of the report list. */
const REPORT_GROUP_START: Partial<Record<ReportKind, string>> = { daily: 'Workloss', program: 'Programs', oee: 'Productivity', investigation: 'Improvement' };

export function ReportsPage() {
  const {appearance} = useAppearance();
  const { resolved: workspaceMode } = useTheme();
  const settings = useSettings();
  const bounds = useBounds();
  const targets = useTargets();
  const master = useMasterData();
  const { filters } = useFilters();
  const toast = useToast();
  const [priority,setPriority]=usePageSession<ReportPriority>('reports.priority',DEFAULT_REPORT_PRIORITY);
  const [kind, setKind] = usePageSession<ReportKind>('reports.kind', 'weekly');
  const [day, setDay] = usePageSession('reports.day', '');
  const [rollingOverride, setRollingOverride] = usePageSession<{reportDate:string; end:string} | null>('reports.rollingOverride', null);
  const automaticRollingEnd = defaultDailyRollingEnd(day, bounds.data?.lastDate ?? null, bounds.data?.lastReportDate ?? null, todayISO());
  const rollingEndDate = kind === 'daily' ? (rollingOverride?.reportDate === day ? rollingOverride.end : automaticRollingEnd) : day;
  const [title, setTitle] = usePageSession('reports.title', '');
  const [plant, setPlant] = usePageSession('reports.plant', '');
  const [author, setAuthor] = usePageSession('reports.author', '');
  const [notes, setNotes] = usePageSession('reports.notes', '');
  const [excludedByKind, setExcludedByKind] = usePageSession<Partial<Record<ReportKind, string[]>>>('reports.excluded', {});
  const excluded = useMemo(() => excludedByKind[kind] ?? [], [excludedByKind, kind]);
  const [busy, setBusy] = useState<string | null>(null);
  /** Executive Summary: machine and classes under review (largest machine, all classes by default). */
  const [exec, setExec] = usePageSession<ExecutiveOptions>('reports.exec', { machineId: null, classIds: [] });
  /** Program, programs, investigation or project of the single-subject reports (kept per session). */
  const [subject, setSubject] = usePageSession<Required<ReportSubject>>('reports.subject', { programId: null, programIds: [], investigationId: null, projectId: null });
  const subjectKind = REPORT_SUBJECT[kind];
  const investigationsList = useQuery({ queryKey: ['investigations', 'report-subject'], enabled: subjectKind === 'investigation', queryFn: async () => listInvestigations(await getDb(), {}) });
  const projectsList = useQuery({ queryKey: ['projects', 'report-subject'], enabled: subjectKind === 'project', queryFn: async () => listProjects(await getDb(), {}) });
  const panel = useImprovementPanel();
  const startInvestigation = useStartInvestigation();

  // Default report date: the latest production date, or today when nothing has been imported yet.
  useEffect(() => {
    if (!day && bounds.data) setDay(bounds.data.lastDate ?? todayISO());
  }, [bounds.data, day]);
  useEffect(() => {
    if (settings.data) {
      setPlant((p) => p || settings.data.plantName);
      setAuthor((a) => a || settings.data.reportAuthor);
    }
  }, [settings.data]);

  const cfg = settings.data?.calcConfig;
  const selection = filters ? { machineIds: filters.machineIds, programIds: filters.programIds, classIds: filters.classIds } : null;
  const q = useQuery({
    queryKey: ['report', kind, day, rollingEndDate, selection, cfg, targets.data, settings.data?.fiscalYearStartMonth, kind === 'executive' ? exec : null, priority, bounds.data?.lastDate, subjectKind ? subject : null],
    enabled: Boolean(cfg && targets.data && selection && (day || !REPORT_INFO[kind].usesDate)),
    queryFn: async () =>
      buildReport(
        {
          db: await getDb(),
          filter: { from: day || todayISO(), to: day || todayISO(), ...selection! },
          cfg: cfg!,
          targets: targets.data!,
          latestProductionDate: bounds.data?.lastDate ?? null,
          today: todayISO(),
          fiscalYearStartMonth: settings.data!.fiscalYearStartMonth,
        },
        { kind, date: day || todayISO(), rollingEndDate: kind === 'daily' ? rollingEndDate || undefined : undefined, header: { title: '', plant: '', author: '', notes: '' }, executive: exec, priority, subject },
      ),
  });

  const report: Report | null = useMemo(() => {
    if (!q.data || q.isError || q.isFetching) return null;
    return {
      ...q.data,
      header: { ...q.data.header, title: title.trim() || q.data.header.title, plant: plant.trim(), author: author.trim(), notes: notes.trim() },
      sections: q.data.sections.filter((s) => !excluded.includes(s.id)),
    };
  }, [q.data, q.isError, q.isFetching, title, plant, author, notes, excluded, kind]);

  const selectionText = useMemo(() => {
    if (!selection || !master.data) return '';
    const names = (ids: number[], list: { id: number; code: string }[]) => list.filter((x) => ids.includes(x.id)).map((x) => x.code).join(', ');
    const parts = [
      selection.machineIds.length ? `Machines ${names(selection.machineIds, master.data.machines)}` : '',
      selection.programIds.length ? `Programs ${names(selection.programIds, master.data.programs)}` : '',
      selection.classIds.length ? `Classes ${names(selection.classIds, master.data.classes)}` : '',
    ].filter(Boolean);
    return parts.length ? parts.join('; ') : 'All machines, programs and classes';
  }, [selection, master.data]);

  const onDrill = (d: Drill) => {
    if (d.type === 'machine') setExec({ machineId: d.id, classIds: [] });
    else if (d.type === 'class') setExec((e) => ({ ...e, classIds: e.classIds?.includes(d.id) ? e.classIds.filter((c) => c !== d.id) : [...(e.classIds ?? []), d.id] }));
    else if (d.type === 'investigation') panel.openInvestigation(d.id);
    else {
      const program = master.data?.programs.find((p) => p.id === d.programId)?.code ?? 'Program';
      startInvestigation({
        title: `Recurrent defect on ${program}`,
        context: `From the Executive Summary, ${date(d.from, 'MMM d')} – ${date(d.to, 'MMM d, yyyy')}`,
        programId: d.programId,
        machineId: d.machineId,
        defectId: d.defectId,
        recurrence: 'recurrent',
        sourceType: 'defect',
        period: { from: d.from, to: d.to },
      });
    }
  };
  // Machine and class navigation of the Executive Summary, read from its own drill-down sections.
  const execNav = useMemo(() => {
    if (kind !== 'executive' || !q.data) return null;
    const pick = (id: string) => {
      const s = q.data!.sections.find((x) => x.id === id);
      return s && s.kind === 'bars' ? s.items : [];
    };
    return { machines: pick('machines'), classes: pick('classes') };
  }, [kind, q.data]);

  // One printable report feeds the print preview, the PDF, Excel and CSV.
  const printable: Report | null = useMemo(() => (report ? { ...report, header: { ...report.header, filters: REPORT_INFO[kind].usesDate ? selectionText : report.header.filters } } : null), [report, kind, selectionText]);
  const printOptions = useMemo(() => resolvePrintOptions(appearance, { mode: appearance.pdfMode === 'active' ? workspaceMode : appearance.pdfMode }), [appearance, workspaceMode]);
  const reportScene = useReportScene(kind === 'a3' ? null : printable, q.data?.sections, printOptions);
  const a3 = useA3Scene(kind === 'a3' ? subject.investigationId : null, printOptions);
  const print = kind === 'a3' ? a3 : reportScene;
  const [view, setView] = usePageSession<'print' | 'data'>('reports.view', 'print');

  const exportAs = async (ext: 'pdf' | 'xlsx' | 'csv') => {
    if (!printable || q.isFetching || q.isError) return;
    setBusy(ext);
    try {
      const current = printable;
      if (ext === 'pdf' && (!print.scene || !print.fonts)) throw new Error(print.error ?? 'The print preview is still being prepared. Try again in a moment.');
      const bytes =
        ext === 'pdf'
          ? reportScenePdf(print.scene!, print.fonts!.binaries, current)
          : ext === 'xlsx'
            ? (await import('@/services/reports/render-tabular')).reportToXlsx(current)
            : (await import('@/services/reports/render-tabular')).reportToCsv(current);
      const period = current.header.period ? `${current.header.period.from}_${current.header.period.to}` : todayISO();
      const saved = await saveFile(`${REPORT_INFO[kind].label.replace(/[^A-Za-z0-9]+/g, '_')}_${period}.${ext}`, bytes);
      if (saved) toast.success('Report exported', saved);
    } catch (e) {
      toast.error('Export failed', errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const period = reportPeriod(kind, day || todayISO());
  const allSections = q.data?.sections ?? [];

  return (
    <div className="mx-auto grid max-w-[1700px] grid-cols-1 gap-(--gap) px-6 pt-4 pb-10 xl:grid-cols-[22rem_minmax(0,1fr)]">
      <aside className="space-y-(--gap)">
        <section className="rounded-xl border border-line bg-surface p-3 shadow-card">
          <h2 className="label-meta mb-2 px-1">Report</h2>
          <div role="radiogroup" aria-label="Report type" className="space-y-1">
            {REPORT_KINDS.map((k) => (
              <div key={k}>
              {REPORT_GROUP_START[k] ? <p className="px-2.5 pt-2 pb-0.5 text-2xs font-medium text-ink-3">{REPORT_GROUP_START[k]}</p> : null}
              <button
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={cn('w-full rounded-lg px-2.5 py-2 text-left', kind === k ? 'bg-surface-3' : 'hover:bg-surface-2')}
              >
                <span className="flex items-center gap-2 text-[13px] font-medium">
                  <span className={cn('h-1.5 w-1.5 rounded-full', kind === k ? 'bg-accent-strong' : 'bg-line-strong')} />
                  {REPORT_INFO[k].label}
                </span>
                {k === kind ? <span className="mt-0.5 block pl-3.5 text-2xs text-ink-3">{REPORT_INFO[k].text}</span> : null}
              </button>
              </div>
            ))}
          </div>
        </section>
        {subjectKind ? (
          <section className="space-y-3 rounded-xl border border-line bg-surface p-4 shadow-card">
            <h2 className="label-meta">{subjectKind === 'programs' ? 'Programs' : subjectKind === 'program' ? 'Program' : subjectKind === 'investigation' ? 'Investigation' : 'Project'}</h2>
            {subjectKind === 'program' ? (
              <Select value={subject.programId ?? ''} onChange={(e) => setSubject({ ...subject, programId: e.target.value ? Number(e.target.value) : null })} aria-label="Program">
                <option value="">Choose a program…</option>
                {(master.data?.programs ?? []).map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
              </Select>
            ) : null}
            {subjectKind === 'programs' ? (
              <div className="space-y-2">
                <Select value="" onChange={(e) => { const id = Number(e.target.value); if (id && !subject.programIds.includes(id) && subject.programIds.length < 6) setSubject({ ...subject, programIds: [...subject.programIds, id] }); }} aria-label="Add a program" disabled={subject.programIds.length >= 6}>
                  <option value="">{subject.programIds.length >= 6 ? 'Six programs chosen' : 'Add a program…'}</option>
                  {(master.data?.programs ?? []).filter((p) => !subject.programIds.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
                </Select>
                <div className="flex flex-wrap gap-1.5">
                  {subject.programIds.map((id) => (
                    <button key={id} type="button" onClick={() => setSubject({ ...subject, programIds: subject.programIds.filter((x) => x !== id) })} className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-xs hover:border-line-strong" aria-label={`Remove ${master.data?.programs.find((p) => p.id === id)?.code}`}>
                      {master.data?.programs.find((p) => p.id === id)?.code ?? id} ×
                    </button>
                  ))}
                </div>
                <p className="text-2xs text-ink-3">Two to six programs, same period and filters.</p>
              </div>
            ) : null}
            {subjectKind === 'investigation' ? (
              <Select value={subject.investigationId ?? ''} onChange={(e) => setSubject({ ...subject, investigationId: e.target.value ? Number(e.target.value) : null })} aria-label="Investigation">
                <option value="">Choose an investigation…</option>
                {(investigationsList.data ?? []).map((i) => <option key={i.id} value={i.id}>{i.code} {i.title}</option>)}
              </Select>
            ) : null}
            {subjectKind === 'project' ? (
              <Select value={subject.projectId ?? ''} onChange={(e) => setSubject({ ...subject, projectId: e.target.value ? Number(e.target.value) : null })} aria-label="Project">
                <option value="">Choose a project…</option>
                {(projectsList.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
              </Select>
            ) : null}
            {kind === 'a3' ? <p className="text-2xs text-ink-3">The print preview and PDF are the investigation's A3 storyboard (arranged in its A3 page); Excel and CSV list the investigation data.</p> : null}
          </section>
        ) : null}
        <section className="space-y-3 rounded-xl border border-line bg-surface p-4 shadow-card">
          <h2 className="label-meta">Header and period</h2>
          {REPORT_INFO[kind].usesDate ? (
            <Field label="Report date" hint={period ? `Covers ${date(period.from, 'MMM d')} – ${date(period.to, 'MMM d, yyyy')}` : undefined}>
              <TextInput type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            </Field>
          ) : (
            <p className="text-xs text-ink-3">Status report: shows records as they are today.</p>
          )}
          {kind === 'daily' && day ? (
            <div className="space-y-1">
              <Field label="Rolling 28 days end date" hint={rollingEndDate ? `Covers ${date(shiftISO(rollingEndDate,-27), 'MMM d')} – ${date(rollingEndDate, 'MMM d, yyyy')}. Daily figures retain the report date.` : undefined}>
                <TextInput type="date" value={rollingEndDate} max={todayISO()} onChange={(e) => setRollingOverride(e.target.value ? {reportDate:day,end:e.target.value} : null)} />
              </Field>
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" onClick={() => setRollingOverride(null)}>Use automatic Cognos cutoff</Button>
                <Button size="sm" variant="ghost" onClick={() => setRollingOverride({reportDate:day,end:day})}>Use report date</Button>
              </div>
              <p className="text-2xs text-ink-3">{rollingOverride?.reportDate === day ? 'Manual cutoff.' : 'Automatic: latest daily report ends one calendar day before the latest Cognos extraction; historical reports use their report date.'} Adjust to match the last RunDate in the source summary, including zero-cost days.</p>
            </div>
          ) : null}
          <Field label="Title">
            <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder={REPORT_INFO[kind].label} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Plant">
              <TextInput value={plant} onChange={(e) => setPlant(e.target.value)} />
            </Field>
            <Field label="Prepared by">
              <TextInput value={author} onChange={(e) => setAuthor(e.target.value)} />
            </Field>
          </div>
          <Field label="Notes">
            <TextArea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Shown under the title" />
          </Field>
          {REPORT_INFO[kind].usesDate ? <p className="text-2xs text-ink-3">Filters from the Overview filter bar: {selectionText}.</p> : null}
        </section>
        {['daily','weekly','monthly','rolling_28','program_trend'].includes(kind) && <section className="space-y-3 rounded-xl border border-line bg-surface p-4 shadow-card">
          <h2 className="label-meta">Investigation focus</h2>
          <p className="text-xs text-ink-3">Positive Net WL: both loss and share thresholds, or material included defect cost. Maximum five programs. Financial totals never change.</p>
          {([{key:'minNet',label:'Minimum Net WL ($)',factor:1,max:undefined},{key:'minPositiveShare',label:'Minimum positive-loss share (%)',factor:100,max:100},{key:'minDefect',label:'Minimum included defect cost ($)',factor:1,max:undefined},{key:'minIndividualDefect',label:'Minimum individual defect ($)',factor:1,max:undefined}] as const).map(k=><Field key={k.key} label={k.label}><TextInput type="number" min={0} max={k.max} step={k.factor===100?0.1:1} value={priority[k.key]*k.factor} onChange={e=>{const n=e.currentTarget.valueAsNumber;if(Number.isFinite(n)&&n>=0&&(k.max===undefined||n<=k.max))setPriority(p=>({...p,[k.key]:n/k.factor}));}}/></Field>)}
          <Button variant="ghost" size="sm" onClick={()=>setPriority(DEFAULT_REPORT_PRIORITY)}>Reset focus rules</Button>
          <p className="text-2xs text-ink-3">Applies to these four Workloss reports during this session. Executive Summary retains its separate recurrence rules.</p>
        </section>}
        <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
          <h2 className="label-meta mb-2">PDF layout</h2>
          <PrintOptionsPanel compact />
          <p className="mt-2 text-2xs text-ink-3">Saved with your Appearance settings. The preview shows the exact pages of the PDF.</p>
        </section>
        <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
          <h2 className="label-meta mb-2">Sections</h2>
          {['daily','weekly','monthly','rolling_28','program_trend'].includes(kind) && <p className="mb-2 text-2xs text-ink-3">The Executive profile prints the summary, loss drivers and program review; the Detailed profile adds the remaining selected sections. Excel and CSV always list every selected section.</p>}
          {allSections.map((s) => (
            <label key={s.id} className="flex items-center gap-2 py-1 text-xs">
              <input type="checkbox" checked={!excluded.includes(s.id)} onChange={(e) => setExcludedByKind((prev) => ({ ...prev, [kind]: e.target.checked ? (prev[kind] ?? []).filter((i) => i !== s.id) : [...(prev[kind] ?? []), s.id] }))} />
              {s.title}
            </label>
          ))}
          {!allSections.length ? <Skeleton className="h-24" /> : null}
        </section>
      </aside>
      <section className="min-w-0" aria-label="Report preview and export">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h1 className="wms-page-heading mr-auto text-[22px] font-semibold tracking-tight">Report Center</h1>
          <Segmented label="Preview" value={view} onChange={setView} options={[{ value: 'print', label: 'Print preview' }, { value: 'data', label: 'Data view' }]} />
          {(['pdf', 'xlsx', 'csv'] as const).map((ext) => (
            <Button key={ext} variant={ext === 'pdf' ? 'primary' : 'secondary'} size="sm" disabled={!report || busy !== null || (ext === 'pdf' && !print.scene)} onClick={() => void exportAs(ext)}>
              <Download size={13} /> {busy === ext ? 'Exporting…' : ext === 'pdf' ? 'PDF' : ext === 'xlsx' ? 'Excel' : 'CSV'}
            </Button>
          ))}
        </div>
        {bounds.data && !bounds.data.lastDate ? (
          <p className="mb-3 rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-ink-2">
            No production data has been imported yet, so Workloss sections are empty. Import files in Data Management or load the demo data from the Overview.
          </p>
        ) : null}
        {q.isError ? (
          <EmptyState icon={FileText} title="The report could not be built">
            {errorMessage(q.error)}
          </EmptyState>
        ) : report ? (
          <div className={cn('transition-opacity', q.isFetching && 'opacity-70')}>
            {execNav && execNav.machines.length ? (
              <div className="sticky top-0 z-10 mx-auto mb-3 flex max-w-[980px] flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface/90 px-3 py-2 shadow-card backdrop-blur" aria-label="Machine and classes under review">
                <span className="text-2xs text-ink-3">Machine</span>
                <div className="flex flex-wrap gap-1">
                  {execNav.machines.map((m) => (
                    <button
                      key={m.label}
                      type="button"
                      aria-pressed={m.highlight}
                      onClick={() => m.drill && onDrill(m.drill)}
                      className={cn('h-7 rounded-full border px-3 text-xs font-medium', m.highlight ? 'border-transparent bg-accent text-accent-ink' : 'border-line text-ink-2 hover:bg-surface-2')}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {execNav.classes.length ? (
                  <>
                    <span className="text-2xs text-ink-3">Classes</span>
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        aria-pressed={!exec.classIds?.length}
                        onClick={() => setExec((e) => ({ ...e, classIds: [] }))}
                        className={cn('h-7 rounded-full border px-3 text-xs', !exec.classIds?.length ? 'border-transparent bg-surface-3 font-medium text-ink' : 'border-line text-ink-2 hover:bg-surface-2')}
                      >
                        All
                      </button>
                      {execNav.classes.map((c) => (
                        <button
                          key={c.label}
                          type="button"
                          aria-pressed={c.highlight}
                          onClick={() => c.drill && onDrill(c.drill)}
                          className={cn('h-7 rounded-full border px-3 text-xs', c.highlight ? 'border-transparent bg-surface-3 font-medium text-ink' : 'border-line text-ink-2 hover:bg-surface-2')}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}
            {view === 'print' ? (
              print.scene ? <PrintPreview scene={print.scene} stale={q.isFetching} />
                : print.error ? <EmptyState icon={FileText} title="The print preview could not be prepared">{print.error}</EmptyState>
                : <Skeleton className="h-[600px] rounded-lg" />
            ) : (
              <ReportPreview report={printable!} onDrill={onDrill} />
            )}
          </div>
        ) : (
          <Skeleton className="h-[600px] rounded-lg" />
        )}
        <p className="mt-3 text-2xs text-ink-3">
          {view === 'print' ? `The PDF contains exactly these ${print.scene?.pages.length ?? ''} pages, as vector graphics with selectable text. ` : 'Data view lists every selected section with drill-down. '}
          PDF, Excel and CSV files are written on this computer. Excel keeps numbers as numbers (one sheet per table); CSV lists every section in order. 
          Columns marked * are pending business validation.
        </p>
      </section>
    </div>
  );
}
