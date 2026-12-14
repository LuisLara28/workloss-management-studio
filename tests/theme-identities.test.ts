import { describe, expect, it } from 'vitest';
import { THEME_IDENTITIES, effectiveCharts, immersiveWorkspace } from '@/features/appearance/theme-identities';
import { AppearanceSchema, DEFAULT_APPEARANCE, STYLES } from '@/features/appearance/appearance';
import { kpiAccent } from '@/services/reports/kpi-accents';

describe('theme identities',()=>{
  it('covers all styles and assigns distinct chart combinations',()=>{
    expect(Object.keys(THEME_IDENTITIES).sort()).toEqual([...STYLES].sort());
    const combinations=STYLES.map(style=>JSON.stringify(effectiveCharts({...DEFAULT_APPEARANCE,style})));
    expect(new Set(combinations).size).toBe(STYLES.length);
  });
  it('follows theme without losing saved custom values',()=>{
    const saved=AppearanceSchema.parse({...DEFAULT_APPEARANCE,style:'frosted',barStyle:'striped',lineStyle:'straight',heroStyle:'line'});
    expect(effectiveCharts(saved)).toEqual({barStyle:'gradient',lineStyle:'smooth',heroStyle:'area'});
    expect(effectiveCharts({...saved,chartMode:'custom'})).toEqual({barStyle:'striped',lineStyle:'straight',heroStyle:'line'});
    expect(saved.barStyle).toBe('striped');
  });
  it('uses semantic tokens for metrics rather than categorical slots',()=>{
    expect(kpiAccent('Open actions')).toBe('var(--viz-neutral)');
    expect(kpiAccent('Verified savings')).toBe('var(--viz-savings)');
    expect(kpiAccent('Pre-Lam Alloc')).toBe('var(--viz-prelam)');
    expect(kpiAccent('Unexplained %')).toBe('var(--viz-unexplained)');
  });
});

describe('workspace preferences',()=>{
  it('defaults old settings to follow-theme without changing chart or print choices',()=>{
    const {workspaceLayout: _old, ...legacy}=DEFAULT_APPEARANCE;
    expect(_old).toBe('theme');
    const parsed=AppearanceSchema.parse({...legacy,style:'glass',chartMode:'custom',barStyle:'dots',pdfStyle:'dune'});
    expect(parsed.workspaceLayout).toBe('theme');
    expect(parsed.barStyle).toBe('dots');
    expect(parsed.pdfStyle).toBe('studio'); // Dune retired in 1.16.0.
  });
});

describe('workspace identity',()=>{
  it('keeps classic for non-Glass themes and respects explicit override for all styles',()=>{
    for(const style of STYLES){
      expect(immersiveWorkspace(style,'theme')).toBe(style==='glass'||style==='immersive-industrial'||style==='frosted');
      expect(immersiveWorkspace(style,'classic')).toBe(false);
      expect(immersiveWorkspace(style,'immersive')).toBe(true);
    }
  });
});
