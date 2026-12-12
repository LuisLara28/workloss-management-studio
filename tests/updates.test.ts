import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_UPDATE_SETTINGS, UpdateSettingsSchema, sizeText } from '@/services/updates';
// @ts-expect-error plain ESM release script without types
import { buildManifest, releaseNotes, schemaVersion, signManifest, signedText } from '../scripts/update-manifest.mjs';
import { generateKeyPairSync, verify } from 'node:crypto';
import { MIGRATIONS } from '@/database/migrations';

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

  it('records the database version the build migrates to', () => {
    expect(schemaVersion(process.cwd())).toBe(MIGRATIONS.length);
  });

  it('signs every trusted and shown field with the release key, so any change breaks the signature', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    const m = { product: 'workloss-management-studio', version: '1.14.0', channel: 'stable', installer: 'a.exe', sha256: 'AB'.repeat(32), date: '2026-12-12', schema: 19, notes: 'n' };
    const signed = signManifest(m, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const ok = (x: typeof m) => verify(null, Buffer.from(signedText(x)), publicKey, Buffer.from(signed.signature, 'base64'));
    expect(signedText(m).split('\n')).toEqual(['wms-update-v1', 'workloss-management-studio', '1.14.0', 'stable', 'a.exe', 'ab'.repeat(32), '2026-12-12', '19', 'n']);
    expect(ok(m)).toBe(true);
    for (const change of [{ version: '1.15.0' }, { notes: 'urgent' }, { sha256: 'CD'.repeat(32) }, { installer: 'b.exe' }, { schema: 20 }, { channel: 'development' }]) expect(ok({ ...m, ...change })).toBe(false);
    expect(() => signManifest(m, generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey.export({ type: 'pkcs8', format: 'pem' }))).toThrow('Ed25519');
  });
});
