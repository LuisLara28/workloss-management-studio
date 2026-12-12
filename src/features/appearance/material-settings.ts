import { z } from 'zod';

export const MATERIALS = ['theme','flat','glass','frosted-glass','smoked-glass','liquid-glass','neumorphism','hybrid','soft-matte','brushed-metal'] as const;
export const MATERIAL_OVERRIDES = ['inherit', ...MATERIALS] as const;
export const MaterialSchema = z.object({
  material: z.enum(MATERIALS).default('theme'),
  materialCards: z.enum(MATERIAL_OVERRIDES).default('inherit'),
  materialKpis: z.enum(MATERIAL_OVERRIDES).default('inherit'),
  materialControls: z.enum(MATERIAL_OVERRIDES).default('inherit'),
  // Component overrides added in 1.13.0. They start at 'theme' (the theme's own look) so nothing changes until chosen.
  materialNav: z.enum(MATERIAL_OVERRIDES).default('theme'),
  materialHeader: z.enum(MATERIAL_OVERRIDES).default('theme'),
  materialInputs: z.enum(MATERIAL_OVERRIDES).default('theme'),
  materialFilters: z.enum(MATERIAL_OVERRIDES).default('theme'),
  materialDialogs: z.enum(MATERIAL_OVERRIDES).default('theme'),
  materialTooltips: z.enum(MATERIAL_OVERRIDES).default('theme'),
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
/** Component surfaces with their own material (1.13.0), the setting that holds each and its label. */
export const COMPONENT_SCOPES = ['nav','header','inputs','filters','dialogs','tooltips'] as const;
export type ComponentScope = (typeof COMPONENT_SCOPES)[number];
export const COMPONENT_KEYS = {nav:'materialNav',header:'materialHeader',inputs:'materialInputs',filters:'materialFilters',dialogs:'materialDialogs',tooltips:'materialTooltips'} as const satisfies Record<ComponentScope, keyof MaterialSettings>;
export const COMPONENT_LABELS: Record<ComponentScope,string> = {nav:'Navigation',header:'Header bar',inputs:'Input fields',filters:'Filter panels',dialogs:'Dialogs and sheets',tooltips:'Chart tooltips'};
type Resolved = Exclude<MaterialSettings['material'],'hybrid'>;
/** Material each surface ends up with. Hybrid means glass surfaces with neumorphic controls and inputs. */
export function effectiveMaterials(a:MaterialSettings): Record<'cards'|'kpis'|'controls'|ComponentScope, Resolved> {
  const resolve=(v:MaterialSettings['materialCards'],relief:boolean):Resolved=>{
    const m=v==='inherit'?a.material:v;
    return m==='hybrid'?(relief?'neumorphism':'glass'):m;
  };
  // Before 2.0 only hybrid/neumorphism styled controls. Preserve primary and danger buttons.
  const control=a.materialControls==='inherit'&&a.material!=='hybrid'&&a.material!=='neumorphism'?'theme':a.materialControls;
  return {cards:resolve(a.materialCards,false),kpis:resolve(a.materialKpis,false),controls:resolve(control,true),
    nav:resolve(a.materialNav,false),header:resolve(a.materialHeader,false),inputs:resolve(a.materialInputs,true),
    filters:resolve(a.materialFilters,false),dialogs:resolve(a.materialDialogs,false),tooltips:resolve(a.materialTooltips,false)};
}

/** Only the material fields of a larger settings object (presets and per-theme profiles store these). */
export const MATERIAL_KEYS = Object.keys(MaterialSchema.shape) as (keyof MaterialSettings)[];
export function pickMaterial(a: MaterialSettings): MaterialSettings {
  return MaterialSchema.parse(Object.fromEntries(MATERIAL_KEYS.map((k) => [k, a[k]])));
}

// User presets ---------------------------------------------------------------------------------------

export const MAX_PRESETS = 40;
export const MaterialPresetSchema = z.object({
  id: z.string().min(1).max(48),
  name: z.string().trim().min(1).max(60),
  settings: MaterialSchema,
});
export type MaterialPreset = z.infer<typeof MaterialPresetSchema>;
/** Built-in presets as full settings; they can be applied or duplicated, not renamed or deleted. */
export const BUILTIN_PRESETS: MaterialPreset[] = MATERIAL_PRESETS.map((p) => ({ id: `builtin:${p.name.toLowerCase().replace(/\W+/g, '-')}`, name: p.name, settings: MaterialSchema.parse(p.settings) }));
export const isBuiltin = (id: string) => id.startsWith('builtin:');

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** A name not used by the user's presets or the built-ins: "Name", then "Name 2", "Name 3"… */
export function uniquePresetName(list: MaterialPreset[], base: string, ignoreId?: string): string {
  const taken = (n: string) => [...list, ...BUILTIN_PRESETS].some((p) => p.id !== ignoreId && sameName(p.name, n));
  const root = base.trim().slice(0, 54) || 'Preset';
  if (!taken(root)) return root;
  for (let i = 2; ; i++) if (!taken(`${root} ${i}`)) return `${root} ${i}`;
}
export type PresetResult = { ok: true; list: MaterialPreset[]; id: string } | { ok: false; error: string };
const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
/** Saves the current settings. A user preset with the same name is updated in place; a built-in name is refused. */
export function savePreset(list: MaterialPreset[], name: string, settings: MaterialSettings, id: string = newId()): PresetResult {
  const n = name.trim();
  if (!n) return { ok: false, error: 'Enter a name for the preset.' };
  if (n.length > 60) return { ok: false, error: 'Use at most 60 characters.' };
  if (BUILTIN_PRESETS.some((p) => sameName(p.name, n))) return { ok: false, error: `"${n}" is a built-in preset. Choose another name.` };
  const existing = list.find((p) => sameName(p.name, n));
  if (existing) return { ok: true, id: existing.id, list: list.map((p) => (p.id === existing.id ? { ...p, settings: pickMaterial(settings) } : p)) };
  if (list.length >= MAX_PRESETS) return { ok: false, error: `You can keep up to ${MAX_PRESETS} presets. Delete one first.` };
  return { ok: true, id, list: [...list, { id, name: n, settings: pickMaterial(settings) }] };
}
export function renamePreset(list: MaterialPreset[], id: string, name: string): PresetResult {
  const n = name.trim();
  if (!n) return { ok: false, error: 'Enter a name for the preset.' };
  if (n.length > 60) return { ok: false, error: 'Use at most 60 characters.' };
  if (!list.some((p) => p.id === id)) return { ok: false, error: 'Preset not found.' };
  if ([...list, ...BUILTIN_PRESETS].some((p) => p.id !== id && sameName(p.name, n))) return { ok: false, error: `A preset named "${n}" already exists.` };
  return { ok: true, id, list: list.map((p) => (p.id === id ? { ...p, name: n } : p)) };
}
export function deletePreset(list: MaterialPreset[], id: string): MaterialPreset[] {
  return list.filter((p) => p.id !== id);
}
/** Copies a user or built-in preset into the user's list as "Name copy". */
export function duplicatePreset(list: MaterialPreset[], source: MaterialPreset, id: string = newId()): PresetResult {
  if (list.length >= MAX_PRESETS) return { ok: false, error: `You can keep up to ${MAX_PRESETS} presets. Delete one first.` };
  const name = uniquePresetName(list, `${source.name} copy`);
  return { ok: true, id, list: [...list, { id, name, settings: pickMaterial(source.settings) }] };
}
export function materialVariables(a:MaterialSettings):Record<string,string>{
  const angle=(a.materialAngle-90)*Math.PI/180;
  const sx=Math.cos(angle), sy=Math.sin(angle);
  return {
    // Unit direction the shadow falls (light comes from the opposite side) and where the sheen sits, for rim light.
    '--material-sx':sx.toFixed(3),'--material-sy':sy.toFixed(3),
    '--material-px':(50-sx*42).toFixed(1)+'%','--material-py':(50-sy*42).toFixed(1)+'%',
    '--material-opacity': a.materialOpacity+'%', '--material-blur':a.materialBlur+'px',
    '--material-depth':a.materialDepth+'px','--material-saturation':a.materialSaturation+'%',
    '--material-reflection':a.materialReflection+'%', '--material-border':a.materialBorder+'%',
    '--material-tint':a.materialTint+'%', '--material-angle':a.materialAngle+'deg',
    '--material-x':(Math.cos(angle)*a.materialDepth).toFixed(2)+'px',
    '--material-y':(Math.sin(angle)*a.materialDepth).toFixed(2)+'px',
  };
}
