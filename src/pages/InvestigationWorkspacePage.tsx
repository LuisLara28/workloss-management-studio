import { ArrowLeft, Ban, Camera, Check, FileText, PencilLine, Sparkles, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, TextArea } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/skeleton';
import { getDb } from '@/database/client';
import { InvestigationCoach } from '@/features/coach/InvestigationCoach';
import { EvidenceStudio } from '@/features/evidence/EvidenceStudio';
import { StatusBadge } from '@/features/improvement/badges';
import { useImprovementPanel } from '@/features/improvement/improvement-panel';
import { useToast } from '@/features/notifications/toast';
import { EvaluateStep, StandardizeStep } from '@/features/tbp/ClosingSteps';
import { useRefreshTbp, useStepStatus, useTbpContext, useTbpDocument, type SaveState } from '@/features/tbp/doc';
import { BreakdownStep, ClarifyStep, TargetStep } from '@/features/tbp/NarrativeSteps';
import { RootCauseStep } from '@/features/tbp/RootCauseStep';
import { CountermeasuresStep, ImplementStep } from '@/features/tbp/WorkSteps';
import { setBlocked, setTbpStep } from '@/repositories/tbp.repo';
import { missingFoundations, TBP_STEPS, type TbpStep } from '@/services/tbp/model';
import { cn } from '@/utils/cn';
import { errorMessage } from '@/utils/errors';
import { date } from '@/utils/format';
import type { InvestigationStatus } from '@/validators/improvement.schema';

const SAVE_TEXT: Record<SaveState, string> = { idle: '', saving: 'Saving…', saved: 'All changes saved', error: 'Not saved' };

/** Toyota Business Practices workspace of one investigation: the eight steps as one guided story. */
export function InvestigationWorkspacePage() {
  const id = Number(useParams().id);
  if (!Number.isInteger(id) || id <= 0) return <p className="p-6 text-sm text-ink-3">This investigation does not exist.</p>;
  return <Workspace key={id} id={id} />;
}

function Workspace({ id }: { id: number }) {
  const toast = useToast();
  const { openInvestigation } = useImprovementPanel();
  const refresh = useRefreshTbp(id);
  const { doc, patch, state, error } = useTbpDocument(id);
  const ctx = useTbpContext(id);
  const steps = useStepStatus(doc, ctx);
  const [params, setParams] = useSearchParams();
  const [block, setBlock] = useState<string | null>(null);
  const [confirmMove, setConfirmMove] = useState<TbpStep | null>(null);
  const h = ctx.header.data;
  const coach = params.get('step') === 'coach';
  // Evidence and Coach are side views: while either is shown, no step content renders.
  const evidence = params.get('step') === 'evidence' || coach;
  const viewed = (Number(params.get('step')) || h?.step || 1) as TbpStep;
  const show = (n: TbpStep | 'evidence' | 'coach') => setParams((p) => { const q = new URLSearchParams(p); q.set('step', String(n)); return q; }, { replace: true });

  if (ctx.header.isSuccess && !h) return <p className="p-6 text-sm text-ink-3">This investigation no longer exists. It may have been deleted.</p>;
  if (!h || !doc || !ctx.causes.data || !ctx.work.data || !ctx.categories.data) {
    return <div className="mx-auto max-w-[1400px] space-y-3 px-6 pt-4"><Skeleton className="h-16" /><Skeleton className="h-[520px]" /></div>;
  }
  const causes = ctx.causes.data;
  const work = ctx.work.data;
  const moveTeam = async (n: TbpStep) => {
    try { await setTbpStep(await getDb(), id, n); await refresh(); } catch (e) { toast.error('Not moved', errorMessage(e)); }
  };
  // Moving forward to countermeasures or later without a problem statement or a confirmed root cause asks first.
  const requestMove = (n: TbpStep, view = false) => {
    if (n > h.step && missingFoundations(doc, causes, n).length) { setConfirmMove(n); return; }
    void moveTeam(n);
    if (view) show(n);
  };
  const saveBlock = async (reason: string | null) => {
    try { await setBlocked(await getDb(), id, reason); setBlock(null); await refresh(); } catch (e) { toast.error('Not saved', errorMessage(e)); }
  };
  const doneCount = steps?.filter((s) => s.done).length ?? 0;
  const status = steps?.find((s) => s.step === viewed);

  return (
    <div className="mx-auto max-w-[1440px] px-6 pt-3 pb-12">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to="/investigations" className="mb-1 inline-flex items-center gap-1 text-xs text-ink-3 hover:text-ink"><ArrowLeft size={12} /> Investigations</Link>
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight text-ink">
            <span className="font-mono text-base text-ink-3">{h.code}</span> {h.title}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-2">
            <StatusBadge status={h.status as InvestigationStatus} />
            {h.blockedReason ? <span className="inline-flex items-center gap-1 rounded bg-bad-soft px-1.5 py-0.5 text-2xs font-medium text-bad-ink"><Ban size={11} /> Blocked: {h.blockedReason}</span> : null}
            <span>{[h.programCode, h.machineCode, h.defectName].filter(Boolean).join(' · ') || 'Whole plant'}</span>
            <span className="text-ink-3">Detected {date(h.detectionDate)}{h.ownerName ? ` · ${h.ownerName}` : ''}{h.dueDate ? ` · due ${date(h.dueDate)}` : ''}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('text-2xs', state === 'error' ? 'text-bad' : 'text-ink-3')} title={error ?? undefined} aria-live="polite">{SAVE_TEXT[state]}{state === 'error' && error ? `: ${error}` : ''}</span>
          <Button size="sm" variant="ghost" onClick={() => setBlock(h.blockedReason ?? '')}><Ban size={12} /> {h.blockedReason ? 'Blocked…' : 'Mark blocked'}</Button>
          <Button size="sm" variant="ghost" onClick={() => openInvestigation(id)}><PencilLine size={12} /> Quick edit</Button>
          <Link to={`/investigations/${id}/a3`} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-xs text-ink hover:border-line-strong"><FileText size={12} /> A3</Link>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[232px_minmax(0,1fr)]">
        <nav aria-label="TBP steps" className="lg:sticky lg:top-3 lg:self-start">
          <p className="mb-2 text-2xs text-ink-3">{doneCount} of 8 steps have their content</p>
          <ol className="space-y-0.5">
            {TBP_STEPS.map((s) => {
              const st = steps?.find((x) => x.step === s.n);
              const team = h.step === s.n;
              const on = !evidence && viewed === s.n;
              return (
                <li key={s.n}>
                  <button type="button" onClick={() => show(s.n)} aria-current={on ? 'step' : undefined}
                    className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs', on ? 'bg-surface-3 text-ink' : 'text-ink-2 hover:bg-surface-2')}>
                    <span className={cn('grid size-6 shrink-0 place-items-center rounded-full text-2xs font-semibold tabular',
                      st?.done ? 'bg-good text-white' : team ? 'border-2 border-primary text-primary' : 'border border-line-strong text-ink-3')}>
                      {st?.done ? <Check size={12} strokeWidth={3} /> : s.n}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate', on && 'font-medium')}>{s.short}</span>
                      {team ? <span className="block text-2xs text-primary">Team is here</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <button type="button" onClick={() => show('evidence')} aria-current={evidence && !coach ? 'page' : undefined}
            className={cn('mt-2 flex w-full items-center gap-2.5 rounded-lg border-t border-line px-2 pt-2.5 pb-1.5 text-left text-xs', evidence && !coach ? 'bg-surface-3 text-ink' : 'text-ink-2 hover:bg-surface-2')}>
            <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line-strong text-ink-3"><Camera size={12} /></span>
            <span className={cn(evidence && !coach && 'font-medium')}>Evidence</span>
          </button>
          <button type="button" onClick={() => show('coach')} aria-current={coach ? 'page' : undefined}
            className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs', coach ? 'bg-surface-3 text-ink' : 'text-ink-2 hover:bg-surface-2')}>
            <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line-strong text-ink-3"><Sparkles size={12} /></span>
            <span className={cn(coach && 'font-medium')}>Coach</span>
          </button>
          {evidence ? null : viewed !== h.step ? (
            <Button size="sm" className="mt-3 w-full" onClick={() => requestMove(viewed)}>Move the team to step {viewed}</Button>
          ) : viewed < 8 ? (
            <Button size="sm" variant="primary" className="mt-3 w-full" onClick={() => requestMove((viewed + 1) as TbpStep, true)}>Continue to step {viewed + 1}</Button>
          ) : null}
          {!evidence && missingFoundations(doc, causes, viewed).length ? (
            <div className="mt-3 rounded-md border border-warn/40 bg-warn-soft px-2.5 py-2 text-2xs text-warn-ink" role="status">
              <p className="flex items-center gap-1 font-medium"><TriangleAlert size={12} /> Working on a fix without its basis</p>
              <ul className="mt-1 space-y-0.5">
                {missingFoundations(doc, causes, viewed).map((g) => (
                  <li key={g.step}>{g.text} <button type="button" className="font-medium underline underline-offset-2" onClick={() => show(g.step)}>Go to step {g.step}</button></li>
                ))}
              </ul>
              <p className="mt-1 text-ink-2">A countermeasure without them may treat a symptom.</p>
            </div>
          ) : null}
          {!evidence && status && !status.done ? <p className="mt-3 rounded-md bg-surface-2 px-2.5 py-2 text-2xs text-ink-2">{status.hint}</p> : null}
        </nav>

        <section className="min-w-0" aria-label="Step content">
          {evidence && !coach ? <EvidenceStudio h={h} doc={doc} /> : null}
          {coach ? <InvestigationCoach h={h} doc={doc} patch={patch} causes={causes} work={work} categories={ctx.categories.data} /> : null}
          {evidence ? null : viewed === 1 ? <ClarifyStep h={h} doc={doc} patch={patch} /> : null}
          {evidence ? null : viewed === 2 ? <BreakdownStep h={h} doc={doc} patch={patch} /> : null}
          {evidence ? null : viewed === 3 ? <TargetStep h={h} doc={doc} patch={patch} /> : null}
          {evidence ? null : viewed === 4 ? <RootCauseStep h={h} doc={doc} causes={causes} categories={ctx.categories.data} /> : null}
          {evidence ? null : viewed === 5 ? <CountermeasuresStep h={h} causes={causes} work={work} doc={doc} patch={patch} /> : null}
          {evidence ? null : viewed === 6 ? <ImplementStep h={h} work={work} /> : null}
          {evidence ? null : viewed === 7 ? <EvaluateStep h={h} doc={doc} patch={patch} work={work} /> : null}
          {evidence ? null : viewed === 8 ? <StandardizeStep h={h} doc={doc} patch={patch} work={work} /> : null}
        </section>
      </div>

      <Dialog
        open={confirmMove !== null}
        onClose={() => setConfirmMove(null)}
        title={`Move the team to step ${confirmMove ?? ''}?`}
        description="TBP is iterative and the team decides. Before moving on, check what is still missing underneath:"
        footer={
          <>
            <Button onClick={() => setConfirmMove(null)}>Stay</Button>
            <Button variant="primary" onClick={() => { const n = confirmMove!; setConfirmMove(null); void moveTeam(n); show(n); }}>Move anyway</Button>
          </>
        }
      >
        <ul className="space-y-1 text-xs text-ink-2">
          {confirmMove ? missingFoundations(doc, causes, confirmMove).map((g) => <li key={g.step} className="flex gap-1.5"><TriangleAlert size={13} className="mt-0.5 shrink-0 text-warn" /> {g.text}</li>) : null}
        </ul>
      </Dialog>

      <Dialog
        open={block !== null}
        onClose={() => setBlock(null)}
        title={h.blockedReason ? 'Blocked' : 'Mark as blocked'}
        description="Blocked is shown on the investigation everywhere until it is cleared. Its status does not change."
        footer={
          <>
            {h.blockedReason ? <Button variant="ghost" onClick={() => void saveBlock(null)}>No longer blocked</Button> : null}
            <span className="flex-1" />
            <Button onClick={() => setBlock(null)}>Cancel</Button>
            <Button variant="primary" disabled={!block?.trim()} onClick={() => void saveBlock(block)}>Save</Button>
          </>
        }
      >
        <Field label="What is blocking it"><TextArea value={block ?? ''} onChange={(e) => setBlock(e.target.value)} rows={3} autoFocus placeholder="Waiting for lab results, supplier answer, machine time…" /></Field>
      </Dialog>
    </div>
  );
}
