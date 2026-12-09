import { money, pct } from '@/utils/format';

/** Accounting style like the Cognos report: negatives in parentheses, e.g. ($1,306). */
export function acct(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n < 0 ? `(${money(-n)})` : money(n);
}

/** Percent with one decimal like the report; negatives keep their sign. */
export function pct1(n: number | null | undefined): string {
  return pct(n, 1);
}
