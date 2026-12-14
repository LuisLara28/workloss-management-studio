/**
 * Manufacturing Coach (spec 27). Findings are computed locally from the same repositories and formulas as every page;
 * an optional language model can only add hypotheses on top. Every statement says what kind of statement it is.
 */

export const BASES = ['observed', 'calculated', 'statistical', 'hypothesis', 'verified'] as const;
export type Basis = (typeof BASES)[number];

export const BASIS_INFO: Record<Basis, { label: string; short: string; description: string }> = {
  observed: { label: 'Observed data', short: 'Observed', description: 'Values as imported (Cognos, event log, OEE export), not changed.' },
  calculated: { label: 'Calculated result', short: 'Calculated', description: "Computed with the app's own formulas from observed data." },
  statistical: { label: 'Statistical association', short: 'Association', description: 'A pattern in the data. It points where to look; it does not prove a cause.' },
  hypothesis: { label: 'AI-generated hypothesis', short: 'AI hypothesis', description: 'Suggested by a language model from the data you shared. Not checked.' },
  verified: { label: 'Verified conclusion', short: 'Verified', description: 'Confirmed by the team with a recorded test result and date.' },
};

export type InsightTopic =
  | 'kpi-change' | 'unusual-day' | 'recurring-defect' | 'concentration' | 'opportunity' | 'oee-loss'
  | 'completeness' | 'missing-evidence' | 'rca-questions' | 'five-whys' | 'countermeasures' | 'effectiveness' | 'draft';

export const TOPIC_LABEL: Record<InsightTopic, string> = {
  'kpi-change': 'KPI change', 'unusual-day': 'Unusual Workloss', 'recurring-defect': 'Recurring defects', concentration: 'Concentration of losses',
  opportunity: 'Investigation opportunity', 'oee-loss': 'OEE losses', completeness: 'Investigation completeness', 'missing-evidence': 'Missing evidence',
  'rca-questions': 'Root cause questions', 'five-whys': '5 Whys', countermeasures: 'Countermeasures', effectiveness: 'Effectiveness check', draft: 'Draft',
};

export interface Fact {
  label: string;
  value: string;
  basis: Basis;
}

export interface Insight {
  id: string;
  topic: InsightTopic;
  title: string;
  summary: string;
  /** Kind of statement the summary is. */
  basis: Basis;
  /** act: worth acting on now; watch: keep an eye on; info: context. */
  severity: 'act' | 'watch' | 'info';
  facts: Fact[];
  questions?: string[];
  link?: { to: string; label: string };
  /** A draft the user may insert into a field, never applied without a click. */
  draft?: { field: DraftField; text: string };
  /**
   * Investigations worth starting from this finding. Each opens the Start investigation form filled in; nothing is
   * created until the user saves that form.
   */
  starts?: CoachStart[];
}

/** What the Start investigation form is filled with (the same shape the form accepts from any page). */
export interface CoachStart {
  label: string;
  title: string;
  context: string;
  programId?: number | null;
  machineId?: number | null;
  defectId?: number | null;
  financialImpact?: number;
  recurrence?: 'unknown' | 'isolated' | 'recurrent' | 'chronic';
  sourceType: 'manual' | 'program' | 'defect';
  period: { from: string; to: string };
}

/** Investigation fields a draft can go into (only text fields; nothing that marks, approves or closes). */
export type DraftField = 'clarify.statement' | 'clarify.current' | 'clarify.impact' | 'breakdown.conclusion' | 'evaluate.conclusion' | 'summary';
export const DRAFT_FIELD_LABEL: Record<DraftField, string> = {
  'clarify.statement': 'Problem statement', 'clarify.current': 'Current condition', 'clarify.impact': 'Impact',
  'breakdown.conclusion': 'Point of cause', 'evaluate.conclusion': 'Evaluation conclusion', summary: 'Executive summary',
};

const SEVERITY_ORDER = { act: 0, watch: 1, info: 2 } as const;
export function sortInsights(list: Insight[]): Insight[] {
  return [...list].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

/** Median and median absolute deviation (scaled to σ for normal data); robust to the outliers being looked for. */
export function robustSpread(values: readonly number[]): { median: number; sigma: number } | null {
  if (values.length < 5) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = (xs: number[]) => (xs.length % 2 ? xs[(xs.length - 1) / 2]! : (xs[xs.length / 2 - 1]! + xs[xs.length / 2]!) / 2);
  const median = mid(s);
  const mad = mid(s.map((v) => Math.abs(v - median)).sort((a, b) => a - b));
  return { median, sigma: 1.4826 * mad };
}

/**
 * Exact split of a Workloss % change into segments: rate = Σ net_i / base, so
 * Δrate = Σ (net_i,now / base_now − net_i,before / base_before). Segments present in only one period count as zero
 * in the other. The contributions add up to the total change.
 */
export function rateContributions(
  now: readonly { key: string; label: string; net: number }[],
  before: readonly { key: string; label: string; net: number }[],
  baseNow: number,
  baseBefore: number,
): { key: string; label: string; contribution: number; netNow: number; netBefore: number }[] {
  if (!(baseNow > 0) || !(baseBefore > 0)) return [];
  const keys = new Map<string, { label: string; now: number; before: number }>();
  for (const r of now) keys.set(r.key, { label: r.label, now: r.net, before: 0 });
  for (const r of before) {
    const k = keys.get(r.key);
    if (k) k.before = r.net;
    else keys.set(r.key, { label: r.label, now: 0, before: r.net });
  }
  return [...keys].map(([key, v]) => ({ key, label: v.label, netNow: v.now, netBefore: v.before, contribution: v.now / baseNow - v.before / baseBefore }))
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
}
