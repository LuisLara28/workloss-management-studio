import { useEffect,useState,type CSSProperties } from 'react';

export const FINISHES=['original','solid','glass','frosted','neumorphic','metallic'] as const;
type Finish=typeof FINISHES[number];
export type SurfaceAppearance={finish:Finish;strength:number;blur:number};
const KEY='omikora.visual-lab.surfaces.v1';
const defaults:SurfaceAppearance={finish:'original',strength:60,blur:12};
function normalize(value:unknown):SurfaceAppearance {
  const v=value&&typeof value==='object'?value as Record<string,unknown>:{};
  const number=(x:unknown,fallback:number,max:number)=>typeof x==='number'&&Number.isFinite(x)?Math.max(0,Math.min(max,x)):fallback;
  return {finish:FINISHES.includes(v.finish as Finish)?v.finish as Finish:defaults.finish,strength:number(v.strength,defaults.strength,100),blur:number(v.blur,defaults.blur,24)};
}
function read():SurfaceAppearance {try{return normalize(JSON.parse(localStorage.getItem(KEY)??'null'));}catch{return {...defaults};}}
export function useSurfaceAppearance(){
  const [settings,setSettings]=useState(read);
  useEffect(()=>{const refresh=(e:StorageEvent)=>{if(e.key===KEY||e.key===null)setSettings(read());};const show=()=>setSettings(read());window.addEventListener('storage',refresh);window.addEventListener('pageshow',show);return()=>{window.removeEventListener('storage',refresh);window.removeEventListener('pageshow',show);};},[]);
  const update=(patch:Partial<SurfaceAppearance>)=>{const next=normalize({...settings,...patch});setSettings(next);try{localStorage.setItem(KEY,JSON.stringify(next));}catch{/* Keep local controls working if storage unavailable. */}};
  return {settings,update};
}
export function surfaceStyle(s:SurfaceAppearance):CSSProperties {
  return {'--finish-strength':s.strength/100,'--finish-highlight':`${s.strength*.20}%`,'--finish-edge':`${8+s.strength*.22}%`,'--finish-shadow':s.strength*.0035,'--finish-blur':`${s.blur}px`,'--finish-translucency':`${92-s.strength*.28}%`} as CSSProperties;
}
const LABELS:Record<Finish,string>={original:'Original',solid:'Solid',glass:'Glass',frosted:'Frosted',neumorphic:'Soft relief',metallic:'Metallic'};
export function SurfaceControls({settings,update}:{settings:SurfaceAppearance;update:(patch:Partial<SurfaceAppearance>)=>void}){
  return <fieldset className="surface-controls"><legend>Shared card finish</legend><label>Material<select value={settings.finish} onChange={e=>update({finish:e.target.value as Finish})}>{FINISHES.map(f=><option key={f} value={f}>{LABELS[f]}</option>)}</select></label>{settings.finish!=='original'&&<label>Finish intensity <output>{settings.strength}%</output><input type="range" min={0} max={100} step={5} value={settings.strength} onChange={e=>update({strength:Number(e.target.value)})}/></label>}{(settings.finish==='glass'||settings.finish==='frosted')&&<label>Backdrop blur <output>{settings.blur}px</output><input type="range" min={0} max={24} step={1} value={settings.blur} onChange={e=>update({blur:Number(e.target.value)})}/></label>}<small>Shared across labs. Original restores each lab's own finish.</small></fieldset>;
}
