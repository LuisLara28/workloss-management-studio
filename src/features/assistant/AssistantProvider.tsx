import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getDb } from '@/database/client';
import { isProductivityDemoPreview } from '@/services/demo/preview-mode';
import { useImportRun } from '@/features/productivity/state';
import { getRawSetting, setSetting } from '@/repositories/settings.repo';
import type { AssistantInsight } from '@/services/assistant/insights';
import { syncNotes, type NoteRecord } from '@/services/assistant/notes';
import type { ActionReview } from '@/services/assistant/rules';
import { TRANSIENT, type AssistantState } from './character/expressions';
import { ASSISTANT_LOCAL_KEY, ASSISTANT_SETTING_KEY, parseAssistantPrefs, type AssistantPrefs } from './preferences';

const NOTES_SETTING_KEY = 'assistant.notes';
const NOTES_LOCAL_KEY = 'wms.assistant.notes';

/** Result of the last run of the local rules. */
export interface EngineRun { insights: AssistantInsight[]; review: ActionReview | null; ranAt: number }

/**
 * One assistant for the whole app (brief section 11): its preferences, whether the panel is open, and the state the
 * character shows. Mounted above the routes, so navigating never resets it.
 *
 * The state comes from signals: any part of the app can say "while this is true, MORI is analyzing / has a warning"
 * (useAssistantSignal). The strongest active signal wins; with none, MORI is idle, and after a long time without
 * input it sleeps. Phase B's insight engine will raise its findings through the same signals.
 */
const PRIORITY: AssistantState[] = ['critical', 'warning', 'questioning', 'analyzing', 'thinking', 'reviewingEvidence', 'trackingActions', 'suggesting', 'celebrating', 'verified', 'speaking', 'listening', 'observing', 'offline', 'idle'];
const SLEEP_AFTER_MS = 15 * 60 * 1000;

interface Signal { id: number; state: AssistantState }
interface AssistantCtx {
  prefs: AssistantPrefs;
  update: (patch: Partial<AssistantPrefs>) => void;
  reset: () => void;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  state: AssistantState;
  raise: (state: AssistantState) => () => void;
  /** Shows a state once (celebrating, blinking), then goes back. */
  pulse: (state: AssistantState) => void;
  /** Local findings and what the user did with them. */
  run: EngineRun | null;
  setRun: (run: EngineRun) => void;
  notes: NoteRecord[];
  editNotes: (ids: readonly string[], patch: Partial<Pick<NoteRecord, 'read' | 'reviewed' | 'dismissed'>>) => void;
  markShown: (insight: AssistantInsight) => void;
  clearHistory: () => void;
  /** Ask the engine for a fresh run (panel open, "Run checks now"). */
  refreshKey: number;
  refresh: () => void;
}
const Ctx = createContext<AssistantCtx | null>(null);

/** Picks the state to show from the active signals (exported for tests). */
export function resolveState(signals: readonly AssistantState[], asleep: boolean): AssistantState {
  if (!signals.length) return asleep ? 'sleeping' : 'idle';
  return [...signals].sort((a, b) => PRIORITY.indexOf(a) - PRIORITY.indexOf(b))[0]!;
}

function readLocal(): AssistantPrefs {
  try {
    const raw = localStorage.getItem(ASSISTANT_LOCAL_KEY);
    return parseAssistantPrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return parseAssistantPrefs(null);
  }
}

function readNotes(): NoteRecord[] {
  if(isProductivityDemoPreview)return [];
  try {
    const raw = localStorage.getItem(NOTES_LOCAL_KEY);
    const v: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? (v as NoteRecord[]) : [];
  } catch {
    return [];
  }
}

export function AssistantProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<AssistantPrefs>(readLocal);
  const [run, setRunState] = useState<EngineRun | null>(null);
  const [notes, setNotes] = useState<NoteRecord[]>(readNotes);
  const [refreshKey, setRefreshKey] = useState(0);
  const notesTimer = useRef<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [signals, setSignals] = useState<Signal[]>([]);
  const [pulse, setPulse] = useState<AssistantState | null>(null);
  const [asleep, setAsleep] = useState(false);
  const seq = useRef(0);
  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const db = await getDb();
        const [stored, storedNotes] = await Promise.all([getRawSetting(db, ASSISTANT_SETTING_KEY), getRawSetting(db, NOTES_SETTING_KEY)]);
        if (alive && stored) setPrefs(parseAssistantPrefs(stored));
        if (alive && Array.isArray(storedNotes)) setNotes(storedNotes as NoteRecord[]);
      } catch { /* database not ready: keep the local copy */ }
    })();
    return () => { alive = false; };
  }, []);

  // Notes are saved like preferences: a local copy at once, the database a moment later.
  const saveNotes = useCallback((next: NoteRecord[]) => {
    try { if(!isProductivityDemoPreview)localStorage.setItem(NOTES_LOCAL_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    if (notesTimer.current) window.clearTimeout(notesTimer.current);
    notesTimer.current = window.setTimeout(() => {
      void (async () => { try { await setSetting(await getDb(), NOTES_SETTING_KEY, next); } catch { /* kept locally */ } })();
    }, 800);
  }, []);
  const changeNotes = useCallback((fn: (n: NoteRecord[]) => NoteRecord[]) => setNotes((prev) => { const next = fn(prev); saveNotes(next); return next; }), [saveNotes]);
  useEffect(() => () => { if (notesTimer.current) window.clearTimeout(notesTimer.current); }, []);

  const persist = useCallback((next: AssistantPrefs) => {
    try { localStorage.setItem(ASSISTANT_LOCAL_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void (async () => { try { await setSetting(await getDb(), ASSISTANT_SETTING_KEY, next); } catch { /* kept locally */ } })();
    }, 400);
  }, []);
  useEffect(() => () => { if (saveTimer.current) window.clearTimeout(saveTimer.current); }, []);

  // Sleep after a long time without input; any key or pointer wakes it.
  useEffect(() => {
    let t = window.setTimeout(() => setAsleep(true), SLEEP_AFTER_MS);
    const wake = () => {
      window.clearTimeout(t);
      setAsleep(false);
      t = window.setTimeout(() => setAsleep(true), SLEEP_AFTER_MS);
    };
    window.addEventListener('pointerdown', wake, { passive: true });
    window.addEventListener('keydown', wake);
    return () => { window.clearTimeout(t); window.removeEventListener('pointerdown', wake); window.removeEventListener('keydown', wake); };
  }, []);

  const raise = useCallback((state: AssistantState) => {
    const id = (seq.current += 1);
    setSignals((s) => [...s, { id, state }]);
    return () => setSignals((s) => s.filter((x) => x.id !== id));
  }, []);

  useEffect(() => {
    if (!pulse) return;
    const t = window.setTimeout(() => setPulse(null), TRANSIENT[pulse] ?? 1200);
    return () => window.clearTimeout(t);
  }, [pulse]);

  // A productivity import is real work worth showing.
  const importing = useImportRun().running;
  const all = useMemo(() => [...signals.map((s) => s.state), ...(importing ? (['analyzing'] as const) : [])], [signals, importing]);
  let state = pulse ?? resolveState(all, asleep);
  if (state === 'celebrating' && !prefs.celebration) state = 'verified';

  const value = useMemo<AssistantCtx>(() => ({
    prefs,
    update: (patch) => setPrefs((p) => { const next = parseAssistantPrefs({ ...p, ...patch }); persist(next); return next; }),
    reset: () => { const next = parseAssistantPrefs(null); persist(next); setPrefs(next); },
    panelOpen,
    setPanelOpen,
    state,
    raise,
    pulse: (s) => setPulse(s),
    run,
    setRun: (r) => { setRunState(r); changeNotes((n) => syncNotes(n, r.insights, r.ranAt)); },
    notes,
    editNotes: (ids, patch) => changeNotes((n) => n.map((x) => (ids.includes(x.id) ? { ...x, ...patch } : x))),
    markShown: (i) => changeNotes((n) => n.map((x) => (x.id === i.id ? { ...x, shownAt: Date.now(), shownFingerprint: i.fingerprint, shownSeverity: i.severity } : x))),
    clearHistory: () => changeNotes((n) => n.filter((x) => x.resolvedAt === null).map((x) => ({ ...x, shownAt: null, shownFingerprint: null, shownSeverity: null }))),
    refreshKey,
    refresh: () => setRefreshKey((k) => k + 1),
  }), [prefs, persist, panelOpen, state, raise, run, notes, changeNotes, refreshKey]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAssistant(): AssistantCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAssistant outside AssistantProvider');
  return c;
}

/** While `active`, MORI shows `state` (unless something stronger is going on). */
export function useAssistantSignal(state: AssistantState | null, active = true) {
  const { raise } = useAssistant();
  useEffect(() => (state && active ? raise(state) : undefined), [raise, state, active]);
}
