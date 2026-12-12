/**
 * Named presets kept by the user (Material Studio, Background Studio): save, rename, duplicate and delete, with
 * read-only built-ins whose names cannot be reused. Pure functions over plain lists.
 */
export interface NamedPreset<T> {
  id: string;
  name: string;
  settings: T;
}

export interface PresetRules<T> {
  builtins: readonly NamedPreset<T>[];
  max: number;
  /** Copy of the settings to store (drops anything that should not be saved). */
  keep: (settings: T) => T;
}

export type PresetResult<T> = { ok: true; list: NamedPreset<T>[]; id: string } | { ok: false; error: string };

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const newPresetId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** A name not used by the user's presets or the built-ins: "Name", then "Name 2", "Name 3"… */
export function uniqueName<T>(list: readonly NamedPreset<T>[], rules: PresetRules<T>, base: string, ignoreId?: string): string {
  const taken = (n: string) => [...list, ...rules.builtins].some((p) => p.id !== ignoreId && sameName(p.name, n));
  const root = base.trim().slice(0, 54) || 'Preset';
  if (!taken(root)) return root;
  for (let i = 2; ; i++) if (!taken(`${root} ${i}`)) return `${root} ${i}`;
}

function checkName(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Enter a name for the preset.';
  if (n.length > 60) return 'Use at most 60 characters.';
  return null;
}

/** Saves the settings. A user preset with the same name is updated in place; a built-in name is refused. */
export function save<T>(list: NamedPreset<T>[], rules: PresetRules<T>, name: string, settings: T, id: string = newPresetId()): PresetResult<T> {
  const bad = checkName(name);
  if (bad) return { ok: false, error: bad };
  const n = name.trim();
  if (rules.builtins.some((p) => sameName(p.name, n))) return { ok: false, error: `"${n}" is a built-in preset. Choose another name.` };
  const existing = list.find((p) => sameName(p.name, n));
  if (existing) return { ok: true, id: existing.id, list: list.map((p) => (p.id === existing.id ? { ...p, settings: rules.keep(settings) } : p)) };
  if (list.length >= rules.max) return { ok: false, error: `You can keep up to ${rules.max} presets. Delete one first.` };
  return { ok: true, id, list: [...list, { id, name: n, settings: rules.keep(settings) }] };
}

export function rename<T>(list: NamedPreset<T>[], rules: PresetRules<T>, id: string, name: string): PresetResult<T> {
  const bad = checkName(name);
  if (bad) return { ok: false, error: bad };
  const n = name.trim();
  if (!list.some((p) => p.id === id)) return { ok: false, error: 'Preset not found.' };
  if ([...list, ...rules.builtins].some((p) => p.id !== id && sameName(p.name, n))) return { ok: false, error: `A preset named "${n}" already exists.` };
  return { ok: true, id, list: list.map((p) => (p.id === id ? { ...p, name: n } : p)) };
}

export function remove<T>(list: NamedPreset<T>[], id: string): NamedPreset<T>[] {
  return list.filter((p) => p.id !== id);
}

/** Copies a user or built-in preset into the user's list as "Name copy". */
export function duplicate<T>(list: NamedPreset<T>[], rules: PresetRules<T>, source: NamedPreset<T>, id: string = newPresetId()): PresetResult<T> {
  if (list.length >= rules.max) return { ok: false, error: `You can keep up to ${rules.max} presets. Delete one first.` };
  return { ok: true, id, list: [...list, { id, name: uniqueName(list, rules, `${source.name} copy`), settings: rules.keep(source.settings) }] };
}
