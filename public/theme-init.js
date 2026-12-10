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
  el.dataset.style = ['glass', 'studio', 'field', 'data-flow', 'swiss', 'bento', 'command', 'frosted', 'verdant', 'carbon', 'aurora', 'blueprint', 'ember-slate', 'dune', 'midnight-neon'].indexOf(a.style) >= 0 ? a.style : 'glass';
  el.dataset.accent = ['theme', 'blue', 'ink', 'lime', 'violet', 'cyan'].indexOf(a.accent) >= 0 ? a.accent : 'theme';
  el.dataset.density = ['compact', 'comfortable', 'spacious'].indexOf(a.density) >= 0 ? a.density : 'comfortable';
  var presets = {glass:['glass','smooth'],studio:['solid','straight'],field:['striped','straight'],'data-flow':['dots','straight'],swiss:['solid','straight'],bento:['gradient','smooth'],command:['segmented','straight'],frosted:['gradient','straight'],verdant:['lollipop','smooth'],carbon:['segmented','straight'],aurora:['gradient','smooth'],blueprint:['striped','straight'],'ember-slate':['gradient','smooth'],dune:['lollipop','smooth'],'midnight-neon':['dots','smooth']};
  if (a.chartMode !== 'custom') { a.barStyle = presets[el.dataset.style][0]; a.lineStyle = presets[el.dataset.style][1]; }
  el.dataset.barStyle = ['solid','gradient','glass','striped','segmented','dots','lollipop'].indexOf(a.barStyle) >= 0 ? a.barStyle : 'gradient';
  el.dataset.lineStyle = a.lineStyle === 'straight' ? 'straight' : 'smooth';
  el.dataset.motion = a.animations === false ? 'off' : 'on';
  el.dataset.material = ['theme','flat','glass','neumorphism','hybrid'].indexOf(a.material) >= 0 ? a.material : 'theme';
  function clamp(v, min, max, fallback) { return typeof v === 'number' && isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback; }
  el.style.setProperty('--material-opacity', String(clamp(a.materialOpacity, 50, 100, 82) / 100));
  el.style.setProperty('--material-blur', clamp(a.materialBlur, 0, 24, 12) + 'px');
  el.style.setProperty('--material-depth', clamp(a.materialDepth, 0, 20, 8) + 'px');
  var w = Number(a.sidebarWidth);
  el.style.setProperty('--sidebar-w', (w >= 200 && w <= 320 ? w : 232) + 'px');
})();
