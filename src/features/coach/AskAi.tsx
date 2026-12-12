import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Copy, CornerDownLeft, Send, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Select, TextArea } from '@/components/ui/form';
import { useMasterData, useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import { knownPeople, monthSpend } from '@/repositories/ai-log.repo';
import { PURPOSES, buildUserMessage, budgetCheck, estimateTokens, isLocalEndpoint, endpointHost, makeRedactor, SYSTEM_PROMPT, type Purpose, type RedactionTerm, type ShareItem } from '@/services/coach/ai';
import { aiAvailable, loadAiSettings, sendReviewed, type SendResult } from '@/services/coach/ai-client';
import { DRAFT_FIELD_LABEL, type DraftField } from '@/services/coach/model';
import { cn } from '@/utils/cn';
import { todayISO } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { BasisBadge } from './InsightCard';

const INSERTABLE: DraftField[] = ['clarify.statement', 'clarify.current', 'clarify.impact', 'breakdown.conclusion', 'evaluate.conclusion'];

/**
 * Optional language-model help under the Coach findings. Nothing is sent until the user has seen the exact text,
 * chosen what to include and pressed Send; external providers also need an explicit confirmation each time. The
 * answer is shown as an AI hypothesis and goes into a field only on the user's click.
 */
export function AskAi({ scope, context, items, onInsert }: {
  scope: 'plant' | 'investigation';
  /** Short description for the log (period, or investigation code). */
  context: string;
  items: ShareItem[];
  onInsert?: (field: DraftField, text: string) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const settingsQ = useQuery({ queryKey: ['ai-settings'], queryFn: loadAiSettings, enabled: aiAvailable() });
  const appSettings = useSettings();
  const master = useMasterData();
  const people = useQuery({ queryKey: ['ai-people'], queryFn: async () => knownPeople(await getDb()), enabled: aiAvailable() });
  const purposes = (Object.keys(PURPOSES) as Purpose[]).filter((p) => PURPOSES[p].scope === scope);
  const [purpose, setPurpose] = useState<Purpose>(purposes[0]!);
  const [question, setQuestion] = useState('');
  const [review, setReview] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(items.filter((i) => i.preset).map((i) => i.id)));
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<(SendResult & { ok: true; shown: string; provider: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<DraftField>('clarify.statement');

  const s = settingsQ.data;
  const provider = s?.providers.find((p) => p.id === s.activeId) ?? s?.providers[0];
  const external = provider ? !isLocalEndpoint(provider.endpoint) : false;
  const redacting = Boolean(s?.redact && external);
  const terms = useMemo<RedactionTerm[]>(() => [
    ...(master.data?.programs ?? []).flatMap((p) => [{ kind: 'PROGRAM' as const, value: p.code }, ...(p.name && p.name !== p.code ? [{ kind: 'PROGRAM' as const, value: p.name }] : [])]),
    ...(people.data ?? []).map((n) => ({ kind: 'PERSON' as const, value: n })),
    ...[appSettings.data?.plantName, appSettings.data?.reportAuthor].filter((v): v is string => Boolean(v && v.trim())).map((v) => ({ kind: 'PLANT' as const, value: v })),
  ], [master.data, people.data, appSettings.data]);
  const selected = items.filter((i) => chosen.has(i.id));
  const prepared = useMemo(() => {
    const raw = buildUserMessage(purpose, selected, question);
    if (!redacting) return { message: raw, redactor: null };
    const r = makeRedactor(terms);
    return { message: r.apply(raw), redactor: r };
    // selected is derived from chosen and items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purpose, question, redacting, terms, chosen, items]);
  const spent = useQuery({ queryKey: ['ai-spent', todayISO().slice(0, 7)], queryFn: async () => monthSpend(await getDb(), todayISO().slice(0, 7)), enabled: review });
  const promptTokens = estimateTokens(SYSTEM_PROMPT + prepared.message);
  const budget = s && provider ? budgetCheck(s, provider, spent.data ?? 0, promptTokens, s.maxOutputTokens) : null;

  if (!aiAvailable()) return <Note>AI suggestions run from the desktop app only; this preview has no access to a model.</Note>;
  if (settingsQ.isPending) return null;
  if (!s?.enabled) return <Note>The AI assistant is off. The findings above work without it. <Link to="/settings?section=ai" className="underline">Settings › AI Coach</Link> to set up a local or external model.</Note>;
  if (!provider) return <Note>No AI provider is set up yet. <Link to="/settings?section=ai" className="underline">Settings › AI Coach</Link></Note>;

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await sendReviewed({ settings: s, provider, purpose, context, items: selected.length, redacted: redacting, message: prepared.message });
      if (r.ok) {
        setAnswer({ ...r, shown: prepared.redactor ? prepared.redactor.restore(r.text) : r.text, provider: provider.name });
        setReview(false);
        setConfirm(false);
      } else setError(r.error);
      await qc.invalidateQueries({ queryKey: ['ai-spent'] });
      await qc.invalidateQueries({ queryKey: ['ai-log'] });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border border-dashed border-line-strong p-3" aria-label="Ask the AI">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-medium"><Bot size={14} /> Ask the AI</h3>
        <span className="text-2xs text-ink-3">{provider.name} · {provider.model || 'no model set'} · {external ? `external (${endpointHost(provider.endpoint)})` : 'on this computer'}</span>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <span className="min-w-0"><Select aria-label="What to ask" value={purpose} onChange={(e) => setPurpose(e.target.value as Purpose)}>{purposes.map((p) => <option key={p} value={p}>{PURPOSES[p].label}</option>)}</Select></span>
        <Button size="sm" onClick={() => { setError(null); setReview(true); }}><ShieldCheck size={12} /> Review what will be sent</Button>
      </div>
      <TextArea className="mt-2" rows={2} placeholder="Optional: add your own question" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={2000} />
      {error && !review ? <p role="alert" className="mt-2 text-xs text-bad-ink">{error}</p> : null}

      {answer ? (
        <article className="mt-3 rounded-lg border border-dashed border-[color-mix(in_srgb,var(--series-5)_60%,var(--line))] bg-surface p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-2xs text-ink-3">{answer.provider} · {answer.inputTokens.toLocaleString()} in / {answer.outputTokens.toLocaleString()} out tokens{answer.estimated ? ' (estimated)' : ''} · ${answer.cost.toFixed(4)}</p>
            <BasisBadge basis="hypothesis" />
          </div>
          <p className="mt-1 text-2xs text-ink-3">Generated by a language model from the data you shared. Check it against the data before using it; it does not verify anything.</p>
          <div className="mt-2 max-h-[420px] overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap">{answer.shown}</div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard.writeText(answer.shown).then(() => toast.success('Copied'))}><Copy size={12} /> Copy</Button>
            {onInsert ? (
              <>
                <span className="w-44"><Select aria-label="Field" value={field} onChange={(e) => setField(e.target.value as DraftField)}>{INSERTABLE.map((f) => <option key={f} value={f}>{DRAFT_FIELD_LABEL[f]}</option>)}</Select></span>
                <Button size="sm" onClick={() => onInsert(field, answer.shown)}><CornerDownLeft size={12} /> Insert as draft</Button>
              </>
            ) : null}
          </div>
        </article>
      ) : null}

      <Dialog open={review} onClose={() => { setReview(false); setConfirm(false); }} title="Review before sending" className="w-[760px]!"
        description={`${PURPOSES[purpose].label} · ${provider.name} (${provider.model || 'no model'}) · ${external ? `leaves this computer to ${endpointHost(provider.endpoint)}` : 'stays on this computer'}`}>
        <div className="max-h-[70vh] space-y-3 overflow-y-auto px-5 pb-4">
          <fieldset className="space-y-1">
            <legend className="text-xs font-medium">Include</legend>
            {items.map((it) => (
              <label key={it.id} className="flex items-start gap-2 text-xs">
                <input type="checkbox" className="mt-0.5" checked={chosen.has(it.id)} onChange={(e) => setChosen((c) => { const n = new Set(c); if (e.target.checked) n.add(it.id); else n.delete(it.id); return n; })} />
                <span className="min-w-0 flex-1"><span className="text-ink-3">{it.group} · </span>{it.label}</span>
                <BasisBadge basis={it.basis} />
              </label>
            ))}
          </fieldset>
          <div>
            <p className="text-xs font-medium">Exactly what will be sent{redacting ? `, with ${prepared.redactor?.count ?? 0} identifier${prepared.redactor?.count === 1 ? '' : 's'} replaced by aliases` : ''}</p>
            <pre className="mt-1 max-h-64 overflow-auto rounded-md border border-line bg-surface-2 p-2 text-[11px] leading-snug whitespace-pre-wrap">{prepared.message}</pre>
            <p className="mt-1 text-2xs text-ink-3">The model also receives fixed instructions: mark every statement as observed, calculated, association or hypothesis; never call a cause verified; never invent figures.{redacting ? ' Aliases are put back in the answer on this computer.' : external && !s.redact ? ' Redaction is off in Settings, so names and codes are sent as they are.' : ''}</p>
          </div>
          <p className={cn('rounded-md px-2.5 py-2 text-xs', budget && !budget.ok ? 'bg-bad-soft text-bad-ink' : 'bg-surface-2 text-ink-2')}>
            About {promptTokens.toLocaleString()} tokens in, up to {s.maxOutputTokens.toLocaleString()} out.{' '}
            {budget?.worst ? `Up to $${budget.worst.toFixed(4)} with the prices set for this provider; $${(spent.data ?? 0).toFixed(4)} of $${s.monthlyBudget.toFixed(2)} used this month.` : 'No cost recorded for this provider (local model or no prices set).'}
            {budget && !budget.ok ? ` ${budget.message}` : ''}
          </p>
          {external ? (
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" className="mt-0.5" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
              <span>I confirm this text may leave this computer and be processed by {endpointHost(provider.endpoint)}, under the provider's terms.</span>
            </label>
          ) : null}
          {error ? <p role="alert" className="text-xs text-bad-ink">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => { setReview(false); setConfirm(false); }}>Cancel</Button>
            <Button size="sm" variant="primary" disabled={busy || !selected.length || (external && !confirm) || (budget ? !budget.ok : false) || !provider.model}
              onClick={() => void send()}><Send size={12} /> {busy ? 'Waiting for the answer…' : `Send to ${provider.name}`}</Button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line p-3 text-xs text-ink-2">{children}</p>;
}
