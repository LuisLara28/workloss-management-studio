export const CATALOG_KEY = 'programInvestigation.catalog.v1';
export const CATALOG_HEADERS = ['Program Nameplate (Workloss Program)', 'PLM Code (PPS - Program)', 'Stock Item', 'Product Description', 'Flame Setups Observed', 'Machines Observed', 'First RunDate Observed', 'Last RunDate Observed', 'Distinct Processing Orders', 'VIN - Raw Materials', 'FOA - Raw Materials', 'FAB - Raw Materials', 'NWVN - Raw Materials', 'FLM - Raw Materials', 'Other Raw Materials', 'Setup Data Status'] as const;
export type Construction = Record<typeof CATALOG_HEADERS[number], string>;
export interface ConstructionCatalog { filename: string; importedAt: string; rows: Construction[] }
export const normalize = (s: string | null | undefined) => (s ?? '').trim().toUpperCase();
/** RFC-style CSV, including escaped quotes and multiline descriptions. Preserve leading zeroes. */
export function parseCatalog(text: string): Construction[] {
  const lines: string[][] = []; let row: string[] = [], field = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c; }
    else if (c === '"' && field === '') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); if (row.some(v => v.trim())) lines.push(row); row = []; field = ''; }
    else field += c;
  }
  if (quoted) throw new Error('Unclosed CSV quote.');
  row.push(field); if (row.some(v => v.trim())) lines.push(row);
  const headers = lines.shift()?.map(v => normalize(v)) ?? [];
  const indexes = CATALOG_HEADERS.map(h => headers.indexOf(normalize(h)));
  const missing = CATALOG_HEADERS.filter((_, i) => indexes[i] === -1);
  if (missing.length) throw new Error('Missing columns: ' + missing.join(', '));
  const result = lines.map((r, i) => {
    if (r.length !== headers.length) throw new Error(`CSV row ${i+2}: unexpected number of columns.`);
    return Object.fromEntries(CATALOG_HEADERS.map((h, j) => [h, (r[indexes[j]!] ?? '').trim()])) as Construction;
  }).filter(r => r['Stock Item'] && (r['Program Nameplate (Workloss Program)'] || r['PLM Code (PPS - Program)']));
  if (!result.length) throw new Error('No valid construction records.');
  return result;
}
export function catalogMatches(rows: Construction[], stock: string | null, program: string | null): Construction[] {
  const item = normalize(stock), code = normalize(program);
  if (!item) return [];
  const candidates = rows.filter(r => normalize(r['Stock Item']) === item);
  const exact = candidates.filter(r => code && [r['Program Nameplate (Workloss Program)'], r['PLM Code (PPS - Program)']].some(v => normalize(v) === code));
  const choices = exact.length ? exact : candidates;
  const identities = new Set(choices.map(r => normalize(r['Program Nameplate (Workloss Program)']) + '\u0000' + normalize(r['PLM Code (PPS - Program)'])));
  return identities.size === 1 ? choices : [];
}
