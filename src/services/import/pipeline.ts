/**
 * Import pipeline used by the UI and the tests: stage a file, read a table, normalize, plan.
 * Execution and rollback live in the import repository.
 */
import type { DbAdapter } from '@/database/adapter';
import { planCatalog, planDefects, planWorkloss, type FileInfo, type ImportPlan } from '@/repositories/import.repo';
import { normalizeRows, type Mapping } from './normalize';
import { sha256 } from '@/utils/hash';
import { extensionOf, listSheets, parseDelimited, parseSheet, SPREADSHEET_EXT, TEXT_EXT, type ParsedTable } from './parse';
import { reportDateFromFileName, type ImportKind, type ImportOptions } from './profiles';

export interface StagedFile {
  name: string;
  size: number;
  hash: string;
  bytes: Uint8Array;
  spreadsheet: boolean;
  sheets: string[];
}

export async function stageFile(name: string, bytes: Uint8Array): Promise<StagedFile> {
  const ext = extensionOf(name);
  const spreadsheet = SPREADSHEET_EXT.includes(ext);
  if (!spreadsheet && !TEXT_EXT.includes(ext)) {
    throw new Error(`${name}: unsupported file type. Use .csv, .tsv, .txt, .xlsx, .xlsm or .xls.`);
  }
  return { name, size: bytes.byteLength, hash: await sha256(bytes), bytes, spreadsheet, sheets: spreadsheet ? listSheets(bytes) : [] };
}

export function readTable(file: StagedFile, sheet: string | null): ParsedTable {
  if (file.spreadsheet) {
    if (!sheet) throw new Error('Choose a sheet to import');
    return parseSheet(file.bytes, sheet);
  }
  return parseDelimited(file.bytes);
}

export async function buildPlan(
  db: DbAdapter,
  args: { file: StagedFile; table: ParsedTable; kind: ImportKind; mapping: Mapping; options: ImportOptions; dataSourceId: number | null },
): Promise<ImportPlan> {
  const { file, table, kind, mapping, options } = args;
  const normalized = normalizeRows(kind, table, mapping, options);
  if (normalized.missingRequired.length) {
    throw new Error(`Map the required fields first: ${normalized.missingRequired.join(', ')}`);
  }
  const info: FileInfo = { fileName: file.name, fileHash: file.hash, fileSize: file.size, sheet: table.sheet, dataSourceId: args.dataSourceId, mapping };
  const meta = { rowsTotal: table.rows.length, errors: normalized.errors, excludedRows: normalized.excluded.length };
  const plan =
    kind === 'workloss_detail'
      ? await planWorkloss(db, info, normalized.rows, { ...meta, fileReportDate: reportDateFromFileName(file.name), options })
      : kind === 'defect_detail'
        ? await planDefects(db, info, normalized.rows, meta)
        : await planCatalog(db, info, normalized.rows, meta);
  plan.warnings.unshift(...normalized.notices);
  if (normalized.excluded.length) plan.warnings.push(`${normalized.excluded.length} rows were left out by the source rules (for example skipped defect codes).`);
  return plan;
}
