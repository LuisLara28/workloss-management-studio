/** Every bar treatment the charts and reports can draw (presets use a subset). */
export const BAR_STYLES = ['solid', 'gradient', 'glass', 'striped', 'segmented', 'dots', 'lollipop'] as const;

/** Presentation presets. Custom values remain stored independently of the active theme. */
export const THEME_IDENTITIES = {
  'immersive-industrial': {title:'Industrial landscape',barStyle:'glass',lineStyle:'straight',heroStyle:'line'},
  frosted: { title:'Frosted forest', barStyle:'gradient', lineStyle:'smooth', heroStyle:'area' },
  glass: { title:'Liquid glass', barStyle:'glass', lineStyle:'smooth', heroStyle:'area' },
  studio: { title:'Editorial graphite', barStyle:'solid', lineStyle:'straight', heroStyle:'line' },
} as const;

type IdentityStyle = keyof typeof THEME_IDENTITIES;
type ChartOptions = { barStyle: (typeof BAR_STYLES)[number]; lineStyle:'straight'|'smooth'; heroStyle:'area'|'bar'|'dots'|'line'|'matrix' };
export function effectiveCharts<T extends ChartOptions & { style:IdentityStyle; chartMode:'theme'|'custom' }>(a:T): ChartOptions {
  if (a.chartMode==='custom') return {barStyle:a.barStyle,lineStyle:a.lineStyle,heroStyle:a.heroStyle};
  const {barStyle,lineStyle,heroStyle}=THEME_IDENTITIES[a.style];
  return {barStyle,lineStyle,heroStyle};
}

/** Workspace geometry is independent of chart and print preferences. */
export function immersiveWorkspace(style: IdentityStyle, layout: 'theme' | 'classic' | 'immersive'): boolean {
  return layout === 'immersive' || (layout === 'theme' && (style === 'glass' || style === 'immersive-industrial' || style === 'frosted'));
}
