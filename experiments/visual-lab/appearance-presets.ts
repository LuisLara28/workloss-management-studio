import { BACKGROUND_STORAGE_KEY, normalizeBackground, type BackgroundAppearance } from './appearance-config';

const PREFIX='omikora.visual-lab.preference.v1.';
const SURFACE_KEY='omikora.visual-lab.surfaces.v1';
const LIBRARY_KEY='omikora.visual-lab.presets.v1';
const LIMIT=30;
const FINISHES=['original','solid','glass','frosted','neumorphic','metallic'] as const;
const SPEC={
 'components.follow':[true,false], 'components.palette':[0,1,2,3,4],
 'components.skin':['omikora','library'], 'components.layout':['bento','table'],
 'components.surface':['solid','translucent'], 'components.radius':['large','medium','small'],
 'components.scaling':['100%','90%','110%'], 'components.motion':[true,false], 'components.shader':[false,true],
 'charts.follow':[true,false], 'charts.palette':[0,1,2,3,4], 'charts.layout':['bento','compare'], 'charts.motion':[true,false],
} as const;
type Primitive=string|number|boolean;
type Surface={finish:typeof FINISHES[number];strength:number;blur:number};
type Snapshot={background:BackgroundAppearance;surface:Surface;preferences:Record<string,Primitive>};
export type AppearancePreset={format:'omikora-appearance';version:1;name:string;settings:Snapshot};
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
function read(key:string):unknown {const raw=localStorage.getItem(key);try{return raw===null?null:JSON.parse(raw);}catch{return null;}}
function normalizeSurface(value:unknown):Surface{
 const v=record(value);
 const num=(x:unknown,fallback:number,max:number)=>typeof x==='number'&&Number.isFinite(x)?Math.min(max,Math.max(0,x)):fallback;
 return {finish:FINISHES.find(f=>f===v.finish)??'original',strength:num(v.strength,60,100),blur:num(v.blur,12,24)};
}
function normalizePreferences(value:unknown):Record<string,Primitive>{
 const v=record(value),result:Record<string,Primitive>={};
 for(const [key,choices] of Object.entries(SPEC)) result[key]=(choices as readonly Primitive[]).find(x=>x===v[key])??choices[0];
 return result;
}
function normalizeSnapshot(value:unknown):Snapshot{
 const v=record(value);
 return {background:normalizeBackground(v.background),surface:normalizeSurface(v.surface),preferences:normalizePreferences(v.preferences)};
}
export function validatePreset(value:unknown):AppearancePreset{
 const v=record(value),s=record(v.settings);
 if(v.format!=='omikora-appearance'||v.version!==1||typeof v.name!=='string'||!v.name.trim()||v.name.trim().length>64)throw new Error('Invalid Omikora preset or unsupported version.');
 if(!Object.keys(record(s.background)).length||!Object.keys(record(s.surface)).length||!Object.keys(record(s.preferences)).length)throw new Error('Preset settings are incomplete.');
 return {format:'omikora-appearance',version:1,name:v.name.trim(),settings:normalizeSnapshot(s)};
}
export function capturePreset(name:string):AppearancePreset{
 const preferences:Record<string,unknown>={};
 for(const key of Object.keys(SPEC)) preferences[key]=read(PREFIX+key);
 return validatePreset({format:'omikora-appearance',version:1,name,settings:normalizeSnapshot({background:read(BACKGROUND_STORAGE_KEY),surface:read(SURFACE_KEY),preferences})});
}
export function readPresets():AppearancePreset[]{
 const raw=read(LIBRARY_KEY);if(!Array.isArray(raw))return [];
 const result:AppearancePreset[]=[];
 for(const v of raw.slice(0,LIMIT)){try{const p=validatePreset(v);if(!result.some(x=>x.name.toLowerCase()===p.name.toLowerCase()))result.push(p);}catch{/* skip damaged entry */}}
 return result;
}
export function addPreset(value:AppearancePreset):AppearancePreset[]{
 const preset=validatePreset(value),all=readPresets();
 if(all.some(x=>x.name.toLowerCase()===preset.name.toLowerCase()))throw new Error('A preset with this name already exists. Use a different name or delete the existing preset.');
 if(all.length>=LIMIT)throw new Error('Preset library is full (30). Delete a preset first.');
 const next=[...all,preset];localStorage.setItem(LIBRARY_KEY,JSON.stringify(next));return next;
}
export function removePreset(name:string):AppearancePreset[]{const next=readPresets().filter(p=>p.name!==name);localStorage.setItem(LIBRARY_KEY,JSON.stringify(next));return next;}
export function applyPreset(value:AppearancePreset):void{
 const {settings:s}=validatePreset(value);
 const entries:[string,string][]=[[BACKGROUND_STORAGE_KEY,JSON.stringify(s.background)],[SURFACE_KEY,JSON.stringify(s.surface)],...Object.entries(s.preferences).map(([k,v]):[string,string]=>[PREFIX+k,JSON.stringify(v)])];
 const previous=entries.map(([k])=>[k,localStorage.getItem(k)] as const);
 const touched:string[]=[];
 try{for(const [key,v] of entries){localStorage.setItem(key,v);touched.push(key);}}
 catch(error){for(const [key,v] of previous){if(!touched.includes(key))continue;try{if(v===null)localStorage.removeItem(key);else localStorage.setItem(key,v);}catch{/* storage unavailable */}}throw error;}
}
