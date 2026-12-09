/** Recharts versions can supply x/y directly or in a cartesian viewBox. */
export function labelGeometry(data:unknown,rate:boolean,text:string):{cx:number;cy:number;w:number}|null {
  if(!text||!data||typeof data!=='object')return null;
  const p=data as Record<string,unknown>;
  const box=p.viewBox && typeof p.viewBox==='object'?p.viewBox as Record<string,unknown>:p;
  const x=Number(box.x??p.x),y=Number(box.y??p.y),width=Number(box.width??p.width??0),height=Number(box.height??p.height??0);
  if(![x,y,width,height].every(Number.isFinite))return null;
  return {cx:x+width/2,cy:rate?y-14:y+Math.min(0,height)+8,w:Math.max(26,text.length*6.2+10)};
}
export function labelIndex(data:unknown):number {
  if(!data||typeof data!=='object')return -1;
  const p=data as Record<string,unknown>;
  return typeof p.index==='number'?p.index:-1;
}
