#!/usr/bin/env node
// Writes wms-update.json next to a Windows installer so the installed app can offer it in Settings › Updates.
//   node scripts/update-manifest.mjs "<folder>/Workloss Management Studio_1.11.0_x64-setup.exe" [--channel development]
// Version comes from package.json, notes from the matching section of RELEASE_NOTES.md (markdown markers removed).
// Only the installer's SHA-256 and public release text go in the manifest: no keys, tokens or plant data.
// Signing: set WMS_SIGNING_KEY to the path of the Ed25519 release key (PEM, kept outside the repository). The app
// (1.14.0 and later) installs only manifests signed with that key. Without it the manifest is written unsigned and
// installed apps will list it as rejected.
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { createReadStream, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function releaseNotes(markdown, version) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(`## ${version} `) || l === `## ${version}`);
  if (start < 0) return { date: null, notes: '' };
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  const date = lines[start].match(/(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
  const body = lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
  // Plain text for the app: bold/code markers off, wrapped bullet lines joined back into one line each.
  const plain = body.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\n {2,}/g, ' ');
  return { date, notes: plain };
}

export function sha256(path) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(path).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

/** Same text as signed_text in src-tauri/src/updates.rs: every trusted or shown field, one per line, notes last. */
export function signedText(m) {
  return ['wms-update-v1', m.product, m.version.trim(), m.channel, m.installer, m.sha256.trim().toLowerCase(), m.date ?? '', m.schema == null ? '' : String(m.schema), m.notes ?? ''].join('\n');
}

export function signManifest(m, pem) {
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('The signing key must be an Ed25519 key.');
  return { ...m, signature: sign(null, Buffer.from(signedText(m), 'utf8'), key).toString('base64') };
}

/** Database version a build migrates to: the number of migrations registered in the app. */
export function schemaVersion(root) {
  const src = readFileSync(join(root, 'src/database/migrations/index.ts'), 'utf8');
  const list = src.match(/MIGRATIONS[^=]*=\s*\[([^\]]*)\]/)?.[1] ?? '';
  return (list.match(/migration\d{3}/g) ?? []).length || null;
}

export async function buildManifest(installer, { channel = 'stable', root = process.cwd() } = {}) {
  if (!/\.exe$/i.test(installer)) throw new Error('The installer must be an .exe file.');
  if (!statSync(installer).isFile()) throw new Error(`${installer} is not a file.`);
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const { date, notes } = releaseNotes(readFileSync(join(root, 'RELEASE_NOTES.md'), 'utf8'), version);
  return { product: 'workloss-management-studio', version, channel, installer: basename(installer), sha256: await sha256(installer), date, schema: schemaVersion(root), notes };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const installer = args.find((a) => !a.startsWith('--'));
  const ci = args.indexOf('--channel');
  const channel = ci >= 0 ? args[ci + 1] : 'stable';
  if (!installer || !['stable', 'development'].includes(channel)) {
    console.error('Usage: node scripts/update-manifest.mjs <installer.exe> [--channel stable|development]');
    process.exit(1);
  }
  let m = await buildManifest(installer, { channel });
  const keyPath = process.env.WMS_SIGNING_KEY;
  if (keyPath) m = signManifest(m, readFileSync(keyPath, 'utf8'));
  else console.warn('WMS_SIGNING_KEY is not set: the manifest is NOT signed and apps from 1.14.0 on will not install it.');
  const out = join(dirname(installer), 'wms-update.json');
  writeFileSync(out, JSON.stringify(m, null, 2) + '\n');
  console.log(`${out}\n${m.version} (${m.channel}) schema ${m.schema} sha256 ${m.sha256}${m.signature ? ' · signed' : ' · UNSIGNED'}`);
}
