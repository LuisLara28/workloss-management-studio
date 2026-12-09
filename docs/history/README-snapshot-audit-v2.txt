WORKLOSS STUDIO — Snapshot & Scope Audit V2
Apply over Financial Reconciliation V1 and the prior patches. Back up source and database first.
Copy src/ and tests/ into the project root, then npm run typecheck, npm test, npm run tauri dev.
No dependencies, migrations or writes to existing financial records are introduced.

Data Management > Reconciliation:
- Select same RunDate range as Excel; open UTF-8 CSV/TSV or paste Excel cells (Markdown supported).
- Enter actual Excel row count if known. Exactly 1,000 rows is a warning, not proof of truncation.
- Run reconciliation. Export reconciliation CSV as before. Delta is Studio minus Excel.
- Snapshot history: enter PO 1200056975, Inspect PO history, Export snapshot history CSV.
  Repeat for 1200057002; rename each export before saving the second if needed.
- Current and replaced versions are from active database and retained completed-import journal.
  Historical records are NOT additional financial production; do not sum versions together.
  If journal was cleared or the old row was discarded before commit, history may be absent.
  If no components remain, historical cost fields are unavailable rather than financial zero.
  Pre-Lam is evaluated with current configuration, not a recovered historical configuration.

Production Orders: Include hidden machines (UNKNOWN) includes all hidden machines that are
still in analysis; search, pagination and export use the same scope. Excluded machines stay excluded.
Overview: shows signed net cost and number of costed orders on included-but-hidden machines,
respecting the current global filters and calculation attribution. No totals are changed.

Validation: actual user Markdown export parsed: 1000 rows/1000 keys, Net WL 111549.10.
Independent CSV and signed value checks and SQLite journal fixture passed. TypeScript syntax
transpilation passed. Full npm typecheck, Vitest, UI and user's real journal remain unverified.
Do not migrate the unique order_number key or re-import/rollback CNC until source evidence is reviewed.
