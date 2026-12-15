import { RadialPillars } from './RadialPillars';
import { radialScale, arcFraction, type RadialPillar } from './radial-pillar-model';
import type { PillarDisplay } from './advanced-model';
export function PillarChart({items,centerValue,centerLabel,format,display='radial',className,tooltips=true}:{
  items:readonly RadialPillar[];centerValue:string;centerLabel:string;format:(value:number|null)=>string;
  display?:PillarDisplay;className?:string;tooltips?:boolean;
}) {
  if(display==='radial')return <RadialPillars items={items} centerValue={centerValue} centerLabel={centerLabel} format={format} className={className} tooltips={tooltips}/>;
  const max=radialScale(items), width=224, left=28;
  return <svg viewBox="0 0 280 260" className={className} role="img" aria-label={`${centerLabel} ${centerValue}; ${items.map(item=>`${item.label} ${format(item.value)}, target ${format(item.target)}`).join('; ')}; scale 0 to ${format(max)}`}>
    <text x="140" y="35" textAnchor="middle" fill="var(--ink)" fontSize="28" fontWeight="650">{centerValue}</text>
    <text x="140" y="52" textAnchor="middle" fill="var(--ink-3)" fontSize="12">{centerLabel}</text>
    {items.map((item,i)=>{
      const y=77+i*51,f=arcFraction(item.value,max),t=arcFraction(item.target,max);
      return <g key={item.label}>
        <text x={left} y={y} fill="var(--ink-2)" fontSize="12">{item.label}</text>
        <text x={left+width} y={y} textAnchor="end" fill="var(--ink)" fontSize="12" fontWeight="600">{format(item.value)}</text>
        <rect x={left} y={y+8} width={width} height="12" rx="6" fill="var(--surface-3)"/>
        {f!==null&&f>0?<rect x={left} y={y+8} width={width*f} height="12" rx="6" fill={item.color}/>:null}
        {t!==null?<line x1={left+width*t} x2={left+width*t} y1={y+4} y2={y+24} stroke="var(--ink)" strokeWidth="1.8"/>:null}
        {tooltips?<title>{item.label}: {format(item.value)} · Target {format(item.target)}{item.reason?` · ${item.reason}`:''}</title>:null}
      </g>;
    })}
    <text x={left} y="245" fill="var(--ink-3)" fontSize="11">0%</text><text x={left+width} y="245" textAnchor="end" fill="var(--ink-3)" fontSize="11">{format(max)}</text>
  </svg>;
}
