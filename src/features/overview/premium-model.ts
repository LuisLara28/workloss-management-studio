import type { DefectCost } from '@/repositories/workloss.repo';
import { evaluateRate, resolveTarget } from '@/services/targets.service';
import type { OverviewData } from '@/services/overview.service';

export interface DefectMixItem { key: string; name: string; cost: number; share: number; defectId: number | null }
/** Three largest positive included defect categories plus their actual remainder, never a share of only the top three. */
export function buildDefectMix(rows: readonly DefectCost[]): { total: number; items: DefectMixItem[] } {
  const positive = rows.filter(r => Number.isFinite(r.cost) && r.cost > 0).sort((a,b) => b.cost - a.cost || a.defectId - b.defectId);
  const total = positive.reduce((n,r) => n + r.cost, 0);
  if (!total) return { total: 0, items: [] };
  const items: DefectMixItem[] = positive.slice(0,3).map(r => ({ key: String(r.defectId), name: r.name || r.code, cost:r.cost, share:r.cost/total, defectId:r.defectId }));
  const other = positive.slice(3).reduce((n,r) => n + r.cost, 0);
  if (other > 0) items.push({ key:'other', name:'Other included defects', cost:other, share:other/total, defectId:null });
  return { total, items };
}
/** Compare each machine with its own effective target, including the configured plant fallback. */
export function premiumMachines(data: Pick<OverviewData, 'byMachine' | 'targets' | 'period'>) {
  return data.byMachine.map(m => {
    const target = resolveTarget(data.targets.records, data.period.to, m.id === null ? null : { type:'machine', id:m.id })?.target.targetRate ?? null;
    return { ...m, evaluation: evaluateRate(m.rate,target) };
  });
}
