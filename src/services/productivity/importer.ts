import type { DbAdapter, Statement } from '@/database/adapter';
import {
  acquireLock, activeSnapshot, confirmScopeStatements, factTotals, importStatements, logOnly, releaseLock, snapshotByFolder, snapshotsByHash,
  type PlannedImport, type SnapshotRow,
} from '@/repositories/productivity.repo';
import { CONTRACTS, SOURCE_IDS, type SourceId } from './contracts';
import { discover, isSafeRelative, sha256Hex, type Candidate, type Ignored, type ProductivityFiles } from './files';
import { evaluate, outranks, type Evaluation } from './validate';

/**
 * Imports every manifest found under the Productivity Reports folder. Per source (one lock each) and in download
 * order: a new valid snapshot of a month becomes active, replacing the previous one of that month (kept as
 * superseded); a file seen before (same folder, or same hash and period) is a no-op; an invalid file is recorded
 * as rejected with its reasons and never counts. Which file of a month counts: the full month over a month to date,
 * a longer month to date over a shorter one, and otherwise the later download (see outranks).
 */

export type ImportOutcome = 'activated' | 'replaced' | 'unchanged' | 'superseded' | 'rejected' | 'review' | 'failed' | 'skipped';
export interface ImportResult {
  source: SourceId;
  folder: string;
  outcome: ImportOutcome;
  message: string;
  snapshotId?: number;
  detailRows?: number;
}
export interface ImportReport {
  runId: string;
  root: string;
  results: ImportResult[];
  ignored: Ignored[];
}

export interface ImportOptions {
  onProgress?: (done: number, total: number, current: string) => void;
  /** Tests only: changes the statements of an import (to prove an interrupted transaction leaves no trace). */
  alterStatements?: (statements: Statement[], ev: Evaluation) => Statement[];
}

interface Prepared {
  candidate: Candidate;
  manifestText: string | null;
  downloadedAt: string;
  file: string | null;
  period: string;
}

const runIdNow = () => `${new Date().toISOString()}-${Math.random().toString(36).slice(2, 8)}`;
/** Folder names end with the download stamp (20261208_112953_…): the fallback order when downloaded_at is missing. */
const stampOf = (folder: string) => {
  const m = /(\d{8})_(\d{6})/.exec(folder.split('/').pop() ?? '');
  return m ? `${m[1]!.slice(0, 4)}-${m[1]!.slice(4, 6)}-${m[1]!.slice(6, 8)}T${m[2]!.slice(0, 2)}:${m[2]!.slice(2, 4)}:${m[2]!.slice(4, 6)}` : '';
};

async function prepare(files: ProductivityFiles, c: Candidate): Promise<Prepared> {
  const bytes = await files.read(c.manifestPath);
  const text = bytes ? new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '') : null;
  let downloadedAt = stampOf(c.folder);
  let file: string | null = null;
  let period = c.folder.split('/')[1] ?? '';
  try {
    const m = text ? (JSON.parse(text) as { downloaded_at?: unknown; file?: unknown; requested_start?: unknown; requested_end?: unknown }) : null;
    if (typeof m?.downloaded_at === 'string') downloadedAt = m.downloaded_at;
    if (typeof m?.file === 'string') file = m.file;
    if (typeof m?.requested_start === 'string' && typeof m?.requested_end === 'string') period = `${m.requested_start}_${m.requested_end}`;
  } catch {
    // An unreadable manifest is rejected by evaluate() with its reason.
  }
  return { candidate: c, manifestText: text, downloadedAt, file, period };
}

export async function importProductivity(db: DbAdapter, files: ProductivityFiles, options: ImportOptions = {}): Promise<ImportReport> {
  const runId = runIdNow();
  const { candidates, ignored } = discover(await files.list());
  const prepared: Prepared[] = [];
  for (const c of candidates) prepared.push(await prepare(files, c));
  // Oldest download first per source and period, so the newest valid snapshot of a month ends up active.
  prepared.sort((a, b) => a.candidate.source.localeCompare(b.candidate.source) || a.period.localeCompare(b.period) || a.downloadedAt.localeCompare(b.downloadedAt) || a.candidate.folder.localeCompare(b.candidate.folder));
  const results: ImportResult[] = [];
  let done = 0;
  for (const source of SOURCE_IDS) {
    const mine = prepared.filter((p) => p.candidate.source === source);
    if (!mine.length) continue;
    const owner = runId;
    if (!(await acquireLock(db, source, owner))) {
      for (const p of mine) results.push({ source, folder: p.candidate.folder, outcome: 'skipped', message: 'Another import of this source is running; nothing changed.' });
      continue;
    }
    try {
      for (const p of mine) {
        options.onProgress?.(done++, prepared.length, p.candidate.folder);
        results.push(await importOne(db, files, p, runId, options));
      }
    } finally {
      await releaseLock(db, source, owner);
    }
  }
  options.onProgress?.(prepared.length, prepared.length, '');
  return { runId, root: files.label, results, ignored };
}

async function importOne(db: DbAdapter, files: ProductivityFiles, p: Prepared, runId: string, options: ImportOptions): Promise<ImportResult> {
  const { source, folder } = p.candidate;
  const seen = await snapshotByFolder(db, source, folder);
  if (seen) return { source, folder, outcome: 'unchanged', message: `Already imported as snapshot ${seen.id} (${seen.status}).`, snapshotId: seen.id };

  const dataPath = p.file && isSafeRelative(`${folder}/${p.file}`) && !p.file.includes('/') ? `${folder}/${p.file}` : null;
  const data = dataPath ? await files.read(dataPath) : null;
  const sha = data ? await sha256Hex(data) : null;
  const ev = evaluate({ source, folder, manifestText: p.manifestText ?? '', data, sha256: sha });

  if (ev.sha256 && ev.outcome !== 'rejected') {
    const same = await snapshotsByHash(db, source, ev.sha256, ev.periodStart, ev.periodEnd);
    if (same.length) {
      const message = `Same file and period as snapshot ${same[0]!.id} (${same[0]!.folder}); nothing imported.`;
      await logOnly(db, runId, source, folder, same[0]!.id, 'unchanged', message);
      return { source, folder, outcome: 'unchanged', message, snapshotId: same[0]!.id };
    }
  }

  const plan = await planImport(db, ev, runId);
  let statements = importStatements(plan);
  if (options.alterStatements) statements = options.alterStatements(statements, ev);
  try {
    const res = await db.transaction(statements);
    return { source, folder, outcome: plan.outcome, message: plan.message, snapshotId: res[1]?.lastInsertId, detailRows: plan.storeRows ? ev.detailRows : undefined };
  } catch (e) {
    const message = `Import failed and was rolled back; the previous data is unchanged. ${e instanceof Error ? e.message : String(e)}`;
    try {
      await logOnly(db, runId, source, folder, null, 'failed', message);
    } catch {
      // The log is best effort; the rollback is what matters.
    }
    return { source, folder, outcome: 'failed', message };
  }
}

async function planImport(db: DbAdapter, ev: Evaluation, runId: string): Promise<PlannedImport> {
  const label = `${CONTRACTS[ev.source].label} ${ev.periodStart ?? '?'} to ${ev.periodEnd ?? '?'}`;
  if (ev.outcome === 'rejected') {
    return { ev, runId, status: 'rejected', reason: ev.reason, replaces: null, storeRows: false, outcome: 'rejected', message: `${label} rejected: ${ev.reason}` };
  }
  if (ev.outcome === 'review') {
    return { ev, runId, status: 'review', reason: ev.reason, replaces: null, storeRows: true, outcome: 'review', message: `${label} staged for review: ${ev.reason}` };
  }
  const current = await activeSnapshot(db, ev.source, ev.periodKey!);
  if (!current) {
    return { ev, runId, status: 'active', reason: null, replaces: null, storeRows: true, outcome: 'activated', message: `${label} activated: ${ev.detailRows} detail rows.` };
  }
  const mine = { start: ev.periodStart, end: ev.periodEnd, downloadedAt: ev.downloadedAt };
  const theirs = { start: current.period_start, end: current.period_end, downloadedAt: current.downloaded_at };
  if (!outranks(mine, theirs)) {
    const why = ev.partialMonth && current.period_end !== ev.periodEnd
      ? `snapshot ${current.id} (${current.period_start} to ${current.period_end}) covers more of the month and stays active`
      : `snapshot ${current.id} downloaded ${current.downloaded_at} is newer and stays active`;
    return {
      ev, runId, status: 'superseded', storeRows: true, replaces: null, outcome: 'superseded',
      reason: `Valid, but ${why}.`,
      message: `${label}: ${why}; kept for audit, not active.`,
    };
  }
  return {
    ev, runId, status: 'active', reason: null, replaces: current, storeRows: true, outcome: 'replaced',
    message: `${label}: replaces snapshot ${current.id} (${current.detail_rows ?? 0} → ${ev.detailRows} detail rows).`,
    details: await changeLog(db, current, ev),
  };
}

/** What a replacement changes: row counts and the totals of every numeric column, before and after. */
async function changeLog(db: DbAdapter, old: SnapshotRow, ev: Evaluation): Promise<Record<string, unknown>> {
  const before = await factTotals(db, ev.source, old.id);
  const cols = CONTRACTS[ev.source].columns.filter((c) => c.kind === 'num').map((c) => c.key);
  const after: Record<string, number | null> = { rows: ev.detailRows };
  for (const c of cols) {
    const vals = ev.rows.filter((r) => r.detail).map((r) => r.values[c]).filter((x): x is number => typeof x === 'number');
    after[c] = vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  }
  return { replaced: { id: old.id, folder: old.folder, sha256: old.sha256, downloaded_at: old.downloaded_at }, before, after };
}

/** A person confirms the scope of a snapshot held for review (setup without a confirmed filter); it becomes active. */
export async function confirmScope(db: DbAdapter, snapshotId: number): Promise<void> {
  const snap = (await db.select<SnapshotRow>('SELECT * FROM prod_snapshots WHERE id = ?', [snapshotId]))[0];
  if (!snap || snap.status !== 'review') throw new Error('Only a snapshot held for review can be confirmed.');
  if (!snap.period_key) throw new Error('This snapshot is neither one calendar month nor a month to date; it cannot become active.');
  const current = await activeSnapshot(db, snap.source, snap.period_key);
  if (current && !outranks({ start: snap.period_start, end: snap.period_end, downloadedAt: snap.downloaded_at }, { start: current.period_start, end: current.period_end, downloadedAt: current.downloaded_at })) {
    throw new Error(current.period_end === snap.period_end
      ? `Snapshot ${current.id}, downloaded ${current.downloaded_at}, is newer and stays active; an older file never replaces it.`
      : `Snapshot ${current.id} (${current.period_start} to ${current.period_end}) covers more of the month and stays active; this file never replaces it.`);
  }
  await db.transaction(confirmScopeStatements(snap, current, runIdNow()));
}
