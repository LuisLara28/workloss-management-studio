# Productivity Data Engine — phase 1, Flame Productivity and Downtime (phase 2)

Phase 1 of Manufacturing Performance Studio: a reliable data foundation for the five Cognos productivity reports of
Shawmut Silao (plant 12). It imports, validates and versions the exports, keeps every row traceable to its file, and
calculates **preliminary** KPIs on demand. It does not touch Workloss data, settings, calculations or reports.

Specification and acceptance baseline: `Productivity_Data_Engine_Spec_v1.md` (2026-12-08).

## Where it lives

| Layer | Files |
| --- | --- |
| Migration | `src/database/migrations/011_productivity_engine.ts` (additive: new `prod_*` tables and views only) |
| File access | `src/services/productivity/files.ts` (discovery, SHA-256, desktop and browser readers); `src-tauri/src/productivity.rs` (read-only Rust commands) |
| Parsing and contracts | `tsv.ts` (UTF-16 LE, tab-delimited, quote-aware), `contracts.ts` (exact headers, keys, aliases, scope constants) |
| Validation | `validate.ts` (manifest, header, values, dates, plant, counts, anomalies, scope) |
| Snapshots | `importer.ts` (lifecycle, locks, transactions) and `src/repositories/productivity.repo.ts` (storage, drill-through) |
| KPIs | `src/repositories/productivity-kpi.repo.ts` (aggregates per fact) and `src/services/productivity/kpi.ts` (formulas) |
| UI | `src/pages/ProductivityPage.tsx`, `src/features/productivity/*`, Settings › Productivity sources (`src/features/settings/ProductivitySourceSettings.tsx`) |
| Tests | `tests/productivity-engine.test.ts` (synthetic failure cases), `tests/productivity-acceptance.test.ts` (real folder, section 6 fixtures), Rust unit tests in `productivity.rs` |

## Folder and discovery

Settings › Productivity sources stores the folder (`productivity.sourceRoot`). The desktop app reads it through two
commands, both read-only and confined to that folder:

- `productivity_list(root)`: names and sizes of files under the root; symbolic links skipped, at most 6 levels and
  20,000 files.
- `productivity_read(root, path)`: one `manifest.json` or `.csv`, only inside `oee`, `events`, `inspection`, `rolls`
  or `setup`; relative paths with plain segments only; the canonical path must stay inside the canonical root; at
  most 256 MB. Bytes are returned raw (no JSON encoding).

The browser preview reads a folder picked with the file input; nothing is uploaded. Discovery keeps `manifest.json`
files in the five source folders and reports everything else as ignored with a reason (Diagnostics, Quarantine,
`rejection.json`, temporary files, files without a manifest, unsafe paths).

## Validation (per manifest, in order)

1. Manifest JSON and schema; report name of the source; `validation = structural_only`.
2. Safe data file name; requested period valid and equal to the period folder.
3. File present; SHA-256 equal to the manifest.
4. UTF-16 LE with BOM; tab-delimited parse with quotes; exact header in order (explicit, versioned aliases:
   Inspection `" Line"`; the duplicated Inspection `Run Date` is mapped by position to `run_date_key` and
   `run_date_display`; any other duplicate header rejects the file).
5. Fixed field count; every value read by its declared kind (IDs and codes stay text, leading zeros kept, blank is
   missing, never 0; numbers keep raw precision; times left-padded to HHMMSS).
6. Required fields; plant 12 and business unit 001 where the source has them; every detail date inside the requested
   period (Inspection: both Run Date columns, which must agree).
7. Manifest `records_with_order` equal to the detail rows.
8. Scope: a full calendar month becomes active; any other range is held for review. Setup has no row-level date or
   plant, so it is tagged **manually confirmed** and needs `manual_filter_confirmation: true` (otherwise it is held for
   review and can be confirmed in the app).

A file failing 1–7 is **rejected**: it is recorded with its reasons (and the file lines concerned) but no rows. Nothing
is trimmed into apparent validity.

Anomalies (findings) never remove or correct a row: repeated candidate keys, missing OEE components, non-positive
RunHours, ratios above 100 %, source ratios that differ from their components, events without duration, negative or
over 24 h, unknown status, downtime without reason, inspection identities that do not add up, missing quantity, rolls
without conversion or in another unit, repeated roll IDs, setup rows without document or with negative quantity, and
days without rows in the period (coverage warning, not proof of no production).

## Snapshot lifecycle

One import of one manifest is one database transaction: snapshot, raw rows, facts, anomalies, activation and log
commit together or not at all.

| Case | Outcome |
| --- | --- |
| Folder already imported, or same hash and period | `unchanged` (no-op) |
| Valid full month, no active snapshot | `activated` |
| Valid full month, newer download than the active one | `replaced`: the old one becomes `superseded`, the log keeps row counts and every numeric total before and after |
| Valid full month, older download than the active one | `superseded` (kept for audit, never active) |
| Arbitrary or overlapping range; setup without confirmed scope | `review` |
| Failed check | `rejected` |
| Error during the transaction | `failed`: rolled back, previous active data intact |
| Lock held by another import of the source | `skipped` |

A partial unique index guarantees one active snapshot per source and month. Imports are serialized per source with a
lock that expires after 15 minutes. Quarantine is never read, so there is no fallback to quarantined data.

## Storage (migration 011)

- `prod_snapshots`: file identity (folder, file, SHA-256, size), requested period and `period_key`, download, import,
  activation and supersession times, scope (`row_verified` / `manually_confirmed`), status and reason, errors,
  header, manifest, parser and contract versions, row counts, observed date range.
- `prod_raw_rows`: every parsed row as read (JSON array of the original field texts), with whether it is a fact and
  why not (the setup total row).
- Facts, one per source, each with `snapshot_id`, `raw_row_id` and `row_number`: `prod_fact_oee`,
  `prod_fact_events` (raw times, HHMMSS, midnight crossing flag), `prod_fact_inspection` (both date formats and the
  canonical date), `prod_fact_rolls`, `prod_setup_rows` (raw and normalized document) and
  `prod_bridge_order_setup` (distinct order / item / document links).
- `prod_anomalies`, `prod_import_log`, `prod_locks`.
- Views over active snapshots only: `prod_v_oee`, `prod_v_events`, `prod_v_inspection`, `prod_v_rolls`,
  `prod_v_setup`, `prod_v_bridge_order_setup`; dimensions `prod_dim_machine`, `prod_dim_date`, `prod_dim_order_item`,
  `prod_dim_program` (single / conflict / missing, from roll records; never fuzzy), `prod_dim_setup_document`.

Facts are never joined to each other at row grain. Each is aggregated on its own; setup-document and program filters
use `EXISTS` on distinct keys, so totals are never multiplied.

## KPIs (all preliminary)

Calculated from the active facts every time they are shown; nothing is stored or hardcoded. Ratios are fractions,
ratios of sums (never averages), never clipped at 100 %, and `null` with a reason when a denominator is missing or not
above 0.

- **Flame OEE (SLF01, SLF02):** A = R / (R + D − B), P = S / R, Q = F / QtyRun, OEE = A × P × Q from sums of
  non-blank values; blank counts and rows above 100 % reported.
- **Machine events:** hours by machine, status and reason; total downtime, End Of Shift, Break, downtime without End
  Of Shift, unknown reason, events over 24 h, events without duration.
- **Reconciliation:** OEE RunHours against Running events by machine / order / date (events on their start date),
  tolerance 0.01 h, a key missing on one side counts as 0; monthly DownHours against DownTime without End Of Shift
  and BreakHours against Break. Differences are listed, never resolved.
- **Inspection (SLI01–SLI08):** staffed, web moving, tasks at standard, logged downtime, signed variance, quantity and
  missing quantity; standard-time ratio = (web + tasks) / staffed (includes breaks; candidate only).
- **Rolls:** inspection machines by unit of measure (YD and MT never added); flame roll rows counted apart.
- **Coverage:** OEE order / item keys found in each other source of the same month (order / item only).

## Screens

**Productivity Data** (System group): Sources (5 sources × month matrix with trust level, record counts and
warnings; files needing attention; import log), Snapshots (every file with status, reason, manifest, header, rows
kept out of the facts, change log; a held setup snapshot can be confirmed and activated), Data quality (findings by
source, month and code, row by row, down to the original row with file, row number and hash), Reconciliation (with the
rows of both files behind each difference) and Preliminary KPIs.

Trust levels: **Verified** (active, every row checked), **Manually confirmed** (active, rows checked, Cognos filter
scope confirmed by a person), **Needs review**, **Rejected**, **Superseded**. Only the first two ever count.

## Tests

```
npx vitest run tests/productivity-engine.test.ts
WMS_PRODUCTIVITY_ROOT="<path>/Productivity Reports" npx vitest run tests/productivity-acceptance.test.ts
npm run test:rust
```

Real plant files are never stored in the repository; the acceptance suite reads them only from
`WMS_PRODUCTIVITY_ROOT` and is skipped without it.

Desktop write path: the desktop app runs each statement of a transaction through rusqlite's `execute`, which refuses a
statement that returns rows (1.3.0 failed there). The test adapter now applies the same rule to every test. For a full
check against the desktop database code:

```
WMS_PRODUCTIVITY_ROOT="<path>" WMS_REPLAY_DIR=/tmp/replay npx vitest run tests/productivity-desktop-dump.test.ts
WMS_REPLAY=/tmp/replay cargo test --manifest-path src-tauri/Cargo.toml replay_dump -- --ignored
```

The second command replays every database call of the import through `src-tauri/src/db.rs` and expects 15 active
snapshots and 80,091 records; the written data was compared table by table with the Node run (identical).

## Flame Productivity (1.4.0)

Page **Flame Productivity** (Monitor). SLF01 and SLF02 from the active OEE and Machine Run Details snapshots; period
(all imported months or one month) and machine are kept in the URL.

Decisions of 2026-12-08 (plant):
- End Of Shift and Break are **planned stops**, not losses: Availability = RunHours / (RunHours + DownHours −
  BreakHours), the Cognos formula (DownHours never contains End Of Shift).
- Flame quantities (QtyRun, FQRun) are **yards**.
- The Flame OEE definition is **approved**. Approvals are a setting (`productivity.kpiApprovals`, seeded with this
  one) shown and editable in Settings › Productivity sources › KPI definitions; every change is audited. The other
  productivity KPIs stay Preliminary until approved there.

Sections (`src/features/flame`, `src/services/productivity/flame.ts`, `src/repositories/productivity-flame.repo.ts`):
- **KPI tiles**: OEE, availability, performance, quality, with the change against the previous imported month.
- **Trend** by day, week (Monday–Sunday) or month, per machine and for both together (ratios of summed components).
- **Where the planned time went**: planned → unplanned downtime → run → speed loss → standard → quality loss →
  productive hours (productive / planned = OEE); the same in yards, with time losses as equivalent yards at the standard
  rate of the selection (QtyRun / StdHours) and quality loss as actual yards. Unplanned downtime by reason comes from
  the event log (every DownTime reason except End Of Shift and Break); its total agrees with DownHours − BreakHours.
- **Programs and orders**: one row per machine, order and item, sorted by lost hours (planned − productive). Program =
  the Workloss program of the order when the order number exists in Workloss (not demo), otherwise the single program
  of its roll records; conflicts stay without program. Each order opens its days, downtime by reason, the OEE rows as
  in the file and, when it exists, the Workloss order.
- **By shift / supervisor / leader (preliminary)**: event time from the event log, each event in the shift where it
  started; Day 07:00–19:00 on the plant clock (the Workloss rule). Standard hours and yards of each OEE row are shared out
  by that order's running time per shift that day; rows without a running event are kept apart so totals add up.
  Supervisors and leaders come from the Workloss shift crew schedule.

**Event clock.** The event times follow US daylight saving time: End Of Shift starts at about 08:50 / 20:50 until
October 31, 2026 and 07:50 / 19:50 from November 3 (US Central time; one hour ahead of León during US daylight saving
time). Shifts are assigned after converting to the plant clock; the setting is in Settings › Productivity sources and
can be switched to plant local time if the business says otherwise. Dates (RunDate, StartDate) are used as exported.

## Downtime (1.5.0)

Page **Downtime** (Monitor). Every machine of the machine event log (16 machines in four CC Groups: CUT, FLM, FRM,
INS); period, CC Group and machine are kept in the URL. Same rule as Flame OEE: End Of Shift and Break are planned
stops; every other DownTime reason, and DownTime without a reason, is unplanned downtime. Hours are ElapsedTime on the
event start date; nothing is split, capped or dropped.

Sections (`src/features/downtime`, `src/services/productivity/downtime.ts`, `src/repositories/productivity-downtime.repo.ts`):
- **Tiles**: unplanned downtime (hours, events, hours per event), planned stops, running, and event-log availability =
  running ÷ (running + unplanned downtime).
- **Pareto** of unplanned downtime by reason with share and cumulative share; planned stops listed apart. A reason opens
  its events (longest first), the orders with the most hours, and each event's source row.
- **Trend** of unplanned downtime by day, week or month, for all reasons or one.
- **By machine**, **machine × reason** (eight largest reasons; a cell opens its events) and **by shift** (preliminary:
  each event in the shift where it started, on the plant clock).
- **Check before using**: events longer than 24 h, downtime without a reason, events without a duration, each with its
  events and source rows. They stay in every figure as exported.

The figures reconcile with each other and with Flame Productivity (tests/downtime.test.ts): machines, Pareto, trend,
matrix and shifts add up to the same unplanned hours, and SLF01 + SLF02 equal the unplanned downtime of the flame
cascade.

## Programs and OEE pillars (1.7.0)

**Program link** (`src/repositories/program-link.ts`), shared by Downtime and Flame Productivity. The program of an
event or OEE row is looked up, in this order, from: the Workloss production order with the same number (not demo,
program not UNASSIGNED); the roll records of the order, when they name one program; the stock item, when every Workloss
order of that item has one program; the stock item, when every roll record of that item names one program. An order or
item pointing to more than one program stays unlinked; nothing is guessed and nothing is stored (the link follows the
data each time it is read). Each link shows its source.

- **Downtime › Unplanned downtime by program**: hours, share, events, distinct orders, event-log availability, largest
  reasons and machines per program; events without a program are one row at the end. A program opens its events and
  its orders with the most hours. The coverage line says how many unplanned hours found a program and by which source.
  On the real folder (September to November 2026): 99.6 % of SLF01/SLF02 unplanned hours link through the roll records;
  over all machines 74.6 %, the rest mostly SLB01, SLCNC and SUPER, which have no roll records.
- Event lists and the orders of a reason show the program of each event.
- **Flame Productivity › Programs** uses the same link (adds the stock-item fallback).

**OEE and its pillars by day** (Flame Productivity): OEE, Availability, Performance and Quality per day, week or month
for the selected machines, each a ratio of that bucket's summed components; or the planned hours of each bucket split
into productive time and the hours lost to each pillar (they add up to the planned hours, as in the loss cascade).

Tests: tests/program-link.test.ts (every source, priority, never-guess cases, reconciliation of program totals, event
lists and coverage with the downtime totals) and the real-folder checks in tests/downtime.test.ts.

## Downtime classification (Phase 2a, migration 015)

Settings › **Downtime classification**. Two tables (`src/database/migrations/015_downtime_classification.ts`):

- `downtime_reasons`: standardized reasons with code, name, description, category, subcategory, **planned** (planned
  or unplanned), **OEE treatment** (availability loss, performance loss, or excluded from Planned Production Time),
  Six Big Losses category, responsible department, default owner, applicable machines and processes, effective and end
  dates, color, icon and active status. Planned and the OEE treatment are independent: a planned changeover is still an
  availability loss by default. Seeded with the editable examples of the specification.
- `downtime_reason_mappings`: imported DownTime descriptions (upper-cased and trimmed; blank = no reason given) mapped
  to a standardized reason, for every machine or one, for every date or from a date. Several descriptions can share a
  reason. Rows are never edited: a retroactive change supersedes the rows it replaces (`superseded_at`), a
  prospective one ends them the day before; every change writes `audit_logs`.

Resolution (`src/repositories/downtime-class-sql.ts`): the event's own machine first, then every machine, on the event
start date, latest start first. Seeds map End Of Shift → No production scheduled and Break → Breaks (planned,
excluded): the plant decision of 2026-12-08, so every figure is unchanged after the migration. A description nobody has
classified is **never assumed planned**: it counts as unplanned availability loss (the same decision), is listed in the
Unclassified queue and is reported on the Downtime page until someone classifies it.

The screen lists every imported description with its records, minutes, standardized reason, planned, OEE treatment,
department and status (classified, unclassified, partly); bulk classification with an impact preview (events that move
from one reason to another, with minutes) before applying; history per description.

Downtime page: planned and unplanned, the tiles, Pareto (by imported description or by standardized reason), trend,
machines, shifts, programs and event lists follow the classification. Event-log availability = (running +
performance-loss stops) ÷ (running + performance-loss stops + availability-loss stops). Flame OEE keeps the approved
Cognos definition (RunHours, DownHours and BreakHours of the OEE export).

## Production time model (Phase 2b)

Downtime › **Where the time went** (`src/services/productivity/time-model.ts`, `src/features/downtime/TimeModelCard.tsx`).
For the selected months and machines: calendar time → not recorded → scheduled → excluded nonproduction time →
Planned Production Time → availability losses → operating time → performance losses → quality losses → fully
productive time; waterfall, proportional bar per machine, hours per day, checks and the formula of every metric.

- Times come from the machine event log. An event with start time and duration is an interval: overlapping stretches
  of a machine count once (for the event that started first); stretches after the last selected day are left out; an
  event crossing midnight is split between its days. Events without a time or a duration keep their exported duration.
  The card reconciles exported time = counted + overlaps + after the last day.
- Scheduled time is the time the event log covers (no shift calendar exists in the sources; reported as a note).
- DownTime counts by its classification: excluded, availability loss or performance loss (stops inside operating time).
- Performance (StdHours ÷ RunHours) and quality (FQRun ÷ QtyRun) come from the OEE export, for SLF01 and SLF02 only;
  other machines show Not available, nothing is estimated. Performance above 100 % is shown as it is, with a check.
- Checks: no shift calendar, overlapping events, events past the last day, events over 24 h, negative operating time,
  unclassified downtime, machines without production information, performance above 100 %, events without time.

On the October 2026 files the event-log availability of SLF01 and SLF02 equals the approved Flame OEE availability
within 0.01 percentage points (tests/time-model.test.ts, real folder). Over September–November SLF02 has 137.8 h of
overlapping events, counted once by the model.

## OEE calculation settings (Phase 2c, migration 016)

Settings › **OEE calculation** (`src/services/productivity/oee-settings.ts`, `src/repositories/oee-settings.repo.ts`).
Targets (OEE, availability, performance, quality), the display of performance above 100 % and the decimals of OEE
percentages, by level with effective dates. Each value comes from the most specific level that sets it on the date:
machine + program → program + class → stock item → program → machine → process (CC Group) → global → built-in
default; blank inherits. A change applies from a date: the row in force the day before ends there and rows starting
later are superseded, so the settings of any past date can be read back; every change is audited. Rows of one scope
never overlap (trigger). A "Which settings apply" panel shows every value and the level it comes from.

Used by Flame Productivity (tiles: target and gap; the machine, or the FLM process for both machines) and the time
model card (OEE target). Performance above 100 % is never capped: it is shown and flagged, or, if a level says so,
shown as Not available with the reason (OEE is then Not available too). OEE stays A × P × Q of summed components.
Not configurable yet: the Planned Production Time definition of Flame OEE (approved Cognos formula; the event-log view
is the time model), production standards and ideal rates (StdHours of the OEE export), rework and units of production.
A department level is not offered: machines are not linked to departments in the sources.

## Open business decisions (specification section 8)

Decided 2026-12-08: End Of Shift and Break are planned stops; flame quantities are yards; Flame OEE approved.
Still open: calendar policy beyond planned stops; inspection efficiency
definition, denominator and speed unit; quality code mapping; MT conversion direction and cost units; FS / IPWI
document versioning and Qty semantics; changeover event boundaries; shift assignment and cross-midnight handling.
Until they are resolved every KPI stays labelled preliminary and no savings or loss allocation is derived from them.

## Known limitations of phase 1

- Only full calendar months can be active; other ranges stay in review (by design for v1).
- Events are attributed to their start date; durations are not split across days or months; midnight crossings are
  flagged in the fact table, not split.
- Rejected files keep their reasons and line numbers, not their rows.
- Superseded snapshots are kept indefinitely (no purge screen yet).
- Programs are linked by order number and stock item (1.7.0); orders of machines without roll records (SLB01, SLCNC,
  SUPER) link only when Workloss has the same order number or item.
