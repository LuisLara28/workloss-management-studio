import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { isTauri } from '@tauri-apps/api/core';
import { Archive, DatabaseBackup, History, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { getDb } from '@/database/client';
import { saveFile } from '@/services/export';
import { useToast } from '@/features/notifications/toast';
import {
  listDataSources,
  listImportBatches,
  listImportErrors,
  rollbackBlockers,
  rollbackImport,
  saveDataSource,
  type DataSource,
  type ImportBatchRow,
} from '@/repositories/import.repo';
import { compactDatabase, storageStats } from '@/repositories/maintenance.repo';
import { KIND_LABEL, type ImportKind } from '@/services/import/profiles';
import { date, num } from '@/utils/format';
import { errorMessage } from '@/utils/errors';
import { useSettings } from '@/app/queries';

const msg = errorMessage;

export function HistoryPanel() {
  const qc = useQueryClient();
  const toast = useToast();
  const history = useQuery({ queryKey: ['import-history'], queryFn: async () => listImportBatches(await getDb()) });
  const [errorsFor, setErrorsFor] = useState<{ batch: ImportBatchRow; kind: 'error' | 'unmatched' } | null>(null);
  const [rollback, setRollback] = useState<{ batch: ImportBatchRow; blockers: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const errors = useQuery({
    queryKey: ['import-errors', errorsFor?.batch.id, errorsFor?.kind],
    enabled: Boolean(errorsFor),
    queryFn: async () => listImportErrors(await getDb(), errorsFor!.batch.id, errorsFor!.kind),
  });

  const columns: ColumnDef<ImportBatchRow, unknown>[] = [
    { header: 'Batch', accessorKey: 'id', cell: (c) => <span className="text-ink-3 tabular">#{c.row.original.id}</span>, size: 60 },
    { header: 'Imported', accessorKey: 'importedAt', cell: (c) => date(c.row.original.importedAt.slice(0, 10), 'MMM d, yyyy') },
    {
      header: 'File',
      accessorKey: 'fileName',
      cell: (c) => (
        <span className="block max-w-56 truncate" title={c.row.original.fileName}>
          {c.row.original.fileName}
          {c.row.original.sheet ? <span className="text-ink-3"> / {c.row.original.sheet}</span> : null}
        </span>
      ),
    },
    { header: 'Contains', accessorKey: 'kind', cell: (c) => KIND_LABEL[c.row.original.kind as ImportKind] ?? c.row.original.kind },
    { header: 'Report date', accessorKey: 'reportDate', cell: (c) => date(c.row.original.reportDate) },
    { header: 'Added', accessorKey: 'inserted', meta: { align: 'right' }, cell: (c) => num(c.row.original.inserted) },
    { header: 'Updated', accessorKey: 'updated', meta: { align: 'right' }, cell: (c) => num(c.row.original.updated) },
    { header: 'Skipped', accessorKey: 'skipped', meta: { align: 'right' }, cell: (c) => num(c.row.original.skipped) },
    {
      header: 'Errors',
      accessorKey: 'errorCount',
      meta: { align: 'right' },
      cell: (c) =>
        c.row.original.errorCount ? (
          <button type="button" className="text-bad-ink underline-offset-2 hover:underline" onClick={() => setErrorsFor({ batch: c.row.original, kind: 'error' })}>
            {num(c.row.original.errorCount)}
          </button>
        ) : (
          '0'
        ),
    },
    {
      header: 'Waiting for order',
      accessorKey: 'unmatchedCount',
      meta: { align: 'right' },
      cell: (c) =>
        c.row.original.unmatchedCount ? (
          <button
            type="button"
            className="text-ink-2 underline-offset-2 hover:underline"
            title={
              c.row.original.pendingCount
                ? 'Defect rows whose order is not imported yet. They are kept and linked automatically when the Cognos file with the order is imported. Not an error.'
                : 'Rows skipped by a version before 1.0.4 because their order was not imported. Import the file again to keep them.'
            }
            onClick={() => setErrorsFor({ batch: c.row.original, kind: 'unmatched' })}
          >
            {num(c.row.original.unmatchedCount)}
          </button>
        ) : (
          '0'
        ),
    },
    {
      header: 'Status',
      accessorKey: 'status',
      cell: (c) => (c.row.original.status === 'completed' ? <Badge tone="good">Completed</Badge> : c.row.original.status === 'rolled_back' ? <Badge>Rolled back</Badge> : <Badge tone="bad">Failed</Badge>),
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: (c) =>
        c.row.original.status === 'completed' ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => setRollback({ batch: c.row.original, blockers: await rollbackBlockers(await getDb(), c.row.original.id) })}
          >
            <RotateCcw size={12} /> Roll back
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <DataTable
        data={history.data ?? []}
        columns={columns}
        rowKey={(r) => r.id}
        loading={history.isLoading}
        maxHeight="calc(100vh - 230px)"
        empty={<EmptyState icon={History} title="No imports yet">Every import is listed here with its counts, errors and a rollback option.</EmptyState>}
      />
      <Dialog
        open={Boolean(errorsFor)}
        onClose={() => setErrorsFor(null)}
        title={errorsFor?.kind === 'unmatched' ? `Rows waiting for their order, batch #${errorsFor.batch.id}` : `Errors in batch #${errorsFor?.batch.id ?? ''}`}
        description={
          errorsFor?.kind === 'unmatched'
            ? `${errorsFor.batch.fileName}. These orders are not in the Cognos files imported so far (orders still in process, older orders or other order types). Waiting rows count in no figure and are linked automatically when the order is imported. Rows skipped by versions before 1.0.4 come back by importing this file again.`
            : errorsFor?.batch.fileName
        }
        className="w-[640px]"
      >
        <ul className="max-h-[50vh] space-y-1.5 overflow-y-auto text-xs">
          {(errors.data ?? []).map((e, i) => (
            <li key={i}>
              {e.rowNumber ? <span className="text-ink-3 tabular">Row {e.rowNumber}</span> : null} {e.column ? <span className="text-ink-3">[{e.column}]</span> : null} {e.message}
            </li>
          ))}
        </ul>
      </Dialog>
      <Dialog
        open={Boolean(rollback)}
        onClose={() => setRollback(null)}
        title={`Roll back batch #${rollback?.batch.id ?? ''}?`}
        description={
          rollback?.blockers.length
            ? 'This import cannot be rolled back yet:'
            : 'Orders and rows added by this import are deleted and every order it updated returns to its previous snapshot. Catalog entries it created are kept.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setRollback(null)}>
              Keep import
            </Button>
            <Button
              variant="danger"
              disabled={busy || Boolean(rollback?.blockers.length)}
              onClick={async () => {
                if (!rollback) return;
                setBusy(true);
                try {
                  await rollbackImport(await getDb(), rollback.batch.id);
                  await qc.invalidateQueries();
                  toast.success('Import rolled back', `Batch #${rollback.batch.id} is undone.`);
                  setRollback(null);
                } catch (e) {
                  toast.error('Rollback failed', msg(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Rolling back…' : 'Roll back import'}
            </Button>
          </>
        }
      >
        {rollback?.blockers.length ? (
          <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">
            {rollback.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        ) : null}
      </Dialog>
    </>
  );
}

export function SourcesPanel() {
  const qc = useQueryClient();
  const toast = useToast();
  const sources = useQuery({ queryKey: ['data-sources'], queryFn: async () => listDataSources(await getDb()) });
  const [edit, setEdit] = useState<DataSource | null>(null);
  const input = 'mt-1 h-8 w-full rounded-md border border-line bg-surface-2 px-2 text-xs text-ink';

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {(sources.data ?? []).map((s) => (
        <Card key={s.id} className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium">{s.name}</p>
              <p className="mt-0.5 text-xs text-ink-3">{KIND_LABEL[s.importKind]}</p>
            </div>
            <div className="flex items-center gap-2">
              {s.isActive ? <Badge tone="good">Active</Badge> : <Badge>Inactive</Badge>}
              <Button size="sm" variant="ghost" onClick={() => setEdit(s)}>
                Edit
              </Button>
            </div>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <dt className="text-ink-3">File pattern</dt>
            <dd className="truncate font-mono text-2xs">{s.filePattern ?? '—'}</dd>
            <dt className="text-ink-3">Sheet</dt>
            <dd>{s.sheet ?? '—'}</dd>
            <dt className="text-ink-3">Skipped defect codes</dt>
            <dd>{s.skipDefectCodes.length ? s.skipDefectCodes.join(', ') : 'None'}</dd>
            <dt className="text-ink-3">Saved mapping</dt>
            <dd>{Object.keys(s.mapping).length ? `${Object.values(s.mapping).filter(Boolean).length} fields` : 'Automatic'}</dd>
            <dt className="text-ink-3">Last import</dt>
            <dd>{s.lastImport ? date(s.lastImport.slice(0, 10), 'MMM d, yyyy') : 'Never'}</dd>
          </dl>
        </Card>
      ))}
      <Dialog
        open={Boolean(edit)}
        onClose={() => setEdit(null)}
        title="Edit data source"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={async () => {
                if (!edit) return;
                try {
                  await saveDataSource(await getDb(), edit);
                  await qc.invalidateQueries({ queryKey: ['data-sources'] });
                  toast.success('Data source saved');
                  setEdit(null);
                } catch (e) {
                  toast.error('Data source not saved', msg(e));
                }
              }}
            >
              Save source
            </Button>
          </>
        }
      >
        {edit ? (
          <div className="space-y-3">
            <label className="block text-2xs text-ink-3">
              Name
              <input className={input} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </label>
            <label className="block text-2xs text-ink-3">
              File pattern (use * as wildcard; add |Sheet for workbooks)
              <input className={input} value={edit.filePattern ?? ''} onChange={(e) => setEdit({ ...edit, filePattern: e.target.value || null })} />
            </label>
            <label className="block text-2xs text-ink-3">
              Defect codes to skip (comma separated)
              <input
                className={input}
                value={edit.skipDefectCodes.join(', ')}
                onChange={(e) => setEdit({ ...edit, skipDefectCodes: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })}
              />
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} /> Use this source to recognise files
            </label>
            {Object.keys(edit.mapping).length ? (
              <Button size="sm" variant="ghost" onClick={() => setEdit({ ...edit, mapping: {} })}>
                Reset mapping to automatic
              </Button>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

export function BackupPanel() {
  const settings = useSettings();
  const toast = useToast();
  const qc = useQueryClient();
  const desktop = isTauri();
  const info = useQuery({
    queryKey: ['db-info'],
    enabled: desktop,
    queryFn: async () => (await import('@/database/tauri-adapter')).desktopDb.info(),
  });
  const [confirm, setConfirm] = useState<string | null>(null);
  const [compactOpen, setCompactOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const storage = useQuery({ queryKey: ['db-storage'], enabled: desktop, queryFn: async () => storageStats(await getDb()) });

  if (!desktop) {
    const download = async () => {
      setBusy(true);
      try {
        const db = await getDb();
        if (db.kind !== 'browser') return;
        const bytes = (db as import('@/database/browser-adapter').BrowserAdapter).exportFile();
        const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
        await saveFile(`workloss-browser-database-${stamp}.db`, bytes);
        toast.success('Database file downloaded', 'Restore it in the desktop app: Data Management > Backups > Restore from backup.');
      } catch (e) {
        toast.error('Download failed', msg(e));
      } finally {
        setBusy(false);
      }
    };
    return (
      <Card>
        <EmptyState icon={DatabaseBackup} title="This browser keeps its own database">
          The browser preview stores its data in this browser only; the desktop app uses the database file on this computer. To move the work done here to the desktop app, download this database file and, in Workloss Management Studio, choose Data Management &gt; Backups &gt; Restore from backup. The desktop app saves a copy of its current data before restoring.
          <div className="mt-3"><Button variant="primary" size="sm" disabled={busy} onClick={() => void download()}><Archive size={13} /> Download database file</Button></div>
        </EmptyState>
      </Card>
    );
  }

  const backup = async (choose: boolean) => {
    setBusy(true);
    try {
      let dir: string | undefined;
      if (choose) {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const picked = await open({ directory: true, title: 'Choose a backup folder' });
        if (!picked || Array.isArray(picked)) return;
        dir = picked;
      }
      const { desktopDb } = await import('@/database/tauri-adapter');
      // Without a choice, use the folder from Settings > General (empty = the app's backups folder).
      const path = await desktopDb.backup(dir ?? (settings.data?.backupFolder || undefined));
      toast.success('Backup created', path);
    } catch (e) {
      toast.error('Backup failed', msg(e));
    } finally {
      setBusy(false);
    }
  };

  const pickRestore = async () => {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const picked = await open({ title: 'Choose a backup to restore', filters: [{ name: 'Workloss backup', extensions: ['db'] }] });
    if (picked && !Array.isArray(picked)) setConfirm(picked);
  };

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <Card>
        <CardHeader title="Database" description="Stored on this computer" />
        <dl className="grid grid-cols-[8rem_1fr] gap-2 px-4 pt-3 pb-4 text-xs">
          <dt className="text-ink-3">File</dt>
          <dd className="font-mono text-2xs break-all">{info.data?.dbPath ?? '…'}</dd>
          <dt className="text-ink-3">Size</dt>
          <dd>{info.data ? `${(info.data.sizeBytes / 1024 / 1024).toFixed(1)} MB` : '…'}</dd>
          <dt className="text-ink-3">Backups folder</dt>
          <dd className="font-mono text-2xs break-all">{info.data?.backupsDir ?? '…'}</dd>
          <dt className="text-ink-3">SQLite</dt>
          <dd>{info.data?.sqliteVersion ?? '…'}</dd>
          <dt className="text-ink-3">Reclaimable</dt>
          <dd>
            {storage.data
              ? `${(storage.data.freeBytes / 1024 / 1024).toFixed(1)} MB empty space${
                  storage.data.rowsWithSourceCopy ? `, ${num(storage.data.rowsWithSourceCopy)} defect rows with an unused copy of their source columns` : ''
                }`
              : '…'}
          </dd>
        </dl>
        <div className="border-t border-line px-4 py-3">
          <Button size="sm" disabled={busy} onClick={() => setCompactOpen(true)}>
            Compact database…
          </Button>
        </div>
      </Card>
      <Card>
        <CardHeader title="Backup and restore" description="Consistent copies made while the app is running" />
        <div className="space-y-3 px-4 pt-3 pb-4">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void backup(false)}>
              <Archive size={13} /> Create backup
            </Button>
            <Button size="sm" disabled={busy} onClick={() => void backup(true)}>
              Back up to a folder…
            </Button>
          </div>
          <div className="border-t border-line pt-3">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void pickRestore()}>
              <RotateCcw size={13} /> Restore from backup…
            </Button>
            <p className="mt-2 text-2xs text-ink-3">Before restoring, the current database is saved to the backups folder automatically. A database file downloaded from the browser preview can be restored the same way.</p>
          </div>
        </div>
      </Card>
      <Dialog
        open={compactOpen}
        onClose={() => setCompactOpen(false)}
        title="Compact the database?"
        description="A backup is created first. Then the copies of the original file columns stored with each defect row are cleared (the app never reads them) and the file is rewritten without empty space. Figures do not change. It can take a minute; the app waits meanwhile."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCompactOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const { desktopDb } = await import('@/database/tauri-adapter');
                  const before = info.data?.sizeBytes ?? 0;
                  await desktopDb.backup(settings.data?.backupFolder || undefined);
                  await compactDatabase(await getDb());
                  const after = await desktopDb.info();
                  setCompactOpen(false);
                  await qc.invalidateQueries();
                  toast.success('Database compacted', `${(before / 1024 / 1024).toFixed(1)} MB → ${(after.sizeBytes / 1024 / 1024).toFixed(1)} MB. A backup was saved first.`);
                } catch (e) {
                  toast.error('Compacting failed', msg(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Compacting…' : 'Back up and compact'}
            </Button>
          </>
        }
      />
      <Dialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        title="Restore this backup?"
        description={
          <>
            The current data is replaced by <span className="font-mono break-all">{confirm}</span>. A safety copy of the current database is written first, so this can be undone by restoring that copy.
          </>
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={async () => {
                if (!confirm) return;
                setBusy(true);
                try {
                  const { desktopDb } = await import('@/database/tauri-adapter');
                  const safety = await desktopDb.restore(confirm);
                  setConfirm(null);
                  toast.success('Backup restored', `Previous data saved to ${safety}. Reopening…`);
                  // Reopen the app so the restored file gets any pending database updates (with their own backup).
                  setTimeout(() => window.location.reload(), 1200);
                  await qc.invalidateQueries();
                } catch (e) {
                  toast.error('Restore failed', msg(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Restore backup
            </Button>
          </>
        }
      />
    </div>
  );
}
