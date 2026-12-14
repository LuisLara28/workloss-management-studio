import { listEvidence } from '@/repositories/evidence.repo';
import { eventsDaily } from '@/repositories/productivity-downtime.repo';
import { flameOeeSums, inspectionSums, type ProdFilter } from '@/repositories/productivity-kpi.repo';
import { getTbp, getTbpHeader, listCauses, listWork } from '@/repositories/tbp.repo';
import { periodSums } from '@/repositories/workloss.repo';
import { measures } from '@/services/calc/engine';
import { byMachine, pareto, totals } from '@/services/productivity/downtime';
import { flameOeeFrom } from '@/services/productivity/kpi';
import { sixBigLosses } from '@/services/productivity/six-big-losses';
import { DIMENSION_LABEL, TBP_STEPS } from '@/services/tbp/model';
import type { WorklossFilter } from '@/types/filters';
import type { ReportContext } from './builders';
import type { ReportSection } from './model';

/**
 * Report Center reports added in Phase 5 (specification section 22). They read the same repositories as the screens
 * they summarize, so a report shows the numbers the user saw: OEE Studio, Downtime and the TBP workspace (A3).
 */

export interface ReportSubject {
  investigationId?: number | null;
}


// Program -----------------------------------------------------------------------------------------



// Productivity ------------------------------------------------------------------------------------

const prodFilter = (f: WorklossFilter): ProdFilter => ({ from: f.from, to: f.to });
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const h1 = (v: number | null | undefined) => (v == null ? null : Math.round(v * 10) / 10);

export async function oeeReport(ctx: ReportContext, f: WorklossFilter): Promise<ReportSection[]> {
  const pf = prodFilter(f);
  const [all, machines, events] = await Promise.all([flameOeeSums(ctx.db, pf, 'all'), flameOeeSums(ctx.db, pf, 'machine'), eventsDaily(ctx.db, { ...pf, machines: ['SLF01', 'SLF02'] })]);
  const tot = all[0] && all[0].rows ? flameOeeFrom(all[0]) : null;
  if (!tot) return [{ id: 'no-data', title: 'No OEE data', kind: 'text', lines: ['No Flame OEE rows in this period. Import the productivity folder in Data Management.'] }];
  const per = machines.filter((m) => m.rows).map(flameOeeFrom);
  const big = sixBigLosses(events, { R: tot.components.R, D: tot.components.D, B: tot.components.B, S: tot.components.S, Q: tot.components.Q, F: tot.components.F });
  return [
    { id: 'kpis', title: 'Flame OEE', kind: 'kpis', items: [
      { label: 'OEE', value: tot.oee.value, format: 'pct', sub: `Run ${Math.round(tot.components.R ?? 0)} h of ${Math.round(tot.plannedHours ?? 0)} h planned` },
      { label: 'Availability', value: tot.availability.value, format: 'pct' },
      { label: 'Performance', value: tot.performance.value, format: 'pct' }, { label: 'Quality', value: tot.quality.value, format: 'pct' },
    ], note: 'Availability = R ÷ (R + D − B); Performance = S ÷ R; Quality = F ÷ Q; OEE = their product. Blank components are left out of their sums, not counted as zero.' },
    { id: 'oee-machines', title: 'OEE by machine', kind: 'table', columns: [{ key: 'm', label: 'Machine', format: 'text' }, { key: 'oee', label: 'OEE', format: 'pct' }, { key: 'a', label: 'Availability', format: 'pct' }, { key: 'p', label: 'Performance', format: 'pct' }, { key: 'q', label: 'Quality', format: 'pct' }, { key: 'r', label: 'Run h', format: 'int' }, { key: 'rows', label: 'Rows', format: 'int' }],
      rows: per.map((o) => ({ m: o.machine, oee: o.oee.value, a: o.availability.value, p: o.performance.value, q: o.quality.value, r: h1(o.components.R), rows: o.rows })) },
    { id: 'big-losses', title: 'Six Big Losses (hours)', kind: 'bars', format: 'int',
      items: big.rows.filter((r) => r.hours > 0).map((r) => ({ label: cap(r.loss.replace(/_/g, ' ')), value: Math.round(r.hours * 10) / 10, sub: `${r.kind}${r.events ? ` · ${r.events} events` : ''}` })),
      note: 'Measured losses come from the event log (classified reasons); calculated losses from the OEE export. Hours.' },
  ];
}

export async function downtimeReport(ctx: ReportContext, f: WorklossFilter): Promise<ReportSection[]> {
  const rows = await eventsDaily(ctx.db, prodFilter(f));
  if (!rows.length) return [{ id: 'no-data', title: 'No event log data', kind: 'text', lines: ['No downtime events in this period. Import the productivity folder in Data Management.'] }];
  const t = totals(rows);
  // Standardized reasons when the plant has classified most downtime; otherwise the reasons as recorded.
  const byStandard = t.unplanned > 0 && t.unclassified / t.unplanned <= 0.5;
  const reasons = pareto(rows, byStandard ? 'standard' : 'source').slice(0, 12);
  return [
    { id: 'kpis', title: 'Downtime', kind: 'kpis', items: [
      { label: 'Not planned', value: h1(t.unplanned), format: 'int', sub: `${t.unplannedEvents} events · hours` }, { label: 'Planned', value: h1(t.planned), format: 'int', sub: 'hours' },
      { label: 'Availability loss', value: h1(t.availabilityLoss), format: 'int', sub: 'hours' }, { label: 'Running', value: h1(t.running), format: 'int', sub: 'hours' },
      { label: 'Unclassified', value: h1(t.unclassified), format: 'int', sub: 'hours', tone: t.unclassified > 0 ? 'bad' : null },
    ], note: 'Hours from the event log; overlapping events are kept as recorded. Classification from Settings › Downtime classification.' },
    { id: 'downtime-reasons', title: 'Downtime by reason', kind: 'bars', format: 'int', markerFormat: 'pct', markerLabel: 'Cumulative share',
      items: reasons.map((r) => ({ label: r.reason, value: Math.round(r.hours * 10) / 10, marker: r.cumulative, sub: `${r.events} events` })),
      note: byStandard ? 'Pareto by standardized reason, hours.' : 'Pareto by reason as recorded in the event log, hours (most downtime is not classified yet: Settings › Downtime classification).' },
    { id: 'downtime-machines', title: 'Downtime by machine', kind: 'table', columns: [{ key: 'm', label: 'Machine', format: 'text' }, { key: 'u', label: 'Not planned h', format: 'int' }, { key: 'p', label: 'Planned h', format: 'int' }, { key: 'r', label: 'Running h', format: 'int' }, { key: 'e', label: 'Events', format: 'int' }],
      rows: byMachine(rows).map((m) => ({ m: m.machine, u: h1(m.unplanned), p: h1(m.planned), r: h1(m.running), e: m.events })) },
  ];
}

export async function productivityReport(ctx: ReportContext, f: WorklossFilter): Promise<ReportSection[]> {
  const pf = prodFilter(f);
  const [oee, insp, wl] = await Promise.all([flameOeeSums(ctx.db, pf, 'machine'), inspectionSums(ctx.db, pf, true), periodSums(ctx.db, f, ctx.cfg)]);
  const m = measures(wl, ctx.cfg);
  const per = oee.filter((r) => r.rows).map(flameOeeFrom);
  const sum = (k: 'R' | 'S' | 'Q' | 'F') => per.reduce((a, o) => a + (o.components[k] ?? 0), 0);
  return [
    { id: 'kpis', title: 'Productivity', kind: 'kpis', items: [
      { label: 'Run hours (Flame)', value: h1(sum('R')), format: 'int' }, { label: 'Standard hours earned', value: h1(sum('S')), format: 'int' },
      { label: 'Quantity run', value: Math.round(sum('Q')), format: 'int' }, { label: 'Good quantity', value: Math.round(sum('F')), format: 'int' },
      { label: 'Net Workloss', value: m.netWorkloss, format: 'acct' }, { label: 'Workloss %', value: m.rate, format: 'pct' },
    ], note: 'Flame figures from the OEE export; Workloss from Cognos for the same period and filters.' },
    { id: 'flame-machines', title: 'Flame lines', kind: 'table', columns: [{ key: 'm', label: 'Machine', format: 'text' }, { key: 'r', label: 'Run h', format: 'int' }, { key: 's', label: 'Std h', format: 'int' }, { key: 'perf', label: 'Performance', format: 'pct' }, { key: 'q', label: 'Qty run', format: 'int' }, { key: 'good', label: 'Good', format: 'int' }, { key: 'qual', label: 'Quality', format: 'pct' }],
      rows: per.map((o) => ({ m: o.machine, r: h1(o.components.R), s: h1(o.components.S), perf: o.performance.value, q: o.components.Q == null ? null : Math.round(o.components.Q), good: o.components.F == null ? null : Math.round(o.components.F), qual: o.quality.value })) },
    ...(insp.length ? [{ id: 'inspection', title: 'Inspection', kind: 'table' as const, columns: [{ key: 'm', label: 'Machine', format: 'text' as const }, { key: 'qty', label: 'Actual quantity', format: 'int' as const }, { key: 'staffed', label: 'Staffed h', format: 'int' as const }, { key: 'rolls', label: 'Finished rolls', format: 'int' as const }],
      rows: insp.map((r) => ({ m: r.machine, qty: r.actual_quantity == null ? null : Math.round(r.actual_quantity), staffed: h1(r.staffed), rolls: r.fin_rolls })) }] : []),
  ];
}

/** Leaves out sections with nothing to show (a table with no rows and no note, an empty text or chart). */
const keep = (s: ReportSection) => (s.kind === 'text' ? s.lines.length > 0 : s.kind === 'table' ? s.rows.length > 0 || Boolean(s.note) : s.kind === 'bars' ? s.items.length > 0 : true);

// Investigation and project -----------------------------------------------------------------------

export async function investigationReport(ctx: ReportContext, id: number | null | undefined): Promise<ReportSection[]> {
  if (!id) return [{ id: 'choose', title: 'Choose an investigation', kind: 'text', lines: ['Select the investigation in the report options.'] }];
  const h = await getTbpHeader(ctx.db, id);
  if (!h) return [{ id: 'missing', title: 'Investigation not found', kind: 'text', lines: ['It may have been deleted.'] }];
  const [doc, causes, work, evidence] = await Promise.all([getTbp(ctx.db, id), listCauses(ctx.db, id), listWork(ctx.db, id), listEvidence(ctx.db, id)]);
  const c = doc.clarify, t = doc.target, e = doc.evaluate;
  const lines = (pairs: [string, string | null | undefined][]) => pairs.filter(([, v]) => v && v.trim()).map(([k, v]) => `${k}: ${v!.trim()}`);
  const open = work.filter((w) => w.status !== 'completed' && w.status !== 'cancelled');
  return ([
    { id: 'kpis', title: `${h.code} ${h.title}`, kind: 'kpis', items: [
      { label: 'Status', value: h.status.replace(/_/g, ' '), format: 'text', sub: h.blockedReason ? `Blocked: ${h.blockedReason}` : undefined, tone: h.blockedReason ? 'bad' : null },
      { label: 'TBP step', value: `${h.step}. ${TBP_STEPS[h.step - 1]!.short}`, format: 'text' },
      { label: 'Impact', value: h.financialImpact, format: 'money' },
      { label: 'Verified causes', value: causes.filter((x) => x.status === 'verified').length, format: 'int', sub: `${causes.length} recorded` },
      { label: 'Open activities', value: open.length, format: 'int', sub: `${work.length} total`, tone: open.some((w) => w.dueDate && w.dueDate < ctx.today) ? 'bad' : null },
      { label: 'Evidence', value: evidence.length, format: 'int' },
    ] },
    { id: 'clarify', title: '1. Problem', kind: 'text', lines: lines([['Background', c.background], ['Current condition', c.current], ['Desired condition', c.desired], ['Gap', c.gap], ['Problem statement', c.statement ?? h.problemDescription], ['Impact', c.impact]]) },
    { id: 'breakdown', title: '2. Breakdown', kind: 'bars', format: 'acct', items: doc.breakdown.levels.map((l) => ({ label: `${DIMENSION_LABEL[l.dimension]}: ${l.label}`, value: l.value ?? 0, marker: l.share ?? null, sub: l.rationale })), markerFormat: 'pct', markerLabel: 'Share at that level', note: doc.breakdown.conclusion ? `Point of cause: ${doc.breakdown.conclusion}` : undefined },
    { id: 'target', title: '3. Target', kind: 'text', lines: lines([['Metric', t.metric], ['Baseline', t.baseline == null ? null : `${t.baseline}${t.unit ? ` ${t.unit}` : ''}`], ['Target', t.target == null ? null : `${t.target}${t.unit ? ` ${t.unit}` : ''}`], ['Due', t.due], ['Justification', t.justification]]) },
    { id: 'causes', title: '4. Root cause analysis', kind: 'table', columns: [{ key: 'cat', label: 'Category', format: 'text' }, { key: 'text', label: 'Cause', format: 'text' }, { key: 'status', label: 'Status', format: 'text' }, { key: 'test', label: 'Verification', format: 'text' }, { key: 'date', label: 'Verified', format: 'date' }],
      rows: (causes.length ? causes : []).map((x) => ({ cat: x.category ?? 'Other', text: `${x.isRoot ? '★ ' : ''}${x.text}`, status: x.status, test: x.testResult ?? '', date: x.verifiedDate })),
      note: causes.length ? '★ root cause. Verified only with a recorded test result and date.' : h.legacy.rootCause ? `Recorded before the TBP steps: ${h.legacy.rootCause}` : 'No causes recorded.' },
    { id: 'work', title: '5–6. Countermeasures and activities', kind: 'table', columns: [{ key: 'code', label: 'ID', format: 'text' }, { key: 'kind', label: 'Type', format: 'text' }, { key: 'title', label: 'Title', format: 'text' }, { key: 'owner', label: 'Owner', format: 'text' }, { key: 'due', label: 'Due', format: 'date' }, { key: 'base', label: 'Baseline due', format: 'date' }, { key: 'status', label: 'Status', format: 'text' }],
      rows: work.map((w) => ({ code: w.code, kind: w.kind, title: w.title, owner: w.ownerName ?? '', due: w.dueDate, base: w.baselineDue, status: w.status.replace(/_/g, ' ') })) },
    { id: 'evaluate', title: '7. Results', kind: 'kpis', items: [
      { label: 'Before', value: e.beforeValue ?? null, format: 'text' }, { label: 'After', value: e.afterValue ?? null, format: 'text' },
      { label: 'Projected savings', value: e.projectedSavings ?? null, format: 'money' }, { label: 'Observed savings', value: e.observedSavings ?? null, format: 'money' },
      { label: 'Verified savings', value: e.verifiedBy && e.verifiedDate ? (e.verifiedSavings ?? null) : null, format: 'money', sub: e.verifiedBy && e.verifiedDate ? `${e.verifiedBy}, ${e.verifiedDate}` : 'Not verified' },
    ], note: [e.conclusion, e.causality ? `Causality: ${e.causality}` : ''].filter(Boolean).join(' ') || undefined },
    { id: 'standardize', title: '8. Standardization', kind: 'table', columns: [{ key: 'kind', label: 'Type', format: 'text' }, { key: 'text', label: 'Standard update', format: 'text' }, { key: 'owner', label: 'Owner', format: 'text' }, { key: 'done', label: 'Done', format: 'text' }],
      rows: doc.standardize.items.map((i) => ({ kind: i.kind.replace(/_/g, ' '), text: i.text, owner: i.owner, done: i.done ? 'Yes' : 'No' })), note: [doc.standardize.lessons ? `Lessons: ${doc.standardize.lessons}` : '', doc.standardize.approvedDate ? `Approved ${doc.standardize.approvedDate}${doc.standardize.approvedBy ? ` by ${doc.standardize.approvedBy}` : ''}.` : ''].filter(Boolean).join(' ') || undefined },
    { id: 'evidence', title: 'Evidence', kind: 'table', columns: [{ key: 'title', label: 'Snapshot', format: 'text' }, { key: 'step', label: 'Step', format: 'text' }, { key: 'period', label: 'Data period', format: 'text' }, { key: 'captured', label: 'Captured', format: 'text' }, { key: 'sha', label: 'SHA-256', format: 'text' }],
      rows: evidence.map((x) => ({ title: x.title, step: x.tbpStep ? String(x.tbpStep) : '', period: x.periodFrom ? `${x.periodFrom} – ${x.periodTo}` : '', captured: x.capturedAt.slice(0, 16).replace('T', ' '), sha: x.sha256.slice(0, 12) })) },
  ] satisfies ReportSection[]).filter(keep);
}


