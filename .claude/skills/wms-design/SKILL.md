---
name: wms-design
description: Design or review Workloss Management Studio screens, bento layouts, KPI cards, responsive visual hierarchy, themes, and UI quality against an approved reference.
---

# Workloss interface design

Read `docs/DESIGN_SYSTEM.md` first. Inspect the target route, feature components, existing appearance tokens and active saved preferences. Find actual reusable primitives before adding new ones.

1. Define the screen's decision in one sentence. Identify the dominant metric, supporting explanation, and the next drill-down/action. List existing functions to preserve.
2. Use an approved screenshot/prototype if provided. Otherwise propose a compact layout specification before broad edits. Do not interpret "premium" as a palette change.
3. Build using the existing Card, Button, typography, surface/radius/spacing/series tokens and theme settings. Scope new CSS to the feature; avoid global overrides. Use a 12-column layout, vary card dimensions and information hierarchy, and avoid repeated same-size boxes. Prefer clear space, short labels, and meaningful chart encodings.
4. Preserve light/dark, all registered styles, high contrast, keyboard focus, reduced motion, number formatting, global filters, scroll and drill-downs. Never hardcode sample data into production.
5. Keep Classic and saved widget layout available when working on Premium Overview. For other screens, preserve all existing features or make an explicit non-destructive alternative.
6. Render at 1366x768, 1440x900 and 1920x1080 using demo data; inspect both Glass/light and Obsidian/dark plus any changed themes. Check long program codes, no-data/loading/error, zoom, keyboard focus, narrow width, and 90-day filters. Use Playwright or the available browser tool if authorized. Store sanitized screenshots locally or as permitted artifacts.
7. Compare before/after with the design system acceptance checklist. Correct visual defects before declaring done. Record actual screenshots and limitations; code-only review is not visual approval.

Current approved direction: Overview Premium (hero + KPI grid + machine/target + Mori + program/class ranking + radial defect mix). Next focus: Flame Productivity, not another theme expansion. Read the existing feature implementation rather than rebuilding it.
