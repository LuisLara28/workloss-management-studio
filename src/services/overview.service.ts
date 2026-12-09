import type { DbAdapter } from '@/database/adapter';
import { orderWhere, orderJoins, LISTED } from '@/repositories/workloss-sql';
import { investigationStatusCounts, listActionsLite, savingsEntries } from '@/repositories/improvement.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { getGlobalTarget } from '@/repositories/targets.repo';
import { programClassMap } from '@/repositories/analytics.repo';
import { dayTargetStats, resolveTarget, targetSegments, type TargetDayStats, type TargetRecord, type TargetSegment } from '@/services/targets.service';
import {
  dailySums,
  monthlySums,
  orderLossesByProgram,
  orderStats,
  periodSums,
  sumsByClass,
  sumsByMachine,
  sumsByProgram,
  topDefects,
  weeklyByMachine,
  type DefectCost,
  type OrderStats,
} from '@/repositories/workloss.repo';
import type { WorklossFilter } from '@/types/filters';
import { eachDay, fiscalYearStart, monthOf, monthStartISO, previousRange, shiftISO } from '@/utils/dates';
import type { CalcConfig } from '@/validators/calc-config.schema';
import {
  actionCompletion,
  analyzeRecurrence,
  evaluateTarget,
  isCriticalProgram,
  measures,
  savingsTotals,
  type ActionCompletion,
  type LossPattern,
  type SavingsTotals,
  type TargetEvaluation,
  type WorklossMeasures,
} from './calc/engine';

export interface DailyPoint {
  date: string;
  net: number | null;
  rate: number | null;
  fgc: number;
  /** Plant target in effect on the day (null when none). */
  target: number | null;
}

export interface ShareItem {
  id: number | null;
  code: string;
  name: string;
  net: number;
  rate: number | null;
  unexplained: number;
  unexplainedRate: number | null;
  share: number;
}

export interface ProgramItem {
  programId: number;
  code: string;
  name: string | null;
  net: number;
  rate: number | null;
  unexplained: number;
  unexplainedRate: number | null;
  classes: string[];
  orders: number;
  recurrenceRate: number;
  concentration: number;
  pattern: LossPattern;
}

export interface FlameComparison {
  machines: { id: number; code: string; name: string; net: number; rate: number | null }[];
  weeks: { week: string; rates: Record<number, number | null> }[];
}

export interface MtdTarget {
  /** Plant Workloss % target in effect on the period end date. */
  targetRate: number | null;
  targetName: string | null;
  /** Monthly Net Workloss budget ($), still kept per month in workloss_targets. */
  targetAmount: number | null;
  amountSource: 'month' | 'default' | null;
}

export interface OverviewData {
  period: { from: string; to: string; previousFrom: string; previousTo: string };
  totals: WorklossMeasures;
  previous: WorklossMeasures;
  orders: OrderStats;
  mtd: {
    from: string;
    to: string;
    month: string;
    totals: WorklossMeasures;
    target: MtdTarget | null;
    evaluation: TargetEvaluation;
    /** MTD Net Workloss / monthly target amount. */
    amountUsed: number | null;
  };
  daysWithinTarget: { met: number; total: number };
  /** Performance targets (Settings > Performance Targets) and the period's day-by-day evaluation. */
  targets: { records: TargetRecord[]; stats: TargetDayStats; segments: TargetSegment[] };
  hiddenScope?: {orders:number;net:number};
  criticalPrograms: { code: string; net: number; rate: number | null }[];
  investigations: { open: number; byStatus: Record<string, number> };
  actions: ActionCompletion;
  savings: SavingsTotals & { fiscalYearStart: string; through: string };
  daily: DailyPoint[];
  monthly: { month: string; net: number; rate: number | null; target: number | null }[];
  byMachine: (ShareItem & { processType: string })[];
  byClass: ShareItem[];
  topPrograms: ProgramItem[];
  topDefects: { all: DefectCost[]; byMachine: Record<number, DefectCost[]> };
  flame: FlameComparison;
}

function shares<T extends { net: number }>(items: T[]): (T & { share: number })[] {
  const positive = items.reduce((s, x) => s + Math.max(0, x.net), 0);
  return items.map((x) => ({ ...x, share: positive > 0 ? Math.max(0, x.net) / positive : 0 }));
}

export async function loadOverview(
  db: DbAdapter,
  filter: WorklossFilter,
  cfg: CalcConfig,
  opts: { today: string; fiscalYearStartMonth: number },
): Promise<OverviewData> {
  const prev = previousRange(filter.from, filter.to);
  const mtdFrom = monthStartISO(filter.to);
  const month = monthOf(filter.to);
  const monthlyFrom = monthStartISO(shiftISO(mtdFrom, -150));
  const fyStart = fiscalYearStart(filter.to, opts.fiscalYearStartMonth);

  const scope=orderWhere(filter,cfg);
  const [
    hiddenRows,
    totalsSums,
    prevSums,
    orders,
    mtdSums,
    budget,
    targetRecords,
    daily,
    monthly,
    machines,
    classes,
    programs,
    losses,
    defectsAll,
    weekly,
    invCounts,
    actions,
    savings,
    programClasses,
  ] = await Promise.all([
    db.select<{orders:number;net:number}>(`SELECT COUNT(DISTINCT po.id) AS orders, COALESCE(SUM(wr.net_workloss),0) AS net FROM production_orders po JOIN workloss_records wr ON wr.production_order_id=po.id ${orderJoins(cfg)} WHERE ${scope.sql} AND NOT (${LISTED})`,scope.params),
    periodSums(db, filter, cfg),
    periodSums(db, { ...filter, ...prev }, cfg),
    orderStats(db, filter, cfg),
    periodSums(db, { ...filter, from: mtdFrom }, cfg),
    getGlobalTarget(db, month),
    listTargets(db, opts.today),
    dailySums(db, filter, cfg),
    monthlySums(db, { ...filter, from: monthlyFrom }, cfg),
    sumsByMachine(db, filter, cfg),
    sumsByClass(db, filter, cfg),
    sumsByProgram(db, filter, cfg),
    orderLossesByProgram(db, filter, cfg),
    topDefects(db, filter, cfg, 5),
    weeklyByMachine(db, filter, cfg, 'flame'),
    investigationStatusCounts(db),
    listActionsLite(db),
    savingsEntries(db, fyStart.slice(0, 7), month),
    programClassMap(db, filter, cfg),
  ]);

  const totals = measures(totalsSums, cfg);
  const mtdTotals = measures(mtdSums, cfg);
  const plantTarget = resolveTarget(targetRecords, filter.to)?.target ?? null;
  const targetRate = plantTarget?.targetRate ?? null;
  const target: MtdTarget = {
    targetRate,
    targetName: plantTarget?.name ?? null,
    targetAmount: budget?.targetAmount ?? null,
    amountSource: budget ? budget.source : null,
  };

  const dailyMap = new Map(daily.map((d) => [d.key, measures(d.sums, cfg)]));
  const dailyPoints: DailyPoint[] = eachDay(filter.from, filter.to).map((date) => {
    const m = dailyMap.get(date);
    const t = resolveTarget(targetRecords, date)?.target.targetRate ?? null;
    return { date, net: m ? m.netWorkloss : null, rate: m ? m.rate : null, fgc: m ? m.finishedGoodsCost : 0, target: t };
  });
  const stats = dayTargetStats(
    dailyPoints.map((d) => ({ date: d.date, rate: d.rate, valid: d.rate !== null })),
    targetRecords,
  );

  const flameMachines = machines.filter((m) => m.processType === 'flame');
  const flameDefects = await Promise.all(
    flameMachines.map(async (m) => [m.machineId, await topDefects(db, { ...filter, machineIds: [m.machineId] }, cfg, 5)] as const),
  );

  const weeksMap = new Map<string, Record<number, number | null>>();
  for (const w of weekly) {
    const row = weeksMap.get(w.week) ?? {};
    row[w.machineId] = measures(w.sums, cfg).rate;
    weeksMap.set(w.week, row);
  }

  const programItems: ProgramItem[] = programs.map((p) => {
    const m = measures(p.sums, cfg);
    const rec = analyzeRecurrence(losses.get(p.programId) ?? [], cfg);
    return {
      programId: p.programId,
      code: p.code,
      name: p.name,
      net: m.netWorkloss,
      rate: m.rate,
      unexplained: m.unexplainedCost,
      unexplainedRate: m.unexplainedRate,
      classes: programClasses.get(p.programId) ?? [],
      orders: p.orders,
      recurrenceRate: rec.recurrenceRate,
      concentration: rec.concentration,
      pattern: rec.pattern,
    };
  });

  const critical = programs
    .map((p) => ({ code: p.code, programId: p.programId, m: measures(p.sums, cfg) }))
    .filter((p) => isCriticalProgram(p.m, resolveTarget(targetRecords, filter.to, { type: 'program', id: p.programId })?.target.targetRate ?? null, cfg))
    .map((p) => ({ code: p.code, net: p.m.netWorkloss, rate: p.m.rate }));

  const openInvestigations = Object.entries(invCounts)
    .filter(([status]) => status !== 'closed')
    .reduce((s, [, n]) => s + n, 0);

  return {
    period: { from: filter.from, to: filter.to, previousFrom: prev.from, previousTo: prev.to },
    totals,
    hiddenScope: hiddenRows[0] ?? {orders:0,net:0},
    previous: measures(prevSums, cfg),
    orders,
    mtd: {
      from: mtdFrom,
      to: filter.to,
      month,
      totals: mtdTotals,
      target,
      evaluation: evaluateTarget(mtdTotals.rate, targetRate),
      amountUsed: target.targetAmount ? mtdTotals.netWorkloss / target.targetAmount : null,
    },
    daysWithinTarget: { met: stats.daysOnTarget, total: stats.evaluatedDays },
    targets: { records: targetRecords, stats, segments: targetSegments(targetRecords, filter.from, filter.to) },
    criticalPrograms: critical,
    investigations: { open: openInvestigations, byStatus: invCounts },
    actions: actionCompletion(actions, opts.today),
    savings: { ...savingsTotals(savings), fiscalYearStart: fyStart, through: month },
    daily: dailyPoints,
    monthly: monthly.map((m) => {
      const x = measures(m.sums, cfg);
      // A month is compared with the target in effect on its last day inside the window.
      const end = m.key === month ? filter.to : shiftISO(monthStartISO(shiftISO(`${m.key}-01`, 32)), -1);
      return { month: m.key, net: x.netWorkloss, rate: x.rate, target: resolveTarget(targetRecords, end)?.target.targetRate ?? null };
    }),
    byMachine: shares(
      machines.map((m) => {
        const x = measures(m.sums, cfg);
        return { id: m.machineId, code: m.code, name: m.name, processType: m.processType, net: x.netWorkloss, rate: x.rate, unexplained: x.unexplainedCost, unexplainedRate: x.unexplainedRate };
      }),
    ),
    byClass: shares(
      classes.map((c) => {
        const x = measures(c.sums, cfg);
        return { id: c.classId, code: c.code, name: c.code, net: x.netWorkloss, rate: x.rate, unexplained: x.unexplainedCost, unexplainedRate: x.unexplainedRate };
      }),
    ),
    topPrograms: programItems.slice(0, 5),
    topDefects: { all: defectsAll, byMachine: Object.fromEntries(flameDefects) },
    flame: {
      machines: flameMachines.map((m) => {
        const x = measures(m.sums, cfg);
        return { id: m.machineId, code: m.code, name: m.name, net: x.netWorkloss, rate: x.rate };
      }),
      weeks: [...weeksMap.entries()].map(([week, rates]) => ({ week, rates })),
    },
  };
}
