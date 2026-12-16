import type { ReactNode } from 'react';
import './appearance-studio.css';
import { PresetStudio } from './preset-studio';

export type StudioView='background'|'components'|'charts';
const sections=[
 {id:'background',href:'?',number:'01',name:'Backgrounds',detail:'Effects & shared palette'},
 {id:'components',href:'?view=components',number:'02',name:'Components',detail:'Surfaces & layout'},
 {id:'charts',href:'?view=charts',number:'03',name:'Charts',detail:'Data visualization'},
] as const;
export function AppearanceStudio({view,children}:{view:StudioView;children:ReactNode}){
 const current=sections.find(s=>s.id===view)!;
 return <div className="as-shell">
  <header className="as-header"><div className="as-brand"><span className="enso" aria-hidden="true"/><div><strong>OMIKORA</strong><small>Appearance Studio</small></div></div><div className="as-header-meta"><span>DESIGN WORKSPACE</span><span className="as-tag">Experimental</span></div></header>
  <div className="as-body">
   <aside className="as-sidebar"><div className="as-sidebar-label">CUSTOMIZE</div><nav aria-label="Appearance sections">{sections.map(s=><a key={s.id} href={s.href} aria-current={s.id===view?'page':undefined} className={s.id===view?'as-active':''}><span className="as-number">{s.number}</span><span><strong>{s.name}</strong><small>{s.detail}</small></span></a>)}</nav><div className="as-sidebar-note"><strong>One visual system</strong><p>Shared palette and card finish. Independent palettes remain available.</p><span>Sample data only</span></div></aside>
   <div className="as-content"><div className="as-crumb"><span>Appearance Studio</span><span aria-hidden="true">/</span><strong>{current.name}</strong></div><PresetStudio/>{children}</div>
  </div>
 </div>;
}
