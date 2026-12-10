import { z } from 'zod';

export const MATERIALS = ['theme','flat','glass','frosted-glass','smoked-glass','liquid-glass','neumorphism','hybrid','soft-matte','brushed-metal'] as const;
export const MATERIAL_OVERRIDES = ['inherit', ...MATERIALS] as const;
export const MaterialSchema = z.object({
  material: z.enum(MATERIALS).default('theme'),
  materialCards: z.enum(MATERIAL_OVERRIDES).default('inherit'),
  materialKpis: z.enum(MATERIAL_OVERRIDES).default('inherit'),
  materialControls: z.enum(MATERIAL_OVERRIDES).default('inherit'),
  materialOpacity: z.number().min(50).max(100).default(82),
  materialBlur: z.number().min(0).max(24).default(12),
  materialDepth: z.number().min(0).max(20).default(8),
  materialSaturation: z.number().min(70).max(180).default(125),
  materialReflection: z.number().min(0).max(100).default(35),
  materialBorder: z.number().min(0).max(100).default(40),
  materialTint: z.number().min(0).max(20).default(5),
  materialAngle: z.number().min(0).max(360).default(135),
  materialRelief: z.enum(['raised','inset']).default('raised'),
});
export type MaterialSettings = z.infer<typeof MaterialSchema>;
export const DEFAULT_MATERIAL = MaterialSchema.parse({});
export const MATERIAL_LABELS: Record<MaterialSettings['material'],string> = {
  theme:'Follow theme', flat:'Flat editorial', glass:'Glassmorphism', 'frosted-glass':'Frosted glass', 'smoked-glass':'Smoked glass',
  'liquid-glass':'Liquid glass', neumorphism:'Neumorphism', hybrid:'Hybrid', 'soft-matte':'Soft matte', 'brushed-metal':'Brushed metal',
};
export const MATERIAL_PRESETS: {name:string; settings:Partial<MaterialSettings>}[] = [
  {name:'Midnight Glass',settings:{material:'smoked-glass',materialOpacity:78,materialBlur:16,materialReflection:24,materialTint:7}},
  {name:'Industrial Frost',settings:{material:'frosted-glass',materialOpacity:90,materialBlur:22,materialReflection:30,materialTint:3}},
  {name:'Liquid Aurora',settings:{material:'liquid-glass',materialOpacity:72,materialBlur:18,materialReflection:72,materialSaturation:150,materialTint:9}},
  {name:'Soft Relief',settings:{material:'neumorphism',materialDepth:10,materialTint:0,materialAngle:135}},
  {name:'Industrial Hybrid',settings:{material:'hybrid',materialKpis:'liquid-glass',materialControls:'neumorphism',materialDepth:7,materialOpacity:85,materialReflection:35}},
  {name:'Editorial Matte',settings:{material:'soft-matte',materialDepth:3,materialReflection:0,materialTint:0}},
];
export function effectiveMaterials(a:MaterialSettings) {
  const resolve=(v:MaterialSettings['materialCards'],scope:'cards'|'kpis'|'controls')=>{
    const m=v==='inherit'?a.material:v;
    return m==='hybrid'?(scope==='controls'?'neumorphism':'glass'):m;
  };
  // Before 2.0 only hybrid/neumorphism styled controls. Preserve primary and danger buttons.
  const control=a.materialControls==='inherit'&&a.material!=='hybrid'&&a.material!=='neumorphism'?'theme':a.materialControls;
  return {cards:resolve(a.materialCards,'cards'),kpis:resolve(a.materialKpis,'kpis'),controls:resolve(control,'controls')};
}
export function materialVariables(a:MaterialSettings):Record<string,string>{
  const angle=(a.materialAngle-90)*Math.PI/180;
  return {
    '--material-opacity': a.materialOpacity+'%', '--material-blur':a.materialBlur+'px',
    '--material-depth':a.materialDepth+'px','--material-saturation':a.materialSaturation+'%',
    '--material-reflection':a.materialReflection+'%', '--material-border':a.materialBorder+'%',
    '--material-tint':a.materialTint+'%', '--material-angle':a.materialAngle+'deg',
    '--material-x':(Math.cos(angle)*a.materialDepth).toFixed(2)+'px',
    '--material-y':(Math.sin(angle)*a.materialDepth).toFixed(2)+'px',
  };
}
