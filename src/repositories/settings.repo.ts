import { DEFAULT_NUMBER_FORMAT } from '@/utils/format';
import type { z } from 'zod';
import type { DbAdapter } from '@/database/adapter';
import { kpiDefinition } from '@/services/productivity/kpi-definitions';
import { DEFAULT_CALC_CONFIG } from '@/validators/calc-config.schema';
import { SETTING_KEYS } from '@/validators/settings.schema';

export const SETTINGS_DEFAULTS: Record<string, unknown> = {
  [SETTING_KEYS.currency]: 'USD',
  [SETTING_KEYS.dateFormat]: 'MM/dd/yyyy',
  [SETTING_KEYS.numberFormat]: DEFAULT_NUMBER_FORMAT,
  [SETTING_KEYS.fiscalYearStartMonth]: 1,
  [SETTING_KEYS.calcConfig]: DEFAULT_CALC_CONFIG,
  [SETTING_KEYS.defaultPreset]: '28d',
  [SETTING_KEYS.plantName]: '',
  [SETTING_KEYS.reportAuthor]: '',
  [SETTING_KEYS.backupFolder]: '',
  [SETTING_KEYS.productivityRoot]: '',
  // Approved on 2026-12-08 by the plant: End Of Shift and Break are planned stops; flame quantities are yards.
  [SETTING_KEYS.productivityKpis]: { flame_oee: { approvedOn: '2026-12-08', definition: kpiDefinition('flame_oee') } },
  [SETTING_KEYS.productivityEventClock]: 'us_central',
  [SETTING_KEYS.productivityAutoImport]: true,
};

/** Inserts default settings that do not exist yet; never overwrites user values. */
export async function seedDefaults(db: DbAdapter): Promise<void> {
  await db.transaction(
    Object.entries(SETTINGS_DEFAULTS).map(([key, value]) => ({
      sql: 'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)',
      params: [key, JSON.stringify(value)],
    })),
  );
}

export async function getRawSetting(db: DbAdapter, key: string): Promise<unknown> {
  const rows = await db.select<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
  const raw = rows[0]?.value;
  if (raw === undefined) return SETTINGS_DEFAULTS[key] ?? null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/** Reads and validates a setting; falls back to the default when stored data is invalid. */
export async function getSetting<T>(db: DbAdapter, key: string, schema: z.ZodType<T>): Promise<T> {
  const raw = await getRawSetting(db, key);
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return schema.parse(SETTINGS_DEFAULTS[key]);
}

const UPSERT = `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;

export async function setSetting(db: DbAdapter, key: string, value: unknown): Promise<void> {
  await db.execute(UPSERT, [key, JSON.stringify(value)]);
}

/** Saves several settings in one transaction and records one audit entry with the before/after values. */
export async function saveSettings(db: DbAdapter, values: Record<string, unknown>, summary: string): Promise<void> {
  const keys = Object.keys(values);
  const before: Record<string, unknown> = {};
  for (const k of keys) before[k] = await getRawSetting(db, k);
  const changed = keys.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(values[k]));
  if (!changed.length) return;
  await db.transaction([
    ...changed.map((k) => ({ sql: UPSERT, params: [k, JSON.stringify(values[k])] })),
    {
      sql: "INSERT INTO audit_logs (entity_type, entity_id, operation, summary, changes) VALUES ('settings', NULL, 'update', ?, ?)",
      params: [summary, JSON.stringify(Object.fromEntries(changed.map((k) => [k, { from: before[k], to: values[k] }])))],
    },
  ]);
}

export async function deleteSetting(db: DbAdapter, key: string): Promise<void> {
  await db.execute('DELETE FROM settings WHERE key = ?', [key]);
}
