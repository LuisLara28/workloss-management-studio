# Development status — Manufacturing Intelligence & Continuous Improvement Platform

Branch `manufacturing-expansion`, created from `visual-studio-phase-2` at `5038646` (2026-12-11).
Specification: *Master Development Specification*, updated December 11, 2026.

Status words used here:

- **Implemented**: code exists and is wired into the app.
- **Tested**: covered by automated tests that pass on this branch.
- **Visually validated**: seen working by the user on the plant computer (only what the user reported).
- **Partial**: some of the specified behaviour exists.
- **Pending**: not started.
- **Blocked**: needs source data or a business decision first.

A UI that exists is not counted as complete.

## Phase 0 — audit of `visual-studio-phase-2` (2026-12-11)

| Check | Result |
| --- | --- |
| TypeScript typecheck | 2 errors found and fixed: `ObsidianGpu.tsx` (effect without a return on the error path), `MotionStudio.tsx` (unused import) |
| Automated tests | 4 failures found and fixed. Migration 012 was added without updating 4 tests that listed migration versions by hand; they now read the list. Result: 335 passed, 7 skipped (the skipped ones need real files not in the repo) |
| Real productivity folder tests | Pass (`WMS_PRODUCTIVITY_ROOT`, September to November 2026) |
| Desktop SQLite check (3.50.2) | Every SQL statement run by the tests prepares on SQLite 3.50.2 with the schema up to migration 012 |
| Frontend production build | Passes. Pre-existing warning: main chunk above 1.5 MB, and xlsx is imported both statically and dynamically |
| Rust tests (`cargo test`) | 8 passed, 1 ignored. No Rust changes since v1.7.0 |
| Theme registry | 16 themes. New test `tests/theme-registry.test.ts`: every theme has an identity, a suggested background, an entry and chart preset in `public/theme-init.js`, and light and dark palettes |
| CSP and local video | **Defect found and fixed.** The CSP had no `media-src`, so `blob:` videos from the local media library fell back to `default-src` and are blocked in an installed build (dev mode does not apply the same CSP). Added `media-src 'self' blob:` only; nothing else was relaxed. Still to confirm in an installed build on Windows |
| Tauri development build | Not run here: the workspace has no display. The Windows NSIS build is produced by cross-compilation when a release is made |

Observations from reviewing the commits since v1.7.0. No change was needed unless stated otherwise.

- **Source reconciliation (migration 012).** Additive; candidates only; manual confirmation; journalled and reversible; a same-date or newer snapshot reactivates an order. Matches the specification.
- **Program + Class.** Report-only aggregation (`sumsByProgramClass`); plant and program totals unchanged.
- **WebGL (`ObsidianGpu`).** Shaders, buffers and the program are freed on cleanup. The context itself is not explicitly released on unmount; browsers cap live contexts, so repeatedly opening and closing the studio could reach the cap. Logged as a known issue; to be checked with GPU diagnostics on the plant computer.

## Specification coverage

| Spec section | Status | Notes |
| --- | --- | --- |
| 5 Data validation, personnel history | Implemented, tested (Phase 1d); visually checked with demo data | Data › Validation: nine read-only checks for a period (orders without cost rows, cost rows without or with negative Finished goods cost, orders without a run time, orders without supervisor or leader, orders outside effective dates, program codes that look like the same program, orders of machines not counted, confirmed-missing orders, production after the export date), each with count, Net Workloss, rows and where to fix; crew schedule coverage (gaps and overlaps of supervisors per shift and leaders on SLF01/SLF02 from 2026-08-01, same rules as order_personnel); CSV export. The crew schedule already keeps dated history (start/end per row; replacements and rotations end the old row and add a new one). Not done: a per-person assignment timeline view |
| 5 Data integrity, Cognos reconciliation | Implemented, tested (Phase 1b); visually checked with demo data, not yet against a real Cognos summary | Data › Reconciliation › Official summary: type the official totals (Finished goods cost, Pre-Lam as allocated or adjusted, Net Workloss, Unexplained, Workloss %, orders) and optionally paste a breakdown by date, machine or program. Compared with the application for the same period, same scope and formula; verdict separates source/scope differences from calculation differences and checks the typed rate against the typed amounts. Coverage card (days with production, newest export, last import, confirmed-missing orders). History with audit trail (migration 013, additive). Report footers now print data coverage and freshness for the period. Existing: missing-order review on import, Excel vs Studio order audit, snapshot history. Not done: import of the official summary from a Cognos file (typed or pasted only), per-shift breakdown |
| 6 Numerical and regional settings | Implemented, tested (Phase 1a) | Settings › Numbers & regional: region, decimal and thousands marks, currency written as symbol, code first or code last, custom symbol, negative amounts in parentheses, abbreviations on/off and letter case, decimals per kind (currency, percent, quantity, duration), 12/24 h, first day of the week, display currency with explicit rate, date and source (footnote on every report page), live preview. Applied through `utils/format.ts`, which already fed screens, charts, tables, report preview, PDF and CSV. Remaining: some chart axes write percentages by hand (`Math.round(v*100)%`), units of measure are not configurable, no per-report or per-chart override yet |
| 7 Master data | Implemented, tested (Phase 1c); merge flow visually checked in the browser build with a synthetic import | Settings › Master data › Programs: search, name/customer/notes, effective dates (orders outside them are flagged, never moved), archive/restore (history keeps counting), merge into another program with preview, reason, one-transaction move of orders, subprograms (same-code ones combined), investigations and actions, merge history and exact undo; imports of a merged code land on the survivor. Usage view (references by id and by code) for programs, machines, owners and departments; delete only when nothing refers to the record, with the removed row kept in the audit log. Machine effective dates. Migration 014 (additive). Not done: bulk edit, master data import/export, merge for machines (machines are referenced by code in productivity and crew tables) |
| 8 Downtime Classification Studio | Implemented, tested (Phase 2a); checked in the browser build with the Sep–Nov productivity files | Standardized reasons with every field of the specification (planned and OEE treatment independent), seeded examples, mapping of imported descriptions with bulk classification, retroactive or from a date, impact preview, history and audit, Unclassified queue (never assumed planned; counted as unplanned by the 2026-12-08 decision and reported). Downtime page follows it (Pareto by description or standardized reason). Migration 015 (additive; figures unchanged). Not done: per-machine mapping from the screen (supported by the data model and tests), icons as pictures |
| 9 Downtime analytics | Implemented, tested (Phase 3a); checked with the Sep–Nov files | Downtime analytics card: the KPIs of section 9, breakdown by description, standardized reason, category, department, machine, Six Big Losses or planned/unplanned with metric total duration, frequency, average duration or % of production time; frequency versus duration; machine × day heatmap; recurring reasons; drill-down to events or machine. Plus Pareto, trend, machines, matrix, shifts, programs (1.7.0) and the time waterfall (2b). Not done: event timeline per machine, shift heatmap |
| 10 Production time model | Implemented, tested (Phase 2b); checked in the browser build with the Sep–Nov files | Downtime › Where the time went: calendar → not recorded → scheduled → excluded → planned → availability → operating → performance → quality → productive, waterfall, proportional bars per machine, hours per day, checks and formulas; overlaps counted once, midnight split, untimed events keep their duration; performance and quality only from the OEE export. Matches approved Flame OEE availability within 0.01 pp on October. Not done: a shift calendar (none in the sources), event timeline per machine |
| 11 OEE Studio — calculation configuration | Partly implemented, tested (Phase 2c) | Targets (OEE, A, P, Q), performance-above-100 % display (never capped) and decimals by level (machine + program, program + class, stock item, program, machine, process, global) with inheritance, effective dates, history and audit; shown on Flame tiles and the time model. Not done: PPT definition switch for Flame OEE, production standards and ideal rates, rework, units, department level |
| 12–13 OEE visualization, loss analysis | Implemented in part, tested (Phase 3d); checked with the Oct files | Flame Productivity › OEE Studio: pillars as bars with OEE line, grouped bars, lines, OEE area, actual versus target; day, week or month; machines together or side by side on one scale; target line; smooth lines; choices kept per computer. Six Big Losses: measured stops by category from the classification and calculated speed and quality losses from the OEE export, never overlapping, with the export's availability loss reconciled (October: 397.0 h both). Program OEE: Flame Productivity › Programs (1.7.0). Not done: colors, label and axis customization per chart, shift comparison of OEE in the studio, investigation launched pre-filled |
| 14–15 Program Explorer and program dashboard | Implemented, tested (Phase 3b); checked with demo data | Program Explorer (Improve › Program Explorer): Program + Class or Program total, KPI cards, compact cards and list, search (program, class, PLM from the construction catalog), sort, filters (above target, open investigations), paging; each card: Workloss %, Net, FG cost, unexplained, good and affected qty, machines, main defect, target status, SVG sparkline of weekly Workloss %, trend, recurrence, open investigations, program-level downtime. Program profile: KPIs, weekly Workloss with target, machines, defects, production order concentration, program-linked downtime by reason, related investigations and actions. Not done: OEE per program, defect heatmaps, chart capture as evidence, bento layout |
| 16 Program Comparison Studio | Implemented, tested (Phase 3c); checked with demo data | Compare up to six Program + Class cards from the Explorer, or from a program profile its machines, shifts, classes, this period against the previous one, and before / after a countermeasure date. Absolute impact (Net, FG cost, unexplained, orders, produced) and normalized performance (Workloss %, unexplained %, Net per 1,000 produced, Net per order, affected share) in separate tables with one scale per row; weekly Workloss % on one scale, aligned by period start. Not done: synchronized filters across saved comparisons, export |
| 17 Program Validation & Handover | Implemented, visually validated (MTD) | Preserve |
| 18–21 TBP investigations, evidence, A3, Gantt | Partial | Investigations, actions and projects modules exist (form based). TBP workspace pending |
| 22 Report Design Studio | Partial | SVG and vector PDF engine with identities. New report types pending |
| 23 Material Studio | Implemented (2.0) | User presets, import/export and per-component overrides pending |
| 24–25 Background Studio, Immersive Industrial | Implemented; Obsidian WebGL visually validated | Artistic refinement pending |
| 26 Global UI/UX | Partial | |
| 27 AI Coach | Pending (phase 6) | |
| 28 Updater | Pending (phase 6) | Needs signing keys and distribution decision |

## Next steps (Phase 1, in order)

1. ~~Numerical and regional settings~~ (done, Phase 1a).
2. ~~Cognos summary reconciliation workspace~~ (done, Phase 1b).
3. ~~Master data lifecycle~~ (done, Phase 1c).
4. ~~Historical personnel assignment validation and data validation~~ (done, Phase 1d).

Phase 1 is complete.

## Phase 2

1. ~~Downtime classification and source mapping~~ (done, Phase 2a).
2. ~~Production time model~~ (done, Phase 2b).
3. ~~OEE calculation settings~~ (done in part, Phase 2c; see section 11).

Phase 2 is complete for the items above.

## Phase 3

1. ~~Downtime analytics~~ (done, Phase 3a).
2. ~~Program Explorer and program dashboard~~ (done, Phase 3b).
3. ~~Program comparison~~ (done, Phase 3c).
4. ~~OEE Studio visualization and loss analysis~~ (done in part, Phase 3d).

Phase 3 is complete for the items above.

## Themes and report headers (1.11.0, requested 2026-12-11)

- Twelve themes instead of sixteen. Retired because they repeated another theme's hue family, card and texture:
  Data Flow → Bento Analytics, Carbon Intelligence → Command Center, Frosted Industrial → Immersive Industrial,
  Midnight Neon → Aurora Analytics. A saved choice (style, report style, per-theme motion settings) moves to the
  replacement on load (`RETIRED_STYLES`, `public/theme-init.js`); nothing is deleted from the database.
- Report header redesign: text in a left column (title, period, context), artwork only on the right side of the band,
  one composition of a few large shapes anchored to the edge and fading toward the text. No tiled patterns.
  Continuation pages use a plain gradient band. Studio and Swiss headers are typographic (no motif).
- Tiled app backgrounds (grid squares in Field, Command and Blueprint, diagonal lines in Ember Slate) replaced by soft
  washes.
- CSS rules of the retired themes in `index.css` and `palettes.css` are left in place; they no longer match anything.

## In-app updates (1.11.0, spec §28)

- Settings › Updates: folder-based releases (`wms-update.json` + installer), stable/development channels, SHA-256
  check of a private staged copy, database backup, passive NSIS update with relaunch. See `docs/UPDATES.md`.
- Prepared but not done: code signing of releases (needs a key pair kept outside the repository; Luis to decide where).
- Tested: Rust unit tests (versions, channels, names, tampered installer, staging), manifest script tests. Not yet run
  on Windows: the installer launch and app exit (first real test is the update after 1.11.0).

## Phase 4

### 4a — TBP investigation workspace (done)

- Migration 017 (additive): `investigations.tbp_step` and `blocked_reason`; `investigation_tbp` (narrative JSON of
  steps 1, 2, 3, 7, 8, validated by `services/tbp/model.ts`); `investigation_causes` (Ishikawa entries, 5 Whys chains
  through `parent_id`, hypothesis/test/result; the database refuses `verified` without a result and a date); actions
  gain `kind` (action, containment, countermeasure, activity, milestone), `tbp_step`, `cause_id`, impact, effort, cost,
  risk, resources, baseline start/due and `standardized`. Existing investigations start at the step their status shows.
- Investigations › a row opens `/investigations/:id`: step rail (where the team is, which steps have content), then
  Clarify (with baseline trend), Break down (drill-down by 11 dimensions, Pareto with cumulative share, a reason per
  level, point of cause), Target (baseline vs target), Root cause (categories with engineering questions, Ishikawa,
  5 Whys, cause editor), Countermeasures (containment apart, root cause addressed, impact/effort/cost/risk, matrix),
  Implement (Gantt with baseline, planned vs actual, slip, overdue), Evaluate (before/after from data at the point of
  cause, projected/observed/verified savings apart, causality note, reopen), Standardize (standard updates,
  countermeasures standardized, lessons, approval). Narrative autosaves. Mark blocked keeps the status.
- One activity system: countermeasures and activities are actions (Action Tracker, notifications, action sheet).
- Cause categories are a setting (`tbp.categories`, default 6M with prompts); an editor for them is still to do.

### 4b — Historical Evidence Studio (done)

- Migration 018: `evidence` snapshots (payload = aggregated chart/table/KPI data, context = scope, filters, breakdown
  levels, calculation rules, active targets, classification timestamps, app and schema versions, newest import, top
  orders, and the recipe to rebuild it). A trigger makes the captured data immutable; a SHA-256 over data + context
  shows "Intact" or "Altered". Only title, annotation, step and investigation can change.
- Workspace › Evidence: capture the three-month baseline in one click (trend, split, defects, shift, downtime and OEE
  where there is data), capture any view, add measurements, compare two snapshots, see each snapshot as captured,
  rebuilt from today's data for the same period ("same as captured" or "data changed"), or live to today; export
  CSV/JSON; files (attachments) of the investigation.
- "Add to investigation" on Program Explorer (weekly Workloss), Downtime and Flame Productivity.
- Not yet: capture from Report Center pages.

### 4c — A3 Storyboard Builder (done)

- `/investigations/:id/a3` (A3 button in the workspace): the story assembled from the TBP steps, causes, work items and
  evidence, drawn with the report engine (same vector scene for preview and PDF) in any print theme, light or dark.
- Executive A3: one A3 landscape page, sections in two columns (reorder, hide, move left/right, choose the evidence
  chart per section). Content that does not fit is cut at a block or line and listed as overflow; text is never
  shrunk. Detailed report: the same sections flowing over A4 landscape pages, nothing cut.
- Investigations from before TBP show their root cause, containment, corrective and preventive text where the TBP
  steps are still empty.

### 4d — Activity tracking and Gantt (done)

- One activity system: Action Tracker rows now carry kind, TBP step, baseline dates and dependencies.
- Action Tracker › Gantt: group by investigation, TBP step, project, department, owner, priority, machine, program or
  type (collapsible); day/week/month scale and a custom date range; one time axis for all groups; baseline under each
  bar, actual finish tick, dependencies, milestones (critical = high priority), overdue in red, today line; active-only
  and baseline toggles.
- Working calendar (setting `activities.calendar`): working weekdays, holidays, and a rotation pattern (for example
  two-week blocks) with named blocks shown over the Gantt; non-working days shaded; working days in each bar's tooltip.
- Kanban: active only (hides closed lanes), empty lanes fold to a narrow strip (still a drop target), any lane can be
  widened; widths are shares of the page, so there is no sideways scrolling.

Phase 4 is complete for the items above.

## Phase 5

### 5a — Report Center: new reports (done)

- Seventeen reports in four groups. New: Rolling 28 Days, Program Report (13 weeks: KPIs vs target and prior period,
  weekly trend, machines, defects, downtime on its orders, largest orders, investigations, Program + Class detail
  cards), Program Comparison (2–6 programs, absolute and normalized), OEE Performance, Downtime Report, Productivity
  Report, Investigation Report (TBP steps and evidence), A3 Report (the A3 storyboard page; Excel/CSV carry the
  investigation data), Improvement Project Report.
- Reports read the repositories the screens use (Program Explorer, Program Comparison, OEE Studio, Downtime, TBP,
  Projects). Single-subject reports name their subject in the title. Preview, PDF, Excel and CSV share one model.
- The daily report already met section 22 (Rolling 28 Days first, then the day; machines, classes, priority programs,
  top defects, FL1/FL2 defect charts, Program + Class cards); unchanged.

### 5b — Report design per theme (done)

- Themes now change the composition of the KPI band, not only colours (`PrintIdentity.kpi`):
  - Swiss: four columns on one grid, no boxes, hairline separators, square colour keys.
  - Studio: Workloss % as a large focal panel; the other three as an editorial list with right-aligned values.
  - Ember Slate: Workloss % on a graphite slab with copper detail, wider than the three flat cards beside it;
    cards are flat warm surfaces with one short copper stroke (new card kind `ember`, replaces glass).
  - Immersive Industrial: technical frames (steel outline, amber corner ticks) on every card (`frame`).
  - Other themes keep the equal cards.
- Status colours stay semantic in every layout (above target is the theme's "over" colour, never the accent).
- Same data and numbers in all layouts; only placement changes. The interactive preview, PDF and image exports
  draw from the same scene, so they match.

### 5c — Material Studio (done)

- Component materials: navigation, header bar, input fields, filter panels, dialogs and sheets, chart tooltips, next
  to the existing cards, KPI tiles and secondary buttons. New overrides start at "Follow theme", so saved setups look
  the same until changed. Surfaces opt in with `data-surface`; rules in `styles/materials-components.css`.
- Readability floors: tooltips and dialogs never below 92% opacity, filter panels 90%, inputs 88%, navigation and
  header 72%. Inputs never blur. Low-power mode, forced colours and print drop blur and shadows.
- User presets: save the current setup (same name updates it), rename, duplicate (also from built-ins), delete; up to
  40. Built-ins stay read-only.
- Separate materials per theme (optional): each theme keeps its own material setup; switching theme loads it.
- Appearance profile files: export every appearance preference to JSON, import on another computer (apply all, or add
  presets only). Damaged or unknown entries are skipped one by one and listed. No production data in the file.
- Material quality: glass has a lit rim facing the light and a shaded rim opposite plus a sheen at the lit corner;
  liquid glass adds an accent caustic at the opposite corner (static CSS, not refraction); neumorphism has shorter
  blur and a visible border; brushed metal uses broad reflection bands instead of repeated stripes.
- PDF: new vector materials Soft matte and Brushed metal (no stripe pattern).
- The start-up script sets the same switches and light vectors as the app (test runs both and compares).

### 5d — Background Studio (done)

- Scene parameters: camera speed, camera height, scene scale, light direction, ambient light, reflections, atmosphere,
  particle density, depth of field, vignette, accent influence. Each background shows only the ones it uses; defaults
  keep the previous look. Vignette is a CSS layer over the background only; accent influence tunes the palette.
- Background presets: six built-ins (apply only what they name, so glass and opacity stay) and user presets
  (save, rename, duplicate, delete; up to 40). Appearance profile files now carry background settings and presets;
  custom media references are dropped from the file because the media stays on the computer it was imported on.
- Industrial Landscape (WebGL): cast shadows (second trace toward the light), wall-base occlusion, storage tanks,
  rooftop units, dock doors, a truck on the side road, lamp posts with light pools at night, glass and roof
  reflections, distance and ground haze. Still a conceptual campus, not a model of a real plant.
- Obsidian Flow (WebGL): replaced the rings with faceted volcanic-glass forms on a polished floor; studio softbox,
  strip and rim reflections, soft floor shadows, contact occlusion, floor reflections, haze.
- Material Flow: folded satin ribbons shaded from their slope against the light, no stroke pattern. Aurora: luminous
  curtains and low haze. Ambient Particles: depth layers with parallax, optional depth of field. Liquid Glass: caustic
  arc, light-driven sheen. Topography and Data Network follow scale and density.
- GPU resources: contexts are released on unmount (WEBGL_lose_context) and each configuration gets a fresh canvas;
  gallery thumbnails of the GPU scenes are drawn once, kept as images and their context released at once (cached).
  Settings now holds at most two live WebGL contexts (workspace and large preview).
- Visual checks were done in headless Chrome with SwiftShader; real GPU performance on the plant computer is not
  measured yet.

### 5e — Immersive Industrial workspace (done)

- Compact control-room header: page name at the left with an amber position mark, steel baseline, 60 px instead
  of 76 px. Rail and dock mark the current page with an amber line instead of a filled pill.
- Filters sit in one instrument strip. Panels are translucent graphite with a steel hairline and the same short
  amber top mark as the printed reports; the scene reads through with a blur (off in low-power mode). KPI tiles
  carry their own colour bar and anchor the reading at the bottom, so tall tiles have no dead band.
- Steel dashed chart grid, tighter frame spacing. All rules are scoped to the theme (`styles/immersive-industrial.css`);
  explicit Material Studio choices still win.

### 5f — Global UI/UX (done for the items below)

- Production Orders search: preloaded, searchable values for Order, Stock Item, Program, Flame Setup, Program
  Nameplate, PLM Code, Machine and Class (values follow the active filters). Nameplate and PLM come from the retained
  Cognos rows ("Program", "PPS - Program"); an order matches when any of its rows carries the value. The free-text
  search also covers machine and class.
- Analysis choices are kept when moving between modules and back (session only): Program Explorer search, sort,
  toggles and comparison picks; Flame Productivity program, trend metric and grain, pillar view, shift grouping;
  Analytics Pareto dimension, heatmap mode, defect grouping, personnel metric; Downtime scope, metric and grain;
  Productivity month pickers. Global filters were already kept.
- Program names on program cards wrap to two lines with the full name on hover; other cut names (machines, PLM,
  investigations, actions, projects, dashboard widgets) show the full text on hover. Investigations listed in a
  program profile open their workspace directly.

## Phase 6

### 6a — Manufacturing Coach, local (done)

- Works without any AI provider or Internet: every finding is computed on this computer from the same repositories
  and formulas as the pages (`services/coach`).
- Plant findings (Overview and Flame Productivity, "Coach" button): Workloss % change against the previous period
  of the same length, split exactly by machine and program (contributions add up to the change); unusual days
  (median + 3 robust σ of the last 90 days); defects among the ten costliest in 3 of the last 4 weeks; how many
  programs carry 80% of the positive loss; programs above target 3 of 4 weeks with no open investigation; Flame OEE
  weakest factor per machine and the largest of the Six Big Losses.
- Investigation review (workspace rail "Coach"): completeness per step and the gaps found, evidence that would
  strengthen each step, root-cause questions made specific to the scope and the empty cause categories, 5 Whys check
  (short chains, supported causes without a test, root causes not verified), countermeasure review, effectiveness
  check, and drafts (problem statement from the recorded scope figures, executive summary).
- Every statement is labelled Observed, Calculated, Association, AI hypothesis or Verified. The local coach only
  produces Observed, Calculated and Association.
- Writes: only inserting a draft into a text field (problem statement and similar), on the user's click; a field
  with text asks Replace / Add below / Cancel. The coach never changes cause status, steps, approvals or closure.

### 6b — AI Coach with a language model, optional (done)

- Off by default (Settings › AI Coach). The app and the Coach findings work without it and without Internet.
- Provider-independent: OpenAI-compatible format (OpenAI-style gateways, Ollama, LM Studio, vLLM) and the Anthropic
  Messages API. Templates for Ollama and LM Studio on this computer, Anthropic and any OpenAI-compatible service.
- The webview never reaches the network (CSP unchanged) and never sees a key: requests go through the Rust command
  `ai_complete` (ureq with rustls), keys are stored in Windows Credential Manager (`keyring`). HTTPS only, plain
  HTTP only to localhost / 127.0.0.1 / ::1; external hosts refused unless "Allow providers outside this computer".
- Data sharing: "Review what will be sent" shows the items (tick what to include, each labelled by basis) and the
  exact text; external providers need a confirmation tick on every request. Redaction (on by default) replaces
  program codes and names, people (owners, supervisors, leaders), the plant name and order numbers with aliases and
  puts them back in the answer locally.
- Fixed rules sent with every request: label statements observed / calculated / association / hypothesis, never
  call a cause verified, never invent figures, keep aliases.
- Cost: user-entered prices per provider; monthly limit checked before each request with the worst-case cost;
  actual token counts used when the provider reports them.
- Log (migration 19, `ai_requests`, additive): every sent, failed or blocked request with the exact prompt, its
  SHA-256, the answer, tokens and cost. Viewable and clearable in Settings.
- Answers are shown as AI hypotheses; copy, or insert into an investigation text field on the user's click (same
  Replace / Add below confirmation). Nothing else is written.
- Library crate type is now `rlib` only (staticlib/cdylib were for mobile targets; the Windows DLL exceeded the
  export limit with the TLS client).
- Tested: Rust request building, parsing, endpoint rules and a full request against a local test server (OpenAI and
  Anthropic formats, error handling); TypeScript redaction, cost limit, blocking paths and logging. Not tested against
  a real external provider or a real Ollama install (no key or model in this environment).

### 6c — Signed updates (done)

- Release manifests are signed with an Ed25519 release key; the app (1.14.0 and later) installs only manifests whose
  signature matches the public key compiled into it. The signed text covers product, version, channel, installer
  name, SHA-256, date, database version and notes. The private key stays outside the repository on the build
  machine. Cross-checked: a manifest signed by the Node release script verifies in Rust.
- Manifests now say which database version the release migrates to; the update card says whether the database
  changes (a backup is always made first).
- docs/UPDATES.md: release key handling, what to do if it is lost or leaked, recovery.
- 1.13.0 installs 1.14.0 normally (it ignores the new fields); the signature rule applies from 1.14.0 on.

### 6d — Performance (done)

- The spreadsheet library (SheetJS, about 410 KB) left the start-up bundle: the personnel import only reads text
  files and now uses a text-only parser (`services/import/parse-text.ts`); SheetJS loads when a workbook is opened.
- Libraries in their own chunks (charts, React, motion). Start-up JavaScript went from about 2.24 MB in one file to
  about 1.5 MB in several; no chunk is over the 1.5 MB warning.
- Every module was opened in the built app (browser preview, demo data) with no page errors.

### 6e — Regression and release 1.14.0 (done)

- `docs/REGRESSION.md` maps each acceptance criterion of section 30 to the tests that check it (or the manual check
  where only the built app can show it) and lists the release steps.
- Final run: TypeScript clean; 482 tests passed, 7 skipped (real-data tests included); Rust 20 passed; 2,427 logged SQL
  statements prepared against a database built by all 19 migrations with only the deliberate error test failing.

### 1.14.1 — Coach corrections after a review on the plant computer (done)

Reviewed on the plant computer (Overview, Report Center, Flame, investigations). Totals agreed between Overview,
Report Center and the Coach, and the Flame Coach agreed with the Flame page. Three Coach problems were found and fixed:

- Investigation completeness used its own work counts and missed "action"/"milestone" activities; it now calls
  `workCounts` from `tbp.repo`, the same as the step rail (`features/tbp/doc.ts`).
- "Above target" counted Monday-week buckets over 28 days (up to 5 weeks); it now starts on the Monday three weeks
  before the period end's week, so there are exactly 4 buckets, and the card states the dates.
- The OEE finding now states the OEE export's run-date span and says "data through …" when it ends before the period.
- Tests: 485 passed, 7 skipped (3 new in `tests/coach.test.ts`; the step-count test fails on the old code).

### 1.14.2 — Popovers in a top layer (done)

- Reported on the plant computer: the Classes list on Program Investigation opened under the Construction catalog card
  (Immersive Industrial: the filter strip and the cards both use backdrop-filter, so each is its own stacking context
  and the later card paints over the list whatever its z-index).
- `components/ui/popover.tsx` now portals the panel to a fixed, zero-size layer on <body> (z 55: above sheets 40 and
  dialogs 50, below toasts 60), positioned from the trigger's rect, flipped upward when there is more room above,
  clamped to the window, and re-measured on scroll, resize and panel size changes. The layer copies
  `data-surface="filters"` so filter-panel materials still apply. Outside clicks are detected through React's event
  path, so a popover opened from another popover's panel does not close its parent.
- Checked in Chrome with blur on: the old code leaves the panel under the card (elementFromPoint), the new one puts it
  on top; choose/keep open, outside click, Escape, glass material and upward flip checked. 485 tests passed.

### 1.15.0 — Month-to-date productivity snapshots (done)

- `validate.ts`: `monthToDate(start, end)` gives YYYY-MM for day 1 up to an earlier day of the same month; the
  evaluation's `periodKey` is the full month or the month to date, and `partialMonth` marks the latter.
- `outranks(a, b)` decides which file of a source and month is active: full month over month to date, longer month to
  date over shorter, then the later download (the previous rule). Used by the importer and by scope confirmation.
- Snapshots table labels a month to date "Month YYYY · to D".
- Test: activation, longer replaces shorter, shorter later download is superseded, full month replaces, a late month to
  date never replaces the full month, one active snapshot. 486 tests passed.

### 1.16.0 — MORI Phase A, classic A3, four themes, suggestions batch (done)

- Report Center: report kinds reduced to daily, weekly, monthly, rolling 28, executive, oee, downtime, productivity
  and a3; builders and pickers of the removed eight deleted; actions() and projects() kept for the Executive Summary.
- Themes: STYLES = immersive-industrial, frosted, glass, studio; retired styles map to the nearest (appearance.tsx,
  theme-init.js); CSS of retired themes pruned. Frosted: own tokens (styles/frosted.css) and the `frost` canvas
  renderer (seeded fir sprays in three blurred depth layers, cached offscreen). Immersive Industrial: dusk shader with
  per-floor window grids, halos and emissive light through fog; Doto (OFL, bundled) for the hero figure.
- A3 (services/a3/compose.ts): seven sections with fixed labels 1, 2, 3, 4, 4-x, 5, 6; legacy storyboard keys mapped;
  evidence slots (current = trend + breakdown, results); wrapped tables (gridBlock), why-why chain, checklist, callouts;
  last section of each column stretched to the sheet foot. TbpHeader.updatedAt (latest of investigation and narrative,
  local date); clarify.manager / supervisor and standardize.nextChallenge added to the narrative schema (optional).
- Data freshness (features/filters/DataFreshness.tsx) in the top bar; productivityFreshness() in productivity.repo;
  AutoImportOnStart with setting productivity.autoImport (default true).
- Six Big Losses `other` split (unclassified / no category / speed-or-quality measured stops); classification filter.
- Coach: Insight.starts (CoachStart) for opportunities, recurring defects, concentration and kpi-change; InsightCard
  button opens the existing Start investigation form. completeness() limited to steps up to the team's next step plus
  problems with existing work.
- Evaluate: services/tbp/evaluate.ts savingsEstimate (per week, × 52, warnings under 4 weeks, < 10 orders, overlap).
  model.missingFoundations() drives the step 5+ warning and the move confirmation.
- MORI Phase A (src/features/assistant): character (modular SVG, skins, 17-state expression library), animation
  controller (blinks, gaze, pause; CSS variables, no per-frame React work), AssistantProvider (prefs in setting
  assistant.preferences + local copy, signals, sleep), companion and panel in the shell, Settings › Assistant Studio
  with playground. Phase B integration points: context.ts (AssistantContext), useAssistantSignal, insights.ts
  (AssistantInsight, shouldNotify).
- Not done in Phase A: a three-quarter design study, speech bubbles, notification history, behaviour modes, the local
  insight engine, scoped memory and AI conversation (Phases B to D). Memory use over repeated navigation was not
  measured. Checked visually in Chrome (headless) only, not yet on the plant computer.
- Tests: 500 passed, 7 skipped (new: tests/mori.test.ts, tests/tbp-foundations.test.ts, Other stops split, freshness,
  Coach starts, A3 legacy storyboard).

### 1.17.0 — MORI Phase B: local intelligence (done)

- services/assistant/rules.ts: runRules(EngineInput) → insights + ActionReview; 25 rules in five groups (RULES), each
  insight with rule id, origin, module, entity, range, scope, trigger, evidence, explanation, next step, link and an
  FNV-1a fingerprint of its numbers. Plant rules reuse services/coach/plant (no second calculation engine) on the whole
  plant, 28 days to the latest complete production day. Failing rule groups are logged and skipped.
- services/assistant/notes.ts: NoteRecord per insight id, syncNotes (new / changed fingerprint resets read, reviewed,
  dismissed / gone → resolved), nextNote (mode threshold, disabled rules, cooldown via shouldNotify, quiet), unreadCount.
  Persisted in setting assistant.notes (max 300) plus a local copy.
- preferences: mode, moduleModes (route ids, 'hidden'), minSeverity, disabledRules, cooldownHours, deadlineDays, dnd,
  snoozeUntil; modeFor() and noteThreshold().
- AssistantEngine (react-query, staleTime 10 min, refetch on focus and every 30 min, disabled during imports);
  companion badge and note; panel tabs Findings / Action review / History / This page; Assistant Studio Behaviour and
  Checks.
- Tests: tests/assistant-engine.test.ts (11). 511 passed, 7 skipped. Visual check in Chrome (headless) with demo data:
  note on Overview, panel scrolled to the finding, action review.
- Not done yet (Phases C to E): step-by-step engineering coach inside each TBP step beyond the existing Coach,
  scoped memory, AI conversation, tool registry and confirmations for drafts, three-quarter design study.

## 1.18.0 — design system recovery, visual A3, Appearance studio

- Checkpoint tag `checkpoint-before-design-refactor-2026-12-14` before any change. Commit 371701e reverts the theme
  reduction (8a78d8d) without discarding later work: STYLES has 24 ids, RETIRED_STYLES is empty, BACKGROUNDS has 11.
  Signature themes are generated by scripts/signature-themes.py into src/styles/signature-themes.css (contrast enforced:
  inks 4.5:1, marks 3:1); print reads that file too (identity.ts, vite test css include).
- A3 (services/a3/compose.ts): A3_SECTIONS in TBP order with phase; LEGACY_KEY maps the 11- and 7-section keys;
  `a3.grid: 4` marks column choices made on the four-column sheet (older two-column choices stay stored, not applied).
  Visual blocks: gapBlock, chainBlock, targetPathBlock, 4M grid with drawn marks (mark/legendBlock/markCol),
  whyChainBlock, evaluation grid from `TbpData.evaluation` (keyed by action id, optional), ganttBlock (weeks per month,
  splits across pages), resultBarsBlock. Step 5 EvaluationMatrix in features/tbp/WorkSteps.tsx.
- Appearance: ChartTuningSchema, seriesMode, colors {accent, series, presets} (all optional with defaults), ACCENTS
  'custom', BAR_STYLES 'track', LINE_STYLES 'step'. applyChartTuning (data-chart-* and --chart-line-w / --chart-fill,
  read by styles/chart-tuning.css, Custom chart mode only) and applyCustomColors (style#wms-custom-colors plus a local
  copy wms.customColorsCss painted by theme-init.js). resetSection() per section keeps presets.
  custom-colors.ts: normalHex, accentTokens, checkColors (mode in use), customColorCss, COLOR_PRESETS.
- Settings: AppearanceSettings tabs (remembered in wms.appearanceSection), AppearancePreview, ColorStudio, ChartStudio
  tuning. Print: barMark 'track' with rail, linePath/stepPath.
- Tests: tests/appearance-studio.test.ts (preference resolution, theme switch independence, section resets,
  theme-init parity, custom colour CSS and checks, step path), A3 tests updated. 525 passed, 7 skipped.
- Pending validation on Windows/Tauri: 1366×768 and 125% scaling, WebView2 colour input, installer update from 1.17.0.
- Not done: Typography section (no type settings exist yet), per-chart overrides beyond the existing chart menus.

## Known issues

- A Tauri development build cannot be run in this cloud workspace; installed-build checks (CSP media, WebGL) need the plant computer.
