# Database

SQLite file `workloss.db` in the app data folder (`%APPDATA%\com.workloss.studio\` on Windows).
Connection pragmas: `foreign_keys=ON`, `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`.
Schema source of truth: `src/database/migrations/*.ts`, applied in order and recorded in
`schema_migrations`. Each migration runs inside one transaction together with its version row.

## Entities

| Group | Table | Purpose / key rules |
| --- | --- | --- |
| Config | `performance_targets` | name, `target_rate` (fraction, unrounded), `scope_type` plant/machine/class/program + `scope_id`, `effective_from`/`effective_to`, fiscal year, comments. Status (active / scheduled / archived) is derived from the dates. No two targets of the same scope overlap. Changes are audited in `audit_logs` (`entity_type = 'performance_target'`) |
| Config | `settings` | key → JSON value (appearance `ui.appearance`, theme, currency, date format, fiscal start, `calc.config`, default filters, backup location, report preferences, demo metadata) |
| | `id_counters` | monotonic counters for human IDs (`INV-0001`, `ACT-0001`, `PRJ-001`) so deleted codes are never reused |
| | `priority_levels` | configurable priorities referenced by investigations, actions, projects (`ON UPDATE CASCADE`) |
| | `workloss_targets` | target rate and/or amount per scope (`global`, `machine`, `class`, `program`) and month (`YYYY-MM` or `default`); unique per scope+period |
| Master data | `machines` | code (SLF01…), `process_type` flame/bake/other, display order |
| | `workloss_classes` | Class codes (P, D, L, T, N, R…) |
| | `programs`, `subprograms` | PPS program; subprogram defaults to Flame Setup (mapping is configurable at import) |
| | `defects` | defect catalog with `ranking_rule` include/exclude and category (the catalog's Classification text) |
| | `defect_classification` | category per normalized defect code (`process`, `non_process`, `operational`, `unexplained`, `unclassified`) and its source (`workbook`, `previous_rules`, `settings`); see CALCULATIONS.md, *Defect classification* |
| | `departments`, `owners` | people and areas for ownership |
| Production | `production_orders` | one row per Processing Order; order-level quantities (finished, rejected) |
| | `workloss_records` | one row per order × component (Raw Stock Item); FGC, Net WL, Pre-Lam, Unexplained; original row kept in `raw_data` |
| | `defect_records` | defect quantity and cost per order (Jomar detail); `source_row_hash` unique for duplicate detection |
| | `defect_pending` | Jomar rows whose order is not imported yet (order number and defect code as text); never counted; moved to `defect_records` by the next Cognos or Jomar import once the order exists (journaled in that import) |
| | `defect_snapshot_days` | which Jomar export last replaced each defect date; `is_partial` marks an export's cut first day |
| | `order_links` | consecutive-process links (Flame → Bake); a downstream order has exactly one upstream |
| Improvement | `investigations`, `investigation_orders` | CRUD + linked orders; closing requires a closure date |
| | `actions`, `action_subtasks`, `action_dependencies` | completing an action that requires validation needs an actual result and an effectiveness verdict (DB constraint) |
| | `projects`, `project_investigations`, `milestones`, `savings_entries` | savings unique per project+month+kind; verified rows need a verification date |
| Shared | `comments`, `attachments` | polymorphic (`entity_type`, `entity_id`); triggers delete them with their parent |
| | `audit_logs` | modification history (create/update/status/reopen/import/rollback/backup/restore/demo) |
| | `notification_reads` | read state of internal alerts |
| Import | `data_sources` | saved column mappings and options per source |
| | `import_batches`, `import_errors`, `import_changes` | history, row-level errors, and a change journal used to roll a batch back safely |

## Migrations

| Version | Change |
| --- | --- |
| 1 | Full schema for every module |
| 2 | `import_changes` also journals `delete` (snapshot replacement); default data sources registered (Cognos Workloss detail, Jomar defects, workbook staging sheet, workbook defect catalog) |
| 3 | `performance_targets` (Workloss % target per scope and effective dates; triggers reject overlapping periods of the same scope; plant target 2.70 % from 2026-01-01 created once, with its audit row); `workloss_records.gross_workloss` and `to_be_reworked_qty`, `production_orders.order_status` (Cognos columns of the 28-day summary; NULL when the source does not carry them) |
| 4 | `machines.in_analysis` (UNKNOWN starts at 0); `import_errors.kind` (`error` / `unmatched`, backfilled); `defect_snapshot_days` (which Jomar export last replaced each defect date); indexes on `defect_records(defect_date)`, covering `defect_records(production_order_id, defect_id, cost, quantity)` and `production_orders(production_date)`; report dates of Cognos batches named `MM-DD-YYYY` repaired from the file name (batches, orders and cost rows written with the import-day fallback), defect batches dated from their file name |
| 5 | `machines.listed` (UNKNOWN: hidden from lists, amounts counted again in totals); index on `production_orders(stock_item)`; Bake orders linked to the lamination order of the stock item they consume (`order_links.source = 'stock_item'`) |
| 6 | `defect_pending` (rows waiting for their order; unique `source_row_hash`, indexes on order number, date and batch); `defect_snapshot_days.is_partial`; snapshot marks of days without a stored defect row cleared so a re-import of the same files fills them |
| 7 | Cognos batches named with a one-digit month or day (`Workloss_Full_Detail_9-30-2026.csv`) that were dated with the import day: batch, orders and cost rows re-dated from the file name (same rule as version 4), audited |
| 8 | `actions.effectiveness_date` (day the effectiveness verdict was given; verdicts given before keep it blank). In Validation actions keep their completion date from now on (repository rule, no stored change) |
| 9 | `shift_crew_schedule` (crew per shift and machine with effective dates) and the views `order_shift_context` and `order_personnel` (shift, supervisor and leader of each order) |
| 10 | `defect_classification` (one category per normalized defect code, seeded from the master workbook; earlier exclusions carried over as Non-process); the excluded-defects list removed from the stored calculation rules |
| 11 | Productivity Data Engine, additive only (`prod_*` tables and views; no existing table changes): `prod_snapshots` (one active per source and month by partial unique index), `prod_raw_rows`, facts `prod_fact_oee`, `prod_fact_events`, `prod_fact_inspection`, `prod_fact_rolls`, `prod_setup_rows`, `prod_bridge_order_setup`, `prod_anomalies`, `prod_import_log`, `prod_locks`; active-snapshot views and dimensions. Details in `docs/PRODUCTIVITY.md` |

## Integrity rules enforced by the database

* Foreign keys with explicit `ON DELETE` behaviour on every relation.
* Date columns must look like `YYYY-MM-DD` (`GLOB` checks); months like `YYYY-MM`.
* JSON columns are checked with `json_valid`.
* Status enumerations are `CHECK` constraints; progress is 0–100; savings amounts are non-negative.
* Every data row carries `is_demo`, so demo content can be removed without touching real records.
