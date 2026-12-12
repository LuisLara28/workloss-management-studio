import { Copy, Pencil, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { BACKGROUND_INFO, BUILTIN_BACKGROUND_PATCH, BUILTIN_BACKGROUND_PRESETS, MAX_BACKGROUND_PRESETS, MotionPrefsSchema, useMotion, type BackgroundPreset, type MotionPrefs } from '@/features/motion/prefs';
import * as Presets from '@/utils/named-presets';
import { cn } from '@/utils/cn';

/** A preset keeps the whole background setup; a custom media reference is kept only while that file is in the library. */
const RULES: Presets.PresetRules<MotionPrefs> = { builtins: BUILTIN_BACKGROUND_PRESETS, max: MAX_BACKGROUND_PRESETS, keep: (s) => MotionPrefsSchema.parse(s) };

export function BackgroundPresets() {
  const m = useMotion();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = m.store.presets;
  const current = JSON.stringify(m.prefs);
  const patchOf = (p: BackgroundPreset): Partial<MotionPrefs> => BUILTIN_BACKGROUND_PATCH[p.id] ?? p.settings;
  const active = (p: BackgroundPreset) => {
    const patch = patchOf(p);
    return BUILTIN_BACKGROUND_PATCH[p.id] ? Object.entries(patch).every(([k, v]) => m.prefs[k as keyof MotionPrefs] === v) : JSON.stringify(p.settings) === current;
  };
  // A saved preset restores everything; a custom-media reference is kept only if that preset uses custom media.
  const apply = (p: BackgroundPreset) => {
    const patch = patchOf(p);
    m.update(patch.background === 'custom' || BUILTIN_BACKGROUND_PATCH[p.id] ? patch : { ...patch, customMedia: m.prefs.customMedia });
  };
  const run = (r: Presets.PresetResult<MotionPrefs>, after?: () => void) => {
    if (!r.ok) { setError(r.error); return; }
    setError(null);
    m.setPresets(r.list);
    after?.();
  };

  return (
    <div className="space-y-2 border-t border-line pt-4">
      <h4 className="text-xs font-medium">Background presets</h4>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {BUILTIN_BACKGROUND_PRESETS.map((p) => (
          <div key={p.id} className={cn('group flex min-w-0 items-center rounded-lg border bg-surface', active(p) ? 'border-ink' : 'border-line hover:border-line-strong')}>
            <button type="button" className="min-w-0 flex-1 px-2.5 py-1.5 text-left" title={`Apply ${p.name}`} onClick={() => apply(p)}>
              <span className="block truncate text-xs">{p.name}</span>
              <span className="block truncate text-[10px] text-ink-3">{BACKGROUND_INFO[p.settings.background].label}</span>
            </button>
            <button type="button" className="mr-1 rounded p-1 text-ink-3 opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100" aria-label={`Duplicate ${p.name}`} title="Duplicate into your presets" onClick={() => run(Presets.duplicate(list, RULES, p))}><Copy size={12} /></button>
          </div>
        ))}
      </div>
      {list.length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface" aria-label="Your background presets">
          {list.map((p) => (
            <li key={p.id} className="flex min-w-0 items-center gap-1 px-2 py-1">
              {editing?.id === p.id ? (
                <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={(e) => { e.preventDefault(); run(Presets.rename(list, RULES, p.id, editing.name), () => setEditing(null)); }}>
                  <input autoFocus aria-label="Preset name" maxLength={60} className="h-7 min-w-0 flex-1 rounded-md border border-line bg-surface-2 px-2 text-xs" value={editing.name} onChange={(e) => setEditing({ id: p.id, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); }} />
                  <Button size="sm" type="submit">Rename</Button>
                </form>
              ) : (
                <>
                  <button type="button" className={cn('min-w-0 flex-1 truncate py-1 text-left text-xs', active(p) && 'font-medium')} title={`Apply ${p.name}`} onClick={() => apply(p)}>
                    {p.name}
                    <span className="ml-1.5 text-2xs font-normal text-ink-3">{BACKGROUND_INFO[p.settings.background].label}{active(p) ? ' · in use' : ''}</span>
                  </button>
                  <IconButton label={`Rename ${p.name}`} onClick={() => { setConfirm(null); setEditing({ id: p.id, name: p.name }); }}><Pencil size={12} /></IconButton>
                  <IconButton label={`Duplicate ${p.name}`} onClick={() => run(Presets.duplicate(list, RULES, p))}><Copy size={12} /></IconButton>
                  {confirm === p.id ? (
                    <Button size="sm" variant="danger" onClick={() => { m.setPresets(Presets.remove(list, p.id)); setConfirm(null); }}>Delete</Button>
                  ) : (
                    <IconButton label={`Delete ${p.name}`} onClick={() => setConfirm(p.id)}><Trash2 size={12} /></IconButton>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); run(Presets.save(list, RULES, name, m.prefs), () => setName('')); }}>
        <input aria-label="New background preset name" placeholder="Name the current background" maxLength={60} className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-xs" value={name} onChange={(e) => setName(e.target.value)} />
        <Button size="sm" type="submit" disabled={!name.trim()}><Save size={12} /> Save preset</Button>
      </form>
      {error ? <p role="alert" className="text-2xs text-bad-ink">{error}</p> : <p className="text-2xs text-ink-3">{list.length} of {MAX_BACKGROUND_PRESETS} saved. Presets are shared by all themes; applying one changes the settings shown above.</p>}
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="rounded p-1.5 text-ink-3 hover:bg-surface-3 hover:text-ink">{children}</button>;
}
