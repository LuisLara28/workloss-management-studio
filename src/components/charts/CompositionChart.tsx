import { compositionSegments, type MixDatum, type MixDisplay } from './advanced-model';
export function CompositionChart({items,display='radial',centerValue,centerLabel,format,className,tooltips=true}:{
  items:readonly MixDatum[];display?:MixDisplay;centerValue:string;centerLabel:string;
  format:(share:number)=>string;className?:string;tooltips?:boolean;
}) {
  const {segments}=compositionSegments(items);
  const title=(s:typeof segments[number])=>`${s.label}: ${format(s.share)}${s.detail?` · ${s.detail}`:''}`;
  const center=display==='bars'?{x:100,y:23}:{x:100,y:86};
  return <svg viewBox="0 0 200 180" className={className} role="img" aria-label={`${centerLabel} ${centerValue}; ${segments.map(title).join('; ')}`}>
    {display==='donut'?<>
      <circle cx="100" cy="90" r="70" stroke="var(--surface-3)" strokeWidth="21" fill="none"/>
      {segments.map(s=><circle key={s.key} cx="100" cy="90" r="70" pathLength="100" transform="rotate(-90 100 90)" stroke={s.color} strokeWidth="21" fill="none" strokeDasharray={`${100*s.share} ${100-100*s.share}`} strokeDashoffset={-100*s.offset}>{tooltips?<title>{title(s)}</title>:null}</circle>)}
    </>:display==='bars'?segments.map((s,i)=>{
      const rowHeight=120/Math.max(segments.length,1), y=46+i*rowHeight;
      return <g key={s.key}>
        <rect x="13" y={y} width="138" height={Math.min(15,rowHeight-4)} rx="3" fill="var(--surface-3)"/>
        <rect x="13" y={y} width={138*s.share} height={Math.min(15,rowHeight-4)} rx="3" fill={s.color}/>
        <text x="190" y={y+11} textAnchor="end" fill="var(--ink)" fontSize="11">{format(s.share)}</text>
        {tooltips?<title>{title(s)}</title>:null}
      </g>;
    }):segments.map((s,i)=>{
      const step=60/Math.max(segments.length,4),r=80-i*step,w=Math.min(10,step-2);
      return <g key={s.key} transform="rotate(135 100 91)"><circle cx="100" cy="91" r={r} pathLength="100" stroke="var(--surface-3)" strokeWidth={w} fill="none" strokeDasharray="75 25" strokeLinecap="round"/><circle cx="100" cy="91" r={r} pathLength="100" stroke={s.color} strokeWidth={w} fill="none" strokeDasharray={`${75*s.share} 100`} strokeLinecap="round">{tooltips?<title>{title(s)}</title>:null}</circle></g>;
    })}
    <text x={center.x} y={center.y} textAnchor="middle" fill="var(--ink)" fontSize="15" fontWeight="650">{centerValue}</text>
    <text x={center.x} y={center.y+14} textAnchor="middle" fill="var(--ink-3)" fontSize="9">{centerLabel}</text>
  </svg>;
}
