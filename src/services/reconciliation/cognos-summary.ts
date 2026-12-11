/**
 * Comparison of official Cognos summary values with the application's own figures for the same period.
 *
 * Nothing here changes data or formulas: it only measures differences and points at the likely reason, separating
 * source/scope differences (what each side holds) from calculation differences (how the same amounts become a rate).
 */
import { parseDate, parseNumber } from '@/services/import/normalize';

export type PreLamKind = 'raw' | 'adjusted';
export type BreakdownDimension = 'date' | 'machine' | 'program';
export type AmountKey = 'finishedGoodsCost' | 'prelam' | 'netWorkloss' | 'unexplainedCost';
export type MeasureKey = AmountKey | 'workloss' | 'orders';

export interface OfficialValues {
  finishedGoodsCost: number | null;
  prelam: number | null;
  prelamKind: PreLamKind;
  netWorkloss: number | null;
  unexplainedCost: number | null;
  /** Fraction (0.023 = 2.30 %). */
  workloss: number | null;
  orders: number | null;
}

export interface ApplicationValues {
  finishedGoodsCost: number;
  /** Pre-Lam allocation as stored (before the row-level adjustment). */
  prelamRaw: number;
  /** Pre-Lam after the adjustment set in Settings › Calculation (equal to raw when the adjustment is off). */
  prelamAdjusted: number;
  netWorkloss: number;
  unexplainedCost: number;
  workloss: number | null;
  orders: number;
}

export interface CoverageFacts {
  periodFrom: string;
  periodTo: string;
  reportDate: string | null;
  firstDay: string | null;
  lastDay: string | null;
  daysWithData: number;
  daysInPeriod: number;
  newestSnapshot: string | null;
  lastImport: string | null;
  confirmedMissing: { orders: number; finishedGoodsCost: number; netWorkloss: number };
  newerThanReport: { orders: number; finishedGoodsCost: number; netWorkloss: number } | null;
  olderThanReport: { orders: number; finishedGoodsCost: number; netWorkloss: number } | null;
}

export interface FormulaFacts {
  rateBase: 'fgc' | 'fgc_minus_prelam';
  preLamAdjustment: 'none' | 'subtract_net_workloss';
}

export interface Tolerance {
  /** Largest amount difference still treated as rounding (same currency as the data). */
  amount: number;
  /** Largest Workloss % difference still treated as rounding, as a fraction (0.00005 = 0.005 percentage points). */
  rate: number;
}
export const DEFAULT_TOLERANCE: Tolerance = { amount: 1, rate: 0.00005 };

export type MeasureStatus = 'match' | 'difference' | 'not-entered' | 'not-available';
export interface MeasureRow {
  key: MeasureKey;
  official: number | null;
  application: number | null;
  /** Application − official. */
  difference: number | null;
  /** Difference / |official|; null when official is 0 or missing. */
  relative: number | null;
  status: MeasureStatus;
}

export type FindingKind = 'source' | 'calculation' | 'entry' | 'info';
export interface Finding {
  kind: FindingKind;
  text: string;
}

export type Verdict = 'match' | 'source' | 'calculation' | 'mixed' | 'nothing-entered';
export interface SummaryComparison {
  rows: MeasureRow[];
  findings: Finding[];
  verdict: Verdict;
  /** Workloss % recomputed from the official amounts with the application's formula, when they allow it. */
  officialRecomputed: number | null;
}

const within = (diff: number, tol: number) => Math.abs(diff) <= tol + 1e-9;

function row(key: MeasureKey, official: number | null, application: number | null, tol: number): MeasureRow {
  if (official == null) return { key, official, application, difference: null, relative: null, status: 'not-entered' };
  if (application == null) return { key, official, application, difference: null, relative: null, status: 'not-available' };
  const difference = application - official;
  return {
    key,
    official,
    application,
    difference,
    relative: official === 0 ? null : difference / Math.abs(official),
    status: within(difference, tol) ? 'match' : 'difference',
  };
}

/** The application formula applied to typed-in totals; null when the totals cannot reproduce it exactly. */
export function recomputeOfficialRate(o: OfficialValues, f: FormulaFacts): number | null {
  if (o.netWorkloss == null || o.finishedGoodsCost == null) return null;
  if (f.rateBase === 'fgc') return o.finishedGoodsCost === 0 ? null : o.netWorkloss / o.finishedGoodsCost;
  if (o.prelam == null) return null;
  // A raw total cannot be adjusted exactly (the adjustment skips rows without Pre-Lam), so only an adjusted total,
  // or a raw total when the adjustment is off, gives the same base as the application.
  const usable = o.prelamKind === 'adjusted' || f.preLamAdjustment === 'none';
  if (!usable) return null;
  const base = o.finishedGoodsCost - o.prelam;
  return base === 0 ? null : o.netWorkloss / base;
}

export interface CompareMoney {
  /** Formats an amount for findings text. */
  money: (n: number) => string;
  pct: (n: number) => string;
  date: (iso: string) => string;
}

export function compareSummary(
  official: OfficialValues,
  app: ApplicationValues,
  coverage: CoverageFacts,
  formula: FormulaFacts,
  fmt: CompareMoney,
  tolerance: Tolerance = DEFAULT_TOLERANCE,
): SummaryComparison {
  const prelamApp = official.prelamKind === 'raw' ? app.prelamRaw : app.prelamAdjusted;
  const rows: MeasureRow[] = [
    row('finishedGoodsCost', official.finishedGoodsCost, app.finishedGoodsCost, tolerance.amount),
    row('prelam', official.prelam, prelamApp, tolerance.amount),
    row('netWorkloss', official.netWorkloss, app.netWorkloss, tolerance.amount),
    row('unexplainedCost', official.unexplainedCost, app.unexplainedCost, tolerance.amount),
    row('workloss', official.workloss, app.workloss, tolerance.rate),
    row('orders', official.orders, app.orders, 0),
  ];
  const findings: Finding[] = [];
  const entered = rows.filter((r) => r.status !== 'not-entered');
  if (entered.length === 0) return { rows, findings, verdict: 'nothing-entered', officialRecomputed: null };

  const amountRows = rows.filter((r) => r.key !== 'workloss');
  const amountsDiffer = amountRows.some((r) => r.status === 'difference');
  const rateRow = rows.find((r) => r.key === 'workloss')!;
  const rateDiffers = rateRow.status === 'difference';
  const officialRecomputed = recomputeOfficialRate(official, formula);

  const amountsEntered = amountRows.some((r) => r.status !== 'not-entered');
  const amountsAgree = amountsEntered && !amountsDiffer;

  // 1. Calculation: every entered amount agrees but the rate does not. The application applies its formula to the
  //    same amounts, so the difference is in the formula definition (or in the typed rate), never in the data.
  let calculation = false;
  if (rateDiffers && amountsAgree) {
    calculation = true;
    const base = formula.rateBase === 'fgc' ? 'Finished goods cost' : 'Finished goods cost − Pre-Lam';
    const adj = formula.preLamAdjustment === 'none' ? 'off' : 'Pre-Lam − Net Workloss per order';
    findings.push({
      kind: 'calculation',
      text:
        `The amounts agree but the Workloss % does not (application ${fmt.pct(app.workloss ?? 0)}, official ${fmt.pct(official.workloss!)}). ` +
        `This is a calculation difference, not a data difference: check Settings › Calculation (rate base: ${base}; Pre-Lam adjustment: ${adj}), or the typed rate.` +
        (officialRecomputed != null ? ` The official amounts with the application formula give ${fmt.pct(officialRecomputed)}.` : ''),
    });
  }

  // 2. Entry check: with differing amounts, the official rate should still follow from the official amounts.
  let entryProblem = false;
  if (!calculation && official.workloss != null && officialRecomputed != null && !within(officialRecomputed - official.workloss, tolerance.rate)) {
    entryProblem = true;
    findings.push({
      kind: 'entry',
      text: `The official Workloss % (${fmt.pct(official.workloss)}) does not follow from the official amounts with the application formula (${fmt.pct(officialRecomputed)}). Check the typed values, or whether Cognos uses another base for this report.`,
    });
  }

  // 3. Source and scope: what each side holds for the period.
  let source = false;
  if (amountsDiffer) {
    source = true;
    const net = rows.find((r) => r.key === 'netWorkloss')!;
    const fgc = rows.find((r) => r.key === 'finishedGoodsCost')!;
    const parts = amountRows.filter((r) => r.status === 'difference').map((r) => LABELS[r.key]);
    findings.push({ kind: 'source', text: `Amounts differ (${parts.join(', ')}). The application totals come from the imported orders, so this points at what each side holds for the period, not at the formula.` });
    if (rateDiffers) findings.push({ kind: 'info', text: 'The Workloss % difference follows from the amount differences.' });

    const cm = coverage.confirmedMissing;
    if (cm.orders > 0) {
      const explainsNet = net.difference != null && within(net.difference + cm.netWorkloss, tolerance.amount);
      const explainsFgc = fgc.difference != null && within(fgc.difference + cm.finishedGoodsCost, tolerance.amount);
      findings.push({
        kind: 'source',
        text:
          `${cm.orders} order${cm.orders === 1 ? ' was' : 's were'} confirmed missing from a newer export and ${cm.orders === 1 ? 'is' : 'are'} kept out of every figure ` +
          `(Finished goods cost ${fmt.money(cm.finishedGoodsCost)}, Net Workloss ${fmt.money(cm.netWorkloss)}).` +
          (explainsNet || explainsFgc ? ' Adding them back accounts for the difference: Cognos still includes them.' : ' If Cognos still includes them, they explain part of the difference.'),
      });
    }
    if (coverage.lastDay && coverage.lastDay < coverage.periodTo) {
      findings.push({ kind: 'source', text: `The application has no production after ${fmt.date(coverage.lastDay)}; the period runs to ${fmt.date(coverage.periodTo)}. Import the missing days.` });
    }
    if (coverage.firstDay && coverage.firstDay > coverage.periodFrom) {
      findings.push({ kind: 'source', text: `The application has no production before ${fmt.date(coverage.firstDay)}; the period starts on ${fmt.date(coverage.periodFrom)}.` });
    }
    if (!coverage.firstDay) findings.push({ kind: 'source', text: 'The application has no production in this period.' });
    if (coverage.reportDate) {
      const newer = coverage.newerThanReport;
      const older = coverage.olderThanReport;
      if (newer && newer.orders > 0) {
        findings.push({ kind: 'source', text: `${newer.orders} order${newer.orders === 1 ? '' : 's'} were refreshed by exports newer than the official report (${fmt.date(coverage.reportDate)}); their amounts may have changed after Cognos produced it.` });
      }
      if (older && older.orders > 0) {
        findings.push({ kind: 'source', text: `${older.orders} order${older.orders === 1 ? '' : 's'} were last refreshed before the official report date; importing a later export would update them.` });
      }
      if (coverage.newestSnapshot && coverage.newestSnapshot < coverage.reportDate) {
        findings.push({ kind: 'source', text: `The newest export imported for this period is from ${fmt.date(coverage.newestSnapshot)}, older than the official report (${fmt.date(coverage.reportDate)}).` });
      }
    }
    const orders = rows.find((r) => r.key === 'orders')!;
    if (orders.status === 'difference' && orders.difference != null) {
      findings.push({ kind: 'source', text: `The application counts ${Math.abs(orders.difference)} ${orders.difference > 0 ? 'more' : 'fewer'} order${Math.abs(orders.difference) === 1 ? '' : 's'}. Orders of machines left out of the analysis (Settings › Master data) and confirmed-missing orders are not counted.` });
    }
  }

  const verdict: Verdict = source && (calculation || entryProblem) ? 'mixed' : source ? 'source' : calculation ? 'calculation' : entryProblem ? 'mixed' : 'match';
  return { rows, findings, verdict, officialRecomputed };
}

export const LABELS: Record<MeasureKey, string> = {
  finishedGoodsCost: 'Finished goods cost',
  prelam: 'Pre-Lam',
  netWorkloss: 'Net Workloss',
  unexplainedCost: 'Unexplained',
  workloss: 'Workloss %',
  orders: 'Orders',
};

export const VERDICT_TEXT: Record<Verdict, string> = {
  match: 'Matches the official summary',
  source: 'Source or scope difference',
  calculation: 'Calculation difference',
  mixed: 'Differences to review',
  'nothing-entered': 'Nothing to compare yet',
};

// ── Breakdown (pasted from Cognos) ──────────────────────────────────────────

export interface BreakdownRow {
  key: string;
  finishedGoodsCost: number | null;
  prelam: number | null;
  netWorkloss: number | null;
  unexplainedCost: number | null;
}

export interface ParsedBreakdown {
  rows: BreakdownRow[];
  /** Which amount columns were recognised. */
  columns: AmountKey[];
  problems: string[];
}

const HEADER_PATTERNS: [AmountKey, RegExp][] = [
  ['finishedGoodsCost', /finished|fg\s*cost|^fgc$/i],
  ['prelam', /pre[\s-]?lam/i],
  ['netWorkloss', /net\s*work\s*loss|^net\s*wl$|^nwl$/i],
  ['unexplainedCost', /unexplained/i],
];

/**
 * Reads rows copied from a Cognos list (tab-separated, as Excel and browsers copy them; semicolons and commas between
 * quoted cells also work). The first row is the header: its first column is the key, the amount columns are found by
 * name. Totals rows ("Total", "Summary") are skipped.
 */
export function parseBreakdown(text: string, dimension: BreakdownDimension): ParsedBreakdown {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
  const problems: string[] = [];
  if (lines.length < 2) return { rows: [], columns: [], problems: lines.length ? ['Paste the header row and at least one data row.'] : [] };
  const sep = lines[0]!.includes('\t') ? '\t' : lines[0]!.includes(';') ? ';' : ',';
  const split = (l: string) => l.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
  const header = split(lines[0]!);
  const index = new Map<AmountKey, number>();
  header.forEach((h, i) => {
    if (i === 0) return;
    const hit = HEADER_PATTERNS.find(([k, re]) => !index.has(k) && re.test(h));
    if (hit) index.set(hit[0], i);
  });
  if (index.size === 0) problems.push('No amount column found. Name them Finished goods cost, Pre-Lam, Net Workloss or Unexplained.');
  const rows: BreakdownRow[] = [];
  const seen = new Set<string>();
  lines.slice(1).forEach((l, n) => {
    const cells = split(l);
    const raw = cells[0] ?? '';
    if (/^(grand\s*)?total|^summary/i.test(raw)) return;
    const key = normalizeKey(raw, dimension);
    if (!key) {
      problems.push(`Row ${n + 2}: "${raw}" is not a ${dimension === 'date' ? 'date' : dimension + ' code'}.`);
      return;
    }
    if (seen.has(key)) problems.push(`Row ${n + 2}: ${key} appears more than once; the amounts are added.`);
    const read = (k: AmountKey) => {
      const i = index.get(k);
      if (i == null) return null;
      const v = parseNumber(cells[i]);
      if (v === undefined) {
        problems.push(`Row ${n + 2}: "${cells[i]}" is not a number (${LABELS[k]}).`);
        return null;
      }
      return v;
    };
    const r: BreakdownRow = { key, finishedGoodsCost: read('finishedGoodsCost'), prelam: read('prelam'), netWorkloss: read('netWorkloss'), unexplainedCost: read('unexplainedCost') };
    const prev = rows.find((x) => x.key === key);
    if (prev) {
      for (const k of ['finishedGoodsCost', 'prelam', 'netWorkloss', 'unexplainedCost'] as const) {
        if (r[k] != null) prev[k] = (prev[k] ?? 0) + r[k]!;
      }
    } else rows.push(r);
    seen.add(key);
  });
  return { rows, columns: [...index.keys()], problems };
}

/** Dimension named by the first header cell of a paste ("Machine", "Program", "Run Date"…), if any. */
export function detectDimension(text: string): BreakdownDimension | null {
  const first = (text.split(/\r?\n/, 1)[0] ?? '').split(/\t|;|,/)[0]?.trim().replace(/^"(.*)"$/, '$1') ?? '';
  if (/machine|line|work\s*center/i.test(first)) return 'machine';
  if (/program/i.test(first)) return 'program';
  if (/date|day/i.test(first)) return 'date';
  return null;
}

export function normalizeKey(raw: string, dimension: BreakdownDimension): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (dimension === 'date') return parseDate(s) ?? null;
  return s.toUpperCase().replace(/\s+/g, ' ');
}

export interface BreakdownLine {
  key: string;
  /** Present on the official side, the application side, or both. */
  presence: 'both' | 'official-only' | 'application-only';
  values: Partial<Record<AmountKey, { official: number | null; application: number | null; difference: number | null }>>;
  /** Largest absolute amount difference on the line, to sort by. */
  largest: number;
  status: 'match' | 'difference';
}

/**
 * Line-by-line comparison. Only the amount columns found in the paste are compared. Application rows are keyed the same
 * way (ISO date, machine code, program code).
 */
export function compareBreakdown(
  official: ParsedBreakdown,
  application: Map<string, Record<AmountKey, number>>,
  tolerance: Tolerance = DEFAULT_TOLERANCE,
): BreakdownLine[] {
  const keys = new Set([...official.rows.map((r) => r.key), ...application.keys()]);
  const lines: BreakdownLine[] = [];
  for (const key of keys) {
    const o = official.rows.find((r) => r.key === key);
    const a = application.get(key);
    const values: BreakdownLine['values'] = {};
    let largest = 0;
    for (const c of official.columns) {
      const ov = o ? o[c] : null;
      const av = a ? a[c] : null;
      // A key missing on one side counts as zero there, so its whole amount shows as the difference.
      const difference = (av ?? 0) - (ov ?? 0);
      values[c] = { official: ov, application: av, difference };
      largest = Math.max(largest, Math.abs(difference));
    }
    lines.push({
      key,
      presence: o && a ? 'both' : o ? 'official-only' : 'application-only',
      values,
      largest,
      status: largest <= tolerance.amount + 1e-9 ? 'match' : 'difference',
    });
  }
  return lines.sort((x, y) => y.largest - x.largest || x.key.localeCompare(y.key));
}
