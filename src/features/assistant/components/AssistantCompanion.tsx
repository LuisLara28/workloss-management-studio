import { FileText, Settings2, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { Segmented } from '@/components/ui/segmented';
import { Sheet } from '@/components/ui/sheet';
import { PlantCoach, type CoachSummary } from '@/features/coach/PlantCoach';
import { useHotkeys } from '@/hooks/use-hotkeys';
import { cn } from '@/utils/cn';
import { date } from '@/utils/format';
import { useAssistant, useAssistantSignal } from '../AssistantProvider';
import { STATE_LABEL, type AssistantState } from '../character/expressions';
import { subtitleFor, useAssistantContext } from '../context';
import { SIZES, type Presentation } from '../preferences';
import { LiveMori } from './LiveMori';

/** States worth putting into words next to the avatar, so they never depend on colour or motion alone. */
const SAY: Partial<Record<AssistantState, true>> = { warning: true, critical: true, analyzing: true, questioning: true };

/**
 * MORI's presence in the shell (brief sections 11 and 12): one instance for the whole session, in a corner, that
 * opens the assistant panel. It steps aside (fades out) while a dialog or side panel is open, so it never covers
 * a form, and it stays out of the way of the page: compact by default, full body on request, or hidden.
 */
export function AssistantCompanion() {
  const a = useAssistant();
  const p = a.prefs;
  useHotkeys([{ keys: 'mod+shift+m', allowInInputs: true, handler: () => a.setPanelOpen(!a.panelOpen) }]);
  const compact = p.presentation === 'compact';
  const px = SIZES[p.size][compact ? 'compact' : 'companion'];
  return (
    <>
      {p.presentation !== 'hidden' ? (
        <div className={cn('mori-companion', compact ? 'is-compact' : 'is-full')} data-corner={p.corner}>
          <button
            type="button"
            onClick={() => a.setPanelOpen(true)}
            className="mori-companion-button"
            aria-label={`${p.name}: ${STATE_LABEL[a.state]}. Open the assistant panel (Ctrl Shift M)`}
            title={`${p.name} · ${STATE_LABEL[a.state]} (Ctrl Shift M)`}
          >
            <LiveMori size={px} variant={compact ? 'face' : 'full'} decorative />
          </button>
          {SAY[a.state] ? <span className="mori-companion-say" aria-hidden>{STATE_LABEL[a.state]}</span> : null}
        </div>
      ) : null}
      <AssistantPanel />
    </>
  );
}

const SUMMARY_STATE: Record<CoachSummary, AssistantState | null> = { pending: 'analyzing', act: 'warning', watch: 'observing', clear: 'verified', error: null };

/** Expanded panel: who MORI is right now, what it is looking at, and the local checks for that scope. */
function AssistantPanel() {
  const a = useAssistant();
  const ctx = useAssistantContext();
  const [summary, setSummary] = useState<CoachSummary | null>(null);
  useAssistantSignal(summary ? SUMMARY_STATE[summary] : null, a.panelOpen);
  const close = useCallback(() => a.setPanelOpen(false), [a]);
  const onSummary = useCallback((s: CoachSummary) => setSummary(s), []);
  const p = a.prefs;
  const filterCount = ctx.filters.machines + ctx.filters.programs + ctx.filters.classes;
  return (
    <Sheet
      open={a.panelOpen}
      onClose={close}
      title={p.name}
      subtitle={subtitleFor(ctx)}
      panelId="assistant"
      width={600}
      actions={<Link to="/settings?section=assistant" onClick={close} className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-ink-2 hover:bg-surface-3 hover:text-ink"><Settings2 size={13} /> Assistant Studio</Link>}
    >
      <div className="space-y-4 p-4">
        <section className="mori-panel-hero flex items-center gap-4 rounded-xl border border-line p-3">
          <LiveMori size={92} />
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-xs text-ink-3">{STATE_LABEL[a.state]}</p>
            <p className="text-sm font-medium text-ink">Let's verify the evidence.</p>
            <p className="text-2xs text-ink-2">Local checks only, with the app's own formulas. Nothing is sent anywhere.</p>
            <Segmented
              label="Show MORI as"
              value={p.presentation}
              onChange={(v: Presentation) => a.update({ presentation: v })}
              options={[{ value: 'compact', label: 'Compact' }, { value: 'companion', label: 'Full body' }, { value: 'hidden', label: 'Hidden' }]}
            />
          </div>
        </section>

        <section aria-label="What MORI is looking at" className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-line p-3 text-xs">
          <div><p className="text-2xs text-ink-3">Module</p><p className="font-medium">{ctx.module}</p></div>
          <div><p className="text-2xs text-ink-3">Period</p><p className="font-medium tabular">{ctx.range ? `${date(ctx.range.from)} – ${date(ctx.range.to)}` : '—'}</p></div>
          <div><p className="text-2xs text-ink-3">Filters</p><p className="font-medium">{filterCount ? `${ctx.filters.machines} machine, ${ctx.filters.programs} program, ${ctx.filters.classes} class selections` : 'None: whole plant'}</p></div>
          <div><p className="text-2xs text-ink-3">Workloss data through</p><p className="font-medium tabular">{ctx.freshness.workloss ? date(ctx.freshness.workloss) : 'No data yet'}</p></div>
        </section>

        {ctx.investigationId ? (
          <section className="rounded-xl border border-line p-3 text-xs">
            <p className="font-medium text-ink">This investigation</p>
            <p className="mt-0.5 text-ink-2">The investigation Coach reviews its TBP steps, evidence, why-chains and countermeasures. Drafts go into a field only when you choose.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Link to={`/investigations/${ctx.investigationId}?step=coach`} onClick={close} className="inline-flex h-7 items-center rounded-md border border-line bg-surface px-2.5 text-xs hover:border-line-strong">Open its Coach</Link>
              <Link to={`/investigations/${ctx.investigationId}/a3`} onClick={close} className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-surface px-2.5 text-xs hover:border-line-strong"><FileText size={12} /> Open the A3</Link>
            </div>
          </section>
        ) : ctx.range ? (
          <section aria-label="Findings for this period">
            <p className="mb-2 text-xs font-medium text-ink">Findings for this period and filters</p>
            {a.panelOpen ? <PlantCoach onLeave={close} onSummary={onSummary} /> : null}
          </section>
        ) : null}
        <button type="button" onClick={close} className="inline-flex items-center gap-1 text-2xs text-ink-3 hover:text-ink"><X size={11} /> Close (Esc)</button>
      </div>
    </Sheet>
  );
}
