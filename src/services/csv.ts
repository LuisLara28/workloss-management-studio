/** CSV helpers shared by table exports and the Report Center. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvLine = (cells: unknown[]): string => cells.map(csvCell).join(',');

/** Joins lines with CRLF and adds a UTF-8 BOM so Excel opens accents correctly. */
export function encodeCsv(lines: string[]): Uint8Array {
  return new TextEncoder().encode(`﻿${lines.join('\r\n')}\r\n`);
}
