import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, Trash2, Upload, XCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { getDb } from '@/database/client';
import { useToast } from '@/features/notifications/toast';
import {
  executeImport,
  listDataSources,
  matchDataSource,
  pendingDefectSummary,
  saveDataSource,
  type DataSource,
  type ImportPlan,
  type ImportResult,
} from '@/repositories/import.repo';
import { cognosFilesToReimport, defectDaysToRefresh, defectFilesWithSkippedRows } from '@/repositories/maintenance.repo';
import { normalizeRows, type Mapping } from '@/services/import/normalize';
import type { ParsedTable } from '@/services/import/parse';
import { buildPlan, readTable, stageFile, type StagedFile } from '@/services/import/pipeline';
import { autoMap, DEFAULT_OPTIONS, detectKind, FIELDS, importOrder, KIND_LABEL, KNOWN_SHEETS, type ImportKind } from '@/services/import/profiles';
import { cn } from '@/utils/cn';
import { date, money, num } from '@/utils/format';

interface Item {
  id: number;
  /**
   * For CSV/TXT files only the first part is read when the file is added (enough for the headers, the kind and the
   * preview); the whole file is read again only while it is checked or imported. Holding every file in memory
   * crashed the window with 63 Jomar exports (953 MB, about 75 MB of memory per file once parsed).
   */
  blob: File | null;
  partial: boolean;
  file: StagedFile;
  sheet: string | null;
  kind: ImportKind | null;
  source: DataSource | null;
  table: ParsedTable | null;
  mapping: Mapping;
  plan: ImportPlan | null;
  status: 'reading' | 'ready' | 'checking' | 'checked' | 'importing' | 'imported' | 'error';
  message: string | null;
  result: ImportResult | null;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const tick = () => new Promise((r) => setTimeout(r, 16));

/** Bytes read up front from a text file: headers plus a few thousand rows for the preview. */
const HEAD_BYTES = 512 * 1024;
const isText = (name: string) => /\.(csv|tsv|txt)$/i.test(name);

/** A plan after its import: the summary stays on screen, the rows are released. */
function released(plan: ImportPlan): ImportPlan {
  if (plan.kind === 'defect_detail') return { ...plan, rows: [], pendingRows: [], removeIds: [], removePendingIds: [] };
  if (plan.kind === 'workloss_detail') return { ...plan, orders: [], missingSourceOrders: [] };
  return { ...plan, entries: [], existing: [] };
}


export function ImportPanel() {
  const qc = useQueryClient();
  const toast = useToast();
  const sources = useQuery({ queryKey: ['data-sources'], queryFn: async () => listDataSources(await getDb()) });
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [force, setForce] = useState(false);
  const refresh = useQuery({ queryKey: ['defect-days-to-refresh'], queryFn: async () => defectDaysToRefresh(await getDb()) });
  const skipped = useQuery({ queryKey: ['defect-files-skipped'], queryFn: async () => defectFilesWithSkippedRows(await getDb()) });
  const waiting = useQuery({ queryKey: ['defect-pending'], queryFn: async () => pendingDefectSummary(await getDb()) });
  const reimport = useQuery({ queryKey: ['cognos-reimport'], queryFn: async () => cognosFilesToReimport(await getDb()) });
  const [bulk, setBulk] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const patch = (id: number, p: Partial<Item>) => setItems((list) => list.map((it) => (it.id === id ? { ...it, ...p } : it)));

  const prepare = (it: Item, sheet: string | null, kindOverride?: ImportKind | null): Item => {
    const parsed = readTable(it.file, sheet);
    // A partial read keeps a few rows for the preview (its last row can be cut in the middle).
    const table = it.partial ? { ...parsed, rows: parsed.rows.slice(0, 50), rowNumbers: parsed.rowNumbers.slice(0, 50) } : parsed;
    const kind = kindOverride ?? (sheet ? KNOWN_SHEETS[sheet] : undefined) ?? detectKind(it.file.name, table.headers);
    const source = matchDataSource(sources.data ?? [], it.file.name, sheet, kind);
    const auto = kind ? autoMap(kind, table.headers) : {};
    const saved = source && source.importKind === kind ? source.mapping : {};
    const mapping = Object.fromEntries(Object.entries(auto).map(([k, v]) => [k, saved[k] !== undefined && (saved[k] === null || table.headers.includes(saved[k]!)) ? saved[k]! : v]));
    return { ...it, sheet, kind, source, table, mapping, plan: null, status: 'ready', message: kind ? null : 'Choose what this file contains.' };
  };

  const addFiles = async (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      const id = ++seq.current;
      const partial = isText(f.name) && f.size > HEAD_BYTES;
      const placeholder: Item = {
        id, blob: f, partial, file: { name: f.name, size: f.size, hash: '', bytes: new Uint8Array(), spreadsheet: false, sheets: [] },
        sheet: null, kind: null, source: null, table: null, mapping: {}, plan: null, status: 'reading', message: null, result: null,
      };
      setItems((list) => [...list, placeholder]);
      setSelected((s) => s ?? id);
      await tick();
      try {
        const staged = partial
          ? { ...(await stageFile(f.name, new Uint8Array(await f.slice(0, HEAD_BYTES).arrayBuffer()))), size: f.size, hash: '' }
          : await stageFile(f.name, new Uint8Array(await f.arrayBuffer()));
        const sheet = staged.spreadsheet ? (staged.sheets.find((s) => KNOWN_SHEETS[s]) ?? staged.sheets[0] ?? null) : null;
        await tick();
        setItems((list) => list.map((it) => (it.id === id ? prepare({ ...it, file: staged }, sheet) : it)));
      } catch (e) {
        patch(id, { status: 'error', message: message(e) });
      }
    }
  };

  const options = (it: Item) => ({ ...DEFAULT_OPTIONS, skipDefectCodes: it.source?.skipDefectCodes ?? (it.kind === 'defect_detail' ? ['3'] : []) });

  const check = async (it: Item): Promise<ImportPlan | null> => {
    if (!it.table || !it.kind) return null;
    patch(it.id, { status: 'checking', message: null });
    await tick();
    try {
      // The whole file is read only now, and only for as long as this file is checked and imported.
      const file = it.partial && it.blob ? await stageFile(it.file.name, new Uint8Array(await it.blob.arrayBuffer())) : it.file;
      const table = it.partial ? readTable(file, it.sheet) : it.table;
      const plan = await buildPlan(await getDb(), { file, table, kind: it.kind, mapping: it.mapping, options: options(it), dataSourceId: it.source?.id ?? null });
      patch(it.id, { plan, status: 'checked', file: it.partial ? { ...it.file, hash: file.hash } : it.file });
      return plan;
    } catch (e) {
      patch(it.id, { status: 'ready', message: message(e) });
      return null;
    }
  };

  const run = async (it: Item, plan: ImportPlan) => {
    patch(it.id, { status: 'importing' });
    await tick();
    try {
      const result = await executeImport(await getDb(), plan);
      patch(it.id, { status: 'imported', result, message: null, plan: released(plan) });
      await qc.invalidateQueries();
      return result;
    } catch (e) {
      patch(it.id, { status: 'checked', message: `Nothing was imported: ${message(e)}` });
      throw e;
    }
  };

  const importAll = async () => {
    const queue = items
      .filter((it) => it.kind && it.table && it.status !== 'imported' && it.status !== 'error')
      .sort(importOrder);
    let done = 0;
    for (const it of queue) {
      setBulk(`Importing ${done + 1} of ${queue.length}: ${it.file.name}`);
      const plan = await check(it);
      if (!plan) continue;
      if (plan.previousImport?.status === 'completed' && !force) {
        // Rows released; the file is checked again if it is imported later.
        patch(it.id, { plan: null, status: 'ready', message: `Already imported as batch #${plan.previousImport.id}. Tick “Include files imported before” to import it again.` });
        continue;
      }
      try {
        await run(it, plan);
        done++;
      } catch (e) {
        patch(it.id, { plan: null, status: 'ready', message: `Nothing was imported: ${message(e)}` });
      }
    }
    setBulk(null);
    toast.success('Import finished', `${done} of ${queue.length} files imported.`);
  };

  const current = items.find((it) => it.id === selected) ?? null;
  const ready = items.filter((it) => it.kind && it.table && !['imported', 'error', 'reading'].includes(it.status));

  return (
    <div className="grid grid-cols-12 gap-(--gap)">
      {reimport.data && reimport.data.files > 0 ? (
        <div className="col-span-12 rounded-lg border border-warn bg-warn-soft px-4 py-3 text-xs">
          <p className="font-medium">
            {num(reimport.data.files)} Cognos files{reimport.data.from ? ` from ${date(reimport.data.from)} on` : ''} need to be imported again.
          </p>
          <p className="mt-1 text-ink-2">
            Files named with a one-digit month (Workloss_Full_Detail_9-30-2026.csv) were dated with the import day by versions before 1.0.5, so later
            files skipped their orders as older. The dates are fixed now. Choose all your Workloss_Full_Detail files, tick “Include files imported before”
            and choose Import all.
          </p>
        </div>
      ) : null}
      {skipped.data && skipped.data.files > 0 ? (
        <div className="col-span-12 rounded-lg border border-warn bg-warn-soft px-4 py-3 text-xs">
          <p className="font-medium">
            {num(skipped.data.files)} Jomar files skipped {num(skipped.data.rows)} defect rows because their orders were not imported yet.
          </p>
          <p className="mt-1 text-ink-2">
            Versions before 1.0.4 did not keep those rows (this happens when the Jomar files are imported before the Cognos files). Choose those
            Jomar_Defect_Details files again, tick “Include files imported before” and choose Import all: rows of orders that exist now are linked, and
            the rest wait for their order instead of being skipped.
          </p>
        </div>
      ) : null}
      {waiting.data && waiting.data.rows > 0 ? (
        <div className="col-span-12 rounded-lg border border-line bg-surface px-4 py-2.5 text-xs text-ink-2">
          {num(waiting.data.rows)} defect rows ({num(waiting.data.orders)} orders, {money(waiting.data.cost)}) are waiting for their production order. They count in no
          figure and are linked automatically when the Cognos file with those orders is imported.
        </div>
      ) : null}
      {refresh.data && refresh.data.days > 1 ? (
        <div className="col-span-12 rounded-lg border border-line bg-surface px-4 py-3 text-xs">
          <p className="font-medium">
            {num(refresh.data.days)} defect days ({date(refresh.data.first)} to {date(refresh.data.last)}) were imported by version 1.0.0 and can hold repeated rows.
          </p>
          <p className="mt-1 text-ink-2">
            Jomar exports repeat each defect for about 29 days and its columns keep changing, so 1.0.0 stored changed rows again. Choose all your
            Jomar_Defect_Details files at once, tick “Include files imported before” and choose Import all: each day is refreshed from the newest
            export that covers it. Then compact the database in Backups.
          </p>
        </div>
      ) : null}
      <div className="col-span-12 space-y-3 xl:col-span-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void addFiles(e.dataTransfer.files);
          }}
          className={cn(
            'flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-8 text-center transition-colors',
            dragging ? 'border-focus bg-surface-2' : 'border-line-strong bg-surface',
          )}
        >
          <Upload size={18} className="text-ink-3" />
          <p className="mt-2 text-[13px] font-medium">Drop Excel or CSV files here</p>
          <p className="mt-1 max-w-xs text-xs text-ink-3">Workloss_Full_Detail and Jomar_Defect_Details exports (UTF-16 or UTF-8), or the master workbook.</p>
          <Button className="mt-3" size="sm" onClick={() => inputRef.current?.click()}>
            Choose files
          </Button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".csv,.tsv,.txt,.xlsx,.xlsm,.xls"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {items.length ? (
          <Card>
            <CardHeader
              title="Files"
              description={bulk ?? `${items.length} staged`}
              actions={
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-2xs text-ink-2" title="Files already imported are imported again; only changes are applied">
                    <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Include files imported before
                  </label>
                  <Button size="sm" variant="primary" disabled={!ready.length || Boolean(bulk)} onClick={() => void importAll()}>
                    Import all
                  </Button>
                </div>
              }
            />
            <ul className="mt-2 max-h-[420px] overflow-y-auto px-2 pb-2">
              {items.map((it) => (
                <li key={it.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(it.id)}
                    className={cn('flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left', selected === it.id ? 'bg-surface-3' : 'hover:bg-surface-2')}
                  >
                    <StatusIcon status={it.status} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium">{it.file.name}</span>
                      <span className="block truncate text-2xs text-ink-3">
                        {it.kind ? KIND_LABEL[it.kind] : 'Unknown content'}
                        {it.sheet ? `, sheet ${it.sheet}` : ''}
                        {it.result ? `, batch #${it.result.batchId}` : ''}
                      </span>
                    </span>
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label={`Remove ${it.file.name} from the list`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setItems((l) => l.filter((x) => x.id !== it.id));
                        if (selected === it.id) setSelected(null);
                      }}
                      className="rounded p-1 text-ink-3 hover:text-ink"
                    >
                      <Trash2 size={12} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </div>

      <div className="col-span-12 xl:col-span-8">
        {!current ? (
          <Card>
            <EmptyState icon={FileSpreadsheet} title="No file selected">
              Files are read on this computer. Nothing is written until you review the check and choose Import.
            </EmptyState>
          </Card>
        ) : (
          <FileReview
            item={current}
            force={force}
            setForce={setForce}
            onSheet={(sheet) => setItems((l) => l.map((x) => (x.id === current.id ? prepare(x, sheet) : x)))}
            onKind={(kind) => setItems((l) => l.map((x) => (x.id === current.id ? prepare(x, x.sheet, kind) : x)))}
            onMapping={(key, column) => patch(current.id, { mapping: { ...current.mapping, [key]: column }, plan: null, status: 'ready' })}
            onCheck={() => void check(current)}
            onImport={async (confirmedIds) => {
              if (!current.plan) return;
              try {
                const plan = current.plan.kind === 'workloss_detail' ? {...current.plan, confirmedMissingIds: confirmedIds} : current.plan;
                const r = await run(current, plan);
                toast.success('Import completed', `${num(r.inserted)} rows added, ${num(r.updated)} updated, ${num(r.skipped)} skipped. Batch #${r.batchId}.`);
              } catch (e) {
                toast.error('Import failed', message(e));
              }
            }}
            onSaveMapping={async () => {
              if (!current.source || !current.kind) return;
              await saveDataSource(await getDb(), { ...current.source, importKind: current.kind, sheet: current.sheet ?? current.source.sheet, mapping: current.mapping });
              await qc.invalidateQueries({ queryKey: ['data-sources'] });
              toast.success('Mapping saved', `Used next time for ${current.source.name}.`);
            }}
          />
        )}
      </div>
    </div>
  );
}

function StatusIcon({ status }: { status: Item['status'] }) {
  if (status === 'reading' || status === 'checking' || status === 'importing') return <Loader2 size={14} className="shrink-0 animate-spin text-ink-3" />;
  if (status === 'imported') return <CheckCircle2 size={14} className="shrink-0 text-good" />;
  if (status === 'error') return <XCircle size={14} className="shrink-0 text-bad" />;
  return <FileSpreadsheet size={14} className="shrink-0 text-ink-3" />;
}

function FileReview({
  item,
  force,
  setForce,
  onSheet,
  onKind,
  onMapping,
  onCheck,
  onImport,
  onSaveMapping,
}: {
  item: Item;
  force: boolean;
  setForce: (v: boolean) => void;
  onSheet: (s: string) => void;
  onKind: (k: ImportKind) => void;
  onMapping: (key: string, column: string | null) => void;
  onCheck: () => void;
  onImport: (confirmedIds?: number[]) => void;
  onSaveMapping: () => void;
}) {
  const [review, setReview] = useState<{plan: ImportPlan; ids: number[]} | null>(null);
  const picked = review && review.plan === item.plan ? review.ids : [];
  if (item.status === 'reading') {
    return (
      <Card>
        <EmptyState icon={Loader2} title={`Reading ${item.file.name}…`}>
          Large workbooks take a few seconds.
        </EmptyState>
      </Card>
    );
  }
  if (item.status === 'error' || !item.table) {
    return (
      <Card>
        <EmptyState icon={XCircle} title="This file cannot be imported">
          {item.message}
        </EmptyState>
      </Card>
    );
  }
  const t = item.table;
  const fields = item.kind ? FIELDS[item.kind] : [];
  const preview = item.kind ? normalizeRows(item.kind, { ...t, rows: t.rows.slice(0, 6), rowNumbers: t.rowNumbers.slice(0, 6) }, item.mapping, DEFAULT_OPTIONS) : null;
  const plan = item.plan;
  const duplicateFile = plan?.previousImport?.status === 'completed';
  const select = 'h-7 rounded-md border border-line bg-surface-2 px-2 text-xs text-ink';

  return (
    <div className="space-y-3">
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <FileSpreadsheet size={16} className="text-ink-3" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium">{item.file.name}</p>
            <p className="text-2xs text-ink-3">
              {(item.file.size / 1024).toFixed(0)} KB, {item.partial ? (item.plan ? `${num(item.plan.rowsTotal)} rows` : 'rows counted when checked') : `${num(t.rows.length)} rows`},{' '}
              {t.headers.length} columns
              {t.encoding ? `, ${t.encoding}` : ''}
              {t.delimiter ? `, ${t.delimiter === '\t' ? 'tab' : t.delimiter} separated` : ''}
              {item.source ? `, source: ${item.source.name}` : ''}
            </p>
          </div>
          {item.file.sheets.length ? (
            <label className="flex items-center gap-1.5 text-2xs text-ink-3">
              Sheet
              <select className={select} value={item.sheet ?? ''} onChange={(e) => onSheet(e.target.value)}>
                {item.file.sheets.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="flex items-center gap-1.5 text-2xs text-ink-3">
            Contains
            <select className={select} value={item.kind ?? ''} onChange={(e) => onKind(e.target.value as ImportKind)}>
              <option value="" disabled>
                Choose…
              </option>
              {(Object.keys(KIND_LABEL) as ImportKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {item.message ? <p className="mt-3 text-xs text-bad-ink">{item.message}</p> : null}
      </Card>

      {item.kind ? (
        <Card>
          <CardHeader
            title="Column mapping"
            description="Matched automatically from the headers; change any field that is wrong"
            actions={item.source ? <Button size="sm" variant="ghost" onClick={onSaveMapping}>Save mapping to source</Button> : null}
          />
          <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 px-4 pt-3 pb-4 md:grid-cols-2">
            {fields.map((f) => (
              <label key={f.key} className="flex items-center gap-2 text-xs" title={f.help}>
                <span className="w-44 shrink-0 truncate text-ink-2">
                  {f.label}
                  {f.required ? <span className="text-bad-ink"> *</span> : null}
                </span>
                <select
                  className={cn(select, 'min-w-0 flex-1', f.required && !item.mapping[f.key] && 'border-bad')}
                  value={item.mapping[f.key] ?? ''}
                  onChange={(e) => onMapping(f.key, e.target.value || null)}
                >
                  <option value="">Not in this file</option>
                  {t.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </Card>
      ) : null}

      {preview && !preview.missingRequired.length ? (
        <Card>
          <CardHeader title="Preview" description="First rows as they will be stored" />
          <div className="overflow-x-auto px-4 pt-3 pb-4">
            <table className="text-2xs">
              <thead>
                <tr>
                  <th className="pr-4 pb-1 text-left font-medium text-ink-3">Row</th>
                  {fields.filter((f) => item.mapping[f.key]).map((f) => (
                    <th key={f.key} className="pr-4 pb-1 text-left font-medium whitespace-nowrap text-ink-3">
                      {f.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.rowNumber}>
                    <td className="pr-4 text-ink-3 tabular">{r.rowNumber}</td>
                    {fields.filter((f) => item.mapping[f.key]).map((f) => (
                      <td key={f.key} className="max-w-40 truncate pr-4 whitespace-nowrap tabular">
                        {r.values[f.key] === null || r.values[f.key] === undefined ? <span className="text-ink-3">—</span> : String(r.values[f.key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {preview.errors.length ? <p className="mt-2 text-2xs text-bad-ink">{preview.errors[0]?.message} (row {preview.errors[0]?.rowNumber})</p> : null}
          </div>
        </Card>
      ) : null}

      {item.kind ? (
        <Card className="p-4">
          {!plan ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-ink-3">Check the file against the database to see what will change. Nothing is written yet.</p>
              <Button variant="primary" size="sm" onClick={onCheck} disabled={item.status === 'checking'}>
                {item.status === 'checking' ? 'Checking…' : 'Check file'}
              </Button>
            </div>
          ) : (
            <PlanSummary plan={plan} />
          )}
          {plan?.kind === 'workloss_detail' && item.status !== 'imported' && Boolean(plan.missingSourceOrders?.length) ? (
            <div className="mt-4 rounded-lg border border-line p-3 space-y-2">
              <p className="font-medium text-sm">Source reconciliation · {plan.missingSourceOrders!.length} candidates</p>
              <p className="text-xs text-ink-2">Select only orders confirmed absent from a complete, same-scope Cognos export. Unselected orders stay in analysis. Selected orders and their history are retained but excluded from Workloss calculations until they reappear in a current snapshot. Bulk import never applies exclusions.</p>
              <div className="max-h-64 overflow-auto space-y-1">
                {plan.missingSourceOrders!.map((o) => (
                  <label key={o.id} className="flex items-center gap-2 text-xs border-b border-line py-2">
                    <input type="checkbox" checked={picked.includes(o.id)} onChange={(e) => setReview({plan, ids:e.target.checked ? [...picked,o.id] : picked.filter(id=>id!==o.id)})}/>
                    <span className="flex-1">{o.orderNumber} · {o.productionDate} · {o.machine}</span><span className="tabular">{money(o.net,{decimals:2})}</span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-ink-2">{picked.length} selected · Net Workloss removed: {money(plan.missingSourceOrders!.filter(o=>picked.includes(o.id)).reduce((sum,o)=>sum+o.net,0),{decimals:2})}</p>
            </div>
          ) : null}
          {plan && item.status !== 'imported' ? (
            <div className="mt-4 flex flex-wrap items-center justify-end gap-3 border-t border-line pt-3">
              {duplicateFile ? (
                <label className="mr-auto flex items-center gap-2 text-xs text-warn-ink">
                  <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
                  This exact file was imported on {date(plan.previousImport!.importedAt.slice(0, 10))}. Import it again anyway (only changes are applied).
                </label>
              ) : null}
              <Button variant="ghost" size="sm" onClick={onCheck}>
                Check again
              </Button>
              <Button variant="primary" size="sm" disabled={item.status === 'importing' || (duplicateFile && !force)} onClick={() => onImport(picked)}>
                {item.status === 'importing' ? 'Importing…' : picked.length ? `Import & exclude ${picked.length} selected` : 'Import'}
              </Button>
            </div>
          ) : null}
          {item.result ? (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-good-ink">
              <CheckCircle2 size={13} /> Imported as batch #{item.result.batchId}: {num(item.result.inserted)} rows added, {num(item.result.updated)} updated,{' '}
              {num(item.result.skipped)} skipped, {num(item.result.failed)} with errors.
            </p>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: 'bad' | 'warn'; hint?: string }) {
  return (
    <div>
      <p className="text-2xs text-ink-3">{label}</p>
      <p className={cn('text-sm font-medium tabular', tone === 'bad' && 'text-bad-ink', tone === 'warn' && 'text-warn-ink')}>{value}</p>
      {hint ? <p className="text-2xs text-ink-3">{hint}</p> : null}
    </div>
  );
}

function PlanSummary({ plan }: { plan: ImportPlan }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {plan.kind === 'workloss_detail' ? (
          <>
            <Stat label="New orders" value={num(plan.stats.newOrders)} />
            <Stat label="Orders updated (newer snapshot)" value={num(plan.stats.replacedOrders)} />
            <Stat label="Unchanged or older" value={num(plan.stats.unchangedOrders + plan.stats.olderOrders)} />
            <Stat label="Net Workloss applied" value={money(plan.stats.netWorkloss, { decimals: 2 })} />
            <Stat label="Component rows" value={num(plan.stats.components)} />
            <Stat label="Exact duplicate rows" value={num(plan.stats.duplicateRows)} />
            <Stat label="Report date" value={date(plan.reportDate)} />
            <Stat label="Rows with errors" value={num(plan.errors.length)} tone={plan.errors.length ? 'bad' : undefined} />
          </>
        ) : plan.kind === 'defect_detail' ? (
          <>
            <Stat label="New defect rows" value={num(plan.stats.newRows)} />
            <Stat label="Already stored, unchanged" value={num(plan.stats.duplicateRows)} />
            <Stat label="Older versions replaced" value={num(plan.stats.removedRows)} />
            <Stat label="Days refreshed" value={num(plan.stats.replacedDays)} />
            <Stat label="Export date" value={date(plan.snapshotDate)} />
            <Stat label="Waiting for their order" value={num(plan.stats.unmatchedRows)} hint={plan.stats.pendingRows ? `${num(plan.stats.pendingRows)} new; linked when the order is imported` : undefined} />
            <Stat label="Defect cost added" value={money(plan.stats.cost, { decimals: 2 })} />
            <Stat label="Rows with errors" value={num(plan.errors.length)} tone={plan.errors.length ? 'bad' : undefined} />
          </>
        ) : (
          <>
            <Stat label="New catalog entries" value={num(plan.stats.newDefects)} />
            <Stat label="Entries updated" value={num(plan.stats.updatedDefects)} />
            <Stat label="Rows with errors" value={num(plan.errors.length)} tone={plan.errors.length ? 'bad' : undefined} />
          </>
        )}
      </div>
      {plan.kind === 'workloss_detail' && (plan.stats.newPrograms.length || plan.stats.newMachines.length) ? (
        <p className="text-xs text-ink-3">
          Creates {plan.stats.newPrograms.length} programs, {plan.stats.newMachines.length} machines ({plan.stats.newMachines.join(', ') || 'none'}) and{' '}
          {plan.stats.newClasses.length} classes.
        </p>
      ) : null}
      {plan.warnings.map((w) => (
        <p key={w} className="flex gap-2 text-xs text-warn-ink">
          <AlertTriangle size={13} className="mt-px shrink-0" />
          {w}
        </p>
      ))}
      {plan.errors.length ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-bad-ink">
            {num(plan.errors.length)} rows will be skipped because of errors <Badge tone="bad">see rows</Badge>
          </summary>
          <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
            {plan.errors.slice(0, 200).map((e, i) => (
              <li key={i} className="text-ink-2">
                <span className="text-ink-3 tabular">Row {e.rowNumber}:</span> {e.message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
