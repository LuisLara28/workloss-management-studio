/**
 * A traceable local insight (MORI brief section 15) and when it may interrupt again. Produced by the rule engine in
 * ./rules.ts from the app's own repositories and formulas; nothing here calls an external service.
 */
export type InsightSeverity = 'info' | 'watch' | 'act' | 'critical';
export type InsightOrigin = 'rule' | 'calculation' | 'user' | 'evidence' | 'ai';
export const ORIGIN_LABEL: Record<InsightOrigin, string> = {
  rule: 'Local rule', calculation: 'Calculation engine', user: 'Your observation', evidence: 'Historical evidence', ai: 'AI interpretation',
};
export const SEVERITY_RANK: Record<InsightSeverity, number> = { info: 0, watch: 1, act: 2, critical: 3 };

export interface AssistantInsight {
  id: string;
  ruleId: string;
  type: string;
  severity: InsightSeverity;
  origin: InsightOrigin;
  module: string;
  entity: { kind: 'plant' | 'program' | 'machine' | 'order' | 'defect' | 'investigation' | 'action' | 'project' | 'source'; id: string | number | null; label: string };
  range: { from: string; to: string } | null;
  scope: string;
  trigger: string;
  evidence: string[];
  explanation: string;
  nextStep: string;
  createdAt: string;
  /** Changes when the underlying numbers change; an unchanged issue keeps the same fingerprint. */
  fingerprint: string;
  read: boolean;
  dismissed: boolean;
  resolved?: boolean;
  /** Where to look: a page, an investigation step, or an action to open. */
  link?: { to?: string; action?: number; label: string };
  /** Short facts behind the finding (label, value). */
  facts?: { label: string; value: string }[];
  title: string;
}

export interface NotificationRecord { ruleId: string; entityKey: string; fingerprint: string; shownAt: number; dismissed: boolean }

export const entityKey = (i: Pick<AssistantInsight, 'entity'>) => `${i.entity.kind}:${i.entity.id ?? '-'}`;

/**
 * Whether an insight may interrupt again: never for an unchanged issue the user dismissed, not within the cooldown for
 * the same rule and entity, and again at once when its numbers changed (new fingerprint) and it got more severe.
 */
export function shouldNotify(i: AssistantInsight, history: readonly NotificationRecord[], now: number, cooldownMs: number, severityRank: Record<InsightSeverity, number> = { info: 0, watch: 1, act: 2, critical: 3 }, lastSeverity?: InsightSeverity): boolean {
  const key = entityKey(i);
  const prior = history.filter((h) => h.ruleId === i.ruleId && h.entityKey === key).sort((a, b) => b.shownAt - a.shownAt);
  const last = prior[0];
  if (!last) return true;
  if (last.fingerprint === i.fingerprint) return !last.dismissed && now - last.shownAt >= cooldownMs;
  if (lastSeverity && severityRank[i.severity] > severityRank[lastSeverity]) return true;
  return now - last.shownAt >= cooldownMs;
}
