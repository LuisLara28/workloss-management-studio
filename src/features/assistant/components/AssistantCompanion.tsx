import { BellOff, Clock3, FileText, RefreshCw, Settings2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { routeByPath } from '@/app/routes';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { Sheet } from '@/components/ui/sheet';
import { Tabs } from '@/components/ui/tabs';
import { PlantCoach, type CoachSummary } from '@/features/coach/PlantCoach';
import { useImprovementPanel } from '@/features/improvement/improvement-panel';
import { useImportRun } from '@/features/productivity/state';
import { useHotkeys } from '@/hooks/use-hotkeys';
import type { AssistantInsight } from '@/services/assistant/insights';
import { nextNote, unreadCount } from '@/services/assistant/notes';
import { findingWindow, isCurrentFinding } from '@/services/assistant/presentation';
import { cn } from '@/utils/cn';
import { date } from '@/utils/format';
import { useAssistant, useAssistantSignal } from '../AssistantProvider';
import { STATE_LABEL, type AssistantState } from '../character/expressions';
import { subtitleFor, useAssistantContext } from '../context';
import { MODE_INFO, modeFor, noteThreshold, SIZES, type Presentation } from '../preferences';
import { ActionReviewView, HistoryView, InsightItem } from './AssistantViews';
import { AssistantEngine } from './AssistantEngine';
import { LiveMori } from './LiveMori';

/** States worth putting into words next to the avatar, so they never depend on colour or motion alone. */
const SAY: Partial<Record<AssistantState, true>> = { warning: true, critical: true, analyzing: true, questioning: true };

const isTyping = () => {
  const el = document.activeElement as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)));
};
const busy = () => document.visibilityState === 'hidden' || Boolean(document.querySelector('[role="dialog"]')) || isTyping();
export const quietNow = (p: { dnd: boolean; snoozeUntil: string | null }, now = Date.now()) => p.dnd || (p.snoozeUntil !== null && Date.parse(p.snoozeUntil) > now);

/**
 * MORI's presence is an in-flow status strip, outside the scrollable workspace. One instance for the session.
 * It never overlays charts or tables. Modes still govern unread counts and automatic notes; notes wait while
 * typing, importing, while a dialog is open, or while the window is hidden.
 */
export function AssistantCompanion() {
  const a = useAssistant();
  const p = a.prefs;
  const { pathname } = useLocation();
  const route = routeByPath(pathname);
  const mode = modeFor(p, route.id);
  const importing = useImportRun().running;
  const [focus, setFocus] = useState<string | null>(null);
  const [bubble, setBubble] = useState<AssistantInsight | null>(null);
  useHotkeys([{ keys: 'mod+shift+m', allowInInputs: true, handler: () => a.setPanelOpen(!a.panelOpen) }]);

  const insights = useMemo(() => a.run?.insights ?? [], [a.run]);
  const disabled = useMemo(() => new Set(p.disabledRules), [p.disabledRules]);
  const unread = mode === 'silent' || mode === 'hidden' ? 0 : unreadCount(insights, a.notes, disabled);
  const quiet = quietNow(p);
  const shown = p.presentation !== 'hidden' && mode !== 'hidden';
  const eligible = shown && !a.panelOpen && !importing && !quiet && noteThreshold(mode,p.minSeverity)!==null;
  const activeNote = eligible && bubble && !disabled.has(bubble.ruleId) && isCurrentFinding(bubble,insights) ? bubble : null;
  useEffect(()=>{if(bubble&&!activeNote)setBubble(null);},[bubble,activeNote]);

  // MORI's face follows the findings (not in Silent): critical, or a warning while something worth acting on is unread.
  const top = insights.find((i) => !disabled.has(i.ruleId) && !a.notes.find((n) => n.id === i.id && n.fingerprint === i.fingerprint && (n.read || n.reviewed || n.dismissed)));
  const face: AssistantState | null = mode === 'silent' || !top ? null : top.severity === 'critical' ? 'critical' : top.severity === 'act' ? 'warning' : null;
  useAssistantSignal(face, !a.panelOpen);

  // One note at a time, when nothing else needs the user's attention.
  useEffect(() => {
    if (bubble || !eligible) return;
    const pick = () => nextNote(insights, a.notes, { threshold: mode === 'hidden' ? null : noteThreshold(mode, p.minSeverity), disabled, cooldownMs: p.cooldownHours * 3600_000, quiet }, Date.now());
    const candidate = pick();
    if (!candidate) return;
    const t = window.setInterval(() => {
      if (busy()) return;
      window.clearInterval(t);
      setBubble(candidate);
      a.markShown(candidate);
      a.pulse('speaking');
    }, 2500);
    return () => window.clearInterval(t);
  }, [insights, a.notes, mode, p.minSeverity, p.cooldownHours, disabled, quiet, bubble, a.panelOpen, importing, eligible]); // eslint-disable-line react-hooks/exhaustive-deps
  // A note folds into the count after a while; it is not a modal.
  useEffect(() => {
    if (!bubble) return;
    const t = window.setTimeout(() => setBubble(null), 25_000);
    return () => window.clearTimeout(t);
  }, [bubble]);

  const open = (id?: string) => { setFocus(id ?? null); setBubble(null); a.setPanelOpen(true); };
  const compact = p.presentation === 'compact';
  // Keep the chosen size and character variant, but limit the full body to the height of the status rail.
  const px = SIZES[p.size].compact;
  return (
    <>
      <AssistantEngine />
      {shown ? (
        <aside aria-label="MORI status and notifications" className={cn('mori-companion', 'mori-status-rail', compact ? 'is-compact' : 'is-full')} data-corner={p.corner}>
          <button
            type="button"
            onClick={() => open()}
            className="mori-companion-button"
            aria-label={`${p.name}: ${STATE_LABEL[a.state]}${unread ? `, ${unread} unread finding${unread === 1 ? '' : 's'}` : ''}. Open the assistant panel (Ctrl Shift M)`}
            title={`${p.name} · ${STATE_LABEL[a.state]} (Ctrl Shift M)`}
          >
            <LiveMori size={px} variant={compact ? 'face' : 'full'} decorative />
            {unread ? <span className="mori-badge" aria-hidden>{unread > 9 ? '9+' : unread}</span> : null}
          </button>
          {activeNote ? (
            <div className="mori-rail-note" role="status" aria-live="polite">
              <div className="mori-rail-copy">
                <p className="text-2xs text-ink-3">Global finding · {activeNote.module} · {findingWindow(activeNote,date)}</p>
                <p className="mori-rail-title" title={activeNote.title}>{activeNote.title}</p>
                <p className="mori-rail-scope" title={activeNote.scope}>{activeNote.scope} · independent of page filters</p>
              </div>
              <div className="mori-rail-actions">
                <Button size="sm" variant="primary" onClick={()=>open(activeNote.id)}>Show</Button>
                <Button size="sm" variant="ghost" onClick={()=>setBubble(null)}>Later</Button>
                <Button size="sm" variant="ghost" onClick={()=>{a.editNotes([activeNote.id],{dismissed:true});setBubble(null);}}>Dismiss</Button>
              </div>
            </div>
          ) : (
            <div className="mori-rail-idle">
              <span className="text-xs font-medium">{p.name}{SAY[a.state]?` · ${STATE_LABEL[a.state]}`:''}</span>
              {mode!=='silent'?<span className="text-2xs text-ink-3">{unread?`${unread} unread global finding${unread===1?'':'s'}`:'Local findings'}{quiet?' · quiet':''}</span>:null}
              <button type="button" className="text-xs underline underline-offset-2 text-ink-2" onClick={()=>open()}>Open assistant</button>
            </div>
          )}
        </aside>
      ) : null}
      <AssistantPanel focus={focus} />
    </>
  );
}

const SUMMARY_STATE: Record<CoachSummary, AssistantState | null> = { pending: 'analyzing', act: 'warning', watch: 'observing', clear: 'verified', error: null };
type Tab = 'findings' | 'actions' | 'history' | 'period';

/** Expanded panel: MORI's state and scope, the local findings, the action review, history, and this page's period. */
function AssistantPanel({ focus }: { focus: string | null }) {
  const a = useAssistant();
  const ctx = useAssistantContext();
  const { openAction } = useImprovementPanel();
  const [summary, setSummary] = useState<CoachSummary | null>(null);
  const [tab, setTab] = useState<Tab>('findings');
  const [showDismissed, setShowDismissed] = useState(false);
  useAssistantSignal(tab === 'period' && summary ? SUMMARY_STATE[summary] : null, a.panelOpen);
  const close = useCallback(() => a.setPanelOpen(false), [a]);
  const onSummary = useCallback((s: CoachSummary) => setSummary(s), []);
  const p = a.prefs;
  const disabled = useMemo(() => new Set(p.disabledRules), [p.disabledRules]);
  const insights = (a.run?.insights ?? []).filter((i) => !disabled.has(i.ruleId));
  const noteOf = (i: AssistantInsight) => a.notes.find((n) => n.id === i.id && n.fingerprint === i.fingerprint);
  const visible = insights.filter((i) => showDismissed || !noteOf(i)?.dismissed);
  const hidden = insights.length - insights.filter((i) => !noteOf(i)?.dismissed).length;
  const route = routeByPath(ctx.route);
  const mode = modeFor(p, route.id);

  // Opening the panel counts as reading what is listed; it also asks for fresh checks if the last run is old.
  useEffect(() => {
    if (!a.panelOpen) return;
    if (focus) setTab('findings');
    if (!a.run || Date.now() - a.run.ranAt > 5 * 60_000) a.refresh();
  }, [a.panelOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!a.panelOpen || tab !== 'findings' || !insights.length) return;
    const t = window.setTimeout(() => a.editNotes(insights.map((i) => i.id), { read: true }), 1500);
    return () => window.clearTimeout(t);
  }, [a.panelOpen, tab, a.run]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!a.panelOpen || !focus) return;
    const t = window.setTimeout(() => document.getElementById(`mori-insight-${focus}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
    return () => window.clearTimeout(t);
  }, [a.panelOpen, focus]);

  const filterCount = ctx.filters.machines + ctx.filters.programs + ctx.filters.classes;
  const productivityPage = ['/flame','/downtime','/productivity'].includes(ctx.route);
  const pageCoachAvailable=Boolean(ctx.range&&!ctx.investigationId&&!productivityPage);
  useEffect(()=>{if(tab==='period'&&!pageCoachAvailable)setTab('findings');},[tab,pageCoachAvailable]);
  const quiet = quietNow(p);
  const go = (i: AssistantInsight) => { if (i.link?.action) { close(); openAction(i.link.action); } };
  return (
    <Sheet
      open={a.panelOpen}
      onClose={close}
      title={p.name}
      subtitle={subtitleFor(ctx)}
      panelId="assistant"
      width={620}
      actions={<Link to="/settings?section=assistant" onClick={close} className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-ink-2 hover:bg-surface-3 hover:text-ink"><Settings2 size={13} /> Assistant Studio</Link>}
    >
      <div className="space-y-4 p-4">
        <section className="mori-panel-hero flex items-center gap-4 rounded-xl border border-line p-3">
          <LiveMori size={92} />
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-xs text-ink-3">{STATE_LABEL[a.state]} · {MODE_INFO[mode === 'hidden' ? p.mode : mode].label} mode here{quiet ? ' · quiet' : ''}</p>
            <p className="text-sm font-medium text-ink">Let's verify the evidence.</p>
            <p className="text-2xs text-ink-2">Local rules and the app's own formulas. Nothing is sent anywhere.</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Segmented label="Show MORI as" value={p.presentation} onChange={(v: Presentation) => a.update({ presentation: v })}
                options={[{ value: 'compact', label: 'Compact' }, { value: 'companion', label: 'Full body' }, { value: 'hidden', label: 'Hidden' }]} />
              {quiet ? (
                <Button size="sm" variant="ghost" onClick={() => a.update({ dnd: false, snoozeUntil: null })}><BellOff size={12} /> Notes back on</Button>
              ) : (
                <>
                  <Button size="sm" variant="ghost" onClick={() => a.update({ snoozeUntil: new Date(Date.now() + 3600_000).toISOString() })}><Clock3 size={12} /> Snooze 1 h</Button>
                  <Button size="sm" variant="ghost" onClick={() => a.update({ dnd: true })}><BellOff size={12} /> Do not disturb</Button>
                </>
              )}
            </div>
          </div>
        </section>

        <section aria-label="What MORI is looking at" className="rounded-xl border border-line p-3 text-xs">
          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            <div><p className="text-2xs text-ink-3">Module</p><p className="font-medium">{ctx.module}</p></div>
            <div><p className="text-2xs text-ink-3">{productivityPage?'Productivity selection':'Workloss filter period'}</p><p className="font-medium tabular">{productivityPage?'See period on page':ctx.range?`${date(ctx.range.from)} – ${date(ctx.range.to)}`:'—'}</p></div>
            <div><p className="text-2xs text-ink-3">{productivityPage?'Productivity scope':'Workloss filters'}</p><p className="font-medium">{productivityPage?'See machine / group filters on page':filterCount?`${ctx.filters.machines} machine, ${ctx.filters.programs} program, ${ctx.filters.classes} class selections`:'None: whole plant'}</p></div>
            <div><p className="text-2xs text-ink-3">Workloss data through</p><p className="font-medium tabular">{ctx.freshness.workloss ? date(ctx.freshness.workloss) : 'No data yet'}</p></div>
          </div>
          <p className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2 text-2xs text-ink-3">
            Global findings do not follow page filters. Workloss: 28 days to latest complete production; OEE and downtime: 28 days through today for flame machines. Actions and investigations have their own scope. Each finding shows its actual period and evidence.
            {a.run ? ` Checked at ${new Date(a.run.ranAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : ' Checking…'}
            <button type="button" onClick={a.refresh} className="inline-flex items-center gap-1 text-ink-2 underline-offset-2 hover:underline"><RefreshCw size={11} /> Check now</button>
          </p>
        </section>

        {ctx.investigationId ? (
          <section className="rounded-xl border border-line p-3 text-xs">
            <p className="font-medium text-ink">This investigation</p>
            <p className="mt-0.5 text-ink-2">Its Coach reviews the TBP steps, evidence, why-chains and countermeasures. Drafts go into a field only when you choose.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Link to={`/investigations/${ctx.investigationId}?step=coach`} onClick={close} className="inline-flex h-7 items-center rounded-md border border-line bg-surface px-2.5 text-xs hover:border-line-strong">Open its Coach</Link>
              <Link to={`/investigations/${ctx.investigationId}/a3`} onClick={close} className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-surface px-2.5 text-xs hover:border-line-strong"><FileText size={12} /> Open the A3</Link>
            </div>
          </section>
        ) : null}

        <Tabs value={tab} onChange={setTab} items={[
          { value: 'findings', label: 'Findings', count: insights.filter((i) => !noteOf(i)?.dismissed).length },
          { value: 'actions', label: 'Action review' },
          { value: 'history', label: 'History' },
          ...(pageCoachAvailable ? [{ value: 'period' as const, label: 'Workloss filters' }] : []),
        ]} />

        {tab === 'findings' ? (
          <section aria-label="Global findings" className="space-y-2">
            <p className="text-xs text-ink-3">Global checks · independent of current page filters</p>
            {!a.run ? <p className="text-xs text-ink-3">Checking…</p> : visible.length ? visible.map((i) => (
              <InsightItem key={i.id} insight={i} note={noteOf(i)} highlighted={focus === i.id} onClose={close} onOpenAction={() => go(i)}
                onReview={() => a.editNotes([i.id], { reviewed: true, read: true })} onDismiss={() => a.editNotes([i.id], { dismissed: !noteOf(i)?.dismissed })} />
            )) : <p className="rounded-lg border border-line p-3 text-xs text-ink-2">Nothing to report from the local rules right now.</p>}
            {hidden ? <button type="button" onClick={() => setShowDismissed(!showDismissed)} className="text-2xs text-ink-3 underline-offset-2 hover:underline">{showDismissed ? 'Hide dismissed' : `Show ${hidden} dismissed`}</button> : null}
          </section>
        ) : tab === 'actions' ? (
          <ActionReviewView review={a.run?.review ?? null} deadlineDays={p.deadlineDays} onOpen={(id) => { close(); openAction(id); }} onClose={close} />
        ) : tab === 'history' ? (
          <HistoryView notes={a.notes} onClear={a.clearHistory} />
        ) : (
          <section aria-label="Findings for this page's period">
            <p className="mb-2 text-xs text-ink-2">The Workloss Coach checks the selected Workloss period and filters.</p>
            {a.panelOpen ? <PlantCoach onLeave={close} onSummary={onSummary} /> : null}
          </section>
        )}
        <button type="button" onClick={close} className="inline-flex items-center gap-1 text-2xs text-ink-3 hover:text-ink"><X size={11} /> Close (Esc)</button>
      </div>
    </Sheet>
  );
}
