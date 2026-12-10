export type DatePreset = '7d' | '14d' | '28d' | '90d' | 'mtd' | 'prev_month' | 'custom';

export interface WorklossFilter {
  /** Inclusive ISO date (YYYY-MM-DD). */
  from: string;
  /** Inclusive ISO date (YYYY-MM-DD). */
  to: string;
  machineIds: number[];
  programIds: number[];
  classIds: number[];
  /** Internal exact class scope for report groups; null explicitly selects unclassified orders. */
  classIdExact?: number | null;
  /**
   * Shift (Day, Night, Unknown), supervisor and leader of the order, as Personnel Management resolves them
   * (view order_personnel), including the status labels (Unassigned, Conflict, Not Tracked…). Empty or omitted = all.
   */
  shifts?: string[];
  supervisors?: string[];
  leaders?: string[];
  /**
   * Latest complete production date (today minus the data lag). Production after it is still arriving and is
   * left out of every figure; days after it show as "pending refresh". Omitted = no limit.
   */
  through?: string | null;
}

export interface GlobalFilters extends WorklossFilter {
  preset: DatePreset;
}

/** End of preset periods: the latest production date in the data, or a date the user picks. */
export type EndAnchor = { mode: 'latest' } | { mode: 'date'; date: string };

export const PRESET_DAYS: Record<Exclude<DatePreset, 'mtd' | 'prev_month' | 'custom'>, number> = {
  '7d': 7,
  '14d': 14,
  '28d': 28,
  '90d': 90,
};
