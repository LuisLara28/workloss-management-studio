import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { AppearanceSchema, DEFAULT_APPEARANCE, DEFAULT_TYPOGRAPHY, resetSection, nextAppearance, switchStyle, applyAppearance } from '@/features/appearance/appearance';
import { exportProfile, parseProfile } from '@/features/appearance/profile-file';

const custom = { family: 'system', scale: 'large', headings: 'bold', numbers: 'mono' } as const;
describe('workspace typography', () => {
  it('defaults old preferences without changing their theme or density', () => {
    const { typography: _, ...old } = DEFAULT_APPEARANCE;
    const a = AppearanceSchema.parse({...old, style:'frosted', density:'compact'});
    expect(a.typography).toEqual(DEFAULT_TYPOGRAPHY);
    expect([a.style,a.density]).toEqual(['frosted','compact']);
  });
  it('preserves typography across theme switches and resets only that section', () => {
    const a = nextAppearance(DEFAULT_APPEARANCE,{typography:custom,seriesMode:'custom',colors:{series:['#123456'],presets:[]}});
    const b = switchStyle(a,'obsidian');
    expect(b.typography).toEqual(custom);
    const c = nextAppearance(b,resetSection(b,'typography'));
    expect(c.typography).toEqual(DEFAULT_TYPOGRAPHY);
    expect(c.colors).toEqual(b.colors);
    expect(c.style).toBe('obsidian');
  });
  it('round-trips typography through appearance profiles', () => {
    const a = nextAppearance(DEFAULT_APPEARANCE,{typography:custom});
    const p = parseProfile(exportProfile(a,'1.18.1'));
    expect(p.ok).toBe(true);
    if(p.ok) expect(p.profile.appearance.typography).toEqual(custom);
  });
  it('sets identical typography switches before React and on mount', () => {
    const a=nextAppearance(DEFAULT_APPEARANCE,{typography:custom});
    const fake=()=>({dataset:{} as Record<string,string>,style:{setProperty:()=>undefined}});
    const boot=fake();
    vm.runInNewContext(readFileSync(new URL('../public/theme-init.js',import.meta.url),'utf8'),{
      document:{documentElement:boot}, localStorage:{getItem:(k:string)=>k==='wms.appearance'?JSON.stringify(a):'dark'}, matchMedia:()=>({matches:true})
    });
    const live=fake();
    const g=globalThis as unknown as {document?:unknown};
    const prev=g.document;
    g.document={documentElement:live};
    try {applyAppearance(a);} finally {g.document=prev;}
    for(const key of ['fontFamily','fontScale','fontHeadings','fontNumbers']) expect(boot.dataset[key]).toBe(live.dataset[key]);
    expect([live.dataset.fontFamily,live.dataset.fontScale,live.dataset.fontHeadings,live.dataset.fontNumbers]).toEqual(['system','large','bold','mono']);
  });
});
