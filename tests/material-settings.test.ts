import {describe,it,expect} from 'vitest';
import {MaterialSchema,DEFAULT_MATERIAL,effectiveMaterials,materialVariables,MATERIAL_PRESETS} from '@/features/appearance/material-settings';
import {AppearanceSchema,DEFAULT_APPEARANCE} from '@/features/appearance/appearance';
describe('Material Studio 2.0',()=>{
  it('preserves previous material settings and fills new defaults',()=>{
    const a=AppearanceSchema.parse({...DEFAULT_APPEARANCE,material:'glass',materialOpacity:75,materialKpis:undefined,materialBlur:10});
    expect(a.materialOpacity).toBe(75);expect(a.materialBlur).toBe(10);
    expect(effectiveMaterials(a)).toEqual({cards:'glass',kpis:'glass',controls:'theme'});
  });
  it('resolves hybrid and explicit overrides independently',()=>{
    expect(effectiveMaterials(MaterialSchema.parse({material:'hybrid'}))).toEqual({cards:'glass',kpis:'glass',controls:'neumorphism'});
    expect(effectiveMaterials(MaterialSchema.parse({material:'liquid-glass',materialKpis:'flat',materialControls:'neumorphism'}))).toEqual({cards:'liquid-glass',kpis:'flat',controls:'neumorphism'});
    expect(effectiveMaterials(MaterialSchema.parse({material:'glass',materialCards:'theme'})).cards).toBe('theme');
  });
  it('validates ranges and presets and produces CSS units',()=>{
    expect(MaterialSchema.safeParse({materialTint:50}).success).toBe(false);
    expect(MaterialSchema.safeParse({materialBlur:-2}).success).toBe(false);
    for(const p of MATERIAL_PRESETS)expect(MaterialSchema.safeParse({...DEFAULT_MATERIAL,...p.settings}).success).toBe(true);
    expect(materialVariables(DEFAULT_MATERIAL)['--material-opacity']).toBe('82%');
    expect(materialVariables({...DEFAULT_MATERIAL,materialDepth:0})['--material-x']).toBe('0.00px');
  });
});
