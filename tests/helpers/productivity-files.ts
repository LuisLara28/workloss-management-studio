import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { isSafeRelative, type FileEntry, type ProductivityFiles } from '@/services/productivity/files';

/** The Productivity Reports folder on disk, as the desktop commands expose it: relative paths, read-only. */
export function diskFiles(root: string): ProductivityFiles {
  const walk = (dir: string, depth: number, out: FileEntry[]) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        if (depth < 6) walk(full, depth + 1, out);
      } else out.push({ path: relative(root, full).split(sep).join('/'), size: st.size });
    }
    return out;
  };
  return {
    label: root,
    async list() {
      return walk(root, 0, []);
    },
    async read(path: string) {
      if (!isSafeRelative(path)) return null;
      try {
        return new Uint8Array(readFileSync(join(root, ...path.split('/'))));
      } catch {
        return null;
      }
    },
  };
}
