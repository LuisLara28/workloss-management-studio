/**
 * Before / after comparison of step 7 turned into a savings estimate, with the reasons not to trust it yet.
 * Net Workloss per week is compared (so periods of different length compare fairly) and annualised over 52 weeks.
 * It is an estimate from the data, the "observed" savings; verified savings stay a separate, signed-off figure.
 */
export interface PeriodFigures { from: string; to: string; weeks: number; net: number; orders: number }

export const MIN_WEEKS = 4;
export const GOOD_WEEKS = 8;
export const MIN_ORDERS = 10;

export interface SavingsEstimate {
  /** Before minus after, per week: positive = less Net Workloss after. */
  perWeek: number;
  annual: number;
  warnings: string[];
}

export function savingsEstimate(before: PeriodFigures, after: PeriodFigures): SavingsEstimate | null {
  if (!(before.weeks > 0) || !(after.weeks > 0)) return null;
  const perWeek = before.net / before.weeks - after.net / after.weeks;
  const warnings: string[] = [];
  const short = (label: string, w: number) => `The ${label} period is only ${w.toFixed(1)} week${w.toFixed(1) === '1.0' ? '' : 's'}. Workloss moves a lot from week to week with the product mix: ${MIN_WEEKS} weeks is the minimum, ${GOOD_WEEKS} is better.`;
  if (after.weeks < MIN_WEEKS) warnings.push(short('after', after.weeks));
  if (before.weeks < MIN_WEEKS) warnings.push(short('before', before.weeks));
  if (after.orders < MIN_ORDERS || before.orders < MIN_ORDERS) warnings.push(`Few production orders (${before.orders} before, ${after.orders} after): one unusual order can swing the result.`);
  if (after.from <= before.to && before.from <= after.to) warnings.push('The before and after periods overlap, so part of the same production is on both sides.');
  return { perWeek, annual: perWeek * 52, warnings };
}
