import { date, money, num, pct } from '@/utils/format';
import type { Cell, ValueFormat } from './model';

/** Display text of a report value; the same function feeds the preview, the PDF and the CSV. */
export function formatCell(v: Cell, f: ValueFormat): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string') return f === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? date(v, 'MMM d, yyyy') : v;
  switch (f) {
    case 'money':
      return money(v);
    case 'acct':
      return v < 0 ? `(${money(-v)})` : money(v);
    case 'pct':
      return pct(v, 2);
    case 'pct1':
      return pct(v, 1);
    case 'pp':
      return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)} pp`;
    case 'int':
      return num(v);
    default:
      return String(v);
  }
}
