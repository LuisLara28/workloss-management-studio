/** Presentation-only materiality. Does not alter source totals or start investigations. */
export interface ReportPriority {
  minNet: number;
  minPositiveShare: number;
  minDefect: number;
  minIndividualDefect: number;
}
export const DEFAULT_REPORT_PRIORITY: ReportPriority = { minNet: 100, minPositiveShare: .01, minDefect: 100, minIndividualDefect: 50 };
export function normalizePriority(p?: Partial<ReportPriority>): ReportPriority {
  const nonnegative = (v: number | undefined, fallback: number) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
  return { minNet: nonnegative(p?.minNet, 100), minPositiveShare: Math.min(1, nonnegative(p?.minPositiveShare,.01)), minDefect: nonnegative(p?.minDefect,100), minIndividualDefect: nonnegative(p?.minIndividualDefect,50) };
}
export const netShare = (amount: number, total: number): number | null => total > 0 ? amount / total : null;
export interface PriorityInput { id: number; net: number; defect: number }
export function planPriority<T extends PriorityInput>(rows: readonly T[], officialNet: number, input?: Partial<ReportPriority>) {
  const rules = normalizePriority(input);
  const positiveTotal = rows.reduce((s,r)=>s+Math.max(0,r.net),0);
  const positive = rows.filter(r=>r.net>0).map(r=>({...r, share:netShare(r.net,officialNet), positiveShare:r.net/positiveTotal,
    qualifies:(r.net>=rules.minNet && r.net/positiveTotal>=rules.minPositiveShare) || (r.defect>0 && r.defect>=rules.minDefect)})).sort((a,b)=>b.net-a.net || a.id-b.id);
  const eligible = positive.filter(r=>r.qualifies);
  const selected = eligible.slice(0,5);
  const selectedNet = selected.reduce((s,r)=>s+r.net,0);
  const selectedIds = new Set(selected.map(r=>r.id));
  const other = positive.filter(r=>!selectedIds.has(r.id));
  const otherPositive = other.reduce((s,r)=>s+r.net,0);
  const namedNet = rows.reduce((s,r)=>s+r.net,0);
  const credits = rows.reduce((s,r)=>s+Math.min(0,r.net),0);
  const exceptions = rows.filter(r=>r.net<=0 && r.defect>0 && r.defect>=rules.minDefect).sort((a,b)=>b.defect-a.defect || a.id-b.id);
  return {rules, selected, selectedNet, otherPositive, otherCount:other.length, positiveTotal, officialNet, credits, unassignedNet:officialNet-namedNet,
    selectedShare:netShare(selectedNet,officialNet), positiveCoverage:positiveTotal>0?selectedNet/positiveTotal:null,
    otherNet:officialNet-selectedNet, belowCount:positive.length-eligible.length, cappedCount:Math.max(0,eligible.length-selected.length), exceptions};
}
export function groupSmallDefects<T extends {code:string;cost:number;quantity:number}>(rows:readonly T[], minimum:number) {
  const positive=rows.filter(r=>r.cost>0).sort((a,b)=>b.cost-a.cost);
  const shown=positive.filter(r=>r.cost>=minimum).slice(0,7);
  const set=new Set(shown);
  const other=positive.filter(r=>!set.has(r));
  return [...shown, ...(other.length?[{code:'Other included defects',cost:other.reduce((s,r)=>s+r.cost,0),quantity:other.reduce((s,r)=>s+r.quantity,0)}]:[])];
}
