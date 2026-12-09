DAILY PDF V7 — Compact executive report

Base: Report Center V6 (verified against the V6 ZIP). Extract over the project root.
No database changes, new dependencies, calculation changes or materiality-rule changes.
Run npm run typecheck, npm test, npm run build, npm run dev (or npm run tauri dev).
Then generate Daily Workloss PDF from Report Center.

Daily PDF only: distinct compact A4 landscape renderer. Page 1 has four larger KPI tiles,
prior-calendar-day FGC / Net WL / rate and calculation base, a single rolling 28-day strip,
compact 8-week FGC bars and rate points, and top five priority programs with signed net shares.
Positive named-program loss coverage is reported separately from signed net share; the latter
can exceed 100% due to offsets. Other positive loss and other signed net are retained.
Page 2 shows positive-loss machines/classes (up to five per breakdown), with the whole bar
highlighted when its actual rate exceeds its applicable target. Overall and Flame 1/2 included
defects are shown separately, with costs and shares; selected credit exceptions are referenced.
Subsequent pages: one per selected program, prior FGC and WL, contribution, a production quantity
ring, defect cost bars and unexplained cost/% in salmon. Defect amounts are separate from net WL.
All detailed data remains in the selected preview/Excel/CSV sections. No independent dense
priority economics table, historical chart page or secondary KPI page in the Daily PDF.
Notes or unusually long filter scopes can add pages. Excluded sections are not reintroduced.
Very long chart labels may be shortened visually; exact names remain in the data exports.
Other report kinds retain V6; preview remains the data-oriented preview, not a PDF facsimile.

Validation: six scenarios exercised the actual layout logic against a recording PDF adapter,
including default five-program output (7 pages), empty/filtered sections, long filters, negative
values, missing history, incomplete data and custom notes. Representative pages were drawn
with ReportLab from the recorded operations and visually reviewed. TypeScript strict checks
on the new module with structural dependency declarations and syntax checks passed.
Actual jsPDF rendering, full npm typecheck, Vitest and build remain pending: dependencies
are not installed in this environment. Added real jsPDF regression tests for the user's setup.
