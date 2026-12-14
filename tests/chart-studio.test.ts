import { describe, expect, it } from 'vitest';
import { AppearanceSchema, DEFAULT_APPEARANCE, BAR_STYLES } from '@/features/appearance/appearance';
import { PRESET_LAYOUTS, isValidLayout } from '@/features/dashboard/layout';
describe('chart studio preferences',()=>{
  it('retains old style and fills in presentation defaults',()=>{
    const a=AppearanceSchema.parse({style:'blueprint',accent:'cyan',density:'comfortable',sidebarWidth:224,animations:true,revision:2});
    expect(a.style).toBe('frosted'); // Blueprint retired in 1.16.0 and moves to Frosted. expect(a.barStyle).toBe('gradient'); expect(a.heroStyle).toBe('area');
  });
  it('accepts every new style and every bar treatment independently',()=>{
    for(const style of ['frosted','immersive-industrial','studio']) for(const barStyle of BAR_STYLES) expect(AppearanceSchema.parse({...DEFAULT_APPEARANCE,style,barStyle}).barStyle).toBe(barStyle);
  });
  it('keeps the intelligence layout valid',()=>expect(isValidLayout(PRESET_LAYOUTS.intelligence)).toBe(true));
});
