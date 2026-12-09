import type { MediaRef } from './prefs';

/**
 * Custom background media (MP4, WebM or an image) kept on this computer in the webview's IndexedDB: no upload, no
 * network, no file access beyond the file the user picks. Only a reference (id, name, type, size) goes into the
 * settings; the bytes stay here.
 */
const DB = 'wms-media';
const STORE = 'backgrounds';
export const MAX_MEDIA_BYTES = 300 * 1024 * 1024;
export const MEDIA_TYPES: Record<string, MediaRef['kind']> = {
  'video/mp4': 'video',
  'video/webm': 'video',
  'image/png': 'image',
  'image/jpeg': 'image',
  'image/webp': 'image',
};

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('The media store could not be opened'));
  });
}
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = run(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error ?? new Error('Media store error'));
      t.onabort = () => reject(t.error ?? new Error('Media store aborted'));
    });
  } finally {
    db.close();
  }
}

/** Checks the file and stores it; returns the reference to keep in the settings. */
export async function saveMedia(file: File): Promise<MediaRef> {
  const kind = MEDIA_TYPES[file.type];
  if (!kind) throw new Error('Use an MP4 or WebM video, or a PNG, JPEG or WebP image.');
  if (file.size > MAX_MEDIA_BYTES) throw new Error(`The file is larger than ${MAX_MEDIA_BYTES / 1024 / 1024} MB.`);
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await tx('readwrite', (s) => s.put(file, id));
  return { id, name: file.name, kind, mime: file.type, size: file.size };
}
export async function loadMedia(id: string): Promise<Blob | null> {
  const v = await tx<unknown>('readonly', (s) => s.get(id));
  return v instanceof Blob ? v : null;
}
export async function deleteMedia(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
}
