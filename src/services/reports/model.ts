/**
 * Report model shared by the preview, PDF, Excel and CSV renderers. Builders put raw values in it;
 * renderers format them, so every output shows the same numbers.
 */
export const REPORT_KINDS = [
  'daily', 'weekly', 'monthly', 'rolling_28', 'program_trend', 'executive',
  'program', 'program_comparison', 'oee', 'downtime', 'productivity',
  'investigation', 'a3', 'investigations', 'actions', 'project', 'projects',
] as const;
/** What a report is about, when it covers one item (program, investigation, project) or a set of programs. */
export const REPORT_SUBJECT: Partial<Record<(typeof REPORT_KINDS)[number], 'program' | 'programs' | 'investigation' | 'project'>> = {
  program: 'program', program_comparison: 'programs', investigation: 'investigation', a3: 'investigation', project: 'project',
};
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_INFO: Record<ReportKind, { label: string; text: string; usesDate: boolean }> = {
  daily: { label: 'Daily Workloss', text: 'One production day: KPIs against target, machines, classes, historical FGC context, economically material programs, defect shares and unexplained cost', usesDate: true },
  weekly: { label: 'Weekly Workloss', text: '7 calendar days ending on the report date: historical FGC comparison, financial focus and up to five program detail pages', usesDate: true },
  monthly: { label: 'Monthly Workloss', text: 'The month of the report date, from the 1st through the report date, with the same sections as the weekly report', usesDate: true },
  rolling_28: { label: 'Rolling 28 Days', text: '28 days ending on the report date: performance, daily trend, machines and classes, priority programs, defects and program detail', usesDate: true },
  program: { label: 'Program Report', text: 'One program over 13 weeks ending on the report date: KPIs against its target and the prior period, weekly trend, machines, defects, largest orders and Program + Class detail', usesDate: true },
  program_comparison: { label: 'Program Comparison', text: 'Two to six programs over the 28 days ending on the report date, absolute and normalized (per 1,000 units, per order)', usesDate: true },
  oee: { label: 'OEE Performance', text: 'Flame OEE from the 1st of the month through the report date: components, machines and the Six Big Losses', usesDate: true },
  downtime: { label: 'Downtime Report', text: 'Event-log downtime from the 1st of the month through the report date: planned and not planned, reasons and machines', usesDate: true },
  productivity: { label: 'Productivity Report', text: 'Flame run and standard hours, quantities, performance and quality, inspection, with Workloss for the same period', usesDate: true },
  investigation: { label: 'Investigation Report', text: 'One investigation through its TBP steps: problem, breakdown, target, causes, countermeasures, results, standardization and evidence', usesDate: false },
  a3: { label: 'A3 Report', text: 'One investigation on a single A3 page (the A3 storyboard); Excel and CSV carry the investigation report data', usesDate: false },
  project: { label: 'Improvement Project Report', text: 'One project: charter, progress, milestones, actions, linked investigations and savings', usesDate: false },
  program_trend: { label: '28-Day Program Trend', text: '28 days ending on the report date: FGC history, priority programs and weekly recurrence, with detailed evidence', usesDate: true },
  investigations: { label: 'Investigations', text: 'Open and closed investigations with impact, owner, due date and actions', usesDate: false },
  actions: { label: 'Actions', text: 'Completion, overdue and upcoming countermeasures', usesDate: false },
  projects: { label: 'Projects', text: 'Portfolio, schedule health and savings', usesDate: false },
  executive: {
    label: 'Executive Summary',
    text: 'Monthly, weekly and current period; then plant > machine > class > recurrent program defects for the machine you choose, with focus cards, root cause and actions, and appendices',
    usesDate: true,
  },
};

export type ValueFormat = 'money' | 'acct' | 'pct' | 'pct1' | 'pp' | 'int' | 'text' | 'date';

export interface ReportColumn {
  key: string;
  label: string;
  format: ValueFormat;
  /** Marks a column whose formula is pending business validation. */
  pending?: boolean;
}

export type Cell = string | number | null;

export interface KpiItem {
  label: string;
  value: Cell;
  format: ValueFormat;
  sub?: string;
  tone?: 'good' | 'bad' | null;
  /** Tone of the sub line (a verdict) when it differs from the value. */
  subTone?: Tone;
}

export type Tone = 'good' | 'bad' | 'neutral';

/** A click target in the preview: review another machine or class, or open or start an investigation. */
export type Drill =
  | { type: 'machine'; id: number }
  | { type: 'class'; id: number }
  | { type: 'investigation'; id: number }
  | { type: 'start-investigation'; programId: number; defectId: number; machineId: number | null; from: string; to: string };

export interface BarItem {
  label: string;
  value: number;
  /** Second value shown after the amount (cumulative share by default; see markerFormat). */
  marker?: number | null;
  sub?: string;
  /** Item in focus (drawn in the accent colour). */
  highlight?: boolean;
  drill?: Drill;
}

/** One period or day of a combined chart: columns for an amount, a line for a rate. */
export interface ComboPoint {
  label: string;
  bar: number;
  line: number | null;
  /** Applicable target; omitted for non-Workloss rates. */
  target?: number | null;
  /** Period still running (drawn lighter). */
  partial?: boolean;
}

export interface ComboChart {
  points: ComboPoint[];
  bar: { label: string; format: ValueFormat };
  line: { label: string; format: ValueFormat };
}

export interface FocusCardModel {
  /** Machine / defect, e.g. "SLF01 / PLIES NOT ALIGNED". */
  eyebrow: string;
  /** Defect of the card, so it keeps the colour of its drill-down bar (absent in reports saved before 1.2.4). */
  defect?: string;
  program: string;
  context: string;
  metrics: KpiItem[];
  chart: ComboChart;
  trend: { text: string; tone: Tone };
  rootCause: string;
  investigation: { id: number; code: string } | null;
  start: Drill | null;
  orders: { columns: ReportColumn[]; rows: Record<string, Cell>[] };
  actions: { code: string; title: string; owner: string; due: string; status: string; tone: Tone }[];
}

export interface ProgramDetailModel {
  program: string;
  classes: string;
  /** Machines of the program's orders, most orders first (empty in reports saved before 1.2.4). */
  machines?: string;
  finished: number;
  net: number;
  rate: number | null;
  unexplained: number;
  unexplainedRate: number | null;
  goodQty: number;
  affectedQty: number;
  defects: { code: string; cost: number; quantity: number }[];
  periodShare?: number | null;
  positiveShare?: number | null;
  previous?: { from: string; to: string; finished: number | null; net: number | null; rate: number | null };
}

export type ReportSection =
  | { id: string; title: string; kind: 'program-detail'; detail: ProgramDetailModel; note?: string }
  | { id: string; title: string; kind: 'kpis'; items: KpiItem[]; note?: string; /** PDF: start a new page here. */ breakBefore?: boolean }
  | { id: string; title: string; kind: 'table'; columns: ReportColumn[]; rows: Record<string, Cell>[]; summary?: Record<string, Cell>; note?: string; tone?: (row: Record<string, Cell>) => 'good' | 'bad' | null }
  | { id: string; title: string; kind: 'bars'; format: ValueFormat; items: BarItem[]; note?: string; headline?: string; markerFormat?: ValueFormat; markerLabel?: string; half?: boolean }
  | ({ id: string; title: string; kind: 'combo'; headline?: string; verdict?: { text: string; tone: Tone }; note?: string; half?: boolean;
      /** Groups in scope that are not charted because their Net Workloss is zero or a credit (signed value kept). */
      omitted?: { label: string; value: number }[] } & ComboChart)
  | { id: string; title: string; kind: 'focus'; card: FocusCardModel; note?: string }
  | { id: string; title: string; kind: 'text'; lines: string[] };

export interface ReportHeader {
  title: string;
  plant: string;
  author: string;
  notes: string;
  /** Inclusive period the numbers cover, or null for status reports. */
  period: { from: string; to: string } | null;
  /** Independent calendar window used by the Daily report's Rolling 28 days panel. */
  rollingPeriod?: { from: string; to: string };
  filters: string;
  generatedAt: string;
  /** Freshness and coverage of the imported data behind the period (printed in the footer). */
  source?: ReportSource;
}

export interface ReportSource {
  daysWithData: number;
  daysInPeriod: number;
  firstDay: string | null;
  lastDay: string | null;
  /** Newest Cognos export (report date) among the period's orders. */
  newestSnapshot: string | null;
  /** Last completed import, ISO timestamp. */
  lastImport: string | null;
}

export interface Report {
  kind: ReportKind;
  header: ReportHeader;
  sections: ReportSection[];
}
