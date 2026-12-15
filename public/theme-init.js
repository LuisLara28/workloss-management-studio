// Applies the saved theme and appearance before React mounts, so the first paint already has the right tokens.
(function () {
  var el = document.documentElement;
  try {
    var t = localStorage.getItem('wms.theme') || 'dark';
    var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    el.dataset.theme = dark ? 'dark' : 'light';
  } catch (e) {
    el.dataset.theme = 'dark';
  }
  var a = { style: 'glass', accent: 'theme', density: 'comfortable', sidebarWidth: 240, animations: true, revision: 3 };
  try {
    var saved = JSON.parse(localStorage.getItem('wms.appearance') || 'null');
    // Same rule as upgradeAppearance: before revision 2 -> Glass default; revision 2 -> keep, accent Theme.
    if (saved && typeof saved === 'object') {
      var rev = saved.revision || 1;
      if (rev >= 3) a = Object.assign(a, saved);
      else if (rev === 2) a = Object.assign(a, saved, { accent: 'theme', revision: 3 });
      else a = Object.assign(a, { dashboardLayout: saved.dashboardLayout, animations: saved.animations !== false });
    }
  } catch (e) {
    /* defaults */
  }
  // Styles that no longer exist move to the closest one (RETIRED_STYLES in src/features/appearance/appearance.tsx).
  var retired = {};
  if (Object.prototype.hasOwnProperty.call(retired, a.style)) a.style = retired[a.style];
  el.dataset.style = ['immersive-industrial', 'obsidian', 'nordic', 'ultraviolet', 'porcelain', 'deep-ocean', 'eucalyptus', 'cobalt', 'ember', 'glass', 'studio', 'field', 'data-flow', 'swiss', 'bento', 'command', 'frosted', 'verdant', 'carbon', 'aurora', 'blueprint', 'ember-slate', 'dune', 'midnight-neon'].indexOf(a.style) >= 0 ? a.style : 'glass';
  el.dataset.accent = ['theme', 'blue', 'ink', 'lime', 'violet', 'cyan', 'custom'].indexOf(a.accent) >= 0 ? a.accent : 'theme';
  el.dataset.density = ['compact', 'comfortable', 'spacious'].indexOf(a.density) >= 0 ? a.density : 'comfortable';
  // Typography is independent of the theme, and defaults preserve the former interface.
  var typography = a.typography && typeof a.typography === 'object' ? a.typography : {};
  el.dataset.fontFamily = typography.family === 'system' ? 'system' : 'geist';
  el.dataset.fontScale = ['comfortable','large'].indexOf(typography.scale) >= 0 ? typography.scale : 'standard';
  el.dataset.fontHeadings = ['medium','semibold','bold'].indexOf(typography.headings) >= 0 ? typography.headings : 'theme';
  el.dataset.fontNumbers = typography.numbers === 'mono' ? 'mono' : 'tabular';
  var presets = {glass:['glass','smooth'],studio:['solid','straight'],field:['striped','straight'],swiss:['solid','straight'],bento:['gradient','smooth'],command:['segmented','straight'],verdant:['lollipop','smooth'],aurora:['gradient','smooth'],blueprint:['striped','straight'],'ember-slate':['gradient','smooth'],dune:['lollipop','smooth'],'immersive-industrial':['glass','straight'],'data-flow':['dots','straight'],frosted:['gradient','straight'],carbon:['segmented','straight'],'midnight-neon':['dots','smooth'],obsidian:['solid','smooth'],nordic:['solid','smooth'],ultraviolet:['gradient','smooth'],porcelain:['solid','straight'],'deep-ocean':['segmented','straight'],eucalyptus:['lollipop','smooth'],cobalt:['solid','smooth'],ember:['gradient','smooth']};
  if (a.chartMode !== 'custom') { a.barStyle = presets[el.dataset.style][0]; a.lineStyle = presets[el.dataset.style][1]; }
  el.dataset.barStyle = ['solid','gradient','glass','striped','segmented','dots','lollipop','track'].indexOf(a.barStyle) >= 0 ? a.barStyle : 'gradient';
  el.dataset.lineStyle = a.lineStyle === 'straight' || a.lineStyle === 'step' ? a.lineStyle : 'smooth';
  // Chart tuning (Custom chart mode only) and custom colours, as applyAppearance writes them.
  var tune = a.chartMode === 'custom' && a.chartTuning && typeof a.chartTuning === 'object' ? a.chartTuning : null;
  el.dataset.chartTuned = tune ? 'on' : 'off';
  if (tune) {
    el.dataset.chartGrid = ['dashed','solid','dotted','none'].indexOf(tune.grid) >= 0 ? tune.grid : 'dashed';
    el.dataset.chartMarkers = tune.markers === false ? 'off' : 'on';
    el.dataset.chartTarget = tune.target === 'solid' ? 'solid' : 'dashed';
    el.dataset.chartTooltips = tune.tooltips === false ? 'off' : 'on';
    el.style.setProperty('--chart-line-w', String(clampN(tune.lineWidth, 1, 4, 2.25)));
    el.style.setProperty('--chart-fill', tune.areaFill === 'none' ? '0' : tune.areaFill === 'soft' ? '0.5' : '1');
  }
  var colors = a.colors && typeof a.colors === 'object' ? a.colors : {};
  var customSeries = a.seriesMode === 'custom' && colors.series && colors.series.length > 0;
  el.dataset.series = customSeries ? 'custom' : 'theme';
  if (a.accent === 'custom' && !colors.accent) el.dataset.accent = 'theme';
  if ((a.accent === 'custom' && colors.accent) || customSeries) {
    try {
      var css = localStorage.getItem('wms.customColorsCss');
      if (css) { var tag = document.createElement('style'); tag.id = 'wms-custom-colors'; tag.textContent = css; document.head.appendChild(tag); }
    } catch (e) { /* React applies them on mount */ }
  }
  function clampN(v, min, max, fallback) { return typeof v === 'number' && isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback; }
  el.dataset.motion = a.animations === false ? 'off' : 'on';
  var materials=['theme','flat','glass','frosted-glass','smoked-glass','liquid-glass','neumorphism','hybrid','soft-matte','brushed-metal'];
  el.dataset.material=materials.indexOf(a.material)>=0?a.material:'theme';
  function materialFor(v,scope) {
    var m=materials.indexOf(v)>=0?v:el.dataset.material;
    return m==='hybrid'?(scope==='controls'?'neumorphism':'glass'):m;
  }
  el.dataset.materialCards=materialFor(a.materialCards,'cards');
  el.dataset.materialKpis=materialFor(a.materialKpis,'kpis');
  var controls=a.materialControls;
  if(materials.indexOf(controls)<0 && el.dataset.material!=='hybrid' && el.dataset.material!=='neumorphism') controls='theme';
  el.dataset.materialControls=materialFor(controls,'controls');
  el.dataset.materialRelief=a.materialRelief==='inset'?'inset':'raised';
  var parts={Nav:a.materialNav,Header:a.materialHeader,Inputs:a.materialInputs,Filters:a.materialFilters,Dialogs:a.materialDialogs,Tooltips:a.materialTooltips};
  for (var part in parts) {
    var v=materials.indexOf(parts[part])>=0||parts[part]==='inherit'?parts[part]:'theme';
    el.dataset['material'+part]=materialFor(v,part==='Inputs'?'controls':'cards');
  }
  function clamp(v, min, max, fallback) { return typeof v === 'number' && isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback; }
  el.style.setProperty('--material-opacity', clamp(a.materialOpacity, 50, 100, 82) + '%');
  el.style.setProperty('--material-blur', clamp(a.materialBlur, 0, 24, 12) + 'px');
  var depth=clamp(a.materialDepth,0,20,8), angle=clamp(a.materialAngle,0,360,135);
  el.style.setProperty('--material-depth',depth+'px');
  el.style.setProperty('--material-saturation',clamp(a.materialSaturation,70,180,125)+'%');
  el.style.setProperty('--material-reflection',clamp(a.materialReflection,0,100,35)+'%');
  el.style.setProperty('--material-border',clamp(a.materialBorder,0,100,40)+'%');
  el.style.setProperty('--material-tint',clamp(a.materialTint,0,20,5)+'%');
  el.style.setProperty('--material-angle',angle+'deg');
  el.style.setProperty('--material-x',(Math.cos((angle-90)*Math.PI/180)*depth).toFixed(2)+'px');
  el.style.setProperty('--material-y',(Math.sin((angle-90)*Math.PI/180)*depth).toFixed(2)+'px');
  var sx=Math.cos((angle-90)*Math.PI/180), sy=Math.sin((angle-90)*Math.PI/180);
  el.style.setProperty('--material-sx',sx.toFixed(3));
  el.style.setProperty('--material-sy',sy.toFixed(3));
  el.style.setProperty('--material-px',(50-sx*42).toFixed(1)+'%');
  el.style.setProperty('--material-py',(50-sy*42).toFixed(1)+'%');
  var w = Number(a.sidebarWidth);
  el.style.setProperty('--sidebar-w', (w >= 200 && w <= 320 ? w : 232) + 'px');
})();
