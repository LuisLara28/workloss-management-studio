# Implementation status

_Last updated: 2026-12-09 — 1.7.0 (downtime by program, OEE pillars by day, background on every page) verified with typecheck, 319 tests (real folder included), build, the desktop SQLite check and browser checks on the production build_

| Phase | Status |
| --- | --- |
| 1 Foundation and Overview | Done, verified |
| 2 Data (import, orders, analytics) | Done, verified (including the real master workbook) |
| 3 Investigations and Actions | Done, verified |
| 4 Projects and Savings | Done, verified |
| 4.5a Design system v2, Appearance, Performance Targets, 28-Day Performance, periods, Daily Details | Done, verified |
| 4.5b Field palette, configurable Overview widgets, Needs Attention, Default Dashboard Layout | Done, verified |
| 5 Report Center, Settings (General, Master data, Calculation rules), backup folder, tests | Done, verified |
| 6 Packaging: Windows installer, code splitting, version 1.0.0, release notes | Done, verified |
| 1.0.1 Review with real data on the plant computer: Jomar snapshots, file dates, counted machines, data lag, compacting, single instance | Done, verified |
| 1.0.4 Second review: defects imported before their orders, Defects view, investigations by program, chart overflow and gaps, diverging heatmaps, unexplained and classes, report breakdowns | Done, verified |
| 1.1.0 Executive Summary rebuilt after the workbook's Top3 Executive report (navigable by machine), countermeasure follow-up, daily defects by program, Glass style | Done, verified |
| 1.7.0 Program link for Downtime and Flame (Workloss order, roll records, single-program stock item), Downtime by program, OEE pillars by day, background on every page | **Done, verified** |
| 1.6.0 Motion design system: animated theme backgrounds, Appearance Studio, glass cards, Overview transitions, KPI drill-down, sparklines; Overview only until approved (docs/MOTION.md) | **Done, verified** (first run on the plant computer pending) |
| 1.5.0 Downtime (Monitor): every machine of the event log; Pareto, trend, machines, machine × reason, shifts (preliminary), data checks, event drill-down to source rows | **Done, verified** (first run on the plant computer pending) |
| 1.4.0 Flame Productivity (Monitor): OEE trend, loss cascade in hours and yards, programs and orders with drill-through, shifts (preliminary); Flame OEE approved; KPI approvals in Settings | **Done, verified** (first run on the plant computer pending) |
| 1.3.0 Productivity Data Engine phase 1: Cognos productivity sources, validated snapshots, data quality, reconciliation, preliminary KPIs (docs/PRODUCTIVITY.md) | **Done, verified** (1.3.0 failed to import on the plant computer; fixed in 1.3.1 and replayed through the desktop database code; second run on the plant computer pending) |
| 1.2.0–1.2.4 Report presentation engine (preview = PDF, 15 print identities), defect classification, personnel filters, resizable panels; plant review fixes (Executive Summary redesign, SLO01 with SLF01, programs per class, Overview cards, personnel comparisons). Details in RELEASE_NOTES.md | Done, verified |

## 1.1.0 — review of 1.0.6 on the plant computer (2026-12-02)

| Finding | Change | Verified by |
| --- | --- | --- |
| Daily report lost the defect breakdown of the top programs | *Defects of the top 5 programs*: up to 5 defects per program with cost, share and quantity, plus unexplained | `tests/reports.test.ts` (programs match the Top 5, at most 5 defects, largest first) |
| Executive Summary did not resemble the workbook's Top3 Executive report: no charts, no drill-down, Flame 1 only | Rebuilt from the macro's rules (`executive.service.ts`): months, weeks and current period; plant > machine > classes > recurrent program defects; focus cards with last 5 production days, trend verdict, orders, root cause and actions; appendices. Machine and classes chosen in the preview bar or by clicking the charts; same content in PDF (landscape, page per card), Excel and CSV; thresholds in Settings | `tests/executive.test.ts` (trend, direction, action state, plant/machine figures, recurrence, focus days and orders, MTD/WTD like-for-like, class narrowing, three formats); preview and PDF pages reviewed |
| An investigation added and opened again stayed blank (loading) | Shared `useRecordForm`: the form is derived from the loaded record; investigation, action and project sheets | open → close → reopen three times in the preview: form shown every time |
| No place to say whether a countermeasure was done and whether it worked | Follow-up row per action in the investigation (done + date, effective yes/no + date, result, evidence), summary strip; In Validation keeps its completion date and is not overdue; migration 8 `effectiveness_date`; Action Tracker columns and card badges | `tests/improvement.test.ts` (follow-up flow), preview: done → verdict needs result → effective |
| Analytics > Defects broke with Week or Day | Rows labelled with the grouping they were loaded for | preview, both groupings |
| Design and chart palette not liked; references Pinea / kodehelix | Glass style (default, dark navy and light), validated categorical palette, gradient columns, labelled rate line | palette validator (dark and light: all checks pass); screenshots of Overview, Analytics, Defects, Report Center, Investigations |

## 1.0.6 — full import on the plant computer (2026-12-02)

With 1.0.5 installed on an empty database, the 62 Cognos and 63 Jomar files were chosen at once and imported with
*Import all* (about 4 minutes): 125 batches, all completed, no errors; 891 defect rows waiting for orders that are not in
the Cognos files (134 orders). Defects show in Analytics > Defects, drill-downs and the order panel.

| Finding | Fix | Verified by |
| --- | --- | --- |
| Nov 28 at −8.5 % made the right axis reach −9 % and squeezed the bars into the top half | `alignedAxes(…, maxRightBottom)`: at most 2 of 4 steps below zero for the rate unless a bar needs more; lower days drawn on the edge with ▼ and the value | `tests/scales.test.ts`; screenshot with a −8.5 % day |
| Order panel listed one line per defect row (SAMPLE AREAS ×4) | Grouped by defect code with rows, quantity and cost, largest first | screenshot |

## 1.0.5 — third check on the plant computer (2026-12-02)

| Finding | Fix | Verified by |
| --- | --- | --- |
| After installing 1.0.4 the user rebuilt the database: 62 Cognos batches, no Jomar batch; 63 Jomar exports (953 MB) selected at once never imported | Measured: each staged Jomar export held ~75 MB of memory (10 files: 750 MB heap), so 63 went past the WebView limit. Text files are now read in part when added (headers, kind, 50 preview rows) and in full only while checked or imported; plans release their rows after the import or when skipped | Playwright with 10 copies of a real export: 750 MB → 24 MB; one real export (Dec 2) imported on the plant computer through the app: batch #63, 26,747 rows, 157 waiting for their order, Analytics > Defects filled |
| `Workloss_Full_Detail_9-30-2026.csv` and `8-14-2026` dated 12/02/2026 (the import day); later files then skipped those orders as older | `reportDateFromFileName` reads 1–2 digit months and days; migration 7 re-dates fallback-dated batches and the orders and cost rows they wrote; Data Management lists the Cognos files imported after them to import again | `tests/file-dates.test.ts` (names, Import all order, migration on a v6 database, re-import replaces the order, notice clears) |

Commands run green: `npm run typecheck`, `npm test` (141 passed; real workbook and real Jomar exports included), `vite build`,
Windows cross-build, silent install over 1.0.4 under Wine.

## 1.0.4 — second review with real data (2026-12-02)

Seen on the plant computer with 1.0.3: the user rebuilt the database and imported the 63 Jomar files (batches #1–#63)
before the 62 Cognos files, so every defect row was skipped (*Not linked*, Added 0) and no defect appeared in orders,
drill-downs or reports (daily report: *Top 5 defects: Nothing to report*). With the 90D filter the dot matrix of the
Overview tile and the machine × day heatmap overflowed their cards; line charts broke on days without production.

| Finding (user, 2026-12-02) | Fix | Verified by |
| --- | --- | --- |
| Defects missing when selecting an order or a program | `defect_pending` (migration 6): rows without an imported order wait, count in no figure, and move to `defect_records` on every Cognos or Jomar import (`defect-pending-sql.ts`), journaled so a rollback puts them back; rollback of a Jomar file blocked while a later import linked its rows; banners for waiting rows and for files whose rows 1.0.3 skipped | `tests/defect-pending.test.ts` (Jomar before Cognos, link, rollback both ways, migration 6, notices) |
| (found while fixing) newest-first import stored the cut first day of the newest export and then kept it against the full day of older exports | `defect_snapshot_days.is_partial`: a full day always replaces a cut one; a cut day never replaces a full one | `tests/defect-pending.test.ts`, `tests/review-fixes.test.ts` |
| 90D: the chart overflows | Dot matrix: columns shrink to bars past 40 days; heatmap: fixed table layout, no horizontal scroll; every line chart: explicit domain containing all values (`components/charts/scales.ts`); Workloss Performance: both axes share zero and gridlines | `tests/scales.test.ts`; screenshots at 90 days (browser preview, 1500 px) |
| Lines break on days without data | Rate lines join production days (`connectNulls`) with a dot on each production day; defect trend uses production days or 7-day periods only | screenshots |
| Heatmaps blue to red | Diverging scale against the target in effect (`rateVsTargetPaint`): 3 blue steps at or below target, 3 red above (display bins 50/75/100/125/150 % of target), gray for negative; Net Workloss mode red by size, blue for a gain; same scale in the performance calendar | `tests/scales.test.ts`; screenshots light and dark |
| Top defects by program, date, machine, class; top trend of defects by program | Analytics > Defects (`features/analytics/defects.tsx`, `defectsByGroup`, `defectTrend`, `defects.repo.ts`) | `tests/defects-analysis.test.ts` (totals equal in every grouping, ranking, unexplained and class equal to the Pareto, trend follows the program filter) |
| Unexplained % missing in some sections | Added to Pareto, machine/class cards, top programs, Program Pareto, day details, trends, recurrence, order list, drill-downs, reports | typecheck + screenshots + report tests |
| Investigations by order, defect not preselected | Form with program, machine, defect (order's largest, else program's largest in the period) and orders to link (program's orders with loss in the period by default) | screenshot of the form opened from the Defects view |
| Report Center: defects by machine and class, class per program, unexplained | Daily, weekly, monthly, program trend and executive reports | `tests/reports.test.ts` (every report, empty database, three formats) |

Commands run green: `npm run typecheck`, `npm test` (140 passed; real workbook and both real Jomar exports included),
`vite build`, Windows cross-build.

## 1.0.1 — review of 1.0.0 with real data (2026-12-02)

The installed 1.0.0 was opened on the plant computer (Windows, WebView2) with the user's data: 125 imports, 471.6 MB
database. Everything opened; these problems were found and fixed.

| Finding | Fix | Verified by |
| --- | --- | --- |
| Jomar exports repeat ~29 days and keep changing columns of existing rows; 1.0.0 stored each changed row again (order 1200058184: 420 defect rows, GP12 ×8; defect cost far above Net Workloss) | Exports are snapshots per defect day: rows the export no longer has are removed (journaled for rollback), new rows inserted, unchanged rows kept; the first (cut) day and days replaced by a newer export are kept; `defect_snapshot_days` records which export last replaced each day | `tests/review-fixes.test.ts`; `tests/real-jomar.test.ts` with the two real exports: 1.0.0 state 31,963 rows → 28,169, every refreshed day equal to the newer export, second import changes nothing |
| History stored by 1.0.0 | Banner in Data Management with the affected days; *Import all* orders Cognos files first, then Jomar newest first; *Include files imported before* next to Import all | tests (import order, days to refresh) + screenshot |
| Cognos names `MM-DD-YYYY` not read → every batch dated with the import day | `reportDateFromFileName` reads both formats; migration 004 repairs batches, orders and cost rows whose date was the fallback | tests (file names, migration on a v3 database) |
| UNKNOWN orders (no machine, 0 produced, $0) in counts, lists and the daily report | `machines.listed` (migration 5): UNKNOWN hidden from order lists, counts and machine breakdowns, amounts still in totals (Cognos includes them; the real-workbook match stays to the dollar); `machines.in_analysis` for machines not counted at all; Master data: Counted / Counted, hidden in lists / Not counted | tests + real workbook |
| Can the defects of Bake (SLO01) programs be tied to SLF01? Links existed only in the demo | Bake orders linked on import (and migration 5) to the order that made the stock item they consume; order list shows *SLO01 ← SLF01*; *Bake loss under its flame machine* groups them under the laminator | tests; master workbook: 159 of 165 Bake orders linked, all to SLF01 |
| Dec 1 (one SLCNC order, −$3,710, −18.15 %) shown as the latest production day; the user says the last 2 days never have complete data | `dataLagDays` (default 2) in calc.config and Settings; `dataBounds` returns the latest complete day; filters carry `through`, so later production is not counted; data status shows the day still arriving | tests |
| Unmatched defect rows shown as red errors | `import_errors.kind`; History column *Not linked* with its own list | tests + screenshot |
| 471.6 MB database, order list 5–6 s | No source copy stored with defect rows; *Compact database* (backup, clear copies, VACUUM); covering index for defect sums; order list uses per-order sums | bench at real size (`WMS_BENCH=1`): order list 228 ms → 13 ms; compact test |
| Two app windows on the same database | `tauri-plugin-single-instance` | Linux desktop build with a session bus: the second launch exits |
| Rollback could fail when a new row reused the id of a replaced row | `journalInserts` ignores ids journaled as deleted | rollback test with snapshots |

Answered by the user: SLCNC and SLO01 contribute to Workloss (small impact), so they stay counted. Days with negative
Net Workloss do not count as on target (user, 2026-12-02): `evaluateRate` returns *Not evaluated (negative)* for a
negative rate, so every view and report follows (1.0.3). Open: whether *Bake loss under its flame machine* should be
on by default.

Commands run green: `npm run typecheck`, `npm test` (122 passed; optional: real workbook, real Jomar exports, timing
at real size), `cargo test`, `cargo build`, `vite build`, Windows cross-build; migrations 3 → 5 on the desktop build.

## Phase 6 — delivered

| Item | Where | Verified by |
| --- | --- | --- |
| Pages load on first visit (`React.lazy` + `Suspense` with a skeleton); Overview and the shell stay in the first chunk; SheetJS loads on first Excel export/import (`toXlsx` is async; Excel serial dates converted without SheetJS); the `INEFFECTIVE_DYNAMIC_IMPORT` warning fixed. Main chunk 2.1 MB → 1.48 MB | `App.tsx`, `layouts/AppShell.tsx`, `services/export.ts`, `services/import/parse.ts`, `utils/hash.ts` | build output; Playwright visits every page and exports Excel; new test compares Excel dates with SheetJS for 9 serials |
| Page error boundary: a page that fails to load or render shows the error and a Reload button; the shell keeps working | `components/page-error-boundary.tsx` | seen working when a stale chunk returned 404 in the browser preview |
| Page transition moved from a JS animation to a CSS fade. In WebKitGTK the JS animation sometimes left Settings at opacity 0 (found with the inspector in the Linux desktop build) | `layouts/AppShell.tsx`, `index.css` | desktop build on a virtual display: every page visible |
| Report Center on an empty database: report date defaults to today and a note explains that Workloss sections are empty (before: endless skeleton) | `pages/ReportsPage.tsx` | test builds the 8 reports and 3 formats on an empty database; desktop screenshot |
| First run on an empty data folder (desktop build): database created, migrations 1–3, default settings, plant target 2.70 % from 2026-01-01, empty Overview with Import / Load demo | Tauri runtime | Linux desktop build, database inspected with sqlite3; restart over the same database |
| Version 1.0.0 (`package.json`, `tauri.conf.json`, `Cargo.toml`); About panel in Settings > General (version, schema migration, database) | `vite.config.ts` (`__APP_VERSION__`), `GeneralSettings.tsx` | screenshot |
| Windows installer `Workloss Management Studio_1.0.0_x64-setup.exe` (NSIS, per-user, WebView2 bootstrapper if missing), built on Linux with MinGW and `-Zbuild-std` (Ubuntu's Rust 1.97 + its source) | `scripts/build-windows-on-linux.sh` | Wine 9: silent install, files (exe, `WebView2Loader.dll`, uninstaller), Start menu and desktop shortcuts, uninstall entry with version 1.0.0; the exe loads every DLL; silent uninstall removes the program and keeps `%APPDATA%\com.workloss.studio\` |
| CI workflow also runs on `v*` tags and builds NSIS + MSI with the Microsoft toolchain | `.github/workflows/windows-installer.yml` | not run from here (needs a GitHub repository) |
| Release notes | `RELEASE_NOTES.md` | — |

Not verified on real Windows: the app window itself (Wine has no WebView2, so the window cannot open there), the MSI,
and an upgrade from an older installed version (there is none: 1.0.0 is the first installer). The database upgrade
path (migrations on an existing database) is covered by tests and by the desktop build.

Commands run green: `npm run typecheck`, `npm test` (108 passed + optional real-workbook test, green with the
uploaded workbook), `cargo test`, `vite build`, Windows cross-build.

## Phase 5 — delivered

| Item | Where | Verified by |
| --- | --- | --- |
| Report model (KPIs, tables with summary row and pending columns, bar lists, text) and builders for 8 report types; periods: daily = the day, weekly = 7 calendar days ending on the report date, monthly = 1st of the month to the report date, 28-day trend and executive = 28 days ending on the report date; status reports (investigations, actions, projects) as of the generation date | `services/reports/model.ts`, `builders.ts` | `tests/reports.test.ts` (every type has content; same numbers as the 28-day view; summary = ratios of sums; four weeks add up to the 28-day total) |
| PDF generated locally with jsPDF 4 + autoTable (landscape A4, header, KPI boxes, tables, bars, page footer); characters the standard fonts cannot draw are spelled out (≤ → <=) | `services/reports/render-pdf.ts`, `format.ts` | test + pages rendered to PNG and checked |
| Excel: Report sheet (header + KPIs) and one sheet per table, raw numbers with number formats ($, %, pp); pending columns labelled; CSV with UTF-8 BOM, KPIs with raw value and value as shown | `services/reports/render-tabular.ts`, shared `services/csv.ts` | tests (number formats read back) + downloaded files opened |
| Report Center page: type list, report date with covered period, title/plant/author/notes, section checkboxes, live preview, PDF/Excel/CSV through the existing `save_export` writer (native dialog on desktop, download in the browser preview) | `pages/ReportsPage.tsx`, `features/reports/ReportPreview.tsx` | Playwright: plant and author from Settings appear in the header; the three files downloaded |
| Settings > General (currency, date format, fiscal start, default period, plant, author, backup folder with folder picker) saved in one transaction with one audit entry listing what changed | `features/settings/GeneralSettings.tsx`, `repositories/settings.repo.ts` (`saveSettings`) | `tests/settings.test.ts` |
| Settings > Master data: machines, departments, owners, priorities; demo records read-only; unique priority order; audit on machines | `features/settings/MasterDataSettings.tsx`, `repositories/catalog.repo.ts` | tests + screenshot |
| Settings > Calculation rules: rate base, Pre-Lam adjustment, minimum base, eligible runs, recurrence, critical program, excluded defects, Bake under its flame machine, schedule tolerance, Needs Attention thresholds; restore defaults; older stored configs keep working (new keys take defaults) | `features/settings/RulesSettings.tsx`, `validators/calc-config.schema.ts` | tests + Playwright (Days ahead 7 → 10 persisted after reload; Needs Attention count changed; defaults restored) |
| Schedule tolerance and attention thresholds read from settings by Projects and Needs Attention (no fixed values left in the code) | `projects.repo.ts`, `features/attention/use-attention.ts` | tests |

Commands run green: `npm run typecheck`, `npm test` (106 passed + optional real-workbook test, also green with the
uploaded workbook), `cargo test` (5), `cargo build`, `vite build`.

## Phase 4.5b — delivered

| Item | Where | Verified by |
| --- | --- | --- |
| Field palette from the user's swatches (light and dark) and accent #C7ED45; radius, pill buttons, segmented and badges per style; `--primary` keeps Field buttons black and the accent for highlights | `index.css`, `button.tsx`, `segmented.tsx`, `badge.tsx` | screenshots light/dark |
| Field frame like the reference: floating dark rail with active indicator, floating panel with search (Ctrl K), module views, Live counts (Needs attention, Overdue actions, High Workloss days) and data status; monospace meta labels (`.label-meta`) | `layouts/Sidebar.tsx` | screenshots |
| Overview page header with date and Customize; widget registry over existing cards plus new ones; add, remove, resize (S/M/L/full), drag to reorder, full screen (Esc), reset; layout saved in local storage | `features/dashboard/*`, `pages/OverviewPage.tsx` | `tests/dashboard.test.ts` (4) + screenshots of edit mode |
| Default Dashboard Layout presets (Standard, Executive, Analysis, Operations) in Settings > Appearance, used on first load and by Reset, with "Apply to the Overview now" | `AppearanceSettings.tsx`, `layout.ts` | test (older saved appearance still valid) |
| Needs Attention service and widget: each item opens its action, investigation, project, day (Daily Performance Details) or program (orders filtered by program) | `services/attention.service.ts`, `features/attention`, `widget-cards.tsx` | `tests/attention.test.ts` (2) |
| Dot-matrix daily Net Workloss (red when above the day's target, latest day marked) and Program Pareto micro bars | `components/charts/dot-matrix.tsx`, `repositories/analytics.repo.ts` | screenshots |

Commands run green: `npm run typecheck`, `npm test` (94 passed + optional real-workbook test), `cargo test` (5),
`cargo build`, `vite build`.

## Phase 4.5a — delivered (requirements of 2026-12-01)

The second visual reference image and the PDF report were not attached; the design follows the written brief, and
the 28-day table follows the picture of the Cognos report found inside the master workbook (`Meeting_Report`).

| Item | Where | Verified by |
| --- | --- | --- |
| Migration 3: `performance_targets` (overlap triggers, plant 2.70 % from 2026-01-01), `gross_workloss`, `to_be_reworked_qty`, `order_status`; import reads the Cognos columns (`Gross Worklss $`, `To Be Reworked Qty`, `Order Status`) and keeps them NULL when absent | `003_targets_and_report_fields.ts`, `import.repo.ts`, `profiles.ts` | migration + import tests; desktop DB upgraded 2 → 3, trigger rejects an overlap |
| Target service: resolve per date and scope with plant fallback, unrounded evaluation (On / Above / No Data), segments across target changes, achievement rate, days on/above, consecutive above, gap in pp | `services/targets.service.ts` | `tests/targets.test.ts` (11) |
| Target repository: create (optionally ending the previous target the day before), edit with locked history (percentage, scope and start fixed once applied), end today, delete only scheduled, audit history | `repositories/performance-targets.repo.ts` | tests + Playwright (scheduled 2.50 % from 2027-01-01 ended the 2.70 % on 2026-12-31; locked field disabled) |
| Settings page with Appearance and Performance Targets (summary, filterable table, dialog, modification history) | `pages/SettingsPage.tsx`, `features/settings` | screenshots browser + desktop |
| Appearance: Studio / Field styles, light/dark, accent (ink, lime, violet, cyan), density, sidebar width, animations; persisted in SQLite (`ui.appearance`) + local mirror; Field draws an icon rail and a context panel with the module's views and the data status | `features/appearance`, `index.css`, `layouts/Sidebar.tsx`, `app/module-views.ts` | screenshots of both styles in light and dark |
| Module views in the URL (`?view=`, `?section=`) shared by tabs and the context panel | `hooks/use-module-view.ts` | Playwright navigation |
| 28-Day Workloss Performance (Overview + Analytics): KPI strip, chart (bars + line or dots, $ and % axes, step target, MTD), table (report columns, sticky header / first column / Summary, conditional formatting, parentheses for negatives, sort, filters, columns, maximize, Excel/CSV, keyboard, compact), calendar (status marks, drag to set the period) | `services/performance.service.ts`, `features/performance` | `tests/performance.test.ts` (6) + real workbook test reproduces the report's Sep 9 row to the dollar |
| Periods: 7/14/28/90 days, MTD, Previous Month, Custom; end on latest production date or a chosen date; data status (current date, latest production date, last data refresh, selected period) | `filters-context.tsx`, `FilterBar.tsx`, `DataStatus.tsx`, `utils/dates.ts` | tests (28 days end inclusive = Sep 8 – Oct 5) |
| Daily Performance Details: KPIs, by machine, by class, top 5 programs, top 5 defects, orders, related investigations and actions; start investigation or create action from machine, program or order rows with the references kept | `features/performance/daily-details.tsx`, `actions.repo.ts` | browser run |
| Targets applied in Overview (daily/monthly step lines, days on/above, critical programs with program targets), Analytics Pareto (status dot per program/machine/class), heatmap scale; old rate editor replaced by a monthly $ budget editor | `overview.service.ts`, `charts.tsx`, `kpis.tsx`, `sections.tsx` | tests + screenshots |

Commands run green: `npm run typecheck`, `npm test` (88 passed + optional real-workbook test, also green with the
uploaded workbook), `cargo test` (5), `cargo build`, `vite build`.

### Findings to confirm with the business
- The report's **MTD Avg** is 2.9 % on every row (Sep and Oct), equal to the 28-day ratio. The app keeps the monthly
  meaning (month-to-date ratio of sums) as requested and marks the column *pending validation*.
- **Closed %** Summary (66.5 %) is not the cost-weighted average of the daily values (71.3 %): likely a count of orders
  or another base. Not computed until defined. `Order Status` is imported from Cognos files from now on.
- **To Be Reworked $**: Cognos exports only the quantity. Not computed until the cost conversion is confirmed.
- **Estimated Excess Workloss Cost**: no validated financial formula; shown as not available.

## Phase 4 — delivered

| Item | Where | Verified by |
| --- | --- | --- |
| Projects repository: list with schedule health, expected progress, milestone/action/investigation counts and savings totals; get/create (PRJ-xxx)/update with field-level audit diff/delete (files removed, actions kept unlinked) | `src/repositories/projects.repo.ts` | `tests/projects.test.ts` |
| Completion rule: a project completes only when no milestone is pending or in progress; completing sets progress to 100 % | repository | tests + desktop/browser run (readable error toast) |
| Schedule health in the calc engine: linear expectation from start to target date, `on_track` / `at_risk` (more than 15 points behind) / `late` / `not_started` / `unscheduled` / `on_hold` / `done` / `cancelled` | `src/services/calc/engine.ts` (`expectedProgress`, `projectHealth`) | tests |
| Savings: one estimated and one verified amount per project and month (DB unique key); verified needs who and when; verified months replace their estimate (`savingsTotals`, `savingsByMonth`, `realizationRate`); cancelled projects left out of portfolio totals but still visible in their own panel | engine + repository | tests + UI check (Nov verified $2,500 replaced a $3,000 estimate; Dec estimate counted) |
| Projects page — Portfolio: table with status and phase, schedule badge + target date, progress bar with expected-progress tick, owner, milestones, actions, counted savings; search; Active / Closed / All | `src/pages/ProjectsPage.tsx`, `src/features/projects/views.tsx` | screenshots (1440 px fits without horizontal scroll) |
| Gantt: 12-month window with navigation, bars coloured by schedule health with progress shading, milestones as diamonds (done, overdue/missed, open), today line, projects without dates listed below | `views.tsx` (`GanttView`) | screenshot |
| Progress dashboard: active / on track / at risk / late, average schedule gap, overdue milestones; progress-vs-schedule list; milestones due in 30 days; active projects by PDCA/DMAIC phase | `views.tsx` (`ProgressView`) | screenshot |
| Savings tracker: fiscal year (from the fiscal start setting, through its last month), last 12 months or all time; verified, estimated not verified, counted, realization; stacked monthly chart; per-project table with totals | `views.tsx` (`SavingsView`) | screenshots light/dark |
| Project detail sheet: every field (objective, sponsor, team, department, priority, methodology, dates, baseline/target/actual + unit, risks, lessons learned); PDCA/DMAIC/other phase stepper; milestones CRUD; actions (quick add with `projectId`, open); investigations link by ID / unlink; savings table and form; comments, files, history | `src/features/projects/ProjectSheet.tsx` | Playwright flow (below) |
| New project dialog; projects open from anywhere through the shared panel (`openProject`) | `NewProjectDialog.tsx`, `improvement-panel.tsx` | Playwright + desktop |
| Commitment alerts now include open milestones of active projects; clicking one opens the project | `notifications.repo.ts`, `AlertCenter.tsx` | test + Playwright |
| Validation errors shown as plain messages (no JSON) in every toast | `src/utils/errors.ts` | browser run |

Playwright flow on the browser preview (persistent IndexedDB): create PRJ-005 → set DMAIC phase Measure → add a
milestone → add an action (ACT-0021) → link INV-9999 (rejected, “not found”) and INV-0001 → save verified savings
without verifier (rejected with both reasons) and with verifier → two estimates → try to complete with an open
milestone (rejected) → history shows each step → reload: data persisted, milestone alert in the bell opens the project.

Desktop (Tauri on a virtual display, existing database at migration 2): Projects page lists the demo portfolio;
a project created from the dialog was written through IPC (`PRJ-005`, audit row `create`).

Commands run green: `npm run typecheck`, `npm test` (70 passed + optional real-workbook test), `cargo test` (5),
`vite build`, `cargo build`.

## Phase 3 — delivered

| Item | Where | Verified by |
| --- | --- | --- |
| Investigations: list with search/scope/status filters, priority and overdue flags, impact and action counts; detail sheet with every field of the brief; save with field-level audit diff; delete | `src/pages/InvestigationsPage.tsx`, `src/features/investigations`, `src/repositories/investigations.repo.ts` | `tests/improvement.test.ts` + screenshots |
| Status rules: closing needs validation results and no open actions (closure date defaults to today); editing a closed investigation reopens it; explicit Reopen button | repository | tests |
| Analysis tools stored in `investigations.analysis`: 5 Whys with conclusion, Ishikawa (6M with fishbone drawing), 8D with completion tracking, PDCA | `AnalysisTools.tsx`, `improvement.schema.ts` | tests + screenshot |
| Linked production orders (add by number, open, unlink) and linked actions (quick add from the investigation) | `InvestigationSheet.tsx` | tests |
| Comments, attachments (copied to `attachments/<entity>/<id>/`, SHA-256 recorded, opened with the default program, path-traversal guard), history tab | `features/improvement/Discussion.tsx`, `src-tauri` | Rust tests + desktop run (file attached through the native chooser, stored and audited) |
| Action Tracker: Kanban with HTML5 drag and drop and in-column ordering, Table, Calendar (by due date) and Timeline (start→due/completion, today line); search, scope (all / mine / overdue), owner and priority filters; quick add | `src/pages/ActionTrackerPage.tsx`, `src/features/actions` | Playwright drag test + screenshots |
| Action detail: every field of the brief, progress, subtasks, dependencies (cycle-proof), comments, evidence files, history | `ActionSheet.tsx`, `actions.repo.ts` | tests |
| Effectiveness validation: completing an action that requires validation asks for the actual result and an effective / not effective verdict (form, Kanban drop and DB constraint); open dependencies block completion | `CompleteActionDialog`, repository, migration 1 CHECK | tests |
| Reopen (counts reopenings, clears completion and verdict), overdue derived without touching status, commitment alerts open the item from the bell | repository, `AlertCenter.tsx` | tests |

Commands run green at the end of Phase 3: `npm run typecheck`, `npm test` (63 passed + optional real-workbook test), `cargo test` (5), `vite build`, `cargo build`.

## Phase 2 — delivered

| Item | Where | Verified by |
| --- | --- | --- |
| File readers: UTF-16 LE/BE, UTF-8, Windows-1252; tab/comma/semicolon; quote-free TSV like Power Query; Excel sheets via SheetJS (sheet list without parsing) | `src/services/import/parse.ts` | `tests/import.test.ts` |
| Profiles + automatic column mapping for Cognos Workloss detail (56 cols), Jomar defects, workbook `_Staging_Workloss`, `Defect Catalog` | `src/services/import/profiles.ts` | tests + UI |
| Typed validation (numbers with $ , % and parentheses, US/ISO/serial dates, HHMMSS times), row errors with row numbers, blank-value fallbacks | `src/services/import/normalize.ts` | tests |
| Planning against the DB: new / newer snapshot / unchanged / older, exact duplicates, merged rows, latest snapshot per order inside a file, already-imported file (SHA-256), new masters | `src/repositories/import.repo.ts` | tests + real workbook |
| Atomic execution with a change journal (insert/update/delete), import history, error log, safe rollback with blocker checks | same, migration 002 | tests (snapshot replace + rollback restores totals exactly) |
| Data Management UI: drag and drop, preview, mapping editor, check, import, import all, history with rollback and error viewer, data sources editor, backup/restore | `src/features/data`, `src/pages/DataManagementPage.tsx` | browser + desktop screenshots |
| Production Orders: server-side paging/sorting, search, filters, totals, detail panel (components, defects, Flame→Bake links, investigations, source batch), Excel/CSV export (native save dialog + `save_export` command) | `src/pages/ProductionOrdersPage.tsx`, `src/features/orders`, `src/repositories/orders.repo.ts` | `tests/analytics.test.ts` |
| Workloss Analytics: Pareto (program, defect incl. unexplained, machine, class, subprogram) with 80 % cut, 7/14/28/90-day period comparison with program movers, machine×day and program×week heatmaps, recurrence vs isolated events, largest PO share, loss concentration | `src/features/analytics`, `src/services/analytics.service.ts` | tests + screenshots |
| Drill-down from every chart/list (Analytics and Overview) to orders and order detail | `src/features/orders/order-panel.tsx` | screenshots |
| Start investigation from any program, defect, machine, cell or order (creates INV-xxxx with linked orders, owner, priority, audit log) | `src/features/investigations`, `src/repositories/investigations.repo.ts` | test |
| Rust: dialog plugin, `save_export` (raw bytes, extension allow-list, URL-encoded path), capability updated | `src-tauri` | `cargo test` (3) |

Commands run green: `npm run typecheck`, `npm test` (55 passed + 1 optional real-workbook test, also passing with
`WMS_REAL_WORKBOOK`), `cargo test` (3), `vite build`, `cargo build`.

Desktop end-to-end (virtual display): migration 1→2 applied to an existing database; backup created from the UI
(`integrity_check` ok); the real `.xlsm` was picked in the native file chooser and imported: 4,556 orders,
Net WL $621,307.96, 16,219 journal rows, integrity and foreign keys ok.

## Finding to review with the business

The workbook's `_Staging_Workloss` sheet holds 1,030 orders in two snapshots (different ReportDate/RunDate, same FGC).
Summing every row gives Net WL $626,245.47 and FGC $21.59 M; keeping the latest snapshot per order gives $621,307.96 and
$21.44 M. The app keeps the latest snapshot (configurable with `keepAllSnapshots`). Confirm which one matches the
official Workloss report before comparing dashboards.

## Known limitations (open)

- Raw Cognos files have no Shift column; shift is only filled from files that carry it (the workbook staging sheet).
  The Executive Summary order tables therefore show the shift only when it was imported; the shift leader column of
  the workbook (crew schedule) is not available.
  The Clinton→León time shift logic of the workbook is not ported yet.
- Machine names other than SLF01/SLF02 default to their code; process type is inferred (SLF = flame, SLO = bake);
  both can be edited in Settings > Master data.
- Defect rows whose order is not in the database wait in `defect_pending` until the order is imported (1.0.4); rows
  skipped by 1.0.3 or earlier come back only by importing those Jomar files again.
- Rollback keeps catalog entries (programs, machines, defects) the import created.
- `xlsx@0.18.5` (npm) has known advisories; upgrade command in README.
- The delivered installer is built with MinGW (`x86_64-pc-windows-gnu`) and is not code-signed, so SmartScreen warns
  on first run. The CI workflow builds the MSVC variant and the MSI.
- The folder with the daily Cognos/Jomar exports was not accessible from this session, so the CSV readers were
  verified with files built to the exact 56-column layout from the workbook's Power Query, not with real exports.

- Attachments live only in the desktop app; the browser preview explains this instead of offering the button.
- The order detail panel lists linked investigations but cannot open them (panel nesting); open them from Investigations.
- Project schedule health assumes a linear plan between start and target date; the tolerance (15 points by default)
  is edited in Settings > Calculation rules.
- Savings amounts are entered by the user per month; the app does not derive them from Workloss data, because the
  savings formula has not been defined by the business. The basis field records how each amount was calculated.
- The Gantt is read-only (dates are edited in the project panel) and shows a 12-month window.
- The phase stepper and the detail fields need Save; milestones, savings, links and actions save immediately.
- The main chunk (shell, Overview, Recharts, React) is 1.48 MB and loads from disk; other pages, the PDF writer and
  SheetJS load on first use.
- Reports use the Overview filter bar for machines, programs and classes; the report date and period come from the
  Report Center. Report layouts are fixed (sections can be switched off, not reordered).
- Customers, plants and multi-plant reports are not modelled; the plant name is a report header text.

## Next step (exact)

1. Install 1.1.0 over 1.0.6 (the database upgrades itself to migration 8 at start; data and settings are kept).
2. Report Center > Executive Summary: pick each machine in the bar above the preview, then narrow to classes (for
   example P and T on SLF01) and export the PDF.
3. Investigations > Actions tab: mark the countermeasures done and record whether they were effective.
4. Decide with the business: SLCNC and SLO01 counted or not; negative-Net days; Closed %, To Be Reworked $, MTD Avg and
   the excess-cost formula (pending validation); whether *Bake loss under its flame machine* is on by default.
