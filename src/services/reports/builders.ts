/**
 * Report builders. Each report reads the same services the screens use (performance, targets, analytics,
 * investigations, actions, projects), so a report never disagrees with the app.
 */
import { money } from '@/utils/format';
import type { DbAdapter } from '@/database/adapter';
import { orderWhere, orderJoins } from '@/repositories/workloss-sql';
import { defectCostBy, type DefectGroupRow } from '@/repositories/defects.repo';
import { listActions } from '@/repositories/actions.repo';
import { programDailyNet, programMachineMap } from '@/repositories/analytics.repo';
import { listInvestigations } from '@/repositories/investigations.repo';
import { listProjects, listSavingsEntries } from '@/repositories/projects.repo';
import { orderLossesByProgram, periodSums, sumsByClass, sumsByMachine, sumsByProgramClass, programClassKey, programClassLabel, topDefects, type DefectCost } from '@/repositories/workloss.repo';

import { loadExecutive, type ExecutiveData, type ExecutiveOptions, type PeriodPoint } from '@/services/executive.service';
import { format, parseISO } from 'date-fns';
import { formatCell } from './format';
import { actionCompletion, analyzeRecurrence, measures, safeRate, savingsTotals, type WorklossSums } from '@/services/calc/engine';
import { loadDayDetail, loadPerformance, type DayBreakdownItem, type PerformanceData } from '@/services/performance.service';
import { evaluateRate, evaluationLabel, resolveTarget, type ScopeRef, type TargetRecord } from '@/services/targets.service';
import type { WorklossFilter } from '@/types/filters';
import { fiscalYearStart, monthOf, monthStartISO, previousRange, shiftISO } from '@/utils/dates';
import type { CalcConfig } from '@/validators/calc-config.schema';
import { planPriority, groupSmallDefects, type ReportPriority } from './priority';
import { REPORT_INFO, REPORT_SUBJECT, type Cell, type KpiItem, type Report, type ReportColumn, type ReportHeader, type ReportKind, type ReportSection, type ReportSource } from './model';
import { periodCoverage } from '@/repositories/cognos-summary.repo';
import { downtimeReport, investigationReport, oeeReport, productivityReport, programComparisonReport, programReport, projectReport, type ReportSubject } from './builders-extra';

export interface ReportContext {
  db: DbAdapter;
  /** Machine / program / class selection; the dates come from the report kind and date. */
  filter: WorklossFilter;
  cfg: CalcConfig;
  targets: readonly TargetRecord[];
  latestProductionDate: string | null;
  today: string;
  fiscalYearStartMonth: number;
}

export interface ReportOptions {
  kind: ReportKind;
  /** Report date for dated reports (usually the latest production date). */
  date: string;
  header: Omit<ReportHeader, 'period' | 'rollingPeriod' | 'generatedAt' | 'filters'>;
  /** Optional explicit cutoff matching the source summary, independent of the daily production date. */
  rollingEndDate?: string;
  /** Executive Summary: machine and classes to review. */
  executive?: ExecutiveOptions;
  priority?: Partial<ReportPriority>;
  /** Program, programs, investigation or project of single-subject reports. */
  subject?: ReportSubject;
}

/** Latest daily report follows the latest Cognos extraction's previous calendar day.
 * Historical daily reports keep their own date unless the user specifies a cutoff.
 * Source convention (D-1) is inferred from the Cognos rolling summary and can be overridden.
 */
export function defaultDailyRollingEnd(day: string, lastCompleteDay: string | null, lastReportDate: string | null, today: string): string {
  if (!day || day !== lastCompleteDay || !lastReportDate || lastReportDate > today) return day;
  const sourceEnd = shiftISO(lastReportDate, -1);
  return sourceEnd >= day ? sourceEnd : day;
}

export function reportPeriod(kind: ReportKind, date: string): { from: string; to: string } | null {
  switch (kind) {
    case 'daily':
      return { from: date, to: date };
    case 'weekly':
      return { from: shiftISO(date, -6), to: date };
    case 'monthly':
      return { from: monthStartISO(date), to: date };
    case 'program_trend':
    case 'executive':
    case 'rolling_28':
    case 'program_comparison':
      return { from: shiftISO(date, -27), to: date };
    case 'program':
      return { from: shiftISO(date, -90), to: date };
    case 'oee':
    case 'downtime':
    case 'productivity':
      return { from: monthStartISO(date), to: date };
    default:
      return null;
  }
}

const tone = (status: string) => (status === 'on_target' ? 'good' : status === 'above_target' ? 'bad' : null);


// Shared sections ----------------------------------------------------------------------------------

const DAILY_COLUMNS: ReportColumn[] = [
  { key: 'date', label: 'RunDate', format: 'date' },
  { key: 'alloc', label: 'AllocCost', format: 'acct' },
  { key: 'finished', label: 'Finished $', format: 'money' },
  { key: 'gross', label: 'Gross Workloss $', format: 'acct' },
  { key: 'net', label: 'Net Workloss $', format: 'acct' },
  { key: 'prelam', label: 'PreLam $', format: 'acct' },
  { key: 'rate', label: 'Net Work Cost %', format: 'pct1' },
  { key: 'unexpl', label: 'Unexplained $', format: 'acct' },
  { key: 'unexplPct', label: 'Unexplained %', format: 'pct1' },
  { key: 'status', label: 'Target', format: 'text' },
];


function performanceKpis(p: PerformanceData): KpiItem[] {
  const s = p.summary;

  return [
    {
      label: 'Net Workloss',
      value: s.net,
      format: 'acct',
    },
    {
      label: 'Workloss %',
      value: s.rate,
      format: 'pct',
      sub: s.target === null
        ? 'No target'
        : `Target ${(s.target * 100).toFixed(2)}%`,
      tone: tone(s.evaluation.status),
    },
    {
      label: 'Finished Goods',
      value: s.finished,
      format: 'money',
    },
    {
      label: 'Pre-Lam Alloc',
      value: s.preLam,
      format: 'acct',
    },
    {
      label: 'Allocated Cost',
      value: s.allocCost,
      format: 'money',
    },
    {
      label: 'Unexplained Cost',
      value: s.unexplained,
      format: 'acct',
    },
    {
      label: 'Unexplained %',
      value: s.unexplainedRate,
      format: 'pct',
    },
    {
      label: 'Gap to target',
      value: s.evaluation.gapPp,
      format: 'pp',
      tone: tone(s.evaluation.status),
    },
    {
      label: 'Target achievement',
      value: p.stats.achievementRate,
      format: 'pct',
      sub: `${p.stats.daysOnTarget} of ${p.stats.evaluatedDays} days on target`,
    },
    {
      label: 'Days above target',
      value: p.stats.daysAboveTarget,
      format: 'int',
      sub: `Longest run: ${p.stats.longestAboveStreak} days`,
    },
    {
      label: 'Production days',
      value: s.productionDays,
      format: 'int',
      sub: `${s.noProductionDays} without production, ${s.incompleteDays} incomplete`,
    },
  ];
}


function comboBreakdown(id: string, title: string, items: DayBreakdownItem[]): ReportSection {
  return { id, title, kind: 'combo', half: true, omitted: items.filter(i => !(i.net > 0)).map(i => ({ label: i.code, value: i.net })),
    points: items.filter(i => i.net > 0).map(i => ({ label: i.code, bar: i.net, line: i.rate !== null && i.rate >= 0 ? i.rate : null, target: i.target })),
    bar: {label:'Net Workloss $',format:'acct'}, line:{label:'Workloss %',format:'pct'},
    note: 'Only positive-loss groups are charted; the official totals retain all signed adjustments. Machine groups follow the listed machine scope.' };
}

type FocusProgram = DayBreakdownItem & { id:number; programId:number; classId:number|null; classCode:string; key:string; machines:string[]; share:number|null; positiveShare:number; defect:number; previous:NonNullable<import('./model').ProgramDetailModel['previous']> };
export async function prepareFocus(ctx:ReportContext,f:WorklossFilter,priority?:Partial<ReportPriority>) {
  const prev=previousRange(f.from,f.to);
  const [programs, defects, previous, total] = await Promise.all([
    sumsByProgramClass(ctx.db,f,ctx.cfg),defectCostBy(ctx.db,f,ctx.cfg,'program_class'),
    sumsByProgramClass(ctx.db,{...f,...prev},ctx.cfg),periodSums(ctx.db,f,ctx.cfg),
  ]);
  const defectsByKey = new Map<string,DefectGroupRow[]>();
  for(const d of defects){if(d.groupId===null)continue;const key=programClassKey(d.groupId,d.classId);const list=defectsByKey.get(key)??[];list.push(d);defectsByKey.set(key,list);}
  const prevByKey = new Map(previous.map(p=>[programClassKey(p.programId,p.classId),measures(p.sums,ctx.cfg)]));
  const groups=programs.map((p,id)=>({p,id,key:programClassKey(p.programId,p.classId)}));
  const rows=groups.map(({p,id,key})=>({id,key,code:programClassLabel(p.code,p.classCode),net:p.sums.netWorkloss,defect:(defectsByKey.get(key)??[]).reduce((n,d)=>n+Math.max(0,d.cost),0)}));
  const plan=planPriority(rows,total.netWorkloss,priority);
  const selected:FocusProgram[]=await Promise.all(plan.selected.map(async r=>{
    const {p,key}=groups[r.id]!;
    const prior=prevByKey.get(key);
    const item=toItems(ctx,[{id:p.programId,code:r.code,sums:p.sums}],f.to,'program')[0]!;
    const machines=await programMachineMap(ctx.db,{...f,programIds:[p.programId],classIdExact:p.classId},ctx.cfg);
    return {...item,id:r.id,programId:p.programId,classId:p.classId,classCode:p.classCode,key,classes:[p.classCode],machines:machines.get(p.programId)??[],share:r.share,positiveShare:r.positiveShare,defect:r.defect,previous:{...prev,finished:prior?.finishedGoodsCost??null,net:prior?.netWorkloss??null,rate:prior?.rate??null}};
  }));
  return {plan,selected,defectsByKey,programs};
}
export type FocusData=Awaited<ReturnType<typeof prepareFocus>>;
function focusSections(focus:FocusData,chartId:string):ReportSection[] {
  const {plan:p,selected}=focus;
  const rule=`Positive Net Workloss programs: Net WL >= ${usd(p.rules.minNet)} AND >= ${pctText(p.rules.minPositiveShare)} of positive named-program loss, OR positive included defect cost >= ${usd(p.rules.minDefect)}. Highest Net WL first; max 5. ${p.belowCount} below rules; ${p.cappedCount} eligible beyond limit.`;
  return [
    {id:'priority-summary',title:'Investigation focus',kind:'kpis',items:[
      {label:'Priority programs',value:selected.length,format:'int'},
      {label:'Selected Net Workloss',value:p.selectedNet,format:'acct'},
      {label:'Share of period Net WL',value:p.selectedShare,format:'pct'},
      {label:'Positive loss coverage',value:p.positiveCoverage,format:'pct'},
      {label:'Other positive loss',value:p.otherPositive,format:'money',sub:`${p.otherCount} named programs`},
      {label:'Other net Workloss',value:p.otherNet,format:'acct'},
      {label:'Named-program credits',value:p.credits,format:'acct'},
      {label:'Unassigned / residual Net WL',value:p.unassignedNet,format:'acct'},
    ],note:rule+' All official totals include signed adjustments and excluded-from-focus programs. Net share uses signed total when > 0 (can exceed 100%); coverage uses positive named-program Net WL only.'},
    {id:chartId,title:'Priority programs by Net Workloss',kind:'bars',format:'acct',markerFormat:'pct',markerLabel:'Share of period Net WL',headline:selected.length?`${pctText(p.selectedShare,2)} of period Net Workloss | ${pctText(p.positiveCoverage)} of positive named-program loss`:'No program meets the selected materiality rules',items:selected.map(r=>({label:r.code,value:r.net,marker:r.share,sub:`Class ${classText(r.classes)} | ${classText(r.machines)} | WL ${pctText(r.rate,2)} | defects ${usd(r.defect)}`})),note:'Share = program Net Workloss / total signed Net Workloss in the selected report scope. No share when total is zero or negative.'},
    {id:'priority-program-data',title:'Priority program economics',kind:'table',columns:[{key:'program',label:'Program',format:'text'},{key:'cls',label:'Class',format:'text'},{key:'machine',label:'Machine',format:'text'},{key:'net',label:'Net WL $',format:'acct'},{key:'share',label:'% period net',format:'pct'},{key:'positive',label:'% positive loss',format:'pct'},{key:'defect',label:'Included defect $',format:'money'},{key:'fgc',label:'FGC $',format:'money'},{key:'priorFgc',label:'Prior FGC $',format:'money'},{key:'rate',label:'WL %',format:'pct'},{key:'priorRate',label:'Prior WL %',format:'pct'}],rows:selected.map(r=>({program:r.code,cls:classText(r.classes),machine:classText(r.machines),net:r.net,share:r.share,positive:r.positiveShare,defect:r.defect,fgc:r.finished,priorFgc:r.previous.finished,rate:r.rate,priorRate:r.previous.rate})),note:'Prior = immediately preceding equal-length calendar period, same filters. No matching prior costed program is shown as unavailable. Defect cost is positive included program/defect totals; it is not added to Net WL.'},
    ...(p.exceptions.length?[{id:'defect-exceptions',title:'Material defect cost despite nonpositive Net Workloss',kind:'table' as const,columns:[{key:'program',label:'Program',format:'text' as const},{key:'net',label:'Net WL $',format:'acct' as const},{key:'defect',label:'Included defect $',format:'money' as const}],rows:p.exceptions.slice(0,5).map(r=>({program:r.code,net:r.net,defect:r.defect})),note:`${p.exceptions.length} programs meet the defect rule but have nonpositive Net WL. Showing up to five for separate review; not counted in positive-loss coverage.`}]:[]),
  ];
}
export async function dailyProgramDetails(ctx: ReportContext, f: WorklossFilter, focus:FocusData): Promise<ReportSection[]> {
  return Promise.all(focus.selected.map(async p=>{
    const w = orderWhere({...f,programIds:[p.programId],classIdExact:p.classId},ctx.cfg);
    const [q]=await ctx.db.select<{good:number;affected:number}>(`SELECT SUM(good) AS good, SUM(affected) AS affected FROM (SELECT DISTINCT po.id AS order_id, po.produced_qty AS good, po.rejected_qty AS affected FROM production_orders po ${orderJoins(ctx.cfg)} WHERE ${w.sql})`,w.params);
    const detail=groupSmallDefects((focus.defectsByKey.get(p.key)??[]).map(d=>({code:d.defect,cost:d.cost,quantity:d.quantity})),focus.plan.rules.minIndividualDefect);
    return {id:`program-detail-${p.programId}-${p.classId??'none'}`,title:`Priority detail: ${p.code}`,kind:'program-detail' as const,detail:{program:p.code,classes:classText(p.classes),machines:classText(p.machines),finished:p.finished,net:p.net,rate:p.rate,unexplained:p.unexplained,unexplainedRate:p.unexplainedRate,goodQty:Number(q?.good??0),affectedQty:Number(q?.affected??0),defects:detail,periodShare:p.share,positiveShare:p.positiveShare,previous:p.previous},note:`Individual positive defects below ${usd(focus.plan.rules.minIndividualDefect)} and those beyond the top 7 are grouped in Other. Good/affected quantities: Cognos Finished Qty and Shawmut Explained Defect Qty, once per PO, same program and class. Jomar defect quantities are not unique yards. Included defect cost is separate from Net Workloss.`};
  }));
}
async function historySections(ctx:ReportContext,f:WorklossFilter):Promise<ReportSection[]> {
  const prev=previousRange(f.from,f.to);
  const start=[prev.from,shiftISO(f.to,-55)].sort()[0]!;
  const history=await loadPerformance(ctx.db,{...f,from:start},ctx.cfg,ctx.targets,ctx.latestProductionDate);
  const period=(from:string,to:string)=>{
    const rows=history.rows.filter(r=>r.date>=from&&r.date<=to);
    const observed=rows.filter(r=>r.orders>0);
    const sum=(k:'finished'|'net'|'base'|'unexplained')=>observed.reduce((s,r)=>s+r[k],0);
    const available=observed.some(r=>(r.costRows??0)>0);
    const finished=available?sum('finished'):null, net=available?sum('net'):null, base=available?sum('base'):null, unexplained=available?sum('unexplained'):null;
    return {finished,net,base,unexplained,rate:net!==null&&base!==null?safeRate(net,base,ctx.cfg):null,days:observed.length,incomplete:rows.filter(r=>r.status==='incomplete').length,pending:rows.filter(r=>r.status==='pending').length};
  };
  const current=period(f.from,f.to), prior=period(prev.from,prev.to);
  const delta=current.finished!==null&&prior.finished!==null&&prior.finished>0?(current.finished-prior.finished)/prior.finished:null;
  const gap=current.rate!==null&&prior.rate!==null?(current.rate-prior.rate)*100:null;
  const insight=delta!==null&&gap!==null?`FGC ${delta>=0?'+':''}${pctText(delta)} vs prior; Workloss ${gap>=0?'+':''}${gap.toFixed(2)} pp. ${delta<0&&gap>0?'Lower production value coincides with a higher rate; check the adjusted base and loss dollars.':'Compare dollars and the calculation base before interpreting the rate.'}`:'Historical comparison is limited by absent observations or an unavailable rate.';
  const points=Array.from({length:8},(_,i)=>{const from=shiftISO(f.to,-55+i*7),to=shiftISO(from,6),p=period(from,to);return {label:`${from.slice(5)} to ${to.slice(5)}`,bar:p.finished,line:p.rate,partial:p.incomplete>0||p.pending>0};}).filter((p):p is typeof p & {bar:number}=>p.bar!==null);
  return [{id:'period-comparison',title:'Production value vs prior period',kind:'table',columns:[{key:'period',label:'Calendar window',format:'text'},{key:'finished',label:'Finished Goods Cost',format:'money'},{key:'base',label:'WL base $',format:'acct'},{key:'net',label:'Net WL $',format:'acct'},{key:'rate',label:'Workloss %',format:'pct'},{key:'unexplained',label:'Unexplained $',format:'acct'},{key:'days',label:'Observed days',format:'int'},{key:'incomplete',label:'Incomplete days',format:'int'},{key:'pending',label:'Pending days',format:'int'}],rows:[{period:`Current: ${f.from} to ${f.to}`,...current},{period:`Prior: ${prev.from} to ${prev.to}`,...prior}],note:insight+' Same filters, equal calendar length. WL base follows calculation settings. Observed days do not prove archive completeness; incomplete and pending days are shown. Periods without cost rows are unavailable.'},
    {id:'fgc-history',title:'8-week history: Finished Goods Cost and Workloss %',kind:'combo',points,bar:{label:'Finished Goods Cost $',format:'money'},line:{label:'Workloss %',format:'pct'},note:'Eight consecutive 7-day windows ending on the report date. Windows without cost observations are omitted; lighter columns flag incomplete/pending days. The rate is the ratio of summed losses to the configured base, not a mean of daily rates. FGC is monetary production value, not physical throughput.'}];
}

/** Daily Net Workloss and rate across the period; days without cost observations are left out, never zero. */
function periodTrend(p: PerformanceData): ReportSection {
  return { id:'period-trend', title:'Daily Workloss trend', kind:'combo', bar:{label:'Net Workloss $',format:'acct'}, line:{label:'Workloss %',format:'pct'},
    points:p.rows.filter(r=>(r.costRows??0)>0).map(r=>({label:r.date,bar:r.net,line:r.rate,target:r.target,partial:r.status==='incomplete'||r.status==='pending'})),
    note:`Period: ${p.from} to ${p.to}. Observed cost days only; missing days are not zeros. Daily target and signed adjustments retained.` };
}

function dailyTable(p: PerformanceData): ReportSection {
  const s = p.summary;
  return {
    id: 'daily-table',
    title: 'Daily Workloss summary',
    kind: 'table',
    columns: DAILY_COLUMNS,
    rows: p.rows
      .filter((r) => r.orders > 0)
      .map((r) => ({
        date: r.date, alloc: r.allocCost, finished: r.finished, gross: r.gross, net: r.net, prelam: r.preLam, rate: r.rate,
        unexpl: r.unexplained, unexplPct: r.unexplainedRate,
        status: r.status === 'incomplete' ? 'Incomplete data' : evaluationLabel(r.evaluation),
      })),
    summary: {
      date: 'Summary', alloc: s.allocCost, finished: s.finished, gross: s.gross, net: s.net, prelam: s.preLam, rate: s.rate,
      unexpl: s.unexplained, unexplPct: s.unexplainedRate, status: evaluationLabel(s.evaluation),
    },
    tone: (row) => (row.status === 'Above Target' ? 'bad' : row.status === 'On Target' ? 'good' : null),
    note: 'Summary percentages are ratios of the sums. Signed accounting adjustments are retained.',
  };
}

const CLASS_COLUMN: ReportColumn = { key: 'cls', label: 'Class', format: 'text' };
const classText = (classes: readonly string[] | undefined) => (classes?.length ? classes.join(', ') : '');

const defectText = (d: { code: string; cost: number } | undefined) => (d ? `${d.code} (${money(Math.round(d.cost))})` : '');

function toItems(ctx: ReportContext, rows: { id: number | null; code: string; sums: WorklossSums }[], to: string, scope: 'machine' | 'class' | 'program'): DayBreakdownItem[] {
  return rows.map((r) => {
    const m = measures(r.sums, ctx.cfg);
    const ref: ScopeRef | null = r.id === null ? null : { type: scope, id: r.id };
    const t = resolveTarget(ctx.targets, to, ref);
    const target = t?.target.targetRate ?? null;
    return {
      id: r.id, code: r.code, net: m.netWorkloss, finished: m.finishedGoodsCost, rate: m.rate, target, inheritedTarget: t?.inherited ?? false,
      evaluation: evaluateRate(m.rate, target), unexplained: m.unexplainedCost, unexplainedRate: m.unexplainedRate,
    };
  });
}

// Builders -----------------------------------------------------------------------------------------


async function daily(ctx: ReportContext, date: string, priority?:Partial<ReportPriority>, rollingEndDate = date): Promise<ReportSection[]> {
  const d = await loadDayDetail(ctx.db, ctx.filter, date, ctx.cfg, ctx.targets, ctx.today);
  const day = { ...ctx.filter, from: date, to: date };
  const [focus,allDefects]=await Promise.all([prepareFocus(ctx,day,priority),topDefects(ctx.db,day,ctx.cfg,-1)]);

  const rolling28 = await loadPerformance(
    ctx.db,
    { ...ctx.filter, from: shiftISO(rollingEndDate, -27), to: rollingEndDate },
    ctx.cfg,
    ctx.targets,
    ctx.latestProductionDate,
  );

  return [
    { id:'rolling-28-kpis',title:'28-Day Workloss Performance',kind:'kpis',items:performanceKpis(rolling28).slice(0,7),note:`Rolling period: ${rolling28.from} to ${rolling28.to}.` },
    { id:'rolling-28-trend',title:'28-Day Workloss Trend',kind:'combo',bar:{label:'Net Workloss $',format:'acct'},line:{label:'Workloss %',format:'pct'},points:rolling28.rows.filter(r=>(r.costRows??0)>0).map(r=>({label:r.date,bar:r.net,line:r.rate,target:r.target,partial:r.status==='incomplete'||r.status==='pending'})),note:'Observed cost days only; missing days are not zeros. Daily target and signed adjustments retained.' },
    { id:'kpis',title:'Daily Performance',kind:'kpis',items:[
      {label:'Net Workloss',value:d.kpis.netWorkloss,format:'acct'},
      {label:'Workloss %',value:d.kpis.rate,format:'pct',tone:tone(d.evaluation.status),sub:d.target===null?'No target':`Target ${(d.target*100).toFixed(2)}%`},
      {label:'Finished Goods',value:d.kpis.finishedGoodsCost,format:'money'},
      {label:'Pre-Lam Alloc',value:d.kpis.preLam,format:'acct'},
      {label:'Allocated Cost',value:d.kpis.allocCost,format:'money'},
      {label:'Unexplained Cost',value:d.kpis.unexplainedCost,format:'acct'},
      {label:'Unexplained %',value:d.kpis.unexplainedRate,format:'pct'},
      {label:'Production Orders',value:d.kpis.orders,format:'int'},
    ]},
    comboBreakdown('daily-machine-chart','Workloss by machine',d.byMachine),
    comboBreakdown('daily-class-chart','Workloss by class',d.byClass),
    ...focusSections(focus,'daily-program-chart'),
    defectOverview('daily-defect-chart','Priority defects',allDefects,focus.plan.rules.minIndividualDefect),
    ...await flameDefectCharts(ctx,day,d.byMachine.flatMap(m=>m.id==null?[]:[{machineId:m.id,code:m.code}]),focus.plan.rules.minIndividualDefect),
    ...await dailyProgramDetails(ctx,day,focus),
  ];
}

function defectOverview(id:string,title:string,rows:DefectCost[],minimum:number):ReportSection {
  const positive=rows.filter(d=>d.cost>0).sort((a,b)=>b.cost-a.cost);
  const total=positive.reduce((n,d)=>n+d.cost,0);
  const selected=positive.filter(d=>d.cost>=minimum).slice(0,5);
  const other=positive.filter(d=>!selected.includes(d)).reduce((n,d)=>n+d.cost,0);
  return {id,title,kind:'bars',format:'money',markerFormat:'pct',markerLabel:'Share of included defect cost',items:[...selected.map(d=>({label:d.name||d.code,value:d.cost,marker:d.cost/total,highlight:true})),...(other>0?[{label:'Other included defects',value:other,marker:other/total}]:[])],note:`Up to five individual positive included defects >= ${usd(minimum)}; remaining positive defect cost grouped in Other. Share is of positive included defect cost, not Net Workloss. Configured exclusions remain applied.`};
}
/** Machines with their own defect panel: the two flame laminators and the bake oven (SLO01), in that order. */
const DEFECT_PANEL_MACHINE=(code:string)=>/^SLF0?[12]$/i.test(code)||/^SLO0?1$/i.test(code);
async function flameDefectCharts(ctx:ReportContext,f:WorklossFilter,machines:readonly {machineId:number;code:string}[],minimum:number):Promise<ReportSection[]> {
  const chosen=machines.filter(m=>DEFECT_PANEL_MACHINE(m.code)).sort((a,b)=>a.code.localeCompare(b.code));
  const sections=await Promise.all(chosen.map(async m=>{
    const rows=await topDefects(ctx.db,{...f,machineIds:[m.machineId]},ctx.cfg,-1);
    // The bake oven only gets a panel when it has included defect cost; the flame laminators always do.
    if(/^SLO/i.test(m.code)&&!rows.some(r=>r.cost>0))return null;
    return defectOverview(`defects-${m.code}`,`Priority defects — ${m.code}`,rows,minimum);
  }));
  return sections.filter((s):s is ReportSection=>s!==null);
}

async function periodVisuals(ctx: ReportContext, f: WorklossFilter, focus:FocusData): Promise<ReportSection[]> {
  const [machines, classes, defects] = await Promise.all([
    sumsByMachine(ctx.db, f, ctx.cfg), sumsByClass(ctx.db, f, ctx.cfg),
    topDefects(ctx.db, f, ctx.cfg, -1),
  ]);
  const mi = toItems(ctx, machines.map(m => ({id:m.machineId,code:m.code,sums:m.sums})),f.to,'machine');
  const cl = toItems(ctx, classes.map(c => ({id:c.classId,code:c.code,sums:c.sums})),f.to,'class');
  const flameCharts=await flameDefectCharts(ctx,f,machines,focus.plan.rules.minIndividualDefect);
  return [
    comboBreakdown('period-machine-chart','Workloss by machine',mi),comboBreakdown('period-class-chart','Workloss by class',cl),
    ...focusSections(focus,'period-program-chart'),
    defectOverview('period-defect-chart','Priority defects',defects,focus.plan.rules.minIndividualDefect),
    ...flameCharts,
    ...await dailyProgramDetails(ctx,f,focus),
  ];
}

async function periodReport(ctx: ReportContext, f: WorklossFilter, priority?:Partial<ReportPriority>): Promise<ReportSection[]> {
  const focus=await prepareFocus(ctx,f,priority);
  const [perf, visuals] = await Promise.all([
    loadPerformance(ctx.db, f, ctx.cfg, ctx.targets, ctx.latestProductionDate), periodVisuals(ctx,f,focus),
  ]);
  return [
    {id:'kpis',title:'Period KPIs',kind:'kpis',items:performanceKpis(perf)},
    periodTrend(perf), dailyTable(perf), ...visuals,
  ];
}

async function programTrend(ctx: ReportContext, f: WorklossFilter, priority?:Partial<ReportPriority>): Promise<ReportSection[]> {
  const focus=await prepareFocus(ctx,f,priority);
  const programs=focus.programs;
  const [perf,visuals]=await Promise.all([
    loadPerformance(ctx.db,f,ctx.cfg,ctx.targets,ctx.latestProductionDate),periodVisuals(ctx,f,focus),
  ]);
  const selectedKeys=new Set(focus.selected.map(p=>p.key));
  const top=programs.map(p=>({p,m:measures(p.sums,ctx.cfg)}))
    .filter(({p})=>selectedKeys.has(programClassKey(p.programId,p.classId)))
    .sort((a,b)=>b.m.netWorkloss-a.m.netWorkloss||a.p.programId-b.p.programId||(a.p.classId??0)-(b.p.classId??0));
  const weeks = [0, 1, 2, 3].map((i) => ({ from: shiftISO(f.from, i * 7), to: shiftISO(f.from, i * 7 + 6) }));
  const rows=await Promise.all(top.map(async ({p,m})=>{
    const scoped={...f,programIds:[p.programId],classIdExact:p.classId};
    const [daily,losses]=await Promise.all([programDailyNet(ctx.db,scoped,ctx.cfg,[p.programId]),orderLossesByProgram(ctx.db,scoped,ctx.cfg)]);
    const series=daily.get(p.programId)??new Map<string,number>();
    const week=(w:{from:string;to:string})=>[...series.entries()].filter(([date])=>date>=w.from&&date<=w.to).reduce((sum,[,v])=>sum+v,0);
    const target=resolveTarget(ctx.targets,f.to,{type:'program',id:p.programId})?.target.targetRate??null;
    const rec=analyzeRecurrence(losses.get(p.programId)??[],ctx.cfg);
    const td=[...(focus.defectsByKey.get(programClassKey(p.programId,p.classId))??[])].sort((a,b)=>b.cost-a.cost)[0];
    return {program:p.code,cls:p.classCode,w1:week(weeks[0]!),w2:week(weeks[1]!),w3:week(weeks[2]!),w4:week(weeks[3]!),
      net:m.netWorkloss,rate:m.rate,target,status:evaluationLabel(evaluateRate(m.rate,target)),unexpl:m.unexplainedCost,unexplPct:m.unexplainedRate,
      defect:td&&td.cost>=focus.plan.rules.minIndividualDefect?defectText({code:td.defect,cost:td.cost}):'Below detail threshold',pattern:rec.pattern.replace(/_/g,' '),recurrence:rec.recurrenceRate,orders:p.orders} as Record<string,Cell>;
  }));
  const positive = programs.reduce((s, p) => s + Math.max(0, p.sums.netWorkloss), 0);
  const label = (w: { from: string; to: string }) => `${w.from.slice(5)} to ${w.to.slice(5)}`;
  return [
    {id:'kpis',title:'28-Day Workloss Performance',kind:'kpis',items:performanceKpis(perf)}, periodTrend(perf), dailyTable(perf),
    {
      id: 'program-kpis', title: 'Program/class groups over 28 days', kind: 'kpis',
      items: [
        { label: 'Programs with loss', value: programs.filter((p) => p.sums.netWorkloss > 0).length, format: 'int' },
        { label: 'Top priority share of positive loss', value: top[0] && positive > 0 ? Math.max(0, top[0].m.netWorkloss) / positive : null, format: 'pct', sub: top[0] ? programClassLabel(top[0].p.code,top[0].p.classCode) : undefined },
        { label: 'Recurrent programs', value: rows.filter((r) => r.pattern === 'recurrent').length, format: 'int', sub: 'among priority programs' },
        { label: 'Above their target', value: rows.filter((r) => r.status === 'Above Target').length, format: 'int', sub: 'among priority programs' },
      ],
    },
    {
      id: 'programs', title: 'Priority programs, Net Workloss by week', kind: 'table',
      columns: [
        { key: 'program', label: 'Program', format: 'text' },
        CLASS_COLUMN,
        { key: 'w1', label: label(weeks[0]!), format: 'acct' },
        { key: 'w2', label: label(weeks[1]!), format: 'acct' },
        { key: 'w3', label: label(weeks[2]!), format: 'acct' },
        { key: 'w4', label: label(weeks[3]!), format: 'acct' },
        { key: 'net', label: '28 days $', format: 'acct' },
        { key: 'rate', label: 'Workloss %', format: 'pct' },
        { key: 'target', label: 'Target', format: 'pct' },
        { key: 'status', label: 'Status', format: 'text' },
        { key: 'unexpl', label: 'Unexplained $', format: 'acct' },
        { key: 'unexplPct', label: 'Unexplained %', format: 'pct1' },
        { key: 'defect', label: 'Largest defect', format: 'text' },
        { key: 'pattern', label: 'Pattern', format: 'text' },
        { key: 'orders', label: 'Orders', format: 'int' },
      ],
      rows,
      tone: (row) => (row.status === 'Above Target' ? 'bad' : row.status === 'On Target' ? 'good' : null),
      note: 'Pattern follows the recurrence rules in the calculation settings.',
    },
    ...visuals,
  ];
}

async function investigations(ctx: ReportContext): Promise<ReportSection[]> {
  const all = await listInvestigations(ctx.db, {}, ctx.today);
  const open = all.filter((i) => i.status !== 'closed');
  const cols: ReportColumn[] = [
    { key: 'code', label: 'ID', format: 'text' },
    { key: 'title', label: 'Title', format: 'text' },
    { key: 'status', label: 'Status', format: 'text' },
    { key: 'priority', label: 'Priority', format: 'text' },
    { key: 'owner', label: 'Owner', format: 'text' },
    { key: 'due', label: 'Due', format: 'date' },
    { key: 'impact', label: 'Impact $', format: 'money' },
    { key: 'actions', label: 'Actions open / total', format: 'text' },
  ];
  const row = (i: (typeof all)[number]) => ({
    code: i.code, title: i.title, status: i.status.replace(/_/g, ' '), priority: i.priority, owner: i.owner ?? 'Unassigned', due: i.dueDate, impact: i.financialImpact,
    actions: `${i.actionsOpen} / ${i.actionsTotal}`,
  });
  return [
    {
      id: 'kpis', title: 'Investigations', kind: 'kpis',
      items: [
        { label: 'Open', value: open.length, format: 'int' },
        { label: 'In validation', value: open.filter((i) => i.status === 'in_validation').length, format: 'int' },
        { label: 'Without actions', value: open.filter((i) => i.actionsTotal === 0).length, format: 'int', tone: open.some((i) => i.actionsTotal === 0) ? 'bad' : null },
        { label: 'Open impact', value: open.reduce((s, i) => s + i.financialImpact, 0), format: 'money' },
        { label: 'Closed', value: all.length - open.length, format: 'int' },
      ],
    },
    { id: 'open', title: 'Open investigations', kind: 'table', columns: cols, rows: open.map(row) },
    { id: 'closed', title: 'Closed investigations', kind: 'table', columns: cols, rows: all.filter((i) => i.status === 'closed').map(row) },
  ];
}

async function actions(ctx: ReportContext): Promise<ReportSection[]> {
  const all = await listActions(ctx.db, {}, ctx.today);
  const c = actionCompletion(all.map((a) => ({ status: a.status, due_date: a.dueDate, completion_date: a.completionDate })), ctx.today);
  const soon = shiftISO(ctx.today, 14);
  const cols: ReportColumn[] = [
    { key: 'code', label: 'ID', format: 'text' },
    { key: 'title', label: 'Action', format: 'text' },
    { key: 'owner', label: 'Owner', format: 'text' },
    { key: 'status', label: 'Status', format: 'text' },
    { key: 'due', label: 'Due', format: 'date' },
    { key: 'source', label: 'Investigation / project', format: 'text' },
  ];
  const row = (a: (typeof all)[number]) => ({ code: a.code, title: a.title, owner: a.owner ?? 'Unassigned', status: a.status.replace(/_/g, ' '), due: a.dueDate, source: a.investigationCode ?? a.projectCode ?? '' });
  return [
    {
      id: 'kpis', title: 'Actions', kind: 'kpis',
      items: [
        { label: 'Open', value: c.open, format: 'int' },
        { label: 'Overdue', value: c.overdue, format: 'int', tone: c.overdue ? 'bad' : 'good' },
        { label: 'Completed', value: c.completed, format: 'int' },
        { label: 'Completion rate', value: c.completionRate, format: 'pct', sub: 'Completed / (total - cancelled)' },
        { label: 'Completed on time', value: c.onTimeRate, format: 'pct' },
      ],
    },
    { id: 'overdue', title: 'Overdue actions', kind: 'table', columns: cols, rows: all.filter((a) => a.overdue).map(row) },
    { id: 'upcoming', title: 'Due in the next 14 days', kind: 'table', columns: cols, rows: all.filter((a) => !a.overdue && a.dueDate && a.dueDate <= soon && !['completed', 'cancelled'].includes(a.status)).map(row) },
    { id: 'open', title: 'All open actions', kind: 'table', columns: cols, rows: all.filter((a) => !['completed', 'cancelled'].includes(a.status)).map(row) },
  ];
}

async function projects(ctx: ReportContext): Promise<ReportSection[]> {
  const [rows, entries] = await Promise.all([listProjects(ctx.db, { tolerance: ctx.cfg.schedule.tolerance }, ctx.today), listSavingsEntries(ctx.db)]);
  const active = rows.filter((p) => ['idea', 'planned', 'in_progress', 'on_hold'].includes(p.status));
  const fy = monthOf(fiscalYearStart(ctx.today, ctx.fiscalYearStartMonth));
  const t = savingsTotals(entries.filter((e) => e.period >= fy));
  return [
    {
      id: 'kpis', title: 'Portfolio', kind: 'kpis',
      items: [
        { label: 'Active projects', value: active.length, format: 'int' },
        { label: 'On track', value: active.filter((p) => p.health === 'on_track').length, format: 'int' },
        { label: 'At risk', value: active.filter((p) => p.health === 'at_risk').length, format: 'int', tone: active.some((p) => p.health === 'at_risk') ? 'bad' : null },
        { label: 'Late', value: active.filter((p) => p.health === 'late').length, format: 'int', tone: active.some((p) => p.health === 'late') ? 'bad' : null },
        { label: 'Verified savings, FY', value: t.verified, format: 'money' },
        { label: 'Counted savings, FY', value: t.combined, format: 'money', sub: 'Verified + estimated months not yet verified' },
      ],
    },
    {
      id: 'projects', title: 'Projects', kind: 'table',
      columns: [
        { key: 'code', label: 'ID', format: 'text' },
        { key: 'name', label: 'Project', format: 'text' },
        { key: 'status', label: 'Status', format: 'text' },
        { key: 'health', label: 'Schedule', format: 'text' },
        { key: 'progress', label: 'Progress', format: 'pct' },
        { key: 'expected', label: 'Expected', format: 'pct' },
        { key: 'target', label: 'Target date', format: 'date' },
        { key: 'owner', label: 'Owner', format: 'text' },
        { key: 'savings', label: 'Counted savings $', format: 'money' },
      ],
      rows: rows.map((p) => ({
        code: p.code, name: p.name, status: p.status.replace(/_/g, ' '), health: p.health.replace(/_/g, ' '), progress: p.progress / 100, expected: p.expectedProgress,
        target: p.targetDate, owner: p.owner ?? 'Unassigned', savings: p.savings.combined,
      })),
    },
  ];
}

const usd = (v: number) => formatCell(v, 'acct');
const pctText = (v: number | null, digits = 1) => (v === null ? 'n/a' : `${(v * 100).toFixed(digits)}%`);
const day = (iso: string, fmt = 'MMM d') => format(parseISO(iso), fmt);

function executiveSections(x: ExecutiveData, ctx: ReportContext): ReportSection[] {
  const m = x.machine;
  const mName = m ? m.code : 'Machine';
  const rules = ctx.cfg.executive;
  const out: ReportSection[] = [];
  const monthPoints = x.monthly.map((p) => ({ label: `${day(p.start, 'MMM yyyy')}${p.partial ? ' MTD' : ''}`, bar: p.net, line: p.rate, partial: p.partial }));
  const weekPoints = x.weekly.map((p) => ({ label: `${day(p.start, 'dd-MMM')}${p.partial ? ' WTD' : ''}`, bar: p.net, line: p.rate, partial: p.partial }));
  const closedPair = (pts: PeriodPoint[], fmt: string) => {
    const c = pts.filter((p) => !p.partial).slice(-2);
    return c.length === 2 ? `${day(c[0]!.start, fmt)} ${pctText(c[0]!.rate, 2)} > ${day(c[1]!.start, fmt)} ${pctText(c[1]!.rate, 2)}. ` : '';
  };
  const cm = x.closedMonth;
  const cw = x.closedWeek;
  out.push({
    id: 'closed', title: `${mName}: monthly > weekly > current period`, kind: 'kpis',
    items: [
      { label: cm ? `Closed month ${day(cm.start, 'MMM yyyy')}` : 'Closed month', value: cm?.rate ?? null, format: 'pct', sub: cm ? `Net Workloss ${usd(cm.net)}` : 'No closed month' },
      { label: cw ? `Closed week ${day(cw.start, 'MMM d')}` : 'Closed week', value: cw?.rate ?? null, format: 'pct', sub: cw ? `Net Workloss ${usd(cw.net)}` : 'No closed week' },
      { label: `${x.mtd.label} ${day(x.mtd.from)} – ${day(x.mtd.to)}`, value: x.mtd.rate, format: 'pct', sub: `${usd(x.mtd.net)}; vs ${day(x.mtd.refFrom)} – ${day(x.mtd.refTo)} ${pctText(x.mtd.refRate, 2)}`, subTone: x.mtd.direction.tone },
      { label: `${x.wtd.label} ${day(x.wtd.from)} – ${day(x.wtd.to)}`, value: x.wtd.rate, format: 'pct', sub: `${usd(x.wtd.net)}; vs ${day(x.wtd.refFrom)} – ${day(x.wtd.refTo)} ${pctText(x.wtd.refRate, 2)}`, subTone: x.wtd.direction.tone },
    ],
    note: `Current period: ${x.mtd.direction.text} month to date, ${x.wtd.direction.text.charAt(0).toLowerCase()}${x.wtd.direction.text.slice(1)} week to date, each against the same calendar days of the prior period (partial periods). Within ±${rules.materialChangePp} pp is no material change.`,
  });
  out.push({
    id: 'monthly', title: 'Monthly: Net Workloss and Workloss %', kind: 'combo', half: true, points: monthPoints,
    bar: { label: 'Net Workloss $', format: 'acct' }, line: { label: 'Workloss %', format: 'pct' },
    verdict: { text: `Last 2 closed months: ${closedPair(x.monthly, 'MMM yyyy')}${x.monthlyDirection.text}`, tone: x.monthlyDirection.tone },
  });
  out.push({
    id: 'weekly', title: 'Weekly: Net Workloss and Workloss %', kind: 'combo', half: true, points: weekPoints,
    bar: { label: 'Net Workloss $', format: 'acct' }, line: { label: 'Workloss %', format: 'pct' },
    verdict: { text: `Last 2 closed weeks: ${closedPair(x.weekly, "'wk' dd-MMM")}${x.weeklyDirection.text}`, tone: x.weeklyDirection.tone },
    note: 'Lighter column = current month or week to date (partial). Direction boxes compare complete periods only. Workloss % is the ratio of the period sums.',
  });

  out.push({id:'executive-fgc-monthly',title:'Monthly: Finished Goods Cost vs Workloss %',kind:'combo',half:true,points:x.monthly.map((p,i)=>({...monthPoints[i]!,bar:p.fgc})),bar:{label:'Finished Goods Cost $',format:'money'},line:{label:'Workloss %',format:'pct'}});
  out.push({id:'executive-fgc-weekly',title:'Weekly: Finished Goods Cost vs Workloss %',kind:'combo',half:true,points:x.weekly.map((p,i)=>({...weekPoints[i]!,bar:p.fgc})),bar:{label:'Finished Goods Cost $',format:'money'},line:{label:'Workloss %',format:'pct'},note:'Same machine and period as the Net Workloss charts. Compare the monetary production value before attributing rate changes to defects.'});
  const classWord = x.selectedClassIds.length ? x.classLabel : 'all classes';
  out.push({
    id: 'drill-kpis', title: 'From plant loss to program action (28 days)', kind: 'kpis', breakBefore: true,
    items: [
      { label: 'Plant Net Workloss', value: x.plantNet, format: 'acct', sub: 'All machines' },
      { label: `${mName} Net Workloss`, value: m?.net ?? null, format: 'acct', sub: m ? `${pctText(m.share)} of plant` : undefined },
      { label: `${x.selectedClassIds.length ? x.classLabel : 'All classes'} Net Workloss`, value: x.classNet, format: 'acct', sub: `${mName}, ${pctText(x.classShare)} of the machine` },
      { label: 'Top 3 defect cost', value: x.top3Total, format: 'money', sub: `${pctText(x.top3Share)} of recurrent defect cost` },
    ],
  });
  out.push({
    id: 'machines', title: '01 Workloss by machine', kind: 'bars', format: 'acct', half: true, markerFormat: 'pct', markerLabel: 'WL %',
    headline: m ? `${mName} = ${pctText(m.share)} of plant Net Workloss` : undefined,
    items: x.machines.map((i) => ({ label: i.code, value: i.net, marker: i.rate, highlight: i.id === m?.id, drill: i.id === null ? undefined : { type: 'machine' as const, id: i.id } })),
    note: 'Choose a machine to review it.',
  });
  out.push({
    id: 'classes', title: `02 ${mName} by class`, kind: 'bars', format: 'acct', half: true, markerFormat: 'pct', markerLabel: 'WL %',
    headline: `${x.selectedClassIds.length ? x.classLabel : 'All classes'} = ${pctText(x.classShare)} of ${mName} Net Workloss`,
    items: x.classes.map((c) => ({ label: c.code, value: c.net, marker: c.rate, highlight: c.id !== null && x.selectedClassIds.includes(c.id), drill: c.id === null ? undefined : { type: 'class' as const, id: c.id } })),
    note: 'Choose classes to narrow the review; choose a selected class again to remove it.',
  });
  out.push({
    id: 'recurrent', title: `03 Recurrent defects (${rules.recurrentMinDays}+ production days)`, kind: 'bars', format: 'money', markerFormat: 'pct1', markerLabel: 'Share',
    headline: x.recurrentTotal > 0 ? `Top 3 = ${pctText(x.top3Share)} of recurrent defect cost (${usd(x.recurrentTotal)})` : 'No recurrent defects in the 28 days',
    items: x.recurrentDefects.slice(0, 10).map((d, i) => ({ label: d.code, value: d.cost, marker: d.share, sub: `${d.days} days, ${d.programs} program${d.programs === 1 ? '' : 's'}`, highlight: i < 3 })),
    note: `Review scope: ${mName} > ${classWord} > recurrent program-defect combinations (positive cost on ${rules.recurrentMinDays}+ distinct production days in 28 days). Workloss by machine and class and defect cost by program are different measures; do not add them. Isolated events and non-process defects are in the appendix.`,
  });

  if(x.cards.length){
    const unique=[...new Map(x.cards.map(c=>[programClassKey(c.programId,c.classId),c])).values()];
    out.push({id:'executive-program-contribution',title:'Focused programs: contribution to 28-day Net Workloss',kind:'table',columns:[{key:'program',label:'Program',format:'text'},{key:'net',label:'Net WL $',format:'acct'},{key:'share',label:'% scoped net',format:'pct'},{key:'plantShare',label:'% report net',format:'pct'},{key:'fgc',label:'Finished Goods Cost',format:'money'}],rows:unique.map(c=>({program:programClassLabel(c.program,c.classes[0]??'Unclassified'),net:c.programNet,share:x.classNet>0?c.programNet/x.classNet:null,plantShare:x.plantNet>0?c.programNet/x.plantNet:null,fgc:c.programFgc})),note:`${mName}, ${classWord}. Each program/class combination appears once even if several defects are selected. Signed denominator must be positive; shares may exceed 100% because of credits. Executive focus continues to use the existing recurrent-defect materiality rules.`});
  }
  for (const c of x.cards) {
    const sameDefect = x.cards.filter((k) => k.defectId === c.defectId);
    out.push({
      id: `focus-${c.rank}`, title: `Focus ${c.rank}: ${c.defect} on ${programClassLabel(c.program,c.classes[0]??'Unclassified')}`, kind: 'focus',
      card: {
        defect: c.defect,
        eyebrow: `${mName} / ${c.defect}${sameDefect.length > 1 ? ` (program ${sameDefect.indexOf(c) + 1} of ${sameDefect.length})` : ''}`,
        program: `${c.program}${c.classes.length ? ` | Class ${c.classes.join('/')}` : ''}`,
        context: `28-day recurrent ${c.defect} cost ${usd(c.defectTotal)}; this program ${pctText(c.programShare)}`,
        metrics: [
          { label: 'Selected defect cost', value: c.cost, format: 'money', sub: '28 days' },
          { label: 'Defect % of FGC', value: c.defectRate, format: 'pct', sub: 'Same program, machine and period' },
          { label: 'Affected production days', value: `${c.affectedDays} of ${c.days.length}`, format: 'text', sub: `Last ${c.days.length} production days` },
        ],
        chart: {
          points: c.days.map((d) => ({ label: `${day(d.date, 'dd-MMM')} | ${d.orders} order${d.orders === 1 ? '' : 's'}`, bar: d.defectCost, line: d.defectRate })),
          bar: { label: 'Defect cost $', format: 'money' },
          line: { label: 'Defect rate % (cost / FGC)', format: 'pct' },
        },
        trend: { text: c.trend.label, tone: c.trend.tone },
        rootCause: c.investigation ? (c.investigation.rootCause ?? 'Under investigation, root cause not confirmed') : 'No investigation yet',
        investigation: c.investigation ? { id: c.investigation.id, code: c.investigation.code } : null,
        start: c.investigation ? null : { type: 'start-investigation', programId: c.programId, defectId: c.defectId, machineId: m?.id ?? null, from: x.window.from, to: x.window.to },
        orders: {
          columns: [
            { key: 'date', label: 'Date', format: 'text' },
            { key: 'order', label: 'PO', format: 'text' },
            { key: 'shift', label: 'Shift', format: 'text' },
            { key: 'leader', label: 'Leader', format: 'text' },
            { key: 'net', label: 'Net WL $', format: 'acct' },
            { key: 'rate', label: 'WL %', format: 'pct' },
            { key: 'defect', label: 'Defect $', format: 'money' },
          ],
          rows: c.orders.map((o) => ({ date: day(o.date, 'dd-MMM'), order: o.order, shift: o.shift ?? '—', leader: o.leader ?? '—', net: o.net, rate: o.rate, defect: o.defectCost })),
        },
        actions: c.actions.map((a) => ({ code: a.code, title: a.title, owner: a.owner ?? 'Unassigned', due: a.due ? day(a.due, 'MMM d, yyyy') : 'No due date', status: a.status, tone: a.tone })),
      },
      note: `Trend: defect rate of the latest 2 vs the previous 2 production days; within ±${Math.round(rules.trendChange * 100)}% is no material change (needs all ${rules.focusDays} days with FGC). Recurrent = positive cost on ${rules.recurrentMinDays}+ distinct production days in 28 days. Defect % = selected-defect cost / FGC of the same program, machine and period.`,
    });
  }
  if (!x.cards.length) out.push({ id: 'focus-none', title: 'Focus', kind: 'text', lines: ['No recurrent program-defect combination meets the focus rules for this machine and classes in the 28 days.'] });

  out.push({
    id: 'isolated', title: `Appendix A: isolated events (1-${rules.recurrentMinDays - 1} production days, cost >= ${usd(rules.isolatedMinCost)})`, kind: 'table',
    columns: [
      { key: 'program', label: 'Program', format: 'text' },
      { key: 'defect', label: 'Defect', format: 'text' },
      { key: 'days', label: 'Days', format: 'int' },
      { key: 'dates', label: 'Dates', format: 'text' },
      { key: 'cost', label: 'Cost $', format: 'money' },
      { key: 'cause', label: 'Root cause', format: 'text' },
      { key: 'inv', label: 'Investigation', format: 'text' },
    ],
    rows: x.isolated.map((e) => ({
      program: programClassLabel(e.program,e.classCode), defect: e.defect, days: e.dates.length, dates: e.dates.map((d) => day(d, 'dd-MMM')).join(', '), cost: e.cost,
      cause: e.investigation ? (e.investigation.rootCause ?? 'Under investigation') : 'No investigation', inv: e.investigation?.code ?? '',
    })),
    note: 'Same program and defect on few production days: not trended. Root cause and actions come from the investigation of the same program and defect.',
  });
  out.push({
    id: 'non-process', title: 'Appendix B: defects outside the ranked categories (non-process, operational, unclassified)', kind: 'table',
    columns: [
      { key: 'defect', label: 'Defect', format: 'text' },
      { key: 'reason', label: 'Category', format: 'text' },
      { key: 'cost', label: '28-day cost $', format: 'money' },
      { key: 'orders', label: 'Orders', format: 'int' },
    ],
    rows: x.nonProcess.map((d) => ({ defect: d.defect, reason: d.reason, cost: d.cost, orders: d.orders })),
    note: 'Categories are set in Settings > Defect classification; the ranked categories in Settings > Calculation rules. Their cost stays in the official Workloss.',
  });
  for (const mo of x.months) {
    out.push({
      id: `month-${mo.month.slice(0, 7)}`, title: `Appendix C: ${day(mo.month, 'MMMM yyyy')}, top programs of ${mName} and their top 3 process defects`, kind: 'table',
      columns: [
        { key: 'rank', label: '#', format: 'int' },
        { key: 'program', label: 'Program', format: 'text' },
        { key: 'cls', label: 'Class', format: 'text' },
        { key: 'net', label: 'Net WL $', format: 'acct' },
        { key: 'rate', label: 'WL %', format: 'pct' },
        { key: 'fgc', label: 'FGC $', format: 'money' },
        { key: 'd1', label: 'Defect #1', format: 'text' },
        { key: 'd2', label: 'Defect #2', format: 'text' },
        { key: 'd3', label: 'Defect #3', format: 'text' },
      ],
      rows: mo.programs.map((p, i) => ({ rank: i + 1, program: p.program, cls: p.classes.join('/'), net: p.net, rate: p.rate, fgc: p.fgc, d1: defectText(p.defects[0]), d2: defectText(p.defects[1]), d3: defectText(p.defects[2]) })),
      note: `Month: Net Workloss ${usd(mo.net)}, FGC ${formatCell(mo.fgc, 'money')}, Workloss ${pctText(mo.rate, 2)}. Top process defects: ${mo.topDefects.map((d) => `${d.code} ${formatCell(d.cost, 'money')}`).join(', ') || 'none'}.`,
    });
  }
  return out;
}

async function executive(ctx: ReportContext, f: WorklossFilter, opts: ExecutiveOptions): Promise<ReportSection[]> {
  const [x, act, proj] = await Promise.all([loadExecutive(ctx.db, ctx.filter, ctx.cfg, f.to, opts), actions(ctx), projects(ctx)]);
  return [...executiveSections(x, ctx), { ...(act[0] as ReportSection), id: 'actions', title: 'Actions' }, { ...(proj[0] as ReportSection), id: 'projects', title: 'Projects and savings' }];
}

const filtersText = (f: WorklossFilter) =>
  [
    f.machineIds.length ? `${f.machineIds.length} machines` : '',
    f.programIds.length ? `${f.programIds.length} programs` : '',
    f.classIds.length ? `${f.classIds.length} classes` : '',
    f.shifts?.length ? `shift ${f.shifts.join(', ')}` : '',
    f.supervisors?.length ? `supervisor ${f.supervisors.join(', ')}` : '',
    f.leaders?.length ? `leader ${f.leaders.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(', ') || 'All machines, programs and classes';

async function reportSource(ctx: ReportContext, from: string, to: string): Promise<ReportSource> {
  const c = await periodCoverage(ctx.db, from, to, null, ctx.cfg);
  return { daysWithData: c.daysWithData, daysInPeriod: c.daysInPeriod, firstDay: c.firstDay, lastDay: c.lastDay, newestSnapshot: c.newestSnapshot, lastImport: c.lastImport };
}

export async function buildReport(ctx: ReportContext, opts: ReportOptions): Promise<Report> {
  const period = reportPeriod(opts.kind, opts.date);
  const rollingEndDate = opts.rollingEndDate || opts.date;
  if (opts.kind === 'daily' && (!/^\d{4}-\d{2}-\d{2}$/.test(rollingEndDate) || !Number.isFinite(parseISO(rollingEndDate).getTime()) || format(parseISO(rollingEndDate), 'yyyy-MM-dd') !== rollingEndDate)) {
    throw new Error('Invalid Rolling 28 days end date.');
  }
  const rollingPeriod = opts.kind === 'daily' ? { from: shiftISO(rollingEndDate, -27), to: rollingEndDate } : undefined;
  const f = { ...ctx.filter, ...(period ?? { from: opts.date, to: opts.date }) };
  let sections: ReportSection[];
  switch (opts.kind) {
    case 'daily':
      sections = await daily(ctx, opts.date,opts.priority,rollingEndDate);
      break;
    case 'weekly':
    case 'monthly':
    case 'rolling_28':
      sections = await periodReport(ctx, f,opts.priority);
      break;
    case 'program':
      sections = await programReport(ctx, f, opts.subject?.programId);
      break;
    case 'program_comparison':
      sections = await programComparisonReport(ctx, f, opts.subject?.programIds ?? []);
      break;
    case 'oee':
      sections = await oeeReport(ctx, f);
      break;
    case 'downtime':
      sections = await downtimeReport(ctx, f);
      break;
    case 'productivity':
      sections = await productivityReport(ctx, f);
      break;
    case 'investigation':
    case 'a3':
      sections = await investigationReport(ctx, opts.subject?.investigationId);
      break;
    case 'project':
      sections = await projectReport(ctx, opts.subject?.projectId);
      break;
    case 'program_trend':
      sections = await programTrend(ctx, f,opts.priority);
      break;
    case 'investigations':
      sections = await investigations(ctx);
      break;
    case 'actions':
      sections = await actions(ctx);
      break;
    case 'projects':
      sections = await projects(ctx);
      break;
    case 'executive':
      sections = await executive(ctx, f, opts.executive ?? {});
      break;
  }
  if(['daily','weekly','monthly','rolling_28','program_trend'].includes(opts.kind)) {
    const history=await historySections(ctx,f);
    const main=sections.filter(s=>s.id==='rolling-28-kpis'||s.id==='kpis'||s.id==='period-trend');
    const priorities=sections.filter(s=>['priority-summary','daily-program-chart','period-program-chart','priority-program-data','defect-exceptions'].includes(s.id));
    const rest=sections.filter(s=>!main.includes(s)&&!priorities.includes(s));
    sections=[...main,...history,...priorities,...rest.filter(s=>s.kind!=='program-detail'),...rest.filter(s=>s.kind==='program-detail')];
  }
  const source = period ? await reportSource(ctx, period.from, period.to) : undefined;
  return {
    kind: opts.kind,
    header: {
      ...opts.header,
      // Single-subject reports name their subject (program, investigation, project) after the report type.
      title: opts.header.title || (REPORT_SUBJECT[opts.kind] && sections[0]?.id === 'kpis' ? `${REPORT_INFO[opts.kind].label}: ${sections[0].title}` : REPORT_INFO[opts.kind].label),
      period,
      ...(rollingPeriod ? { rollingPeriod } : {}),
      ...(source ? { source } : {}),
      filters: REPORT_INFO[opts.kind].usesDate ? filtersText(ctx.filter) : 'Status on the generation date',
      generatedAt: new Date().toISOString(),
    },
    sections,
  };
}
