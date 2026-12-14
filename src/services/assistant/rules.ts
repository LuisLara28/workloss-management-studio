import type { DbAdapter } from '@/database/adapter';
import { listActions, type ActionRow } from '@/repositories/actions.repo';
import { listOrders } from '@/repositories/orders.repo';
import { eventsDaily } from '@/repositories/productivity-downtime.repo';
import { periodSums } from '@/repositories/workloss.repo';
import { measures } from '@/services/calc/engine';
import { concentration, kpiChange, oeeLosses, opportunities, recurringDefects, unusualDays, type PlantCoachInput } from '@/services/coach/plant';
import type { Insight } from '@/services/coach/model';
import { FLAME_MACHINES } from '@/services/productivity/contracts';
import { flameOee } from '@/services/productivity/kpi';
import { sixBigLosses } from '@/services/productivity/six-big-losses';
import { parseTbp } from '@/services/tbp/model';
import { resolveTarget, type TargetRecord } from '@/services/targets.service';
import { daysBetweenInclusive, shiftISO } from '@/utils/dates';
import { date, hours, money, pct, pp } from '@/utils/format';
import type { CalcConfig } from '@/validators/calc-config.schema';
import type { AssistantInsight, InsightSeverity } from './insights';

/**
 * MORI's local insight engine (brief section 15): deterministic rules over the app's own repositories and formulas.
 * No language model, nothing sent anywhere. Every insight names its rule, scope, period, trigger and evidence, and a
 * fingerprint of the numbers behind it, so an unchanged issue is recognised and not announced again.
 *
 * Plant rules look at the whole plant over the 28 days ending on the latest complete production day (the default
 * period of the app), whatever filters a page has; action and investigation rules look at everything open.
 */
export interface EngineInput {
  db: DbAdapter;
  cfg: CalcConfig;
  targets: readonly TargetRecord[];
  today: string;
  /** Latest complete Workloss production day (data lag applied), null without Workloss data. */
  latestProduction: string | null;
  lagDays: number;
  /** Warn about open actions due within this many days. */
  deadlineDays: number;
  /** ISO timestamp stamped on the insights. */
  now: string;
}

export const RULE_CATEGORIES = { performance: 'Workloss performance', data: 'Data sources', oee: 'OEE and downtime', actions: 'Actions', investigations: 'Investigations' } as const;
export type RuleCategory = keyof typeof RULE_CATEGORIES;

export interface RuleInfo { id: string; label: string; category: RuleCategory }
export const RULES: RuleInfo[] = [
  { id: 'plant-above-target', label: 'Plant Workloss % above its target', category: 'performance' },
  { id: 'programs-above-target', label: 'Programs above target with no open investigation', category: 'performance' },
  { id: 'kpi-rise', label: 'Workloss % rose against the previous period', category: 'performance' },
  { id: 'historical-deviation', label: 'Days far above the usual level', category: 'performance' },
  { id: 'recurring-defect', label: 'Recurring defects', category: 'performance' },
  { id: 'concentrated-loss', label: 'Losses concentrated in a few programs', category: 'performance' },
  { id: 'large-order', label: 'One production order carries a large share of the loss', category: 'performance' },
  { id: 'stale-workloss', label: 'Workloss data behind', category: 'data' },
  { id: 'stale-productivity', label: 'Productivity reports behind or missing', category: 'data' },
  { id: 'incomplete-period', label: 'Current month still incomplete', category: 'data' },
  { id: 'unclassified-downtime', label: 'Unclassified downtime', category: 'oee' },
  { id: 'missing-standard', label: 'Production standard missing (OEE)', category: 'oee' },
  { id: 'suspicious-oee', label: 'Suspicious OEE component', category: 'oee' },
  { id: 'oee-loss', label: 'Low OEE and its weakest factor', category: 'oee' },
  { id: 'overdue-action', label: 'Overdue actions', category: 'actions' },
  { id: 'due-soon', label: 'Actions due soon', category: 'actions' },
  { id: 'missing-owner', label: 'Open actions without owner', category: 'actions' },
  { id: 'blocked-action', label: 'Blocked actions and open dependencies', category: 'actions' },
  { id: 'missing-completion-evidence', label: 'Completed actions without evidence', category: 'actions' },
  { id: 'missing-effectiveness', label: 'Completed countermeasures not checked for effectiveness', category: 'actions' },
  { id: 'investigation-no-baseline', label: 'Investigation without a measurable baseline', category: 'investigations' },
  { id: 'investigation-no-root-cause', label: 'Investigation past step 4 without a verified root cause', category: 'investigations' },
  { id: 'countermeasure-no-cause', label: 'Countermeasure not linked to a cause', category: 'investigations' },
  { id: 'investigation-no-standardization', label: 'Result without standardization', category: 'investigations' },
  { id: 'investigation-stale', label: 'Investigation without recent progress', category: 'investigations' },
];
const RULE = new Map(RULES.map((r) => [r.id, r]));

/** Short stable hash of the numbers behind an insight (FNV-1a). */
export function fingerprint(parts: readonly unknown[]): string {
  let h = 0x811c9dc5;
  for (const c of JSON.stringify(parts)) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

type Draft = Omit<AssistantInsight, 'id' | 'ruleId' | 'type' | 'module' | 'createdAt' | 'read' | 'dismissed' | 'origin' | 'fingerprint'> & { origin?: AssistantInsight['origin']; numbers: unknown[] };
function make(input: EngineInput, ruleId: string, module: string, d: Draft): AssistantInsight {
  const { numbers, ...rest } = d;
  const info = RULE.get(ruleId);
  return {
    ...rest,
    origin: d.origin ?? 'rule',
    id: `${ruleId}:${d.entity.kind}:${d.entity.id ?? '-'}`,
    ruleId, type: info?.category ?? 'performance', module,
    createdAt: input.now, fingerprint: fingerprint([ruleId, ...numbers]), read: false, dismissed: false,
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const SEV: Record<Insight['severity'], InsightSeverity> = { act: 'act', watch: 'watch', info: 'info' };

/** A Coach finding (services/coach/plant) as a traceable insight: same calculation, no second engine. */
function fromCoach(input: EngineInput, ruleId: string, period: { from: string; to: string }, i: Insight | null, nextStep: string, severity?: InsightSeverity): AssistantInsight | null {
  if (!i) return null;
  return make(input, ruleId, 'Workloss', {
    origin: i.basis === 'statistical' ? 'rule' : 'calculation',
    severity: severity ?? SEV[i.severity], entity: { kind: 'plant', id: null, label: 'Whole plant' }, range: period,
    scope: 'Whole plant, machines counted in Workloss', trigger: i.summary, evidence: i.facts.slice(0, 6).map((f) => `${f.label}: ${f.value}`),
    explanation: i.title, nextStep, title: i.title, facts: i.facts.slice(0, 6).map((f) => ({ label: f.label, value: f.value })),
    link: i.link ? { to: i.link.to, label: i.link.label } : undefined, numbers: [i.title, ...i.facts.map((f) => f.value)],
  });
}

// Workloss performance ---------------------------------------------------------------------------------------------

async function performanceRules(input: EngineInput): Promise<AssistantInsight[]> {
  if (!input.latestProduction) return [];
  const to = input.latestProduction;
  const period = { from: shiftISO(to, -27), to };
  const filter = { ...period, machineIds: [], programIds: [], classIds: [] };
  const coach: PlantCoachInput = { db: input.db, cfg: input.cfg, filter, targets: input.targets };
  const safe = <T,>(p: Promise<T>) => p.catch(() => null);
  const [sums, opp, change, unusual, recurring, conc, orders] = await Promise.all([
    safe(periodSums(input.db, filter, input.cfg)), safe(opportunities(coach)), safe(kpiChange(coach)), safe(unusualDays(coach)),
    safe(recurringDefects(coach)), safe(concentration(coach)), safe(listOrders(input.db, { ...filter, sort: { id: 'net', desc: true }, limit: 3 }, input.cfg)),
  ]);
  const out: (AssistantInsight | null)[] = [];
  const m = sums ? measures(sums, input.cfg) : null;
  const target = resolveTarget(input.targets, to, null)?.target.targetRate ?? null;
  if (m && m.rate !== null && target !== null && m.rate > target) {
    out.push(make(input, 'plant-above-target', 'Overview', {
      severity: m.rate > target * 1.25 ? 'critical' : 'act', entity: { kind: 'plant', id: null, label: 'Whole plant' }, range: period,
      scope: 'Whole plant, machines counted in Workloss', trigger: `Workloss % ${pct(m.rate)} > plant target ${pct(target)} on ${date(to)}`,
      evidence: [`Net Workloss ${money(m.netWorkloss)}`, `Workloss base ${money(m.base)}`], title: `Plant Workloss is above target: ${pct(m.rate)} vs ${pct(target)}`,
      explanation: `Over the last 28 days the plant ran ${pp(m.rate - target)} above its Workloss target.`,
      nextStep: 'Look at which programs and machines moved the rate (Workloss Analytics), then decide whether one investigation covers the main contributor.',
      link: { to: '/analytics', label: 'Open Workloss Analytics' }, facts: [{ label: 'Workloss %', value: pct(m.rate) }, { label: 'Target', value: pct(target) }],
      numbers: [m.rate.toFixed(4), target],
    }));
  }
  out.push(fromCoach(input, 'programs-above-target', period, opp, 'Start one investigation for the largest program, or check whether several share a machine or material.'));
  if (change && change.severity !== 'info') out.push(fromCoach(input, 'kpi-rise', period, change, 'Check the program and machine that moved the rate most; a mix change is not a process change.'));
  out.push(fromCoach(input, 'historical-deviation', period, unusual, 'Open the days in Workloss Analytics and look at their orders before drawing a conclusion: an association is not a cause.'));
  out.push(fromCoach(input, 'recurring-defect', period, recurring, 'Check that each recurring defect has an open investigation or countermeasure.'));
  if (conc && conc.severity === 'act') out.push(fromCoach(input, 'concentrated-loss', period, conc, 'Start with the programs that carry most of the loss.'));
  const total = orders && orders.totals.netWorkloss > 0 ? orders.totals.netWorkloss : 0;
  const top = orders?.rows[0];
  if (top && total > 0 && top.m.netWorkloss > 0 && top.m.netWorkloss / total >= 0.2) {
    const share = top.m.netWorkloss / total;
    out.push(make(input, 'large-order', 'Production Orders', {
      severity: share >= 0.35 ? 'act' : 'watch', entity: { kind: 'order', id: top.id, label: top.orderNumber }, range: period,
      scope: 'Whole plant', trigger: `Order ${top.orderNumber} carries ${pct(share, 0)} of the period's Net Workloss`,
      evidence: [`${top.orderNumber}: ${money(top.m.netWorkloss)} on ${top.machine} (${top.program}), ${date(top.date)}`, `Period Net Workloss ${money(total)}`],
      title: `One order carries ${pct(share, 0)} of the loss`, explanation: `Production order ${top.orderNumber} (${top.program} on ${top.machine}, ${date(top.date)}) alone explains ${pct(share, 0)} of the last 28 days' Net Workloss.`,
      nextStep: 'Open the order and its defects; one order can distort a trend, so check the period without it before concluding.',
      link: { to: '/orders', label: 'Open Production Orders' }, facts: [{ label: 'Order', value: top.orderNumber }, { label: 'Net Workloss', value: money(top.m.netWorkloss) }],
      numbers: [top.id, Math.round(top.m.netWorkloss), Math.round(total)],
    }));
  }
  return out.filter((x): x is AssistantInsight => x !== null);
}

// Data sources -----------------------------------------------------------------------------------------------------

async function dataRules(input: EngineInput): Promise<AssistantInsight[]> {
  const out: AssistantInsight[] = [];
  const expected = shiftISO(input.today, -input.lagDays);
  const behind = input.latestProduction ? daysBetweenInclusive(input.latestProduction, expected) - 1 : null;
  if (behind === null || behind > 3) {
    out.push(make(input, 'stale-workloss', 'Data Management', {
      severity: behind === null || behind > 7 ? 'act' : 'watch', entity: { kind: 'source', id: 'workloss', label: 'Cognos Workloss' }, range: null,
      scope: 'Workloss import', trigger: behind === null ? 'No Workloss production data' : `Latest complete production day ${date(input.latestProduction!)} is ${behind} days before ${date(expected)}`,
      evidence: [], title: behind === null ? 'No Workloss data yet' : `Workloss data is ${plural(behind, 'day')} behind`,
      explanation: 'Findings about the plant only cover the days that were imported.',
      nextStep: 'Run the Cognos downloader and import the Workloss reports in Data Management.', link: { to: '/data', label: 'Open Data Management' },
      numbers: [input.latestProduction],
    }));
  }
  const prod = await input.db.select<{ source: string; through: string | null }>(
    `SELECT source, max(coalesce(observed_date_max, period_end)) AS through FROM prod_snapshots WHERE status = 'active' AND source IN ('oee','events') GROUP BY source`,
  ).catch(() => []);
  const has = new Map(prod.map((r) => [r.source, r.through]));
  const lagging = (['oee', 'events'] as const).map((s) => ({ s, through: has.get(s) ?? null })).filter((x) => !x.through || daysBetweenInclusive(x.through, input.today) - 1 > 3);
  if (lagging.length && (prod.length || input.latestProduction)) {
    out.push(make(input, 'stale-productivity', 'Productivity Data', {
      severity: 'watch', entity: { kind: 'source', id: 'productivity', label: 'Productivity reports' }, range: null, scope: 'OEE export and machine events',
      trigger: lagging.map((x) => `${x.s === 'oee' ? 'OEE' : 'Machine events'}: ${x.through ? `through ${date(x.through)}` : 'none imported'}`).join('; '),
      evidence: [], title: lagging.some((x) => !x.through) ? 'Productivity reports missing' : 'Productivity reports are behind',
      explanation: 'OEE, downtime and Six Big Losses only cover the days in the imported reports.',
      nextStep: 'Run Cognos Data Manager and import the Productivity Reports folder.', link: { to: '/productivity', label: 'Open Productivity Data' },
      numbers: lagging.map((x) => x.through),
    }));
  }
  const month = input.today.slice(0, 7);
  const partial = await input.db.select<{ source: string; period_end: string }>(
    `SELECT source, period_end FROM prod_snapshots WHERE status = 'active' AND period_key = ? AND source IN ('oee','events') AND period_end < ?`,
    [month, `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, '0')}`],
  ).catch(() => []);
  if (partial.length) {
    out.push(make(input, 'incomplete-period', 'Productivity Data', {
      severity: 'info', entity: { kind: 'source', id: `month-${month}`, label: month }, range: null, scope: 'Current month of the productivity reports',
      trigger: partial.map((p) => `${p.source === 'oee' ? 'OEE' : 'Machine events'} through ${date(p.period_end)}`).join('; '), evidence: [],
      title: 'This month is still a month to date', explanation: 'Monthly productivity figures for the current month are provisional until the full month is imported.',
      nextStep: 'Compare the current month with closed months only as provisional.', link: { to: '/productivity', label: 'Open Productivity Data' },
      numbers: partial.map((p) => p.period_end),
    }));
  }
  return out;
}

// OEE and downtime -------------------------------------------------------------------------------------------------

async function oeeRules(input: EngineInput): Promise<AssistantInsight[]> {
  const to = input.today;
  const period = { from: shiftISO(to, -27), to };
  const [events, k, losses] = await Promise.all([
    eventsDaily(input.db, { ...period, machines: [...FLAME_MACHINES] }).catch(() => []),
    flameOee(input.db, period).catch(() => []),
    input.latestProduction ? oeeLosses({ db: input.db, cfg: input.cfg, filter: { ...period, machineIds: [], programIds: [], classIds: [] }, targets: input.targets }).catch(() => null) : Promise.resolve(null),
  ]);
  const out: (AssistantInsight | null)[] = [];
  const other = sixBigLosses(events, null).other;
  if (other.unclassified > 0.5) {
    out.push(make(input, 'unclassified-downtime', 'Downtime', {
      severity: other.unclassified > 8 ? 'act' : 'watch', entity: { kind: 'source', id: 'downtime-classification', label: 'Downtime descriptions' }, range: period,
      scope: `Flame machines (${FLAME_MACHINES.join(', ')})`, trigger: `${hours(other.unclassified)} h of stops with a description nobody has classified`,
      evidence: other.topUnclassified.map((x) => `${x.reason}: ${hours(x.hours)} h`), title: `${hours(other.unclassified)} h of downtime unclassified`,
      explanation: 'Unclassified stops count as unplanned availability loss and land in Other stops, so the Six Big Losses split is less reliable.',
      nextStep: 'Classify the largest descriptions in Settings › Downtime classification.', link: { to: '/settings?section=downtime&show=unclassified', label: 'Classify downtime' },
      numbers: [Math.round(other.unclassified * 10), ...other.topUnclassified.map((x) => x.reason)],
    }));
  }
  const tot = k[0];
  if (tot && tot.missing.S > 0) {
    out.push(make(input, 'missing-standard', 'Flame Productivity', {
      severity: tot.missing.S / Math.max(1, tot.rows) > 0.1 ? 'act' : 'watch', entity: { kind: 'source', id: 'oee-standard', label: 'OEE export' }, range: period,
      scope: 'Flame machines, OEE export', trigger: `${plural(tot.missing.S, 'row')} of ${tot.rows} without StdHours`, evidence: [],
      title: 'Performance is incomplete: standard hours missing', explanation: 'Performance cannot be calculated reliably for rows without a production standard; they are left out of the sum, not counted as zero.',
      nextStep: 'Check the machine or program standard behind those runs in Cognos.', link: { to: '/flame', label: 'Open Flame Productivity' }, numbers: [tot.missing.S, tot.rows],
    }));
  }
  if (tot && (tot.flags.performanceOver100 || tot.flags.qualityOver100 || tot.flags.nonpositiveRunHours)) {
    const parts = [tot.flags.performanceOver100 ? `${tot.flags.performanceOver100} runs with performance above 100 %` : '', tot.flags.qualityOver100 ? `${tot.flags.qualityOver100} runs with quality above 100 %` : '', tot.flags.nonpositiveRunHours ? `${tot.flags.nonpositiveRunHours} runs with zero or negative run hours` : ''].filter(Boolean);
    out.push(make(input, 'suspicious-oee', 'Flame Productivity', {
      severity: 'watch', entity: { kind: 'source', id: 'oee-components', label: 'OEE export' }, range: period, scope: 'Flame machines, OEE export',
      trigger: parts.join('; '), evidence: parts, title: 'Some OEE components look wrong', explanation: 'Values above 100 % or zero run hours usually come from a wrong standard or a booking error; they are shown as they are, not corrected.',
      nextStep: 'Open the runs in Productivity Data › Data quality before trusting the period OEE.', link: { to: '/productivity?view=quality', label: 'Open Data quality' }, numbers: parts,
    }));
  }
  if (losses && losses.severity === 'act') out.push(fromCoach(input, 'oee-loss', period, losses, 'Start with the weakest factor of the weakest machine; check whether its largest loss is planned or unplanned.'));
  return out.filter((x): x is AssistantInsight => x !== null).map((x) => ({ ...x, module: x.module === 'Workloss' ? 'Flame Productivity' : x.module }));
}

// Actions ----------------------------------------------------------------------------------------------------------

export interface ActionReview {
  open: number; inProgress: number; blocked: number; pendingVerification: number; effective: number; ineffective: number;
  overdue: ActionRow[]; dueSoon: ActionRow[]; noOwner: ActionRow[]; noEvidence: ActionRow[]; unverified: ActionRow[];
}

/** Counts for the Action Review panel (brief section 18): completion and effectiveness kept apart. */
export function actionReview(rows: readonly ActionRow[], today: string, deadlineDays: number, withAttachments: ReadonlySet<number>): ActionReview {
  const open = rows.filter((r) => r.status !== 'completed' && r.status !== 'cancelled');
  const done = rows.filter((r) => r.status === 'completed');
  const soon = shiftISO(today, deadlineDays);
  return {
    open: open.filter((r) => r.status === 'backlog' || r.status === 'pending').length,
    inProgress: open.filter((r) => r.status === 'in_progress').length,
    blocked: open.filter((r) => r.status === 'blocked' || r.openDependencies > 0).length,
    pendingVerification: rows.filter((r) => r.status === 'in_validation' || (r.status === 'completed' && r.effectiveness === 'pending' && (r.requiresValidation || r.kind === 'countermeasure'))).length,
    effective: done.filter((r) => r.effectiveness === 'effective').length,
    ineffective: rows.filter((r) => r.effectiveness === 'not_effective').length,
    overdue: open.filter((r) => r.overdue),
    dueSoon: open.filter((r) => !r.overdue && r.dueDate !== null && r.dueDate >= today && r.dueDate <= soon),
    noOwner: open.filter((r) => !r.owner),
    noEvidence: done.filter((r) => !r.evidence?.trim() && !withAttachments.has(r.id) && r.completionDate !== null && r.completionDate >= shiftISO(today, -90)),
    // Completed for a week or more, still without an effectiveness verdict.
    unverified: done.filter((r) => r.effectiveness === 'pending' && (r.requiresValidation || r.kind === 'countermeasure') && r.completionDate !== null && r.completionDate <= shiftISO(today, -7)),
  };
}

async function actionRules(input: EngineInput): Promise<{ insights: AssistantInsight[]; review: ActionReview }> {
  const rows = (await listActions(input.db, {}, input.today)).filter((r) => !r.isDemo || true);
  const att = await input.db.select<{ id: number }>("SELECT DISTINCT entity_id AS id FROM attachments WHERE entity_type = 'action'").catch(() => []);
  const review = actionReview(rows, input.today, input.deadlineDays, new Set(att.map((a) => Number(a.id))));
  const out: AssistantInsight[] = [];
  const codes = (list: ActionRow[]) => list.slice(0, 8).map((r) => `${r.code} ${r.title}${r.owner ? ` (${r.owner})` : ''}${r.dueDate ? `, due ${date(r.dueDate)}` : ''}`);
  const one = (list: ActionRow[]) => (list.length === 1 ? { action: list[0]!.id, label: `Open ${list[0]!.code}` } : { to: '/actions', label: 'Open Action Tracker' });
  const base = { entity: { kind: 'action' as const, id: null, label: 'Open actions' }, range: null, scope: 'Every open action' };
  if (review.overdue.length) {
    const worst = Math.max(...review.overdue.map((r) => daysBetweenInclusive(r.dueDate!, input.today) - 1));
    const cm = review.overdue.filter((r) => r.kind === 'countermeasure' || r.kind === 'containment').length;
    out.push(make(input, 'overdue-action', 'Action Tracker', {
      ...base, severity: cm || worst > 14 ? 'act' : 'watch', trigger: `${plural(review.overdue.length, 'open action')} past the due date; the oldest ${plural(worst, 'day')} late`,
      evidence: codes(review.overdue), title: `${plural(review.overdue.length, 'action is', 'actions are')} overdue`,
      explanation: cm ? `${plural(cm, 'countermeasure')} among them: an investigation should not move to effectiveness verification until their status is clear.` : 'Overdue work either needs a new date with a reason, or help to finish.',
      nextStep: 'Review each overdue item with its owner: new date and reason, or finish it.', link: one(review.overdue), facts: [{ label: 'Overdue', value: String(review.overdue.length) }, { label: 'Oldest', value: `${worst} days late` }],
      numbers: review.overdue.map((r) => r.id).sort(),
    }));
  }
  if (review.dueSoon.length) {
    out.push(make(input, 'due-soon', 'Action Tracker', {
      ...base, severity: 'watch', trigger: `${plural(review.dueSoon.length, 'action')} due within ${input.deadlineDays} days`, evidence: codes(review.dueSoon),
      title: `${plural(review.dueSoon.length, 'action')} due in the next ${input.deadlineDays} days`, explanation: 'A reminder before the date passes.',
      nextStep: 'Check progress with the owners now rather than after the due date.', link: one(review.dueSoon), numbers: review.dueSoon.map((r) => r.id).sort(),
    }));
  }
  if (review.noOwner.length) {
    out.push(make(input, 'missing-owner', 'Action Tracker', {
      ...base, severity: 'watch', trigger: `${plural(review.noOwner.length, 'open action')} without an owner`, evidence: codes(review.noOwner),
      title: `${plural(review.noOwner.length, 'action has', 'actions have')} no owner`, explanation: 'Work without an owner rarely gets done on time.',
      nextStep: 'Give each one an owner and a due date.', link: one(review.noOwner), numbers: review.noOwner.map((r) => r.id).sort(),
    }));
  }
  const blocked = rows.filter((r) => r.status === 'blocked' || (r.openDependencies > 0 && r.status !== 'completed' && r.status !== 'cancelled' && r.dueDate !== null && r.dueDate <= shiftISO(input.today, input.deadlineDays)));
  if (blocked.length) {
    out.push(make(input, 'blocked-action', 'Action Tracker', {
      ...base, severity: 'watch', trigger: `${plural(blocked.length, 'action')} blocked, or waiting for unfinished work and due soon`, evidence: codes(blocked),
      title: `${plural(blocked.length, 'action is', 'actions are')} blocked`, explanation: 'Blocked items and unfinished dependencies delay everything after them.',
      nextStep: 'Clear the blocker or the dependency, or move the dates with a reason.', link: one(blocked), numbers: blocked.map((r) => r.id).sort(),
    }));
  }
  if (review.noEvidence.length) {
    out.push(make(input, 'missing-completion-evidence', 'Action Tracker', {
      entity: { kind: 'action', id: null, label: 'Completed actions' }, range: { from: shiftISO(input.today, -90), to: input.today }, scope: 'Actions completed in the last 90 days',
      severity: 'watch', trigger: `${plural(review.noEvidence.length, 'completed action')} without evidence text or attachment`, evidence: codes(review.noEvidence),
      title: `${plural(review.noEvidence.length, 'completed action')} without evidence`, explanation: 'Without evidence nobody can check later what was done.',
      nextStep: 'Add what was done (photo, document, measurement) to each action.', link: one(review.noEvidence), numbers: review.noEvidence.map((r) => r.id).sort(),
    }));
  }
  if (review.unverified.length) {
    out.push(make(input, 'missing-effectiveness', 'Action Tracker', {
      entity: { kind: 'action', id: null, label: 'Completed countermeasures' }, range: null, scope: 'Completed countermeasures and actions that need validation',
      severity: 'act', trigger: `${plural(review.unverified.length, 'action')} completed a week or more ago with effectiveness still pending`, evidence: codes(review.unverified),
      title: `${plural(review.unverified.length, 'countermeasure')} not checked for effectiveness`,
      explanation: 'Completed is not the same as effective: the expected improvement has not been verified yet.',
      nextStep: 'Compare before and after (investigation step 7) and record effective or not effective with its date.', link: one(review.unverified),
      numbers: review.unverified.map((r) => r.id).sort(),
    }));
  }
  return { insights: out, review };
}

// Investigations ---------------------------------------------------------------------------------------------------

async function investigationRules(input: EngineInput): Promise<AssistantInsight[]> {
  const rows = await input.db.select<{ id: number; code: string; title: string; status: string; step: number; updated: string; data: string | null; tbp_updated: string | null; roots: number; unlinked: number; closure: string | null }>(`
    SELECT i.id, i.code, i.title, i.status, i.tbp_step AS step, i.updated_at AS updated, t.data, t.updated_at AS tbp_updated, i.closure_date AS closure,
      (SELECT COUNT(*) FROM investigation_causes c WHERE c.investigation_id = i.id AND c.is_root = 1 AND c.status = 'verified') AS roots,
      (SELECT COUNT(*) FROM actions a WHERE a.investigation_id = i.id AND a.kind = 'countermeasure' AND a.cause_id IS NULL AND a.status <> 'cancelled') AS unlinked
    FROM investigations i LEFT JOIN investigation_tbp t ON t.investigation_id = i.id
    WHERE i.status NOT IN ('cancelled') AND (i.status <> 'closed' OR i.closure_date >= ?)`, [shiftISO(input.today, -90)]).catch(() => []);
  const out: AssistantInsight[] = [];
  for (const r of rows) {
    let doc;
    try { doc = parseTbp(r.data ? JSON.parse(r.data) : {}); } catch { doc = parseTbp({}); }
    const open = r.status !== 'closed';
    const entity = { kind: 'investigation' as const, id: r.id, label: `${r.code} ${r.title}` };
    const common = { entity, range: null, scope: `${r.code} ${r.title}` };
    const at = (step: number, label: string) => ({ to: `/investigations/${r.id}?step=${step}`, label });
    if (open && r.step >= 3 && (doc.target.baseline == null || doc.target.target == null)) {
      out.push(make(input, 'investigation-no-baseline', 'Investigations', {
        ...common, severity: 'watch', trigger: `Team on step ${r.step}; ${doc.target.baseline == null ? 'no baseline value' : 'no target value'} in step 3`, evidence: [],
        title: `${r.code} has no measurable baseline`, explanation: 'Without a baseline and a target, the result in step 7 cannot be judged.',
        nextStep: 'Set baseline, target and date in step 3 (the baseline period of step 1 gives the numbers).', link: at(3, 'Open step 3'), numbers: [r.step, doc.target.baseline, doc.target.target],
      }));
    }
    if (open && r.step >= 5 && Number(r.roots) === 0) {
      out.push(make(input, 'investigation-no-root-cause', 'Investigations', {
        ...common, severity: 'act', trigger: `Team on step ${r.step} with no verified root cause`, evidence: [],
        title: `${r.code} is past root cause without a verified one`, explanation: 'A countermeasure for an unverified cause may treat a symptom. A suspected cause is a hypothesis until a test result and date confirm it.',
        nextStep: 'Verify the leading hypothesis in step 4 (test or go-and-see result, and the date), then mark the root cause.', link: at(4, 'Open step 4'), numbers: [r.step, Number(r.roots)],
      }));
    }
    if (Number(r.unlinked) > 0) {
      out.push(make(input, 'countermeasure-no-cause', 'Investigations', {
        ...common, severity: 'watch', trigger: `${plural(Number(r.unlinked), 'countermeasure')} without a linked cause`, evidence: [],
        title: `${r.code}: ${plural(Number(r.unlinked), 'countermeasure')} not linked to a cause`, explanation: 'Each countermeasure should say which cause it removes; otherwise nobody can tell whether the root cause is addressed.',
        nextStep: 'Link each countermeasure to its cause in step 5.', link: at(5, 'Open step 5'), numbers: [Number(r.unlinked)],
      }));
    }
    if ((r.step >= 8 || !open) && doc.evaluate.afterValue != null && !doc.standardize.items.length) {
      out.push(make(input, 'investigation-no-standardization', 'Investigations', {
        ...common, severity: 'watch', trigger: 'A result was recorded but nothing was standardized', evidence: [],
        title: `${r.code} has a result but no standard update`, explanation: 'Without an updated standard (work instruction, control plan, training) the gain tends to fade.',
        nextStep: 'Record the standard updates and their owners in step 8.', link: at(8, 'Open step 8'), numbers: [doc.evaluate.afterValue],
      }));
    }
    const last = [r.updated, r.tbp_updated].filter(Boolean).sort().pop()?.slice(0, 10);
    if (open && last && daysBetweenInclusive(last, input.today) - 1 > 21) {
      const idle = daysBetweenInclusive(last, input.today) - 1;
      out.push(make(input, 'investigation-stale', 'Investigations', {
        ...common, severity: 'watch', trigger: `No change for ${idle} days (last on ${date(last)})`, evidence: [],
        title: `${r.code} has not moved for ${idle} days`, explanation: 'An open investigation without progress usually needs a decision: continue, block with a reason, or close.',
        nextStep: 'Agree the next step with the team, or mark it blocked with the reason.', link: at(r.step, `Open step ${r.step}`), numbers: [last],
      }));
    }
  }
  return out;
}

/** Runs every rule; a failing rule never stops the others. Disabled rules are left out by the caller. */
export async function runRules(input: EngineInput): Promise<{ insights: AssistantInsight[]; review: ActionReview | null }> {
  const settle = <T,>(p: Promise<T>, fallback: T) => p.catch((e: unknown) => { console.warn('MORI rule group failed', e); return fallback; });
  const [perf, data, oee, actions, inv] = await Promise.all([
    settle(performanceRules(input), []), settle(dataRules(input), []), settle(oeeRules(input), []),
    settle(actionRules(input), null), settle(investigationRules(input), []),
  ]);
  const rank = { critical: 0, act: 1, watch: 2, info: 3 } as const;
  const insights = [...perf, ...data, ...oee, ...(actions?.insights ?? []), ...inv].sort((a, b) => rank[a.severity] - rank[b.severity]);
  return { insights, review: actions?.review ?? null };
}
