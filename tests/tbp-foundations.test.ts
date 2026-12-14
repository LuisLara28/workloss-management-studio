import { describe, expect, it } from 'vitest';
import { savingsEstimate } from '@/services/tbp/evaluate';
import { EMPTY_TBP, missingFoundations, parseTbp } from '@/services/tbp/model';

describe('missing foundations before countermeasures', () => {
  const root = { status: 'verified' as const, isRoot: true };
  it('says nothing before step 5', () => {
    expect(missingFoundations(EMPTY_TBP, [], 4)).toEqual([]);
  });
  it('names the missing problem statement and root cause from step 5 on', () => {
    expect(missingFoundations(EMPTY_TBP, [], 6).map((g) => g.step)).toEqual([1, 4]);
    expect(missingFoundations(EMPTY_TBP, [{ status: 'verified', isRoot: false }], 5)[1]!.text).toContain('marked as the root cause');
    const doc = parseTbp({ clarify: { statement: 'Bubbles doubled Workloss on SLF02.' } });
    expect(missingFoundations(doc, [root], 6)).toEqual([]);
    expect(missingFoundations(doc, [{ status: 'supported', isRoot: true }], 6).map((g) => g.step)).toEqual([4]);
  });
});

describe('savings estimate from before and after', () => {
  const p = (from: string, to: string, weeks: number, net: number, orders = 40) => ({ from, to, weeks, net, orders });
  it('compares Net Workloss per week and annualises over 52 weeks, at full precision', () => {
    const e = savingsEstimate(p('2026-06-01', '2026-08-30', 13, 39000), p('2026-10-01', '2026-11-25', 8, 16000))!;
    expect(e.perWeek).toBe(39000 / 13 - 16000 / 8);
    expect(e.annual).toBe((39000 / 13 - 16000 / 8) * 52);
    expect(e.warnings).toEqual([]);
  });
  it('warns on short periods, few orders and overlap', () => {
    const e = savingsEstimate(p('2026-10-01', '2026-11-10', 6, 9000, 30), p('2026-11-05', '2026-11-20', 2.1, 2000, 6))!;
    expect(e.warnings.some((w) => w.startsWith('The after period is only 2.1 weeks'))).toBe(true);
    expect(e.warnings.some((w) => w.startsWith('Few production orders'))).toBe(true);
    expect(e.warnings.some((w) => w.includes('overlap'))).toBe(true);
  });
  it('gives nothing for an empty period', () => {
    expect(savingsEstimate(p('2026-01-01', '2026-01-01', 0, 0), p('2026-02-01', '2026-02-28', 4, 10))).toBeNull();
  });
});
