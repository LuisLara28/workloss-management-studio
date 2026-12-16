import { arcFraction, radialScale, type RadialPillar } from './radial-pillar-model';

export function executiveGaugeModel(items:readonly RadialPillar[],size:number){
  const max=radialScale(items),width=Math.max(5,size*.048);
  return {max,width,rings:items.map((item,i)=>{
    const radius=size*.5*(.88-i*.225);
    const fraction=arcFraction(item.value,max),targetFraction=arcFraction(item.target,max);
    const angle=(135+270*(targetFraction??0))*Math.PI/180;
    const inner=radius-width-2,outer=radius+2;
    const target=targetFraction===null?null:{
      x1:size/2+inner*Math.cos(angle),y1:size/2+inner*Math.sin(angle),
      x2:size/2+outer*Math.cos(angle),y2:size/2+outer*Math.sin(angle)
    };
    return {...item,radius,value:fraction===null?null:item.value,targetMark:target};
  })};
}

export function executiveTrendData(dates:readonly string[],values:readonly (number|null)[],targets:readonly (number|null)[]){
  const valid=(v:number|null|undefined)=>typeof v==='number'&&Number.isFinite(v)?v:null;
  return {dates:[...dates],values:dates.map((_,i)=>valid(values[i])),targets:dates.map((_,i)=>valid(targets[i]))};
}
