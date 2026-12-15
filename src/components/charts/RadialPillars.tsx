import { arcFraction, radialScale, type RadialPillar } from './radial-pillar-model';
/** Presentation only. Rings are independent ratios, not a composition summing to 100%. */
export function RadialPillars({ items, centerValue, centerLabel, format, className, tooltips = true }: {
  items: readonly RadialPillar[];
  centerValue: string;
  centerLabel: string;
  format: (value: number | null) => string;
  className?: string;
  tooltips?: boolean;
}) {
  const max = radialScale(items);
  const cx=140, cy=140, start=135, sweep=270;
  const summary = items.map(i => `${i.label}: ${format(i.value)}${i.target===null?'':`, target ${format(i.target)}`}`).join('; ');
  return <svg viewBox="0 0 280 260" className={className} role="img" aria-label={`${centerLabel} ${centerValue}; ${summary}; common scale 0 to ${format(max)}`}>
    {items.map((item,index)=>{
      const r=116-index*22, f=arcFraction(item.value,max), t=arcFraction(item.target,max);
      const angle=(start+sweep*(t??0))*Math.PI/180;
      const x1=cx+(r-10)*Math.cos(angle),y1=cy+(r-10)*Math.sin(angle);
      const x2=cx+(r+10)*Math.cos(angle),y2=cy+(r+10)*Math.sin(angle);
      return <g key={item.label}>
        <g transform={`rotate(${start} ${cx} ${cy})`}>
          <circle cx={cx} cy={cy} r={r} pathLength="100" fill="none" stroke="var(--surface-3)" strokeWidth="12" strokeDasharray="75 25" strokeLinecap="round"/>
          {f!==null && f>0?<circle cx={cx} cy={cy} r={r} pathLength="100" fill="none" stroke={item.color} strokeWidth="12" strokeDasharray={`${75*f} 100`} strokeLinecap="round"/>:null}
        </g>
        {t!==null?<line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--ink)" strokeWidth="1.8" strokeLinecap="round"/>:null}
        {tooltips?<title>{item.label}: {format(item.value)}{item.reason?` · ${item.reason}`:''}{item.target!==null?` · Target ${format(item.target)}`:''}</title>:null}
      </g>;
    })}
    <text x={cx} y={cy-6} textAnchor="middle" fill="var(--ink)" fontSize={centerValue.length>9?18:30} fontWeight="650" letterSpacing="-1">{centerValue}</text>
    <text x={cx} y={cy+15} textAnchor="middle" fill="var(--ink-2)" fontSize="12" fontWeight="550">{centerLabel}</text>
    <text x={cx} y="245" textAnchor="middle" fill="var(--ink-3)" fontSize="11">0–{format(max)} · independent scale</text>
  </svg>;
}
