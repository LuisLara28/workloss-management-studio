import { useQuery } from '@tanstack/react-query';
import { useSettings } from '@/app/queries';
import { getDb } from '@/database/client';
import { PQ } from '@/features/productivity/state';
import { flameDaily } from '@/repositories/productivity-flame.repo';
import { eventsDaily } from '@/repositories/productivity-downtime.repo';
import { dailySums, periodSums } from '@/repositories/workloss.repo';
import { listTargets } from '@/repositories/performance-targets.repo';
import { investigationStatusCounts, listActionsLite, savingsEntries } from '@/repositories/improvement.repo';
import { actionCompletion, measures, savingsTotals } from '@/services/calc/engine';
import { sumAll } from '@/services/productivity/flame';
import { flameOeeFrom } from '@/services/productivity/kpi';
import { byMachine, classify, downtimeTrend, totals } from '@/services/productivity/downtime';
import { dayTargetStats, evaluateRate, resolveTarget } from '@/services/targets.service';
import { fiscalYearStart, monthOf, todayISO } from '@/utils/dates';
import { executiveQualityFilter, observedCoverage, type ExecutiveRange } from './executive-model';

export function useExecutivePerformance(range: ExecutiveRange) {
  return useQuery({ queryKey: [...PQ, 'executive-performance', range], queryFn: async () => {
    const daily = await flameDaily(await getDb(), range);
    const sum = sumAll(daily);
    return { daily, total: sum ? flameOeeFrom(sum) : null, coverage: observedCoverage(daily.map(r => r.date)),
      machines: [...new Set(daily.map(r => r.machine).filter((m): m is string => m !== null))].sort() };
  }});
}
export function useExecutiveEquipment(range: ExecutiveRange) {
  return useQuery({ queryKey: [...PQ, 'executive-equipment', range], queryFn: async () => {
    const daily = await eventsDaily(await getDb(), range);
    return { totals: totals(daily), machines: byMachine(daily), trend: downtimeTrend(daily, 'day'),
      coverage: observedCoverage(daily.map(r => r.date)),
      hasDuration: daily.some(r => r.hours !== null && (r.status === 'Running' || r.status === 'DownTime')),
      missingStopGroups: daily.filter(r => classify(r).kind === 'unplanned' && r.hours === null).length };
  }});
}
export function useExecutiveQuality(range: ExecutiveRange) {
  const settings = useSettings();
  const cfg = settings.data?.calcConfig;
  const today = todayISO();
  const filter = executiveQualityFilter(range, today, cfg?.dataLagDays ?? 0);
  return useQuery({ queryKey: ['overview', 'executive-quality', filter, cfg], enabled: Boolean(cfg), queryFn: async () => {
    if (!cfg) throw Error('Workloss settings not loaded');
    const db = await getDb();
    const [raw, daily, targets] = await Promise.all([periodSums(db, filter, cfg), dailySums(db, filter, cfg), listTargets(db, today)]);
    const totals = measures(raw, cfg);
    const points = daily.map(d => ({ date: d.key, ...measures(d.sums, cfg) }));
    const coverage = observedCoverage(points.map(p => p.date));
    const target = resolveTarget(targets, coverage.to ?? range.to)?.target.targetRate ?? null;
    return { totals, points, coverage, through: filter.through, evaluation: evaluateRate(totals.rate, target),
      days: dayTargetStats(points.map(p => ({ date: p.date, rate: p.rate, valid: p.rate !== null })), targets) };
  }});
}
export function useExecutiveImprovement() {
  const settings = useSettings();
  const today = todayISO();
  const fiscalMonth = settings.data?.fiscalYearStartMonth;
  return useQuery({ queryKey: ['overview', 'executive-improvement', today, fiscalMonth], enabled: fiscalMonth !== undefined, queryFn: async () => {
    if (fiscalMonth === undefined) throw Error('Fiscal settings not loaded');
    const db = await getDb();
    const from = fiscalYearStart(today, fiscalMonth);
    const [counts, actions, entries] = await Promise.all([investigationStatusCounts(db), listActionsLite(db), savingsEntries(db, monthOf(from), monthOf(today))]);
    return { open: Object.entries(counts).filter(([key]) => key !== 'closed').reduce((n, [, count]) => n + count, 0),
      actions: actionCompletion(actions, today), savings: savingsTotals(entries), fiscalFrom: monthOf(from), fiscalTo: monthOf(today) };
  }});
}
