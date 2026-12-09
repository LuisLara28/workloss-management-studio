Report Theme & Compact Daily V8
Apply on top of Daily PDF V7 (and V5/V6). Extract into the project root.

- All PDF exports from Report Center resolve the light palette of the active Appearance style. No theme switch, DB migration or dependencies. The non-Daily layout is retained. PDF chart treatments are print-safe vector approximations of theme materials.
- Daily restores observed daily Net WL and WL% for the rolling 28 days; FGC and weekly rates remain in the 8-week comparison. Missing dates are not synthesized.
- The cover keeps four KPIs, rolling summary and priority ranking. A short note about signed net share is kept when credits affect interpretation.
- Drivers use categorical defect colors consistently within a report, target warnings on bars, and separated panels.
- Up to three priority programs per review sheet (five priorities -> four total pages when all general sections selected). Full names, exact financial data and long methodological notes remain in preview/Excel/CSV; program/defect names may be shortened in PDF when long. Notes or long filter scope can add pages.
- Appearance gallery offers Current, Light/PDF and Dark sample previews, theme motifs and swatches. It uses existing theme choices, not new themes.

Run npm run typecheck, npm test, npm run build, npm run dev. Export Daily with each preferred style.
Validation: strict isolated TypeScript check of the daily renderer and theme helper against API stubs; syntax transpilation; layout recording via jsPDF-shaped test adapter (6 scenarios, all 11 styles), PDF approximation rendered and inspected. Actual jsPDF runtime, full app compilation and Vitest not executed: npm dependencies absent.
