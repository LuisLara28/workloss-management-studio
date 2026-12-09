# Architecture

Workloss Management Studio is a local-first Windows desktop app. Everything runs on the
user's machine: a Tauri 2 shell (Rust) hosts a React UI and owns a single SQLite database
file in the app data folder. No network, accounts or cloud services are involved.

## Environment findings (inspection, 2026-12-01)

| Item | Finding | Consequence |
| --- | --- | --- |
| Node / npm | 22.23 / 10.9 | `node:sqlite` is available for tests without native builds |
| Rust | 1.97 stable | Tauri 2 backend compiles here (Linux), Windows bundle is built on Windows or CI |
| SheetJS | npm registry only has `xlsx@0.18.5`; cdn.sheetjs.com is blocked here | Use 0.18.5 now; README documents the upgrade command for a machine that can reach the CDN |
| Source workbook | `Workloss_Analysis - MASTER.xlsm`, 58 sheets, Power Query + Power Pivot | Business rules were extracted from its DAX and M code (see `CALCULATIONS.md`) |
| Real inputs | `Workloss_Full_Detail_YYYY-MM-DD.csv` (UTF-16, tab separated, 56 cols, Cognos) and `Jomar_Defect_Details_YYYY-MM-DD.csv` | Import module (Phase 2) targets these two layouts first, plus the workbook staging sheet |

## Layers

```
React UI (pages, layouts, features, components)
        │  hooks (TanStack Query)
        ▼
Services  ── calc engine (pure, configurable, tested)
        │
        ▼
Repositories  ── the only code that writes SQL
        │
        ▼
DbAdapter interface ──┬── TauriAdapter  → invoke() → Rust commands → rusqlite (desktop, real file)
                      ├── BrowserAdapter → sql.js + IndexedDB (browser preview only, clearly labelled)
                      └── NodeAdapter    → node:sqlite (automated tests)
```

* **Rust backend (`src-tauri`)** owns the connection (one `rusqlite::Connection` behind a mutex,
  `foreign_keys=ON`, WAL). It exposes a deliberately small command surface: `db_select`,
  `db_execute`, `db_execute_batch` (atomic script), `db_transaction` (atomic statement list with
  `{"$insertId": n}` back-references), `db_info`, `db_backup` (`VACUUM INTO`), `db_restore`
  (integrity-checked swap with an automatic safety backup).
* **Migrations** are versioned TypeScript modules (`src/database/migrations`). The same SQL runs in
  the desktop app, the browser preview and the tests, so persistence tests exercise the real schema.
* **Calc engine** (`src/services/calc`) is the single place where Workloss formulas live. SQL only
  produces sums; rates, recurrence, concentration, targets and savings are computed by pure functions
  whose parameters come from a validated settings record (`calc.config`).
* **Least privilege**: the capability file grants only window/app/event defaults plus the seven app
  commands. Files are read through the browser File API (drag-and-drop or file picker), so no
  filesystem plugin scope is granted to the webview.

## Source layout

```
src/
  app/            router, providers
  layouts/        AppShell, Sidebar, Topbar
  pages/          one file per route
  features/       overview, dashboard, performance, attention, analytics, data, orders, investigations, actions,
                  projects, improvement (shared detail panel, comments, files, history), reports, settings,
                  appearance, targets, filters, command-palette, notifications, demo, productivity (Productivity Data)
  components/     ui primitives, charts
  hooks/          generic hooks (hotkeys, media queries)
  services/       calc engine, overview/performance/targets/attention services, reports (model, builders,
                  PDF and Excel/CSV renderers), demo generator, export and CSV helpers, productivity (Cognos
                  productivity sources: parser, contracts, validation, snapshot importer, preliminary KPIs)
  database/       adapters, client, migrator, migrations
  repositories/   SQL per aggregate
  types/          domain types
  validators/     Zod schemas
  utils/          formatting, dates, class names
tests/            vitest suites (node:sqlite)
src-tauri/        Rust backend, capabilities, bundle config
```

## Key decisions

1. **Custom Rust commands instead of `tauri-plugin-sql`**: the plugin uses a connection pool, which
   makes multi-statement transactions and per-connection pragmas unreliable. A single owned
   connection guarantees atomic imports, rollbacks and consistent backups.
2. **Order-level vs component-level facts**: Cognos rows are one per order × raw component. Finished
   and rejected quantities live on `production_orders` (once); costs live on `workloss_records`
   (one per component). This mirrors the workbook's `UniqueQuantity` fix and prevents double counting.
3. **Consecutive processes** (Flame → Bake) are linked through `order_links`; each order keeps its own
   costs and quantities, and a downstream order can have only one upstream link. Attribution of Bake
   loss to the upstream flame machine is an engine option, never a data copy.
4. **Snapshots**: a newer report date replaces older values for the same order/component; every
   insert/update made by an import is journaled in `import_changes` so a batch can be rolled back.
5. **Demo data** is flagged with `is_demo = 1` on every row; removal promotes any master record that
   real data depends on before deleting.
6. **One detail panel for improvement records**: investigations, actions and projects open through
   `ImprovementPanelProvider` (`openInvestigation`, `openAction`, `openProject`) from any page, the alert bell or
   another panel, so every list stays a plain table and edits refresh every view through one invalidation list.
7. **Savings are monthly facts, not running totals**: one estimated and one verified row per project and month;
   totals are always computed by the engine, so changing or verifying a month can never double count.
8. **Appearance is tokens, not variants**: Studio and Field share every page and component. `AppearanceProvider`
   writes `data-style`, `data-accent`, `data-density` and `data-motion` on `<html>`; `index.css` maps them to CSS
   variables (surfaces, radii, shadows, gaps, row padding, accent). Only the navigation frame differs
   (`layouts/Sidebar.tsx`: single sidebar or icon rail + context panel), and module sub-views come from one list
   (`app/module-views.ts`) shared by the page tabs and the context panel, with the view in the URL.
9. **One target service**: `services/targets.service.ts` resolves the target of a date and scope and evaluates
   rates; Overview, the 28-day performance, Analytics and Settings call it, never their own comparison.
10. **Reports are data first**: a report builder (`services/reports/builders.ts`) returns a `Report` (header plus
    sections of KPIs, tables, bar lists and text, `services/reports/model.ts`) using the same services as the
    screens. Since 1.2.0 the PDF and the print preview come from one presentation engine
    (`services/reports/presentation/`): `compose.ts` turns a `Report` into a scene of vector pages (paths, text,
    clipped groups; `scene.ts`) using the print identity of the theme (`identity.ts`: palette from the same CSS
    tokens, display typeface, header, motif, cards, chart presets) and the print options (`options.ts`). The
    Workloss reports get designed pages (`workloss.ts`), the Executive Summary its performance and drill-down
    pages (`executive.ts`), every other section flows with measured heights
    (`flow.ts`). `svg.ts` draws the scene in Report Center and the theme gallery; `pdf.ts` writes the same scene
    with jsPDF's advanced API and the bundled TrueType fonts (`assets/fonts/report`, measured with their own metrics
    in `fonts.ts`), so preview and file match. The Data view (`features/reports/ReportPreview.tsx`) keeps the
    Recharts drawing with `onDrill`, and the Excel/CSV renderer (SheetJS, `render-tabular.ts`) is unchanged. Files are
    written by the existing `save_export` command (no new file-system permission).
    `reports/flatten.ts` turns them into tables for Excel and CSV. The Executive Summary reads
    `services/executive.service.ts` (rules of the workbook's Top3 Executive macro, `CalcConfig.executive`).
11. **Settings are one table and one writer**: `repositories/settings.repo.ts` (`saveSettings`) writes several keys
    in one transaction with a single audit entry of what changed; master data edits go through
    `repositories/catalog.repo.ts`, which keeps demo rows read-only and never deletes referenced records.
12. **Pages load on demand**: `App.tsx` declares every page except the Overview with `React.lazy`; the shell wraps the
    outlet in a page error boundary and a `Suspense` skeleton. Heavy libraries used by one feature (SheetJS, jsPDF)
    are imported dynamically where they are used. All chunks are embedded in the executable, so nothing is fetched
    from the network.
13. **Defects wait for their order, never get dropped**: a Jomar row whose order is not imported goes to
    `defect_pending` (`repositories/defect-pending-sql.ts`); every Cognos and Jomar import moves the rows whose order
    now exists, journaled in that import, so a rollback restores the queue. No screen reads the queue except Data
    Management, so waiting rows can never enter a figure.
14. **One scale module for every chart**: `components/charts/scales.ts` holds the diverging color against the target
    (heatmaps, performance calendar) and the axis domains (every line chart contains its values; dual axes share zero),
    so a color or an axis rule changes in one place.
15. **Side-sheet forms derive their state**: `hooks/use-record-form.ts` shows the loaded record until the user edits it
    and keeps edits with the id they belong to, so a record opened again from the query cache is shown at once (1.0.6
    and earlier cleared the form after showing it). Investigation, action and project sheets use it.
16. **Styles are tokens only**: Glass (default), Studio and Field switch CSS variables on `<html>`
    (`data-style`, `data-theme`, `data-accent`); pages and charts read the variables, never a style name, except the
    navigation frame (Field's icon rail). Saved preferences carry a design revision (`upgradeAppearance`).
17. **One palette per style and theme**: chart series, rate line (`--chart-line`), above-target colour
    (`--chart-over`, also `--bad`), status colours, sequential and diverging scales, extra categories and the Theme
    accent come from `src/styles/palettes.css`, generated by `scripts/palettes.py` (run it after changing a base
    colour; it fails when a rule breaks). Rules: bars, rate line and above-target bars are distinct for colour-blind
    readers and for everyone, categories differ from their neighbour, colours sit in the lightness band with 3:1
    contrast. The style blocks of `index.css` keep surfaces, type, radii and shadows only. A value above target is
    shown by the colour of its bar (its point when no bar is drawn); value labels always use interface ink and are
    placed by `components/charts/combo-labels.ts`, which keeps them from overlapping and fits the chart to its card.

## Productivity Data Engine (1.3.0)

A separate, additive module for the five Cognos productivity reports (OEE, machine events, inspection efficiency,
roll production, flame setup). It shares the database, the adapter, the design system and the settings store with
Workloss, and nothing else: no Workloss table, calculation or screen reads or writes its data. Files are read through
two read-only Rust commands confined to the folder chosen in Settings (`src-tauri/src/productivity.rs`); each manifest
is imported in one transaction as a versioned snapshot; facts are aggregated one source at a time and KPIs are
calculated on demand and labelled preliminary. See `docs/PRODUCTIVITY.md`.

## Motion design system (1.6.0)

Presentation layer only (`src/features/motion`, `src/styles/motion.css`). Settings live in the existing settings store
(`ui.motion`), custom background files in the webview's IndexedDB, so no Rust command or capability was added. The
background is drawn by `AnimatedBackground` behind `<main>` in `AppShell`, outside the scroll container, on the pages
listed in `MOTION_ROUTES` (the Overview for now). Chart and number transitions only run inside `<MotionScope>`, so
shared components render unchanged elsewhere and in exports. See `docs/MOTION.md`.
