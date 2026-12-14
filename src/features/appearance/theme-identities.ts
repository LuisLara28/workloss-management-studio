/** Every bar treatment the charts and reports can draw (presets use a subset). */
export const BAR_STYLES = ['solid', 'gradient', 'glass', 'striped', 'segmented', 'dots', 'lollipop', 'track'] as const;

/** Presentation presets. Custom values remain stored independently of the active theme. */
export const THEME_IDENTITIES = {
  glass: { title:'Liquid glass', barStyle:'glass', lineStyle:'smooth', heroStyle:'area' },
  studio: { title:'Editorial graphite', barStyle:'solid', lineStyle:'straight', heroStyle:'line' },
  field: { title:'Field instrumentation', barStyle:'striped', lineStyle:'straight', heroStyle:'bar' },
  swiss: { title:'Swiss precision', barStyle:'solid', lineStyle:'straight', heroStyle:'bar' },
  bento: { title:'Modular workspace', barStyle:'gradient', lineStyle:'smooth', heroStyle:'dots' },
  command: { title:'Operations console', barStyle:'segmented', lineStyle:'straight', heroStyle:'bar' },
  verdant: { title:'Forest canopy', barStyle:'lollipop', lineStyle:'smooth', heroStyle:'bar' },
  aurora: { title:'Northern lights', barStyle:'gradient', lineStyle:'smooth', heroStyle:'area' },
  'blueprint': {title:'Engineering blueprint',barStyle:'striped',lineStyle:'straight',heroStyle:'line'},
  'ember-slate': {title:'Volcanic slate',barStyle:'gradient',lineStyle:'smooth',heroStyle:'line'},
  'dune': {title:'Desert contours',barStyle:'lollipop',lineStyle:'smooth',heroStyle:'dots'},
  'immersive-industrial': {title:'Industrial landscape',barStyle:'glass',lineStyle:'straight',heroStyle:'line'},
  'data-flow': { title:'Digital network', barStyle:'dots', lineStyle:'straight', heroStyle:'matrix' },
  frosted: { title:'Frozen steel', barStyle:'gradient', lineStyle:'straight', heroStyle:'bar' },
  carbon: { title:'Carbon composite', barStyle:'segmented', lineStyle:'straight', heroStyle:'line' },
  'midnight-neon': { title:'Night circuit', barStyle:'dots', lineStyle:'smooth', heroStyle:'matrix' },
  obsidian: { title:'Graphite fintech', barStyle:'solid', lineStyle:'smooth', heroStyle:'bar' },
  nordic: { title:'Scandinavian editorial', barStyle:'solid', lineStyle:'smooth', heroStyle:'dots' },
  ultraviolet: { title:'Soft technology', barStyle:'gradient', lineStyle:'smooth', heroStyle:'matrix' },
  porcelain: { title:'Ivory and terracotta', barStyle:'solid', lineStyle:'straight', heroStyle:'dots' },
  'deep-ocean': { title:'Precision instruments', barStyle:'segmented', lineStyle:'straight', heroStyle:'area' },
  eucalyptus: { title:'Organic topography', barStyle:'lollipop', lineStyle:'smooth', heroStyle:'area' },
  cobalt: { title:'Contemporary SaaS', barStyle:'solid', lineStyle:'smooth', heroStyle:'area' },
  ember: { title:'Copper and charcoal', barStyle:'gradient', lineStyle:'smooth', heroStyle:'bar' },
} as const;

type IdentityStyle = keyof typeof THEME_IDENTITIES;
type ChartOptions = { barStyle: (typeof BAR_STYLES)[number]; lineStyle:'straight'|'smooth'|'step'; heroStyle:'area'|'bar'|'dots'|'line'|'matrix' };
export function effectiveCharts<T extends ChartOptions & { style:IdentityStyle; chartMode:'theme'|'custom' }>(a:T): ChartOptions {
  if (a.chartMode==='custom') return {barStyle:a.barStyle,lineStyle:a.lineStyle,heroStyle:a.heroStyle};
  const {barStyle,lineStyle,heroStyle}=THEME_IDENTITIES[a.style];
  return {barStyle,lineStyle,heroStyle};
}

/** Workspace geometry is independent of chart and print preferences. */
export function immersiveWorkspace(style: IdentityStyle, layout: 'theme' | 'classic' | 'immersive'): boolean {
  return layout === 'immersive' || (layout === 'theme' && (style === 'glass' || style === 'immersive-industrial'));
}
