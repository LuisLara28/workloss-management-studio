import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, TextInput } from '@/components/ui/form';
import { useToast } from '@/features/notifications/toast';
import {
  checkForUpdates,
  DEFAULT_UPDATE_SETTINGS,
  installUpdate,
  loadUpdateSettings,
  saveUpdateSettings,
  sizeText,
  updatesAvailable,
  type CheckResult,
  type Release,
  type UpdateSettings as Settings,
} from '@/services/updates';
import { errorMessage } from '@/utils/errors';
import { date } from '@/utils/format';
import { SettingsCard } from './GeneralSettings';
import { currentVersion } from '@/database/migrator';
import { getDb } from '@/database/client';
import { useQuery } from '@tanstack/react-query';

/** Settings › Updates: where new versions are placed, the channel, and installing one from inside the app. */
export function UpdateSettings() {
  const toast = useToast();
  const desktop = updatesAvailable();
  const [s, setS] = useState<Settings>(DEFAULT_UPDATE_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [confirm, setConfirm] = useState<Release | null>(null);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    void loadUpdateSettings().then((v) => { setS(v); setLoaded(true); });
  }, []);

  const save = async (next: Settings) => {
    setS(next);
    setResult(null);
    try { await saveUpdateSettings(next); } catch (e) { toast.error('Update settings not saved', errorMessage(e)); }
  };
  const pick = async () => {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const dir = await open({ directory: true, multiple: false, title: 'Updates folder' });
      if (typeof dir === 'string') await save({ ...s, folder: dir });
    } catch (e) {
      toast.error('Folder not selected', errorMessage(e));
    }
  };
  const check = async () => {
    setChecking(true);
    try { setResult(await checkForUpdates(s)); } catch (e) { toast.error('Updates not checked', errorMessage(e)); setResult(null); } finally { setChecking(false); }
  };
  const install = async (r: Release) => {
    setInstalling(true);
    try {
      const backup = await installUpdate(s, r.version);
      toast.success(`Installing ${r.version}`, `Database backup saved: ${backup}. The app closes now and opens again when the installation finishes.`);
    } catch (e) {
      setInstalling(false);
      setConfirm(null);
      toast.error('Update not installed', errorMessage(e));
    }
  };

  const newest = result?.available[0];
  const dbVersion = useQuery({ queryKey: ['db-schema-version'], queryFn: async () => currentVersion(await getDb()) });
  return (
    <div className="space-y-(--gap)">
      <SettingsCard
        title="Updates"
        description="New versions are placed in a folder (on this computer or a shared drive) and installed from here: no downloads, no installer windows to click through."
        footer={desktop ? <Button variant="primary" onClick={() => void check()} disabled={!loaded || checking || !s.folder}>{checking ? 'Checking…' : 'Check for updates'}</Button> : undefined}
      >
        {!desktop ? (
          <p className="text-xs text-ink-2">Updates are installed by the desktop app. This browser version always runs the build it was opened from.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-[1fr_220px]">
            <Field label="Updates folder" hint="The folder and its direct subfolders are checked for a release (wms-update.json next to the installer).">
              <div className="flex gap-2">
                <span className="min-w-0 flex-1"><TextInput value={s.folder} readOnly placeholder="No folder chosen" title={s.folder} /></span>
                <Button onClick={() => void pick()}>Choose folder</Button>
              </div>
            </Field>
            <Field label="Channel" hint="Development also offers stable releases.">
              <Select value={s.channel} onChange={(e) => void save({ ...s, channel: e.target.value as Settings['channel'] })}>
                <option value="stable">Stable</option>
                <option value="development">Development</option>
              </Select>
            </Field>
            <label className="flex items-center gap-2 text-xs md:col-span-2">
              <input type="checkbox" checked={s.checkOnStart} onChange={(e) => void save({ ...s, checkOnStart: e.target.checked })} />
              Check the folder when the app starts and tell me when a new version is there
            </label>
            <dl className="flex gap-6 text-xs md:col-span-2">
              <div><dt className="text-ink-3">Installed version</dt><dd className="tabular font-medium">{__APP_VERSION__}</dd></div>
              <div><dt className="text-ink-3">Before installing</dt><dd>A database backup is saved automatically</dd></div>
            </dl>
          </div>
        )}
      </SettingsCard>

      {result ? (
        <SettingsCard
          title={newest ? `Version ${newest.version} is available` : 'You have the latest version'}
          description={newest ? `Installed: ${result.current}. The app closes, installs the update and opens again; it takes about a minute.` : `Installed: ${result.current}. No newer release for the ${s.channel} channel in the folder.`}
          footer={newest ? <Button variant="primary" onClick={() => setConfirm(newest)}>Install {newest.version}</Button> : undefined}
        >
          {newest ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
                <Badge tone={newest.channel === 'stable' ? 'good' : 'warn'}>{newest.channel === 'stable' ? 'Stable' : 'Development'}</Badge>
                {newest.date ? <span>Released {date(newest.date)}</span> : null}
                <span>{sizeText(newest.size)}</span>
                <span className="truncate text-ink-3" title={newest.folder}>{newest.installer}</span>
                <span className="text-good-ink">Signed with the release key</span>
                {newest.schema != null && dbVersion.data != null ? <span>{newest.schema > dbVersion.data ? `Updates the database (version ${dbVersion.data} → ${newest.schema}); a backup is made first` : 'No database changes'}</span> : null}
              </div>
              {newest.notes ? <p className="max-h-72 overflow-y-auto whitespace-pre-line rounded-lg bg-surface-2 px-4 py-3 text-xs leading-relaxed text-ink-2">{newest.notes}</p> : null}
              {result.available.length > 1 ? <p className="text-2xs text-ink-3">Also in the folder: {result.available.slice(1).map((r) => r.version).join(', ')}. Installing the newest includes them.</p> : null}
            </div>
          ) : null}
          {result.rejected.length ? (
            <div className={newest ? 'mt-4' : ''}>
              <p className="text-xs font-medium text-warn">Releases not offered</p>
              <ul className="mt-1 space-y-0.5 text-2xs text-ink-3">{result.rejected.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          ) : null}
        </SettingsCard>
      ) : null}

      <Dialog
        open={confirm !== null}
        onClose={() => (installing ? undefined : setConfirm(null))}
        title={confirm ? `Install version ${confirm.version}?` : ''}
        description="The installer is checked against its release file, the database is backed up, and the app closes. The update installs with a progress window and the app opens again on the new version."
        footer={
          <>
            <Button onClick={() => setConfirm(null)} disabled={installing}>Cancel</Button>
            <Button variant="primary" onClick={() => confirm && void install(confirm)} disabled={installing}>{installing ? 'Installing…' : 'Install and restart'}</Button>
          </>
        }
      >
        <p className="text-xs text-ink-2">Save any open edits first. If something goes wrong, the previous version's installer stays in the updates folder and the backup can be restored in Data Management.</p>
      </Dialog>
    </div>
  );
}
