import { listActions } from '@/repositories/actions.repo';
import { listEvidence } from '@/repositories/evidence.repo';
import { compareItems, previousPeriod } from '@/repositories/program-compare.repo';
import { programDashboard } from '@/repositories/program-explorer.repo';
import { eventsDaily } from '@/repositories/productivity-downtime.repo';
import { flameOeeSums, inspectionSums, type ProdFilter } from '@/repositories/productivity-kpi.repo';
import { getProject, listMilestones, listProjectInvestigations, listSavingsEntries } from '@/repositories/projects.repo';
import { getTbp, getTbpHeader, listCauses, listWork } from '@/repositories/tbp.repo';
import { periodSums } from '@/repositories/workloss.repo';
import { measures, savingsTotals } from '@/services/calc/engine';
import { byMachine, pareto, totals } from '@/services/productivity/downtime';
import { flameOeeFrom } from '@/services/productivity/kpi';
import { sixBigLosses } from '@/services/productivity/six-big-losses';
import { DIMENSION_LABEL, TBP_STEPS } from '@/services/tbp/model';
import { resolveTarget } from '@/services/targets.service';
import type { WorklossFilter } from '@/types/filters';
import { dailyProgramDetails, prepareFocus, type ReportContext } from './builders';
import type { KpiItem, ReportSection } from './model';

/**
 * Report Center reports added in Phase 5 (specification section 22). They read the same repositories as the screens
 * they summarize, so a report shows the numbers the user saw: Program Explorer, Program Comparison, OEE Studio,
 * Downtime, the TBP workspace and Projects.
 */

export interface ReportSubject {
  programId?: number | null;
  programIds?: number[];
  investigationId?: number | null;
  projectId?: number | null;
}

const prior = (cur: number | null, prev: number | null | undefined, fmt: (v: number) => string) =>
  cur == null || prev == null ? undefined : `Prior ${fmt(prev)}`;
const pctTxt = (v: number) => `${(v * 100).toFixed(2)}%`;
const usd = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;

// Program -----------------------------------------------------------------------------------------

export async function programReport(ctx: ReportContext, f: WorklossFilter, programId: number | null | undefined): Promise<ReportSection[]> {
  if (!programId) return [{ id: 'choose', title: 'Choose a program', kind: 'text', lines: ['Select the program to report in the report options.'] }];
  const prog = (await ctx.db.select<{ code: string; description: string | null }>('SELECT code, name AS description FROM programs WHERE id = ?', [programId]))[0];
  if (!prog) return [{ id: 'missing', title: 'Program not found', kind: 'text', lines: ['The selected program no longer exists.'] }];
  const scope = { ...f, programIds: [programId] };
  const [dash, cur, prev] = await Promise.all([
    programDashboard(ctx.db, f, ctx.cfg, programId, prog.code),
    periodSums(ctx.db, scope, ctx.cfg).then((s) => measures(s, ctx.cfg)),
    periodSums(ctx.db, { ...scope, ...previousPeriod(scope) }, ctx.cfg).then((s) => measures(s, ctx.cfg)),
  ]);
  const target = resolveTarget(ctx.targets, f.to, { type: 'program', id: programId })?.target.targetRate ?? null;
  const focus = await prepareFocus(ctx, scope, { minNet: 0, minPositiveShare: 0, minDefect: 0 });
  // A prior period without production is "no prior data", never a $0 comparison.
  const hasPrior = prev.finishedGoodsCost !== 0;
  const kpis: KpiItem[] = [
    { label: 'Net Workloss', value: cur.netWorkloss, format: 'acct', sub: hasPrior ? prior(cur.netWorkloss, prev.netWorkloss, usd) : 'No prior data' },
    { label: 'Workloss %', value: cur.rate, format: 'pct', sub: [target == null ? 'No target' : `Target ${pctTxt(target)}`, hasPrior && prev.rate != null ? `prior ${pctTxt(prev.rate)}` : ''].filter(Boolean).join(' · '), tone: target == null || cur.rate == null ? null : cur.rate <= target ? 'good' : 'bad' },
    { label: 'Finished Goods', value: cur.finishedGoodsCost, format: 'money', sub: hasPrior ? prior(cur.finishedGoodsCost, prev.finishedGoodsCost, usd) : 'No prior data' },
    { label: 'Unexplained Cost', value: cur.unexplainedCost, format: 'acct' },
    { label: 'Unexplained %', value: cur.unexplainedRate, format: 'pct' },
  ];
  return [
    { id: 'kpis', title: `${prog.code}${prog.description ? ` · ${prog.description}` : ''}`, kind: 'kpis', items: kpis, note: `Prior = the ${Math.round((Date.parse(f.to) - Date.parse(f.from)) / 86400000) + 1} days before, same filters.` },
    { id: 'program-weekly', title: 'Workloss by week', kind: 'combo', bar: { label: 'Net Workloss $', format: 'acct' }, line: { label: 'Workloss %', format: 'pct' },
      points: dash.weekly.map((w) => ({ label: w.week, bar: w.measures.netWorkloss, line: w.measures.rate, target })), note: 'Monday weeks; partial first and last weeks follow the report period.' },
    { id: 'program-machines', title: 'Net Workloss by machine', kind: 'bars', format: 'acct', half: true, items: dash.machines.map((m) => ({ label: m.machine, value: m.measures.netWorkloss, sub: `WL ${m.measures.rate == null ? '—' : pctTxt(m.measures.rate)}` })) },
    { id: 'program-defects', title: 'Included defect cost', kind: 'bars', format: 'money', half: true, items: dash.defects.slice(0, 8).map((d) => ({ label: d.name, value: d.cost, sub: `${d.orders} orders` })), note: 'Included defects only (exclusion rules applied); defect cost is not added to Net Workloss.' },
    ...(dash.downtime?.length ? [{ id: 'program-downtime', title: 'Downtime on its orders', kind: 'bars' as const, format: 'int' as const, items: dash.downtime.slice(0, 8).map((d) => ({ label: d.reason, value: Math.round(d.hours * 10) / 10, sub: `${d.events} events · hours` })) }] : []),
    { id: 'program-orders', title: 'Orders with the largest loss', kind: 'table', columns: [{ key: 'order', label: 'Order', format: 'text' }, { key: 'date', label: 'Date', format: 'date' }, { key: 'machine', label: 'Machine', format: 'text' }, { key: 'net', label: 'Net WL $', format: 'acct' }, { key: 'fgc', label: 'FGC $', format: 'money' }],
      rows: dash.orders.slice(0, 15).map((o) => ({ order: o.order, date: o.date, machine: o.machine, net: o.net, fgc: o.fgc })) },
    ...(dash.investigations.length ? [{ id: 'program-investigations', title: 'Investigations', kind: 'table' as const, columns: [{ key: 'code', label: 'ID', format: 'text' as const }, { key: 'title', label: 'Title', format: 'text' as const }, { key: 'status', label: 'Status', format: 'text' as const }], rows: dash.investigations.map((i) => ({ code: i.code, title: i.title, status: i.status.replace(/_/g, ' ') })) }] : []),
    ...(await dailyProgramDetails(ctx, scope, focus)),
  ];
}

export async function programComparisonReport(ctx: ReportContext, f: WorklossFilter, ids: readonly number[]): Promise<ReportSection[]> {
  const list = ids.slice(0, 6);
  if (list.length < 2) return [{ id: 'choose', title: 'Choose programs', kind: 'text', lines: ['Select two to six programs to compare in the report options.'] }];
  const codes = await ctx.db.select<{ id: number; code: string }>(`SELECT id, code FROM programs WHERE id IN (${list.map(() => '?').join(',')})`, [...list]);
  const res = await compareItems(ctx.db, ctx.cfg, list.map((id) => ({ label: codes.find((c) => c.id === id)?.code ?? `#${id}`, filter: { ...f, programIds: [id] } })));
  return [
    { id: 'compare-table', title: 'Programs side by side', kind: 'table',
      columns: [{ key: 'program', label: 'Program', format: 'text' }, { key: 'net', label: 'Net WL $', format: 'acct' }, { key: 'rate', label: 'WL %', format: 'pct' }, { key: 'fgc', label: 'FGC $', format: 'money' }, { key: 'orders', label: 'Orders', format: 'int' }, { key: 'per1000', label: 'Net WL per 1,000 units', format: 'acct' }, { key: 'perOrder', label: 'Net WL per order', format: 'acct' }, { key: 'affected', label: 'Affected share', format: 'pct' }],
      rows: res.map((r) => ({ program: r.label, net: r.measures.netWorkloss, rate: r.measures.rate, fgc: r.measures.finishedGoodsCost, orders: r.orders, per1000: r.netPer1000, perOrder: r.netPerOrder, affected: r.affectedShare })),
      note: 'Absolute figures (Net WL, FGC, orders) depend on volume; the normalized columns compare programs of different size. Same period and filters for all.' },
    { id: 'compare-net', title: 'Net Workloss', kind: 'bars', format: 'acct', half: true, items: res.map((r) => ({ label: r.label, value: r.measures.netWorkloss })) },
    { id: 'compare-rate', title: 'Workloss %', kind: 'bars', format: 'pct', half: true, items: res.map((r) => ({ label: r.label, value: r.measures.rate ?? 0 })) },
    { id: 'compare-norm', title: 'Net Workloss per 1,000 units produced', kind: 'bars', format: 'acct', items: res.filter((r) => r.netPer1000 != null).map((r) => ({ label: r.label, value: r.netPer1000! })) },
  ];
}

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

export async function projectReport(ctx: ReportContext, id: number | null | undefined): Promise<ReportSection[]> {
  if (!id) return [{ id: 'choose', title: 'Choose a project', kind: 'text', lines: ['Select the improvement project in the report options.'] }];
  const p = await getProject(ctx.db, id);
  if (!p) return [{ id: 'missing', title: 'Project not found', kind: 'text', lines: ['It may have been deleted.'] }];
  const [ms, invs, savings, acts] = await Promise.all([listMilestones(ctx.db, id), listProjectInvestigations(ctx.db, id), listSavingsEntries(ctx.db, id), listActions(ctx.db, {})]);
  const s = savingsTotals(savings);
  const mine = acts.filter((a) => a.projectId === id);
  const late = ms.filter((m) => m.status !== 'done' && m.dueDate && m.dueDate < ctx.today).length;
  return ([
    { id: 'kpis', title: `${p.code} ${p.name}`, kind: 'kpis', items: [
      { label: 'Status', value: p.status.replace(/_/g, ' '), format: 'text', sub: p.phase ?? undefined }, { label: 'Progress', value: p.progress / 100, format: 'pct' },
      { label: 'Verified savings', value: s.verified, format: 'money' }, { label: 'Estimated (not yet verified)', value: s.estimatedOpen, format: 'money' },
      { label: 'Milestones late', value: late, format: 'int', tone: late ? 'bad' : null }, { label: 'Target date', value: p.targetDate, format: 'date' },
    ], note: 'Savings: each project-month counted once; a verified month replaces its estimate.' },
    { id: 'charter', title: 'Charter', kind: 'text', lines: [p.objective ? `Objective: ${p.objective}` : '', p.description ?? '', p.ownerName ? `Owner: ${p.ownerName}` : '', p.sponsor ? `Sponsor: ${p.sponsor}` : '', p.team.length ? `Team: ${p.team.join(', ')}` : '', p.baselineValue != null || p.targetValue != null ? `Metric: baseline ${p.baselineValue ?? '—'} → target ${p.targetValue ?? '—'} (actual ${p.actualValue ?? '—'}) ${p.metricUnit ?? ''}` : '', p.risks ? `Risks: ${p.risks}` : ''].filter(Boolean) },
    { id: 'milestones', title: 'Milestones', kind: 'table', columns: [{ key: 't', label: 'Milestone', format: 'text' }, { key: 'due', label: 'Due', format: 'date' }, { key: 'st', label: 'Status', format: 'text' }, { key: 'done', label: 'Completed', format: 'date' }], rows: ms.map((m) => ({ t: m.title, due: m.dueDate, st: m.status.replace(/_/g, ' '), done: m.completedDate })) },
    { id: 'actions', title: 'Actions', kind: 'table', columns: [{ key: 'code', label: 'ID', format: 'text' }, { key: 'title', label: 'Title', format: 'text' }, { key: 'owner', label: 'Owner', format: 'text' }, { key: 'due', label: 'Due', format: 'date' }, { key: 'st', label: 'Status', format: 'text' }], rows: mine.map((a) => ({ code: a.code, title: a.title, owner: a.owner ?? '', due: a.dueDate, st: a.status.replace(/_/g, ' ') })) },
    { id: 'investigations', title: 'Linked investigations', kind: 'table', columns: [{ key: 'code', label: 'ID', format: 'text' }, { key: 'title', label: 'Title', format: 'text' }, { key: 'st', label: 'Status', format: 'text' }], rows: invs.map((i) => ({ code: i.code, title: i.title, st: i.status.replace(/_/g, ' ') })) },
    { id: 'savings', title: 'Savings by month', kind: 'table', columns: [{ key: 'period', label: 'Month', format: 'text' }, { key: 'kind', label: 'Type', format: 'text' }, { key: 'amount', label: 'Amount $', format: 'money' }, { key: 'by', label: 'Verified by', format: 'text' }], rows: savings.map((x) => ({ period: x.period, kind: x.kind, amount: x.amount, by: x.verifiedBy ?? '' })) },
    ...(p.lessonsLearned ? [{ id: 'lessons', title: 'Lessons learned', kind: 'text' as const, lines: [p.lessonsLearned] }] : []),
  ] satisfies ReportSection[]).filter(keep);
}

