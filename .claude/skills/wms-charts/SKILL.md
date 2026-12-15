---
name: wms-charts
description: Implement or evaluate radial rings, OEE charts, defect composition, Pareto, Sankey, heatmaps, sparklines, Chart Studio, and vector PDF chart rendering.
---

# Data visualization

Read docs/DESIGN_SYSTEM.md and the affected business metric docs. Inspect src/components/charts, src/features/settings/ChartStudio.tsx, src/features/appearance and report presentation code before creating a chart.

- Select the encoding for the analytical question: ranked bars/Pareto for priorities, line/area for trends, independent concentric arcs for KPI composition or normalized shares, heatmaps for date/shift patterns, Sankey only for reconciled additive flows. Keep conventional alternatives available.
- For FELVRA-style OEE, show Availability, Performance and Quality on separate normalized scales. Use OEE from the approved engine, not an average or sum; where the approved definition is A × P × Q, verify that exact relationship. Never conceal >100% source anomalies by silently clamping displayed values. Label missing/unapproved measures as unavailable.
- For defect mix, aggregate all positive included defect costs under current classification and filters, show the largest groups plus the actual remainder; denominator is the whole included positive cost. Do not add Net Workloss and defect costs or claim the mix is a share of signed Net Workloss. Distinguish other from unexplained.
- For targets, use evaluateRate/resolveTarget, compare unrounded values, and identify missing/negative rates distinctly. Never hardcode 2.7% or mark missing days as passing. Signed credits remain in official totals.
- Use readable legends with values, units, denominators and period; color is not the sole encoding. No dual-axis tricks or fabricated trends. Chart Studio choices must have an effect, persist and retain existing styles; use compatible options rather than forcing a chart onto unrelated data.
- For PDF use the shared report model and presentation scene; preview and export must agree. Do not add raster screenshots or a page without approval. Full program/class labels must remain available in the tabular view/exports.
- Unit-test geometry/normalization, empty and zero data, long labels, signed values and targets. Compare totals with source aggregation. Verify chart interactions and rendering in light/dark.

Reference implementation: src/features/overview/premium-model.ts and PremiumOverview.tsx are development candidates, not a claim of visual validation.
