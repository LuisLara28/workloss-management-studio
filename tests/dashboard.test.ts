import { describe, expect, it } from 'vitest';
import { addWidget, isValidLayout, moveWidget, PRESET_LAYOUTS, removeWidget, resizeWidget, WIDGET_IDS } from '@/features/dashboard/layout';
import { APPEARANCE_REVISION, AppearanceSchema, upgradeAppearance } from '@/features/appearance/appearance';

describe('Overview layout', () => {
  const base = PRESET_LAYOUTS.standard;
  it('ships valid presets that only use known widgets', () => {
    for (const layout of Object.values(PRESET_LAYOUTS)) expect(isValidLayout(layout)).toBe(true);
    expect(isValidLayout([{ id: 'kpis', size: 'full' }, { id: 'kpis', size: 'sm' }])).toBe(false);
    expect(isValidLayout([{ id: 'nope', size: 'full' }])).toBe(false);
  });
  it('moves, resizes, removes and adds widgets without duplicates', () => {
    const moved = moveWidget(base, 0, 2);
    expect(moved.map((i) => i.id).slice(0, 3)).toEqual([base[1]!.id, base[2]!.id, 'kpis']);
    expect(resizeWidget(base, 'monthly', 'full').find((i) => i.id === 'monthly')!.size).toBe('full');
    const removed = removeWidget(base, 'monthly');
    expect(removed.some((i) => i.id === 'monthly')).toBe(false);
    expect(addWidget(removed, 'monthly', 'md')[0]).toEqual({ id: 'monthly', size: 'md' });
    expect(addWidget(base, 'kpis', 'full')).toBe(base);
    expect(moveWidget(base, 0, 99)).toBe(base);
  });
  it('covers every requested widget across the registry', () => {
    expect(WIDGET_IDS).toEqual(expect.arrayContaining(['kpis', 'performance', 'monthly', 'daily-table', 'machines', 'classes', 'program-pareto', 'defect-pareto', 'open-investigations', 'upcoming-actions', 'overdue-actions', 'project-progress', 'savings', 'attention']));
  });
  it('keeps older saved appearance valid and defaults the dashboard layout', () => {
    const old = { style: 'field', accent: 'lime', density: 'compact', sidebarWidth: 248, animations: true };
    expect(AppearanceSchema.parse(old).dashboardLayout).toBe('standard');
  });
  it('moves preferences saved before the Glass revision to Glass once, keeping layout and motion', () => {
    const old = AppearanceSchema.parse({ style: 'studio', accent: 'ink', density: 'compact', sidebarWidth: 232, animations: false, dashboardLayout: 'analysis' });
    const up = upgradeAppearance(old);
    expect(up).toMatchObject({ style: 'glass', accent: 'theme', revision: APPEARANCE_REVISION, animations: false, dashboardLayout: 'analysis' });
    // A style chosen after the upgrade stays.
    const chosen = { ...up, style: 'frosted' as const };
    expect(upgradeAppearance(chosen)).toBe(chosen);
  });
  it('keeps the style of revision 2 preferences and switches their accent to the style palette', () => {
    const saved = AppearanceSchema.parse({ style: 'verdant', accent: 'lime', density: 'spacious', sidebarWidth: 260, animations: true, barStyle: 'striped', revision: 2 });
    const up = upgradeAppearance(saved);
    expect(up).toMatchObject({ style: 'frosted', accent: 'theme', density: 'spacious', sidebarWidth: 260, barStyle: 'striped', revision: APPEARANCE_REVISION });
    // A fixed accent chosen afterwards is respected.
    const picked = { ...up, accent: 'cyan' as const };
    expect(upgradeAppearance(picked)).toBe(picked);
  });
});
