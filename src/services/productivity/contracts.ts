/**
 * Source contracts, version 1 (Productivity_Data_Engine_Spec_v1, section 3): exact headers in order, the key each
 * column is stored under and how its text is read. Header aliases are explicit and belong to a contract version; a
 * new Cognos layout means a new version here, never a guess at import time.
 */
export const CONTRACT_VERSION = 1;

export type SourceId = 'oee' | 'events' | 'inspection' | 'rolls' | 'setup';
export const SOURCE_IDS: readonly SourceId[] = ['oee', 'events', 'inspection', 'rolls', 'setup'];

/**
 * How a field is read. id: trimmed text, never a number (keeps 001, roll IDs, quality codes); text: trimmed text;
 * num: decimal number with '.' (blank = missing, never 0); iso: YYYY-MM-DD; ymd: YYYYMMDD; mdy: MM/DD/YYYY;
 * hms: variable-length HHMMSS (left-padded to six digits).
 */
export type FieldKind = 'id' | 'text' | 'num' | 'iso' | 'ymd' | 'mdy' | 'hms';

export interface ColumnSpec {
  header: string;
  key: string;
  kind: FieldKind;
  /** Must be present on every detail row; a blank rejects the file. */
  required?: boolean;
}

export interface SourceContract {
  id: SourceId;
  label: string;
  /** Folder under the Productivity Reports root. */
  folder: string;
  /** manifest.report values accepted for this source. */
  reports: readonly string[];
  columns: readonly ColumnSpec[];
  /** Header text in the file → contract header (v1: Inspection writes " Line" with a leading space). */
  aliases: Readonly<Record<string, string>>;
  /** Date columns checked row by row against the requested period. Empty: no row-level date (scope confirmed by hand). */
  dateKeys: readonly string[];
  plantKey?: string;
  businessUnitKey?: string;
  /** Candidate key tuple, unique in every accepted v1 file; a repeat is flagged, never dropped. */
  candidateKey: readonly string[];
  /** Order/item columns shared with other sources. */
  orderKey: string;
  itemKey: string;
}

const c = (header: string, key: string, kind: FieldKind, required = false): ColumnSpec => ({ header, key, kind, required });

export const PLANT = '12';
export const BUSINESS_UNIT = '001';
export const FLAME_MACHINES = ['SLF01', 'SLF02'] as const;
export const INSPECTION_MACHINES = ['SLI01', 'SLI02', 'SLI03', 'SLI04', 'SLI05', 'SLI06', 'SLI07', 'SLI08'] as const;

export const CONTRACTS: Record<SourceId, SourceContract> = {
  oee: {
    id: 'oee', label: 'OEE', folder: 'oee', reports: ['OEE Report'],
    columns: [
      c('BusUnit', 'bus_unit', 'id'), c('Plant', 'plant', 'id', true), c('Machine', 'machine', 'id', true), c('OrdNum', 'order_num', 'id', true),
      c('Stock Item', 'stock_item', 'id'), c('RunDate', 'run_date', 'iso', true), c('RunHours', 'run_hours', 'num'), c('DownHours', 'down_hours', 'num'),
      c('BreakHours', 'break_hours', 'num'), c('QtyRun', 'qty_run', 'num'), c('StdHours', 'std_hours', 'num'), c('FQRun', 'fq_run', 'num'),
      c('Equipment Availability', 'src_availability', 'num'), c('Performance Efficiency', 'src_performance', 'num'), c('Quality Rate', 'src_quality', 'num'), c('OEE', 'src_oee', 'num'),
    ],
    aliases: {}, dateKeys: ['run_date'], plantKey: 'plant', businessUnitKey: 'bus_unit',
    candidateKey: ['plant', 'machine', 'order_num', 'stock_item', 'run_date'], orderKey: 'order_num', itemKey: 'stock_item',
  },
  events: {
    id: 'events', label: 'Machine events', folder: 'events', reports: ['Machine Run Details'],
    columns: [
      c('Plant', 'plant', 'id', true), c('Name', 'customer', 'text'), c('CC Group', 'cc_group', 'id'), c('StartDate', 'start_date', 'iso', true),
      c('StartTime', 'start_time', 'hms'), c('StopTime', 'stop_time', 'hms'), c('MacNum', 'machine', 'id', true), c('OrderNum', 'order_num', 'id'),
      c('Item', 'item', 'id'), c('ItemDesc', 'item_desc', 'text'), c('ElapsedTime', 'elapsed_hours', 'num'), c('Units', 'units', 'id'),
      c('Status', 'status', 'text'), c('DownTime Reason', 'downtime_reason', 'text'),
    ],
    aliases: {}, dateKeys: ['start_date'], plantKey: 'plant',
    candidateKey: ['plant', 'machine', 'order_num', 'item', 'start_date', 'start_time', 'stop_time', 'status', 'downtime_reason'], orderKey: 'order_num', itemKey: 'item',
  },
  inspection: {
    id: 'inspection', label: 'Inspection', folder: 'inspection', reports: ['Inspection Efficiency Details'],
    columns: [
      c('Plant Location', 'plant_location', 'id'), c('Plant', 'plant', 'id', true), c('Business Unit', 'business_unit', 'id'), c('Machine', 'machine', 'id', true),
      // The export repeats "Run Date": the first is YYYYMMDD, the second MM/DD/YYYY. Mapped by position, parsed apart.
      c('Run Date', 'run_date_key', 'ymd', true), c('Run Date', 'run_date_display', 'mdy', true),
      c('Order Number', 'order_num', 'id', true), c('Line', 'line', 'id'), c('Actual Quantity', 'actual_quantity', 'num'), c('Item', 'item', 'id'),
      c('Speed', 'speed', 'num'), c('Web Moving HRS', 'web_moving_hrs', 'num'), c('Downtime Logged', 'downtime_logged', 'num'), c('Fin Rolls', 'fin_rolls', 'num'),
      c('Finished Roll Downtime HRS', 'finished_roll_downtime_hrs', 'num'), c('AFrame CNT', 'aframe_cnt', 'num'), c('AFrames Loaded Downtime HRS', 'aframes_loaded_downtime_hrs', 'num'),
      c('Defect CNT', 'defect_cnt', 'num'), c('Defects Downtime HRS', 'defects_downtime_hrs', 'num'), c('Scrap CNT', 'scrap_cnt', 'num'), c('Cutouts Downtime HRS', 'cutouts_downtime_hrs', 'num'),
      c('Order Change CNT', 'order_change_cnt', 'num'), c('Order Change Downtime HRS', 'order_change_downtime_hrs', 'num'), c('Break Downtime HRS', 'break_downtime_hrs', 'num'),
      c('Tasks @ Standard HRS', 'tasks_at_standard_hrs', 'num'), c('Logged Downtime HRS', 'logged_downtime_hrs', 'num'), c('Variance HRS', 'variance_hrs', 'num'), c('Staffed HRS', 'staffed_hrs', 'num'),
    ],
    aliases: { ' Line': 'Line' }, dateKeys: ['run_date_key', 'run_date_display'], plantKey: 'plant', businessUnitKey: 'business_unit',
    candidateKey: ['plant', 'machine', 'run_date_key', 'order_num', 'line', 'item'], orderKey: 'order_num', itemKey: 'item',
  },
  rolls: {
    id: 'rolls', label: 'Production rolls', folder: 'rolls', reports: ['Production Details by Machine'],
    columns: [
      c('MfgPlant', 'mfg_plant', 'id', true), c('CostCenterName', 'cost_center', 'text'), c('Machine', 'machine', 'id', true), c('MfgDate', 'mfg_date', 'iso', true),
      c('OrdNum', 'order_num', 'id', true), c('Program', 'program', 'text'), c('SoldTo', 'sold_to', 'text'), c('StockItem', 'stock_item', 'id'), c('Desc', 'description', 'text'),
      c('Type', 'type', 'id'), c('Category', 'category', 'text'), c('RollID', 'roll_id', 'id', true), c('Lot', 'lot', 'id'), c('Bin', 'bin', 'id'),
      c('QualityCode', 'quality_code', 'id'), c('QualityReason', 'quality_reason', 'text'), c('BOL Number', 'bol_number', 'id'), c('Unit Cost', 'unit_cost', 'num'),
      c('GrossQty', 'gross_qty', 'num'), c('NetQty', 'net_qty', 'num'), c('ShipQty', 'ship_qty', 'num'), c('UnitOfMeasure', 'uom', 'id'), c('Conv To Yards', 'conv_to_yards', 'num'),
    ],
    aliases: {}, dateKeys: ['mfg_date'], plantKey: 'mfg_plant',
    candidateKey: ['mfg_plant', 'machine', 'mfg_date', 'order_num', 'roll_id', 'stock_item'], orderKey: 'order_num', itemKey: 'stock_item',
  },
  setup: {
    id: 'setup', label: 'Foam usage / setup', folder: 'setup', reports: ['Foam Usage With With Flame Setup Detail', 'Foam Usage With Flame Setup Detail'],
    columns: [
      c('SoldToName', 'sold_to_name', 'text'), c('OrderNum', 'order_num', 'id'), c('StockItem', 'stock_item', 'id'), c('Description', 'description', 'text'),
      c('SetupDoc', 'setup_doc', 'id'), c('Qty', 'qty', 'num'),
    ],
    aliases: {}, dateKeys: [],
    candidateKey: [], orderKey: 'order_num', itemKey: 'stock_item',
  },
};

/** Normalized setup document for matching only (FS-3617, "IPWI 0263" → IPWI-0263); the raw text is kept as read. */
export function normalizeSetupDoc(raw: string | null): string | null {
  if (raw === null) return null;
  const t = raw.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!t) return null;
  return t.replace(/^([A-Z]+)\s*-?\s*(?=\d)/, '$1-');
}

export const SOURCE_LABEL = (s: SourceId) => CONTRACTS[s].label;
