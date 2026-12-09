import { CircleAlert, ExternalLink, Paperclip } from 'lucide-react';
import { useState } from 'react';
import { Attachments } from '@/features/improvement/Discussion';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { TextArea, TextInput } from '@/components/ui/form';
import { getDb } from '@/database/client';
import { DueDate, EffectivenessBadge, StatusBadge } from '@/features/improvement/badges';
import { useImprovementPanel, useRefreshImprovement } from '@/features/improvement/improvement-panel';
import { useToast } from '@/features/notifications/toast';
import { patchAction, type ActionRow } from '@/repositories/actions.repo';
import { todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import type { ActionEdit } from '@/validators/improvement.schema';

type Done = 'open' | 'done';
type Verdict = ActionEdit['effectiveness'];

const isDone = (a: Pick<ActionRow, 'status'>) => a.status === 'completed' || a.status === 'in_validation';

/** Counts for the follow-up strip of an investigation: done, effective, not effective, waiting check, overdue. */
export function followUpCounts(actions: ActionRow[]) {
  const live = actions.filter((a) => a.status !== 'cancelled');
  return {
    total: live.length,
    done: live.filter(isDone).length,
    effective: live.filter((a) => a.effectiveness === 'effective').length,
    notEffective: live.filter((a) => a.effectiveness === 'not_effective').length,
    waiting: live.filter((a) => isDone(a) && a.effectiveness === 'pending').length,
    overdue: live.filter((a) => a.overdue).length,
  };
}

export function FollowUpSummary({ actions }: { actions: ActionRow[] }) {
  const c = followUpCounts(actions);
  if (!c.total) return null;
  const item = (label: string, value: number, tone?: string) => (
    <div className="flex flex-col">
      <span className={cn('text-base font-semibold tabular', tone)}>{value}</span>
      <span className="text-2xs text-ink-3">{label}</span>
    </div>
  );
  return (
    <div className="grid grid-cols-6 gap-3 rounded-lg border border-line bg-surface-2 px-4 py-3" aria-label="Countermeasure follow-up">
      {item('Countermeasures', c.total)}
      {item('Done', c.done)}
      {item('Effective', c.effective, c.effective ? 'text-good-ink' : undefined)}
      {item('Not effective', c.notEffective, c.notEffective ? 'text-bad-ink' : undefined)}
      {item('Check pending', c.waiting, c.waiting ? 'text-warn-ink' : undefined)}
      {item('Overdue', c.overdue, c.overdue ? 'text-bad-ink' : undefined)}
    </div>
  );
}

/**
 * One countermeasure with its follow-up: was it done (and when), and did it work (and when it was checked).
 * Every change is saved at once through the action rules: a done action that needs validation waits In Validation
 * until it gets its verdict, and a verdict needs the observed result written first.
 */
export function CountermeasureFollowUp({ action: a }: { action: ActionRow }) {
  const panel = useImprovementPanel();
  const refresh = useRefreshImprovement();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<string | null>(null);
  const [needResult, setNeedResult] = useState(false);
  const done = isDone(a);
  const cancelled = a.status === 'cancelled';
  const resultText = result ?? a.actualResult ?? '';
  const evidenceText = evidence ?? a.evidence ?? '';
  const textChanged = (result !== null && result !== (a.actualResult ?? '')) || (evidence !== null && evidence !== (a.evidence ?? ''));

  const apply = async (changes: Partial<ActionEdit>, ok: string) => {
    setBusy(true);
    try {
      await patchAction(await getDb(), a.id, changes, todayISO());
      setResult(null);
      setEvidence(null);
      setNeedResult(false);
      await refresh();
      toast.success(`${a.code}: ${ok}`);
    } catch (e) {
      toast.error(`${a.code} not updated`, errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const texts = (): Partial<ActionEdit> => (textChanged ? { actualResult: resultText.trim() || null, evidence: evidenceText.trim() || null } : {});

  const setDone = (v: Done) => {
    if (v === 'done' && !done) void apply({ status: a.requiresValidation ? 'in_validation' : 'completed', completionDate: todayISO() }, 'marked as done');
    if (v === 'open' && done) void apply({ status: 'in_progress' }, 'marked as not done');
  };
  const setVerdict = (v: Verdict) => {
    if (v === a.effectiveness && !textChanged) return;
    if (v === 'pending') {
      void apply({ effectiveness: 'pending', status: a.requiresValidation && a.status === 'completed' ? 'in_validation' : a.status, ...texts() }, 'effectiveness check cleared');
      return;
    }
    if (a.requiresValidation && !resultText.trim()) {
      setOpen(true);
      setNeedResult(true);
      return;
    }
    void apply({ effectiveness: v, status: 'completed', ...texts() }, v === 'effective' ? 'recorded as effective' : 'recorded as not effective');
  };

  return (
    <li className={cn('space-y-2 px-3 py-3', cancelled && 'opacity-60')}>
      <div className="grid grid-cols-[5.5rem_1fr_8rem_5.5rem_auto] items-center gap-3 text-xs">
        <span className="font-mono text-ink-3">{a.code}</span>
        <button type="button" onClick={() => panel.openAction(a.id)} className="group flex min-w-0 items-center gap-1 text-left hover:underline">
          <span className="min-w-0 break-words whitespace-normal">{a.title}</span>
          <ExternalLink size={11} className="shrink-0 text-ink-3 opacity-0 group-hover:opacity-100" aria-hidden />
        </button>
        <span className="truncate text-ink-3">{a.owner ?? 'No owner'}</span>
        <DueDate due={a.dueDate} overdue={a.overdue} compact />
        <span className="flex justify-end gap-1">
          <StatusBadge status={a.status} />
          <EffectivenessBadge status={a.status} effectiveness={a.effectiveness} />
        </span>
      </div>
      {cancelled ? null : (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pl-[6.25rem] text-xs">
          <div className="flex items-center gap-2">
            <span className="text-ink-3">Done?</span>
            <Segmented<Done>
              label={`Was ${a.code} done?`}
              value={done ? 'done' : 'open'}
              onChange={busy ? () => undefined : setDone}
              options={[
                { value: 'open', label: 'Not yet' },
                { value: 'done', label: 'Done' },
              ]}
            />
            {done ? (
              <TextInput
                type="date"
                aria-label={`${a.code} completion date`}
                className="h-7 w-[8.5rem]"
                value={a.completionDate ?? ''}
                max={todayISO()}
                onChange={(e) => e.target.value && void apply({ completionDate: e.target.value }, 'completion date saved')}
              />
            ) : null}
          </div>
          <div className={cn('flex items-center gap-2', !done && 'opacity-50')}>
            <span className="text-ink-3">Effective?</span>
            <Segmented<Verdict>
              label={`Was ${a.code} effective?`}
              value={a.effectiveness as Verdict}
              onChange={busy || !done ? () => undefined : setVerdict}
              options={[
                { value: 'pending', label: 'Not checked' },
                { value: 'effective', label: 'Yes' },
                { value: 'not_effective', label: 'No' },
              ]}
            />
            {done && a.effectiveness !== 'pending' ? (
              <TextInput
                type="date"
                aria-label={`${a.code} effectiveness check date`}
                className="h-7 w-[8.5rem]"
                value={a.effectivenessDate ?? ''}
                min={a.completionDate ?? undefined}
                max={todayISO()}
                onChange={(e) => e.target.value && void apply({ effectivenessDate: e.target.value }, 'check date saved')}
              />
            ) : null}
            {!done ? <span className="text-2xs text-ink-3">Mark it done first</span> : null}
          </div>
          <button type="button" className="text-2xs text-ink-3 underline-offset-2 hover:text-ink hover:underline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? 'Hide result and evidence' : a.actualResult ? 'Result and evidence' : 'Add result and evidence'}
          </button>
        </div>
      )}
      {!cancelled && a.effectiveness === 'not_effective' ? (
        <p className="flex items-center gap-1.5 pl-[6.25rem] text-2xs text-bad-ink">
          <CircleAlert size={12} aria-hidden /> Not effective: the cause is still open. Add another countermeasure above.
        </p>
      ) : null}
      {!cancelled && !open && a.actualResult ? <p className="truncate pl-[6.25rem] text-2xs text-ink-2">Result: {a.actualResult}</p> : null}
      {!cancelled && open ? (
        <div className="grid grid-cols-2 gap-2 pl-[6.25rem]">
          <label className="space-y-1 text-2xs text-ink-3">
            Result observed{a.requiresValidation ? ' (needed for the verdict)' : ''}
            <TextArea rows={2} value={resultText} onChange={(e) => setResult(e.target.value)} placeholder="What changed after the countermeasure, with numbers if possible" />
          </label>
          <label className="space-y-1 text-2xs text-ink-3">
            Evidence
            <TextArea rows={2} value={evidenceText} onChange={(e) => setEvidence(e.target.value)} placeholder="Audit, run, report or photo reference" />
          </label>
          <div className="col-span-2 rounded-xl border border-line bg-surface p-3">
            <h4 className="mb-2 flex items-center gap-2 text-xs font-medium"><Paperclip size={14}/> Evidence files</h4>
            <Attachments type="action" id={a.id} />
            <p className="mt-2 text-2xs text-ink-3">Files are linked to this countermeasure; the effectiveness verdict is saved separately.</p>
          </div>
          <div className="col-span-2 flex items-center justify-end gap-2">
            {needResult ? <span className="mr-auto text-2xs text-bad-ink">Write the result observed, then choose Yes or No again.</span> : null}
            <Button size="sm" variant="primary" disabled={!textChanged || busy} onClick={() => void apply(texts(), 'result saved')}>
              Save result
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
