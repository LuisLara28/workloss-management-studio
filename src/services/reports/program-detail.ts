import type { ProgramDetailModel } from './model';
export const DEFECT_COLORS = ['#238DA8','#5D85DB','#9A78C7','#697D9B','#4AA996','#AAB4C4','#A06C98','#71869B'];
export const SALMON = '#F08F88';
export function programMix(d: ProgramDetailModel) {
  const good = Math.max(0,d.goodQty), affected = Math.max(0,d.affectedQty);
  return { good, affected, share: good+affected>0 ? affected/(good+affected) : null,
    defectTotal:d.defects.reduce((s,x)=>s+x.cost,0) };
}
