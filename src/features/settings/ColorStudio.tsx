import { useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import { useAppearance } from '@/features/appearance/appearance';
import { checkColors, COLOR_PRESETS, MAX_SERIES, normalHex } from '@/features/appearance/custom-colors';
import { cn } from '@/utils/cn';

/** One colour: native picker plus a HEX field that accepts #abc, #aabbcc or aabbcc. */
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  if (shown !== value) { setShown(value); setDraft(value); }
  const commit = () => { const h = normalHex(draft); if (h) onChange(h); else setDraft(value); };
  return (
    <label className="flex items-center gap-2 text-2xs text-ink-3">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label} colour picker`}
        className="h-7 w-7 cursor-pointer rounded-md border border-line bg-transparent p-0.5" />
      <span className="sr-only">{label} HEX</span>
      <input value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
        spellCheck={false} aria-label={`${label} HEX`} className="h-7 w-[5.5rem] rounded-md border border-line bg-surface px-2 font-mono text-xs text-ink uppercase" />
      <span className="min-w-12">{label}</span>
    </label>
  );
}

/**
 * Custom brand accent and data series colours, with checks, built-in and saved presets. The theme's semantic colours
 * (above target, good, warning, bad, missing) are never replaced: a custom palette cannot change what red means.
 */
export function ColorStudio() {
  const { appearance: a, update } = useAppearance();
  const [name, setName] = useState('');
  const accent = a.colors.accent ?? '#345fe0';
  const series = a.colors.series.length ? a.colors.series : COLOR_PRESETS[6]!.series;
  const setColors = (patch: Partial<typeof a.colors>) => update({ colors: { ...a.colors, ...patch } });
  const over = typeof document !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue('--chart-over').trim() || null : null;
  const checks = checkColors({ accent: a.accent === 'custom' ? accent : undefined, series: a.seriesMode === 'custom' ? series : [] }, over && /^#[0-9a-f]{6}$/i.test(over) ? over : null, typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark');
  const apply = (p: { accent?: string; series: string[] }) => update({ accent: p.accent ? 'custom' : a.accent, seriesMode: p.series.length ? 'custom' : a.seriesMode, colors: { ...a.colors, ...(p.accent ? { accent: p.accent } : {}), ...(p.series.length ? { series: p.series } : {}) } });
  const savePreset = () => {
    const n = name.trim();
    if (!n) return;
    const preset = { name: n.slice(0, 40), accent: a.accent === 'custom' ? accent : undefined, series: a.seriesMode === 'custom' ? series : [] };
    setColors({ presets: [...a.colors.presets.filter((p) => p.name !== preset.name), preset].slice(-16) });
    setName('');
  };
  const isActive = (p: { accent?: string; series: string[] }) =>
    (!p.accent || (a.accent === 'custom' && a.colors.accent === p.accent)) && (!p.series.length || (a.seriesMode === 'custom' && p.series.join() === a.colors.series.join()));

  return (
    <div className="w-full max-w-3xl space-y-4">
      <section aria-labelledby="cs-accent" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 id="cs-accent" className="text-xs font-medium">Brand accent</h4>
          <Segmented label="Accent source" value={a.accent === 'custom' ? 'custom' : 'theme'} onChange={(v) => update({ accent: v === 'custom' ? 'custom' : 'theme', colors: { ...a.colors, accent } })}
            options={[{ value: 'theme', label: 'Follow theme' }, { value: 'custom', label: 'Custom' }]} />
        </div>
        <p className="text-2xs text-ink-3">Buttons, the active page and selection. Text on it switches to white or near-black for contrast; outlines use a darker or lighter step of it in each mode.</p>
        <div className={cn('flex flex-wrap items-center gap-3', a.accent !== 'custom' && 'pointer-events-none opacity-60')} aria-disabled={a.accent !== 'custom'}>
          <ColorField label="Accent" value={accent} onChange={(h) => setColors({ accent: h })} />
          <span className="inline-flex h-7 items-center rounded-(--r-button) bg-accent px-3 text-xs font-medium text-accent-ink">Primary button</span>
          <span className="inline-flex h-6 items-center rounded-full bg-accent-soft px-2 text-2xs font-medium text-accent-strong">Selected</span>
        </div>
      </section>

      <section aria-labelledby="cs-series" className="space-y-2 border-t border-line pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 id="cs-series" className="text-xs font-medium">Data series</h4>
          <Segmented label="Series colours" value={a.seriesMode} onChange={(v) => update({ seriesMode: v, colors: { ...a.colors, series } })}
            options={[{ value: 'theme', label: 'Follow theme' }, { value: 'custom', label: 'Custom' }]} />
        </div>
        <p className="text-2xs text-ink-3">Series 1 is the main amount (Net Workloss bars); series 2 is the rate line. Above-target, good, warning and missing keep the theme's semantic colours.</p>
        <div className={cn('grid gap-2 sm:grid-cols-2 lg:grid-cols-3', a.seriesMode !== 'custom' && 'pointer-events-none opacity-60')} aria-disabled={a.seriesMode !== 'custom'}>
          {Array.from({ length: MAX_SERIES }, (_, i) => (
            <ColorField key={i} label={i === 0 ? 'Series 1' : i === 1 ? 'Series 2' : `Series ${i + 1}`} value={series[i] ?? series[0]!}
              onChange={(h) => { const next = [...series]; next[i] = h; setColors({ series: next.slice(0, MAX_SERIES) }); }} />
          ))}
        </div>
        <div className="flex h-6 overflow-hidden rounded-md border border-line" aria-hidden>
          {Array.from({ length: MAX_SERIES }, (_, i) => <span key={i} className="flex-1" style={{ background: `var(--series-${i + 1})` }} />)}
          <span className="w-10" style={{ background: 'var(--chart-over)' }} title="Above target (theme)" />
        </div>
      </section>

      {checks.length ? (
        <ul className="space-y-1 rounded-lg border border-line bg-surface-2 p-2.5 text-2xs text-ink-2" aria-label="Colour checks">
          {checks.map((c) => <li key={c.message} className="flex gap-1.5"><span className="text-warn-ink" aria-hidden>△</span>{c.message}</li>)}
        </ul>
      ) : a.accent === 'custom' || a.seriesMode === 'custom' ? <p className="flex items-center gap-1.5 text-2xs text-ink-3"><Check size={12} className="text-good-ink" /> Contrast and separation look fine in this mode. Switch light or dark to check the other.</p> : null}

      <section aria-labelledby="cs-presets" className="space-y-2 border-t border-line pt-3">
        <h4 id="cs-presets" className="text-xs font-medium">Presets</h4>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[...COLOR_PRESETS.map((p) => ({ ...p, builtIn: true })), ...a.colors.presets.map((p) => ({ ...p, builtIn: false }))].map((p) => (
            <div key={`${p.builtIn ? 'b' : 'u'}-${p.name}`} className={cn('group relative rounded-lg border p-2 text-left', isActive(p) ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-line-strong')}>
              <button type="button" onClick={() => apply(p)} className="block w-full text-left" aria-pressed={isActive(p)}>
                <span className="flex h-4 overflow-hidden rounded-sm">
                  {p.accent ? <span className="w-4" style={{ background: p.accent }} /> : null}
                  {p.series.map((c) => <span key={c} className="flex-1" style={{ background: c }} />)}
                </span>
                <span className="mt-1.5 block truncate text-2xs font-medium">{p.name}{isActive(p) ? <span className="ml-1 text-ink-3">· active</span> : null}</span>
              </button>
              {!p.builtIn ? (
                <button type="button" aria-label={`Delete preset ${p.name}`} onClick={() => setColors({ presets: a.colors.presets.filter((x) => x.name !== p.name) })}
                  className="absolute right-1 top-1 hidden rounded p-0.5 text-ink-3 hover:text-bad-ink group-hover:block group-focus-within:block"><Trash2 size={11} /></button>
              ) : null}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Preset name" maxLength={40} aria-label="New colour preset name"
            className="h-7 w-48 rounded-md border border-line bg-surface px-2 text-xs" />
          <Button size="sm" variant="secondary" disabled={!name.trim() || (a.accent !== 'custom' && a.seriesMode !== 'custom')} onClick={savePreset}><Plus size={12} /> Save current colours</Button>
          <span className="text-2xs text-ink-3">Saves the custom accent and series that are switched on.</span>
        </div>
      </section>
    </div>
  );
}
