REPORT CENTER V6 — Executive export and financial materiality

Base: workloss-studio-source.zip supplied 2026-12-07 + Theme Identity V5.
Extract this patch over the project root (after V5). No new dependencies or database migration.
Run npm run typecheck, npm test, npm run build, and npm run dev (or npm run tauri dev).

Daily / Weekly / Monthly / 28-Day reports:
- Print-first executive brief: current/prior Finished Goods Cost, calculation base, Net Workloss, rate, loss concentration, priority program bars. PDF uses a cold, printable identity independently of screen theme. Detailed tables follow the brief.
- Current/prior windows have equal calendar duration and identical filters. Historical chart covers eight consecutive 7-day windows ending on the report date; no cost observations are omitted, not replaced by zero. The existing calculation configuration supplies the base and rate. FGC is monetary production value, not physical output.
- Investigation focus controls are session preferences: positive program Net WL >= $100 AND >= 1% of positive named-program loss, OR included positive defect cost >= $100 (positive Net WL required). Highest Net WL first, at most five. Nonpositive net with material defect cost appears separately. Default individual defect cost $50; small and overflow positive defects are grouped into Other. Configured defect exclusions are preserved. These defaults are suggestions, not approved business rules.
- Program share = program signed Net WL / official signed report Net WL, when the latter is positive; may exceed 100% when credits exist. Positive loss coverage = selected positive net / total positive named-program net; separately reports other positive loss, signed credits, unassigned/residual and remaining net. Neither cost totals nor investigation status are modified.
- Selected program detail includes prior FGC, prior WL and shares. Weekly/monthly/28-day detail is limited by the same rules; existing Executive Summary retains its separate recurrence rules, adds FGC comparisons and program contributions.
- PDF, preview and tabular exports share the report model. Excel/CSV remain data exports, with raw numeric columns and explanatory notes, not graphic copies of the PDF.

Verification: isolated TypeScript compilation of priority.ts and direct assertions for selection, coverage, signed adjustments, caps, exceptions, grouping and rules. Syntax checked changed TypeScript. Full npm typecheck, Vitest, build and real PDF render/visual review are pending because npm dependencies are not installed and the offline cache lacks required packages. Check exported PDF for normal and empty periods, narrow/wide tables, long program names and negative or zero signed totals. Report periods use the currently retained Cognos snapshots, not an immutable historical ledger.
