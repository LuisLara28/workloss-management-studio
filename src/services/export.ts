import { invoke, isTauri } from '@tauri-apps/api/core';
import { csvLine, encodeCsv } from './csv';

export interface ExportColumn<T> {
  key: string;
  label: string;
  value: (row: T) => string | number | null;
}

/** CSV with a UTF-8 BOM so Excel opens accents correctly. */
export function toCsv<T>(rows: T[], columns: ExportColumn<T>[]): Uint8Array {
  return encodeCsv([csvLine(columns.map((c) => c.label)), ...rows.map((r) => csvLine(columns.map((c) => c.value(r))))]);
}

/** Excel workbook with one sheet. SheetJS loads on first use, so it stays out of the start-up bundle. */
export async function toXlsx<T>(rows: T[], columns: ExportColumn<T>[], sheetName: string): Promise<Uint8Array> {
  const XLSX = await import('xlsx');
  const aoa = [columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => c.value(r)))];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = columns.map((c) => ({ wch: Math.min(40, Math.max(10, c.label.length + 2)) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

const FILTERS: Record<string, { name: string; extensions: string[] }> = {
  csv: { name: 'CSV', extensions: ['csv'] },
  xlsx: { name: 'Excel workbook', extensions: ['xlsx'] },
  pdf: { name: 'PDF', extensions: ['pdf'] },
  json: { name: 'JSON', extensions: ['json'] },
};

/**
 * Saves bytes to a file the user picks. Desktop: native save dialog + backend write.
 * Browser preview: a regular download. Returns the saved name/path, or null when cancelled.
 */
export async function saveFile(defaultName: string, bytes: Uint8Array): Promise<string | null> {
  const ext = defaultName.split('.').pop()?.toLowerCase() ?? '';
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const filter = FILTERS[ext];
    const path = await save({ defaultPath: defaultName, filters: filter ? [filter] : [] });
    if (!path) return null;
    return invoke<string>('save_export', bytes, { headers: { 'x-path': encodeURIComponent(path) } });
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return defaultName;
}
