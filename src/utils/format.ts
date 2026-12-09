import { format as fmtDate, parseISO } from 'date-fns';

let currency = 'USD';
let dateFormat = 'MM/dd/yyyy';

export function configureFormatting(opts: { currency?: string; dateFormat?: string }) {
  if (opts.currency) currency = opts.currency;
  if (opts.dateFormat) dateFormat = opts.dateFormat;
}

const cache = new Map<string, Intl.NumberFormat>();
function nf(key: string, opts: Intl.NumberFormatOptions): Intl.NumberFormat {
  const k = `${key}|${currency}`;
  let f = cache.get(k);
  if (!f) {
    f = new Intl.NumberFormat('en-US', opts);
    cache.set(k, f);
  }
  return f;
}

export function money(n: number | null | undefined, opts: { compact?: boolean; decimals?: number } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  if (opts.compact && Math.abs(n) >= 10_000) {
    return nf('money-compact', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(n);
  }
  const d = opts.decimals ?? 0;
  return nf(`money-${d}`, { style: 'currency', currency, minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
}

export function pct(n: number | null | undefined, decimals = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return nf(`pct-${decimals}`, { style: 'percent', minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
}

/** Percentage-point difference, e.g. +0.42 pp. */
export function pp(n: number | null | undefined, decimals = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const v = n * 100;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(decimals)} pp`;
}

export function num(n: number | null | undefined, decimals = 0): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return nf(`num-${decimals}`, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
}

export function compact(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return nf('compact', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

export function signedPct(n: number | null | undefined, decimals = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${pct(Math.abs(n), decimals)}`;
}

export function date(iso: string | null | undefined, pattern?: string): string {
  if (!iso) return '—';
  return fmtDate(parseISO(iso), pattern ?? dateFormat);
}

export function shortDate(iso: string | null | undefined): string {
  return date(iso, 'MMM d');
}
