import { useId } from 'react';

/**
 * An original vector schematic, not a CAD model or a verified physical layout. Its metal and glow colours are
 * derived from the palette of the current style (.wms-machine-art in index.css).
 */
export function MachineArt({kind,active}:{kind:'flame'|'bake'|'other';active:boolean}) {
  const id=useId();
  const metal=`${id}-metal`,top=`${id}-top`,glow=`${id}-glow`;
  return <svg viewBox="0 0 240 142" className="wms-machine-art h-auto w-full" aria-hidden="true">
    <defs>
      <linearGradient id={metal} x1="0" y1="0" x2="1" y2="1"><stop stopColor="var(--ma-metal-hi)"/><stop offset="1" stopColor="var(--ma-metal-lo)"/></linearGradient>
      <linearGradient id={top} x1="0" y1="0" x2="0" y2="1"><stop stopColor="var(--ma-top-hi)"/><stop offset="1" stopColor="var(--ma-top-lo)"/></linearGradient>
      <radialGradient id={glow}><stop stopColor="currentColor" stopOpacity=".28"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></radialGradient>
    </defs>
    <ellipse cx="120" cy="97" rx="112" ry="42" fill={`url(#${glow})`} opacity={active?1:.4}/>
    <path d="M10 89 118 30 230 87 122 141Z" fill="var(--ma-floor)" fillOpacity=".42" stroke="currentColor" strokeOpacity={active ? .65 : .24}/>
    {Array.from({length:8},(_,i)=><g key={i} stroke="currentColor" strokeOpacity=".13"><path d={`M${10+i*15.4} ${89-i*8.4} ${122+i*15.4} ${141-i*7.7}`}/><path d={`M${10+i*16} ${89+i*7.4} ${118+i*16} ${30+i*8.1}`}/></g>)}
    <path d="m34 91 90 43 81-45-90-44z" fill="var(--ma-shadow)" fillOpacity=".6"/>
    {kind==='flame'?<>
      <path d="M31 69 113 24 205 69 122 114Z" fill={`url(#${top})`} stroke="var(--ma-edge-hi)"/>
      <path d="M31 69 122 114 122 130 31 85Z" fill={`url(#${metal})`} stroke="var(--ma-edge)"/>
      <path d="M122 114 205 69 205 85 122 130Z" fill="var(--ma-side)" stroke="var(--ma-edge)"/>
      {[0,1,2,3,4].map(i=><g key={i} transform={`translate(${i*16} ${i*8})`}><path d="M46 63 102 32" stroke="var(--ma-side)" strokeWidth="12" strokeLinecap="round"/><path d="M46 61 102 30" stroke="var(--ma-roller)" strokeWidth="8" strokeLinecap="round"/><circle cx="46" cy="61" r="4.5" fill="var(--ma-edge)"/></g>)}
      <path d="m87 52 36-20 45 22-36 21z" fill="var(--ma-top-lo)" stroke="var(--ma-edge-hi)"/>
      <path d="m87 52 45 23v30L87 82z" fill="var(--ma-side-2)" stroke="var(--ma-edge)"/>
      <path d="m132 75 36-21v30l-36 21z" fill="var(--ma-side)" stroke="var(--ma-edge)"/>
      <path d="m137 79 25-14v10l-25 14z" fill="var(--ma-glow)" fillOpacity=".87"/>
    </>:kind==='bake'?<>
      <path d="M43 49 122 8 202 48 122 91Z" fill={`url(#${top})`} stroke="var(--ma-edge-hi)"/>
      <path d="M43 49 122 91v42L43 91Z" fill={`url(#${metal})`} stroke="var(--ma-edge)"/>
      <path d="M122 91 202 48v42l-80 43Z" fill="var(--ma-side)" stroke="var(--ma-edge)"/>
      {[0,1,2].map(i=><path key={i} d={`m${130+i*23} ${94-i*12} 17-9v20l-17 9z`} fill="var(--ma-glow)" stroke="var(--ma-glow-edge)"/>)}
      <path d="m51 59 63 34v27L51 86z" fill="var(--ma-side)" stroke="var(--ma-edge)"/><path d="m57 67 51 27v12L57 79z" fill="var(--ma-glow)" fillOpacity=".7"/>
    </>:<>
      <path d="m55 52 70-38 68 37-70 40z" fill={`url(#${top})`} stroke="var(--ma-edge-hi)"/>
      <path d="m55 52 68 39v40L55 94z" fill={`url(#${metal})`} stroke="var(--ma-edge)"/>
      <path d="m123 91 70-40v40l-70 40z" fill="var(--ma-side)" stroke="var(--ma-edge)"/>
      <path d="m65 63 48 26v13L65 76z" fill="var(--ma-side)" stroke="var(--ma-edge)"/>
      <path d="m133 97 50-29v9l-50 29z" fill="var(--ma-glow)" fillOpacity=".6"/>
    </>}
    <path d="m124 131 82-45" stroke="currentColor" strokeWidth={active?3:1.4} strokeLinecap="round" opacity=".9"/>
  </svg>;
}
