# Release notes

## 1.18.2 ? 2026-12-17 (Daily Workloss hotfix)

- Excluded Class R from daily priority programs, program review, class breakdown and machine program rankings.
- Official Workloss totals and historical data remain unchanged.
- Fixed TypeScript compilation errors.
- Synchronized dependency lock files.
- No database migrations or updater security changes.

## 1.18.1 — 2026-12-15 (Daily Workloss machine program ranking)

- Loss drivers: the Daily Workloss report includes the Top 3 positive Net Workloss program/class groups on each existing Flame 1, Flame 2 and Bake machine card, below its included defects. Same report date, filters and configured machine attribution; no plant-wide priority threshold.
- Preview and exported PDF share the same single-page layout; full program names and amounts remain in the data view and tabular exports.
- No database migration, updater/security change or change to official Workloss totals, formulas or other report kinds.

## 1.18.0 — 2026-12-14 (branch `manufacturing-expansion`, every theme back, visual A3, Appearance studio)

- **All themes are back**: the 16 earlier ones (Glass, Studio, Field, Data Flow, Swiss, Bento, Command, Frosted,
  Verdant, Carbon, Aurora, Blueprint, Ember Slate, Dune, Midnight Neon, Immersive Industrial) plus eight new signature
  themes with designed light and dark variants: Obsidian, Nordic, Ultraviolet, Porcelain, Deep Ocean, Eucalyptus,
  Cobalt and Ember. A theme saved earlier opens as it was.
- **All backgrounds are back**: Aurora, Topography, Material Flow, Data Network, Liquid Glass, Obsidian Flow (GPU with
  Canvas fallback), Ambient Particles, Frost, Industrial Landscape, Static and Custom media. A theme only suggests its
  background; it never switches it on by itself (Frosted no longer turns the frost scene on).
- **Visual A3** in the order of the paper TBP sheet, four columns: background and steps 1-3 (gap chart today vs
  target, the breakdown as a funnel to the point of cause, now-to-target path), the 4M root cause table judged with
  drawn ○ △ ✕ marks plus the why chain, countermeasures with an evaluation matrix (safety, quality, productivity, cost,
  judgment) and the week plan (W1-W5 per month, filled diamond when done, open while pending, a line for today), and
  results (before, target, after) with standardization, yokoten and hansei. Each step has a header band coloured by
  phase. The evaluation is entered in step 5 of the investigation.
- **Settings › Appearance as a studio**: Themes, Colors, Materials, Charts, Backgrounds, Layout and Reports & PDF one
  at a time, a live preview made of the app's own components, a reset per section and Reset all with confirmation.
- **Custom colours**: brand accent and five data series by HEX or colour picker, contrast checks, the eight signature
  palettes as presets and your own saved presets. Above-target, good, warning and missing keep their meaning.
- **Chart Studio**: Track bars and Step lines (screen and PDF), plus line width, bar radius, width and opacity,
  gridlines, area fill, target line, markers and tooltips for Custom mode. Follow theme keeps your values for later.
- No database change (schema 19). Workloss formulas, imports and totals are unchanged.

## 1.17.0 — 2026-12-14 (branch `manufacturing-expansion`, MORI watches the plant and the follow-up)

- **MORI now checks on its own**, with local rules on this computer (no AI, nothing sent anywhere): plant Workloss %
  against target, programs above target, a rise against the previous period, unusual days, recurring defects,
  concentrated losses, one order with a large share; Workloss or productivity reports behind; unclassified downtime,
  missing standard hours and suspicious OEE values; overdue, unowned, blocked or due-soon actions, completed actions
  without evidence and completed countermeasures whose effect was never checked; investigations without a baseline,
  past step 4 without a verified root cause, countermeasures without a cause, results without standardization, and
  investigations that have not moved for three weeks. Each finding says which rule, what scope and period, why it
  showed, which records, and the next step.
- **Short notes, not interruptions**: a count on MORI's avatar and, depending on the mode, one short note at a time
  (Show, Later, Dismiss). Notes wait while you type, while a dialog is open, during an import and while the window is
  hidden. An unchanged finding is not announced again within the cooldown (1 day by default); new numbers make it new.
- **Modes**: Silent, Observer, Coach (default) and Proactive, per module if you like (by default more help in
  Investigations and Actions, Observer in Reports, Silent in Settings), plus snooze, do not disturb, a severity floor
  and a switch for each rule (Settings › Assistant Studio › Behaviour and Checks).
- **MORI's panel**: Findings (mark reviewed, dismiss), Action review (open, in progress, blocked, pending verification,
  verified effective, not effective, with the overdue and due-soon lists: completed is not the same as effective),
  History, and the Coach for the page's own period and filters.
- Checks run a few seconds after the app opens, when you come back to it, every 30 minutes and on "Check now"; they
  read the database and never change a record.
- No database change (schema 19). Workloss formulas and totals are unchanged.

## 1.16.0 — 2026-12-14 (branch `manufacturing-expansion`, MORI, classic A3, fewer themes)

- **MORI**, the app's companion: an original robotic owl (Manufacturing Observation & Root-cause Intelligence). It
  sits in a corner on every page (compact face by default; full body or hidden in Settings › Assistant Studio) and
  steps aside while a dialog or side panel is open. Click it or press Ctrl Shift M for its panel: what it is looking at
  (module, period, filters, how current the data is) and the Coach findings for that scope, or, inside an
  investigation, links to its Coach and A3. Its expression follows what is really happening (analyzing while an import
  or the checks run, warning when there is something to act on, verified when nothing stands out) and every state is
  also written in words. Everything runs on this computer; nothing is sent anywhere.
- **Settings › Assistant Studio**: name, skin (Industrial, Data Intelligence, Kaizen, Titanium, Obsidian, Adaptive),
  accent light, presentation, size, corner, animation switches (intensity, eyes that follow the pointer, head and wing
  movement, celebration, static mode, pause when unfocused) and a playground with every state, skin and size.
- **A3 in the classic one-sheet structure**: 1 Background, 2 Current state, 3 Target, 4 Analysis on the left;
  4-x Hypotheses and go-see, 5 Countermeasures and plan, 6 Result and next challenge on the right. Header with owner,
  manager, supervisor, update date and status (manager and supervisor are new fields in the A3 storyboard). The plan is
  one table with who, a timeline bar and status; hypotheses show Confirmed, Supported, Open or Ruled out. New field
  "Next challenge" in Standardize. Storyboards arranged with the earlier eleven sections still open.
- **Report Center**: the eight reports not in use are gone (28-Day Program Trend, Program Report, Program Comparison,
  Investigation Report, Investigations, Actions, Improvement Project Report, Projects). The Executive Summary keeps its
  actions and projects appendix.
- **Four themes**: Immersive Industrial, Frosted, Glass and Studio. Frosted is back with an original frosted-forest
  background (drawn, not a photo). Immersive Industrial's scene is now a dusk view with lit windows, and its headline
  figure uses a dot-matrix face. A saved retired theme opens as the closest of the four. Advanced material and print
  options are folded away until needed.
- **Data through … on every page**: a dot in the top bar says how current the Workloss and productivity data are
  (green, amber, red), with the dates and an import button behind it.
- **Productivity import when the app opens** (desktop, once per session, can be turned off in Settings › Productivity
  sources). Files already imported change nothing.
- **Other stops** in Six Big Losses now says how much is unclassified descriptions and how much is reasons without a
  Six Big Loss category, with links to classify them; Downtime classification has a "No Six Big Loss" filter.
- **Start an investigation from the Coach**: findings about programs above target, recurring defects, concentrated
  losses and the program that moved Workloss most offer to open the Start investigation form filled in.
- **Investigations**: Evaluate estimates savings from before and after Net Workloss per week and warns about short
  periods, few orders or overlapping periods. From step 5 on, the workspace warns when there is no problem statement or
  no verified root cause, and moving the team forward asks first. The investigation Coach lists what is missing up to
  the next step and only counts the rest.
- No database change (schema 19); new values are stored in the existing settings and investigation narrative. Workloss
  formulas and totals are unchanged.

## 1.15.0 — 2026-12-14 (branch `manufacturing-expansion`, current month of productivity)

- **The current month counts before it closes.** A productivity file from day 1 up to a day of the same month
  (a "month to date", for example Dec 1 to Dec 13) is now imported as that month's data instead of being held for
  review. A longer month to date replaces a shorter one, and the full month replaces any month to date when it
  arrives; a month to date never replaces the full month. Only one file per source and month counts, so nothing is
  counted twice; replaced files stay as superseded for audit.
- Productivity Data shows a month to date as "December 2026 · to 13".
- Pairs with Cognos Data Manager V15, which downloads OEE and Machine Run Details from day 1 to yesterday once a day.
- No database change (schema 19). Calculations and formulas are unchanged; files that are neither a calendar month nor
  a month to date are still held for review.

## 1.14.2 — 2026-12-14 (branch `manufacturing-expansion`, dropdowns above cards)

- **Dropdowns no longer hide behind cards.** With glass materials (blur), each surface draws in its own layer, so a
  list opened from the filter strip (Machines, Programs, Classes, Personnel, Defects) could end up under the next card,
  as on Program Investigation with Immersive Industrial. Lists now open in a top layer, anchored to their button: above
  cards, side panels and dialogs, below notifications. They open upward when there is no room below, stay inside the
  window, follow scrolling, and keep the material chosen for filters.
- No database change (schema 19). Calculations and formulas are unchanged.

## 1.14.1 — 2026-12-14 (branch `manufacturing-expansion`, Coach corrections from the review with plant data)

- **Investigation Coach**: counts finished steps the same way as the step list on the left. Before, activities of
  type "action" or "milestone" were not counted, so the Coach could say "0 of 8 steps complete" while the list
  showed Implement as done.
- **Programs above target**: now uses exactly the last four Monday-to-Sunday weeks (the week of the period end and the
  three before it). Before, a 28-day window could touch five weeks, so "3 of 5 weeks" appeared under a title about
  four. The card names the dates it used and lists up to 8 programs, then says how many more there are.
- **Flame OEE in the Coach**: says which days the OEE export covers. When the export ends before the period (for
  example, the OEE export stops two weeks before the Workloss data), the title says "data through …".
- No database change (schema 19). Calculations and formulas are unchanged.

## 1.14.0 — 2026-12-12 (branch `manufacturing-expansion`, Phase 6: Coach, signed updates, release)

- **Manufacturing Coach**: a "Coach" button on the Overview and Flame Productivity, and a Coach view in each
  investigation. It works without AI and without Internet: every check runs on this computer with the app's
  formulas.
  - Plant: why the Workloss % changed, split exactly by machine and program; unusual days; defects that keep coming
    back; how few programs carry most of the loss; programs above target with no investigation; the weakest OEE
    factor.
  - Investigation: what is missing step by step, evidence that would help, root-cause questions for the scope, a
    5 Whys check, countermeasures and effectiveness to review, and drafts of the problem statement and summary.
  - Every statement says what it is: observed, calculated, association, AI hypothesis or verified.
  - A draft goes into a field only when you click Insert, and asks before replacing text. The Coach never verifies
    causes, moves steps, approves or closes anything.
- **AI Coach, optional** (Settings › AI Coach, off by default):
  - Use a model on this computer (Ollama, LM Studio) or, if you allow it, an external provider (Anthropic or any
    OpenAI-compatible service).
  - Before anything is sent you see the exact text and choose what to include. External requests need your
    confirmation every time.
  - Names, program codes and order numbers can be replaced by aliases before sending; they are put back in the answer.
  - API keys stay in Windows Credential Manager. A monthly spending limit applies, and every request is logged with
    what was sent and what it cost.
  - Answers are labelled as AI hypotheses.
- **Signed updates**: from this version, in-app updates install only releases signed with the release key. The update
  card says whether the database will change.
- **Faster start**: the spreadsheet library loads only when a workbook is opened, and the app code is split into
  smaller files.
- Database: migration 19, additive (AI request log). A backup is made automatically before it runs, and the in-app
  update makes another one before installing. Calculations and formulas are unchanged.

## 1.13.0 — 2026-12-12 (branch `manufacturing-expansion`, Phase 5: design studios)

- **Report Center**: seventeen reports in four groups. New: Rolling 28 Days, Program Report (13 weeks), Program
  Comparison (2–6 programs), OEE Performance, Downtime Report, Productivity Report, Investigation Report, A3 Report and
  Improvement Project Report. Preview, PDF, Excel and CSV come from one model.
- **Report design per theme**: the KPI band changes composition, not only colour.
  - Swiss: ruled columns without boxes.
  - Studio: one large focal value with an editorial list.
  - Ember Slate: a graphite lead panel with copper detail.
  - Immersive Industrial: technical frames.
- **Material Studio**:
  - Navigation, header, input fields, filter panels, dialogs and chart tooltips can each take their own material.
  - Your own presets: save, rename, duplicate, delete.
  - Optional separate materials per theme.
  - Export and import an appearance profile file (also carries background settings).
  - Glass gets lit and shaded rims, neumorphism keeps a visible border, and brushed metal has no stripe pattern.
  - Two new PDF materials: Soft matte and Brushed metal.
- **Background Studio**:
  - Scene controls where they apply: camera, scale, light direction, ambient light, reflections, atmosphere,
    density, depth of field, vignette and accent influence.
  - Built-in and your own background presets.
  - New faceted Obsidian scene.
  - The Industrial campus has shadows, tanks, lamps, reflections and haze.
  - Satin Material Flow, aurora curtains, depth-layered particles.
  - GPU contexts are released when not needed, and the gallery shows still images.
- **Immersive Industrial**:
  - A compact control-room header.
  - Amber position marks in the navigation.
  - Filters as one strip.
  - Translucent graphite panels with the report's amber mark.
  - KPI tiles with the reading at the bottom.
- **Production Orders search**: preloaded values for Order, Stock Item, Program, Flame Setup, Program Nameplate, PLM
  Code, Machine and Class.
- Analysis choices (sorts, groupings, metrics, months) stay as you left them when you move between modules.
- Long program names wrap, with the full name on hover.
- Database: no migrations in this version. Calculations and formulas are unchanged.

## 1.12.0 — 2026-12-12 (branch `manufacturing-expansion`, Phase 4: continuous improvement)

- **TBP investigation workspace**: an investigation opens as the eight Toyota Business Practices steps.
  - Clarify the problem, with the baseline trend.
  - Break it down by machine, program, class, shift, defect, week and more, with the reason for each choice.
  - Set the target.
  - Analyze the root cause with categories and engineering questions, Ishikawa and 5 Whys. A cause is "verified" only
    with a test result and a date.
  - Countermeasures, with containment kept apart and an impact/effort matrix.
  - Implementation, with a Gantt and planned versus actual.
  - Evaluation of before and after. Projected, observed and verified savings are kept apart.
  - Standardization.
  - Everything saves as you type. An investigation can be marked blocked without changing its status.
- **Evidence**: snapshots of charts with their period, filters and calculation rules.
  - They never change when new data is imported, and each is marked Intact or Altered.
  - A three-month baseline in one click, measurements, before/after comparison, rebuild from today's data, CSV/JSON.
  - "Add to investigation" on Program Explorer, Downtime and Flame.
- **A3 storyboard**: the whole story on one A3 page, or as a detailed report, exported to PDF in any theme.
  - Sections can be reordered, hidden or moved between columns.
  - If something does not fit, it is cut and the A3 says what was cut; text is never shrunk.
- **Activities**: countermeasures and activities are actions in the Action Tracker.
  - New Gantt view, grouped by investigation, step, owner, machine and more, with baseline, dependencies and
    milestones.
  - Working calendar with holidays and shift rotation blocks.
  - The Kanban can show active lanes only, fold empty lanes and widen any lane.
- Database: migrations 17 and 18, additive only (new columns and tables; nothing removed or rewritten). A backup is
  made automatically before they run, and the in-app update makes another one before installing.

## 1.11.0 — 2026-12-11 (branch `manufacturing-expansion`, report design and updates)

- **Updates from inside the app** (Settings › Updates): choose a folder (this computer or a shared drive); new
  versions placed there are offered with their notes and installed with one button. The installer is checked against
  its release file, the database is backed up, and the app closes, updates and opens again. Optional check at start-up.
  This is the last version you install by hand.
- **Report headers redesigned** (Report Center, every theme): title, period and context together on the left; the
  theme's artwork on the right only, a few large shapes that fade out before the text. No more shapes pasted over the
  date or tiled patterns. Continuation pages use a clean band; dark reports use deeper colours.
- **Twelve themes instead of sixteen**: Data Flow, Carbon Intelligence, Frosted Industrial and Midnight Neon repeated
  other themes. If you used one, the app opens in the closest one (Bento, Command, Immersive Industrial, Aurora).
- **No grid or striped backgrounds** in Field, Command, Blueprint and Ember Slate: soft colour washes instead.
- No database migration. Calculations unchanged.

## 1.10.0 — 2026-12-11 (branch `manufacturing-expansion`, Phase 3)

- **Downtime analytics** (Downtime): the KPIs of the specification (total, planned, unplanned, counted in OEE, excluded,
  average and longest event, most affected machine, most frequent and highest-impact reason, production time lost);
  breakdown by description, standardized reason, category, department, machine, Six Big Losses or planned/unplanned,
  measured as total duration, frequency, average duration or % of production time; frequency versus duration;
  machine × day heatmap; recurring reasons. Bars open their events.
- **Program Explorer** (Improve › Program Explorer): Program + Class or Program total as KPI cards, compact cards or a
  list, with weekly Workloss % sparklines, trend, target status, recurrence, main defect, machines, quantities, open
  investigations and the program's own downtime; search (also PLM codes), sort, filters. A card opens the program
  profile: weekly Workloss with target, machines, defects, production order concentration, downtime by reason, related
  investigations and actions.
- **Program comparison**: up to six cards side by side, or a program's machines, shifts, classes, this period against
  the previous one, and before / after a countermeasure date. Absolute impact and normalized performance (per dollar,
  per 1,000 produced, per order) apart, on shared scales.
- **OEE Studio** and **Six Big Losses** (Flame Productivity): five chart modes, day/week/month, machines together or
  side by side, target line; losses measured from classified stops and calculated from the OEE export, never overlapping.
- No database migration. Workloss figures and the approved Flame OEE formula are unchanged.

## 1.9.0 — 2026-12-11 (branch `manufacturing-expansion`, Phase 2)

- **Downtime classification** (Settings): standardized reasons with planned or unplanned and, separately, how they
  count in OEE (availability loss, performance loss, or excluded from planned time), Six Big Losses category,
  department, owner, machines, processes, dates, color. Every imported DownTime description can be mapped to one,
  several at a time, for every date or from a date, with an impact preview and history. New descriptions wait in an
  Unclassified queue and are never assumed planned. End Of Shift and Break keep the 2026-12-08 decision, so no figure
  changes until you classify something. The Downtime page follows the classification (Pareto by description or by
  standardized reason) and shows the unclassified hours.
- **Where the time went** (Downtime): calendar → scheduled → planned → operating → productive time per machine and for
  the selection, with waterfall, proportional bars, hours per day, checks (overlapping events, events past the period,
  events over 24 h, unclassified downtime, machines without standards, performance above 100 %) and the formula of
  every metric. Overlaps are counted once; performance and quality only where the OEE export gives them.
- **OEE calculation** (Settings): targets for OEE, availability, performance and quality, how to show performance
  above 100 % (never capped) and decimals, by machine + program, program + class, stock item, program, machine,
  process or globally, with effective dates and history. Flame Productivity tiles show the target and the gap.
- Database migrations 015 (downtime classification), 016 (OEE settings), additive; automatic backup before them.
  Workloss figures and the approved Flame OEE formula are unchanged.

## 1.8.0 — 2026-12-11 (branch `manufacturing-expansion`, Phase 0 and Phase 1)

- **Numbers & regional** (Settings): region, decimal and thousands marks, currency written as symbol or code, negatives
  in parentheses, abbreviations, decimals per kind, 12/24 h, first day of the week, live preview. Showing amounts in
  another currency needs an explicit rate, its date and its source, and every report page says so; stored amounts never
  change. The defaults reproduce the previous formatting exactly.
- **Official summary reconciliation** (Data › Reconciliation): type the totals of an official Cognos summary (and
  optionally paste a breakdown by date, machine or program) and compare them with the application for the same period.
  The result separates source or scope differences from calculation differences and explains them with confirmed-
  missing orders, missing days and export dates. History with audit trail. Report footers now print the production
  coverage, the newest Cognos export and the last import of the period.
- **Master data lifecycle** (Settings › Master data): Programs card with name, customer, notes and effective dates,
  archive and restore, merge of a program written two ways into the one to keep (preview, one transaction, history,
  exact undo; imports of the merged code land on the survivor), and Usage with safe delete for programs, machines,
  owners and departments.
- **Data validation** (Data › Validation): nine read-only checks with count, Net Workloss and where to fix, plus crew
  schedule gaps and overlaps.
- Fixes from the Phase 0 audit: two type errors, four tests that listed migrations by hand, and the content security
  policy now allows custom background videos (`media-src 'self' blob:`) in the installed app.
- Database migrations 013 (official summaries) and 014 (merge journal, effective dates, `merged_into_id`), both
  additive; the desktop app makes its automatic backup before applying them. The Workloss formula is unchanged.

## 1.7.0 — 2026-12-09

- **Downtime by program.** Each event now shows its program, taken from records already imported: the Workloss order
  with the same number, the roll records of the order, or a stock item that always belongs to one program. Nothing is
  guessed (an order or item with two programs stays unlinked) and nothing is stored. New card *Unplanned downtime by
  program* (hours, share, events, orders, availability, largest reasons, machines), with the share of hours that found
  a program and how; a program opens its events and orders. Event lists show the program too. On the September to
  November files 99.6 % of SLF01/SLF02 unplanned hours find their program.
- **Flame Productivity: OEE and its pillars by day.** OEE, Availability, Performance and Quality per day, week or
  month in one chart, or the planned hours of each day split into productive time and the hours each pillar lost.
  Flame programs use the same program link (adds the stock-item fallback).
- **Animated background on every page** (Settings › Appearance › Background and motion › Show on: All pages or
  Overview only). Still off until a background is chosen.
- No database migration; calculations, filters and reports unchanged. Details in `docs/PRODUCTIVITY.md`.

## 1.6.0 — 2026-12-08

**Motion design system**, first applied to the Overview and to Settings › Appearance. Presentation only: no
calculation, filter, database table or report changes, and the defaults keep every theme exactly as it was.
- **Animated backgrounds** in the colors of the active theme, light or dark, and its accent: Aurora Flow, Industrial
  Topography, Material Flow, Data Network, Liquid Glass, Static, or your own MP4, WebM or image (kept on this
  computer). Drawn behind the page in their own layer: scrolling, filters and charts never repaint them.
- **Appearance Studio** (Settings › Appearance › Background and motion): live previews of every background, a sample
  dashboard, animation on/off, speed, intensity, background opacity and blur, glass cards, card opacity, border glow,
  custom background import, settings per theme or for all themes, low-performance mode, reset, and an estimated text
  contrast check with *Improve contrast*.
- **Overview**: numbers ease to their new value when the period or filters change, charts transition from the old
  values to the new ones (never replayed on a page visit), Workloss Rate sparkline with its target, KPI tiles open
  their details under their row (from the figures already loaded) with a highlighted border, softer card hover,
  full-screen widgets open with a short scale and fade, smoother page transitions.
- **Performance and accessibility**: animation stops while the window is minimized or hidden and pauses while it is
  not in focus; low-performance mode (automatic on 4 cores or 4 GB or less); Windows *reduce motion* and the
  Animations switch show a still frame. No network, no external assets.
- **Reports**: PDF exports and printing never include backgrounds or effects. Details in `docs/MOTION.md`.

## 1.5.0 — 2026-12-08

**Downtime** (Monitor), from the machine event log of every machine. Workloss is unchanged.
- Unplanned downtime (every reason except the planned stops End Of Shift and Break), planned stops, running time
  and event-log availability for any month, CC Group (CUT, FLM, FRM, INS) or machine.
- Pareto of unplanned downtime by reason with cumulative share; each reason opens its events, longest first, the
  orders with the most hours and the source row of each event.
- Trend by day, week or month (all reasons or one), by machine, machine × reason and by shift (preliminary).
- **Check before using**: events longer than 24 h, downtime without a reason and events without a duration, listed
  with their source rows; they stay in every figure as exported.
- Shift assignment reads event times in both stored formats (HH:MM:SS and HHMMSS); tests cover both.

## 1.4.0 — 2026-12-08

Phase 2 of Manufacturing Performance Studio: **Flame Productivity** (Monitor). Workloss is unchanged.
- **OEE of SLF01 and SLF02** for all imported months or one month, per machine or both: OEE, availability,
  performance and quality with the change against the previous month; trend by day, week or month.
- **Where the planned time went**, in hours and in yards: unplanned downtime, speed loss and quality loss down to the
  productive time, and unplanned downtime by reason from the machine event log.
- **Programs and orders** sorted by lost hours. An order shows its days, its downtime, the OEE rows as in the file
  and, when the order exists in Workloss, a link to it (program and class come from Workloss when available).
- **By shift, supervisor and leader** (preliminary): Day 07:00–19:00 like Workloss, crews from Personnel Management.
- **Decisions recorded:** End Of Shift and Break are planned stops (the formula already worked that way), flame
  quantities are yards, and the Flame OEE definition is approved. Settings › Productivity sources lists every
  productivity KPI definition with its status; approvals and revocations are audited.
- **Event clock:** the machine event times follow US daylight saving time (End Of Shift at 08:50 until October 31,
  07:50 from November 3). Shifts are assigned on the plant clock; the setting can be changed.

## 1.3.1 — 2026-12-08

- **Productivity import works in the desktop app.** In 1.3.0 every file failed with "statement 0 failed: Execute
  returned results" and was rolled back (no data changed). The first statement of each import was a placeholder
  `SELECT`, which the desktop database code refuses inside a transaction; the browser preview and the tests accepted
  it. The placeholder is gone, the tests now apply the desktop rule to every statement, and a full import of the real
  folder was replayed through the desktop database code: 15 active snapshots, 80,091 records, identical to the tests.
- Decimal numbers sent from the app to the desktop database are now read exactly (no last-digit rounding).
- The failed attempts of 1.3.0 stay in the import log as history; import again and the files are imported normally.

## 1.3.0 — 2026-12-08

Phase 1 of Manufacturing Performance Studio: the Productivity Data Engine. Workloss is unchanged.
- **Productivity sources.** Settings › Productivity sources takes the Cognos *Productivity Reports* folder; **Import
  now** reads the OEE, machine events, inspection efficiency, roll production and flame setup exports. The app only
  reads that folder (manifests and CSV files of the five source folders); Diagnostics and Quarantine are never read.
- **Validated snapshots.** Each download is checked (SHA-256, report, period, header, plant, dates, record count) and
  imported in one transaction. One active snapshot per source and month; a newer download replaces it and the old one
  is kept with a change log; the same files imported again change nothing; a failed or interrupted import leaves the
  previous data intact. The November OEE download with December rows is rejected, the corrected one is active.
- **Productivity Data page** (System): sources by month with their trust level (*Verified*, *Manually confirmed*,
  *Needs review*, *Rejected*, *Superseded*), every snapshot with its manifest and history, data-quality findings down
  to the original row, the OEE-against-events reconciliation (one alert: SLF02, order 1200059150, 2026-11-26,
  +17.27 h) and preliminary KPIs (Flame OEE, event time, inspection, rolls by unit, coverage), all calculated from the
  imported rows.
- **Database migration 11** adds the `prod_*` tables and views only; the app makes its usual backup before applying it.
- Details: `docs/PRODUCTIVITY.md`.

## 1.2.4 — 2026-12-07

From the review of 1.2.3 on the plant computer.
- **Defect classification opens again in the desktop app.** Its list query used a form the SQLite bundled with the
  desktop app (3.50) rejects ("no such column: d.code"); the browser preview runs a newer SQLite, so it only failed
  installed. Every statement the tests run is now also checked against the desktop SQLite version.
- **Daily report.** The Rolling 28 days panel shows the unexplained cost and its % of base instead of the days above
  target. Priority programs and the program pages name the machine of each program next to its class; Excel and
  CSV get a Machine column.
- **Executive Summary redesigned.** Page 1: closed month, closed week, month and week to date, then the monthly and
  weekly Net Workloss and Finished Goods Cost charts, each with its verdict. Page 2: the drill-down as a chain
  (plant → machine → class → recurrent defects) above the machine, class and recurrent-defect panels and the
  focused programs. Finished Goods Cost takes its own colour in every report; each defect keeps its colour on its
  focus card.
- **SLO01 is reviewed with SLF01.** In the Executive Summary the Bake oven joins the flame laminator whose laminate it
  bakes (from the Bake → lamination order links): one bar "SLF01 + SLO01", one review scope. Totals are unchanged.
- **Overview.** The Net Workloss chart has the Finished goods cost of the same days in an aligned strip below it.
  Production orders shows produced and rejected yards; Critical programs lists the three largest with their loss and
  Workloss %. The Program Pareto lists program, class, Net Workloss, Workloss % and cumulative share in labelled
  columns (the daily micro bars and unexplained share were removed; unexplained stays in the tooltip).
- **Programs per class.** The Program Pareto, the Pareto of Workloss Analytics and *Largest defects by program* list a
  program run in several classes as one row per class, so classes never mix; their figures add up to the program.
  Where a program is still shown once, every class is written out instead of "P+2".
- **Cost flow** no longer draws an "Other (grouped)" node: only the largest items of each level are drawn, with the
  share of the positive defect cost they cover. The totals above the chart stay complete.
- **Personnel** adds two comparisons: Workloss % (or Net Workloss) by supervisor, leader, shift or machine × shift with
  the plant target, and a weekly Workloss % chart per person on one scale.
- **Action Tracker.** Completed and Cancelled show one-line cards, most recent first, six at a time ("Show all").
- **Program Investigation.** Construction comparison starts closed; *Show* opens it.
- Old patch scripts and version notes were removed from the project root (older notes are in `docs/history`).

## 1.2.3 — 2026-12-07

From the review of the printed Daily report with plant data.
- **Continuous daily trend.** The Rolling 28 days and period trends plot one point per production day with cost
  data, so lines and areas no longer break on days without production (those days are still never drawn as zeros).
- **Program cards show four figures:** Net Workloss, Workloss %, Finished Goods Cost and affected quantity. The two
  share figures were removed.
- **Priority programs** shows each program's Workloss % instead of its shares, and the summary line reads
  "$… Net Workloss in these N programs".
- Footnotes removed from the printed pages: the defect-share note under each defect panel, the "Also review" line, the
  quantities note of the program pages and the lighter-columns note. Excel and CSV are unchanged.

## 1.2.2 — 2026-12-07

- **Long program names stay inside their cards.** Names written without spaces (codes joined by hyphens, slashes or
  underscores) now break after those characters, and any piece still wider than the card is split, before the
  second line ends with an ellipsis. Before, such a name was drawn past the edge of its card in the print preview
  and the PDF. A test now checks that no text of the program pages leaves its card or the page.

## 1.2.1 — 2026-12-07

- **Move work from the browser preview to the desktop app.** Data Management > Backups in the browser preview
  (`npm run dev`) now downloads its database as a `.db` file; the desktop app restores it with *Restore from backup*
  (a copy of the current desktop data is saved first). After a restore the app reopens, so a file from an older version
  gets its database updates, with their own backup.
- **Bake oven in the loss drivers.** Reports add a *Bake · SLO01* defect panel next to Flame 1 and Flame 2 when the
  oven has included defect cost. Machine and class panels name the groups in scope that are not charted because their
  Net Workloss is zero or a credit (signed amount shown); totals always included them.
- Panel titles step down slightly before being shortened, so *All included defects* stays whole with four panels.

## 1.2.0 — 2026-12-07

### Report design and PDF (Report Center)
- **New presentation engine** (`src/services/reports/presentation/`). Each report is composed once as vector pages
  (a scene of paths, text and clipped groups, in points). Report Center shows those pages as SVG and the PDF export
  writes the same pages with jsPDF's advanced API: real gradients, clipping, transparency and embedded TrueType fonts
  with selectable, searchable text. No page is a picture, so the preview and the PDF always match.
- **Print preview** in Report Center: page thumbnails, previous/next page, zoom (50–200 %), fit to width and full
  page. The previous interactive preview stays as **Data view** (drill-down of the Executive Summary).
- **Daily Workloss**: page 1 *Executive performance* (four KPI cards with the prior-day comparison inside each card,
  Rolling 28 days with its statistics and the daily trend, Production value for 8 weeks, Priority programs);
  page 2 *Where the losses are* (machines, classes, all included defects, Flame 1 · SLF01 and Flame 2 · SLF02);
  then *Program review* with 1–3 programs per page (1–3 → one page, 4 → 2 + 2, 5 → 3 + 2). Missing days are gaps,
  never zeros; Workloss % lives in its own strip aligned with the bars (no second axis); above-target bars and
  points take the above-target colour, labels stay in neutral ink; each defect keeps one colour on every page;
  Unexplained cost is salmon. Long names wrap or end with an ellipsis inside their card.
- **Weekly, Monthly, 28-Day Program Trend, Executive Summary, Investigations, Actions and Projects** use the same
  engine: the Workloss reports share the designed pages; the others flow KPI grids, charts, ranked bars, tables
  (headers repeated on following pages) and focus cards with measured heights. No empty pages; nothing is shrunk
  to fit.
- **Print identity of all 15 themes** (light variant): header geometry, gradient, vector motif (pearl curves,
  editorial rules, gauge ticks, node network, Swiss grid, modular tiles, scan lines, technical weave, leaf canopy,
  carbon twill, aurora ribbons, drafting grid, rock facets, topographic contours, circuit traces), card treatment,
  display typeface (Geist, Manrope, Space Grotesk, Fraunces or Geist Mono; bundled, SIL Open Font License),
  icons (Lucide, the app's icon set) and chart presets.
- **PDF appearance options** (Settings > Appearance and Report Center): follow the active theme or choose another;
  Chart Studio settings, print theme defaults or custom bars, lines and daily trend; value labels (key values, all,
  none); density (compact, comfortable, spacious); content profile **Executive** (default) or **Detailed**
  (adds every other selected section, all figures and the definitions). Options never change a figure.
- The *Production value vs prior period* table also lists Unexplained $ (same signed daily values summed), used for
  the prior comparison of the Unexplained cost card. Weekly, Monthly and 28-Day reports gain a *Daily Workloss
  trend* section (observed cost days only). Excel and CSV keep listing every selected section.

### Theme gallery (Settings > Appearance)
- One card per theme with cover art drawn in its own palette, motif and chart style, a workspace miniature with
  its own arrangement, description, palette and texture, and the active mark. **Preview** opens a large view of the
  workspace (navigation, KPI cards, chart, table, ranking) in light or dark without applying anything, and the
  printed page of the theme. Choosing a theme never changes light or dark. Immersive and Classic layouts remain.

### Defect classification
- Five categories (Process-related, Non-process, Operational losses, Unexplained, Unclassified) managed in
  **Settings > Defect classification**. Rankings, trends and defect charts show the categories chosen in the
  calculation rules (Process-related by default); a filter on those views shows the others. Records and the official
  Workloss never change. Database migration 10 carries over earlier exclusion lists; the desktop app saves a backup
  of the database before any structural update and refuses to update if the backup fails.

### Filters and panels
- Global **Personnel** filter (shift, supervisor, leader) next to the machine, program and class filters.
- Detail panels (orders, actions, investigations, projects, days) can be resized, opened full screen, and copy the
  name of what they show.

### Fixes
- Style choice no longer forces light or dark. The start-up script knows all 15 styles (Blueprint, Ember Slate,
  Dune and Midnight Neon kept falling back to Glass before the first paint). Type errors in Report Center and the
  old print theme are gone with the old PDF renderer.

### Theme palettes and chart colours
- **Every style has its own palette in dark and light** (`src/styles/palettes.css`, generated and checked by
  `scripts/palettes.py`): bars, rate line, above-target colour, five series plus two extra categories, status colours,
  heatmap scales and a **Theme** accent, the new default of every style (the fixed accents remain selectable).
  Checked for colour-blind and normal vision, lightness band and contrast; all 22 combinations pass.
- **Above target is shown by the bar**, in the above-target colour of the style (its point when no bar is drawn:
  rate views, Net Workloss as a line). Value labels are always in interface ink; no red-bordered labels.
- **Labels never overlap**: combo charts (Report Center, 28-day performance) place bar and rate labels around each
  other and keep the most useful ones (last point, largest bar, highest rate, above-target points) when columns are
  narrow. Charts fit their card: no horizontal scrollbar.
- Rate lines, legends and tooltips use the line colour everywhere; Settings > Appearance previews are drawn with each
  style's own palette, and the chart preview uses the real chart components.
- Only the chosen bar treatment is drawn (it used to draw all seven and hide six).
- Fixes: a negative Workloss % is no longer shown green in the Overview day strip or the dot matrix; Plant
  Intelligence shows unexplained cost in normal ink instead of the critical colour.
- Personnel Management lives in Settings only (the same screen was also a Data Management tab).
- Earlier patch notes moved from the project root to `docs/history/`.

## 1.1.0 — 2026-12-02

From the review of 1.0.6 on the plant computer.

### Executive Summary (Report Center), rebuilt after the Top3 Executive report of the workbook
- **Navigable by machine.** A bar above the preview picks the machine (the one with the largest Net Workloss in the 28
  days by default) and narrows it to one or more classes; the machine and class charts of the report do the same when
  clicked. Every section follows the choice, in the preview and in the PDF, Excel and CSV files.
- **Monthly > weekly > current period**: closed months (up to 12) and weeks (6 closed + the current one, drawn lighter
  as partial), each with Net Workloss columns and the Workloss % line labelled on every point; the direction of the
  last two adjacent closed periods; month and week to date against the same calendar days of the prior period.
- **From plant loss to program action** (28 days): plant > machine > classes > recurrent program-defect combinations
  (positive cost on 3+ production days), with the share of each step and the top 3 defects' share of recurrent cost.
- **Focus cards** for the programs behind the top 3 recurrent defects (up to 3 per defect): selected defect cost, defect
  % of FGC, affected production days, a chart of the last 5 production days (defect cost and defect rate), the trend
  verdict (latest 2 vs previous 2 days, ±10 % = no material change), the orders of those days with shift, net Workloss,
  Workloss % and defect cost, and the **root cause and corrective actions** of the investigation of that program and
  defect (owner, due date, Validating / Overdue / In progress / Closed). *Open INV-…* or *Start an investigation* from
  the card.
- **Appendix**: isolated events (same program and defect on 1–2 days, ≥ $500) with their root cause, non-process
  defects left out of the rankings, and the last 3 closed months with their top 5 programs and top 3 defects.
- Thresholds come from the workbook macro (3 days, $500, 0.05 pp, ±10 %, 5 days, $100 / $50 with 15 %) and can be
  changed in Settings > Calculation rules. The PDF is landscape with one page per focus card. The Needs Attention table
  of the former summary is on the Overview; Actions and Projects stay at the end.

### Daily report
- **Defects of the top 5 programs** are back: each program of the day with its class, Net Workloss, Workloss % and up
  to 5 defects (cost, share of its defects, quantity), plus its unexplained cost.

### Investigations and countermeasures
- **An investigation opened a second time no longer stays blank** (the form was cleared after the cached record was
  shown). Fixed the same way in actions and projects.
- **Countermeasure follow-up** in the investigation's Actions tab: for each action, *Done?* (not yet / done, with the
  completion date) and *Effective?* (not checked / yes / no, with the date it was checked), the result observed and the
  evidence, saved at once. A done action that needs validation waits *In Validation* (it keeps its completion date and is
  no longer counted overdue) until its verdict; the verdict needs the observed result. A summary shows countermeasures,
  done, effective, not effective, check pending and overdue. The Action Tracker shows the verdict, done on and checked
  on; cards show the verdict. Migration 8 adds the check date (verdicts given before keep it blank).

### Workloss Analytics
- **Defects > Week or Day no longer breaks the page** (the previous program rows were shown under week dates while the
  new grouping loaded).

### Design
- **New Glass style, now the default**: deep navy with a soft blue and teal glow, slate-blue cards, pill controls and a
  blue accent; a light variant with white cards. Charts use a new palette checked for colour-blind and normal-vision
  separation: blue columns with a gradient, a teal rate line with labelled points. Studio and Field remain in
  Settings > Appearance; preferences saved by earlier versions move to Glass once.

## 1.0.6 — 2026-12-02

After importing all 62 Cognos and 63 Jomar files on the plant computer with 1.0.5 (125 batches, no errors; defects in
orders, drill-downs and Analytics > Defects):

- **Workloss Performance chart**: a day with a very negative rate (Nov 28, −8.5 %, credits larger than the loss) pushed
  every bar into the top half. The part below zero now takes at most half of the height above it unless a bar needs
  more; such a day sits on the bottom edge with a ▼ mark and its value (the tooltip keeps the exact figures).
- **Order panel**: defects grouped by defect, with rows, quantity and cost (an order listed SAMPLE AREAS four times,
  one per roll).

## 1.0.5 — 2026-12-02

Found on the plant computer after installing 1.0.4: the rebuilt database had the 62 Cognos files and no Jomar file.

- **Choosing many files at once no longer crashes the window.** Every selected file was read and parsed up front
  (about 75 MB of memory per Jomar export); the 63 Jomar exports (953 MB) went past the window's memory and nothing
  was imported. CSV files are now read in full only while they are checked or imported, one at a time, and their
  rows are released after the import (10 exports staged: 750 MB → 24 MB). One Jomar export imported on the plant
  computer: 26,747 rows, defects visible in Analytics > Defects.
- **Cognos files named with a one-digit month** (`Workloss_Full_Detail_9-30-2026.csv`, `8-14-2026`) were dated with
  the import day, so the October and November files skipped those orders as older snapshots. File names with one-digit
  months or days are read now; migration 7 re-dates the batches, orders and cost rows. Data Management lists the
  Cognos files to import again so the skipped rows come in.

## 1.0.4 — 2026-12-02

Fixes and additions from the review of 1.0.3 with real data.

### Defects
- **Jomar rows imported before their Cognos order are no longer lost.** 1.0.3 skipped them (*Not linked*); after a
  rebuild where every Jomar file was imported before the Cognos files, no defect appeared anywhere. They now wait in a
  queue, count in no figure, and are linked automatically when the Cognos file with their order is imported (or by
  the next Jomar import). Rolling back the import that linked them puts them back in the queue. Data Management shows
  how many rows are waiting and, for files imported by 1.0.3 or earlier, how many rows were skipped: import those
  Jomar files again (*Include files imported before*) to recover them.
- **Cut first day of a Jomar export**: stored when nothing better exists, marked partial, and replaced by any export
  that covers that day in full, whatever their dates. In 1.0.3 the cut day of a newer export blocked the full day of
  older exports when files were imported newest first.
- **New Analytics > Defects view**: the trend of the 5 largest defects (per production day up to 35 days, per 7-day
  period ending on the last day of data beyond), for the selection or for one program, machine or class picked in the
  table; the largest defects with the unexplained cost; and the largest defects by program, machine, class, week or
  day, each with its defect cost, Net Workloss, rate, unexplained $ and %, and its three largest defects.
- **Order panel and drill-downs**: drill-down lists show the largest defects of their orders, the unexplained cost and
  a defect column.

### Investigations
- **By program**: from an order, a drill-down or the Defects view, the form now has program, machine and defect, and
  links either every order of the program with loss in the period (default) or only the selection.
- **Defect preselected**: the order's largest defect, else the largest defect of the program (or machine) in the
  period, listed with its cost. The financial impact follows the program's Net Workloss in the period.

### Charts
- **90-day overflow**: the daily dot matrix of the Overview tile, the heatmap and the axes of every line chart now
  fit their card at any period; the two axes of the Workloss Performance chart share their zero line and gridlines.
- **Lines no longer break on days without production**: the rate lines join production days; a dot marks each day
  with production, so a day without production is skipped, never drawn as zero.
- **Heatmaps and the performance calendar** use a blue–red scale against the target in effect: blue at or below
  target, red above, deeper the further away (bins at 50, 75, 100, 125 and 150 % of the target, display only).
  Negative days are gray (not evaluated). *Net Workloss* mode: red by size of the loss, blue for a gain.
  Program × week rows show each program's class.

### Unexplained cost and classes
- **Unexplained $ and %** added to the Pareto (program, machine, class, subprogram), Workloss by machine and by class,
  top programs, the Program Pareto widget, the day details, the trends table, the recurrence table, the order list
  (column and total), drill-downs and every report breakdown.
- **Class of each program** shown in the Pareto, heatmap, Defects view, top programs, day details, recurrence table
  and reports.

### Report Center
- Daily: Top 5 programs with class and unexplained; **Defects by machine** and **Defects by class** (three largest
  defects each, defect cost, Net Workloss, unexplained $ and %).
- Weekly and monthly: also a Top 10 programs table (class, rate, unexplained, largest defect) and **Defects by
  program**.
- 28-Day Program Trend: class, unexplained $ and %, largest defect.

### Database
- Migration 6: table `defect_pending`, column `defect_snapshot_days.is_partial`; snapshot marks of days with no stored
  defect row are cleared so a re-import fills them.

## 1.0.3 — 2026-12-02

- **Days with negative Workloss are not counted as On Target.** A negative rate (credits larger than the loss, as on
  Nov 27–28) is shown as *Not evaluated (negative)*: it is left out of the target achievement rate and of days on or
  above target, wherever a rate is judged (days, MTD, programs, machines, reports). Its amounts stay in the totals.

## 1.0.2 — 2026-12-02

- **UNKNOWN hidden**: orders without a machine (mostly not produced, $0) no longer appear in order lists, order
  counts, machine charts or the daily report. Their amounts still count in totals, as in Cognos (in the workbook data,
  Sep 9 has 15 such rows with $3,564 FGC; leaving them out would break the match with the 28-day report).
  Settings > Master data > Workloss per machine: *Counted*, *Counted, hidden in lists* or *Not counted*.
- **Bake orders linked to their laminate**: a Bake order (SLO01) consumes the laminate of a lamination order (raw
  stock item 251025LAM = stock item made on SLF01). The link is created on import and for the data already stored
  (master workbook: 159 of 165 Bake orders, all on SLF01). The order list shows *SLO01 ← SLF01*, the order panel the
  laminate order. With Settings > Calculation rules > *Bake loss under its flame machine*, the loss and defects of
  Bake orders are grouped under SLF01 in machine charts, the Pareto and the machine filter (amounts never copied).

## 1.0.1 — 2026-12-02

Fixes found reviewing 1.0.0 on the plant computer with real data.

### Data
- **Jomar defect exports are rolling snapshots.** Each export repeats about 29 days and keeps changing columns of
  existing rows (LastMachine, LastRunDate, ItemClass, Defect Location, corrected quantities). 1.0.0 stored every changed
  row again next to the old one: with two consecutive real exports, 3,794 rows of 31,963 were older versions. Now an
  export replaces the defects of the days it covers; its first day (cut by the export time) and days already replaced
  by a newer export are kept. Importing the same export again changes nothing.
- **Cleaning the history stored by 1.0.0**: Data Management shows how many defect days are affected. Choose all
  Jomar files at once, tick *Include files imported before* and choose *Import all*; orders are imported first, then
  defect exports newest first, so each day is refreshed once from the newest export that covers it.
- **Report date of Cognos files** named `Workloss_Full_Detail_MM-DD-YYYY.csv` is read from the name (1.0.0 used the
  import day). Existing batches, orders and cost rows are corrected when the app starts.
- **Rows without an imported order** (for example 01805 or older orders) are listed as *Not linked*, not as errors.
- **The original columns of each defect row are no longer stored** (never used, megabytes a day). *Compact database*
  in Data Management > Backups clears the copies already stored and returns the space, after a backup.

### Figures
- **Machines counted in Workloss**: per-machine setting in Settings > Master data; UNKNOWN (orders without a machine)
  left out of figures, lists and reports (changed in 1.0.2).
- **Data lag**: the last 2 days are still arriving, so they are not counted and periods end on the latest complete
  day (Nov 30 on Dec 2). Settings > Calculation rules > Data lag. The data status shows which day is still arriving.

### App
- Only one copy of the app runs; opening it again brings the open window forward.
- Faster order list and order panel: defect sums use an index instead of reading every defect row.
- Rolling back an import that replaced rows no longer fails when a new row reused the id of a replaced one.

## 1.0.0 — 2026-12-01

First complete release of Workloss Management Studio, the desktop replacement for
`Workloss_Analysis - MASTER.xlsm`. Everything runs on the local computer: no internet connection, servers or accounts.

### Install
- Windows 10/11, 64-bit. Run `Workloss Management Studio_1.0.0_x64-setup.exe`. It installs for the current user
  (no administrator rights) and adds a Start menu entry.
- WebView2 is part of Windows 10/11; if a computer does not have it, the installer downloads it.
- The database, backups and attachments live in `%APPDATA%\com.workloss.studio\`. Uninstalling the app keeps them;
  installing a newer version upgrades the database in place (migrations run once, at start-up).

### Modules
- **Overview**: configurable widgets (add, remove, resize, reorder, full screen), layouts Standard, Executive,
  Analysis and Operations, KPI cards, 28-Day Workloss Performance, Needs Attention.
- **Workloss Analytics**: 28-day performance (chart, table, calendar), Pareto, trends and period comparison,
  heatmaps, recurrence and concentration, drill-down to orders.
- **Production Orders**: history, search, filters, detail panel, Excel/CSV export.
- **Investigations**: 5 Whys, Ishikawa, 8D, PDCA, linked orders, actions, comments, files, history.
- **Action Tracker**: Kanban, table, calendar, timeline, subtasks, dependencies, effectiveness validation.
- **Projects**: portfolio, Gantt, milestones, schedule health, PDCA/DMAIC phases, savings (estimated vs verified,
  never counted twice).
- **Report Center**: Daily, Weekly, Monthly, 28-Day Program Trend, Investigations, Actions, Projects and Executive
  Summary; preview and section selection; PDF, Excel and CSV generated locally.
- **Data Management**: import of Cognos Workloss and Jomar defect files and the master workbook, column mapping,
  validation, duplicate detection, history with rollback, data sources, backup and restore.
- **Settings**: Appearance (Studio and Field styles, light/dark, accent, density), Performance Targets (plant target
  ≤ 2.70 % with scopes and effective dates), General, Master data, Calculation rules.

### Pending business validation
Shown as such in the app and in every report: Closed %, To Be Reworked $, the meaning of the report's MTD Avg column
and the Estimated Excess Workloss Cost. They are not calculated until the business confirms the formulas.

### Known limitations
- The Clinton → León time shift of the workbook is not ported; shift is filled only from files that carry it.
- Programs, classes and defects come from the imported files and the defect catalog (not edited by hand).
- SheetJS 0.18.5 (from npm) has known advisories; it only reads files the user picks. See README for the upgrade.
- This build was produced on Linux with the MinGW toolchain (`x86_64-pc-windows-gnu`). The CI workflow builds the same
  version with the Microsoft toolchain and also produces the MSI.
