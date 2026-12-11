import { format as fmtDate, parseISO } from 'date-fns';

/**
 * Display formatting for the whole app (screens, charts, tables, reports, PDF and CSV text). Values are never rounded
 * or changed where they are stored or calculated: these functions only turn a number into text. Settings ›
 * Numbers & regional configures them (app.numberFormat); the defaults reproduce the formatting used before that
 * section existed, so nothing changes until the user changes it.
 */
export interface NumberFormatConfig {
  /** BCP-47 locale for grouping, decimal mark and symbol placement, e.g. en-US, es-MX, de-DE. */
  locale: string;
  decimalSeparator: 'locale' | '.' | ',';
  groupSeparator: 'locale' | ',' | '.' | ' ' | "'" | 'none';
  /** Symbol where the locale puts it ($95,388), or the ISO code before (USD 95,388) or after (95,388 USD). */
  currencyStyle: 'symbol' | 'code-before' | 'code-after';
  /** Overrides the standard symbol of the display currency (e.g. MX$); empty keeps the standard one. */
  currencySymbol: string;
  /** Negative currency amounts: -$1,234 or ($1,234). Percentages and counts always use a minus sign. */
  negative: 'minus' | 'parentheses';
  /** 'never' shows full amounts where a screen would otherwise abbreviate (95.4K). */
  compact: 'auto' | 'never';
  compactCase: 'upper' | 'lower';
  /** null keeps each screen's own precision; a number forces that many decimals for that kind of value. */
  decimals: { currency: number | null; percent: number | null; quantity: number | null; duration: number | null };
  timeFormat: '24h' | '12h';
  weekStart: 'monday' | 'sunday';
  /**
   * Display currency. Imported amounts stay in the source currency (Settings › General). A different display currency
   * is applied only with an explicit rate, its date and its source; without them amounts stay in the source currency.
   */
  display: { currency: string | null; rate: number | null; rateDate: string | null; rateSource: string };
}

export const DEFAULT_NUMBER_FORMAT: NumberFormatConfig = {
  locale: 'en-US',
  decimalSeparator: 'locale',
  groupSeparator: 'locale',
  currencyStyle: 'symbol',
  currencySymbol: '',
  negative: 'minus',
  compact: 'auto',
  compactCase: 'upper',
  decimals: { currency: null, percent: null, quantity: null, duration: null },
  timeFormat: '24h',
  weekStart: 'monday',
  display: { currency: null, rate: null, rateDate: null, rateSource: '' },
};

let currency = 'USD';
let dateFormat = 'MM/dd/yyyy';
let cfg: NumberFormatConfig = DEFAULT_NUMBER_FORMAT;
let epoch = 0;

export function configureFormatting(opts: { currency?: string; dateFormat?: string; number?: NumberFormatConfig }) {
  if (opts.currency) currency = opts.currency;
  if (opts.dateFormat) dateFormat = opts.dateFormat;
  if (opts.number) cfg = opts.number;
  epoch++;
  cache.clear();
}
export const formattingConfig = (): Readonly<NumberFormatConfig> => cfg;
/** Changes every time the formatting is configured (for memoised views that must redraw). */
export const formattingEpoch = () => epoch;
export const sourceCurrency = () => currency;

/** The conversion in effect, or null when amounts are shown in their source currency. */
export function activeConversion(c: NumberFormatConfig = cfg, source = currency): { from: string; to: string; rate: number; date: string; source: string } | null {
  const d = c.display;
  if (!d.currency || d.currency === source || !d.rate || !(d.rate > 0) || !d.rateDate) return null;
  return { from: source, to: d.currency, rate: d.rate, date: d.rateDate, source: d.rateSource };
}
/** One-line statement of the conversion for report footers and tooltips; null when there is none. */
export function conversionNote(): string | null {
  const c = activeConversion();
  if (!c) return null;
  return `Amounts in ${c.to} at ${c.rate} ${c.to}/${c.from}${c.source ? ` (${c.source}, ${c.date})` : ` (${c.date})`}; source data in ${c.from}`;
}

const cache = new Map<string, Intl.NumberFormat>();
function nf(key: string, locale: string, opts: Intl.NumberFormatOptions): Intl.NumberFormat {
  const k = `${key}|${locale}|${opts.currency ?? ''}`;
  let f = cache.get(k);
  if (!f) {
    f = new Intl.NumberFormat(locale, opts);
    cache.set(k, f);
  }
  return f;
}

/** True when the configuration is the original one, so the original Intl output is used unchanged. */
const isDefault = (c: NumberFormatConfig) =>
  c.locale === 'en-US' && c.decimalSeparator === 'locale' && c.groupSeparator === 'locale' && c.currencyStyle === 'symbol' && !c.currencySymbol && c.negative === 'minus' && c.compactCase === 'upper';

/** Formats with Intl, then applies the custom separators, compact case and currency symbol. */
function render(f: Intl.NumberFormat, n: number, c: NumberFormatConfig, symbol?: string): string {
  return f
    .formatToParts(n)
    .map((p) => {
      switch (p.type) {
        case 'group':
          return c.groupSeparator === 'locale' ? p.value : c.groupSeparator === 'none' ? '' : c.groupSeparator;
        case 'decimal':
          return c.decimalSeparator === 'locale' ? p.value : c.decimalSeparator;
        case 'compact':
          return c.compactCase === 'lower' ? p.value.toLowerCase() : p.value;
        case 'currency':
          return symbol ?? p.value;
        default:
          return p.value;
      }
    })
    .join('');
}

const missing = (n: number | null | undefined): n is null | undefined => n === null || n === undefined || !Number.isFinite(n);

export function money(n: number | null | undefined, opts: { compact?: boolean; decimals?: number } = {}): string {
  if (missing(n)) return '—';
  const conv = activeConversion();
  const value = conv ? n * conv.rate : n;
  const code = conv ? conv.to : currency;
  const compactOn = opts.compact && cfg.compact === 'auto' && Math.abs(value) >= 10_000;
  const d = compactOn ? 1 : cfg.decimals.currency ?? opts.decimals ?? 0;
  const base: Intl.NumberFormatOptions = compactOn
    ? { style: 'currency', currency: code, notation: 'compact', maximumFractionDigits: 1 }
    : { style: 'currency', currency: code, minimumFractionDigits: d, maximumFractionDigits: d };
  const key = compactOn ? 'money-compact' : `money-${d}`;
  if (isDefault(cfg)) return nf(key, 'en-US', base).format(value);
  const abs = Math.abs(value);
  let body: string;
  if (cfg.currencyStyle === 'symbol') {
    body = render(nf(key, cfg.locale, base), abs, cfg, cfg.currencySymbol || undefined);
  } else {
    const numeric: Intl.NumberFormatOptions = { ...base, style: 'decimal' };
    delete numeric.currency;
    const digits = render(nf(`${key}-plain`, cfg.locale, numeric), abs, cfg);
    body = cfg.currencyStyle === 'code-before' ? `${code} ${digits}` : `${digits} ${code}`;
  }
  if (value >= 0 || abs === 0) return body;
  return cfg.negative === 'parentheses' ? `(${body})` : `-${body}`;
}

export function pct(n: number | null | undefined, decimals = 2): string {
  if (missing(n)) return '—';
  const d = cfg.decimals.percent ?? decimals;
  const f = nf(`pct-${d}`, cfg.locale, { style: 'percent', minimumFractionDigits: d, maximumFractionDigits: d });
  return isDefault(cfg) ? f.format(n) : render(f, n, cfg);
}

/** Percentage-point difference, e.g. +0.42 pp. */
export function pp(n: number | null | undefined, decimals = 2): string {
  if (missing(n)) return '—';
  const v = n * 100;
  const d = cfg.decimals.percent ?? decimals;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${plain(Math.abs(v), d)} pp`;
}

/** A plain number with the configured separators (no forced precision override). */
function plain(n: number, decimals: number): string {
  const f = nf(`plain-${decimals}`, cfg.locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return isDefault(cfg) ? f.format(n) : render(f, n, cfg);
}

/** Counts and quantities (orders, yards, events). */
export function num(n: number | null | undefined, decimals = 0): string {
  if (missing(n)) return '—';
  return plain(n, cfg.decimals.quantity ?? decimals);
}

/** Durations in hours (downtime, run time). */
export function hours(n: number | null | undefined, decimals = 1): string {
  if (missing(n)) return '—';
  return plain(n, cfg.decimals.duration ?? decimals);
}

export function compact(n: number | null | undefined): string {
  if (missing(n)) return '—';
  if (cfg.compact === 'never') return num(n);
  const f = nf('compact', cfg.locale, { notation: 'compact', maximumFractionDigits: 1 });
  return isDefault(cfg) ? f.format(n) : render(f, n, cfg);
}

export function signedPct(n: number | null | undefined, decimals = 1): string {
  if (missing(n)) return '—';
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${pct(Math.abs(n), decimals)}`;
}

export function date(iso: string | null | undefined, pattern?: string): string {
  if (!iso) return '—';
  return fmtDate(parseISO(iso), pattern ?? dateFormat);
}

export function shortDate(iso: string | null | undefined): string {
  return date(iso, 'MMM d');
}

/** Clock time from an ISO timestamp or HH:MM[:SS], in the configured 24 h or 12 h format. */
export function time(value: string | null | undefined): string {
  if (!value) return '—';
  const m = /(\d{1,2}):(\d{2})/.exec(value.includes('T') ? value.split('T')[1]! : value);
  if (!m) return value;
  const h = Number(m[1]);
  if (cfg.timeFormat === '24h') return `${String(h).padStart(2, '0')}:${m[2]}`;
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** date-fns weekStartsOn for weekly groupings and calendars. */
export const weekStartsOn = (): 0 | 1 => (cfg.weekStart === 'sunday' ? 0 : 1);

/** Runs `fn` with another configuration (the unsaved settings preview), then restores the active one. */
export function withFormatting<T>(draft: NumberFormatConfig, fn: () => T): T {
  const saved = cfg;
  cfg = draft;
  cache.clear();
  try {
    return fn();
  } finally {
    cfg = saved;
    cache.clear();
  }
}
