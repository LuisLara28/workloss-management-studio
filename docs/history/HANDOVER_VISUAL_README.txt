Workloss Studio — Handover Visual V2
Base: workloss-program-handover-v1.zip, applied after raw catalog V2 and visual/report fixes.
Copy the included src and tests paths over your project. No database migration or new npm dependency.
Run npm run typecheck; npm test; npm run tauri dev.
Program Investigation > Program validation & handover: click any summary counter to filter; expand a construction group for monthly details and defect composition. The monthly chart shares a scale within a group and uses each month-end target. Missing or negative values are not plotted, but signed financial values remain visible. Defects load only on expansion and use existing exclusion logic and group order IDs, not the main date filter. Percentages represent the included positive defect cost; credits are reported separately. Source gaps and no observed production remain distinct. Original status and financial rules unchanged.
Checks in build environment: TypeScript transpilation diagnostics on changed files, direct execution of chart helper assertions. Full npm typecheck/Vitest and actual desktop visual validation not performed (project dependencies not installed here).
