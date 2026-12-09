import { useQueryClient } from '@tanstack/react-query';
import { isTauri } from '@tauri-apps/api/core';
import { FolderOpen, RefreshCw } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useSettings } from '@/app/queries';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/features/notifications/toast';
import { desktopFiles, pickedFiles } from '@/services/productivity/files';
import type { ImportOutcome, ImportReport } from '@/services/productivity/importer';
import { SOURCE_LABEL } from './labels';
import { outcomeCounts, runImport, useImportRun } from './state';

const OUTCOME_LABEL: Record<ImportOutcome, string> = {
  activated: 'activated',
  replaced: 'replaced an older snapshot',
  unchanged: 'already imported',
  superseded: 'older than the active snapshot',
  rejected: 'rejected',
  review: 'held for review',
  failed: 'failed and rolled back',
  skipped: 'skipped (another import was running)',
};
const OUTCOME_TONE: Record<ImportOutcome, 'good' | 'warn' | 'bad' | 'neutral'> = {
  activated: 'good', replaced: 'good', unchanged: 'neutral', superseded: 'neutral', rejected: 'bad', review: 'warn', failed: 'bad', skipped: 'warn',
};

/**
 * Starts an import of the Productivity Reports folder. The desktop app reads the folder saved in Settings through
 * its read-only commands; the browser preview reads a folder picked here (nothing is uploaded anywhere).
 */
export function ImportControls({ compact }: { compact?: boolean }) {
  const settings = useSettings();
  const run = useImportRun();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const root = settings.data?.productivityRoot ?? '';
  const desktop = isTauri();

  const finish = (report: ImportReport | null) => {
    if (!report) return;
    const c = outcomeCounts(report);
    const failed = (c.failed ?? 0) + (c.rejected ?? 0);
    const text = Object.entries(c).map(([k, n]) => `${n} ${OUTCOME_LABEL[k as ImportOutcome]}`).join(', ') || 'No manifests found';
    if (failed) toast.warning(`Import finished: ${failed} file${failed === 1 ? '' : 's'} not used`, text);
    else toast.success('Import finished', text);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {desktop ? (
        root ? (
          <Button variant={compact ? 'secondary' : 'primary'} size="sm" disabled={run.running} onClick={() => void runImport(desktopFiles(root), qc).then(finish)} title={root}>
            <RefreshCw size={13} className={run.running ? 'animate-spin' : undefined} /> {run.running ? 'Importing…' : 'Import now'}
          </Button>
        ) : (
          <Button size="sm" onClick={() => navigate('/settings?section=productivity')}>
            <FolderOpen size={13} /> Choose the folder in Settings
          </Button>
        )
      ) : (
        <>
          <input
            ref={input}
            type="file"
            className="hidden"
            multiple
            {...({ webkitdirectory: '' } as Record<string, string>)}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length) void runImport(pickedFiles(files), qc).then(finish);
            }}
          />
          <Button variant={compact ? 'secondary' : 'primary'} size="sm" disabled={run.running} onClick={() => input.current?.click()}>
            <FolderOpen size={13} /> {run.running ? 'Importing…' : 'Import a folder…'}
          </Button>
        </>
      )}
      {run.progress ? (
        <span className="text-xs text-ink-3 tabular" aria-live="polite">
          {run.progress.total ? `${Math.min(run.progress.done + 1, run.progress.total)} of ${run.progress.total}` : ''} {run.progress.current}
        </span>
      ) : null}
      {run.error ? <span className="text-xs text-bad-ink">{run.error}</span> : null}
    </div>
  );
}

/** What the last import in this session did, file by file, and which files it ignored and why. */
export function LastImport() {
  const run = useImportRun();
  const [open, setOpen] = useState(false);
  if (!run.report) return null;
  const r = run.report;
  const c = outcomeCounts(r);
  const order: ImportOutcome[] = ['activated', 'replaced', 'review', 'rejected', 'failed', 'superseded', 'unchanged', 'skipped'];
  return (
    <div className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-ink-2">Last import{run.finishedAt ? ` at ${new Date(run.finishedAt).toLocaleTimeString()}` : ''}:</span>
        {order.filter((o) => c[o]).map((o) => (
          <Badge key={o} tone={OUTCOME_TONE[o]}>
            {c[o]} {OUTCOME_LABEL[o]}
          </Badge>
        ))}
        {r.ignored.length ? <Badge tone="outline">{r.ignored.length} files ignored</Badge> : null}
        <button type="button" className="ml-auto text-ink-2 underline-offset-2 hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Hide details' : 'Show details'}
        </button>
      </div>
      {open ? (
        <div className="mt-2 grid gap-3 lg:grid-cols-2">
          <div>
            <p className="mb-1 font-medium text-ink-2">Manifests ({r.results.length})</p>
            <ul className="max-h-72 space-y-1 overflow-auto pr-1">
              {r.results.map((x) => (
                <li key={x.folder} className="flex gap-2">
                  <Badge tone={OUTCOME_TONE[x.outcome]} className="shrink-0">{x.outcome}</Badge>
                  <span className="min-w-0">
                    <span className="text-ink-2">{SOURCE_LABEL[x.source]}</span> <span className="break-all text-ink-3">{x.folder}</span>
                    <span className="block text-ink-3">{x.message}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="mb-1 font-medium text-ink-2">Ignored files ({r.ignored.length})</p>
            {r.ignored.length ? (
              <ul className="max-h-72 space-y-1 overflow-auto pr-1">
                {r.ignored.map((x) => (
                  <li key={x.path}>
                    <span className="break-all text-ink-2">{x.path}</span> <span className="text-ink-3">· {x.reason}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-3">None.</p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
