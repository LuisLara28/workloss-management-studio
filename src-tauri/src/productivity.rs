//! Read-only access to the Cognos "Productivity Reports" folder chosen by the user.
//!
//! The webview never gets a general file reader: it can list names under the chosen folder (no symlinks, bounded
//! depth and count) and read only `manifest.json` and `.csv` files inside the five source folders. Every read is
//! re-checked against the canonical root, so a link or `..` segment cannot leave it. Nothing is ever written there.

use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};

/// The five Cognos source folders. Only these can be read; others (Diagnostics, Quarantine) are listed by name so the
/// app can show why they are ignored.
pub const SOURCE_FOLDERS: [&str; 5] = ["oee", "events", "inspection", "rolls", "setup"];
/// Deepest level listed below the root (Quarantine/oee/<period>/<stamp>/<file> is level 5).
pub const MAX_DEPTH: usize = 6;
/// Listing stops after this many entries, which protects against a root chosen by mistake (a whole drive).
pub const MAX_ENTRIES: usize = 20_000;
/// Largest file the app will read (the biggest Cognos export is about 20 MB).
pub const MAX_FILE_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Debug, Serialize, PartialEq)]
pub struct FileEntry {
    /// Relative to the root with forward slashes.
    pub path: String,
    pub size: u64,
}

fn canonical_root(root: &str) -> Result<PathBuf, String> {
    let path = Path::new(root);
    if root.trim().is_empty() || !path.is_absolute() {
        return Err("Choose the Productivity Reports folder in Settings first".into());
    }
    let canonical = fs::canonicalize(path).map_err(|_| format!("The folder {root} cannot be opened"))?;
    if !canonical.is_dir() {
        return Err(format!("{root} is not a folder"));
    }
    Ok(canonical)
}

/// Lists files under `root`, skipping symbolic links, up to `MAX_DEPTH` levels and `MAX_ENTRIES` entries.
pub fn list(root: &str) -> Result<Vec<FileEntry>, String> {
    let base = canonical_root(root)?;
    let mut out = Vec::new();
    let mut stack: Vec<(PathBuf, String, usize)> = vec![(base, String::new(), 0)];
    while let Some((dir, rel, depth)) = stack.pop() {
        let mut entries: Vec<_> = fs::read_dir(&dir).map_err(|e| format!("{}: {e}", dir.display()))?.flatten().collect();
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let Ok(name) = entry.file_name().into_string() else { continue };
            let Ok(meta) = entry.path().symlink_metadata() else { continue };
            if meta.file_type().is_symlink() {
                continue;
            }
            let child = if rel.is_empty() { name } else { format!("{rel}/{name}") };
            if meta.is_dir() {
                if depth + 1 < MAX_DEPTH {
                    stack.push((entry.path(), child, depth + 1));
                }
            } else if meta.is_file() {
                if out.len() >= MAX_ENTRIES {
                    return Err(format!("The folder has more than {MAX_ENTRIES} files; choose the Productivity Reports folder itself"));
                }
                out.push(FileEntry { path: child, size: meta.len() });
            }
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

/// Checks a relative path the app wants to read: forward slashes, plain segments, a source folder first, and a
/// manifest or CSV file last.
pub fn readable_relative(rel: &str) -> Result<PathBuf, String> {
    if rel.is_empty() || rel.contains('\\') || rel.contains('\0') {
        return Err("invalid path".into());
    }
    let parts: Vec<&str> = rel.split('/').collect();
    if parts.iter().any(|p| p.is_empty() || *p == "." || *p == "..") {
        return Err("invalid path".into());
    }
    let path: PathBuf = parts.iter().collect();
    if path.is_absolute() || path.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err("invalid path".into());
    }
    let top = parts[0].to_ascii_lowercase();
    if parts.len() < 2 || !SOURCE_FOLDERS.contains(&top.as_str()) {
        return Err("only the five source folders can be read".into());
    }
    let name = parts[parts.len() - 1].to_ascii_lowercase();
    if name != "manifest.json" && !name.ends_with(".csv") {
        return Err("only manifest.json and .csv files can be read".into());
    }
    Ok(path)
}

/// Reads one manifest or CSV file inside the root. A missing file returns the error "not found".
pub fn read(root: &str, rel: &str) -> Result<Vec<u8>, String> {
    let base = canonical_root(root)?;
    let relative = readable_relative(rel)?;
    let joined = base.join(relative);
    let meta = match joined.symlink_metadata() {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err("not found".into()),
        Err(e) => return Err(e.to_string()),
    };
    if meta.file_type().is_symlink() || !meta.is_file() {
        return Err("not a regular file".into());
    }
    let canonical = fs::canonicalize(&joined).map_err(|e| e.to_string())?;
    if !canonical.starts_with(&base) {
        return Err("the file is outside the chosen folder".into());
    }
    if meta.len() > MAX_FILE_BYTES {
        return Err(format!("{rel} is larger than {} MB", MAX_FILE_BYTES / 1024 / 1024));
    }
    fs::read(&canonical).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("wms-prod-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn put(root: &Path, rel: &str, body: &[u8]) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, body).unwrap();
    }

    #[test]
    fn lists_relative_forward_slash_paths_with_sizes() {
        let root = temp_root("list");
        put(&root, "oee/2026-09-01_2026-09-30/a/manifest.json", b"{}");
        put(&root, "oee/2026-09-01_2026-09-30/a/oee.csv", b"12345");
        put(&root, "Quarantine/oee/p/s/oee.csv", b"x");
        put(&root, "a/b/c/d/e/f/g/too-deep.csv", b"x");
        let files = list(root.to_str().unwrap()).unwrap();
        let paths: Vec<_> = files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, vec!["Quarantine/oee/p/s/oee.csv", "oee/2026-09-01_2026-09-30/a/manifest.json", "oee/2026-09-01_2026-09-30/a/oee.csv"]);
        assert_eq!(files[2].size, 5);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn reads_only_manifests_and_csv_inside_the_source_folders() {
        let root = temp_root("read");
        put(&root, "oee/p/a/manifest.json", b"{\"ok\":1}");
        put(&root, "oee/p/a/oee.csv", b"\xff\xfe");
        put(&root, "Diagnostics/oee.json", b"{}");
        put(&root, "oee/p/a/notes.txt", b"x");
        let r = root.to_str().unwrap();
        assert_eq!(read(r, "oee/p/a/manifest.json").unwrap(), b"{\"ok\":1}");
        assert_eq!(read(r, "oee/p/a/oee.csv").unwrap(), b"\xff\xfe");
        assert_eq!(read(r, "oee/p/a/missing.csv").unwrap_err(), "not found");
        assert!(read(r, "Diagnostics/oee.json").is_err());
        assert!(read(r, "oee/p/a/notes.txt").is_err());
        assert!(read(r, "oee/../Diagnostics/manifest.json").is_err());
        assert!(read(r, "/etc/passwd.csv").is_err());
        assert!(read(r, "oee\\p\\a\\oee.csv").is_err());
        assert!(read(r, "oee/./p/a/oee.csv").is_err());
        assert!(read("relative/folder", "oee/p/a/oee.csv").is_err());
        assert!(read("", "oee/p/a/oee.csv").is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn never_follows_symbolic_links() {
        let root = temp_root("link");
        let outside = temp_root("outside");
        put(&outside, "secret.csv", b"secret");
        put(&root, "oee/p/a/manifest.json", b"{}");
        std::os::unix::fs::symlink(outside.join("secret.csv"), root.join("oee/p/a/oee.csv")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("events")).unwrap();
        let r = root.to_str().unwrap();
        let paths: Vec<_> = list(r).unwrap().into_iter().map(|f| f.path).collect();
        assert_eq!(paths, vec!["oee/p/a/manifest.json"]);
        assert!(read(r, "oee/p/a/oee.csv").is_err());
        assert!(read(r, "events/secret.csv").is_err());
        fs::remove_dir_all(root).unwrap();
        fs::remove_dir_all(outside).unwrap();
    }
}
