# Product evolution roadmap — 2027

Status: proposed product requirements, not implemented. Baseline: manufacturing-expansion at 75ce113 (v1.17.0, 2026-12-14). Recheck branch head and release notes before implementation. Existing ROADMAP.md, DEVELOPMENT_STATUS.md and docs/REGRESSION.md remain authoritative for historical delivery and verification. No customer data or production examples belong in this public repository.

## Product direction

Evolve the local-first manufacturing application into a portable operational intelligence and continuous improvement workspace, usable across organizations without losing the current manufacturing workflow. Working brand only: Kaira Studio (not approved; name availability not checked). Keep the existing application/package/database identity until a separate migration plan is approved.

Core loop: observe → investigate → act → verify → standardize → reuse knowledge.

## Delivery order and acceptance gates

| ID | Work package | Priority | Status | Dependencies |
| --- | --- | --- | --- | --- |
| V01 | Appearance regression and compatibility audit | P0 | Verify current implementation | Latest source and earlier theme history |
| V02 | Restore missing themes and backgrounds, independent preferences | P0 | Proposed | V01 |
| V03 | Shared chart and surface tokens, functional preview, PDF parity | P1 | Proposed | V02 |
| A01 | Group actions into plans by investigation/project or standalone initiative | P1 | Proposed | Existing action relationships |
| A02 | My Focus, global overview and plan-specific views | P1 | Proposed | A01 |
| W01 | Workspace isolation and migration design (no production migration yet) | P1 | Proposed | Current persistence audit |
| W02 | Workspace selector, module catalog, configuration isolation | P1 | Proposed | W01 approved and tested |
| W03 | Configurable process labels, units, metrics and sources | P2 | Proposed | W02 |
| E01 | Engineering Hub: fast incident capture, evidence and search | P1 | Proposed | W01 boundaries defined |
| E02 | Daily Briefing presentation and export | P1 | Proposed | E01 |
| E03 | Trial history, troubleshooting and validated lessons | P2 | Proposed | E01 |
| E04 | Link incidents to existing TBP, orders, actions and projects | P2 | Proposed | E01, A01 |
| E05 | Legacy spreadsheet import with review and provenance | P2 | Proposed | E01, E03 |
| E06 | Recurrence and engineering impact analytics; contextual MORI findings | P3 | Proposed | Validated structured incident history |
| B01 | Product naming and branding | P2 | Decision needed | Workspace design; name clearance |
| M01 | Configurable Metric Studio and reusable industry templates | P3 | Proposed | W03 |

Priorities describe implementation order within the workstream, not promised delivery dates. One small work package per coding session. Do not duplicate work already implemented in a newer revision.

## V — Appearance

Release notes for v1.16.0 document four selectable themes (Immersive Industrial, Frosted, Glass and Studio); earlier development status documents sixteen and then twelve. The requirement is to recover the earlier choices, not to claim they are already restored. Inspect current registry and migration paths before changing them. Preserve saved preferences and media, including retired aliases where recoverable; if a previous migration discarded a choice, report that limitation rather than inventing a preference.

Keep mode, theme identity, accent, series palette, semantic status, materials, background, motion, density and report appearance independent. Preserve current advanced controls. A single preference resolver and reusable tokens should drive the app and actual preview; report preview and exported PDF share a scene. Respect offline operation, contrast, reduced motion, low-power mode and resource cleanup. Do not add remote dependencies.

Restore and verify background options against history: Aurora Flow, Industrial Topography, Material Flow, Data Network, Liquid Glass, Obsidian Flow, Ambient Particles, Industrial Landscape, Static and Custom Media. Do not replace real renderers with placeholders. Verify local media, pause/resume, persistence and navigation without unnecessary restarts.

Art direction: modern bento, editorial typography, restrained patterns, instrument-inspired charts, selective glass, strong information hierarchy. Palette concepts (background/surface/text/secondary/accent, illustrative, validate light/dark variants): Obsidian #101214/#1B1F23/#F2F5F5/#ABB6BD/#C9F85B; Nordic #F1F3EE/#FFFFFF/#25342F/#62766D/#4D8069; Ultraviolet #121122/#201E33/#F1EEFC/#B3AEC9/#B3A1FF; Porcelain #F4F0EA/#FFFCF8/#302923/#776A60/#B85C3F; Deep Ocean #0B1826/#14283A/#E8F4FB/#9DB6C9/#61D7ED; Eucalyptus #10211C/#1C342C/#E5F3EC/#AAC3B8/#9DE7BE; Cobalt #EDF1F8/#FFFFFF/#18233C/#5F6E8B/#345FE0; Ember #201A18/#2D2522/#F8ECE5/#CAB4AA/#F0A16C. Do not create redundant themes merely to match names.

Chart treatments: solid, gradients, segmented, stripes, dot matrix, lollipop, glass; track bars only for meaningful denominators. Trends: line, area, dots and step where warranted. Preserve axes, scales, values, category identity and target direction. Long rankings use horizontal bars; no clipped labels. Test 1366x768 and Windows scaling. Compare screenshots only when actual rendering is available.

## A — Action Plans

The existing action record remains the single source of truth; no duplicated TBP/project/task records. First screen shows plans with title, scope, owner, open/overdue/blocked/verified counts and progress. Opening a plan limits Kanban/table/calendar/Gantt to that plan. Retain existing Gantt grouping, dependencies, baseline and working calendar. Add standalone plans and an explicit unassigned inbox; resolve records linked to both a project and investigation without duplicating counts. Define membership rules before migration. My Focus is an optional cross-plan view for the active workspace, not the default mixed board. Completed is distinct from verified effective. Validate totals against existing actions, stable IDs, deep links, filters and notification behavior.

## W — Workspaces

First write an architecture decision record comparing separate SQLite files against workspace-keyed records. Existing desktop architecture owns one connection; browser preview uses IndexedDB. Evaluate backup/restore, switching, migrations, query cache invalidation, attachments, media references, settings, evidence and assistant scope. Prefer physical database isolation if proven practical; never silently migrate or delete the current database. A workspace selector must not expose a different workspace's rows, attachments, search hits or cached findings. Current workflows remain usable without reconfiguration.

Use generic process, equipment, order/lot, product, unit and metric concepts. Manufacturing-specific sources/formulas remain compatible adapters, not renamed formulas. Custom metrics need explicit units, numerator/denominator, aggregation, target direction, missing-value rules, versioned effective dates, data provenance and tests. Do not evaluate arbitrary user code. Templates should be configurable, not hardcoded customer profiles.

## E — Engineering Hub

MVP is a fast, usable incident log, not six independent systems. Capture date/shift, process/equipment, order/lot (optional), product (optional), issue, initial condition, intervention, result, evidence and briefing flag. Additional fields optional: impact, suspected/confirmed cause, responsible person, follow-up and validation due date. Auto-fill context from existing order records only when available. Use configurable catalogs, units and labels. Target simple capture in about two minutes; validate with real users rather than claiming it already meets the target.

Daily Briefing: selected incidents for the meeting period, status, impact, before/after images, tests, decisions and open items; presentable view and export with no duplicated records. Trial history: parameter, original value, changed value, unit, conditions, result (OK/NG/improved/pending/not evaluated), evidence and author/date. Do not infer that a short-term OK proves root cause.

Workflow distinguishes reported, troubleshooting, contained, cause confirmed, countermeasure implemented, under validation and closed/standardized; lightweight incidents can close with explicit evidence appropriate to scope. Link recurrence rather than erase history. Promote selected incidents to existing investigations/TBP and action plans; use existing attachments and evidence infrastructure where safe. Preserve IDs and provenance. Link official losses without adding incident impact twice.

Historical import: preview Excel sheets, detect dates/orders/issue blocks, preserve original filename/sheet/cell or drawing reference and associated media; review ambiguous mappings and multiple incidents; idempotent import and rollback. Never automatically treat missing or inferred fields as confirmed. No real spreadsheets, photos or identifiers committed.

Analytics: counts by issue/equipment/product/component, normalized rates with valid exposure denominators, time to containment versus verified closure, repeated incidents, trial results with unknowns separated, verified impact only. MORI can surface matching historical evidence and uncertainty; it must not automatically change equipment settings or assert unverified causes.

## Definition of done

- Read current source and existing docs; list scope and acceptance criteria for one task.
- Work on a separate branch based on the latest agreed development head; do not overwrite or merge other agents' work.
- Prefer existing shared components, repositories, services and migrations; additive, reversible schema changes where possible.
- Preserve official calculations, history, settings, imports, attachments and offline functionality.
- Test relevant behavior and run npm run typecheck, npm test and npm run build before a release; npm run test:rust for backend changes. Follow docs/REGRESSION.md. Windows, GPU and real-data validation must be marked pending when unavailable.
- Report exact files, test outcomes, known limitations and manual verification steps. Update delivery status only with evidence.
- Use synthetic fixtures; never publish credentials, customer data, production exports, database files, evidence media or local private paths.

## Next session

Start with V01 if visual recovery has not been completed on the latest branch. Otherwise take A01. Do not combine visual, workspace, branding and engineering changes in one implementation request. This file is a product backlog, not authorization to implement every item at once.
