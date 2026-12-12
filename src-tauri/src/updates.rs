//! In-app updates from a folder the user chooses (a shared drive or a local folder), with no server and no tokens.
//!
//! A release is an NSIS installer next to a manifest `wms-update.json`:
//! `{ "product": "workloss-management-studio", "version": "1.11.0", "channel": "stable", "installer": "...-setup.exe",
//!    "sha256": "<hex>", "date": "2026-12-11", "notes": "..." }`.
//! The folder and its direct subfolders are scanned. Installing re-reads the manifest (nothing the page sends is trusted
//! beyond the folder, channel and version), copies the installer into the app's own staging folder, checks the SHA-256
//! of that copy, saves a database backup and runs the copy in passive update mode (`/P /UPDATE /R`: progress window,
//! no questions, the app reopens when done).
//!
//! From 1.14.0 a manifest must also carry an Ed25519 `signature` over its fields, made with the release key, which
//! never leaves the machine that builds releases (only the public key is compiled in). With the SHA-256 of the
//! installer inside the signed text, a manifest or installer written into the folder by anyone else is refused.
//! See docs/UPDATES.md (also for what to do if the signing key is lost).

use base64::Engine;
use ed25519_dalek::{Signature, VerifyingKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

pub const PRODUCT: &str = "workloss-management-studio";
pub const MANIFEST: &str = "wms-update.json";

/// Public keys of the release signing key (base64 of the 32-byte Ed25519 key). More than one allows a key change.
pub const RELEASE_KEYS: &[&str] = &["W7U8hntXN4v5d5IuOnlNZ+Cm8RDPjyr21Xxyqruw06M="];

pub fn release_keys() -> Vec<VerifyingKey> {
    RELEASE_KEYS
        .iter()
        .filter_map(|k| base64::engine::general_purpose::STANDARD.decode(k).ok())
        .filter_map(|b| <[u8; 32]>::try_from(b.as_slice()).ok())
        .filter_map(|b| VerifyingKey::from_bytes(&b).ok())
        .collect()
}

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
    /// Database version the release migrates to (number of migrations), for the update dialog.
    #[serde(default)]
    schema: Option<u32>,
    #[serde(default)]
    signature: Option<String>,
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
    pub schema: Option<u32>,
}

/// The exact text that is signed: every field the app trusts or shows, one per line, notes last.
pub fn signed_text(product: &str, version: &str, channel: &str, installer: &str, sha256: &str, date: Option<&str>, schema: Option<u32>, notes: &str) -> String {
    format!(
        "wms-update-v1\n{product}\n{version}\n{channel}\n{installer}\n{}\n{}\n{}\n{notes}",
        sha256.to_ascii_lowercase(),
        date.unwrap_or(""),
        schema.map(|v| v.to_string()).unwrap_or_default()
    )
}

fn signature_ok(m: &Manifest, keys: &[VerifyingKey]) -> Result<(), String> {
    let sig = m.signature.as_deref().ok_or("not signed with the release key (manifests from 1.14.0 on must be signed)")?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(sig.trim()).map_err(|_| "signature is not valid base64".to_string())?;
    let sig = Signature::from_slice(&bytes).map_err(|_| "signature has the wrong length".to_string())?;
    let text = signed_text(&m.product, m.version.trim(), &m.channel, &m.installer, m.sha256.trim(), m.date.as_deref(), m.schema, m.notes.as_deref().unwrap_or(""));
    if keys.iter().any(|k| k.verify_strict(text.as_bytes(), &sig).is_ok()) {
        Ok(())
    } else {
        Err("signature does not match the release key (the manifest or installer was changed, or it was signed by someone else)".into())
    }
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
fn accept(path: &Path, m: &Manifest, keys: &[VerifyingKey]) -> Result<Release, String> {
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
    signature_ok(m, keys)?;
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
        schema: m.schema,
    })
}

pub fn check(root: &Path, current: &str, channel: &str) -> Result<CheckResult, String> {
    check_with(root, current, channel, &release_keys())
}

pub fn check_with(root: &Path, current: &str, channel: &str, keys: &[VerifyingKey]) -> Result<CheckResult, String> {
    let now = Version::parse(current).ok_or("the installed version is not a valid version")?;
    let mut available: Vec<(Version, Release)> = Vec::new();
    let mut rejected = Vec::new();
    for path in manifests(root)? {
        let label = path.parent().map(|p| p.display().to_string()).unwrap_or_default();
        match read_manifest(&path).and_then(|m| accept(&path, &m, keys)) {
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
    stage_with(root, current, channel, version, staging, &release_keys())
}

pub fn stage_with(root: &Path, current: &str, channel: &str, version: &str, staging: &Path, keys: &[VerifyingKey]) -> Result<PathBuf, String> {
    let wanted = Version::parse(version).ok_or("invalid version")?;
    let now = Version::parse(current).ok_or("the installed version is not a valid version")?;
    if wanted <= now {
        return Err(format!("{version} is not newer than the installed {current}"));
    }
    let (path, m) = manifests(root)?
        .into_iter()
        .filter_map(|p| read_manifest(&p).ok().map(|m| (p, m)))
        .find(|(p, m)| accept(p, m, keys).is_ok() && Version::parse(&m.version).as_ref() == Some(&wanted) && channel_ok(&m.channel, channel))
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

    use ed25519_dalek::{Signer, SigningKey};

    /// A test-only key (the real release key is never in the repository).
    fn test_key() -> SigningKey {
        SigningKey::from_bytes(&[7u8; 32])
    }

    fn release_signed(dir: &Path, version: &str, channel: &str, body: &[u8], sha: Option<&str>, key: Option<&SigningKey>) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join("setup.exe"), body).unwrap();
        let hash = sha.map(str::to_string).unwrap_or_else(|| sha256_file(&dir.join("setup.exe")).unwrap());
        let mut m = serde_json::json!({ "product": PRODUCT, "version": version, "channel": channel, "installer": "setup.exe", "sha256": hash, "notes": "n", "schema": 19 });
        if let Some(k) = key {
            let text = signed_text(PRODUCT, version, channel, "setup.exe", &hash, None, Some(19), "n");
            m["signature"] = serde_json::Value::String(base64::engine::general_purpose::STANDARD.encode(k.sign(text.as_bytes()).to_bytes()));
        }
        fs::write(dir.join(MANIFEST), m.to_string()).unwrap();
    }
    fn release(dir: &Path, version: &str, channel: &str, body: &[u8], sha: Option<&str>) {
        release_signed(dir, version, channel, body, sha, Some(&test_key()));
    }

    /// Signature made by scripts/update-manifest.mjs (Node) with the test key: both sides sign the same text.
    #[test]
    fn verifies_a_manifest_signed_by_the_release_script() {
        let m: Manifest = serde_json::from_value(serde_json::json!({
            "product": PRODUCT, "version": "1.14.0", "channel": "stable", "installer": "setup.exe", "sha256": "AB".repeat(32),
            "date": "2026-12-12", "schema": 19, "notes": "Line one\nLine two — ü",
            "signature": "TlV0t2CUkTm0aRf3TvjVUa7s2WQRiYe6xyoOy6eBO9zHzY5h9+Hj5O8xSLq+DcuuTChIx8AXWFFPzZJqFpiRCA==" })).unwrap();
        assert!(signature_ok(&m, &[test_key().verifying_key()]).is_ok());
    }

    #[test]
    fn the_compiled_release_key_is_valid() {
        assert_eq!(release_keys().len(), RELEASE_KEYS.len());
    }

    #[test]
    fn finds_newer_releases_and_verifies_the_staged_copy() {
        let keys = [test_key().verifying_key()];
        let root = std::env::temp_dir().join(format!("wms-upd-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        release(&root.join("instalador-1.10.0"), "1.10.0", "stable", b"old", None);
        release(&root.join("instalador-1.11.0"), "1.11.0", "stable", b"new", None);
        release(&root.join("dev"), "1.12.0-dev.1", "development", b"dev", None);
        release(&root.join("bad"), "1.13.0", "stable", b"tampered", Some(&"0".repeat(64)));
        fs::create_dir_all(root.join("broken")).unwrap();
        fs::write(root.join("broken").join(MANIFEST), "{ not json").unwrap();

        let r = check_with(&root, "1.10.0", "stable", &keys).unwrap();
        assert_eq!(r.available.iter().map(|a| a.version.as_str()).collect::<Vec<_>>(), ["1.13.0", "1.11.0"]);
        assert_eq!(r.available[0].schema, Some(19));
        assert_eq!(r.rejected.len(), 1);
        let d = check_with(&root, "1.10.0", "development", &keys).unwrap();
        assert_eq!(d.available.iter().map(|a| a.version.as_str()).collect::<Vec<_>>(), ["1.13.0", "1.12.0-dev.1", "1.11.0"]);

        let staging = root.join("staging");
        let ok = stage_with(&root, "1.10.0", "stable", "1.11.0", &staging, &keys).unwrap();
        assert_eq!(fs::read(&ok).unwrap(), b"new");
        let bad = stage_with(&root, "1.10.0", "stable", "1.13.0", &staging, &keys).unwrap_err();
        assert!(bad.contains("does not match"), "{bad}");
        assert!(!staging.join("setup.exe").exists());
        assert!(stage_with(&root, "1.10.0", "stable", "1.12.0-dev.1", &staging, &keys).is_err());
        assert!(stage_with(&root, "1.11.0", "stable", "1.10.0", &staging, &keys).is_err());
        // With the real release key none of these test releases is accepted.
        assert!(check(&root, "1.10.0", "stable").unwrap().available.is_empty());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn refuses_unsigned_changed_or_foreign_manifests() {
        let keys = [test_key().verifying_key()];
        let root = std::env::temp_dir().join(format!("wms-sig-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        release_signed(&root.join("unsigned"), "1.14.0", "stable", b"a", None, None);
        release_signed(&root.join("foreign"), "1.15.0", "stable", b"b", None, Some(&SigningKey::from_bytes(&[9u8; 32])));
        release(&root.join("edited"), "1.16.0", "stable", b"c", None);
        // Someone changes the notes (or the version, or swaps installer and hash) after signing.
        let p = root.join("edited").join(MANIFEST);
        let mut m: serde_json::Value = serde_json::from_str(&fs::read_to_string(&p).unwrap()).unwrap();
        m["notes"] = "Run this urgent patch".into();
        fs::write(&p, m.to_string()).unwrap();
        let r = check_with(&root, "1.13.0", "stable", &keys).unwrap();
        assert!(r.available.is_empty());
        assert_eq!(r.rejected.len(), 3);
        assert!(r.rejected.iter().any(|e| e.contains("not signed")));
        assert!(r.rejected.iter().filter(|e| e.contains("does not match the release key")).count() == 2);
        let _ = fs::remove_dir_all(&root);
    }
}
