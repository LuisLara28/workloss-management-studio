import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Select, TextInput } from '@/components/ui/form';
import { Segmented } from '@/components/ui/segmented';
import { useAssistant } from '@/features/assistant/AssistantProvider';
import { ASSISTANT_STATES, STATE_LABEL, type AssistantState } from '@/features/assistant/character/expressions';
import { MoriCharacter } from '@/features/assistant/character/MoriCharacter';
import { SKIN_INFO, SKIN_PALETTES, SKINS, type SkinId } from '@/features/assistant/character/skins';
import { LiveMori } from '@/features/assistant/components/LiveMori';
import { PRESENTATION_INFO, PRESENTATIONS, type Presentation } from '@/features/assistant/preferences';
import { cn } from '@/utils/cn';
import { SettingsCard } from './GeneralSettings';

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className={cn('flex items-center justify-between gap-3 py-1 text-xs', disabled && 'opacity-50')}>
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-line-strong')}
      >
        <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-surface shadow transition-[left]', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
    </label>
  );
}

function Stage({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid place-items-center rounded-xl border border-line bg-[radial-gradient(120%_120%_at_30%_0%,#1d2b37,#0b1117)] p-4', className)}>{children}</div>;
}

/**
 * Settings › Assistant Studio (brief section 27), Phase A: the character and its animation, plus a playground with
 * every state, skin and size. Behaviour, engineering checks, AI and history arrive with the later phases; the AI
 * provider itself is already configured in Settings › AI Coach.
 */
export function AssistantStudio() {
  const a = useAssistant();
  const p = a.prefs;
  const [preview, setPreview] = useState<AssistantState>('idle');
  const [moving, setMoving] = useState(true);
  return (
    <div className="space-y-(--gap)">
      <SettingsCard title="Character" description="MORI, Manufacturing Observation & Root-cause Intelligence: an original robotic owl that keeps you company in every module.">
        <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
          <div className="space-y-2">
            <Stage className="h-[300px]"><LiveMori size={210} state={preview} /></Stage>
            <Field label="Preview a state">
              <Select value={preview} onChange={(e) => setPreview(e.target.value as AssistantState)}>
                {ASSISTANT_STATES.map((s) => <option key={s} value={s}>{STATE_LABEL[s]} ({s})</option>)}
              </Select>
            </Field>
          </div>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Display name" hint="Shown on the panel and in tooltips.">
                <TextInput value={p.name} maxLength={24} onChange={(e) => a.update({ name: e.target.value || 'MORI' })} />
              </Field>
              <Field label="Character" hint="MORI is the only companion for now.">
                <Select value="mori" disabled><option value="mori">MORI</option></Select>
              </Field>
            </div>
            <div>
              <p className="mb-1.5 text-xs font-medium">Skin</p>
              <div className="grid grid-cols-3 gap-2 xl:grid-cols-6">
                {SKINS.map((k: SkinId) => (
                  <button key={k} type="button" onClick={() => a.update({ skin: k })} aria-pressed={p.skin === k} title={SKIN_INFO[k].text}
                    className={cn('flex flex-col items-center gap-1 rounded-lg border p-2 text-2xs', p.skin === k ? 'border-accent bg-surface-2 text-ink' : 'border-line text-ink-2 hover:border-line-strong')}>
                    <MoriCharacter size={52} variant="face" skin={k} animation="off" decorative />
                    {SKIN_INFO[k].label}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-2xs text-ink-3">{SKIN_INFO[p.skin].text} Industrial is the reference look; the other skins are first versions.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Accent light" hint="Replaces the resting light of the eyes and the core. State lights (warning, verified…) stay as they are.">
                <div className="flex items-center gap-2">
                  <input type="color" aria-label="Accent light" value={p.accent ?? (SKIN_PALETTES[p.skin].iris.startsWith('#') ? SKIN_PALETTES[p.skin].iris : '#72b6d2')} onChange={(e) => a.update({ accent: e.target.value })} className="h-8 w-12 rounded border border-line bg-surface p-0.5" />
                  <Button size="sm" variant="ghost" disabled={!p.accent} onClick={() => a.update({ accent: null })}>Use the skin's</Button>
                </div>
              </Field>
              <Field label="Corner">
                <Segmented label="Corner" value={p.corner} onChange={(v) => a.update({ corner: v })} options={[{ value: 'bottom-left', label: 'Bottom left' }, { value: 'bottom-right', label: 'Bottom right' }]} />
              </Field>
              <Field label="Presentation" hint={PRESENTATION_INFO[p.presentation].text}>
                <Segmented label="Presentation" value={p.presentation} onChange={(v: Presentation) => a.update({ presentation: v })} options={PRESENTATIONS.map((x) => ({ value: x, label: PRESENTATION_INFO[x].label }))} />
              </Field>
              <Field label="Size">
                <Segmented label="Size" value={p.size} onChange={(v) => a.update({ size: v })} options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} />
              </Field>
            </div>
            <p className="text-2xs text-ink-3">MORI steps aside while a dialog or side panel is open. Ctrl Shift M opens its panel from anywhere, also when it is hidden.</p>
          </div>
        </div>
      </SettingsCard>

      <SettingsCard title="Animation" description="Motion is subtle and stops when the window is hidden. Your system's reduced-motion setting always wins: MORI then changes expression without moving.">
        <div className="grid gap-x-8 gap-y-1 md:grid-cols-2">
          <Switch label="Animations" checked={p.animations} onChange={(v) => a.update({ animations: v })} />
          <Switch label="Static character (no motion at all)" checked={p.staticMode} onChange={(v) => a.update({ staticMode: v })} />
          <Switch label="Eyes follow the pointer" checked={p.eyeTracking} onChange={(v) => a.update({ eyeTracking: v })} disabled={p.staticMode} />
          <Switch label="Head movement" checked={p.headMovement} onChange={(v) => a.update({ headMovement: v })} />
          <Switch label="Wing gestures" checked={p.wingGestures} onChange={(v) => a.update({ wingGestures: v })} />
          <Switch label="Short celebration after verified progress" checked={p.celebration} onChange={(v) => a.update({ celebration: v })} />
          <Switch label="Pause when the window is not focused" checked={p.pauseUnfocused} onChange={(v) => a.update({ pauseUnfocused: v })} />
          <label className="flex items-center justify-between gap-3 py-1 text-xs">
            <span>Intensity <span className="text-ink-3 tabular">{Math.round(p.intensity * 100)}%</span></span>
            <input type="range" min={0} max={1} step={0.05} value={p.intensity} onChange={(e) => a.update({ intensity: Number(e.target.value) })} aria-label="Animation intensity" className="w-40 accent-[var(--ink)]" />
          </label>
        </div>
        <div className="mt-3 flex gap-2"><Button size="sm" variant="ghost" onClick={a.reset}>Reset Assistant Studio</Button></div>
      </SettingsCard>

      <SettingsCard title="Playground" description="Every state, skin and size side by side, to check the character. Click a state to preview it large above.">
        <div className="mb-3 flex items-center gap-3 text-xs">
          <Switch label="Animate the playground" checked={moving} onChange={setMoving} />
        </div>
        <p className="mb-1.5 text-xs font-medium">States</p>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 xl:grid-cols-9">
          {ASSISTANT_STATES.map((s) => (
            <button key={s} type="button" onClick={() => setPreview(s)} className={cn('flex flex-col items-center gap-1 rounded-lg border p-2 text-2xs', preview === s ? 'border-accent text-ink' : 'border-line text-ink-2 hover:border-line-strong')}>
              <Stage className="w-full p-2"><LiveMori size={72} state={s} still={!moving} decorative /></Stage>
              {STATE_LABEL[s]}
            </button>
          ))}
        </div>
        <p className="mt-4 mb-1.5 text-xs font-medium">Sizes (full body and face)</p>
        <Stage>
          <div className="flex flex-wrap items-end justify-center gap-5">
          {[24, 40, 64, 96, 128, 192, 256].map((n) => (
            <div key={n} className="flex flex-col items-center gap-1 text-2xs text-ink-3">
              <div className="flex items-end gap-2"><LiveMori size={n} still={!moving} decorative /><LiveMori size={n} variant="face" still={!moving} decorative /></div>
              {n}px
            </div>
          ))}
          </div>
        </Stage>
        <p className="mt-2 text-2xs text-ink-3">Below 48 px seams and fine highlights are left out; below 96 px the glow is.</p>
      </SettingsCard>
    </div>
  );
}
