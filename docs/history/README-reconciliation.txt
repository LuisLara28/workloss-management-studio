WORKLOSS MANAGEMENT STUDIO - FINANCIAL RECONCILIATION V1
Extract into the existing workloss-studio root. Back up the existing code first.
New tab: Data Management > Reconciliation.
1. Refresh Excel as normal, then use Program_PO_Workloss (already adjusted Pre-Lam), not Raw Data.
2. Copy the column headers and records for the same RunDate window. Numeric display preferably 4 decimal places, US grouping/decimal separators. Dates MM/DD/YYYY or ISO, order numbers as text. Paste directly into the tab.
3. Select the same completed production dates, run reconciliation, export reconciliation CSV.
4. CSV includes every matched or unmatched key and per-field differences. Share CSV to investigate real differences.
Read-only: no SQLite writes or migrations. Key: booked machine + RunDate + PO; no global filters or downstream attribution. All booked cost records vs Excel, plus an explicit bridge to Overview (in_analysis) and Production Orders (in_analysis and listed). No-cost orders are counted separately. Missing records and mismatching snapshot dates are review items; equal cost is not proof of source completeness. The comparison tolerance is 0.01 USD per field per key; copying displayed rounded numbers can cause differences. No automatic corrections.
Tests performed in authoring environment: TypeScript transpile syntax checks, strict standalone comparison typecheck, 12 JS assertions and 6 SQLite assertions on synthetic inputs. Full typecheck, Vitest, desktop UI and real data not verified here.
Run npm run typecheck, npm test, npm run tauri dev.
