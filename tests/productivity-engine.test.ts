import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshDb } from './helpers/setup';
import { diskFiles } from './helpers/productivity-files';
import type { NodeAdapter } from './helpers/node-adapter';
import { CONTRACTS, normalizeSetupDoc } from '@/services/productivity/contracts';
import { discover } from '@/services/productivity/files';
import { confirmScope, importProductivity } from '@/services/productivity/importer';
import { flameOee, flameOeeFrom } from '@/services/productivity/kpi';
import { decodeUtf16Le, parseTsv } from '@/services/productivity/tsv';
import { checkHeader, fullMonth, monthToDate, outranks } from '@/services/productivity/validate';
import { acquireLock, activeCounts, listSnapshots, productivityFreshness, sourceRows } from '@/repositories/productivity.repo';

/** Synthetic Cognos-like exports (UTF-16 LE + BOM, tab separated) for every failure path of spec section 7.2. */
const utf16 = (text: string) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
const OEE_HEADER = CONTRACTS.oee.columns.map((c) => c.header);
const INS_HEADER = ['Plant Location', 'Plant', 'Business Unit', 'Machine', 'Run Date', 'Run Date', 'Order Number', ' Line', ...CONTRACTS.inspection.columns.slice(8).map((c) => c.header)];
const SETUP_HEADER = CONTRACTS.setup.columns.map((c) => c.header);

const oeeRow = (o: Partial<Record<string, string>> = {}) => {
  const r = { BusUnit: '001', Plant: '12', Machine: 'SLF01', OrdNum: '1200000001', 'Stock Item': '001234', RunDate: '2026-09-02', RunHours: '2', DownHours: '1', BreakHours: '0.5', QtyRun: '100', StdHours: '1.5', FQRun: '98', 'Equipment Availability': '', 'Performance Efficiency': '', 'Quality Rate': '', OEE: '', ...o };
  return OEE_HEADER.map((h) => r[h as keyof typeof r] ?? '').join('\t');
};
const insRow = (key = '20260902', display = '09/02/2026', plant = '12') =>
  ['SL', plant, '001', 'SLI01', key, display, '1200000001', '89950', '600', '0012', '50', '0.2', '0', '3', '0.4', '1', '0.1', '2', '0.05', '1', '0.05', '1', '0.25', '0', '0.85', '0', '-0.1', '1.15'].join('\t');

let root: string;
let db: NodeAdapter;

function write(rel: string, csv: string, manifest: Record<string, unknown>, opts: { file?: string; sha?: string; header?: string[] } = {}) {
  const dir = join(root, ...rel.split('/'));
  mkdirSync(dir, { recursive: true });
  const bytes = utf16(csv);
  const file = opts.file ?? `${rel.split('/')[0]}.csv`;
  writeFileSync(join(dir, file.replace(/^.*[\\/]/, '')), bytes);
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ validation: 'structural_only', file, sha256: opts.sha ?? createHash('sha256').update(bytes).digest('hex'), ...manifest }));
}
const oeeCsv = (rows: string[], header = OEE_HEADER) => `${header.join('\t')}\n${rows.join('\n')}\n`;
const month = (start: string, end: string, downloaded: string, records: number) => ({ requested_start: start, requested_end: end, downloaded_at: downloaded, summary: [{ records_with_order: records }] });
const OEE_SEP = (records: number, downloaded = '2026-12-08T10:00:00') => ({ report: 'OEE Report', ...month('2026-09-01', '2026-09-30', downloaded, records) });
const importAll = () => importProductivity(db, diskFiles(root));
const statusOf = async (folderEnd: string) => (await listSnapshots(db)).find((s) => s.folder.endsWith(folderEnd))?.status;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wms-prod-'));
  db = await freshDb();
});
afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('UTF-16 tab-separated parser', () => {
  it('reads quoted fields with tabs, line breaks and doubled quotes, and keeps everything as text', () => {
    const t = parseTsv(decodeUtf16Le(utf16('A\tB\tC\n"x\ty"\t"PRETRIM TO 61"""\t001\n"two\nlines"\tsize 3"\t\n')));
    expect(t.header).toEqual(['A', 'B', 'C']);
    expect(t.rows.map((r) => r.fields)).toEqual([['x\ty', 'PRETRIM TO 61"', '001'], ['two\nlines', 'size 3"', '']]);
    expect(t.rows[1]!.line).toBe(3);
  });
  it('refuses text without the UTF-16 LE byte-order mark', () => {
    expect(() => decodeUtf16Le(Buffer.from('A\tB\n', 'utf8'))).toThrow(/UTF-16 LE/);
  });
  it('maps the duplicated inspection Run Date by position and rejects any other duplicate header', () => {
    expect(checkHeader(CONTRACTS.inspection, INS_HEADER)).toBeNull();
    expect(checkHeader(CONTRACTS.oee, [...OEE_HEADER.slice(0, 6), 'RunDate', ...OEE_HEADER.slice(7)])).toMatch(/duplicated header: RunDate/);
    expect(checkHeader(CONTRACTS.oee, [OEE_HEADER[1]!, OEE_HEADER[0]!, ...OEE_HEADER.slice(2)])).toMatch(/different order/);
  });
  it('normalizes setup documents for matching only and recognizes full calendar months', () => {
    expect(normalizeSetupDoc(' ipwi 0263 ')).toBe('IPWI-0263');
    expect(normalizeSetupDoc('FS-3617')).toBe('FS-3617');
    expect(normalizeSetupDoc('')).toBeNull();
    expect(fullMonth('2026-11-01', '2026-11-30')).toBe('2026-11');
    expect(fullMonth('2026-02-01', '2026-02-28')).toBe('2026-02');
    expect(fullMonth('2026-10-15', '2026-11-14')).toBeNull();
    expect(monthToDate('2026-12-01', '2026-12-13')).toBe('2026-12');
    expect(monthToDate('2026-12-01', '2026-12-01')).toBe('2026-12');
    expect(monthToDate('2026-11-01', '2026-11-30')).toBeNull();
    expect(monthToDate('2026-12-02', '2026-12-13')).toBeNull();
    expect(monthToDate('2026-11-01', '2026-12-13')).toBeNull();
    const p = (start: string, end: string, downloadedAt: string) => ({ start, end, downloadedAt });
    expect(outranks(p('2026-12-01', '2026-12-31', '2027-01-02'), p('2026-12-01', '2026-12-30', '2026-12-31'))).toBe(true);
    expect(outranks(p('2026-12-01', '2026-12-30', '2027-01-05'), p('2026-12-01', '2026-12-31', '2027-01-02'))).toBe(false);
    expect(outranks(p('2026-12-01', '2026-12-14', '2026-12-15'), p('2026-12-01', '2026-12-13', '2026-12-14'))).toBe(true);
    expect(outranks(p('2026-12-01', '2026-12-12', '2026-12-20'), p('2026-12-01', '2026-12-13', '2026-12-14'))).toBe(false);
  });
  it('discovers manifests only in the five source folders', () => {
    const { candidates, ignored } = discover([
      { path: 'oee/2026-09-01_2026-09-30/a/manifest.json', size: 1 },
      { path: 'Quarantine/oee/2026-09-01_2026-09-30/b/manifest.json', size: 1 },
      { path: 'Diagnostics/oee_1.json', size: 1 },
      { path: 'rolls/x/rejection.json', size: 1 },
      { path: 'setup/2026-09-01_2026-09-30/c/setup.csv', size: 1 },
      { path: 'other/manifest.json', size: 1 },
      { path: '../oee/manifest.json', size: 1 },
    ]);
    expect(candidates.map((c) => c.folder)).toEqual(['oee/2026-09-01_2026-09-30/a']);
    expect(ignored.map((i) => i.reason)).toEqual(expect.arrayContaining(['Quarantine is never imported', 'Diagnostics is never imported', 'Rejection note from the downloader', 'Unsafe path', 'No manifest.json beside it: not imported']));
  });
});

describe('snapshot lifecycle', () => {
  it('activates a valid month, keeps IDs as text and blanks as missing, and treats a reimport as a no-op', async () => {
    write('oee/2026-09-01_2026-09-30/20261208_100000_a', oeeCsv([oeeRow(), oeeRow({ OrdNum: '1200000002', QtyRun: '', StdHours: '', FQRun: '' })]), OEE_SEP(2));
    const r1 = await importAll();
    expect(r1.results.map((r) => r.outcome)).toEqual(['activated']);
    const rows = await db.select<{ stock_item: string; bus_unit: string; qty_run: number | null }>('SELECT stock_item, bus_unit, qty_run FROM prod_v_oee ORDER BY order_num');
    expect(rows.map((r) => [r.stock_item, r.bus_unit, r.qty_run])).toEqual([['001234', '001', 100], ['001234', '001', null]]);
    const [k] = await flameOee(db, {});
    expect(k!.missing.Q).toBe(1);
    expect(k!.components.Q).toBe(100);
    const r2 = await importAll();
    expect(r2.results.map((r) => r.outcome)).toEqual(['unchanged']);
    expect((await listSnapshots(db)).length).toBe(1);
  });

  it('rejects a wrong SHA-256, an unexpected header, a wrong plant, dates outside the period and an unsafe file name', async () => {
    write('oee/2026-09-01_2026-09-30/20261208_100000_sha', oeeCsv([oeeRow()]), OEE_SEP(1), { sha: 'a'.repeat(64) });
    write('oee/2026-10-01_2026-10-31/20261208_100000_hdr', oeeCsv([oeeRow({ RunDate: '2026-10-02' })], [...OEE_HEADER.slice(0, 15), 'OEE %']), { report: 'OEE Report', ...month('2026-10-01', '2026-10-31', '2026-12-08T10:00:00', 1) });
    write('oee/2026-11-01_2026-11-30/20261208_100000_plant', oeeCsv([oeeRow({ RunDate: '2026-11-02', Plant: '13' })]), { report: 'OEE Report', ...month('2026-11-01', '2026-11-30', '2026-12-08T10:00:00', 1) });
    write('oee/2026-12-01_2026-12-31/20261208_100000_dates', oeeCsv([oeeRow({ RunDate: '2027-01-02' })]), { report: 'OEE Report', ...month('2026-12-01', '2026-12-31', '2026-12-08T10:00:00', 1) });
    write('oee/2027-01-01_2027-01-31/20261208_100000_path', oeeCsv([oeeRow({ RunDate: '2027-01-05' })]), { report: 'OEE Report', ...month('2027-01-01', '2027-01-31', '2026-12-08T10:00:00', 1) }, { file: '../oee.csv' });
    const r = await importAll();
    const msg = (end: string) => r.results.find((x) => x.folder.endsWith(end))!;
    expect(r.results.every((x) => x.outcome === 'rejected')).toBe(true);
    expect(msg('_sha').message).toMatch(/SHA-256 mismatch/);
    expect(msg('_hdr').message).toMatch(/Header does not match/);
    expect(msg('_plant').message).toMatch(/Plant is not 12/);
    expect(msg('_dates').message).toMatch(/RunDate outside the requested period: 1 row/);
    expect(msg('_path').message).toMatch(/unsafe data file/);
    expect(await activeCounts(db)).toEqual([]);
  });

  it('rejects inspection rows whose two Run Date columns disagree', async () => {
    const csv = `${INS_HEADER.join('\t')}\n${insRow()}\n${insRow('20260903', '09/04/2026')}\n`;
    write('inspection/2026-09-01_2026-09-30/20261208_100000_i', csv, { report: 'Inspection Efficiency Details', ...month('2026-09-01', '2026-09-30', '2026-12-08T10:00:00', 2) });
    const r = await importAll();
    expect(r.results[0]!.outcome).toBe('rejected');
    expect(r.results[0]!.message).toMatch(/two Run Date columns disagree: 1 row/);
  });

  it('accepts a valid inspection file, keeps both date formats and the canonical date', async () => {
    write('inspection/2026-09-01_2026-09-30/20261208_100000_i', `${INS_HEADER.join('\t')}\n${insRow()}\n`, { report: 'Inspection Efficiency Details', ...month('2026-09-01', '2026-09-30', '2026-12-08T10:00:00', 1) });
    expect((await importAll()).results[0]!.outcome).toBe('activated');
    const [row] = await db.select<{ run_date: string; run_date_key: string; run_date_display: string; line: string; item: string }>('SELECT run_date, run_date_key, run_date_display, line, item FROM prod_v_inspection');
    expect(row).toEqual({ run_date: '2026-09-02', run_date_key: '20260902', run_date_display: '09/02/2026', line: '89950', item: '0012' });
  });

  it('rejects a file whose detail rows differ from the manifest count', async () => {
    write('oee/2026-09-01_2026-09-30/20261208_100000_n', oeeCsv([oeeRow()]), OEE_SEP(2));
    const r = await importAll();
    expect(r.results[0]!.message).toMatch(/reports 2 records, the file has 1/);
  });

  it('stages an arbitrary or overlapping range for review instead of counting it twice', async () => {
    write('oee/2026-09-01_2026-09-30/20261208_100000_a', oeeCsv([oeeRow()]), OEE_SEP(1));
    write('oee/2026-09-15_2026-10-14/20261208_110000_b', oeeCsv([oeeRow({ RunDate: '2026-09-20' })]), { report: 'OEE Report', ...month('2026-09-15', '2026-10-14', '2026-12-08T11:00:00', 1) });
    const r = await importAll();
    expect(r.results.map((x) => x.outcome).sort()).toEqual(['activated', 'review']);
    const [k] = await flameOee(db, {});
    expect(k!.rows).toBe(1);
  });

  it('counts a month to date until a longer one or the full month replaces it, and never lets it replace the full month', async () => {
    const OEE = (start: string, end: string, downloaded: string, records: number) => ({ report: 'OEE Report', ...month(start, end, downloaded, records) });
    write('oee/2026-09-01_2026-09-13/20260914_080000_p13', oeeCsv([oeeRow()]), OEE('2026-09-01', '2026-09-13', '2026-09-14T08:00:00', 1));
    let r = await importAll();
    expect(r.results[0]!.outcome).toBe('activated');
    expect((await flameOee(db, {}))[0]!.rows).toBe(1);

    write('oee/2026-09-01_2026-09-14/20260915_080000_p14', oeeCsv([oeeRow(), oeeRow({ RunDate: '2026-09-14', OrdNum: '1200000002' })]), OEE('2026-09-01', '2026-09-14', '2026-09-15T08:00:00', 2));
    r = await importAll();
    expect(r.results.find((x) => x.folder.endsWith('_p14'))!.outcome).toBe('replaced');
    expect(await statusOf('_p13')).toBe('superseded');
    expect((await flameOee(db, {}))[0]!.rows).toBe(2);
    // The freshness strip reads the newest day of the active snapshot, not of the superseded one.
    expect((await productivityFreshness(db)).find((x) => x.source === 'oee')?.through).toBe('2026-09-14');

    // A shorter month to date downloaded later does not take over.
    write('oee/2026-09-01_2026-09-12/20260916_080000_p12', oeeCsv([oeeRow()]), OEE('2026-09-01', '2026-09-12', '2026-09-16T08:00:00', 1));
    r = await importAll();
    expect(r.results.find((x) => x.folder.endsWith('_p12'))!.outcome).toBe('superseded');
    expect(await statusOf('_p14')).toBe('active');

    write('oee/2026-09-01_2026-09-30/20261002_080000_full', oeeCsv([oeeRow(), oeeRow({ OrdNum: '1200000002' }), oeeRow({ RunDate: '2026-09-29', OrdNum: '1200000003' })]), OEE('2026-09-01', '2026-09-30', '2026-10-02T08:00:00', 3));
    r = await importAll();
    expect(r.results.find((x) => x.folder.endsWith('_full'))!.outcome).toBe('replaced');
    expect((await flameOee(db, {}))[0]!.rows).toBe(3);

    // A month to date downloaded after the full month never replaces it.
    write('oee/2026-09-01_2026-09-29/20261003_080000_late', oeeCsv([oeeRow()]), OEE('2026-09-01', '2026-09-29', '2026-10-03T08:00:00', 1));
    r = await importAll();
    expect(r.results.find((x) => x.folder.endsWith('_late'))!.outcome).toBe('superseded');
    expect(await statusOf('_full')).toBe('active');
    expect((await flameOee(db, {}))[0]!.rows).toBe(3);
    const active = (await listSnapshots(db)).filter((x) => x.status === 'active');
    expect(active).toHaveLength(1);
  });

  it('replaces the active month with a newer valid file, keeps the old one as superseded and logs the change', async () => {
    write('oee/2026-09-01_2026-09-30/20261208_100000_a', oeeCsv([oeeRow()]), OEE_SEP(1, '2026-12-08T10:00:00'));
    await importAll();
    write('oee/2026-09-01_2026-09-30/20261208_120000_b', oeeCsv([oeeRow(), oeeRow({ OrdNum: '1200000009' })]), OEE_SEP(2, '2026-12-08T12:00:00'));
    const r = await importAll();
    expect(r.results.find((x) => x.folder.endsWith('_b'))!.outcome).toBe('replaced');
    expect(await statusOf('_a')).toBe('superseded');
    expect(await statusOf('_b')).toBe('active');
    const [k] = await flameOee(db, {});
    expect(k!.rows).toBe(2);
    const log = await db.select<{ details: string }>("SELECT details FROM prod_import_log WHERE outcome = 'replaced'");
    const details = JSON.parse(log[0]!.details);
    expect(details.before.rows).toBe(1);
    expect(details.after.rows).toBe(2);
  });

  it('never lets an older valid file displace a newer active one', async () => {
    write('oee/2026-09-01_2026-09-30/20261208_120000_new', oeeCsv([oeeRow(), oeeRow({ OrdNum: '1200000009' })]), OEE_SEP(2, '2026-12-08T12:00:00'));
    await importAll();
    write('oee/2026-09-01_2026-09-30/20261208_090000_old', oeeCsv([oeeRow()]), OEE_SEP(1, '2026-12-08T09:00:00'));
    const r = await importAll();
    expect(r.results.find((x) => x.folder.endsWith('_old'))!.outcome).toBe('superseded');
    expect(await statusOf('_new')).toBe('active');
    expect((await flameOee(db, {}))[0]!.rows).toBe(2);
  });

  it('keeps the previous active data when an import transaction is interrupted', async () => {
    write('oee/2026-09-01_2026-09-30/20261208_100000_a', oeeCsv([oeeRow()]), OEE_SEP(1, '2026-12-08T10:00:00'));
    await importAll();
    write('oee/2026-09-01_2026-09-30/20261208_120000_b', oeeCsv([oeeRow(), oeeRow({ OrdNum: '1200000009' })]), OEE_SEP(2, '2026-12-08T12:00:00'));
    const r = await importProductivity(db, diskFiles(root), { alterStatements: (s) => [...s.slice(0, s.length - 1), { sql: 'INSERT INTO no_such_table VALUES (1)' }] });
    expect(r.results.find((x) => x.folder.endsWith('_b'))!.outcome).toBe('failed');
    expect(await statusOf('_a')).toBe('active');
    expect(await statusOf('_b')).toBeUndefined();
    const [k] = await flameOee(db, {});
    expect(k!.rows).toBe(1);
    const raw = await db.select<{ n: number }>('SELECT COUNT(*) AS n FROM prod_raw_rows');
    expect(Number(raw[0]!.n)).toBe(1);
  });

  it('skips a source whose import lock is held, changing nothing', async () => {
    write('oee/2026-09-01_2026-09-30/20261208_100000_a', oeeCsv([oeeRow()]), OEE_SEP(1));
    expect(await acquireLock(db, 'oee', 'someone-else')).toBe(true);
    const r = await importAll();
    expect(r.results[0]!.outcome).toBe('skipped');
    expect(await listSnapshots(db)).toEqual([]);
  });

  it('keeps the setup total row in the raw audit only, and needs a confirmed scope before setup counts', async () => {
    const csv = `${SETUP_HEADER.join('\t')}\n\t\t\t\t\t9784.135\n\t1200000001\t001234 \tDESC\tIPWI 0263\t95.125\n\t1200000001\t001234\tDESC\tFS-3617\t95.125\n`;
    write('setup/2026-09-01_2026-09-30/20261208_100000_s', csv, { report: 'Foam Usage With With Flame Setup Detail', manual_filter_confirmation: false, ...month('2026-09-01', '2026-09-30', '2026-12-08T10:00:00', 2) });
    const r = await importAll();
    expect(r.results[0]!.outcome).toBe('review');
    expect(await activeCounts(db)).toEqual([]);
    const snap = (await listSnapshots(db))[0]!;
    await confirmScope(db, snap.id);
    expect((await listSnapshots(db))[0]!.status).toBe('active');
    expect((await listSnapshots(db))[0]!.scope).toBe('manually_confirmed');
    const facts = await db.select<{ stock_item: string; setup_doc: string; setup_doc_norm: string }>('SELECT stock_item, setup_doc, setup_doc_norm FROM prod_v_setup ORDER BY id');
    expect(facts).toEqual([
      { stock_item: '001234', setup_doc: 'IPWI 0263', setup_doc_norm: 'IPWI-0263' },
      { stock_item: '001234', setup_doc: 'FS-3617', setup_doc_norm: 'FS-3617' },
    ]);
    const bridge = await db.select('SELECT order_num, stock_item, setup_doc_norm FROM prod_v_bridge_order_setup ORDER BY setup_doc_norm');
    expect(bridge).toHaveLength(2);
    const raw = await sourceRows(db, snap.id, [1]);
    expect(raw.rows[0]).toMatchObject({ is_detail: false, fields: ['', '', '', '', '', '9784.135'] });
    expect(raw.rows[0]!.exclusion).toMatch(/Total row/);
  });

  it('never lets a confirmed older setup file replace a newer active one', async () => {
    const csv = (q: string) => `${SETUP_HEADER.join('\t')}\n\t1200000001\t001234\tDESC\tFS-3617\t${q}\n`;
    const setupMonth = (downloaded: string, confirmed: boolean) => ({ report: 'Foam Usage With With Flame Setup Detail', manual_filter_confirmation: confirmed, ...month('2026-09-01', '2026-09-30', downloaded, 1) });
    write('setup/2026-09-01_2026-09-30/20261208_120000_new', csv('2'), setupMonth('2026-12-08T12:00:00', true));
    write('setup/2026-09-01_2026-09-30/20261208_090000_old', csv('1'), setupMonth('2026-12-08T09:00:00', false));
    const r = await importAll();
    expect(r.results.map((x) => x.outcome).sort()).toEqual(['activated', 'review']);
    const old = (await listSnapshots(db)).find((s) => s.folder.endsWith('_old'))!;
    await expect(confirmScope(db, old.id)).rejects.toThrow(/newer and stays active/);
    expect(await statusOf('_new')).toBe('active');
    expect(await statusOf('_old')).toBe('review');
  });
});

describe('Flame OEE formulas', () => {
  const sums = (o: Partial<Record<string, number | null>>) => ({ machine: null, period_key: null, rows: 1, R: 2, nR: 1, D: 1, nD: 1, B: 0.5, nB: 1, Q: 100, nQ: 1, S: 1.5, nS: 1, F: 98, nF: 1, nonpositive_run: 0, performance_over: 0, quality_over: 0, oee_over: 0, ...o });
  it('computes A, P, Q and OEE from component sums', () => {
    const k = flameOeeFrom(sums({}));
    expect(k.availability.value).toBeCloseTo(2 / 2.5, 12);
    expect(k.performance.value).toBeCloseTo(0.75, 12);
    expect(k.quality.value).toBeCloseTo(0.98, 12);
    expect(k.oee.value).toBeCloseTo(0.8 * 0.75 * 0.98, 12);
  });
  it('returns null with a reason instead of dividing by zero, and never clips above 100%', () => {
    const k = flameOeeFrom(sums({ R: 0, D: 0, B: 0 }));
    expect(k.availability.value).toBeNull();
    expect(k.availability.reason).toMatch(/not above 0/);
    expect(k.oee.value).toBeNull();
    const over = flameOeeFrom(sums({ S: 3 }));
    expect(over.performance.value).toBe(1.5);
    const none = flameOeeFrom(sums({ Q: null, nQ: 0, F: null, nF: 0 }));
    expect(none.quality.value).toBeNull();
    expect(none.missing.Q).toBe(1);
  });
});
