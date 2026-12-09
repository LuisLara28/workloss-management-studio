import type { Migration } from '../migrator';

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
const SOURCE = "source TEXT NOT NULL CHECK (source IN ('oee','events','inspection','rolls','setup'))";
/** Every fact row points at its snapshot and at the immutable raw row it was normalized from. */
const PROVENANCE = `snapshot_id INTEGER NOT NULL REFERENCES prod_snapshots(id) ON DELETE CASCADE,
  raw_row_id INTEGER NOT NULL REFERENCES prod_raw_rows(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL`;
/** A fact counts only while its snapshot is the active one of its source and month. */
const active = (table: string, view: string) =>
  `CREATE VIEW ${view} AS SELECT f.*, s.period_key, s.period_start, s.period_end FROM ${table} f JOIN prod_snapshots s ON s.id = f.snapshot_id AND s.status = 'active';`;

/**
 * Version 11: Productivity Data Engine, phase 1 (docs/PRODUCTIVITY.md, Productivity_Data_Engine_Spec_v1).
 * Purely additive: new prod_* tables and views only. No Workloss table, row, formula or setting changes.
 *
 * - prod_snapshots: one row per manifest seen (active, superseded, rejected or held for review), with hash, requested
 *   period, parser and contract version and the validation result. At most one active snapshot per source and month
 *   (partial unique index), so a period can never be counted twice.
 * - prod_raw_rows: every data row exactly as read (field texts in source order), including rows kept out of the facts
 *   (the Foam Usage total row). Immutable; deleted only with a snapshot that never became active.
 * - prod_fact_*: one normalized row per detail row, IDs as text, blanks as NULL (never 0), raw precision as REAL.
 * - prod_setup_rows + prod_bridge_order_setup: setup document lineage; the bridge holds distinct order/item/document
 *   links so filters can use EXISTS without multiplying any metric.
 * - prod_anomalies: row and file flags (never corrections); prod_import_log: what each import did and replaced.
 * - prod_v_* views: the active facts; prod_dim_* views: shared dimensions derived from them.
 */
export const migration011: Migration = {
  version: 11,
  name: 'productivity_engine',
  up: `
CREATE TABLE prod_snapshots (
  id INTEGER PRIMARY KEY,
  ${SOURCE},
  report_name TEXT,
  folder TEXT NOT NULL,
  file_name TEXT,
  sha256 TEXT,
  size_bytes INTEGER,
  period_start TEXT,
  period_end TEXT,
  period_key TEXT CHECK (period_key IS NULL OR period_key GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
  downloaded_at TEXT,
  manifest TEXT CHECK (manifest IS NULL OR json_valid(manifest)),
  scope TEXT CHECK (scope IS NULL OR scope IN ('row_verified','manually_confirmed')),
  status TEXT NOT NULL CHECK (status IN ('active','superseded','rejected','review')),
  status_reason TEXT,
  errors TEXT CHECK (errors IS NULL OR json_valid(errors)),
  header TEXT CHECK (header IS NULL OR json_valid(header)),
  parser_version TEXT NOT NULL,
  contract_version INTEGER NOT NULL,
  physical_rows INTEGER,
  detail_rows INTEGER,
  excluded_rows INTEGER,
  observed_date_min TEXT,
  observed_date_max TEXT,
  imported_at TEXT NOT NULL DEFAULT ${NOW},
  activated_at TEXT,
  superseded_at TEXT,
  superseded_by INTEGER REFERENCES prod_snapshots(id)
);
CREATE UNIQUE INDEX prod_snapshots_one_active ON prod_snapshots(source, period_key) WHERE status = 'active';
CREATE UNIQUE INDEX prod_snapshots_file ON prod_snapshots(source, folder);
CREATE INDEX prod_snapshots_hash ON prod_snapshots(source, sha256, period_start, period_end);

CREATE TABLE prod_raw_rows (
  id INTEGER PRIMARY KEY,
  snapshot_id INTEGER NOT NULL REFERENCES prod_snapshots(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL CHECK (row_number > 0),
  fields TEXT NOT NULL CHECK (json_valid(fields)),
  is_detail INTEGER NOT NULL CHECK (is_detail IN (0,1)),
  exclusion TEXT,
  UNIQUE (snapshot_id, row_number)
);

CREATE TABLE prod_fact_oee (
  id INTEGER PRIMARY KEY,
  ${PROVENANCE},
  bus_unit TEXT, plant TEXT NOT NULL, machine TEXT NOT NULL, order_num TEXT NOT NULL, stock_item TEXT,
  run_date TEXT NOT NULL,
  run_hours REAL, down_hours REAL, break_hours REAL, qty_run REAL, std_hours REAL, fq_run REAL,
  src_availability REAL, src_performance REAL, src_quality REAL, src_oee REAL
);
CREATE INDEX prod_fact_oee_snapshot ON prod_fact_oee(snapshot_id);
CREATE INDEX prod_fact_oee_key ON prod_fact_oee(machine, run_date, order_num);

CREATE TABLE prod_fact_events (
  id INTEGER PRIMARY KEY,
  ${PROVENANCE},
  plant TEXT NOT NULL, customer TEXT, cc_group TEXT, start_date TEXT NOT NULL,
  start_time TEXT, stop_time TEXT, start_hms TEXT, stop_hms TEXT,
  machine TEXT NOT NULL, order_num TEXT, item TEXT, item_desc TEXT,
  elapsed_hours REAL, units TEXT, status TEXT, downtime_reason TEXT,
  crosses_midnight INTEGER NOT NULL DEFAULT 0 CHECK (crosses_midnight IN (0,1))
);
CREATE INDEX prod_fact_events_snapshot ON prod_fact_events(snapshot_id);
CREATE INDEX prod_fact_events_key ON prod_fact_events(machine, start_date, order_num);

CREATE TABLE prod_fact_inspection (
  id INTEGER PRIMARY KEY,
  ${PROVENANCE},
  plant_location TEXT, plant TEXT NOT NULL, business_unit TEXT, machine TEXT NOT NULL,
  run_date TEXT NOT NULL, run_date_key TEXT NOT NULL, run_date_display TEXT NOT NULL,
  order_num TEXT NOT NULL, line TEXT, actual_quantity REAL, item TEXT, speed REAL,
  web_moving_hrs REAL, downtime_logged REAL, fin_rolls REAL, finished_roll_downtime_hrs REAL,
  aframe_cnt REAL, aframes_loaded_downtime_hrs REAL, defect_cnt REAL, defects_downtime_hrs REAL,
  scrap_cnt REAL, cutouts_downtime_hrs REAL, order_change_cnt REAL, order_change_downtime_hrs REAL,
  break_downtime_hrs REAL, tasks_at_standard_hrs REAL, logged_downtime_hrs REAL, variance_hrs REAL, staffed_hrs REAL
);
CREATE INDEX prod_fact_inspection_snapshot ON prod_fact_inspection(snapshot_id);
CREATE INDEX prod_fact_inspection_key ON prod_fact_inspection(machine, run_date, order_num);

CREATE TABLE prod_fact_rolls (
  id INTEGER PRIMARY KEY,
  ${PROVENANCE},
  mfg_plant TEXT NOT NULL, cost_center TEXT, machine TEXT NOT NULL, mfg_date TEXT NOT NULL, order_num TEXT NOT NULL,
  program TEXT, sold_to TEXT, stock_item TEXT, description TEXT, type TEXT, category TEXT,
  roll_id TEXT NOT NULL, lot TEXT, bin TEXT, quality_code TEXT, quality_reason TEXT, bol_number TEXT,
  unit_cost REAL, gross_qty REAL, net_qty REAL, ship_qty REAL, uom TEXT, conv_to_yards REAL
);
CREATE INDEX prod_fact_rolls_snapshot ON prod_fact_rolls(snapshot_id);
CREATE INDEX prod_fact_rolls_key ON prod_fact_rolls(machine, mfg_date, order_num);

CREATE TABLE prod_setup_rows (
  id INTEGER PRIMARY KEY,
  ${PROVENANCE},
  sold_to_name TEXT, order_num TEXT NOT NULL, stock_item TEXT, description TEXT,
  setup_doc TEXT, setup_doc_norm TEXT, qty REAL
);
CREATE INDEX prod_setup_rows_snapshot ON prod_setup_rows(snapshot_id);
CREATE INDEX prod_setup_rows_key ON prod_setup_rows(order_num, stock_item);

CREATE TABLE prod_bridge_order_setup (
  snapshot_id INTEGER NOT NULL REFERENCES prod_snapshots(id) ON DELETE CASCADE,
  order_num TEXT NOT NULL,
  stock_item TEXT NOT NULL,
  setup_doc_norm TEXT NOT NULL,
  PRIMARY KEY (snapshot_id, order_num, stock_item, setup_doc_norm)
);

CREATE TABLE prod_anomalies (
  id INTEGER PRIMARY KEY,
  snapshot_id INTEGER NOT NULL REFERENCES prod_snapshots(id) ON DELETE CASCADE,
  ${SOURCE},
  code TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info','warning','critical')),
  raw_row_id INTEGER REFERENCES prod_raw_rows(id) ON DELETE CASCADE,
  row_number INTEGER,
  machine TEXT, order_num TEXT, item TEXT, date TEXT,
  value REAL,
  message TEXT NOT NULL
);
CREATE INDEX prod_anomalies_snapshot ON prod_anomalies(snapshot_id, code);

CREATE TABLE prod_import_log (
  id INTEGER PRIMARY KEY,
  run_id TEXT NOT NULL,
  ${SOURCE},
  folder TEXT,
  snapshot_id INTEGER REFERENCES prod_snapshots(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('activated','replaced','unchanged','superseded','rejected','review','failed','skipped')),
  message TEXT NOT NULL,
  details TEXT CHECK (details IS NULL OR json_valid(details)),
  at TEXT NOT NULL DEFAULT ${NOW}
);
CREATE INDEX prod_import_log_run ON prod_import_log(run_id);

CREATE TABLE prod_locks (
  source TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  locked_at TEXT NOT NULL DEFAULT ${NOW}
);

${active('prod_fact_oee', 'prod_v_oee')}
${active('prod_fact_events', 'prod_v_events')}
${active('prod_fact_inspection', 'prod_v_inspection')}
${active('prod_fact_rolls', 'prod_v_rolls')}
${active('prod_setup_rows', 'prod_v_setup')}
CREATE VIEW prod_v_bridge_order_setup AS
  SELECT b.*, s.period_key FROM prod_bridge_order_setup b JOIN prod_snapshots s ON s.id = b.snapshot_id AND s.status = 'active';

CREATE VIEW prod_dim_machine AS
  SELECT machine, source, COUNT(*) AS rows FROM (
    SELECT machine, 'oee' AS source FROM prod_v_oee
    UNION ALL SELECT machine, 'events' FROM prod_v_events
    UNION ALL SELECT machine, 'inspection' FROM prod_v_inspection
    UNION ALL SELECT machine, 'rolls' FROM prod_v_rolls)
  GROUP BY machine, source;
CREATE VIEW prod_dim_date AS
  SELECT date, source, COUNT(*) AS rows FROM (
    SELECT run_date AS date, 'oee' AS source FROM prod_v_oee
    UNION ALL SELECT start_date, 'events' FROM prod_v_events
    UNION ALL SELECT run_date, 'inspection' FROM prod_v_inspection
    UNION ALL SELECT mfg_date, 'rolls' FROM prod_v_rolls)
  GROUP BY date, source;
CREATE VIEW prod_dim_order_item AS
  SELECT period_key, plant, order_num, stock_item, source FROM (
    SELECT period_key, plant, order_num, stock_item, 'oee' AS source FROM prod_v_oee
    UNION SELECT period_key, plant, order_num, item, 'events' FROM prod_v_events
    UNION SELECT period_key, plant, order_num, item, 'inspection' FROM prod_v_inspection
    UNION SELECT period_key, mfg_plant, order_num, stock_item, 'rolls' FROM prod_v_rolls
    UNION SELECT period_key, NULL, order_num, stock_item, 'setup' FROM prod_v_setup);
CREATE VIEW prod_dim_program AS
  SELECT order_num, stock_item, COUNT(DISTINCT program) AS programs,
    CASE WHEN COUNT(DISTINCT program) = 1 THEN MIN(program) END AS program,
    CASE WHEN COUNT(DISTINCT program) > 1 THEN 'conflict' WHEN COUNT(DISTINCT program) = 0 THEN 'missing' ELSE 'single' END AS mapping
  FROM prod_v_rolls GROUP BY order_num, stock_item;
CREATE VIEW prod_dim_setup_document AS
  SELECT setup_doc_norm, COUNT(DISTINCT order_num || char(31) || stock_item) AS order_items, COUNT(DISTINCT period_key) AS periods
  FROM prod_v_bridge_order_setup GROUP BY setup_doc_norm;
`,
};
