---
name: wms-release
description: Prepare an explicitly requested Workloss Studio release with synchronized versions, tests, Windows installer, original-key signed update manifest, and secure publishing.
disable-model-invocation: true
---

# Release management — explicit user request only

Read docs/UPDATES.md, docs/REGRESSION.md and RELEASE_NOTES.md. Confirm the requested version, channel, commit, and destination folder. Check branch ancestry against the currently installed/accepted release; preserve all approved changes. Never release a development-only branch without approval.

1. Confirm the working tree and release scope. Sync version in package.json, package-lock.json (root entries), src-tauri/Cargo.toml, Cargo.lock (application entry) and tauri.conf.json. Document changes and migration impact in RELEASE_NOTES.md; don't increment for docs-only changes unless requested.
2. Run the wms-qa release gates; review skipped/failed tests and authorized exceptions. Build the Windows NSIS installer via the existing supported toolchain or .github/workflows/windows-installer.yml. Do not promise a successful installer without actual build output.
3. Use scripts/update-manifest.mjs with the original authorized Ed25519 release key via WMS_SIGNING_KEY. The key remains outside the repository and only in the authorized signing environment. Never print, read for display, copy, commit, send, rotate or expose it. If unavailable, stop and report the blocker; no unsigned release as a workaround and no trust-key bypass.
4. Verify manifest version, channel, schema, release notes, exact installer SHA-256, and signature against the app's trusted public key using the existing checks. Report results without any private-key data.
5. Place the matching exe and wms-update.json together in instalador-<version> under the configured local/shared updates folder, only if authorized and accessible. Keep previous releases. If destination is not accessible, provide the verified artifacts through the authorized delivery path; do not claim they were copied.
6. The app should offer it via Settings > Updates > Check for updates. On Windows verify upgrade over the previous version, automatic database backup, launch, data/prefs intact and new feature. Report separately whether this was actually tested.

No auto-merge, auto-tag, production deployment, key rotation or disabling signature checks. Ask for approval before changing trust or packaging behavior.
