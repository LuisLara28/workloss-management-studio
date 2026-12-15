# Omikora — project instructions

Brand approved: Omikora — Operational Intelligence, Ensō symbol, Mori assistant. Formerly Workloss Management Studio. See `docs/BRAND_IDENTITY.md`. Keep the existing internal package, Tauri identifier, installer product identity and updater conventions until an explicitly authorized upgrade-compatibility review.

Local-first manufacturing analytics desktop app (React/TypeScript, TanStack Query, Recharts, Tauri/Rust, SQLite). Work in English for application UI, code and technical docs; communicate with the owner in Spanish unless requested otherwise.

## Non-negotiable rules
- Start with the current branch, git status, recent commits and the owner's exact scope. Preserve unrelated changes. Never restart an approved design or remove existing functions to make a screenshot look better.
- Keep SQL in repositories, business calculations in services, presentation in features/components. Use the existing filters, target resolver, number formatters and database adapter. Read docs/CALCULATIONS.md and docs/PRODUCTIVITY.md for affected metrics; current verified code and owner-approved rules take precedence over stale docs. Report conflicts.
- Do not change formulas, classification rules, historical evidence, schema, import mappings or updater trust keys in a visual-only task.
- Preserve all registered themes, animated backgrounds, Appearance/Chart Studio, user layouts, filters, drill-downs, exports, accessibility and settings. Premium and Classic remain independently selectable. Avoid a new theme when the task is a layout redesign.
- Use synthetic demo data in screenshots, tests and any external design or AI tool. Never send Cognos exports, plant databases, employee data, credentials or signing keys to third parties. Do not broaden app capabilities or enable telemetry.
- Work in small reviewable slices. Before declaring a task complete, inspect the changed code and run relevant checks. For UI changes, verify the running screen against the approved design, not just a green typecheck. Say exactly what was not tested.
- Do not publish, sign, install, merge to a stable branch or bump a release merely because a development task is complete. The owner must request a release or merge. Never print or copy the private signing key.
- Keep user-facing summaries concise: scope, files, checks/results, visual evidence, known limitations, next action. Do not claim to have run a command or tested Windows when you have not.

## Project skills (load only what the task needs)
- wms-design: new or redesigned interface, layout and visual quality.
- wms-charts: advanced visualizations, Chart Studio and report scene charts.
- wms-manufacturing: Workloss, OEE, productivity, data reconciliation.
- wms-mori: contextual assistant and evidence-based insights.
- wms-qa: testing, visual regression, code review.
- wms-release: owner-requested packaging and signed updates; manual invocation only.

See docs/AGENT_WORKFLOW.md for handoff rules and docs/DESIGN_SYSTEM.md for visual acceptance criteria. Use the approved designs as references, not as data sources. Plugins (e.g. frontend-design, Playwright, Context7) are optional helpers; check availability and do not spend quota installing duplicates.
