/**
 * Import persistence: planning against the current database, atomic execution with a change
 * journal, safe rollback, history, errors and data sources.
 */
import type { DbAdapter, SqlValue, Statement } from '@/database/adapter';
import { hashString, type NormalizedRow, type RowError } from '@/services/import/normalize';
import { inferProcessType, reportDateFromFileName, type ImportKind, type ImportOptions } from '@/services/import/profiles';
import { todayISO } from '@/utils/dates';
import { PENDING_JSON, promotePendingDefects } from './defect-pending-sql';
import { LINK_BAKE_ORDERS_SQL } from './order-links-sql';

/** Program of an imported code; a program merged into another resolves to the survivor (migration 014). */
const PROGRAM_ID = '(SELECT COALESCE(merged_into_id, id) FROM programs WHERE code = ?)';

const CHUNK = 400;
const BATCH: SqlValue = { $insertId: 0 };

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

async function selectIn<T>(db: DbAdapter, sqlBefore: string, values: SqlValue[], sqlAfter = ''): Promise<T[]> {
  const out: T[] = [];
  for (const part of chunks(values, 500)) {
    out.push(...(await db.select<T>(`${sqlBefore} (${marks(part.length)}) ${sqlAfter}`, part)));
  }
  return out;
}

function multiInsert<T>(head: string, tuple: string, rows: T[], params: (row: T) => SqlValue[]): Statement[] {
  return chunks(rows, 200).map((c) => ({ sql: `${head} VALUES ${c.map(() => tuple).join(',\n')}`, params: c.flatMap(params) }));
}

const KNOWN_MACHINE_NAMES: Record<string, [string, number]> = { SLF01: ['Flame 1', 1], SLF02: ['Flame 2', 2] };

// ------------------------------------------------------------------------------------------------
// Plans
// ------------------------------------------------------------------------------------------------

export interface FileInfo {
  fileName: string;
  fileHash: string;
  fileSize: number;
  sheet: string | null;
  dataSourceId: number | null;
  mapping: Record<string, string | null>;
}

export interface PreviousImport {
  id: number;
  importedAt: string;
  status: string;
}

interface BasePlan {
  file: FileInfo;
  rowsTotal: number;
  errors: RowError[];
  excludedRows: number;
  previousImport: PreviousImport | null;
  warnings: string[];
}

interface ComponentPlan {
  component: string;
  fgc: number;
  net: number;
  preLam: number;
  unexplainedCost: number;
  unexplainedQty: number;
  gross: number | null;
  toBeReworkedQty: number | null;
  rowNumber: number;
  raw: Record<string, unknown>;
  hash: string;
}

export interface OrderPlan {
  orderNumber: string;
  program: string;
  machine: string;
  cls: string | null;
  subprogram: string | null;
  stockItem: string | null;
  productionDate: string;
  runDatetime: string | null;
  shift: string | null;
  shiftDate: string | null;
  produced: number;
  rejected: number;
  orderStatus: string | null;
  reportDate: string;
  components: ComponentPlan[];
  sourceRows: number;
  action: 'insert' | 'replace' | 'unchanged' | 'older';
  existing: Record<string, unknown> | null;
  existingComponents: Record<string, unknown>[];
}

export interface MissingSourceOrder {
  id: number;
  orderNumber: string;
  productionDate: string;
  machine: string;
  net: number;
  finished: number;
  previous: Record<string, unknown>;
}

export interface WorklossPlan extends BasePlan {
  kind: 'workloss_detail';
  reportDate: string;
  orders: OrderPlan[];
  /** Candidates, not automatically excluded: manual review of complete source scope is required. */
  missingSourceOrders?: MissingSourceOrder[];
  confirmedMissingIds?: number[];
  stats: {
    newOrders: number;
    replacedOrders: number;
    unchangedOrders: number;
    olderOrders: number;
    olderSnapshotRows: number;
    components: number;
    duplicateRows: number;
    mergedRows: number;
    newPrograms: string[];
    newMachines: string[];
    newClasses: string[];
    netWorkloss: number;
  };
}

export interface DefectRowPlan {
  orderNumber: string;
  defect: string;
  date: string | null;
  quantity: number;
  cost: number;
  rollId: string | null;
  hash: string;
  rowNumber: number;
  raw: Record<string, unknown>;
}

export interface DefectPlan extends BasePlan {
  kind: 'defect_detail';
  /** Date of the export (file name, else its latest defect date). */
  snapshotDate: string;
  /** New rows whose order is imported (to defect_records). */
  rows: DefectRowPlan[];
  /** New rows whose order is not imported yet (to defect_pending; linked when the order arrives). */
  pendingRows: DefectRowPlan[];
  /** Imported rows of the replaced days that the newer export no longer has (older versions of changed rows). */
  removeIds: number[];
  /** Waiting rows of the replaced days that the newer export no longer has. */
  removePendingIds: number[];
  /** Days this export replaces, with their previous snapshot row; `partial` for the export's cut first day. */
  replaceDays: { date: string; partial: boolean; previous: Record<string, unknown> | null }[];
  stats: {
    newRows: number;
    /** New rows kept until their order is imported. */
    pendingRows: number;
    duplicateRows: number;
    /** Rows of the export whose order is not imported (new or already waiting). */
    unmatchedRows: number;
    removedRows: number;
    removedPendingRows: number;
    replacedDays: number;
    keptDays: string[];
    newDefects: string[];
    cost: number;
  };
}

export interface CatalogPlan extends BasePlan {
  kind: 'defect_catalog';
  entries: { code: string; category: string | null; rule: 'include' | 'exclude'; active: boolean }[];
  existing: Record<string, unknown>[];
  stats: { newDefects: number; updatedDefects: number };
}

export type ImportPlan = WorklossPlan | DefectPlan | CatalogPlan;

export async function findPreviousImport(db: DbAdapter, fileHash: string, sheet: string | null): Promise<PreviousImport | null> {
  const rows = await db.select<{ id: number; imported_at: string; status: string }>(
    `SELECT id, imported_at, status FROM import_batches WHERE file_hash = ? AND IFNULL(sheet_name, '') = IFNULL(?, '')
     ORDER BY id DESC LIMIT 1`,
    [fileHash, sheet],
  );
  const r = rows[0];
  return r ? { id: Number(r.id), importedAt: r.imported_at, status: r.status } : null;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
/** Number or null: a column the file does not have stays unknown instead of becoming 0. */
const optNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const addOpt = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : a + b);
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
const round = (n: number) => Math.round(n * 10000) / 10000;

function componentSignature(c: { component: string; fgc: number; net: number; preLam: number; unexplainedCost: number; unexplainedQty: number; gross: number | null; toBeReworkedQty: number | null }[]) {
  return c
    .map((x) => [x.component, round(x.fgc), round(x.net), round(x.preLam), round(x.unexplainedCost), round(x.unexplainedQty), x.gross === null ? '' : round(x.gross), x.toBeReworkedQty === null ? '' : round(x.toBeReworkedQty)].join('|'))
    .sort()
    .join('\n');
}

export async function planWorkloss(
  db: DbAdapter,
  file: FileInfo,
  rows: NormalizedRow[],
  meta: { rowsTotal: number; errors: RowError[]; excludedRows: number; fileReportDate: string | null; options: ImportOptions },
): Promise<WorklossPlan> {
  const warnings: string[] = [];
  const fallbackDate = meta.fileReportDate ?? meta.options.fallbackReportDate ?? todayISO();
  if (!meta.fileReportDate && !rows.some((r) => r.values.report_date)) {
    warnings.push(`No report date in the file name or columns; ${fallbackDate} is used as the snapshot date.`);
  }

  const groups = new Map<string, NormalizedRow[]>();
  for (const r of rows) {
    const key = String(r.values.order_number);
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }

  let duplicateRows = 0;
  let mergedRows = 0;
  let inconsistent = 0;
  let olderSnapshotRows = 0;
  let olderSnapshotNet = 0;
  const multiSnapshotOrders = new Set<string>();
  const orders: OrderPlan[] = [];
  for (const [orderNumber, all] of groups) {
    // Several snapshots of one order in the same file: keep the latest report date only.
    const dates = new Set(all.map((r) => str(r.values.report_date) ?? fallbackDate));
    let list = all;
    if (dates.size > 1) {
      multiSnapshotOrders.add(orderNumber);
      if (!meta.options.keepAllSnapshots) {
        const latest = [...dates].sort().pop()!;
        list = all.filter((r) => (str(r.values.report_date) ?? fallbackDate) === latest);
        const dropped = all.filter((r) => (str(r.values.report_date) ?? fallbackDate) !== latest);
        olderSnapshotRows += dropped.length;
        olderSnapshotNet += dropped.reduce((t, r) => t + num(r.values.net_workloss), 0);
      }
    }
    const first = list[0]!.values;
    const seen = new Set<string>();
    const comps = new Map<string, ComponentPlan>();
    for (const r of list) {
      const v = r.values;
      if (v.program !== first.program || v.machine !== first.machine || v.production_date !== first.production_date) inconsistent++;
      const rowHash = hashString(JSON.stringify(r.raw));
      if (seen.has(rowHash)) {
        duplicateRows++;
        continue;
      }
      seen.add(rowHash);
      const component = String(v.component ?? '');
      const existing = comps.get(component);
      const values = {
        fgc: num(v.finished_goods_cost),
        net: num(v.net_workloss),
        preLam: num(v.pre_lam_alloc),
        unexplainedCost: num(v.unexplained_cost),
        unexplainedQty: num(v.unexplained_qty),
        gross: optNum(v.gross_workloss),
        toBeReworkedQty: optNum(v.to_be_reworked_qty),
      };
      if (existing) {
        mergedRows++;
        existing.fgc += values.fgc;
        existing.net += values.net;
        existing.preLam += values.preLam;
        existing.unexplainedCost += values.unexplainedCost;
        existing.unexplainedQty += values.unexplainedQty;
        existing.gross = addOpt(existing.gross, values.gross);
        existing.toBeReworkedQty = addOpt(existing.toBeReworkedQty, values.toBeReworkedQty);
      } else {
        comps.set(component, { component, ...values, rowNumber: r.rowNumber, raw: r.raw, hash: rowHash });
      }
    }
    const date = String(first.production_date);
    const time = str(first.run_time);
    orders.push({
      orderNumber,
      program: String(first.program),
      machine: String(first.machine).toUpperCase(),
      cls: str(first.class),
      subprogram: str(first.subprogram),
      stockItem: str(first.stock_item),
      productionDate: date,
      runDatetime: time ? `${date}T${time}` : null,
      shift: str(first.shift),
      shiftDate: str(first.shift_date),
      produced: Math.max(0, ...list.map((r) => num(r.values.produced_qty))),
      rejected: Math.max(0, ...list.map((r) => num(r.values.rejected_qty))),
      orderStatus: str(first.order_status),
      reportDate: str(first.report_date) ?? fallbackDate,
      components: [...comps.values()],
      sourceRows: list.length,
      action: 'insert',
      existing: null,
      existingComponents: [],
    });
  }
  if (multiSnapshotOrders.size) {
    warnings.push(
      meta.options.keepAllSnapshots
        ? `${multiSnapshotOrders.size} orders appear in more than one snapshot (report date) in this file; all snapshots were added together as configured.`
        : `${multiSnapshotOrders.size} orders appear in more than one snapshot (report date) in this file. Only the latest snapshot of each order was kept; ${olderSnapshotRows} rows from older snapshots (Net Workloss $${olderSnapshotNet.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) were not added, so they are not counted twice.`,
    );
  }
  if (inconsistent) warnings.push(`${inconsistent} rows disagree with the first row of their order on program, machine or date; the first row is used.`);
  if (mergedRows) warnings.push(`${mergedRows} rows repeat an order and component with different values; their amounts were added together.`);

  // Compare with the database.
  const existing = await selectIn<Record<string, unknown>>(db, 'SELECT * FROM production_orders WHERE order_number IN', orders.map((o) => o.orderNumber));
  const byNumber = new Map(existing.map((e) => [String(e.order_number), e]));
  const existingComps = existing.length
    ? await selectIn<Record<string, unknown>>(db, 'SELECT * FROM workloss_records WHERE production_order_id IN', existing.map((e) => Number(e.id)))
    : [];
  const compsByOrder = new Map<number, Record<string, unknown>[]>();
  for (const c of existingComps) {
    const id = Number(c.production_order_id);
    compsByOrder.set(id, [...(compsByOrder.get(id) ?? []), c]);
  }

  for (const o of orders) {
    const e = byNumber.get(o.orderNumber);
    if (!e) continue;
    o.existing = e;
    o.existingComponents = compsByOrder.get(Number(e.id)) ?? [];
    const latest = str(e.latest_report_date);
    const missingOn = str(e.source_missing_on);
    if ((latest && latest > o.reportDate) || (missingOn && missingOn > o.reportDate)) {
      o.action = 'older';
      continue;
    }
    const before = componentSignature(
      o.existingComponents.map((c) => ({
        component: String(c.component),
        fgc: num(c.finished_goods_cost),
        net: num(c.net_workloss),
        preLam: num(c.pre_lam_alloc),
        unexplainedCost: num(c.unexplained_cost),
        unexplainedQty: num(c.unexplained_qty),
        gross: optNum(c.gross_workloss),
        toBeReworkedQty: optNum(c.to_be_reworked_qty),
      })),
    );
    const sameOrder =
      str(e.production_date) === o.productionDate &&
      round(num(e.produced_qty)) === round(o.produced) &&
      round(num(e.rejected_qty)) === round(o.rejected) &&
      (str(e.order_status) ?? null) === o.orderStatus &&
      Number(e.is_demo) === 0 && !missingOn;
    o.action = sameOrder && before === componentSignature(o.components) ? 'unchanged' : 'replace';
  }

  const distinct = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => Boolean(x)))];
  const missing = async (table: string, codes: string[]) => {
    if (!codes.length) return [];
    const found = new Set(
      (await selectIn<{ code: string }>(db, `SELECT code FROM ${table} WHERE is_demo = 0 AND UPPER(code) IN`, codes.map((c) => c.toUpperCase()))).map((r) => r.code.toUpperCase()),
    );
    return codes.filter((c) => !found.has(c.toUpperCase()));
  };
  const active = orders.filter((o) => o.action === 'insert' || o.action === 'replace');
  const reportDates = orders.map((o) => o.reportDate).sort();
  const missingSourceOrders: MissingSourceOrder[] = [];
  // Scope is only a candidate range. A filename and min/max dates cannot prove an export is complete.
  // Do not offer exclusions if there are failed/excluded rows, mixed snapshot dates or no reliable file date.
  if (orders.length && meta.fileReportDate && !meta.errors.length && !meta.excludedRows
      && new Set(reportDates).size === 1 && !meta.options.keepAllSnapshots) {
    const dates = orders.map((o) => o.productionDate).sort();
    const snapshot = reportDates[0]!;
    const present = new Set(orders.map((o) => o.orderNumber));
    const candidates = await db.select<Record<string, unknown>>(
      `SELECT po.*, m.code AS reconciliation_machine,
        COALESCE((SELECT SUM(w.net_workloss) FROM workloss_records w WHERE w.production_order_id=po.id),0) AS reconciliation_net,
        COALESCE((SELECT SUM(w.finished_goods_cost) FROM workloss_records w WHERE w.production_order_id=po.id),0) AS reconciliation_finished
       FROM production_orders po JOIN machines m ON m.id=po.machine_id
       WHERE po.production_date BETWEEN ? AND ? AND po.is_demo=0 AND po.source_missing_on IS NULL
         AND po.latest_report_date IS NOT NULL AND po.latest_report_date < ?
       ORDER BY ABS(reconciliation_net) DESC, po.order_number`,
      [dates[0]!, dates.at(-1)!, snapshot],
    );
    for (const row of candidates) {
      if (present.has(String(row.order_number))) continue;
      const { reconciliation_machine, reconciliation_net, reconciliation_finished, ...previous } = row;
      missingSourceOrders.push({id:Number(row.id), orderNumber:String(row.order_number), productionDate:String(row.production_date),
        machine:String(reconciliation_machine), net:Number(reconciliation_net), finished:Number(reconciliation_finished), previous});
    }
    if (missingSourceOrders.length) warnings.push(`${missingSourceOrders.length} existing orders are absent from this file's observed date range. Review only if the export has the same full scope. No orders are excluded without explicit selection.`);
  }

  return {
    kind: 'workloss_detail',
    file,
    rowsTotal: meta.rowsTotal,
    errors: meta.errors,
    excludedRows: meta.excludedRows,
    previousImport: await findPreviousImport(db, file.fileHash, file.sheet),
    warnings,
    reportDate: reportDates[reportDates.length - 1] ?? fallbackDate,
    orders,
    missingSourceOrders,
    stats: {
      newOrders: orders.filter((o) => o.action === 'insert').length,
      replacedOrders: orders.filter((o) => o.action === 'replace').length,
      unchangedOrders: orders.filter((o) => o.action === 'unchanged').length,
      olderOrders: orders.filter((o) => o.action === 'older').length,
      components: active.reduce((s, o) => s + o.components.length, 0),
      olderSnapshotRows,
      duplicateRows,
      mergedRows,
      newPrograms: await missing('programs', distinct(active.map((o) => o.program))),
      newMachines: await missing('machines', distinct(active.map((o) => o.machine))),
      newClasses: await missing('workloss_classes', distinct(active.map((o) => o.cls))),
      netWorkloss: active.reduce((s, o) => s + o.components.reduce((t, c) => t + c.net, 0), 0),
    },
  };
}

/**
 * Jomar exports are rolling snapshots (about 29 days). Rows of a defect keep changing for days (LastMachine,
 * LastRunDate, Defect Location, quantities), so a row is not identified by its content alone. Each export is the
 * truth for the days it covers: for those days, rows it no longer has are removed and rows it adds are inserted;
 * unchanged rows stay. Exceptions: days already replaced by a newer export, and the first day of the export, which
 * is cut by the export time: it is stored only when nothing better is there, marked partial, and any export that
 * covers that day in full replaces it later.
 * Rows whose order is not imported yet wait in defect_pending (see defect-pending-sql.ts) instead of being skipped.
 */
export async function planDefects(
  db: DbAdapter,
  file: FileInfo,
  rows: NormalizedRow[],
  meta: { rowsTotal: number; errors: RowError[]; excludedRows: number },
): Promise<DefectPlan> {
  const occurrences = new Map<string, number>();
  const planned: DefectRowPlan[] = rows.map((r) => {
    const base = hashString(JSON.stringify(r.raw));
    const n = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, n);
    return {
      orderNumber: String(r.values.order_number),
      defect: String(r.values.defect).trim().toUpperCase(),
      date: str(r.values.defect_date),
      quantity: num(r.values.quantity),
      cost: num(r.values.cost),
      rollId: str(r.values.roll_id),
      hash: `${base}#${n}`,
      rowNumber: r.rowNumber,
      raw: r.raw,
    };
  });

  const days = [...new Set(planned.map((p) => p.date).filter((d): d is string => Boolean(d)))].sort();
  const snapshotDate = reportDateFromFileName(file.fileName) ?? days.at(-1) ?? todayISO();
  const snaps = new Map(
    (await selectIn<Record<string, unknown>>(db, 'SELECT * FROM defect_snapshot_days WHERE defect_date IN', days)).map((r) => [String(r.defect_date), r]),
  );
  const firstDay = days.length > 1 ? days[0] : undefined;
  const storedOnFirstDay =
    firstDay !== undefined && !snaps.has(firstDay)
      ? Number(
          (
            await db.select<{ n: number }>(
              `SELECT (SELECT COUNT(*) FROM defect_records WHERE defect_date = ? AND is_demo = 0) + (SELECT COUNT(*) FROM defect_pending WHERE defect_date = ?) AS n`,
              [firstDay, firstDay],
            )
          )[0]?.n ?? 0,
        ) > 0
      : false;
  const keptDays: string[] = [];
  const replace = new Map<string, boolean>();
  for (const d of days) {
    const partial = d === firstDay;
    const snap = snaps.get(d);
    if (snap) {
      const snapPartial = Number(snap.is_partial ?? 0) === 1;
      if (!partial && snapPartial) replace.set(d, partial); // a full day always replaces a cut one
      else if (partial && !snapPartial) keptDays.push(d); // a cut day never replaces a full one
      else if (String(snap.snapshot_date) > snapshotDate) keptDays.push(d); // same kind: the newer export wins
      else replace.set(d, partial);
    } else if (partial && storedOnFirstDay) keptDays.push(d); // rows stored before snapshots were tracked
    else replace.set(d, partial);
  }

  // Rows considered: the replaced days plus rows without a date (those can only be added once).
  const replaceList = [...replace.keys()];
  const considered = planned.filter((p) => (p.date ? replace.has(p.date) : true));
  const undatedHashes = considered.filter((p) => !p.date).map((p) => p.hash);
  const [existing, existingPending, undated, undatedPending] = await Promise.all([
    selectIn<{ id: number; h: string }>(db, 'SELECT id, source_row_hash AS h FROM defect_records WHERE is_demo = 0 AND defect_date IN', replaceList),
    selectIn<{ id: number; h: string }>(db, 'SELECT id, source_row_hash AS h FROM defect_pending WHERE defect_date IN', replaceList),
    selectIn<{ h: string }>(db, 'SELECT source_row_hash AS h FROM defect_records WHERE source_row_hash IN', undatedHashes),
    selectIn<{ h: string }>(db, 'SELECT source_row_hash AS h FROM defect_pending WHERE source_row_hash IN', undatedHashes),
  ]);
  const existingHashes = new Set([...existing, ...existingPending, ...undated, ...undatedPending].map((e) => e.h));
  const fileHashes = new Set(considered.map((p) => p.hash));
  const removeIds = existing.filter((e) => !fileHashes.has(e.h)).map((e) => Number(e.id));
  const removePendingIds = existingPending.filter((e) => !fileHashes.has(e.h)).map((e) => Number(e.id));

  const orders = new Set(
    (await selectIn<{ n: string }>(db, 'SELECT order_number AS n FROM production_orders WHERE order_number IN', [...new Set(considered.map((p) => p.orderNumber))])).map((r) => r.n),
  );
  const fresh = considered.filter((p) => !existingHashes.has(p.hash));
  const matched = fresh.filter((p) => orders.has(p.orderNumber));
  const pendingRows = fresh.filter((p) => !orders.has(p.orderNumber));
  const unmatchedRows = considered.filter((p) => !orders.has(p.orderNumber)).length;
  const defectCodes = [...new Set(matched.map((p) => p.defect))];
  const knownDefects = new Set(
    (await selectIn<{ code: string }>(db, 'SELECT UPPER(code) AS code FROM defects WHERE is_demo = 0 AND UPPER(code) IN', defectCodes)).map((r) => r.code),
  );
  const warnings: string[] = [];
  if (unmatchedRows) {
    warnings.push(
      `${unmatchedRows} rows belong to orders that are not imported yet. They are kept apart, count in no figure, and are linked automatically when the Cognos file with those orders is imported.`,
    );
  }
  const newer = keptDays.filter((d) => d !== firstDay);
  if (newer.length) warnings.push(`${newer.length} days were already replaced by a newer export and are kept as they are.`);
  if (removeIds.length) warnings.push(`${removeIds.length} stored rows of the covered days are replaced by this export (older versions of changed rows).`);
  return {
    kind: 'defect_detail',
    file,
    rowsTotal: meta.rowsTotal,
    errors: meta.errors,
    excludedRows: meta.excludedRows,
    previousImport: await findPreviousImport(db, file.fileHash, file.sheet),
    warnings,
    snapshotDate,
    rows: matched,
    pendingRows,
    removeIds,
    removePendingIds,
    replaceDays: [...replace.entries()].map(([date, partial]) => ({ date, partial, previous: (snaps.get(date) as Record<string, unknown> | undefined) ?? null })),
    stats: {
      newRows: matched.length,
      pendingRows: pendingRows.length,
      duplicateRows: considered.length - fresh.length,
      unmatchedRows,
      removedRows: removeIds.length,
      removedPendingRows: removePendingIds.length,
      replacedDays: replace.size,
      keptDays,
      newDefects: defectCodes.filter((c) => !knownDefects.has(c)),
      cost: matched.reduce((t, p) => t + p.cost, 0),
    },
  };
}

export async function planCatalog(
  db: DbAdapter,
  file: FileInfo,
  rows: NormalizedRow[],
  meta: { rowsTotal: number; errors: RowError[]; excludedRows: number },
): Promise<CatalogPlan> {
  const byCode = new Map<string, CatalogPlan['entries'][number]>();
  for (const r of rows) {
    const code = String(r.values.defect).trim().toUpperCase();
    const rule = String(r.values.ranking_rule ?? 'include').trim().toLowerCase() === 'exclude' ? 'exclude' : 'include';
    byCode.set(code, { code, category: str(r.values.category), rule, active: r.values.active !== false });
  }
  const entries = [...byCode.values()];
  const existing = await selectIn<Record<string, unknown>>(db, 'SELECT * FROM defects WHERE UPPER(code) IN', entries.map((e) => e.code));
  return {
    kind: 'defect_catalog',
    file,
    rowsTotal: meta.rowsTotal,
    errors: meta.errors,
    excludedRows: meta.excludedRows,
    previousImport: await findPreviousImport(db, file.fileHash, file.sheet),
    warnings: [],
    entries,
    existing,
    stats: { newDefects: entries.length - existing.length, updatedDefects: existing.length },
  };
}

// ------------------------------------------------------------------------------------------------
// Execution
// ------------------------------------------------------------------------------------------------

export interface ImportResult {
  batchId: number;
  inserted: number;
  updated: number;
  skipped: number;
  failed: number;
}

function journal(rows: { table: string; id: number; op: 'update' | 'delete'; previous: Record<string, unknown> }[]): Statement[] {
  return multiInsert(
    'INSERT INTO import_changes (import_batch_id, table_name, record_id, operation, previous_data)',
    '(?, ?, ?, ?, ?)',
    rows,
    (r) => [BATCH, r.table, r.id, r.op, JSON.stringify(r.previous)],
  );
}

/**
 * Journals every row of `table` stamped with this batch that is not journaled as updated (i.e. inserted rows).
 * A deleted row's id can be reused by a row inserted in the same batch, so deletions do not exclude an id.
 */
function journalInserts(table: 'production_orders' | 'workloss_records' | 'defect_records' | 'defect_pending' | 'defect_snapshot_days'): Statement {
  return {
    sql: `INSERT INTO import_changes (import_batch_id, table_name, record_id, operation)
          SELECT ?, '${table}', id, 'insert' FROM ${table}
          WHERE import_batch_id = ? AND id NOT IN (
            SELECT record_id FROM import_changes WHERE import_batch_id = ? AND table_name = '${table}' AND operation <> 'delete')`,
    params: [BATCH, BATCH, BATCH],
  };
}

function batchStatement(plan: ImportPlan, counts: Omit<ImportResult, 'batchId'>, sourceKind: ImportKind): Statement {
  const reportDate = plan.kind === 'workloss_detail' ? plan.reportDate : plan.kind === 'defect_detail' ? plan.snapshotDate : null;
  return {
    sql: `INSERT INTO import_batches (data_source_id, kind, file_name, file_hash, file_size, sheet_name, report_date, status,
            rows_total, rows_inserted, rows_updated, rows_skipped, rows_failed, column_mapping, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      plan.file.dataSourceId, sourceKind, plan.file.fileName, plan.file.fileHash, plan.file.fileSize, plan.file.sheet, reportDate,
      plan.rowsTotal, counts.inserted, counts.updated, counts.skipped, counts.failed, JSON.stringify(plan.file.mapping),
      plan.warnings.join('\n') || null,
    ],
  };
}

function errorStatements(errors: RowError[], kind: 'error' | 'unmatched' = 'error'): Statement[] {
  return multiInsert(
    'INSERT INTO import_errors (import_batch_id, row_number, column_name, message, raw_value, kind)',
    '(?, ?, ?, ?, ?, ?)',
    errors.slice(0, 5000),
    (e) => [BATCH, e.rowNumber, e.column, e.message, e.rawValue, kind],
  );
}

function auditStatement(summary: string): Statement {
  return {
    sql: "INSERT INTO audit_logs (entity_type, entity_id, operation, summary) VALUES ('import_batch', ?, 'import', ?)",
    params: [BATCH, summary],
  };
}

function workloss(plan: WorklossPlan): { statements: Statement[]; counts: Omit<ImportResult, 'batchId'> } {
  const s: Statement[] = [];
  const inserts = plan.orders.filter((o) => o.action === 'insert');
  const replaces = plan.orders.filter((o) => o.action === 'replace');
  const active = [...inserts, ...replaces];
  const counts = {
    inserted: inserts.reduce((n, o) => n + o.sourceRows, 0),
    updated: replaces.reduce((n, o) => n + o.sourceRows, 0),
    skipped: plan.orders.filter((o) => o.action === 'unchanged' || o.action === 'older').reduce((n, o) => n + o.sourceRows, 0) + plan.stats.olderSnapshotRows + plan.stats.duplicateRows,
    failed: plan.errors.length,
  };
  s.push(batchStatement(plan, counts, 'workloss_detail'));

  // Master data. Demo rows that real data now uses become real.
  const programs = [...new Set(active.map((o) => o.program))];
  const machines = [...new Set(active.map((o) => o.machine))];
  const classes = [...new Set(active.map((o) => o.cls).filter((c): c is string => Boolean(c)))];
  const subprograms = [...new Map(active.filter((o) => o.subprogram).map((o) => [`${o.program}|${o.subprogram}`, o])).values()];
  s.push(...multiInsert('INSERT OR IGNORE INTO programs (code, name)', '(?, ?)', programs, (p) => [p, p]));
  // UNKNOWN (rows without a machine, mostly orders not produced yet) is hidden from lists; its amounts still count.
  s.push(...multiInsert('INSERT OR IGNORE INTO machines (code, name, process_type, display_order, listed)', '(?, ?, ?, ?, ?)', machines, (m) => {
    const known = KNOWN_MACHINE_NAMES[m];
    return [m, known?.[0] ?? m, inferProcessType(m), known?.[1] ?? 10, m.toUpperCase() === 'UNKNOWN' ? 0 : 1];
  }));
  s.push(...multiInsert('INSERT OR IGNORE INTO workloss_classes (code, name)', '(?, ?)', classes, (c) => [c, `Class ${c}`]));
  s.push(...multiInsert('INSERT OR IGNORE INTO subprograms (program_id, code, name)', `(${PROGRAM_ID}, ?, ?)`, subprograms, (o) => [o.program, o.subprogram, o.subprogram]));
  for (const [table, codes] of [['programs', programs], ['machines', machines], ['workloss_classes', classes]] as const) {
    for (const part of chunks([...codes], 500)) s.push({ sql: `UPDATE ${table} SET is_demo = 0 WHERE is_demo = 1 AND code IN (${marks(part.length)})`, params: part });
  }

  // Newer snapshot: journal, then replace the order's component rows and update the order.
  s.push(...journal(replaces.map((o) => ({ table: 'production_orders', id: Number(o.existing!.id), op: 'update' as const, previous: o.existing! }))));
  s.push(...journal(replaces.flatMap((o) => o.existingComponents.map((c) => ({ table: 'workloss_records', id: Number(c.id), op: 'delete' as const, previous: c })))));
  for (const part of chunks(replaces.map((o) => Number(o.existing!.id)), 500)) {
    s.push({ sql: `DELETE FROM workloss_records WHERE production_order_id IN (${marks(part.length)})`, params: part });
  }
  for (const o of replaces) {
    s.push({
      sql: `UPDATE production_orders SET stock_item = ?, program_id = ${PROGRAM_ID},
              subprogram_id = (SELECT s.id FROM subprograms s WHERE s.program_id = ${PROGRAM_ID} AND s.code = ?),
              machine_id = (SELECT id FROM machines WHERE code = ?), class_id = (SELECT id FROM workloss_classes WHERE code = ?),
              flame_setup = ?, production_date = ?, run_datetime = ?, shift = ?, shift_date = ?, produced_qty = ?, rejected_qty = ?,
              order_status = ?, latest_report_date = ?, import_batch_id = ?, source_missing_on = NULL, is_demo = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
            WHERE id = ?`,
      params: [o.stockItem, o.program, o.program, o.subprogram, o.machine, o.cls, o.subprogram, o.productionDate, o.runDatetime, o.shift,
        o.shiftDate, o.produced, o.rejected, o.orderStatus, o.reportDate, BATCH, Number(o.existing!.id)],
    });
  }

  s.push(
    ...multiInsert(
      `INSERT INTO production_orders (order_number, stock_item, program_id, subprogram_id, machine_id, class_id, flame_setup,
         production_date, run_datetime, shift, shift_date, produced_qty, rejected_qty, order_status, latest_report_date, import_batch_id)`,
      `(?, ?, ${PROGRAM_ID},
        (SELECT s.id FROM subprograms s WHERE s.program_id = ${PROGRAM_ID} AND s.code = ?),
        (SELECT id FROM machines WHERE code = ?), (SELECT id FROM workloss_classes WHERE code = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      inserts,
      (o) => [o.orderNumber, o.stockItem, o.program, o.program, o.subprogram, o.machine, o.cls, o.subprogram, o.productionDate,
        o.runDatetime, o.shift, o.shiftDate, o.produced, o.rejected, o.orderStatus, o.reportDate, BATCH],
    ),
  );

  const components = active.flatMap((o) => o.components.map((c) => ({ o, c })));
  s.push(
    ...multiInsert(
      `INSERT INTO workloss_records (production_order_id, component, report_date, finished_goods_cost, net_workloss, pre_lam_alloc,
         unexplained_cost, unexplained_qty, gross_workloss, to_be_reworked_qty, source_row_hash, source_row_number, raw_data, import_batch_id)`,
      '((SELECT id FROM production_orders WHERE order_number = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      components,
      ({ o, c }) => [o.orderNumber, c.component, o.reportDate, c.fgc, c.net, c.preLam, c.unexplainedCost, c.unexplainedQty, c.gross, c.toBeReworkedQty,
        c.hash, c.rowNumber, JSON.stringify(c.raw), BATCH],
    ),
  );

  const selected = new Set(plan.confirmedMissingIds ?? []);
  const confirmed = (plan.missingSourceOrders ?? []).filter((o) => selected.has(o.id));
  if (confirmed.length !== selected.size) throw new Error('Invalid reconciliation selection. Check the file again.');
  for (const o of confirmed) {
    s.push(...journal([{table:'production_orders', id:o.id, op:'update', previous:o.previous}]));
    s.push({sql: 'UPDATE production_orders SET source_missing_on = ?, updated_at = strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\') WHERE id = ?', params:[plan.reportDate,o.id]});
  }
  s.push(journalInserts('production_orders'), journalInserts('workloss_records'));
  // Bake orders of this file (or earlier ones still unlinked) find the lamination order of their laminate.
  s.push({ sql: LINK_BAKE_ORDERS_SQL });
  // Defect rows imported before their order (Jomar before Cognos) are linked now.
  s.push(...promotePendingDefects(BATCH), journalInserts('defect_records'));
  s.push(...errorStatements(plan.errors));
  s.push(auditStatement(`${plan.file.fileName}: ${inserts.length} new orders, ${replaces.length} updated, ${plan.stats.unchangedOrders} unchanged, ${confirmed.length} confirmed missing (retained)`));
  return { statements: s, counts };
}

function defects(plan: DefectPlan): { statements: Statement[]; counts: Omit<ImportResult, 'batchId'> } {
  const s: Statement[] = [];
  const counts = {
    inserted: plan.rows.length + plan.pendingRows.length,
    updated: plan.stats.removedRows + plan.stats.removedPendingRows,
    skipped: plan.stats.duplicateRows,
    failed: plan.errors.length,
  };
  s.push(batchStatement(plan, counts, 'defect_detail'));
  const codes = [...new Set(plan.rows.map((r) => r.defect))];
  s.push(...multiInsert('INSERT OR IGNORE INTO defects (code, name)', '(?, ?)', codes, (c) => [c, c]));
  for (const part of chunks(codes, 500)) s.push({ sql: `UPDATE defects SET is_demo = 0 WHERE is_demo = 1 AND code IN (${marks(part.length)})`, params: part });

  // Older versions of the covered days: journal the row (without the original source columns), then delete.
  for (const part of chunks(plan.removeIds, 500)) {
    s.push({
      sql: `INSERT INTO import_changes (import_batch_id, table_name, record_id, operation, previous_data)
            SELECT ?, 'defect_records', id, 'delete', json_object('id', id, 'production_order_id', production_order_id, 'defect_id', defect_id,
              'defect_date', defect_date, 'quantity', quantity, 'cost', cost, 'roll_id', roll_id, 'source_row_hash', source_row_hash,
              'import_batch_id', import_batch_id, 'is_demo', is_demo, 'created_at', created_at)
            FROM defect_records WHERE id IN (${marks(part.length)})`,
      params: [BATCH, ...part],
    });
    s.push({ sql: `DELETE FROM defect_records WHERE id IN (${marks(part.length)})`, params: part });
  }
  for (const part of chunks(plan.removePendingIds, 500)) {
    s.push({
      sql: `INSERT INTO import_changes (import_batch_id, table_name, record_id, operation, previous_data)
            SELECT ?, 'defect_pending', dp.id, 'delete', ${PENDING_JSON} FROM defect_pending dp WHERE dp.id IN (${marks(part.length)})`,
      params: [BATCH, ...part],
    });
    s.push({ sql: `DELETE FROM defect_pending WHERE id IN (${marks(part.length)})`, params: part });
  }

  // The original source row is not stored: it is never read, and it made the database grow by megabytes a day.
  s.push(
    ...multiInsert(
      'INSERT INTO defect_records (production_order_id, defect_id, defect_date, quantity, cost, roll_id, source_row_hash, import_batch_id)',
      '((SELECT id FROM production_orders WHERE order_number = ?), (SELECT id FROM defects WHERE code = ?), ?, ?, ?, ?, ?, ?)',
      plan.rows,
      (r) => [r.orderNumber, r.defect, r.date, r.quantity, r.cost, r.rollId, r.hash, BATCH],
    ),
  );
  s.push(
    ...multiInsert(
      'INSERT INTO defect_pending (order_number, defect_code, defect_date, quantity, cost, roll_id, source_row_hash, import_batch_id)',
      '(?, ?, ?, ?, ?, ?, ?, ?)',
      plan.pendingRows,
      (r) => [r.orderNumber, r.defect, r.date, r.quantity, r.cost, r.rollId, r.hash, BATCH],
    ),
  );
  // Rows waiting from earlier files whose order exists now.
  s.push(...promotePendingDefects(BATCH));
  s.push(journalInserts('defect_records'), journalInserts('defect_pending'));

  // Which export last replaced each day (protects newer data from an older file imported later).
  s.push(...journal(plan.replaceDays.filter((d) => d.previous).map((d) => ({ table: 'defect_snapshot_days', id: Number(d.previous!.id), op: 'update' as const, previous: d.previous! }))));
  s.push(
    ...multiInsert(
      'INSERT INTO defect_snapshot_days (defect_date, snapshot_date, import_batch_id, is_partial)',
      '(?, ?, ?, ?)',
      plan.replaceDays,
      (d) => [d.date, plan.snapshotDate, BATCH, d.partial ? 1 : 0],
    ).map((st) => ({
      ...st,
      sql: `${st.sql} ON CONFLICT(defect_date) DO UPDATE SET snapshot_date = excluded.snapshot_date, import_batch_id = excluded.import_batch_id, is_partial = excluded.is_partial`,
    })),
  );
  s.push(journalInserts('defect_snapshot_days'));

  s.push(...errorStatements(plan.errors));
  s.push(
    auditStatement(
      `${plan.file.fileName}: ${plan.rows.length} defect rows added, ${plan.pendingRows.length} waiting for their order, ${plan.stats.removedRows} replaced, ${plan.stats.replacedDays} days refreshed`,
    ),
  );
  return { statements: s, counts };
}

function catalog(plan: CatalogPlan): { statements: Statement[]; counts: Omit<ImportResult, 'batchId'> } {
  const s: Statement[] = [];
  const existingCodes = new Set(plan.existing.map((e) => String(e.code).toUpperCase()));
  const counts = { inserted: plan.stats.newDefects, updated: plan.stats.updatedDefects, skipped: 0, failed: plan.errors.length };
  s.push(batchStatement(plan, counts, 'defect_catalog'));
  s.push(...journal(plan.existing.map((e) => ({ table: 'defects', id: Number(e.id), op: 'update' as const, previous: e }))));
  for (const e of plan.entries) {
    s.push({
      sql: `INSERT INTO defects (code, name, category, ranking_rule, is_active) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(code) DO UPDATE SET category = excluded.category, ranking_rule = excluded.ranking_rule,
              is_active = excluded.is_active, is_demo = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      params: [e.code, e.code, e.category, e.rule, e.active ? 1 : 0],
    });
  }
  const fresh = plan.entries.filter((e) => !existingCodes.has(e.code)).map((e) => e.code);
  for (const part of chunks(fresh, 500)) {
    s.push({
      sql: `INSERT INTO import_changes (import_batch_id, table_name, record_id, operation)
            SELECT ?, 'defects', id, 'insert' FROM defects WHERE code IN (${marks(part.length)})`,
      params: [BATCH, ...part],
    });
  }
  s.push(...errorStatements(plan.errors));
  s.push(auditStatement(`${plan.file.fileName}: ${plan.entries.length} catalog entries`));
  return { statements: s, counts };
}

/** Applies a plan in one transaction. Nothing is written if any statement fails. */
export async function executeImport(db: DbAdapter, plan: ImportPlan): Promise<ImportResult> {
  if (plan.kind === 'workloss_detail' && plan.confirmedMissingIds?.length) {
    // Reject a stale preview instead of excluding an order changed by another import.
    const picked = (plan.missingSourceOrders ?? []).filter((o) => plan.confirmedMissingIds!.includes(o.id));
    for (const o of picked) {
      const current = (await db.select<Record<string, unknown>>('SELECT * FROM production_orders WHERE id = ?', [o.id]))[0];
      if (!current || Object.keys(o.previous).some((key) => current[key] !== o.previous[key])) throw new Error('A reconciliation candidate changed. Check the file again.');
    }
  }
  const { statements, counts } = plan.kind === 'workloss_detail' ? workloss(plan) : plan.kind === 'defect_detail' ? defects(plan) : catalog(plan);
  const results = await db.transaction(statements);
  return { batchId: results[0]!.lastInsertId, ...counts };
}

// ------------------------------------------------------------------------------------------------
// Rollback
// ------------------------------------------------------------------------------------------------

const ROLLBACK_TABLES = new Set(['production_orders', 'workloss_records', 'defect_records', 'defect_pending', 'defects', 'defect_snapshot_days']);

/** Reasons that make a rollback unsafe (later batches or user records depend on this batch). */
export async function rollbackBlockers(db: DbAdapter, batchId: number): Promise<string[]> {
  const reasons: string[] = [];
  const later = await db.select<{ n: number }>(
    `SELECT COUNT(DISTINCT b.id) AS n FROM import_changes c
     JOIN import_batches b ON b.id = c.import_batch_id
     WHERE b.id > ? AND b.status = 'completed' AND c.table_name = 'production_orders'
       AND c.record_id IN (SELECT record_id FROM import_changes WHERE import_batch_id = ? AND table_name = 'production_orders')`,
    [batchId, batchId],
  );
  if (Number(later[0]?.n ?? 0) > 0) reasons.push(`${later[0]?.n} later import(s) changed the same orders. Roll those back first.`);
  const laterDays = await db.select<{ n: number }>(
    `SELECT COUNT(DISTINCT b.id) AS n FROM import_changes c
     JOIN import_batches b ON b.id = c.import_batch_id
     WHERE b.id > ? AND b.status = 'completed' AND c.table_name = 'defect_snapshot_days'
       AND c.record_id IN (SELECT record_id FROM import_changes WHERE import_batch_id = ? AND table_name = 'defect_snapshot_days')`,
    [batchId, batchId],
  );
  if (Number(laterDays[0]?.n ?? 0) > 0) reasons.push(`${laterDays[0]?.n} later defect export(s) replaced the same days. Roll those back first.`);
  const laterDefects = await db.select<{ n: number }>(
    `SELECT COUNT(DISTINCT b.id) AS n FROM import_changes c
     JOIN import_batches b ON b.id = c.import_batch_id
     WHERE b.id > ? AND b.status = 'completed' AND c.table_name IN ('defect_records', 'defect_pending')
       AND EXISTS (SELECT 1 FROM import_changes m WHERE m.import_batch_id = ? AND m.table_name = c.table_name AND m.record_id = c.record_id)`,
    [batchId, batchId],
  );
  if (Number(laterDefects[0]?.n ?? 0) > 0 && !reasons.some((r) => r.includes('later defect export'))) {
    reasons.push(`${laterDefects[0]?.n} later import(s) changed defect rows written or linked by this import. Roll those back first.`);
  }
  const defectsOnOrders = await db.select<{ n: number }>(
    `SELECT COUNT(*) AS n FROM defect_records WHERE IFNULL(import_batch_id, -1) <> ? AND production_order_id IN
       (SELECT record_id FROM import_changes WHERE import_batch_id = ? AND table_name = 'production_orders' AND operation = 'insert')`,
    [batchId, batchId],
  );
  if (Number(defectsOnOrders[0]?.n ?? 0) > 0) reasons.push(`${defectsOnOrders[0]?.n} defect rows from other imports belong to orders created by this import.`);
  const links = await db.select<{ n: number }>(
    `SELECT COUNT(*) AS n FROM investigation_orders WHERE production_order_id IN
       (SELECT record_id FROM import_changes WHERE import_batch_id = ? AND table_name = 'production_orders' AND operation = 'insert')`,
    [batchId],
  );
  if (Number(links[0]?.n ?? 0) > 0) reasons.push(`${links[0]?.n} investigation links point to orders created by this import.`);
  return reasons;
}

export async function rollbackImport(db: DbAdapter, batchId: number): Promise<void> {
  const batch = (await db.select<{ status: string; file_name: string }>('SELECT status, file_name FROM import_batches WHERE id = ?', [batchId]))[0];
  if (!batch) throw new Error('Import not found');
  if (batch.status !== 'completed') throw new Error('Only completed imports can be rolled back');
  const blockers = await rollbackBlockers(db, batchId);
  if (blockers.length) throw new Error(blockers.join(' '));

  const changes = await db.select<{ table_name: string; record_id: number; operation: string; previous_data: string | null }>(
    'SELECT table_name, record_id, operation, previous_data FROM import_changes WHERE import_batch_id = ? ORDER BY id DESC',
    [batchId],
  );
  const s: Statement[] = [];
  for (const c of changes) {
    if (!ROLLBACK_TABLES.has(c.table_name)) throw new Error(`Unexpected table in journal: ${c.table_name}`);
    if (c.operation === 'insert') {
      s.push(
        c.table_name === 'defects'
          ? { sql: 'DELETE FROM defects WHERE id = ? AND NOT EXISTS (SELECT 1 FROM defect_records WHERE defect_id = ?)', params: [c.record_id, c.record_id] }
          : { sql: `DELETE FROM ${c.table_name} WHERE id = ?`, params: [c.record_id] },
      );
      continue;
    }
    const prev = JSON.parse(c.previous_data ?? '{}') as Record<string, unknown>;
    const cols = Object.keys(prev).filter((k) => /^[a-z_]+$/.test(k));
    const values = cols.map((k) => prev[k] as SqlValue);
    if (c.operation === 'update') {
      const set = cols.filter((k) => k !== 'id');
      s.push({ sql: `UPDATE ${c.table_name} SET ${set.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, params: [...set.map((k) => prev[k] as SqlValue), c.record_id] });
    } else {
      s.push({ sql: `INSERT INTO ${c.table_name} (${cols.join(', ')}) VALUES (${marks(cols.length)})`, params: values });
    }
  }
  s.push({ sql: "UPDATE import_batches SET status = 'rolled_back', rolled_back_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", params: [batchId] });
  s.push({ sql: "INSERT INTO audit_logs (entity_type, entity_id, operation, summary) VALUES ('import_batch', ?, 'rollback', ?)", params: [batchId, `Rolled back ${batch.file_name}`] });
  await db.transaction(s);
}

// ------------------------------------------------------------------------------------------------
// History, errors and data sources
// ------------------------------------------------------------------------------------------------

export interface ImportBatchRow {
  id: number;
  kind: string;
  fileName: string;
  sheet: string | null;
  reportDate: string | null;
  status: 'completed' | 'failed' | 'rolled_back';
  rowsTotal: number;
  inserted: number;
  updated: number;
  skipped: number;
  failed: number;
  importedAt: string;
  rolledBackAt: string | null;
  notes: string | null;
  errorCount: number;
  /** Rows of this file still waiting for their order (live count), plus rows skipped by versions before 1.0.4. */
  unmatchedCount: number;
  /** Rows of this file still waiting for their order (live count). */
  pendingCount: number;
}

/** Defect rows waiting for their production order, across all files. */
export async function pendingDefectSummary(db: DbAdapter): Promise<{ rows: number; orders: number; cost: number }> {
  const r = (await db.select<{ n: number; o: number; c: number | null }>('SELECT COUNT(*) AS n, COUNT(DISTINCT order_number) AS o, SUM(cost) AS c FROM defect_pending'))[0];
  return { rows: Number(r?.n ?? 0), orders: Number(r?.o ?? 0), cost: Number(r?.c ?? 0) };
}

export async function listImportBatches(db: DbAdapter): Promise<ImportBatchRow[]> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT b.*, (SELECT COUNT(*) FROM import_errors e WHERE e.import_batch_id = b.id AND e.kind = 'error') AS error_count,
            (SELECT COUNT(*) FROM import_errors e WHERE e.import_batch_id = b.id AND e.kind = 'unmatched') AS unmatched_count,
            (SELECT COUNT(*) FROM defect_pending p WHERE p.import_batch_id = b.id) AS pending_count
     FROM import_batches b WHERE b.is_demo = 0 ORDER BY b.id DESC LIMIT 500`,
  );
  return rows.map((r) => ({
    id: Number(r.id),
    kind: String(r.kind),
    fileName: String(r.file_name),
    sheet: str(r.sheet_name),
    reportDate: str(r.report_date),
    status: r.status as ImportBatchRow['status'],
    rowsTotal: Number(r.rows_total),
    inserted: Number(r.rows_inserted),
    updated: Number(r.rows_updated),
    skipped: Number(r.rows_skipped),
    failed: Number(r.rows_failed),
    importedAt: String(r.imported_at),
    rolledBackAt: str(r.rolled_back_at),
    notes: str(r.notes),
    errorCount: Number(r.error_count),
    unmatchedCount: Number(r.unmatched_count) + Number(r.pending_count),
    pendingCount: Number(r.pending_count),
  }));
}

export async function listImportErrors(db: DbAdapter, batchId: number, kind: 'error' | 'unmatched' = 'error'): Promise<RowError[]> {
  const rows = await db.select<{ row_number: number | null; column_name: string | null; message: string; raw_value: string | null }>(
    'SELECT row_number, column_name, message, raw_value FROM import_errors WHERE import_batch_id = ? AND kind = ? ORDER BY id LIMIT 2000',
    [batchId, kind],
  );
  const listed = rows.map((r) => ({ rowNumber: Number(r.row_number ?? 0), column: r.column_name, message: r.message, rawValue: r.raw_value }));
  if (kind !== 'unmatched') return listed;
  const waiting = await db.select<{ order_number: string; defect_code: string; defect_date: string | null; cost: number }>(
    'SELECT order_number, defect_code, defect_date, cost FROM defect_pending WHERE import_batch_id = ? ORDER BY order_number, defect_date LIMIT 2000',
    [batchId],
  );
  return [
    ...waiting.map((w) => ({
      rowNumber: 0,
      column: null,
      message: `Order ${w.order_number} is not imported yet: ${w.defect_code}${w.defect_date ? ` of ${w.defect_date}` : ''}, $${Number(w.cost).toFixed(2)}. Kept and linked when the order is imported.`,
      rawValue: w.order_number,
    })),
    ...listed,
  ];
}

export interface DataSource {
  id: number;
  name: string;
  kind: string;
  importKind: ImportKind;
  filePattern: string | null;
  sheet: string | null;
  mapping: Record<string, string | null>;
  skipDefectCodes: string[];
  isActive: boolean;
  lastImport: string | null;
}

export async function listDataSources(db: DbAdapter): Promise<DataSource[]> {
  const rows = await db.select<Record<string, unknown>>(
    `SELECT s.*, (SELECT MAX(imported_at) FROM import_batches b WHERE b.data_source_id = s.id AND b.status = 'completed') AS last_import
     FROM data_sources s ORDER BY s.id`,
  );
  return rows.map((r) => {
    const options = JSON.parse(String(r.options ?? '{}')) as { importKind?: ImportKind; sheet?: string; skipDefectCodes?: string[] };
    return {
      id: Number(r.id),
      name: String(r.name),
      kind: String(r.kind),
      importKind: options.importKind ?? 'workloss_detail',
      filePattern: str(r.file_pattern),
      sheet: options.sheet ?? null,
      mapping: JSON.parse(String(r.column_mapping ?? '{}')) as Record<string, string | null>,
      skipDefectCodes: options.skipDefectCodes ?? [],
      isActive: Number(r.is_active) === 1,
      lastImport: str(r.last_import),
    };
  });
}

export async function saveDataSource(
  db: DbAdapter,
  source: Pick<DataSource, 'id' | 'name' | 'filePattern' | 'mapping' | 'skipDefectCodes' | 'isActive'> & { importKind: ImportKind; sheet: string | null },
): Promise<void> {
  await db.execute(
    `UPDATE data_sources SET name = ?, file_pattern = ?, column_mapping = ?, options = ?, is_active = ?,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    [
      source.name,
      source.filePattern,
      JSON.stringify(source.mapping),
      JSON.stringify({ importKind: source.importKind, sheet: source.sheet, skipDefectCodes: source.skipDefectCodes }),
      source.isActive ? 1 : 0,
      source.id,
    ],
  );
}

/** Picks the data source whose pattern matches a file (and sheet), else the first of the kind. */
export function matchDataSource(sources: DataSource[], fileName: string, sheet: string | null, kind: ImportKind | null): DataSource | null {
  const toRegex = (glob: string) => new RegExp(`^${glob.replace(/[.+^${}()[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i');
  const active = sources.filter((s) => s.isActive);
  const exact = active.find((s) => {
    if (!s.filePattern) return false;
    const [filePart, sheetPart] = s.filePattern.split('|');
    return toRegex(filePart ?? '*').test(fileName) && (!sheetPart || sheetPart === sheet);
  });
  return exact ?? active.find((s) => s.importKind === kind && (!s.sheet || s.sheet === sheet)) ?? null;
}
