# Regression checklist (specification section 30)

How each acceptance criterion is checked before a release. "Suite" is `npx vitest run` (the real-data tests run
only when `WMS_PRODUCTIVITY_ROOT` points to a copy of the Productivity Reports folder; plant data is never committed),
plus `cargo test` for the desktop side.

| Criterion | Checked by | Kind |
|---|---|---|
| Workloss totals unchanged unless a documented source correction | `calc`, `aggregation`, `program-explorer`, `reports`, `reports-extra`, `coach` (same totals as the pages) | Suite |
| Cognos reconciliation works | `reconciliation`, `cognos-summary`, `real-workbook` | Suite |
| Missing-order exclusions reversible | `reconciliation`, `import` | Suite |
| Rolling 28 Days cutoff | `performance` (exactly 28 calendar days, end included), `reports-extra` | Suite |
| Daily report date independent | `reports-extra`, `file-dates` | Suite |
| Program + Class metrics independent | `program-explorer` (one card per Program + Class, cards add up) | Suite |
| Historical comparisons use matching scopes | `program-explorer`, `targets`, `coach` (previous period of the same length and filters) | Suite |
| Program titles and class subtitles readable | `report-presentation` (long names never leave their card), visual check of program cards | Suite + visual |
| MTD is not a closed validation month | `performance`, `handover`, `productivity-acceptance` | Suite |
| Planned vs Unplanned independent from OEE inclusion | `downtime-classification`, `downtime` | Suite |
| Downtime not double-counted | `downtime`, `downtime-analytics`, `six-big-losses` | Suite |
| OEE aggregated correctly | `flame-productivity`, `productivity-acceptance`, `reports-extra` (October real data = OEE Studio) | Suite (real data) |
| Missing information not shown as zero | `calc`, `aggregation`, `analytics`, `oee-settings` | Suite |
| Historical standards and targets traceable | `targets` (target of each date), `master-lifecycle`, `oee-settings` | Suite |
| Historical investigation evidence unchanged | `evidence` (immutable trigger, SHA-256, Intact/Altered) | Suite |
| Personnel by production date and shift | `personnel`, `personnel-rotation`, `personnel-changes` | Suite |
| Numerical settings consistent | `number-format`, `oee-settings` | Suite |
| All themes selectable; retired themes migrate | `theme-registry`, `theme-identities` | Suite |
| Appearance preferences persist | `material-settings` (presets, per-theme, profile files, start-up script), `motion`, `persistence` | Suite |
| WebGL fallback works | Low-performance mode and a failed context show the Canvas renderer; checked in the built app | Visual |
| Animation respects user settings | `motion` (still frames), `chart-studio`; reduced motion checked in the built app | Suite + visual |
| PDF and preview consistent | `report-presentation` (one scene for preview and PDF) | Suite |
| Migrations preserve historical data | `migrations` (every version from an old database, data kept) | Suite |
| Attachments remain accessible | `migrations`, Rust `attachment_*` commands | Suite |
| Nothing confidential committed or sent | Real data only through `WMS_PRODUCTIVITY_ROOT`; AI requests only after review (`coach-ai`), keys outside the database (Rust `ai` tests); signing key outside the repository | Suite + process |
| Updates install only signed releases | Rust `updates` tests (unsigned, edited and foreign manifests refused; Node signature verified in Rust), `updates` | Suite |

## Before each release

1. `npx tsc --noEmit -p .` and `npx vitest run` (with `WMS_PRODUCTIVITY_ROOT` when the folder is available).
2. `cargo test --manifest-path src-tauri/Cargo.toml`.
3. SQL of new repositories prepared against a database built by the migrations (no syntax or missing-column errors).
4. Built app opened with demo data: every module loads without page errors; light and dark; the themes changed in
   the release.
5. Windows installer built, manifest written and signed (`WMS_SIGNING_KEY`), release notes in `RELEASE_NOTES.md`.

Not covered here and needing the plant computer: real GPU performance of the animated backgrounds, the in-app update
installing over a running app, and the AI Coach against a real provider.
