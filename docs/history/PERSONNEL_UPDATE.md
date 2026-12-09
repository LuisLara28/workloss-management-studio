# Personnel update

Back up the current source and database before starting. Replace the listed source files; migration 009 adds one schedule table and two read-only views. The original order date and timestamp remain unchanged. No production costs are written.

Data Management > Shift schedule: paste the complete Excel table tbl_Shift_Crew_Schedule including Start Date, End Date, Shift, Machine, Supervisor, Leader (Crew optional). Validate, review, and confirm replacement. Do not paste a partial schedule unless you intend to replace the full one. Prefer ISO dates.

Production Orders includes personnel columns, local filters and exports. Workloss Analytics > Shift & personnel includes grouped costs, rates, quantities and order counts for the listed-order scope. Personnel is based on the original machine, not financial attribution. Leader is only applicable to SLF01/SLF02; tracking starts 2026-08-01. Conflicts and unknowns remain visible. The original Excel DST rule is reproduced rather than guessing a different timezone. Browser preview and desktop use different databases.

This patch does not implement global personnel filters, a dedicated heatmap or personnel cost-flow dimension. Run npm run typecheck and npm test -- tests/personnel.test.ts tests/migrations.test.ts, then npm test.
