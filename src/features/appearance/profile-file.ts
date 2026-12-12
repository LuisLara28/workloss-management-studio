import { AppearanceSchema, DEFAULT_APPEARANCE, upgradeAppearance, type Appearance } from './appearance';
import { MAX_PRESETS, MaterialPresetSchema, MaterialSchema, uniquePresetName, type MaterialPreset } from './material-settings';
import { MAX_BACKGROUND_PRESETS, MotionStoreSchema, portableMotion, type MotionStore } from '@/features/motion/prefs';

/**
 * Appearance profile files (.wms-appearance.json): every appearance preference, including material presets and
 * per-theme material profiles. They hold no production data, so they can be passed between computers freely.
 */
export const PROFILE_KIND = 'wms-appearance-profile';
export const PROFILE_VERSION = 1;
const MAX_BYTES = 512 * 1024;

export function exportProfile(a: Appearance, appVersion: string, now: Date = new Date(), motion?: MotionStore): string {
  return JSON.stringify({ kind: PROFILE_KIND, version: PROFILE_VERSION, app: appVersion, exportedAt: now.toISOString(), appearance: a, ...(motion ? { motion: portableMotion(motion) } : {}) }, null, 2);
}

export interface ParsedProfile {
  appearance: Appearance;
  presets: MaterialPreset[];
  exportedAt: string | null;
  app: string | null;
  /** Keys the file set that this version does not know or could not read (ignored). */
  ignored: string[];
  /** Background and motion settings, when the file has them and they are readable. */
  motion: MotionStore | null;
}

export type ParseResult = { ok: true; profile: ParsedProfile } | { ok: false; error: string };

/** Reads a profile file. Unknown or invalid preferences are dropped one by one instead of failing the whole file. */
export function parseProfile(text: string): ParseResult {
  if (text.length > MAX_BYTES) return { ok: false, error: 'The file is larger than an appearance profile can be (512 KB).' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' };
  }
  if (!raw || typeof raw !== 'object' || (raw as { kind?: unknown }).kind !== PROFILE_KIND) return { ok: false, error: 'This is not a Workloss Management Studio appearance profile.' };
  const file = raw as { version?: unknown; appearance?: unknown; exportedAt?: unknown; app?: unknown; motion?: unknown };
  if (typeof file.version !== 'number' || file.version > PROFILE_VERSION) return { ok: false, error: 'The profile was made by a newer version. Update the app, then import it again.' };
  if (!file.appearance || typeof file.appearance !== 'object') return { ok: false, error: 'The profile has no appearance settings.' };
  const given = file.appearance as Record<string, unknown>;
  const shape = AppearanceSchema.shape as Record<string, unknown>;
  const ignored: string[] = [];
  const merged: Record<string, unknown> = { ...DEFAULT_APPEARANCE };
  for (const [key, raw] of Object.entries(given)) {
    if (!(key in shape)) { ignored.push(key); continue; }
    // Lists are read entry by entry, so one damaged preset or profile does not drop the others.
    let value = raw;
    if (key === 'materialPresets' && Array.isArray(raw)) {
      const ok = raw.flatMap((p) => { const r = MaterialPresetSchema.safeParse(p); return r.success ? [r.data] : []; });
      if (ok.length < raw.length) ignored.push(`${raw.length - ok.length} damaged preset(s)`);
      value = ok.slice(0, MAX_PRESETS);
    } else if (key === 'materialProfiles' && raw && typeof raw === 'object') {
      const entries = Object.entries(raw as Record<string, unknown>);
      const ok = entries.flatMap(([k, v]) => { const r = MaterialSchema.safeParse(v); return r.success ? [[k, r.data] as const] : []; });
      if (ok.length < entries.length) ignored.push(`${entries.length - ok.length} damaged theme profile(s)`);
      value = Object.fromEntries(ok);
    }
    const test = AppearanceSchema.safeParse({ ...merged, [key]: value });
    if (test.success) merged[key] = value;
    else ignored.push(key);
  }
  const appearance = upgradeAppearance(AppearanceSchema.parse(merged));
  let motion: MotionStore | null = null;
  if (file.motion !== undefined) {
    const m = MotionStoreSchema.safeParse(file.motion);
    if (m.success) motion = portableMotion(m.data);
    else ignored.push('background settings');
  }
  return {
    ok: true,
    profile: {
      appearance,
      presets: appearance.materialPresets,
      exportedAt: typeof file.exportedAt === 'string' ? file.exportedAt : null,
      app: typeof file.app === 'string' ? file.app : null,
      ignored,
      motion,
    },
  };
}

/** Adds imported presets after the user's own; a clashing name gets a number, an identical preset is skipped. */
export function mergePresets(current: MaterialPreset[], incoming: MaterialPreset[]): { list: MaterialPreset[]; added: number; skipped: number } {
  const list = [...current];
  let added = 0;
  let skipped = 0;
  for (const p of incoming) {
    const same = list.find((q) => q.name.trim().toLowerCase() === p.name.trim().toLowerCase());
    if (same && JSON.stringify(same.settings) === JSON.stringify(p.settings)) { skipped++; continue; }
    if (list.length >= MAX_PRESETS) { skipped++; continue; }
    const id = list.some((q) => q.id === p.id) ? `${p.id.slice(0, 40)}-${list.length}` : p.id;
    list.push(MaterialPresetSchema.parse({ ...p, id, name: uniquePresetName(list, p.name) }));
    added++;
  }
  return { list, added, skipped };
}

/** "Apply profile": the file's appearance, keeping the user's own presets alongside the imported ones. */
export function applyProfile(current: Appearance, profile: ParsedProfile): Appearance {
  const { list } = mergePresets(current.materialPresets, profile.presets);
  return AppearanceSchema.parse({ ...profile.appearance, materialPresets: list });
}

/** Background presets merge the same way: identical ones are skipped, clashing names get a number. */
export function mergeBackgroundPresets(current: MotionStore['presets'], incoming: MotionStore['presets']): MotionStore['presets'] {
  const list = [...current];
  const taken = (n: string) => list.some((q) => q.name.trim().toLowerCase() === n.trim().toLowerCase());
  for (const p of incoming) {
    const same = list.find((q) => q.name.trim().toLowerCase() === p.name.trim().toLowerCase());
    if (same && JSON.stringify(same.settings) === JSON.stringify(p.settings)) continue;
    if (list.length >= MAX_BACKGROUND_PRESETS) break;
    let name = p.name;
    for (let i = 2; taken(name); i++) name = `${p.name.slice(0, 54)} ${i}`;
    list.push({ ...p, id: list.some((q) => q.id === p.id) ? `${p.id.slice(0, 40)}-${list.length}` : p.id, name });
  }
  return list;
}
