import { Copy, Pencil, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { STYLES, useAppearance } from '@/features/appearance/appearance';
import {
  BUILTIN_PRESETS, COMPONENT_KEYS, COMPONENT_LABELS, DEFAULT_MATERIAL, MATERIALS, MATERIAL_LABELS, MAX_PRESETS,
  deletePreset, duplicatePreset, effectiveMaterials, pickMaterial, renamePreset, savePreset,
  type MaterialPreset, type MaterialSettings,
} from '@/features/appearance/material-settings';
import { printIdentity } from '@/services/reports/presentation/identity';
import { cn } from '@/utils/cn';

const controls = [
  ['materialOpacity', 'Surface opacity', 50, 100, '%'],
  ['materialBlur', 'Background blur', 0, 24, ' px'],
  ['materialSaturation', 'Background saturation', 70, 180, '%'],
  ['materialReflection', 'Reflection intensity', 0, 100, '%'],
  ['materialBorder', 'Edge highlight', 0, 100, '%'],
  ['materialTint', 'Theme color tint', 0, 20, '%'],
  ['materialDepth', 'Shadow / relief depth', 0, 20, ' px'],
  ['materialAngle', 'Light direction', 0, 360, '°'],
] as const;

type OverrideKey = 'materialCards' | 'materialKpis' | 'materialControls' | (typeof COMPONENT_KEYS)[keyof typeof COMPONENT_KEYS];
const OVERRIDE_GROUPS: { title: string; items: [OverrideKey, string][] }[] = [
  { title: 'Content', items: [['materialCards', 'Cards & charts'], ['materialKpis', 'KPI tiles'], [COMPONENT_KEYS.dialogs, COMPONENT_LABELS.dialogs]] },
  { title: 'Frame', items: [[COMPONENT_KEYS.nav, COMPONENT_LABELS.nav], [COMPONENT_KEYS.header, COMPONENT_LABELS.header], [COMPONENT_KEYS.filters, COMPONENT_LABELS.filters]] },
  { title: 'Controls', items: [['materialControls', 'Secondary buttons'], [COMPONENT_KEYS.inputs, COMPONENT_LABELS.inputs], [COMPONENT_KEYS.tooltips, COMPONENT_LABELS.tooltips]] },
];

const selectClass = 'w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink';

export function MaterialStudio() {
  const { appearance: a, update } = useAppearance();
  const active = effectiveMaterials(a);
  const applied = Object.values(active);
  const glass = applied.some((m) => m.endsWith('glass'));
  const relief = applied.includes('neumorphism');
  const explicit = applied.some((m) => m !== 'theme' && m !== 'flat');
  const themeName = (s: (typeof STYLES)[number]) => printIdentity(s, 'light').name;
  const theme = themeName(a.style);
  const profiled = STYLES.filter((s) => s !== a.style && s in a.materialProfiles);
  const overrides = OVERRIDE_GROUPS.flatMap((g) => g.items).filter(([key]) => a[key] !== 'inherit' && a[key] !== 'theme').length;

  return (
    <div className="w-full min-w-0 space-y-4">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <label className="block text-xs font-medium">
            Global material
            <select className={selectClass + ' mt-1'} value={a.material} onChange={(e) => update({ material: e.target.value as MaterialSettings['material'] })}>
              {MATERIALS.map((m) => <option key={m} value={m}>{MATERIAL_LABELS[m]}</option>)}
            </select>
          </label>
          <Presets settings={pickMaterial(a)} presets={a.materialPresets} onApply={(s) => update(s)} onChange={(materialPresets) => update({ materialPresets })} />
        </div>
        <Preview onRotate={() => update({ materialAngle: (a.materialAngle + 45) % 360 })} />
      </div>

      {/* Simple by default: one material, presets and the preview. Fine tuning stays available but folded, and it
          says when something inside is in use, so nothing applies out of sight. */}
      <details className="group rounded-xl border border-line p-3" open={overrides > 0 || a.materialPerTheme}>
        <summary className="cursor-pointer text-xs font-medium">
          Advanced: per component, per theme and fine tuning
          <span className="ml-2 font-normal text-ink-3">{overrides > 0 ? `${overrides} component${overrides === 1 ? '' : 's'} with their own material` : 'everything follows the global material'}{a.materialPerTheme ? ' · separate per theme' : ''}</span>
        </summary>
        <div className="mt-3 space-y-3">
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5" checked={a.materialPerTheme} onChange={(e) => update({ materialPerTheme: e.target.checked })} />
            <span>
              <span className="font-medium">Separate materials for each theme</span>
              <span className="block text-2xs text-ink-3">
                {a.materialPerTheme
                  ? `Changes here are kept for ${theme}. Other themes keep their own${profiled.length ? ` (saved: ${profiled.map(themeName).join(', ')})` : ''}.`
                  : 'Off: one material setup for every theme.'}
              </span>
            </span>
          </label>
      <div className="grid gap-3 sm:grid-cols-3">
        {OVERRIDE_GROUPS.map((g) => (
          <fieldset key={g.title} className="min-w-0 space-y-2 rounded-xl border border-line p-3">
            <legend className="px-1 text-2xs font-medium text-ink-2">{g.title}</legend>
            {g.items.map(([key, label]) => (
              <label key={key} className="block min-w-0 text-xs">
                {label}
                <select className={selectClass + ' mt-1'} value={a[key]} onChange={(e) => update({ [key]: e.target.value as MaterialSettings[OverrideKey] })}>
                  <option value="inherit">Global material</option>
                  {MATERIALS.map((m) => <option key={m} value={m}>{MATERIAL_LABELS[m]}</option>)}
                </select>
              </label>
            ))}
          </fieldset>
        ))}
      </div>

      {explicit && (
        <div className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-2 xl:grid-cols-3">
          {controls
            .filter(([key]) => glass || !['materialOpacity', 'materialBlur', 'materialSaturation'].includes(key))
            .map(([key, label, min, max, unit]) => (
              <label key={key} className="block min-w-0 text-xs">
                <span className="flex justify-between gap-2"><span>{label}</span><span className="tabular text-ink-2">{a[key]}{unit}</span></span>
                <input type="range" className="mt-2 w-full accent-current" min={min} max={max} value={a[key]} onChange={(e) => update({ [key]: Number(e.target.value) })} />
              </label>
            ))}
          {relief && (
            <label className="block text-xs">
              Relief type
              <select className={selectClass + ' mt-1'} value={a.materialRelief} onChange={(e) => update({ materialRelief: e.target.value as MaterialSettings['materialRelief'] })}>
                <option value="raised">Raised</option>
                <option value="inset">Inset</option>
              </select>
            </label>
          )}
        </div>
      )}
        </div>
      </details>
      <p className="text-2xs text-ink-3">
        Liquid glass uses static CSS highlights, not optical refraction. Dialogs, tooltips and input fields keep a minimum opacity so text stays readable; low-power mode turns blur off. PDF materials are set in PDF appearance below.
      </p>
    </div>
  );
}

/** Built-in and saved presets: apply, save the current setup, rename, duplicate and delete. */
function Presets({ settings, presets, onApply, onChange }: {
  settings: MaterialSettings;
  presets: MaterialPreset[];
  onApply: (s: MaterialSettings) => void;
  onChange: (list: MaterialPreset[]) => void;
}) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = JSON.stringify(settings);
  const isActive = (p: MaterialPreset) => JSON.stringify(p.settings) === current;
  const run = (r: { ok: true; list: MaterialPreset[] } | { ok: false; error: string }, after?: () => void) => {
    if (!r.ok) { setError(r.error); return; }
    setError(null);
    onChange(r.list);
    after?.();
  };

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium">Presets</p>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {BUILTIN_PRESETS.map((p) => (
          <div key={p.id} className={cn('group flex min-w-0 items-center rounded-lg border bg-surface', isActive(p) ? 'border-ink' : 'border-line hover:border-line-strong')}>
            <button type="button" className="min-w-0 flex-1 truncate px-2.5 py-1.5 text-left text-xs" title={`Apply ${p.name}`} onClick={() => onApply(p.settings)}>{p.name}</button>
            <button type="button" className="mr-1 rounded p-1 text-ink-3 opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100" aria-label={`Duplicate ${p.name}`} title="Duplicate into your presets" onClick={() => run(duplicatePreset(presets, p))}><Copy size={12} /></button>
          </div>
        ))}
      </div>
      {presets.length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line" aria-label="Your presets">
          {presets.map((p) => (
            <li key={p.id} className="flex min-w-0 items-center gap-1 px-2 py-1">
              {editing?.id === p.id ? (
                <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={(e) => { e.preventDefault(); run(renamePreset(presets, p.id, editing.name), () => setEditing(null)); }}>
                  <input autoFocus aria-label="Preset name" maxLength={60} className="h-7 min-w-0 flex-1 rounded-md border border-line bg-surface-2 px-2 text-xs" value={editing.name} onChange={(e) => setEditing({ id: p.id, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); }} />
                  <Button size="sm" type="submit">Rename</Button>
                </form>
              ) : (
                <>
                  <button type="button" className={cn('min-w-0 flex-1 truncate py-1 text-left text-xs', isActive(p) && 'font-medium')} title={`Apply ${p.name}`} onClick={() => onApply(p.settings)}>
                    {p.name}{isActive(p) ? <span className="ml-1.5 text-2xs font-normal text-ink-3">in use</span> : null}
                  </button>
                  <IconButton label={`Rename ${p.name}`} onClick={() => { setConfirm(null); setEditing({ id: p.id, name: p.name }); }}><Pencil size={12} /></IconButton>
                  <IconButton label={`Duplicate ${p.name}`} onClick={() => run(duplicatePreset(presets, p))}><Copy size={12} /></IconButton>
                  {confirm === p.id ? (
                    <Button size="sm" variant="danger" onClick={() => { onChange(deletePreset(presets, p.id)); setConfirm(null); }}>Delete</Button>
                  ) : (
                    <IconButton label={`Delete ${p.name}`} onClick={() => setConfirm(p.id)}><Trash2 size={12} /></IconButton>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); run(savePreset(presets, name, settings), () => setName('')); }}>
        <input aria-label="New preset name" placeholder="Name the current setup" maxLength={60} className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface-2 px-2 text-xs" value={name} onChange={(e) => setName(e.target.value)} />
        <Button size="sm" type="submit" disabled={!name.trim()}><Save size={12} /> Save preset</Button>
      </form>
      {error ? <p role="alert" className="text-2xs text-bad-ink">{error}</p> : <p className="text-2xs text-ink-3">{presets.length} of {MAX_PRESETS} saved. Saving under an existing name updates that preset.</p>}
      <Button size="sm" variant="ghost" onClick={() => onApply(DEFAULT_MATERIAL)}>Reset materials only</Button>
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="rounded p-1.5 text-ink-3 hover:bg-surface-3 hover:text-ink">{children}</button>;
}

/** Sample surfaces with the same hooks as the real ones, so every override shows here as it will in the app. */
function Preview({ onRotate }: { onRotate: () => void }) {
  return (
    <div className="relative isolate min-w-0 overflow-hidden rounded-2xl border border-line" style={{ background: 'radial-gradient(ellipse at 85% 10%,color-mix(in srgb,var(--series-2) 35%,transparent),transparent 65%),radial-gradient(ellipse at 5% 95%,color-mix(in srgb,var(--series-1) 25%,transparent),transparent 65%),var(--canvas,var(--surface-2))' }}>
      <div className="flex min-h-full">
        <div data-surface="nav" className="flex w-11 shrink-0 flex-col items-center gap-2 border-r border-line bg-canvas py-3" aria-hidden>
          {[0, 1, 2, 3].map((i) => <span key={i} className={cn('h-5 w-5 rounded-md', i === 1 ? 'bg-accent-soft' : 'bg-surface-3')} />)}
        </div>
        <div className="min-w-0 flex-1">
          <div data-surface="header" className="flex h-9 items-center justify-between border-b border-line bg-canvas px-3 text-2xs text-ink-2">
            <span>Live preview · sample data</span>
            <Button size="sm" onClick={onRotate}>Rotate light</Button>
          </div>
          <div className="space-y-2.5 p-3">
            <div className="wms-card rounded-xl border border-line p-3">
              <p className="text-xs font-medium">Plant performance</p>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <div className="wms-metric-tile rounded-lg border border-line p-2"><p className="text-2xs text-ink-2">Net Workloss</p><p className="text-lg font-semibold tabular">2.41%</p></div>
                <div className="wms-metric-tile rounded-lg border border-line p-2"><p className="text-2xs text-ink-2">OEE</p><p className="text-lg font-semibold tabular">84.6%</p></div>
              </div>
              <div className="relative">
                <svg viewBox="0 0 240 60" className="mt-2 w-full" aria-label="Illustrative chart">
                  <path d="M2 44 L33 34 L66 40 L100 20 L135 28 L171 11 L205 24 L238 8 L238 60 L2 60 Z" fill="var(--series-1)" opacity=".12" />
                  <path d="M2 44 L33 34 L66 40 L100 20 L135 28 L171 11 L205 24 L238 8" fill="none" stroke="var(--series-1)" strokeWidth="2.5" strokeLinejoin="round" />
                </svg>
                <div data-surface="tooltip" className="absolute top-1 left-[46%] rounded-lg border border-line bg-surface px-2 py-1 text-2xs shadow-pop" aria-hidden>
                  <span className="text-ink-3">Week 47</span> <span className="font-medium tabular">2.18%</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input data-surface="input" aria-label="Sample input" readOnly value="SLF01" className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface-2 px-2 text-xs" />
              <Button size="sm" variant="secondary">Secondary</Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
