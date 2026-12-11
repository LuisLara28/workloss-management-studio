#!/usr/bin/env node
// Writes wms-update.json next to a Windows installer so the installed app can offer it in Settings › Updates.
//   node scripts/update-manifest.mjs "<folder>/Workloss Management Studio_1.11.0_x64-setup.exe" [--channel development]
// Version comes from package.json, notes from the matching section of RELEASE_NOTES.md (markdown markers removed).
// Only the installer's SHA-256 and public release text go in the manifest: no keys, tokens or plant data.
import { createHash } from 'node:crypto';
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

export async function buildManifest(installer, { channel = 'stable', root = process.cwd() } = {}) {
  if (!/\.exe$/i.test(installer)) throw new Error('The installer must be an .exe file.');
  if (!statSync(installer).isFile()) throw new Error(`${installer} is not a file.`);
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const { date, notes } = releaseNotes(readFileSync(join(root, 'RELEASE_NOTES.md'), 'utf8'), version);
  return { product: 'workloss-management-studio', version, channel, installer: basename(installer), sha256: await sha256(installer), date, notes };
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
  const m = await buildManifest(installer, { channel });
  const out = join(dirname(installer), 'wms-update.json');
  writeFileSync(out, JSON.stringify(m, null, 2) + '\n');
  console.log(`${out}\n${m.version} (${m.channel}) sha256 ${m.sha256}`);
}
