import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_UPDATE_SETTINGS, UpdateSettingsSchema, sizeText } from '@/services/updates';
// @ts-expect-error plain ESM release script without types
import { buildManifest, releaseNotes } from '../scripts/update-manifest.mjs';

describe('in-app updates', () => {
  it('stores folder, channel and start-up check with safe defaults', () => {
    expect(DEFAULT_UPDATE_SETTINGS).toEqual({ folder: '', channel: 'stable', checkOnStart: true });
    expect(UpdateSettingsSchema.safeParse({ channel: 'nightly' }).success).toBe(false);
    expect(UpdateSettingsSchema.parse({ folder: 'D:\\Releases' }).channel).toBe('stable');
    expect(sizeText(4_200_000)).toBe('4.0 MB');
  });

  it('takes the release notes of the version as plain text', () => {
    const md = '# Release notes\n\n## 1.11.0 — 2026-12-11 (branch x)\n\n- **Updates**: install from `Settings`,\n  without downloads.\n- Two\n\n## 1.10.0 — 2026-12-10\n\n- Old\n';
    const r = releaseNotes(md, '1.11.0');
    expect(r.date).toBe('2026-12-11');
    expect(r.notes).toBe('- Updates: install from Settings, without downloads.\n- Two');
    expect(releaseNotes(md, '9.9.9')).toEqual({ date: null, notes: '' });
  });

  it('writes a manifest with the installer name and its SHA-256', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wms-manifest-'));
    const exe = join(dir, 'Workloss Management Studio_9.0.0_x64-setup.exe');
    writeFileSync(exe, 'abc');
    const m = await buildManifest(exe, { channel: 'development' });
    expect(m).toMatchObject({ product: 'workloss-management-studio', channel: 'development', installer: 'Workloss Management Studio_9.0.0_x64-setup.exe' });
    expect(m.sha256).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    await expect(buildManifest(join(dir, 'notes.txt'))).rejects.toThrow('.exe');
  });
});
