import { CONTRACTS, SOURCE_IDS, type SourceId } from './contracts';

/**
 * Read-only access to the Productivity Reports folder. The desktop app reads through two Rust commands that stay
 * inside the chosen folder; the browser preview reads a folder picked with the file input; tests read the disk.
 */
export interface FileEntry {
  /** Path relative to the root, forward slashes. */
  path: string;
  size: number;
}

export interface ProductivityFiles {
  /** A short description of where files come from (the folder path on the desktop). */
  readonly label: string;
  list(): Promise<FileEntry[]>;
  read(path: string): Promise<Uint8Array | null>;
}

/** Relative path that cannot leave the root: no drive, no leading slash, no "." or ".." segments, no backslashes. */
export function isSafeRelative(path: string): boolean {
  if (!path || path.includes('\\') || path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.includes('\0')) return false;
  return path.split('/').every((s) => s !== '' && s !== '.' && s !== '..');
}

export interface Candidate {
  source: SourceId;
  /** Folder of the manifest relative to the root, e.g. oee/2026-11-01_2026-11-30/20261208_112953_6414ef21. */
  folder: string;
  manifestPath: string;
}

export interface Ignored {
  path: string;
  reason: string;
}

const TEMP = /(^~\$|\.tmp$|\.part$|\.crdownload$|^\.)/i;

/**
 * Finds manifest.json files only under the five source folders (any depth). Diagnostics, Quarantine,
 * rejection.json, temporary files and unknown folders are ignored; files without a manifest are never imported.
 */
export function discover(entries: FileEntry[]): { candidates: Candidate[]; ignored: Ignored[] } {
  const candidates: Candidate[] = [];
  const ignored: Ignored[] = [];
  const byFolder = new Map<string, string>();
  for (const e of entries) {
    if (!isSafeRelative(e.path)) {
      ignored.push({ path: e.path, reason: 'Unsafe path' });
      continue;
    }
    const parts = e.path.split('/');
    const top = parts[0]!;
    const name = parts[parts.length - 1]!;
    const source = SOURCE_IDS.find((s) => CONTRACTS[s].folder.toLowerCase() === top.toLowerCase());
    if (!source) {
      ignored.push({ path: e.path, reason: /^(diagnostics|quarantine)$/i.test(top) ? `${top} is never imported` : 'Not a productivity source folder' });
      continue;
    }
    if (TEMP.test(name)) {
      ignored.push({ path: e.path, reason: 'Temporary file' });
      continue;
    }
    if (name.toLowerCase() === 'rejection.json') {
      ignored.push({ path: e.path, reason: 'Rejection note from the downloader' });
      continue;
    }
    if (name === 'manifest.json' && parts.length >= 2) {
      const folder = parts.slice(0, -1).join('/');
      byFolder.set(folder, e.path);
      candidates.push({ source, folder, manifestPath: e.path });
    }
  }
  for (const e of entries) {
    if (!isSafeRelative(e.path)) continue;
    const folder = e.path.split('/').slice(0, -1).join('/');
    const top = e.path.split('/')[0]!;
    if (SOURCE_IDS.some((s) => CONTRACTS[s].folder.toLowerCase() === top.toLowerCase()) && !e.path.endsWith('manifest.json') && !byFolder.has(folder) && !/rejection\.json$/i.test(e.path) && !TEMP.test(e.path.split('/').pop()!)) {
      ignored.push({ path: e.path, reason: 'No manifest.json beside it: not imported' });
    }
  }
  candidates.sort((a, b) => a.folder.localeCompare(b.folder));
  return { candidates, ignored };
}

/** SHA-256 of the bytes as lowercase hex (WebCrypto: the webview and Node 22 both provide it). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Desktop: the Rust commands productivity_list / productivity_read (src-tauri/src/lib.rs), confined to the root. */
export function desktopFiles(root: string): ProductivityFiles {
  return {
    label: root,
    async list() {
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<FileEntry[]>('productivity_list', { root });
    },
    async read(path: string) {
      if (!isSafeRelative(path)) return null;
      const { invoke } = await import('@tauri-apps/api/core');
      try {
        const buf = await invoke<ArrayBuffer | number[]>('productivity_read', { root, path });
        return buf instanceof ArrayBuffer ? new Uint8Array(buf) : Uint8Array.from(buf);
      } catch (e) {
        if (String(e).includes('not found')) return null;
        throw e;
      }
    },
  };
}

/** Browser preview: the files of a folder chosen with <input webkitdirectory>, relative to the chosen folder. */
export function pickedFiles(files: File[]): ProductivityFiles {
  const strip = (p: string) => p.split('/').slice(1).join('/');
  const map = new Map(files.map((f) => [strip((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name), f]));
  const root = files[0] ? ((files[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? '').split('/')[0] ?? 'Selected folder' : 'Selected folder';
  return {
    label: root,
    async list() {
      return [...map].map(([path, f]) => ({ path, size: f.size }));
    },
    async read(path: string) {
      const f = map.get(path);
      return f ? new Uint8Array(await f.arrayBuffer()) : null;
    },
  };
}
