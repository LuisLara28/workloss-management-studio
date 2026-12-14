import { Copy, CornerDownLeft, SearchCheck } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { BASIS_INFO, DRAFT_FIELD_LABEL, TOPIC_LABEL, type Basis, type CoachStart, type DraftField, type Insight } from '@/services/coach/model';
import { cn } from '@/utils/cn';

const BASIS_STYLE: Record<Basis, string> = {
  observed: 'border-line-strong text-ink-2',
  calculated: 'border-[color-mix(in_srgb,var(--series-2)_55%,var(--line))] text-ink-2',
  statistical: 'border-[color-mix(in_srgb,var(--warn)_60%,var(--line))] text-warn-ink',
  hypothesis: 'border-dashed border-[color-mix(in_srgb,var(--series-5)_70%,var(--line))] text-ink-2',
  verified: 'border-[color-mix(in_srgb,var(--good)_60%,var(--line))] text-good-ink',
};

/** What kind of statement something is: observed, calculated, association, AI hypothesis or verified. */
export function BasisBadge({ basis, className }: { basis: Basis; className?: string }) {
  return (
    <span title={BASIS_INFO[basis].description} className={cn('inline-flex shrink-0 items-center rounded-full border px-1.5 py-px text-[10px] font-medium whitespace-nowrap', BASIS_STYLE[basis], className)}>
      {BASIS_INFO[basis].short}
    </span>
  );
}

export function BasisLegend() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-2xs text-ink-3">
      {(Object.keys(BASIS_INFO) as Basis[]).map((b) => <span key={b} className="inline-flex items-center gap-1.5"><BasisBadge basis={b} /> {BASIS_INFO[b].label}</span>)}
    </div>
  );
}

const SEVERITY_BAR = { act: 'bg-bad', watch: 'bg-warn', info: 'bg-line-strong' } as const;

export function InsightCard({ insight: i, onInsert, onCopy, onStart }: {
  insight: Insight;
  /** Opens the Start investigation form filled in from the finding; the user saves it (or not) there. */
  onStart?: (s: CoachStart) => void;
  /** Inserts a draft into its field (the caller confirms before replacing text). Absent: copy only. */
  onInsert?: (field: DraftField, text: string) => void;
  onCopy?: (text: string) => void;
}) {
  return (
    <article className="relative overflow-hidden rounded-xl border border-line bg-surface p-3 pl-4">
      <span className={cn('absolute top-3 bottom-3 left-0 w-[3px] rounded-r', SEVERITY_BAR[i.severity])} aria-hidden />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-2xs text-ink-3">{TOPIC_LABEL[i.topic]}{i.severity === 'act' ? ' · worth acting on' : i.severity === 'watch' ? ' · keep an eye on' : ''}</p>
          <h3 className="mt-0.5 text-[13px] leading-snug font-medium break-words">{i.title}</h3>
        </div>
        <BasisBadge basis={i.basis} />
      </div>
      <p className="mt-1.5 text-xs text-ink-2">{i.summary}</p>
      {i.facts.length ? (
        <dl className="mt-2 divide-y divide-line rounded-lg border border-line text-xs">
          {i.facts.map((f, n) => (
            <div key={n} className="flex items-start gap-2 px-2.5 py-1.5">
              <dt className="w-32 shrink-0 break-words text-ink-3">{f.label}</dt>
              <dd className="min-w-0 flex-1 break-words tabular">{f.value}</dd>
              {f.basis !== i.basis ? <BasisBadge basis={f.basis} /> : null}
            </div>
          ))}
        </dl>
      ) : null}
      {i.questions?.length ? (
        <div className="mt-2">
          <p className="text-2xs font-medium text-ink-3">Questions to check on the floor</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-ink-2">{i.questions.map((q) => <li key={q}>{q}</li>)}</ul>
        </div>
      ) : null}
      {i.draft ? (
        <div className="mt-2 rounded-lg border border-dashed border-line-strong bg-surface-2 p-2.5">
          <p className="text-2xs text-ink-3">Draft · {DRAFT_FIELD_LABEL[i.draft.field]} · edit before using</p>
          <p className="mt-1 text-xs whitespace-pre-wrap">{i.draft.text}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {onInsert && i.draft.field !== 'summary' ? (
              <Button size="sm" onClick={() => onInsert(i.draft!.field, i.draft!.text)}><CornerDownLeft size={12} /> Insert into {DRAFT_FIELD_LABEL[i.draft.field].toLowerCase()}</Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => onCopy?.(i.draft!.text)}><Copy size={12} /> Copy</Button>
          </div>
        </div>
      ) : null}
      {i.starts?.length && onStart ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-2xs text-ink-3">Start an investigation for</span>
          {i.starts.map((st) => (
            <Button key={st.label} size="sm" onClick={() => onStart(st)} title={st.context}><SearchCheck size={12} /> {st.label}</Button>
          ))}
        </div>
      ) : null}
      {i.link ? <Link to={i.link.to} className="mt-2 inline-block text-xs text-primary hover:underline">{i.link.label}</Link> : null}
    </article>
  );
}
