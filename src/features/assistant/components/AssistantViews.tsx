import { Check, EyeOff, Eye } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { ORIGIN_LABEL, type AssistantInsight } from '@/services/assistant/insights';
import type { NoteRecord } from '@/services/assistant/notes';
import type { ActionReview } from '@/services/assistant/rules';
import type { ActionRow } from '@/repositories/actions.repo';
import { cn } from '@/utils/cn';
import { date } from '@/utils/format';
import { findingWindow } from '@/services/assistant/presentation';

const BAR = { critical: 'bg-bad', act: 'bg-bad', watch: 'bg-warn', info: 'bg-line-strong' } as const;
const WORD = { critical: 'Critical', act: 'Worth acting on', watch: 'Keep an eye on', info: 'For information' } as const;

/** One local finding with everything that makes it traceable: rule, scope, period, trigger, evidence, next step. */
export function InsightItem({ insight: i, note, highlighted, onReview, onDismiss, onOpenAction, onClose }: {
  insight: AssistantInsight; note?: NoteRecord; highlighted?: boolean;
  onReview: () => void; onDismiss: () => void; onOpenAction: () => void; onClose: () => void;
}) {
  return (
    <article id={`mori-insight-${i.id}`} className={cn('relative overflow-hidden rounded-xl border bg-surface p-3 pl-4', highlighted ? 'border-accent' : 'border-line', note?.dismissed && 'opacity-60')}>
      <span className={cn('absolute top-3 bottom-3 left-0 w-[3px] rounded-r', BAR[i.severity])} aria-hidden />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-2xs text-ink-3">{i.module} · {WORD[i.severity]}{note?.reviewed ? ' · reviewed' : ''}</p>
          <h3 className="mt-0.5 text-[13px] leading-snug font-medium break-words">{i.title}</h3>
        </div>
        <span title={`Rule ${i.ruleId}`} className="shrink-0 rounded-full border border-line-strong px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-ink-2">{ORIGIN_LABEL[i.origin]}</span>
      </div>
      <p className="mt-1.5 text-xs text-ink-2">{i.explanation}</p>
      <dl className="mt-2 divide-y divide-line rounded-lg border border-line text-xs">
        <Row label="Scope" value={i.scope} />
        <Row label="Finding period" value={findingWindow(i,date)} />
        <Row label="Why it showed" value={i.trigger} />
        {i.evidence.length ? <Row label="Records" value={<ul className="space-y-0.5">{i.evidence.slice(0, 6).map((e) => <li key={e}>{e}</li>)}{i.evidence.length > 6 ? <li className="text-ink-3">and {i.evidence.length - 6} more</li> : null}</ul>} /> : null}
        <Row label="Next step" value={i.nextStep} />
        <Row label="Rule" value={<span className="font-mono text-2xs">{i.ruleId}</span>} />
      </dl>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {i.link?.action ? <Button size="sm" onClick={onOpenAction}>{i.link.label}</Button> : i.link?.to ? <Link to={i.link.to} onClick={onClose} className="inline-flex h-7 items-center rounded-md border border-line bg-surface px-2.5 text-xs hover:border-line-strong">{i.link.label}</Link> : null}
        {!note?.reviewed ? <Button size="sm" variant="ghost" onClick={onReview}><Check size={12} /> Mark reviewed</Button> : null}
        <Button size="sm" variant="ghost" onClick={onDismiss}>{note?.dismissed ? <><Eye size={12} /> Show again</> : <><EyeOff size={12} /> Dismiss</>}</Button>
      </div>
    </article>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start gap-2 px-2.5 py-1.5">
      <dt className="w-28 shrink-0 text-ink-3">{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{value}</dd>
    </div>
  );
}

/**
 * Action Review (brief section 18): where the follow-up stands, with completion and effectiveness kept apart. An
 * action marked completed is not an effective countermeasure until its effect is checked.
 */
export function ActionReviewView({ review, deadlineDays, onOpen, onClose }: { review: ActionReview | null; deadlineDays: number; onOpen: (id: number) => void; onClose: () => void }) {
  if (!review) return <p className="text-xs text-ink-3">Checking…</p>;
  const tiles: [string, number, string?][] = [
    ['Open', review.open], ['In progress', review.inProgress], ['Blocked or waiting', review.blocked],
    ['Pending verification', review.pendingVerification, 'Completed or in validation, effect not checked yet'], ['Verified effective', review.effective], ['Not effective', review.ineffective],
  ];
  const list = (title: string, rows: ActionRow[], note?: string) => rows.length ? (
    <div>
      <p className="mb-1 text-xs font-medium">{title} <span className="text-ink-3">({rows.length})</span></p>
      {note ? <p className="mb-1 text-2xs text-ink-3">{note}</p> : null}
      <ul className="divide-y divide-line rounded-lg border border-line text-xs">
        {rows.slice(0, 6).map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => onOpen(r.id)} className="flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left hover:bg-surface-2">
              <span className="font-mono text-2xs text-ink-3">{r.code}</span>
              <span className="min-w-0 flex-1 truncate">{r.title}</span>
              <span className="shrink-0 text-2xs text-ink-3">{r.owner ?? 'No owner'}{r.dueDate ? ` · ${date(r.dueDate)}` : ''}</span>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > 6 ? <Link to="/actions" onClick={onClose} className="mt-1 inline-block text-2xs text-ink-2 underline-offset-2 hover:underline">{rows.length - 6} more in Action Tracker</Link> : null}
    </div>
  ) : null;
  return (
    <section aria-label="Action review" className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {tiles.map(([label, n, hint]) => (
          <div key={label} className="rounded-lg border border-line p-2" title={hint}>
            <p className="text-2xs text-ink-3">{label}</p>
            <p className="text-lg font-semibold tabular">{n}</p>
          </div>
        ))}
      </div>
      <p className="text-2xs text-ink-2">Completed and effective are different milestones: a countermeasure counts as effective only when its before and after were compared and the verdict recorded.</p>
      {list('Overdue', review.overdue)}
      {list(`Due in the next ${deadlineDays} days`, review.dueSoon)}
      {list('Without owner', review.noOwner)}
      {list('Completed a week ago or more, effect not checked', review.unverified)}
      {list('Completed without evidence', review.noEvidence, 'Completed in the last 90 days with no evidence text and no attachment.')}
      {!review.overdue.length && !review.dueSoon.length && !review.noOwner.length && !review.unverified.length && !review.noEvidence.length ? <p className="rounded-lg border border-line p-3 text-xs text-ink-2">No overdue, unowned or unverified actions.</p> : null}
    </section>
  );
}

/** What MORI announced and what happened to it. Kept on this computer only. */
export function HistoryView({ notes, onClear }: { notes: readonly NoteRecord[]; onClear: () => void }) {
  const status = (n: NoteRecord) => (n.resolvedAt !== null ? `No longer applies (${new Date(n.resolvedAt).toLocaleDateString()})` : n.dismissed ? 'Dismissed' : n.reviewed ? 'Reviewed' : n.read ? 'Read' : 'New');
  const shown = notes.filter((n) => n.shownAt !== null || n.resolvedAt !== null || n.reviewed || n.dismissed).slice(0, 60);
  return (
    <section aria-label="History" className="space-y-2">
      {shown.length ? (
        <ul className="divide-y divide-line rounded-lg border border-line text-xs">
          {shown.map((n) => (
            <li key={n.id} className="px-2.5 py-1.5">
              <p className="font-medium">{n.title}</p>
              <p className="text-2xs text-ink-3">
                First seen {new Date(n.firstSeen).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                {n.shownAt ? ` · last note ${new Date(n.shownAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''} · {status(n)}
              </p>
            </li>
          ))}
        </ul>
      ) : <p className="rounded-lg border border-line p-3 text-xs text-ink-2">No notes yet.</p>}
      <Button size="sm" variant="ghost" onClick={onClear}>Clear history</Button>
      <p className="text-2xs text-ink-3">Stored in this app's database on this computer, like the other settings.</p>
    </section>
  );
}
