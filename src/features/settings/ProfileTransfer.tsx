import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { STYLES, useAppearance } from '@/features/appearance/appearance';
import { mergeBackgroundPresets, mergePresets, applyProfile, exportProfile, parseProfile, type ParsedProfile } from '@/features/appearance/profile-file';
import { MATERIAL_LABELS } from '@/features/appearance/material-settings';
import { useMotion } from '@/features/motion/prefs';
import { useToast } from '@/features/notifications/toast';
import { saveFile } from '@/services/export';
import { printIdentity } from '@/services/reports/presentation/identity';

/** Export the appearance to a file, or read one back: apply all of it, or only add its material presets. */
export function ProfileTransfer() {
  const { appearance: a, update } = useAppearance();
  const motion = useMotion();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ file: string; profile: ParsedProfile } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function exportNow() {
    try {
      const saved = await saveFile('workloss-appearance.json', new TextEncoder().encode(exportProfile(a, __APP_VERSION__, new Date(), motion.store)));
      if (saved) toast.success('Appearance profile exported');
    } catch (e) {
      setError(String(e));
    }
  }

  async function read(file: File | undefined) {
    if (!file) return;
    setError(null);
    setPending(null);
    const r = parseProfile(await file.text());
    if (r.ok) setPending({ file: file.name, profile: r.profile });
    else setError(r.error);
  }

  const p = pending?.profile;
  return (
    <div className="w-full min-w-0 space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void exportNow()}><Download size={12} /> Export profile</Button>
        <Button size="sm" onClick={() => input.current?.click()}><Upload size={12} /> Import profile</Button>
        <input ref={input} type="file" accept=".json,application/json" className="hidden" onChange={(e) => void read(e.target.files?.[0]).then(() => { e.target.value = ''; })} />
      </div>
      {error ? <p role="alert" className="text-2xs text-bad-ink">{error}</p> : null}
      {p && pending ? (
        <div className="space-y-2 rounded-lg border border-line p-3 text-xs">
          <p className="font-medium">{pending.file}</p>
          <ul className="space-y-0.5 text-2xs text-ink-2">
            <li>Theme {printIdentity(STYLES.includes(p.appearance.style) ? p.appearance.style : 'glass', 'light').name}, {p.appearance.density} density, material {MATERIAL_LABELS[p.appearance.material]}</li>
            <li>{p.motion ? `Background settings with ${p.motion.presets.length} background preset${p.motion.presets.length === 1 ? '' : 's'}` : 'No background settings'}</li>
            <li>{p.presets.length} material preset{p.presets.length === 1 ? '' : 's'}{p.appearance.materialPerTheme ? `, separate materials for ${Object.keys(p.appearance.materialProfiles).length} theme(s)` : ''}</li>
            {p.exportedAt ? <li>Exported {new Date(p.exportedAt).toLocaleString()}{p.app ? ` from version ${p.app}` : ''}</li> : null}
            {p.ignored.length ? <li>Not read: {p.ignored.join(', ')}</li> : null}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" onClick={() => { update(applyProfile(a, p)); if (p.motion) motion.replaceStore({ ...p.motion, presets: mergeBackgroundPresets(motion.store.presets, p.motion.presets) }); setPending(null); toast.success('Appearance profile applied'); }}>Apply profile</Button>
            <Button size="sm" disabled={!p.presets.length && !p.motion?.presets.length} onClick={() => {
              const r = mergePresets(a.materialPresets, p.presets);
              update({ materialPresets: r.list });
              if (p.motion) motion.setPresets(mergeBackgroundPresets(motion.store.presets, p.motion.presets));
              setPending(null);
              toast.success(`${r.added} preset${r.added === 1 ? '' : 's'} added${r.skipped ? `, ${r.skipped} skipped` : ''}`);
            }}>Add presets only</Button>
            <Button size="sm" variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
          </div>
          <p className="text-2xs text-ink-3">Apply replaces theme, layout, materials, backgrounds, charts and PDF appearance. Your own presets are kept; custom background media stays on the computer it was imported on. Data, filters and reports are not affected.</p>
        </div>
      ) : null}
    </div>
  );
}
