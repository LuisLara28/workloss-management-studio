import { useEffect, useState } from 'react';
import { readBackground, PALETTES, type BackgroundAppearance } from './appearance-config';

// Visual preferences only. Never persist sample actions, filters or production data.
export function useLabPreference<T extends string | number | boolean>(key:string, fallback:T, allowed:readonly T[]) {
  const storageKey='omikora.visual-lab.preference.v1.'+key;
  const [value,setValue]=useState<T>(()=>{
    try { const raw:unknown=JSON.parse(localStorage.getItem(storageKey)??'null');
      return allowed.includes(raw as T)?raw as T:fallback; }
    catch { return fallback; }
  });
  useEffect(()=>{try{localStorage.setItem(storageKey,JSON.stringify(value));}catch{/* storage unavailable */}},[storageKey,value]);
  return [value,setValue] as const;
}

// Read-only link: Background Lab owns the shared palette. Navigation reloads the
// page; storage events also refresh the palette in a separate open tab.
export function useLinkedBackground(){
  const [background,setBackground]=useState(readBackground);
  useEffect(()=>{const refresh=()=>setBackground(readBackground());
    window.addEventListener('storage',refresh);window.addEventListener('pageshow',refresh);
    return()=>{window.removeEventListener('storage',refresh);window.removeEventListener('pageshow',refresh);};
  },[]);
  return background;
}
export const sharedPaletteName=(b:BackgroundAppearance)=>PALETTES[b.palette]!.name;
export const hasCustomColors=(b:BackgroundAppearance)=>b.colors.some((c,i)=>c.toLowerCase()!==PALETTES[b.palette]!.colors[i]!.toLowerCase());
function luminance(hex:string){
  const v=[1,3,5].map(i=>{const c=parseInt(hex.slice(i,i+2),16)/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;});
  return .2126*v[0]!+.7152*v[1]!+.0722*v[2]!;
}
function contrast(a:string,b:string){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
export function readableBase(candidate:string,ink:string,fallback:string){return contrast(candidate,ink)>=4.5?candidate:fallback;}
export function readableSeries(candidate:string,surface:string,fallback:string){return contrast(candidate,surface)>=3?candidate:fallback;}
