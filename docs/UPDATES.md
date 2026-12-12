# Application updates

From 1.11.0 the installed app updates itself from a folder: **Settings › Updates**.

## How it works

1. A release is the NSIS installer plus a `wms-update.json` manifest in the same folder:

   ```json
   {
     "product": "workloss-management-studio",
     "version": "1.12.0",
     "channel": "stable",
     "installer": "Workloss Management Studio_1.12.0_x64-setup.exe",
     "sha256": "<64 hex characters>",
     "date": "2026-12-20",
     "schema": 19,
     "notes": "What changed, as plain text",
     "signature": "<base64 Ed25519 signature>"
   }
   ```

2. In Settings › Updates you choose the **updates folder** (a local folder or a shared drive). The folder itself and
   its direct subfolders are read, so releases can stay in their own folders (`instalador-1.12.0\`).
3. **Check for updates** (and, if enabled, a quiet check 4 s after the app starts) lists releases newer than the
   installed version for the chosen channel. Manifests that break a rule are listed as "not offered" with the reason.
4. **Install** does, in the desktop side (`src-tauri/src/updates.rs`), in this order:
   - reads the manifest again from disk (the page only says folder, channel and version);
   - copies the installer into the app's own staging folder (`%LOCALAPPDATA%\…\update-staging`) and checks the
     SHA-256 **of that copy**, so the file that runs is the file that was checked;
   - saves a database backup (`before-update-<version>-<time>.db` in the backups folder) and closes the database;
   - starts the copy with `/P /UPDATE /R` (progress window, no questions, the app opens again when it finishes) and
     closes the app.
   If any step before the start fails, nothing is installed and the app stays open with the reason.
5. From 1.14.0 a manifest is offered only if its `signature` is valid for the release key built into the app
   (`RELEASE_KEYS` in `updates.rs`). The signed text is every field the app trusts or shows (product, version,
   channel, installer name, SHA-256, date, schema, notes), so changing any of them, or swapping the installer and its
   hash, is refused. `schema` is the database version the release migrates to; the update card says whether the
   database will change (a backup is always made first).

## Channels

- **Stable**: releases with `"channel": "stable"`.
- **Development**: stable and `"channel": "development"` releases (for example `1.12.0-dev.2`). A stable `1.12.0` sorts
  above `1.12.0-dev.N`.

## Publishing a release

```bash
npm run tauri build            # or scripts/build-windows-on-linux.sh
WMS_SIGNING_KEY=~/.wms-release/release-signing-key.pem \
  node scripts/update-manifest.mjs "<path>/Workloss Management Studio_X_x64-setup.exe" [--channel development]
```

The script reads the version from `package.json`, the notes from that version's section of `RELEASE_NOTES.md` and
the database version from the registered migrations, signs the manifest with the key in `WMS_SIGNING_KEY` and writes
`wms-update.json` next to the installer. Copy both files into a subfolder of the updates folder.
Keep earlier releases there: they are the way back (see Recovery).

## Release key

- The private key (`release-signing-key.pem`, Ed25519) lives only on the machine that builds releases, outside the
  repository, with owner-only permissions. It is never in the app, the repository, a manifest or a log. Only the
  public key is compiled into the app.
- If the private key is lost, no new release can be installed **from inside the app**. Recovery: generate a new key,
  put its public key in `RELEASE_KEYS` (keeping the old one is harmless), build, and run that one installer by hand;
  from then on in-app updates work again with the new key. Data is not affected.
- If the key may have leaked, remove its public key from `RELEASE_KEYS` in the next release (installed by hand if
  the leaked key could have been used to publish something).

## Security notes

- No server, account or token is used, and nothing leaves the computer. The Tauri updater plugin was not used
  because it needs an HTTPS endpoint; this project distributes through a folder on the plant network.
- The installer itself is not Authenticode-signed (Windows SmartScreen may warn when it is run by hand). In-app
  installs are protected by the signed manifest and the SHA-256 of the staged copy.
- Still use an updates folder that only you (or your team) can write to: a signed manifest cannot be forged, but a
  writable folder lets anyone delete releases.
- Only `.exe` names without folders are accepted; links to other folders are not followed; manifests over 256 KB are
  ignored. The app's capability gains exactly two commands (`update_check`, `update_install`).

## Recovery

- Database: every update saves a backup first, and every start that applies a migration saves another one before
  changing anything (if that backup fails, nothing is changed). Restore either in Data Management › Backup and
  restore.
- Application: run the previous installer from its folder by hand (the installer asks before installing an older
  version). Database migrations only move forward: if the older version does not open the database, restore the
  backup made before the update.
