WORKLOSS MANAGEMENT STUDIO — VISUAL AND REPORT CORRECTIONS V2

Base: workloss-source-updated.zip with layout, Sprint 1/2, program report + heatmap, personnel calendar and visual system V1 updates applied in chronological order. This archive contains only selected source/assets/tests, with original relative paths. It does not contain a database, installers, node_modules or Rust files.

Install: close the app and stop the development process. Back up the affected source files, extract into workloss-studio (not a new nested folder), replace existing files. Run npm run typecheck, npm test, then npm run tauri dev. Do not generate an installer until checked locally.

Personnel: use Local SQLite database (desktop). Settings > Personnel Management > Shift crew schedule > Load corrected schedule draft > Validate schedule > confirm replacement > Save complete schedule. Back up any manually changed assignments first. The draft has 12 rows, including confirmed current rotation through planned Jan 31 2027. Saving replaces the schedule. No automatic changes to your database. Expected example: PO 1200058439, original machine SLF01, Clinton Dec 2 03:01:20, Leon Dec 2 02:01:20, shift date Dec 1 Night, Carlos / Juan. If different, export Analytics > Personnel > Export assignment audit and investigate. Future rotations not guessed.

Presentation: missing chart values remain null; lines connect actual observations. Financial signs are preserved. Report detail pages use the included defect costs, separate from official Net Workloss. Configured exclusions compare exact normalized code AND name, and respect the catalog exclusion flag. No new exclusions are silently added. No database migration.

Validation: TypeScript syntax transpilation (217 files), local import paths, direct SQLite tests for exclusion matching and 5 personnel cases. Full typecheck, Vitest, PDF render and visual validation require your installed dependencies and environment. Manual local edits after the provided ZIPs cannot be verified.
