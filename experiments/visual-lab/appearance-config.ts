import { useEffect, useState, type SetStateAction } from 'react';
import { REACT_BITS_EFFECTS } from './react-bits';

export const EFFECTS = [
  {id:'mesh',name:'Mesh Gradient',hint:'Fluid, continuous gradients',url:'https://shaders.paper.design/mesh-gradient'},
  {id:'warp',name:'Warp',hint:'Organic folded ribbons',url:'https://shaders.paper.design/warp'},
  {id:'grain',name:'Grain Gradient',hint:'Textured luminous waves',url:'https://shaders.paper.design/grain-gradient'},
  {id:'rays',name:'God Rays',hint:'Atmospheric light beams',url:'https://shaders.paper.design/god-rays'},
  ...REACT_BITS_EFFECTS,
  {id:'legacy',name:'Current Aurora',hint:'Omikora Canvas baseline',url:null},
] as const;
export type EffectId=typeof EFFECTS[number]['id'];
export type Colors=[string,string,string,string];
export const PALETTES: {name:string; colors:Colors; light:boolean}[]=[
  {name:'Frosted',colors:['#0e1720','#146d91','#35c2c4','#7294d7'],light:false},
  {name:'Obsidian',colors:['#0c1015','#333e49','#7e9ba9','#bfc8d1'],light:false},
  {name:'Aurora',colors:['#0b1e25','#0d6f71','#35c4a3','#8055b9'],light:false},
  {name:'Ultraviolet',colors:['#120e22','#343068','#7869d4','#2a94b7'],light:false},
  {name:'Porcelain',colors:['#e9edf0','#a5bacb','#b6d8d5','#c9bde1'],light:true},
];

export const BACKGROUND_STORAGE_KEY = 'omikora.visual-lab.background.v1';

export interface BackgroundAppearance {
  effect: EffectId;
  palette: number;
  colors: Colors;
  speed: number;
  intensity: number;
  grain: number;
  scale: number;
  veil: number;
  surface: number;
  showDemo: boolean;
  running: boolean;
  low: boolean;
  interaction: boolean;
}

export function defaultBackground(): BackgroundAppearance {
  return { effect:'mesh', palette:0, colors:[...PALETTES[0]!.colors],
    speed:.25, intensity:.65, grain:.12, scale:1, veil:.28, surface:.82,
    showDemo:true, running:true, low:false, interaction:false };
}

export function normalizeBackground(value: unknown): BackgroundAppearance {
  const d=defaultBackground();
  if (!value || typeof value !== 'object') return d;
  const r=value as Record<string, unknown>;
  const num=(key:string, fallback:number, min:number, max:number)=>{
    const v=r[key];
    return typeof v==='number' && Number.isFinite(v) ? Math.min(max,Math.max(min,v)) : fallback;
  };
  const bool=(key:string, fallback:boolean)=>typeof r[key]==='boolean' ? r[key] as boolean : fallback;
  const p=r.palette;
  const palette=typeof p==='number' && Number.isInteger(p) && p>=0 && p<PALETTES.length ? p : d.palette;
  const c=r.colors;
  const colors:Colors=Array.isArray(c) && c.length===4 && c.every(v=>typeof v==='string' && /^#[0-9a-f]{6}$/i.test(v))
    ? [c[0],c[1],c[2],c[3]] : [...PALETTES[palette]!.colors];
  const effect=EFFECTS.find(e=>e.id===r.effect)?.id ?? d.effect;
  return {effect,palette,colors,
    speed:num('speed',d.speed,0,1), intensity:num('intensity',d.intensity,0,1),
    grain:num('grain',d.grain,0,.6), scale:num('scale',d.scale,.5,2),
    veil:num('veil',d.veil,0,.9), surface:num('surface',d.surface,.55,1),
    showDemo:bool('showDemo',d.showDemo), running:bool('running',d.running),
    low:bool('low',d.low), interaction:bool('interaction',d.interaction)};
}

export function readBackground(): BackgroundAppearance {
  try { return normalizeBackground(JSON.parse(localStorage.getItem(BACKGROUND_STORAGE_KEY) ?? 'null')); }
  catch { return defaultBackground(); }
}

export function useBackgroundAppearance() {
  const [settings,setSettings]=useState<BackgroundAppearance>(readBackground);
  useEffect(()=>{
    try { localStorage.setItem(BACKGROUND_STORAGE_KEY,JSON.stringify(settings)); }
    catch { /* Browser storage may be disabled. Keep in-memory controls working. */ }
  },[settings]);
  function update<K extends keyof BackgroundAppearance>(key:K,value:SetStateAction<BackgroundAppearance[K]>) {
    setSettings(old=>({...old,[key]:typeof value==='function'
      ? (value as (previous:BackgroundAppearance[K])=>BackgroundAppearance[K])(old[key]) : value}));
  }
  return {settings,update};
}
