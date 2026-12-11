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
     "notes": "What changed, as plain text"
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

## Channels

- **Stable**: releases with `"channel": "stable"`.
- **Development**: stable and `"channel": "development"` releases (for example `1.12.0-dev.2`). A stable `1.12.0` sorts
  above `1.12.0-dev.N`.

## Publishing a release

```bash
npm run tauri build            # or scripts/build-windows-on-linux.sh
node scripts/update-manifest.mjs "<path>/Workloss Management Studio_X_x64-setup.exe" [--channel development]
```

The script reads the version from `package.json` and the notes from that version's section of `RELEASE_NOTES.md`,
and writes `wms-update.json` next to the installer. Copy both files into a subfolder of the updates folder.
Keep earlier releases there: they are the way back (see Recovery).

## Security notes

- No server, account, token or key is used, and nothing leaves the computer. The Tauri updater plugin was not used
  because it needs an HTTPS endpoint and a signing key pair; this project has neither (private repository, plant
  network).
- The SHA-256 protects against a damaged or swapped installer **relative to its manifest**. It is **not a code
  signature**: anyone who can write both files in the updates folder can publish a release. Use a folder only you (or
  your team) can write to. Proper signing (a key pair kept outside the repository, public key built into the app) is
  the next step when a distribution folder is shared more widely.
- Only `.exe` names without folders are accepted; links to other folders are not followed; manifests over 256 KB are
  ignored. The app's capability gains exactly two commands (`update_check`, `update_install`).

## Recovery

- Database: every update saves a backup first. Restore it in Data Management › Backup and restore.
- Application: run the previous installer from its folder by hand (the installer asks before installing an older
  version). Database migrations only move forward: if the older version does not open the database, restore the
  backup made before the update.
