import type { ScopeFigures } from '@/repositories/tbp-breakdown.repo';
import { workCounts, type TbpHeader, type WorkItem } from '@/repositories/tbp.repo';
import type { Evidence } from '@/services/evidence/model';
import { DIMENSION_LABEL, TBP_STEPS, stepStatus, type Cause, type CauseCategory, type TbpData } from '@/services/tbp/model';
import { money, pct } from '@/utils/format';
import { sortInsights, type Insight } from './model';

/**
 * Investigation review (spec 27): what is missing, which evidence would support the story, questions for the root
 * cause, a check of the 5 Whys chains, and drafts built from the investigation's own data. Nothing here writes: drafts
 * are inserted only when the user chooses to, and never mark causes verified, approve or close anything.
 */
export interface InvestigationCoachInput {
  header: TbpHeader;
  data: TbpData;
  causes: readonly Cause[];
  work: readonly WorkItem[];
  evidence: readonly Evidence[];
  categories: readonly CauseCategory[];
  /** Totals of the investigation scope over its baseline period (step 1), when available. */
  baseline?: ScopeFigures | null;
  today: string;
}

const has = (s?: string | null) => Boolean(s && s.trim());
const DONE = new Set(['completed', 'cancelled']);

/**
 * What is missing, focused on where the team is: gaps of the steps up to the next one, plus anything wrong with work
 * that already exists (late items, unlinked countermeasures). Missing content of later steps is only counted, so the
 * list does not ask for step 8 while the team is still clarifying the problem.
 */
export function completeness(i: InvestigationCoachInput): Insight {
  // Same counting as the workspace rail, so both say the same number of steps are done.
  const status = stepStatus(i.data, i.causes, workCounts(i.work));
  const gaps: { step: number; text: string; existing?: boolean }[] = [];
  const add = (step: number, text: string, existing = false) => gaps.push({ step, text: `Step ${step}: ${text}`, existing });
  const c = i.data.clarify;
  if (!has(c.statement)) add(1, 'no problem statement.');
  if (!has(c.current) || !has(c.desired)) add(1, 'current or desired condition missing.');
  if (!c.baselineFrom || !c.baselineTo) add(1, 'no baseline period.');
  if (!i.data.breakdown.levels.length) add(2, 'the problem is not broken down yet.');
  else if (i.data.breakdown.levels.some((l) => !has(l.rationale))) add(2, 'some breakdown levels have no reason recorded.', true);
  const t = i.data.target;
  if (t.baseline == null || t.target == null || !t.due) add(3, 'baseline, target or due date missing.');
  if (!has(t.owner)) add(3, 'no owner for the target.');
  const verified = i.causes.filter((x) => x.status === 'verified');
  if (!verified.length) add(4, 'no verified cause yet (a cause needs a test result and a date).');
  const cm = i.work.filter((w) => w.kind === 'countermeasure');
  const noCause = cm.filter((w) => w.causeId === null);
  if (noCause.length) add(5, `${noCause.length} countermeasure${noCause.length === 1 ? ' is' : 's are'} not linked to a cause.`, true);
  const roots = verified.filter((x) => x.isRoot);
  const uncovered = roots.filter((r) => !cm.some((w) => w.causeId === r.id));
  if (uncovered.length) add(5, `${uncovered.length} verified root cause${uncovered.length === 1 ? ' has' : 's have'} no countermeasure.`, true);
  const noOwner = i.work.filter((w) => !DONE.has(w.status) && (!w.ownerName || !w.dueDate));
  if (noOwner.length) add(6, `${noOwner.length} open item${noOwner.length === 1 ? '' : 's'} without owner or due date.`, true);
  const late = i.work.filter((w) => !DONE.has(w.status) && w.dueDate && w.dueDate < i.today);
  if (late.length) add(6, `${late.length} item${late.length === 1 ? ' is' : 's are'} past due.`, true);
  const e = i.data.evaluate;
  if (cm.length && e.afterValue == null) add(7, 'no after value to compare with the baseline.');
  if (e.verifiedSavings != null && (!has(e.verifiedBy) || !e.verifiedDate)) add(7, 'verified savings without who verified them and when.', true);
  const st = i.data.standardize;
  if (e.afterValue != null && !st.items.length) add(8, 'nothing standardized yet.');
  const horizon = i.header.step + 1;
  const now = gaps.filter((g) => g.step <= horizon || g.existing);
  const later = gaps.length - now.length;
  const done = status.filter((s) => s.done).length;
  return {
    id: 'completeness', topic: 'completeness', basis: 'calculated',
    severity: now.length > 4 ? 'act' : now.length ? 'watch' : 'info',
    title: `${done} of 8 steps complete; ${now.length ? `${now.length} thing${now.length === 1 ? '' : 's'} to do now` : 'nothing missing for now'}`,
    summary: `The team is on step ${i.header.step} (${TBP_STEPS[i.header.step - 1]!.title}). Shown: what is missing up to step ${Math.min(8, horizon)} and problems with work already recorded. Moving between steps stays the team's decision.`,
    facts: [
      ...status.filter((s) => s.step <= horizon && !s.done).map((s) => ({ label: `${s.step}. ${TBP_STEPS[s.step - 1]!.short}`, value: s.hint, basis: 'calculated' as const })),
      ...now.map((g) => ({ label: 'Gap', value: g.text, basis: 'calculated' as const })),
      ...(later ? [{ label: 'Later steps', value: `${later} item${later === 1 ? '' : 's'} for when the team gets there.`, basis: 'calculated' as const }] : []),
    ],
  };
}

export function missingEvidence(i: InvestigationCoachInput): Insight | null {
  const byStep = (n: number) => i.evidence.filter((e) => e.tbpStep === n);
  const out: string[] = [];
  if (!byStep(1).length) out.push('Step 1: a baseline trend (three months of the KPI in scope) shows the problem is real and how big.');
  if (i.data.breakdown.levels.length && !byStep(2).length) out.push('Step 2: a Pareto or breakdown chart for each level explains why the team narrowed it there.');
  if (i.causes.some((c) => c.status === 'verified') && !byStep(4).length && !i.causes.some((c) => has(c.evidence))) out.push('Step 4: the test or check behind each verified cause (data, photos, measurement).');
  if (i.data.evaluate.afterValue != null && !byStep(7).length) out.push('Step 7: before/after evidence over the same scope and comparable periods.');
  if (!out.length) return null;
  return {
    id: 'missing-evidence', topic: 'missing-evidence', basis: 'calculated', severity: 'watch',
    title: `${out.length} piece${out.length === 1 ? '' : 's'} of evidence would strengthen the story`,
    summary: 'Evidence snapshots keep the data, filters and rules they were taken with, so the story stays the same when new data is imported. Capture them from Program Explorer, Downtime, Flame or the Evidence panel.',
    facts: out.map((t) => ({ label: 'Suggested', value: t, basis: 'calculated' as const })),
  };
}

/** Engineering questions from the cause categories, made specific to the investigation's machine, program and defect. */
export function rcaQuestions(i: InvestigationCoachInput): Insight {
  const h = i.header;
  const where = [h.machineCode && `on ${h.machineCode}`, h.programCode && `for ${h.programCode}`].filter(Boolean).join(' ');
  const what = h.defectName ? `${h.defectName}` : 'the loss';
  const specific = [
    `When did ${what} start ${where}? What changed around that date (setup, material lot, maintenance, crew, standard)?`,
    `Does ${what} happen on other machines or programs with the same setup or material? If not, what is different here?`,
    `Is ${what} tied to a shift, a day of the week or the start of a run?`,
    'Which measurement shows the problem, and has its method or classification changed?',
  ];
  const level = i.data.breakdown.levels.at(-1);
  if (level) specific.push(`The breakdown points to ${DIMENSION_LABEL[level.dimension].toLowerCase()} ${level.label}: what is physically different at that point?`);
  const covered = new Set(i.causes.map((c) => c.category).filter(Boolean));
  const open = i.categories.filter((c) => !covered.has(c.key));
  return {
    id: 'rca-questions', topic: 'rca-questions', basis: 'calculated', severity: 'info',
    title: open.length ? `${open.length} cause categor${open.length === 1 ? 'y has' : 'ies have'} no candidate cause yet` : 'Every cause category has at least one candidate',
    summary: 'Questions to test with data on the floor. They are prompts, not causes.',
    facts: open.map((c) => ({ label: c.label, value: 'No candidate cause recorded', basis: 'calculated' as const })),
    questions: [...specific, ...open.flatMap((c) => c.questions.slice(0, 2).map((q) => `${c.label}: ${q}`))],
  };
}

/** Checks each why-chain: depth, an end point that is a cause, and causes marked verified without a test. */
export function fiveWhys(i: InvestigationCoachInput): Insight | null {
  if (!i.causes.length) return null;
  const children = new Map<number | null, Cause[]>();
  for (const c of i.causes) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c]);
  const leaves = i.causes.filter((c) => !(children.get(c.id)?.length) && c.status !== 'rejected');
  const depth = (c: Cause): number => {
    let d = 1;
    let p = c.parentId;
    const seen = new Set<number>();
    while (p !== null && !seen.has(p)) {
      seen.add(p);
      d++;
      p = i.causes.find((x) => x.id === p)?.parentId ?? null;
    }
    return d;
  };
  const shallow = leaves.filter((c) => depth(c) < 3 && c.kind === 'cause');
  const untested = i.causes.filter((c) => c.status === 'supported' && !has(c.testMethod));
  const rootNotVerified = i.causes.filter((c) => c.isRoot && c.status !== 'verified');
  const facts = [
    ...shallow.slice(0, 5).map((c) => ({ label: 'Short chain', value: `"${c.text}" stops after ${depth(c)} why${depth(c) === 1 ? '' : 's'}`, basis: 'calculated' as const })),
    ...untested.slice(0, 5).map((c) => ({ label: 'No test planned', value: `"${c.text}" is supported by data but has no test method`, basis: 'calculated' as const })),
    ...rootNotVerified.slice(0, 5).map((c) => ({ label: 'Root not verified', value: `"${c.text}" is marked as root cause but not verified`, basis: 'calculated' as const })),
  ];
  if (!facts.length) return null;
  return {
    id: 'five-whys', topic: 'five-whys', basis: 'calculated', severity: rootNotVerified.length ? 'act' : 'watch',
    title: 'Some why-chains stop early or are not tested',
    summary: 'A chain usually needs about five whys to reach something the team can act on and verify. Each candidate needs a test (what result would confirm or reject it).',
    facts,
    questions: ['For each short chain: why does that happen? Keep asking until the answer is a condition you can change.', 'What result would reject this cause? Plan that test first.'],
  };
}

export function countermeasureCheck(i: InvestigationCoachInput): Insight | null {
  const cm = i.work.filter((w) => w.kind === 'countermeasure' || w.kind === 'containment');
  if (!cm.length) return null;
  const facts = [];
  const containmentOnly = cm.every((w) => w.kind === 'containment');
  if (containmentOnly) facts.push({ label: 'Containment only', value: 'There is containment but no permanent countermeasure.', basis: 'calculated' as const });
  for (const w of cm.filter((w) => w.kind === 'countermeasure')) {
    const cause = i.causes.find((c) => c.id === w.causeId);
    if (cause && cause.status !== 'verified') facts.push({ label: w.code, value: `addresses "${cause.text}", which is ${cause.status}, not verified`, basis: 'calculated' as const });
    if (!has(w.expectedResult)) facts.push({ label: w.code, value: 'no expected result recorded (how will you know it worked?)', basis: 'calculated' as const });
  }
  if (!facts.length) return null;
  return {
    id: 'countermeasures', topic: 'countermeasures', basis: 'calculated', severity: 'watch',
    title: 'Countermeasures to review', summary: 'Each permanent countermeasure should remove a verified root cause and say what result is expected.',
    facts: facts.slice(0, 8),
  };
}

export function effectiveness(i: InvestigationCoachInput): Insight | null {
  const e = i.data.evaluate;
  if (e.beforeValue == null || e.afterValue == null) return null;
  const facts = [];
  const days = (a?: string, b?: string) => (a && b ? (Date.parse(b) - Date.parse(a)) / 86400000 + 1 : null);
  const before = days(e.beforeFrom, e.beforeTo), after = days(e.afterFrom, e.afterTo);
  if (before && after && after < before / 2) facts.push({ label: 'Short after period', value: `${after} days after vs ${before} days before; results may not be stable yet`, basis: 'calculated' as const });
  if (after !== null && after < 28) facts.push({ label: 'Follow-up', value: 'Less than four weeks of after data', basis: 'calculated' as const });
  if (!has(e.causality)) facts.push({ label: 'Causality', value: 'Nothing recorded on why the change is due to the countermeasure (and not mix, volume or season)', basis: 'calculated' as const });
  if (!has(e.sideEffects)) facts.push({ label: 'Side effects', value: 'Not reviewed', basis: 'calculated' as const });
  if (!facts.length) return null;
  return {
    id: 'effectiveness', topic: 'effectiveness', basis: 'calculated', severity: 'watch',
    title: 'Effectiveness check: points to confirm', summary: 'Before calling the result verified, compare matching scopes and enough time, and rule out other explanations.',
    facts,
  };
}

/** A problem statement built only from recorded data (scope, baseline totals, target); the team edits it. */
export function draftProblemStatement(i: InvestigationCoachInput): Insight | null {
  const h = i.header;
  const b = i.baseline;
  const t = i.data.target;
  if (!b && !h.problemDescription) return null;
  const scope = [h.programCode && `program ${h.programCode}`, h.machineCode && `machine ${h.machineCode}`, h.defectName && `defect ${h.defectName}`].filter(Boolean).join(', ');
  const parts = [
    `${scope ? `On ${scope}, ` : ''}${b ? `from ${b.from} to ${b.to} Net Workloss was ${money(b.net)}${b.rate !== null ? ` (${pct(b.rate)} Workloss)` : ''} over ${b.orders} orders${b.defectCost ? `, with ${money(b.defectCost)} of defect cost` : ''}.` : ''}`,
    t.target != null ? `The target is ${t.target}${t.unit ? ` ${t.unit}` : ''}${t.due ? ` by ${t.due}` : ''}.` : '',
    h.problemDescription ? `Observed: ${h.problemDescription.trim()}` : '',
  ].filter(Boolean);
  return {
    id: 'draft-statement', topic: 'draft', basis: 'calculated', severity: 'info',
    title: 'Draft problem statement from the recorded data',
    summary: 'Figures come from the investigation scope and baseline period. It states the gap; it does not name a cause.',
    facts: b ? [{ label: 'Baseline', value: `${b.from} – ${b.to}`, basis: 'calculated' }] : [],
    draft: { field: 'clarify.statement', text: parts.join(' ') },
  };
}

/** A short executive summary from what is recorded; unverified items are named as such. */
export function draftSummary(i: InvestigationCoachInput): Insight {
  const h = i.header;
  const verified = i.causes.filter((c) => c.status === 'verified' && c.isRoot);
  const cm = i.work.filter((w) => w.kind === 'countermeasure');
  const e = i.data.evaluate;
  const lines = [
    `${h.code} — ${h.title}. Step ${h.step} of 8 (${TBP_STEPS[h.step - 1]!.title}).`,
    i.data.clarify.statement ? `Problem: ${i.data.clarify.statement.trim()}` : 'Problem: not stated yet.',
    verified.length ? `Verified root cause${verified.length === 1 ? '' : 's'}: ${verified.map((c) => c.text).join('; ')}.` : 'No root cause verified yet.',
    cm.length ? `Countermeasures: ${cm.length} (${cm.filter((w) => w.status === 'completed').length} completed).` : 'No countermeasures yet.',
    e.beforeValue != null && e.afterValue != null ? `Result: ${e.beforeValue} before, ${e.afterValue} after${e.verifiedSavings != null && e.verifiedDate ? `; verified savings ${money(e.verifiedSavings)} (${e.verifiedDate})` : e.observedSavings != null ? `; observed savings ${money(e.observedSavings)}, not verified` : ''}.` : 'Result: not evaluated yet.',
  ];
  return {
    id: 'draft-summary', topic: 'draft', basis: 'calculated', severity: 'info',
    title: 'Draft executive summary', summary: 'Built from the recorded steps; copy it into an e-mail or the A3 and edit.',
    facts: [], draft: { field: 'summary', text: lines.join('\n') },
  };
}

export function investigationInsights(i: InvestigationCoachInput): Insight[] {
  const list = [completeness(i), missingEvidence(i), rcaQuestions(i), fiveWhys(i), countermeasureCheck(i), effectiveness(i), draftProblemStatement(i), draftSummary(i)];
  return sortInsights(list.filter((x): x is Insight => x !== null));
}
