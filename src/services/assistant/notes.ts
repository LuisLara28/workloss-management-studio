import { SEVERITY_RANK, shouldNotify, type AssistantInsight, type InsightSeverity } from './insights';

/**
 * What MORI remembers about each finding between sessions (brief sections 21 and 22): when it was first seen and last
 * announced, whether the user read, reviewed or dismissed it, and when it stopped applying. Keyed by insight id; a
 * changed fingerprint (new numbers) makes it new again.
 */
export interface NoteRecord {
  id: string;
  ruleId: string;
  entityKey: string;
  title: string;
  severity: InsightSeverity;
  fingerprint: string;
  firstSeen: number;
  /** Last time a bubble showed it, and the fingerprint and severity it had then. */
  shownAt: number | null;
  shownFingerprint: string | null;
  shownSeverity: InsightSeverity | null;
  read: boolean;
  reviewed: boolean;
  dismissed: boolean;
  resolvedAt: number | null;
}

export const MAX_NOTES = 300;

/** Brings the records up to date with the current findings: new ones added, changed ones reset, gone ones resolved. */
export function syncNotes(notes: readonly NoteRecord[], insights: readonly AssistantInsight[], now: number): NoteRecord[] {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const current = new Set<string>();
  const next: NoteRecord[] = [];
  for (const i of insights) {
    current.add(i.id);
    const prev = byId.get(i.id);
    const entityKey = `${i.entity.kind}:${i.entity.id ?? '-'}`;
    if (!prev) {
      next.push({ id: i.id, ruleId: i.ruleId, entityKey, title: i.title, severity: i.severity, fingerprint: i.fingerprint, firstSeen: now, shownAt: null, shownFingerprint: null, shownSeverity: null, read: false, reviewed: false, dismissed: false, resolvedAt: null });
    } else if (prev.fingerprint !== i.fingerprint || prev.resolvedAt !== null) {
      // New numbers (or back after being resolved): the user has not seen this version yet.
      next.push({ ...prev, title: i.title, severity: i.severity, fingerprint: i.fingerprint, read: false, reviewed: false, dismissed: false, resolvedAt: null });
    } else {
      next.push({ ...prev, title: i.title, severity: i.severity });
    }
  }
  for (const n of notes) if (!current.has(n.id)) next.push(n.resolvedAt === null ? { ...n, resolvedAt: now } : n);
  return next.sort((a, b) => (b.resolvedAt === null ? 1 : 0) - (a.resolvedAt === null ? 1 : 0) || b.firstSeen - a.firstSeen).slice(0, MAX_NOTES);
}

export interface NoteGate {
  threshold: 'watch' | 'act' | 'critical' | null;
  disabled: ReadonlySet<string>;
  cooldownMs: number;
  quiet: boolean;
}

/** The finding to announce now, if any: allowed by mode, rules and quiet time, and not announced within the cooldown. */
export function nextNote(insights: readonly AssistantInsight[], notes: readonly NoteRecord[], gate: NoteGate, now: number): AssistantInsight | null {
  if (gate.quiet || !gate.threshold) return null;
  const min = SEVERITY_RANK[gate.threshold];
  const byId = new Map(notes.map((n) => [n.id, n]));
  for (const i of insights) {
    if (gate.disabled.has(i.ruleId) || SEVERITY_RANK[i.severity] < min) continue;
    const n = byId.get(i.id);
    if (n && (n.dismissed || n.reviewed || n.read) && n.fingerprint === i.fingerprint) continue;
    const history = n && n.shownAt !== null ? [{ ruleId: i.ruleId, entityKey: n.entityKey, fingerprint: n.shownFingerprint ?? '', shownAt: n.shownAt, dismissed: false }] : [];
    if (shouldNotify(i, history, now, gate.cooldownMs, undefined, n?.shownSeverity ?? undefined)) return i;
  }
  return null;
}

/** Findings that count on the avatar badge: current, unread and not dismissed, from watch up. */
export function unreadCount(insights: readonly AssistantInsight[], notes: readonly NoteRecord[], disabled: ReadonlySet<string>): number {
  const byId = new Map(notes.map((n) => [n.id, n]));
  return insights.filter((i) => {
    if (disabled.has(i.ruleId) || SEVERITY_RANK[i.severity] < SEVERITY_RANK.watch) return false;
    const n = byId.get(i.id);
    return !(n && n.fingerprint === i.fingerprint && (n.read || n.reviewed || n.dismissed));
  }).length;
}
