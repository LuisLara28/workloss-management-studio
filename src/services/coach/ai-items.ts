import type { WorklossFilter } from '@/types/filters';
import { CAUSE_STATUS_LABEL, DIMENSION_LABEL, TBP_STEPS } from '@/services/tbp/model';
import type { InvestigationCoachInput } from './investigation';
import type { ShareItem } from './ai';

/** The period and filters of a plant request, so the model knows what the findings cover. */
export function filterItem(f: WorklossFilter, names: { machines: Map<number, string>; programs: Map<number, string>; classes: Map<number, string> }): ShareItem {
  const list = (ids: readonly number[], m: Map<number, string>) => (ids.length ? ids.map((i) => m.get(i) ?? `#${i}`).join(', ') : 'all');
  return {
    id: 'filters', group: 'Scope', label: 'Period and filters', basis: 'observed', preset: true,
    text: `Period ${f.from} to ${f.to}. Machines: ${list(f.machineIds, names.machines)}. Programs: ${list(f.programIds, names.programs)}. Classes: ${list(f.classIds, names.classes)}.`,
  };
}

const has = (s?: string | null) => Boolean(s && s.trim());

/**
 * The investigation as shareable pieces. Text the team wrote is marked as recorded (Observed); only causes the team
 * verified with a test result and a date are marked Verified. Owners and dates of work items are left out.
 */
export function investigationItems(i: InvestigationCoachInput): ShareItem[] {
  const h = i.header;
  const d = i.data;
  const out: ShareItem[] = [];
  out.push({
    id: 'header', group: 'Investigation', label: 'Title and scope', basis: 'observed', preset: true,
    text: `${h.title}. Scope: ${[h.programCode && `program ${h.programCode}`, h.machineCode && `machine ${h.machineCode}`, h.defectName && `defect ${h.defectName}`].filter(Boolean).join(', ') || 'whole plant'}. Detected ${h.detectionDate}. Team is on step ${h.step} (${TBP_STEPS[h.step - 1]!.title}).${has(h.problemDescription) ? ` Initial description: ${h.problemDescription!.trim()}` : ''}`,
  });
  const c = d.clarify;
  const clarify = [has(c.background) && `Background: ${c.background}`, has(c.current) && `Current condition: ${c.current}`, has(c.desired) && `Desired condition: ${c.desired}`, has(c.gap) && `Gap: ${c.gap}`, has(c.impact) && `Impact: ${c.impact}`, has(c.statement) && `Problem statement: ${c.statement}`, c.baselineFrom && c.baselineTo && `Baseline period: ${c.baselineFrom} to ${c.baselineTo}`].filter(Boolean);
  if (clarify.length) out.push({ id: 'clarify', group: 'Investigation', label: 'Step 1: problem', basis: 'observed', preset: true, text: clarify.join('\n') });
  if (i.baseline) {
    const b = i.baseline;
    out.push({ id: 'baseline', group: 'Investigation', label: 'Baseline figures', basis: 'calculated', preset: true, text: `[Calculated] Scope totals ${b.from} to ${b.to}: Net Workloss ${b.net.toFixed(2)}, Workloss % ${b.rate === null ? 'n/a' : (b.rate * 100).toFixed(2) + '%'}, defect cost ${b.defectCost.toFixed(2)}, ${b.orders} orders.` });
  }
  if (d.breakdown.levels.length) {
    out.push({
      id: 'breakdown', group: 'Investigation', label: 'Step 2: breakdown', basis: 'calculated', preset: true,
      text: d.breakdown.levels.map((l, n) => `Level ${n + 1}: ${DIMENSION_LABEL[l.dimension]} = ${l.label}${l.share != null ? ` (${(l.share * 100).toFixed(1)}% of the level above)` : ''}${has(l.rationale) ? `. Reason: ${l.rationale}` : ''}`).join('\n') + (has(d.breakdown.conclusion) ? `\nPoint of cause (team): ${d.breakdown.conclusion}` : ''),
    });
  }
  const t = d.target;
  if (t.target != null || has(t.metric)) out.push({ id: 'target', group: 'Investigation', label: 'Step 3: target', basis: 'observed', preset: true, text: `Target: ${t.metric ?? ''} ${t.direction} from ${t.baseline ?? '?'} to ${t.target ?? '?'}${t.unit ? ` ${t.unit}` : ''}${t.due ? ` by ${t.due}` : ''}.` });
  for (const cause of i.causes) {
    const parent = cause.parentId ? i.causes.find((x) => x.id === cause.parentId) : null;
    out.push({
      id: `cause:${cause.id}`, group: 'Causes', label: cause.text.slice(0, 80), basis: cause.status === 'verified' ? 'verified' : 'observed', preset: cause.status !== 'rejected',
      text: `${cause.status === 'verified' ? '[Verified]' : '[Recorded by the team, not verified]'} ${cause.kind}: ${cause.text} (category ${cause.category ?? 'none'}, status ${CAUSE_STATUS_LABEL[cause.status]}${cause.isRoot ? ', marked root cause' : ''}${parent ? `, why of "${parent.text}"` : ''})${has(cause.testMethod) ? `. Test: ${cause.testMethod}` : ''}${has(cause.testResult) ? `. Result: ${cause.testResult}` : ''}${cause.verifiedDate ? `. Verified ${cause.verifiedDate}` : ''}`,
    });
  }
  const work = i.work.filter((w) => w.kind === 'countermeasure' || w.kind === 'containment' || w.kind === 'activity');
  if (work.length) {
    out.push({
      id: 'work', group: 'Countermeasures and activities', label: `${work.length} items`, basis: 'observed', preset: true,
      text: work.map((w) => `${w.kind}: ${w.title} (status ${w.status.replace(/_/g, ' ')}${w.causeId ? `, for cause "${i.causes.find((c) => c.id === w.causeId)?.text ?? w.causeId}"` : ''}${has(w.expectedResult) ? `, expected: ${w.expectedResult}` : ''})`).join('\n'),
    });
  }
  const e = d.evaluate;
  if (e.beforeValue != null || e.afterValue != null || has(e.conclusion)) {
    out.push({
      id: 'evaluate', group: 'Investigation', label: 'Step 7: evaluation', basis: 'observed', preset: true,
      text: [`Before ${e.beforeFrom ?? '?'} to ${e.beforeTo ?? '?'}: ${e.beforeValue ?? '?'}; after ${e.afterFrom ?? '?'} to ${e.afterTo ?? '?'}: ${e.afterValue ?? '?'}.`,
        e.verifiedSavings != null && e.verifiedDate ? `[Verified] savings ${e.verifiedSavings} on ${e.verifiedDate}.` : e.observedSavings != null ? `Observed savings (not verified): ${e.observedSavings}.` : '',
        has(e.causality) ? `Causality (team): ${e.causality}` : '', has(e.conclusion) ? `Conclusion (team): ${e.conclusion}` : ''].filter(Boolean).join('\n'),
    });
  }
  for (const ev of i.evidence.slice(0, 10)) {
    out.push({ id: `evidence:${ev.id}`, group: 'Evidence', label: ev.title, basis: 'calculated', preset: false, text: `[Evidence snapshot, captured ${ev.capturedAt.slice(0, 10)}] ${ev.title}${ev.annotation ? `: ${ev.annotation}` : ''}` });
  }
  return out;
}
