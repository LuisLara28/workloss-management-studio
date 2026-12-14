import {describe,it,expect} from 'vitest';
import {MaterialSchema,DEFAULT_MATERIAL,effectiveMaterials,materialVariables,MATERIAL_PRESETS} from '@/features/appearance/material-settings';
import {AppearanceSchema,DEFAULT_APPEARANCE} from '@/features/appearance/appearance';
describe('Material Studio 2.0',()=>{
  it('preserves previous material settings and fills new defaults',()=>{
    const a=AppearanceSchema.parse({...DEFAULT_APPEARANCE,material:'glass',materialOpacity:75,materialKpis:undefined,materialBlur:10});
    expect(a.materialOpacity).toBe(75);expect(a.materialBlur).toBe(10);
    expect(effectiveMaterials(a)).toMatchObject({cards:'glass',kpis:'glass',controls:'theme'});
  });
  it('resolves hybrid and explicit overrides independently',()=>{
    expect(effectiveMaterials(MaterialSchema.parse({material:'hybrid'}))).toMatchObject({cards:'glass',kpis:'glass',controls:'neumorphism'});
    expect(effectiveMaterials(MaterialSchema.parse({material:'liquid-glass',materialKpis:'flat',materialControls:'neumorphism'}))).toMatchObject({cards:'liquid-glass',kpis:'flat',controls:'neumorphism'});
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

describe('Material Studio presets, profiles and components (1.13.0)', () => {
  it('starts component overrides at the theme look, resolves inherit and hybrid', async () => {
    const { COMPONENT_SCOPES } = await import('@/features/appearance/material-settings');
    const old = AppearanceSchema.parse({ ...DEFAULT_APPEARANCE, material: 'glass', materialNav: undefined });
    const e = effectiveMaterials(old);
    for (const s of COMPONENT_SCOPES) expect(e[s], s).toBe('theme');
    const h = effectiveMaterials(MaterialSchema.parse({ material: 'hybrid', materialNav: 'inherit', materialInputs: 'inherit', materialTooltips: 'smoked-glass' }));
    expect(h.nav).toBe('glass');
    expect(h.inputs).toBe('neumorphism');
    expect(h.tooltips).toBe('smoked-glass');
  });

  it('saves, updates, renames, duplicates and deletes presets', async () => {
    const m = await import('@/features/appearance/material-settings');
    const glassy = MaterialSchema.parse({ material: 'glass', materialBlur: 9 });
    let r = m.savePreset([], 'Night shift', glassy, 'a');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.list).toHaveLength(1);
    expect(r.list[0]!.settings.materialBlur).toBe(9);
    // Same name (any case) updates in place.
    r = m.savePreset(r.list, 'night SHIFT', { ...glassy, materialBlur: 14 }, 'b');
    if (!r.ok) throw new Error(r.error);
    expect(r.list).toHaveLength(1);
    expect(r.list[0]!.settings.materialBlur).toBe(14);
    expect(m.savePreset(r.list, 'Midnight Glass', glassy).ok).toBe(false);
    expect(m.savePreset(r.list, '   ', glassy).ok).toBe(false);
    const d = m.duplicatePreset(r.list, r.list[0]!, 'c');
    if (!d.ok) throw new Error(d.error);
    expect(d.list.map((p) => p.name)).toEqual(['Night shift', 'Night shift copy']);
    const d2 = m.duplicatePreset(d.list, m.BUILTIN_PRESETS[0]!, 'e');
    if (!d2.ok) throw new Error(d2.error);
    expect(d2.list.at(-1)!.name).toBe(`${m.BUILTIN_PRESETS[0]!.name} copy`);
    expect(m.renamePreset(d2.list, 'c', 'Night shift').ok).toBe(false);
    const rn = m.renamePreset(d2.list, 'c', 'Day shift');
    if (!rn.ok) throw new Error(rn.error);
    expect(rn.list.find((p) => p.id === 'c')!.name).toBe('Day shift');
    expect(m.deletePreset(rn.list, 'a').map((p) => p.id)).toEqual(['c', 'e']);
    const full = Array.from({ length: m.MAX_PRESETS }, (_, i) => ({ id: `x${i}`, name: `P${i}`, settings: DEFAULT_MATERIAL }));
    expect(m.savePreset(full, 'One more', glassy).ok).toBe(false);
    expect(AppearanceSchema.safeParse({ ...DEFAULT_APPEARANCE, materialPresets: [...full, full[0]] }).success).toBe(false);
  });

  it('keeps a separate material setup per theme when asked', async () => {
    const { nextAppearance, switchStyle } = await import('@/features/appearance/appearance');
    let a = nextAppearance({ ...DEFAULT_APPEARANCE, style: 'glass' }, { material: 'smoked-glass' });
    expect(a.materialProfiles).toEqual({});
    a = nextAppearance(a, { materialPerTheme: true });
    expect(a.materialProfiles.glass?.material).toBe('smoked-glass');
    a = switchStyle(a, 'swiss');
    expect(a.style).toBe('swiss');
    expect(a.material).toBe('theme');
    a = nextAppearance(a, { material: 'flat', materialHeader: 'neumorphism' });
    expect(a.materialProfiles.swiss?.materialHeader).toBe('neumorphism');
    a = switchStyle(a, 'glass');
    expect(a.material).toBe('smoked-glass');
    expect(a.materialHeader).toBe('theme');
    a = switchStyle(a, 'swiss');
    expect(a.material).toBe('flat');
    // Off: switching theme leaves the materials alone.
    const off = switchStyle(nextAppearance(a, { materialPerTheme: false }), 'glass');
    expect(off.material).toBe('flat');
    // Non-material changes do not touch the profiles.
    expect(nextAppearance(a, { density: 'compact' }).materialProfiles).toEqual(a.materialProfiles);
  });

  it('exports and imports appearance profiles, reading damaged entries one by one', async () => {
    const f = await import('@/features/appearance/profile-file');
    const m = await import('@/features/appearance/material-settings');
    const mine = AppearanceSchema.parse({ ...DEFAULT_APPEARANCE, style: 'dune', material: 'brushed-metal', materialPresets: [{ id: 'a', name: 'Mine', settings: DEFAULT_MATERIAL }] });
    const text = f.exportProfile(mine, '1.13.0', new Date('2026-12-12T10:00:00Z'));
    const back = f.parseProfile(text);
    if (!back.ok) throw new Error(back.error);
    expect(back.profile.appearance.style).toBe('dune');
    expect(back.profile.appearance.material).toBe('brushed-metal');
    expect(back.profile.app).toBe('1.13.0');
    expect(back.profile.ignored).toEqual([]);

    const raw = JSON.parse(text);
    raw.appearance.materialBlur = 99;
    raw.appearance.unknownThing = true;
    raw.appearance.materialPresets.push({ id: 'b', name: '', settings: {} }, { id: 'c', name: 'Theirs', settings: { material: 'glass' } });
    // A theme of an earlier version is read as it is (every theme is available again).
    raw.appearance.style = 'carbon';
    const damaged = f.parseProfile(JSON.stringify(raw));
    if (!damaged.ok) throw new Error(damaged.error);
    expect(damaged.profile.appearance.materialBlur).toBe(DEFAULT_MATERIAL.materialBlur);
    expect(damaged.profile.appearance.style).toBe('carbon');
    expect(damaged.profile.presets.map((p) => p.name)).toEqual(['Mine', 'Theirs']);
    expect(damaged.profile.ignored).toEqual(expect.arrayContaining(['materialBlur', 'unknownThing', '1 damaged preset(s)']));

    expect(f.parseProfile('nope').ok).toBe(false);
    expect(f.parseProfile(JSON.stringify({ kind: 'other' })).ok).toBe(false);
    expect(f.parseProfile(JSON.stringify({ kind: f.PROFILE_KIND, version: 99, appearance: {} })).ok).toBe(false);

    // Presets merge: an identical preset is skipped, a different one with the same name gets a number.
    const current = [{ id: 'a', name: 'Mine', settings: DEFAULT_MATERIAL }, { id: 'z', name: 'Theirs', settings: m.MaterialSchema.parse({ material: 'flat' }) }];
    const merged = f.mergePresets(current, damaged.profile.presets);
    expect(merged.added).toBe(1);
    expect(merged.skipped).toBe(1);
    expect(merged.list.map((p) => p.name)).toEqual(['Mine', 'Theirs', 'Theirs 2']);
    const applied = f.applyProfile({ ...DEFAULT_APPEARANCE, materialPresets: current }, damaged.profile);
    expect(applied.style).toBe('carbon');
    expect(applied.materialPresets).toHaveLength(3);
  });

  it('sets the same material switches at start-up as the app does', async () => {
    const { readFileSync } = await import('node:fs');
    const vm = await import('node:vm');
    const { applyAppearance } = await import('@/features/appearance/appearance');
    const saved = AppearanceSchema.parse({ ...DEFAULT_APPEARANCE, material: 'hybrid', materialNav: 'inherit', materialHeader: 'liquid-glass', materialInputs: 'inherit', materialTooltips: 'flat', materialAngle: 200 });
    const fake = () => {
      const props: Record<string, string> = {};
      return { el: { dataset: {} as Record<string, string>, style: { setProperty: (k: string, v: string) => { props[k] = v; } } }, props };
    };
    const boot = fake();
    vm.runInNewContext(readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8'), {
      document: { documentElement: boot.el },
      localStorage: { getItem: (k: string) => (k === 'wms.appearance' ? JSON.stringify(saved) : 'light') },
      matchMedia: () => ({ matches: false }),
    });
    const app = fake();
    const g = globalThis as unknown as { document?: unknown };
    const before = g.document;
    g.document = { documentElement: app.el };
    try { applyAppearance(saved); } finally { g.document = before; }
    for (const k of ['materialNav', 'materialHeader', 'materialInputs', 'materialFilters', 'materialDialogs', 'materialTooltips', 'materialCards', 'materialKpis', 'materialControls']) expect(boot.el.dataset[k], k).toBe(app.el.dataset[k]);
    for (const k of ['--material-sx', '--material-sy', '--material-px', '--material-py', '--material-x']) expect(boot.props[k], k).toBe(app.props[k]);
    expect(app.el.dataset.materialNav).toBe('glass');
    expect(app.el.dataset.materialInputs).toBe('neumorphism');
  });
});
