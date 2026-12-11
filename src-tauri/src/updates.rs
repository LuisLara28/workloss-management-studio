//! In-app updates from a folder the user chooses (a shared drive or a local folder), with no server and no tokens.
//!
//! A release is an NSIS installer next to a manifest `wms-update.json`:
//! `{ "product": "workloss-management-studio", "version": "1.11.0", "channel": "stable", "installer": "...-setup.exe",
//!    "sha256": "<hex>", "date": "2026-12-11", "notes": "..." }`.
//! The folder and its direct subfolders are scanned. Installing re-reads the manifest (nothing the page sends is trusted
//! beyond the folder, channel and version), copies the installer into the app's own staging folder, checks the SHA-256
//! of that copy, saves a database backup and runs the copy in passive update mode (`/P /UPDATE /R`: progress window,
//! no questions, the app reopens when done). The SHA-256 protects against damaged or swapped files in the folder; it is
//! not a code signature (see docs/UPDATES.md).

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

pub const PRODUCT: &str = "workloss-management-studio";
pub const MANIFEST: &str = "wms-update.json";

#[derive(Debug, Deserialize)]
struct Manifest {
    product: String,
    version: String,
    #[serde(default = "stable")]
    channel: String,
    installer: String,
    sha256: String,
    #[serde(default)]
    date: Option<String>,
    #[serde(default)]
    notes: Option<String>,
}
fn stable() -> String {
    "stable".into()
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    pub version: String,
    pub channel: String,
    pub date: Option<String>,
    pub notes: String,
    pub installer: String,
    pub size: u64,
    pub folder: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckResult {
    pub current: String,
    /// Newer releases for the channel, newest first.
    pub available: Vec<Release>,
    /// Manifests that were found but not accepted, with the reason (shown so a bad release does not fail silently).
    pub rejected: Vec<String>,
}

/// Semantic version: numbers plus an optional pre-release tag ("1.11.0-dev.2"). A release sorts above its pre-releases.
#[derive(Debug, PartialEq, Eq)]
pub struct Version {
    nums: [u64; 3],
    pre: Option<Vec<String>>,
}

impl Version {
    pub fn parse(s: &str) -> Option<Self> {
        let s = s.trim().trim_start_matches('v');
        let s = s.split('+').next()?;
        let (core, pre) = match s.split_once('-') {
            Some((c, p)) if !p.is_empty() => (c, Some(p.split('.').map(str::to_string).collect::<Vec<_>>())),
            Some(_) => return None,
            None => (s, None),
        };
        let parts: Vec<&str> = core.split('.').collect();
        if parts.len() != 3 {
            return None;
        }
        let mut nums = [0u64; 3];
        for (i, p) in parts.iter().enumerate() {
            if p.is_empty() || !p.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            nums[i] = p.parse().ok()?;
        }
        Some(Version { nums, pre })
    }
}

impl PartialOrd for Version {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Version {
    fn cmp(&self, other: &Self) -> Ordering {
        self.nums.cmp(&other.nums).then_with(|| match (&self.pre, &other.pre) {
            (None, None) => Ordering::Equal,
            (None, Some(_)) => Ordering::Greater,
            (Some(_), None) => Ordering::Less,
            (Some(a), Some(b)) => {
                for (x, y) in a.iter().zip(b.iter()) {
                    let o = match (x.parse::<u64>(), y.parse::<u64>()) {
                        (Ok(m), Ok(n)) => m.cmp(&n),
                        (Ok(_), Err(_)) => Ordering::Less,
                        (Err(_), Ok(_)) => Ordering::Greater,
                        _ => x.cmp(y),
                    };
                    if o != Ordering::Equal {
                        return o;
                    }
                }
                a.len().cmp(&b.len())
            }
        })
    }
}

fn channel_ok(manifest_channel: &str, wanted: &str) -> bool {
    match wanted {
        // The development channel also sees stable releases, so a tester is never stuck on an older build.
        "development" => manifest_channel == "stable" || manifest_channel == "development",
        _ => manifest_channel == "stable",
    }
}

/// Installer names are plain file names of an .exe in the manifest's own folder.
fn installer_name_ok(name: &str) -> bool {
    !name.is_empty()
        && !name.contains(['/', '\\', ':'])
        && !name.starts_with('.')
        && name.to_ascii_lowercase().ends_with(".exe")
}

fn manifests(root: &Path) -> Result<Vec<PathBuf>, String> {
    let meta = fs::metadata(root).map_err(|e| format!("The updates folder cannot be read: {e}"))?;
    if !meta.is_dir() {
        return Err("The updates folder is not a folder.".into());
    }
    let mut out = Vec::new();
    let direct = root.join(MANIFEST);
    if direct.is_file() {
        out.push(direct);
    }
    for entry in fs::read_dir(root).map_err(|e| e.to_string())?.flatten() {
        let Ok(kind) = entry.file_type() else { continue };
        // Only real subfolders: links could point anywhere.
        if kind.is_dir() && !kind.is_symlink() {
            let m = entry.path().join(MANIFEST);
            if m.is_file() {
                out.push(m);
            }
        }
    }
    Ok(out)
}

fn read_manifest(path: &Path) -> Result<Manifest, String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    if meta.len() > 256 * 1024 {
        return Err("manifest is larger than 256 KB".into());
    }
    let text = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| format!("not a valid manifest: {e}"))
}

/// Checks a manifest against the rules and returns the release it describes.
fn accept(path: &Path, m: &Manifest) -> Result<Release, String> {
    if m.product != PRODUCT {
        return Err(format!("product is \"{}\", not {PRODUCT}", m.product));
    }
    Version::parse(&m.version).ok_or_else(|| format!("version \"{}\" is not a valid version", m.version))?;
    if m.channel != "stable" && m.channel != "development" {
        return Err(format!("unknown channel \"{}\"", m.channel));
    }
    if !installer_name_ok(&m.installer) {
        return Err(format!("installer \"{}\" must be the name of an .exe file in the same folder", m.installer));
    }
    let sha = m.sha256.trim();
    if sha.len() != 64 || !sha.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("sha256 must be 64 hexadecimal characters".into());
    }
    let folder = path.parent().ok_or("manifest has no folder")?;
    let installer = folder.join(&m.installer);
    let meta = fs::symlink_metadata(&installer).map_err(|_| format!("installer {} is missing", m.installer))?;
    if !meta.is_file() {
        return Err(format!("installer {} is not a regular file", m.installer));
    }
    Ok(Release {
        version: m.version.trim().to_string(),
        channel: m.channel.clone(),
        date: m.date.clone(),
        notes: m.notes.clone().unwrap_or_default(),
        installer: m.installer.clone(),
        size: meta.len(),
        folder: folder.display().to_string(),
    })
}

pub fn check(root: &Path, current: &str, channel: &str) -> Result<CheckResult, String> {
    let now = Version::parse(current).ok_or("the installed version is not a valid version")?;
    let mut available: Vec<(Version, Release)> = Vec::new();
    let mut rejected = Vec::new();
    for path in manifests(root)? {
        let label = path.parent().map(|p| p.display().to_string()).unwrap_or_default();
        match read_manifest(&path).and_then(|m| accept(&path, &m)) {
            Ok(r) => {
                let v = Version::parse(&r.version).expect("accepted versions parse");
                if v > now && channel_ok(&r.channel, channel) && !available.iter().any(|(o, _)| *o == v) {
                    available.push((v, r));
                }
            }
            Err(e) => rejected.push(format!("{label}: {e}")),
        }
    }
    available.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(CheckResult { current: current.to_string(), available: available.into_iter().map(|(_, r)| r).collect(), rejected })
}

pub fn sha256_file(path: &Path) -> Result<String, String> {
    let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Finds the release again from disk, copies its installer into `staging` and checks the copy's SHA-256.
/// Returns the verified copy, ready to run.
pub fn stage(root: &Path, current: &str, channel: &str, version: &str, staging: &Path) -> Result<PathBuf, String> {
    let wanted = Version::parse(version).ok_or("invalid version")?;
    let now = Version::parse(current).ok_or("the installed version is not a valid version")?;
    if wanted <= now {
        return Err(format!("{version} is not newer than the installed {current}"));
    }
    let (path, m) = manifests(root)?
        .into_iter()
        .filter_map(|p| read_manifest(&p).ok().map(|m| (p, m)))
        .find(|(p, m)| accept(p, m).is_ok() && Version::parse(&m.version).as_ref() == Some(&wanted) && channel_ok(&m.channel, channel))
        .ok_or_else(|| format!("Release {version} is no longer in the updates folder."))?;
    let source = path.parent().ok_or("manifest has no folder")?.join(&m.installer);
    fs::create_dir_all(staging).map_err(|e| e.to_string())?;
    // Leftovers from an earlier attempt are removed first; only our own staging folder is touched.
    if let Ok(entries) = fs::read_dir(staging) {
        for e in entries.flatten() {
            if e.file_type().map(|t| t.is_file()).unwrap_or(false) {
                let _ = fs::remove_file(e.path());
            }
        }
    }
    let target = staging.join(&m.installer);
    fs::copy(&source, &target).map_err(|e| format!("The installer could not be copied: {e}"))?;
    let actual = sha256_file(&target)?;
    if !actual.eq_ignore_ascii_case(m.sha256.trim()) {
        let _ = fs::remove_file(&target);
        return Err(format!("The installer does not match its manifest (SHA-256 {actual}). It may be damaged or replaced; nothing was installed."));
    }
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(s: &str) -> Version {
        Version::parse(s).unwrap()
    }

    #[test]
    fn orders_versions_and_prereleases() {
        assert!(v("1.11.0") > v("1.10.0"));
        assert!(v("1.10.0") > v("1.9.0"));
        assert!(v("2.0.0") > v("1.99.99"));
        assert!(v("1.11.0") > v("1.11.0-dev.3"));
        assert!(v("1.11.0-dev.10") > v("1.11.0-dev.9"));
        assert!(v("1.11.0-dev.1") > v("1.10.0"));
        assert_eq!(v("v1.2.3"), v("1.2.3"));
        assert!(Version::parse("1.2").is_none());
        assert!(Version::parse("1.2.x").is_none());
        assert!(Version::parse("1.2.3-").is_none());
    }

    #[test]
    fn only_plain_exe_names_are_installers() {
        assert!(installer_name_ok("Workloss Management Studio_1.11.0_x64-setup.exe"));
        assert!(!installer_name_ok("../evil.exe"));
        assert!(!installer_name_ok("C:\\evil.exe"));
        assert!(!installer_name_ok("sub/evil.exe"));
        assert!(!installer_name_ok("notes.txt"));
    }

    #[test]
    fn channels() {
        assert!(channel_ok("stable", "stable"));
        assert!(!channel_ok("development", "stable"));
        assert!(channel_ok("stable", "development"));
        assert!(channel_ok("development", "development"));
    }

    fn release(dir: &Path, version: &str, channel: &str, body: &[u8], sha: Option<&str>) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join("setup.exe"), body).unwrap();
        let hash = sha.map(str::to_string).unwrap_or_else(|| sha256_file(&dir.join("setup.exe")).unwrap());
        let m = serde_json::json!({ "product": PRODUCT, "version": version, "channel": channel, "installer": "setup.exe", "sha256": hash, "notes": "n" });
        fs::write(dir.join(MANIFEST), m.to_string()).unwrap();
    }

    #[test]
    fn finds_newer_releases_and_verifies_the_staged_copy() {
        let root = std::env::temp_dir().join(format!("wms-upd-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        release(&root.join("instalador-1.10.0"), "1.10.0", "stable", b"old", None);
        release(&root.join("instalador-1.11.0"), "1.11.0", "stable", b"new", None);
        release(&root.join("dev"), "1.12.0-dev.1", "development", b"dev", None);
        release(&root.join("bad"), "1.13.0", "stable", b"tampered", Some(&"0".repeat(64)));
        fs::create_dir_all(root.join("broken")).unwrap();
        fs::write(root.join("broken").join(MANIFEST), "{ not json").unwrap();

        let r = check(&root, "1.10.0", "stable").unwrap();
        assert_eq!(r.available.iter().map(|a| a.version.as_str()).collect::<Vec<_>>(), ["1.13.0", "1.11.0"]);
        assert_eq!(r.rejected.len(), 1);
        let d = check(&root, "1.10.0", "development").unwrap();
        assert_eq!(d.available.iter().map(|a| a.version.as_str()).collect::<Vec<_>>(), ["1.13.0", "1.12.0-dev.1", "1.11.0"]);

        let staging = root.join("staging");
        let ok = stage(&root, "1.10.0", "stable", "1.11.0", &staging).unwrap();
        assert_eq!(fs::read(&ok).unwrap(), b"new");
        let bad = stage(&root, "1.10.0", "stable", "1.13.0", &staging).unwrap_err();
        assert!(bad.contains("does not match"), "{bad}");
        assert!(!staging.join("setup.exe").exists());
        assert!(stage(&root, "1.10.0", "stable", "1.12.0-dev.1", &staging).is_err());
        assert!(stage(&root, "1.11.0", "stable", "1.10.0", &staging).is_err());
        let _ = fs::remove_dir_all(&root);
    }
}
