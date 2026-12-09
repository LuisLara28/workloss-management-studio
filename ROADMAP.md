# Roadmap

Each phase is finished and verified (typecheck, tests, build) before the next one starts.
Status per item lives in `IMPLEMENTATION_STATUS.md`.

## Phase 1 — Foundation and Overview
- Tauri 2 shell with a Rust SQLite backend (single connection, transactions, backup/restore commands)
- Versioned migrations with the full schema for all modules
- Design system: tokens for light/dark, Geist (bundled locally), cards, badges, skeletons, empty states
- App shell: collapsible sidebar, top bar with breadcrumbs, command palette (Ctrl+K), keyboard shortcuts,
  animated theme switch (View Transitions), toasts, alert center
- Centralized, configurable calculation engine (defaults from the source workbook)
- Reproducible 90-day demo dataset (Flame 1, Flame 2, Bake), removable without touching real data
- Overview dashboard with global filters (dates, machines, programs, classes) and all required KPIs/charts
- Browser preview mode (sql.js) for UI work outside the desktop shell

## Phase 2 — Data
- Data Management: Excel/CSV import (drag and drop), UTF-16 tab-separated Cognos files, preview,
  configurable column mapping, validation, duplicate detection, import history, error log,
  incremental snapshot updates, previously-imported file detection, safe rollback, data sources
- Production Orders: history, search, filters, detail panel, linked investigations, CSV/Excel export
- Workloss Analytics: Pareto, 7/14/28/90-day trends, period comparison, heatmaps, recurrence vs isolated,
  concentration (largest PO share), drill-down to orders, "start investigation" from any program/defect/order

## Phase 3 — Investigations and Actions
- Program Investigation CRUD with 5 Whys, Ishikawa, 8D and PDCA, linked orders, comments, attachments
- Action Tracker: Kanban (drag and drop), table, calendar, timeline; subtasks, dependencies, history,
  due-date alerts, quick create, reopen, effectiveness validation

## Phase 4 — Projects and Savings
- Project portfolio, detail, Gantt, milestones, progress dashboard, PDCA/DMAIC tracking
- Savings tracker separating estimated and verified savings without double counting

## Phase 4.5 — Design refinement, targets and 28-day performance (requirements of 2026-12-01)
Ordered as requested: design system and styles first, then the 28-day view; the rest follows in steps.

**4.5a — delivered**
- Design tokens per style, density and accent (CSS variables on `<html>`); one set of pages and components
- Settings > Appearance: Studio (monochrome bento, one sidebar) and Field (icon rail + context panel, gray
  surfaces, lime accent, compact); light/dark for both; accent color, density, sidebar width, animations on/off;
  stored in SQLite and mirrored locally for the first paint
- Settings > Performance Targets: `performance_targets` table (plant 2.70 % seeded), scopes plant/machine/class/
  program with plant fallback, effective dates without overlaps, scheduled targets that end the previous one,
  locked history, modification history; one evaluation service used by every view
- 28-Day Workloss Performance in Overview and Workloss Analytics: chart (Net WL bars + Workloss % line or dots,
  separate $ and % axes, dynamic target line, MTD line), Daily Performance Table (report columns, sticky header,
  first column and Summary, conditional formatting, negatives in parentheses, sort, filters, column picker,
  maximize, Excel/CSV, keyboard, compact) and Calendar Heatmap (no production / incomplete / pending refresh,
  drag to select a period)
- Periods: Last 7/14/28/90 days, MTD, Previous Month, Custom; end on the latest production date or a chosen date;
  Current Date, Latest Production Date, Last Data Refresh and Selected Period shown apart
- Daily Performance Details panel with start investigation / create action keeping date, machine, program, order
- Target indicators: achievement rate, days on/above target, consecutive days above, gap in pp, MTD vs target

**4.5b — delivered**
- Field palette applied exactly (light #ECEEF0 / #FFFFFF / #D5D8DB / #17191B, dark #111315 / #1E2124 / #34383C /
  #F1F3F5, accent #C7ED45) and the reference layout: floating dark icon rail, floating white context panel with
  search, views, live counts and data status, pill buttons and segmented controls, black primary buttons with lime
  for highlights and counts, monospace meta labels
- Configurable Overview: 16 widgets (KPI Cards, Needs Attention, 28-Day Performance, Monthly Performance, Daily
  Summary Table, Machine and Class Performance, Program and Defect Pareto, Open Investigations, Upcoming and Overdue
  Actions, Project Progress, Savings Tracker, Flame comparison, Action completion); add, remove, resize, drag to
  reorder, full screen, reset; saved locally; Default Dashboard Layout presets in Settings > Appearance
- Needs Attention (widget + live counts in the Field panel): overdue actions, upcoming due dates, pending
  validations, high Workloss days, recurring program issues, incomplete data, investigations without actions;
  low Closed % shown as not evaluated until the formula is validated; every item opens its record
- Dot-matrix chart of daily Net Workloss in the KPI hero; micro bar charts per program in the Program Pareto

**Pending business validation (shown as such in the app)**
- Closed %, To Be Reworked $ and the meaning of the report's "MTD Avg" column (see docs/CALCULATIONS.md)
- Estimated Excess Workloss Cost: needs a validated financial formula

## Phase 5 — Reports, Settings, Backups, Tests — delivered
- Report Center: Daily, Weekly, Monthly Workloss; 28-Day Program Trend; Investigations; Actions; Projects; Executive
  Summary. Preview, section selection, header (title, plant, prepared by, notes, period, filters), export to PDF
  (generated locally), Excel (raw numbers with number formats, one sheet per table) and CSV. Reports are built from the
  same services as the screens (targets, 28-day performance, Needs Attention, projects), so the numbers match
- Settings > General: currency, date format, fiscal start month, default period, plant name and author for report
  headers, backup folder (native folder picker; Data Management backups go there)
- Settings > Master data: machines (name, flame/bake, display order, active), departments, owners, priorities; demo
  records read-only; records deactivated instead of deleted
- Settings > Calculation rules: every `calc.config` parameter, including the project schedule tolerance and the Needs
  Attention thresholds; restore defaults; each change audited
- Tests for settings, master data, report builders and the three file formats

## Phase 6 — Packaging — delivered (version 1.0.0)
- Windows NSIS installer (per-user, no administrator rights, Start menu and desktop shortcuts, uninstaller that keeps
  the data), built from Linux with MinGW (`scripts/build-windows-on-linux.sh`); MSI and the Microsoft-toolchain build
  through the CI workflow (manual run or `v*` tag)
- Code splitting: pages load on first visit, SheetJS loads on first Excel export or import; main chunk 2.1 MB → 1.48 MB
- Page error boundary and CSS page transition (no page left hidden if the webview skips an animation)
- Version 1.0.0, About panel (version, schema, database), release notes, first-run checks on an empty data folder

## 1.0.1 — delivered (review with real data, 2026-12-02)
- Jomar exports imported as snapshots per defect day; cleaning of the history stored by 1.0.0; Cognos file dates
  `MM-DD-YYYY`; machines counted in Workloss (UNKNOWN out); data lag of 2 days; unmatched rows apart from errors;
  compact database; one app instance; faster order list

## 1.0.2 — delivered (2026-12-02)
- UNKNOWN hidden from lists, counts and machine charts with its amounts kept in totals (Cognos match); per-machine
  Workloss use: Counted / Counted, hidden in lists / Not counted
- Bake orders linked to the lamination order of the laminate they consume (SLO01 ← SLF01)

## 1.0.3 — delivered (2026-12-02)
- Negative rates are not evaluated against the target (not counted as on target)

## 1.0.4 — delivered (2026-12-02)
- Defect rows imported before their order wait and are linked when the order arrives; cut first day of an export
  replaced by any full export of that day
- Analytics > Defects: trend of the largest defects (plant or one program, machine or class) and largest defects by
  program, machine, class, week or day
- Investigations by program with the largest defect preselected
- Charts fit any period (90 days), lines join production days, blue–red heatmaps against the target
- Unexplained $ and % and program classes across views and reports; defects by machine, class and program in reports

## 1.0.5 — delivered (2026-12-02)
- Many files can be chosen at once (read in full one at a time); Cognos file names with one-digit months dated correctly

## 1.0.6 — delivered (2026-12-02)
- Chart edge for outlier negative days; defects grouped in the order panel

## 1.1.0 — delivered (2026-12-02)
- Executive Summary rebuilt after the workbook's Top3 Executive report, navigable by machine and classes
- Countermeasure follow-up (done, effective, dates, result, evidence) in investigations
- Daily report: defects of the top 5 programs; Defects view by week or day fixed; reopened forms no longer blank
- Glass style (default) with a validated chart palette

## Manufacturing Performance Studio
- 1.3.0 — Productivity Data Engine, phase 1 (delivered): Cognos productivity sources, validated monthly snapshots,
  data quality, reconciliation, preliminary KPIs. `docs/PRODUCTIVITY.md`
- 1.4.0 — Flame Productivity (delivered): OEE trend, loss cascade, programs, orders, shifts (preliminary)
- 1.5.0 — Downtime (delivered): every machine of the event log, Pareto, trend, machines, shifts (preliminary)
- 1.6.0 — Motion design system (delivered as a proof of concept on the Overview and Appearance Studio)
- 1.7.0 — Downtime by program, OEE pillars by day, background on every page (delivered)
- Next: Inspection Productivity (needs the efficiency definition), Changeover / SMED (needs changeover boundaries),
  continuous-improvement management linked to Investigations and Action Tracker

## After 1.0 (not scheduled)
- Validate with the business: Closed %, To Be Reworked $, MTD Avg, excess-cost formula; then enable them
- Decide whether *Bake loss under its flame machine* is on by default
- Watch folder for the daily Cognos and Jomar exports (import without choosing files)
- Defect targets per program (cost per finished $) once the business defines them
- Code signing certificate for the installer (removes the SmartScreen warning)
- Clinton → León time shift from the workbook, shift on raw Cognos files
- Upgrade SheetJS to the CDN build (0.20.x) to clear the npm advisories
