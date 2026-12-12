import { invoke, isTauri } from '@tauri-apps/api/core';
import { z } from 'zod';
import { getDb } from '@/database/client';
import { getRawSetting, setSetting } from '@/repositories/settings.repo';

/**
 * In-app updates from a folder (docs/UPDATES.md). The desktop app reads release manifests (`wms-update.json`) in the
 * chosen folder and its direct subfolders; the Rust side re-checks every rule, verifies the installer's SHA-256,
 * backs up the database and runs the installer. No server, account, token or key is involved.
 */
export const UPDATE_SETTING_KEY = 'app.updates';

export const UpdateSettingsSchema = z.object({
  folder: z.string().default(''),
  channel: z.enum(['stable', 'development']).default('stable'),
  checkOnStart: z.boolean().default(true),
});
export type UpdateSettings = z.infer<typeof UpdateSettingsSchema>;
export const DEFAULT_UPDATE_SETTINGS: UpdateSettings = UpdateSettingsSchema.parse({});

export interface Release {
  version: string;
  channel: 'stable' | 'development';
  date: string | null;
  notes: string;
  installer: string;
  size: number;
  folder: string;
  /** Database version the release migrates to (null for releases made before 1.14.0). */
  schema: number | null;
}
export interface CheckResult {
  current: string;
  available: Release[];
  rejected: string[];
}

export const updatesAvailable = () => isTauri();

export async function loadUpdateSettings(): Promise<UpdateSettings> {
  const parsed = UpdateSettingsSchema.safeParse((await getRawSetting(await getDb(), UPDATE_SETTING_KEY)) ?? {});
  return parsed.success ? parsed.data : DEFAULT_UPDATE_SETTINGS;
}

export async function saveUpdateSettings(s: UpdateSettings): Promise<void> {
  await setSetting(await getDb(), UPDATE_SETTING_KEY, UpdateSettingsSchema.parse(s));
}

export async function checkForUpdates(s: Pick<UpdateSettings, 'folder' | 'channel'>): Promise<CheckResult> {
  if (!updatesAvailable()) throw new Error('Updates are installed by the desktop app.');
  if (!s.folder.trim()) throw new Error('Choose the updates folder first.');
  return invoke<CheckResult>('update_check', { folder: s.folder, channel: s.channel });
}

/** Verifies and starts the installer; the app closes and reopens on the new version. Returns the backup path. */
export async function installUpdate(s: Pick<UpdateSettings, 'folder' | 'channel'>, version: string): Promise<string> {
  return invoke<string>('update_install', { folder: s.folder, channel: s.channel, version });
}

export function sizeText(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
