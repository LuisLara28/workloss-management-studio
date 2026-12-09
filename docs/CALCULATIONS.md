# Calculation engine

All formulas live in `src/services/calc/engine.ts`. Parameters are stored in the `settings` table under
`calc.config`, validated by `src/validators/calc-config.schema.ts`, edited in Settings > Calculation rules
(restore defaults available, every change audited) and shown in the app next to the KPIs they affect.
Configurations saved by an older version keep working: missing keys take their default (`parseCalcConfig`). Defaults reproduce the rules found in the source workbook
(`Workloss_Analysis - MASTER.xlsm`, sheets `DAX_Export` and Power Query `Program_PO_Workloss`,
`Defect_Cost_Summary_Auto`, `Jomar_Defect_Files`). Nothing here is presented as a final business rule:
every item marked **configurable** can be changed without touching code.

| Measure | Default definition | Source in workbook | Configurable |
| --- | --- | --- | --- |
| Net Workloss | `SUM(Net Workloss $)` | `Net Workloss Measure` | no |
| Adjusted Pre-Lam | `Pre-Lam Alloc $ − Net Workloss $` when Pre-Lam ≠ 0, else 0 (row level) | PQ `Program_PO_Workloss` step *Added Adjusted Pre-Lam* | yes (`preLamAdjustment`) |
| Workloss base | `FGC − Adjusted Pre-Lam` | `WL % Selected Period` | yes (`rateBase`: base or FGC only) |
| Workloss Rate | `Net Workloss / base`; blank when `|round(base,2)| < 0.01` | `WL % Selected Period` | yes (`minRateBase`) |
| Unexplained % | `Unexplained Cost / base` | `Unexplained % Selected Period` | follows `rateBase` |
| Eligible program | at least 10 runs in the window | `Eligible Program Net WL` | yes (`eligibility.minRuns`) |
| Recurrence % | orders with positive WL / orders | `Trend WL Recurrence %` | no |
| Largest PO share (concentration) | max positive single-order WL / total positive WL | `Trend WL Concentration %` | no |
| Pattern | *recurrent* when recurrence ≥ 50 %; *isolated high impact* when concentration ≥ 50 % and recurrence < 50 %; needs ≥ 3 orders | new (workbook only shows the two ratios) | yes (`recurrence.*`) |
| Defect categories (1.2.0) | every defect is Process-related, Non-process, Operational losses, Unexplained or Unclassified; rankings, trends and defect charts count the categories of `rankingCategories` (Process-related by default), each defect view has a category filter; the official Workloss always counts every defect | sheet `Defect Catalog` (exclusion table) + update request of 2026-12-02 | yes (Settings > Defect classification, `rankingCategories`) |
| Unexplained as a defect | Unexplained Cost shown as a virtual `UNEXPLAINED` defect, computed at query time (never stored), when the Unexplained category is counted | PQ part 2 *UNEXPLAINED DESDE WORKLOSS* | category filter |
| Critical program | Net WL ≥ $1,000 and rate above the active target in the window | new | yes (`criticalProgram.*`) |
| Month-to-date | first day of the month of the window's end date → window end | new | no |
| Target achievement | rate ≤ target in effect (unrounded); see *Performance targets* below. The monthly $ budget is separate (`workloss_targets.target_amount`) | official plant target ≤ 2.70 % | Settings > Performance Targets |
| Bake attribution | off by default; when on, loss of a downstream (Bake) order is grouped under its upstream flame machine | Program Investigation handover note | yes (`attributeConsecutiveToUpstream`) |

## Import rules (Data Management)

| Rule | Default | Source | Configurable |
| --- | --- | --- | --- |
| Snapshot per order | A newer report date replaces all component rows of an order; an older snapshot is ignored. Inside one file with several report dates (the workbook `_Staging_Workloss` sheet has 1,030 such orders), only the latest snapshot of each order is kept. | `Workloss_LatestSnapshot` intent; DAX audit "Duplication Factor" | yes (`keepAllSnapshots`) |
| Quantities | Finished Qty and Shawmut Explained Defect Qty are order-level (taken once per order) | PQ `UniqueQuantity` fix | no |
| Same order + component repeated with different values | amounts added together, reported as a warning | Program_PO_Workloss sums all rows | no |
| Exact duplicate rows | skipped | new | no |
| Blank program / machine | `UNASSIGNED` / `UNKNOWN`. Since 1.0.1 the UNKNOWN machine is not counted (orders without a machine, usually not produced yet): its orders stay stored but leave every figure, list and report | the user (2026-12-02) | yes (Master data, *Workloss: Counted* per machine) |
| Jomar defect code 3 | not imported | PQ `Jomar_Defect_Files` | yes (per data source) |
| Jomar exports are snapshots per defect day | An export covers ~29 days and keeps changing columns of existing rows. For every day it covers, rows it no longer has are removed and new rows added; unchanged rows stay (identity: hash of the source row + occurrence). Days already replaced by a newer export are kept (`defect_snapshot_days`). The export's first day is cut by the export time: it is stored only when nothing better exists, marked partial (`is_partial`), and any export that covers that day in full replaces it, whatever their dates; a cut day never replaces a full one (1.0.4). | measured on two real exports (1.0.1) | no |
| Defect rows of orders not imported yet | Kept in `defect_pending`, counted in no figure, moved to `defect_records` by every Cognos or Jomar import once the order exists; the move is journaled in that import (rollback puts them back). 1.0.3 and earlier skipped them | the user's rebuild (Jomar imported before Cognos), 1.0.4 | no |
| Import all | Cognos files first (oldest first), then the catalog, then Jomar exports newest first | new | no |
| Report date | `ReportDate` column, else the date in the file name (`YYYY-MM-DD`, or Cognos `MM-DD-YYYY`, month and day with one or two digits; day first only when the first number is above 12), else today (with a warning) | PQ file-name parsing | fallback date |

Verified against the real `Workloss_Analysis - MASTER.xlsm`: 14,354 staging rows → 4,556 orders, 0 errors, FGC and
Net Workloss equal to the sheet once the latest-snapshot rule is applied (Net WL $621,307.96; summing every row of the
sheet gives $626,245.47 because 2,691 rows are older snapshots of orders that appear again). Run it with
`WMS_REAL_WORKBOOK=<path> npm test`.

## Defects view, chart scales (1.0.4)

- **Defect figures** (Analytics > Defects, reports, drill-downs) use the same rows and categories as the defect Pareto:
  `defect_records` linked to the orders of the filter, only the counted defect categories, dates are the production dates
  of the orders. Grouped by program, machine (listed machines), class (*Unclassified* when the order has none), day or
  calendar week (Monday). Each group also shows its Net Workloss, rate, Unexplained Cost and Unexplained % from the
  same filter (formulas above). Totals are equal in every grouping (tested).
- **Defect trend**: the 5 largest defects of the selection (or of the program, machine or class picked) per production
  day for periods up to 35 days; beyond, per 7-day period counted back from the last day of data, so the latest point
  is a full week. Only days or periods with production are points; *Other defects* holds the rest.
- **Class of a program**: the Workloss class of its orders in the filter, most frequent first (`programClassMap`).
- **Colors against the target** (heatmaps, performance calendar; `components/charts/scales.ts`): blue at or below the
  target in effect, red above; bins at 50, 75, 100, 125 and 150 % of the target, display only (no figure uses them).
  Negative rates are gray, as they are not evaluated. *Net Workloss* mode: red by share of the largest loss in view
  (thirds), blue for a gain.
- **Axes**: every line chart gets a domain that contains all its values; the Workloss Performance chart's two axes
  share the zero line and gridlines; the part below zero takes at most half the height above it unless a bar needs more,
  and a rate below that edge is drawn on it with a ▼ mark and its value (1.0.6). Rate lines join production days; a day without production is never drawn as 0.

## Data lag and machines counted

- **Data lag** (`calc.config.dataLagDays`, default 2, Settings > Calculation rules): the export of day D is complete
  about two days later. Production after today − lag is still arriving: it is not counted anywhere (`WorklossFilter.through`),
  the latest production date shown is the latest *complete* day, and later days show as "pending refresh".
- **Machines counted** (`machines.in_analysis`, `machines.listed`): *Not counted* leaves a machine's orders out of every
  figure (shared order filter `orderWhere`). *Counted, hidden in lists* keeps the amounts in totals but leaves the orders
  out of order lists, order counts and machine breakdowns: UNKNOWN (orders without a machine) by default, because
  Cognos includes those rows and the 28-day summary must keep matching it. SLF01, SLF02 (main laminators), SLT01
  (secondary laminator), SLCNC (fabric cutting) and SLO01 (bake) are counted: they contribute to Workloss, with a small
  impact (the user, 2026-12-02).
- **Bake → laminate links** (`order_links`, source `stock_item`): a Bake order is linked to the latest order that made
  the stock item it consumes (its raw stock item), on or before the Bake run, on a listed machine that is not a Bake.
  Created on every Cognos import and, for stored data, by migration 5. With *Bake loss under its flame machine*
  (`attributeConsecutiveToUpstream`) the Bake order's loss and defects are grouped under the laminator.

## 28-Day Workloss Summary (Daily Performance Table)

Validated against the Cognos report of Sep 8 – Oct 5, 2026 (picture in the workbook sheet `Meeting_Report`) and the
workbook's `_Staging_Workloss` data. On Sep 9, 2026 the imported data reproduces the report to the dollar: Finished
$221,202, Net WL $10,455, PreLam $30,570, Unexplained $4,317, AllocCost $231,656, Net Work Cost 5.5 %, Unexplained
2.3 %; the 22 production dates are the same as the report's rows. (`tests/real-workbook.test.ts`, optional.)

| Column | Rule | Status |
| --- | --- | --- |
| RunDate | production date; days without production are kept and marked (the report omits them) | validated |
| AllocCost | Finished $ + Net Workloss $ (identity holds on all 22 rows and the Summary of the report) | validated |
| Finished $ | Σ Finished Goods Cost | validated |
| Gross Workloss $ | Σ Cognos `Gross Worklss $`; empty (not 0) when the file has no such column | direct column |
| Net Workloss $ | Σ Net Workloss $ | validated |
| PreLam $ | Σ adjusted Pre-Lam (row level: Pre-Lam − Net WL when Pre-Lam ≠ 0) — equals the report, so the existing default is confirmed | validated |
| Net Work Cost % | Net Workloss ÷ (Finished − PreLam); Summary = ratio of the sums (report: 2.9 % = $117,065 ÷ $4,036,572), never an average of days | validated |
| Unexplained $ / % | Σ Unexplained Cost; % = Unexplained ÷ (Finished − PreLam); Summary from sums | validated |
| MTD Avg | month-to-date ratio of sums from the 1st of the row's month through the row; Summary = MTD at the end date | **pending validation**: the report shows 2.9 % on every row (September and October), equal to the 28-day ratio, which contradicts a monthly figure |
| Closed % | not computed. The Summary (66.5 %) is not the cost-weighted average of the daily values (71.3 %), so the formula can not be derived; `Order Status` is now imported to compute it once defined | **pending validation** |
| To Be Reworked $ | not computed; Cognos gives `To Be Reworked Qty` (imported), the $ conversion is not confirmed | **pending validation** |

Day status: *production* (orders with costs and a valid rate), *no production* (no orders), *incomplete* (orders
without cost rows or a zero rate base, like the report's Oct 5 row), *pending refresh* (after the latest production
date in the database). Only production days are evaluated against the target.

## Performance targets

Stored in `performance_targets`, evaluated by `src/services/targets.service.ts` only.

* A date uses the target whose effective period contains it; a machine, class or program uses its own target, else
  the plant target. No target in effect → No Data.
* On Target when rate ≤ target, Above Target when rate > target, both compared unrounded (2.704 % is above 2.70 %).
* A negative rate (credits larger than the loss, e.g. Nov 27–28, 2026) is *Not evaluated*: it is neither on nor above
  target and does not count in the achievement rate (decided by the user, 2026-12-02). Its amounts stay in the sums.
* Target Achievement Rate = days on target ÷ evaluated days; days without production or valid data are not
  evaluated. Consecutive days above target skip days without data. Gap to target = (rate − target) in percentage
  points. Month-to-Date vs Target uses the target in effect on the period end date.
* A period that crosses a target change draws a step target line; each day is judged against its own date's target.
* Estimated Excess Workloss Cost is not calculated until a financial formula is validated.

## Savings (no double counting)

`savings_entries` holds one row per project, month and kind (`estimated` or `verified`), enforced by a
unique key. Reported totals:

* **Verified savings** = Σ verified entries.
* **Estimated savings (open)** = Σ estimated entries for months that do not have a verified entry yet.
  Once a month is verified its estimate stops counting, so the same benefit is never added twice.
* **Counted savings** = verified + estimated (open).
* **Realization** = Σ verified ÷ Σ estimated, only over project-months that have both (`realizationRate`).
* A verified entry needs `verified_by` and `verified_date`. Cancelled projects are left out of portfolio totals.
* Periods on the Savings tab: fiscal year (fiscal start month setting, twelve months), last 12 months through the
  current month, or all time. The Overview tile counts the fiscal year through the selected month.

Amounts are entered by the user with a basis text; no savings formula is derived from Workloss data until the business
defines one.

## Project schedule health

`expectedProgress(start, target, today)` = share of the start→target window already elapsed (0–1).
`projectHealth` checks, in this order: `done` (completed), `cancelled`, `on_hold`, `late` (target date passed),
`not_started` (start in the future), `unscheduled` (start or target missing), `at_risk` (progress more than the
tolerance below the expectation, default 15 points), otherwise `on_track`. The tolerance is
`calc.config.schedule.tolerance` (configurable).

## Needs Attention thresholds (configurable)

| Item | Rule | Default |
| --- | --- | --- |
| Upcoming due dates | open action, investigation or project milestone due within `attention.dueSoonDays` days | 7 |
| High Workloss day | production day whose rate is at least `attention.highGapPp` points above the target of that day | 1 pp |
| Low Closed % | not evaluated until the Closed % formula is validated | — |

## Overdue

An action is overdue when `due_date < today` and its status is not `completed` or `cancelled`, and it is not *In
Validation* with a completion date (1.1.0: the work is done and waits for its effectiveness verdict, which Needs
Attention lists on its own). Overdue is derived at read time and never overwrites the execution status.

## Countermeasure follow-up (1.1.0)

- *Done* = Completed, or In Validation (done, verdict pending). Both keep the completion date (today when not given).
- A done action that requires validation waits In Validation; the verdict (effective / not effective) completes it and
  needs the actual result. The verdict date is today when the verdict is given, editable, never before the completion
  date; it is cleared when the verdict goes back to *not checked*. Verdicts given before 1.1.0 have no date.
- Back to not done: completion date and verdict are cleared; leaving Completed counts as a reopen.

## Executive Summary (1.1.0)

Rules of the Top3 Executive macro of the workbook (`WL_EX_*`, `EX4_*`, `EX22_*`), configurable in
`CalcConfig.executive` (Settings > Calculation rules). Every rate is a ratio of sums.

| Item | Rule | Default |
| --- | --- | --- |
| Scope | the machine chosen (largest Net Workloss in the 28 days by default), optionally some of its classes; monthly and weekly charts use the machine with all classes | — |
| Months | up to `monthsInChart` calendar months ending with the report date's month; the month is partial when the report date is before its last day | 12 |
| Weeks | `closedWeeksInChart` closed Monday–Sunday weeks plus the running week (partial) | 6 |
| Closed direction | last two closed periods, adjacent only; Δ = latest − previous Workloss % in pp; within ±`materialChangePp` = no material change | 0.05 pp |
| Month / week to date | 1st of the month (Monday) to the report date vs the same calendar days of the prior month (week); the prior month's days stop at its last day | — |
| Recurrent combination | program + defect with positive cost on ≥ `recurrentMinDays` distinct production days of the 28 (ranked defect categories only) | 3 |
| Top 3 | the 3 defects with the largest recurrent cost; share = their cost / all recurrent cost | — |
| Programs per defect | up to 3: cost ≥ `programMinCost`, or ≥ `programMinShareCost` with ≥ `programMinShare` of the defect | $100; $50 with 15 % |
| Focus days | the program's last `focusDays` production days on the machine (FGC > 0, up to 120 days back) | 5 |
| Defect % of FGC | combination cost / FGC of the same program, machine, classes and 28 days | — |
| Trend | needs all focus days with FGC; rate = Σ defect cost / Σ FGC of the latest 2 vs the 2 before; change = after / before − 1; within ±`trendChange` = no material change; before = 0: *worsening from zero* or *no change* | ±10 % |
| Isolated event | combination with positive cost on fewer days than recurrent and cost ≥ `isolatedMinCost` | $500 |
| Appendix months | last `appendixMonths` closed months of the machine: top 5 programs by Net Workloss with their top 3 process defects | 3 |
| Root cause and actions | the investigation of the same program and defect (any machine or the same machine), open ones first, then the latest | — |

## Report periods (Report Center)

All periods are calendar days with the end date included; the end date is the report date chosen in the Report Center.

| Report | Period |
| --- | --- |
| Daily Workloss | the report date |
| Weekly Workloss | 7 days ending on the report date |
| Monthly Workloss | 1st of the report date's month to the report date (month to date) |
| 28-Day Program Trend | 28 days ending on the report date; the trend splits them into four 7-day weeks |
| Executive Summary | 28 days ending on the report date for the drill-down; months and weeks up to the report date (see above) |
| Investigations, Actions, Projects | status on the generation date (no period) |

Report numbers come from the same services as the screens (`performance.service.ts`, `targets.service.ts`,
`attention.service.ts`, the projects repository), so a report never computes its own rates. Summary rows are ratios of
the sums; columns pending validation (Closed %, To Be Reworked $, MTD Avg) are marked in every format, and excess cost
is not reported while `EXCESS_COST_FORMULA_VALIDATED` is false.

## Defect classification (1.2.0)

Categories: **Process-related**, **Non-process**, **Operational losses**, **Unexplained**, **Unclassified**
(`services/calc/defect-categories.ts`). A defect's category comes, in this order, from:

1. a category chosen in **Settings > Defect classification** (table `defect_classification`, one row per normalized
   defect code: trimmed, upper case, whitespace collapsed; matched on the code, then on the description);
2. an imported defect catalog: its *Classification* column, or Non-process when its *Ranking Rule* is EXCLUDE;
3. the initial classification written by migration 10: the master workbook's exclusion table (FOAM SEAM FLAG,
   PREV FLAG RUNNING FABRIC DEFEC, NOT PREV FLAGGED RUNNING DEFEC, SHAWMUT SPLICE FLAG, FABRIC SEAM/SPLICE, SEAM PLY3,
   FLAGGED, SCRIM RUNNING DEFECT, FOREIGN MATERIAL → Non-process), the operational losses of the request (START-UP/STOP,
   SAMPLE AREAS, ROLL SIZE → Operational losses), the exclusions of earlier versions (GP12, CUSTOMER CONTAINMENT,
   PRINT REPEAT, any defect of the old "excluded defects" list or ranked EXCLUDE → Non-process) and every other defect of
   the workbook catalog → Process-related;
4. otherwise **Unclassified**: a new defect is never counted as a process defect without a decision. The category
   filter marks the period's unclassified defects and links to Settings.

Rankings (Pareto of defects, top defects, Executive Summary recurrent combinations and focus cards), trends, the defect
heatmap, the cost flow and the Program Investigation fingerprint count the categories of `rankingCategories`
(Settings > Calculation rules, Process-related by default); the views' category filter changes them for the session.
The Executive Summary lists the cost left out by category (Appendix B). No defect record is removed and no figure of
the official Workloss (Net Workloss, rates, unexplained cost) depends on the classification (tested).
