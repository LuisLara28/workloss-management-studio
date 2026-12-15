/** Advanced chart preferences are presentation-only and do not enter reports or database queries. */
export const PILLAR_DISPLAYS = ['radial', 'bullet'] as const;
export const MIX_DISPLAYS = ['radial', 'donut', 'bars'] as const;
export type PillarDisplay = typeof PILLAR_DISPLAYS[number];
export type MixDisplay = typeof MIX_DISPLAYS[number];
export interface MixDatum { key:string; label:string; value:number; color:string; detail?:string }
/** Positive amounts only; cumulative offsets preserve the complete denominator and input order. */
export function compositionSegments(items: readonly MixDatum[]) {
  const valid=items.filter(item=>Number.isFinite(item.value)&&item.value>0);
  const total=valid.reduce((s,item)=>s+item.value,0);
  let offset=0;
  const segments=valid.map(item=>{
    const share=item.value/total;
    const segment={...item,share,offset};
    offset+=share;
    return segment;
  });
  return {total,segments};
}
