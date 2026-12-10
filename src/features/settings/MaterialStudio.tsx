import { useAppearance } from '@/features/appearance/appearance';
import { DEFAULT_MATERIAL, MATERIALS, MATERIAL_LABELS, MATERIAL_PRESETS, effectiveMaterials, type MaterialSettings } from '@/features/appearance/material-settings';
import { Button } from '@/components/ui/button';

const controls = [
  ['materialOpacity','Surface opacity',50,100,'%'],
  ['materialBlur','Background blur',0,24,' px'],
  ['materialSaturation','Background saturation',70,180,'%'],
  ['materialReflection','Reflection intensity',0,100,'%'],
  ['materialBorder','Edge highlight',0,100,'%'],
  ['materialTint','Theme color tint',0,20,'%'],
  ['materialDepth','Shadow / relief depth',0,20,' px'],
  ['materialAngle','Light direction',0,360,'°'],
] as const;
const selectClass='w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink';
export function MaterialStudio(){
  const {appearance:a,update}=useAppearance();
  const active=effectiveMaterials(a);
  const applied=Object.values(active);
  const glass=applied.some(m=>['glass','frosted-glass','smoked-glass','liquid-glass'].includes(m));
  const relief=applied.includes('neumorphism');
  const explicit=applied.some(m=>m!=='theme'&&m!=='flat');
  return <div className="w-full min-w-0 space-y-4">
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-3">
        <label className="block text-xs font-medium">Global material
          <select className={selectClass+' mt-1'} value={a.material} onChange={e=>update({material:e.target.value as MaterialSettings['material']})}>
            {MATERIALS.map(m=><option key={m} value={m}>{MATERIAL_LABELS[m]}</option>)}
          </select>
        </label>
        <p className="text-2xs text-ink-3">Controls retain their theme unless explicitly selected or the global material is Hybrid or Neumorphism.</p>
        <div className="grid grid-cols-2 gap-2">
          {MATERIAL_PRESETS.map(p=><button type="button" key={p.name} className="rounded-lg border border-line bg-surface px-3 py-2 text-left text-xs hover:border-line-strong" onClick={()=>update({...DEFAULT_MATERIAL,...p.settings})}>{p.name}</button>)}
        </div>
        <Button size="sm" variant="ghost" onClick={()=>update(DEFAULT_MATERIAL)}>Reset materials only</Button>
      </div>
      <div className="relative isolate overflow-hidden rounded-2xl border border-line p-3" style={{background:'radial-gradient(ellipse at 85% 10%,color-mix(in srgb,var(--series-2) 35%,transparent),transparent 65%),radial-gradient(ellipse at 5% 95%,color-mix(in srgb,var(--series-1) 25%,transparent),transparent 65%),var(--canvas,var(--surface-2))'}}>
        <p className="mb-3 text-2xs font-medium uppercase tracking-wider text-ink-2">Live material preview · sample data</p>
        <div className="wms-card rounded-xl border border-line p-3">
          <p className="text-xs font-medium">Plant performance</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="wms-metric-tile rounded-lg border border-line p-2"><p className="text-2xs text-ink-2">Net Workloss</p><p className="text-xl font-semibold tabular">2.41%</p></div>
            <div className="wms-metric-tile rounded-lg border border-line p-2"><p className="text-2xs text-ink-2">OEE</p><p className="text-xl font-semibold tabular">84.6%</p></div>
          </div>
          <svg viewBox="0 0 240 68" className="mt-3 w-full" aria-label="Illustrative chart">
            <path d="M2 50 L33 38 L66 46 L100 23 L135 32 L171 13 L205 28 L238 9 L238 68 L2 68 Z" fill="var(--series-1)" opacity=".12"/>
            <path d="M2 50 L33 38 L66 46 L100 23 L135 32 L171 13 L205 28 L238 9" fill="none" stroke="var(--series-1)" strokeWidth="2.5" strokeLinejoin="round"/>
          </svg>
          <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" onClick={()=>update({materialAngle:(a.materialAngle+45)%360})}>Rotate light</Button><Button size="sm" variant="primary" onClick={()=>update(DEFAULT_MATERIAL)}>Reset</Button></div>
        </div>
      </div>
    </div>
    <div className="grid gap-2 sm:grid-cols-3">
      {([['materialCards','Cards & charts'],['materialKpis','KPI tiles'],['materialControls','Secondary buttons']] as const).map(([key,label])=><label key={key} className="block min-w-0 text-xs font-medium">{label}<select className={selectClass+' mt-1'} value={a[key]} onChange={e=>update({[key]:e.target.value as MaterialSettings[typeof key]})}><option value="inherit">Inherit global</option>{MATERIALS.map(m=><option key={m} value={m}>{MATERIAL_LABELS[m]}</option>)}</select></label>)}
    </div>
    {explicit&&<div className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-2 xl:grid-cols-3">
      {controls.filter(([key])=>glass||!['materialOpacity','materialBlur','materialSaturation'].includes(key)).map(([key,label,min,max,unit])=><label key={key} className="block min-w-0 text-xs"><span className="flex justify-between gap-2"><span>{label}</span><span className="tabular text-ink-2">{a[key]}{unit}</span></span><input type="range" className="mt-2 w-full accent-current" min={min} max={max} value={a[key]} onChange={e=>update({[key]:Number(e.target.value)})}/></label>)}
      {relief&&<label className="block text-xs">Relief type<select className={selectClass+' mt-1'} value={a.materialRelief} onChange={e=>update({materialRelief:e.target.value as MaterialSettings['materialRelief']})}><option value="raised">Raised</option><option value="inset">Inset</option></select></label>}
    </div>}
    <p className="text-2xs text-ink-3">Liquid glass uses static CSS optical highlights, not true optical refraction. Low-power mode disables blur. For readable text over custom media, increase surface opacity. PDF materials are configured independently below.</p>
  </div>;
}
