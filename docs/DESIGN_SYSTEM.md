# Omikora visual design system — v1

Corporate brand: Omikora / Operational Intelligence, with the approved Ensō mark. See `docs/BRAND_IDENTITY.md`. Corporate jade is not a chart series or status color and must not override theme preferences.

Status: design guidance approved for the Premium Overview direction; implementation must still be visually verified. This is not a new global theme or a replacement for Appearance Studio.

## Design intent
The product should read as an analytical workbench, not a collection of interchangeable cards. Each page answers: what happened, why it matters, what to inspect next. Reference directions: Tallylane for editorial bento hierarchy and contrast; Agenvolt for industrial operational workflows; FELVRA for concentric quantitative rings. These are inspirations, not assets to copy verbatim.

## Structure and hierarchy
- Global navigation, filters, date range, data freshness and current scope stay recognizable. Keep the first decision visible without unnecessary scrolling.
- Use 12 logical columns: primary analytical block 7–8, supporting block 4–5; stack when there is insufficient width. For comparison panels use equal columns where comparison is the point. Avoid filling every gap with another card.
- Use existing --gap, --r-card, --surface, --ink, --line, --series-* and semantic state tokens. Prefer padding of about 14–20 px for large cards, 10–14 for compact rows, with adaptation to the density setting. Preserve active material, theme and number preferences.
- Headline metric approximately 32–44 px, secondary KPI 20–28 px, section titles 14–17 px, supporting text 11–13 px where readable. Use tabular numbers, units and clear contrast; avoid decorative uppercase on every heading.
- Hero may use a contrasting surface with legible chart tokens, not a hardcoded global background. Avoid gratuitous glows, heavy shadows, gradients on every element, long duplicated explanations or colorful status decorations.
- Sparklines and progress graphics encode actual data; status colors are semantic and labels remain visible. Animation is optional, subtle and respects reduced motion.

## Screen recipes
### Overview Premium
Top row: dominant Net Workloss and rate/target context, daily trend and production-value strip; supporting FGC, unexplained cost, evaluated target days, investigations. Middle: machine rate with target marker and Net WL; Mori local signals with a path to the existing coach. Bottom: ranked positive program/class losses, radial included-defect mix (actual remainder, denominator labeled), action/savings links. Premium is a distinct presentation; Classic preserves the editable dashboard widgets and all existing functionality. No fabricated demo values in live view.

### Flame Productivity (next)
A machine/period header with scope and source status; OEE hero with independent Availability/Performance/Quality rings and approved OEE value; separate trend and target context; six big losses/cascade and planned/unplanned downtime distinctions; program/order/shift detail and relevant local Mori observations. Keep OEE Studio, filters, evidence capture, exports and existing diagnostic depth accessible. Preserve raw rates over 100% and label anomalies. Do not invent missing data.

### Analytics and investigations
Use a clear ranking and readable program/class identification, full names on drill/export, scoped defect mixes, recurrence/concentration context and period comparisons. Investigation/TBP/A3 follows evidence → analysis → action → follow-up. Existing snapshots and records stay intact. Report Center retains its approved vector print layout; changes are scoped to requested pages.

## Visual acceptance checklist
- [ ] Dominant metric and period obvious within five seconds.
- [ ] Layout materially differs from generic uniform cards where a redesign is requested; not just a new palette.
- [ ] 1366x768, 1440x900, 1920x1080 checked; no clipped figures, overlapping labels or unintended horizontal overflow.
- [ ] Glass/light and Obsidian/dark plus affected themes inspected with identical synthetic data; semantic colors and contrast readable.
- [ ] Existing filters, drill-down, keyboard focus, saved preferences and Classic route tested.
- [ ] No data, zero/negative values, large amounts and long program names handled without misleading visuals.
- [ ] Graph labels show unit, scope and denominator; nothing fabricated.
- [ ] Side-by-side reference / actual screenshots reviewed, differences listed, owner sign-off for major departures.

Screenshots and reference assets must contain demo data only. A mockup does not establish that code renders correctly. If the browser or build is unavailable, record visual acceptance as pending.

## Signature hero surfaces (Overview Premium)
Frosted's original frosted-weave.svg is the visual benchmark. Each other registered theme has its own static vector motif in public/hero-surfaces, mapped in premium-overview.css. Use theme-native surface, ink, series, edge and shadow tokens in light/dark; the motif is behind content, non-interactive and faded for legibility. Do not reuse one pattern across all styles, change Classic, introduce external assets or add background animation. Review all themes visually before release; asset coverage alone is not visual approval.

## Executive Overview (Omikora)
Executive is the default landing presentation; Workloss retains the previous Premium view and Classic retains the editable widgets. Executive has its own calendar range (28 days ending yesterday by default), independent of specialized Workloss filters. Show independent flame OEE, financial Workloss, all imported equipment events, current improvement register and fiscal-month verified savings; no blended plant score. The financial reporting cutoff applies only to Workloss. Show observed dates and distinguish no records, no duration, loading and errors. Keep existing analytical routes and explicitly label that detail pages retain their own filters. Current register figures are not historical snapshots. Preserve OEE policy/targets and classification; no new business formula. Visual and local regression validation pending.

## Commercial navigation
Use `src/app/navigation-areas.ts` as the common registry for Studio, Field, immersive dock and breadcrumb. Performance: Overview, Flame Productivity, Downtime, Production Orders. Quality: Workloss Analytics, Program Explorer. Continuous Improvement: Program Investigation, Investigations, Action Tracker, Projects. Intelligence: Plant Intelligence and Report Center. Administration: Data Management, Productivity Data, Settings. Mori remains a global assistant, not a duplicated route. Keep the legacy route groups for internal consumers, stable paths, IDs and shortcuts; do not add placeholder modules or relabel flame-only OEE as plant-wide. All existing modules remain reachable. Review five dock items at 1366px and narrow widths. No calculation, storage or release changes.

## Refined palette pilot
Frosted (steel blue, turquoise, violet, bronze, titanium), Obsidian (lime, electric blue, violet, copper, jade) and Aurora (emerald, blue, violet, gold, orchid) use stronger default chart series, with deeper light-mode variants. Keep category, rate, financial and sequential tokens aligned. Existing good/bad/warn, above-target, accent, material, saved custom palettes and print colors are not replaced. The static contrast test checks 3:1 against each theme's surface-2, not every translucent composition or actual rendering. Review the three themes before extending to the other 21. Frosted's original SVG remains unchanged. Built-in custom preset values remain as previously shipped; selecting Custom is not the same as following theme defaults.

## Motif pilot: Obsidian and Aurora
Obsidian uses irregular layered mineral facets, fine machining grain, inset seams and selective edge highlights. Aurora uses two curved atmospheric ribbons, variable-density contours, fine filaments and restrained particles. Both are static local SVG alpha masks with theme-native lighting, not new animated backgrounds. No external assets, SVG filters or new dependencies. Original Frosted weave and other 21 motifs are untouched. Review the rendered heroes in light/dark modes with custom palettes before extending this direction. The static asset tests do not establish visual quality or actual frame performance.

## Typography Studio
Appearance > Typography adds Geist or system interface font, reading scale 100/108/115%, theme/medium/semibold/bold heading weights and tabular/Geist Mono numbers. Default is the original interface. Preferences are independent of theme, saved through the existing appearance schema, applied before React, included in portable profiles, and reset separately. Reading scale increases rem-based spacing and selected fixed-pixel text; it is not a universal SVG/chart zoom. Heading overrides target shared page and card headings, mono targets tabular values. No new fonts, remote assets or dependencies; PDF fonts and numeric precision unchanged. Validate 115% with Windows scaling and small windows before release. Sora/Inter remain proposed, not installed.

## Background Studio: technical surfaces
Technical Grid adds an anchored engineering lattice, sparse moving traces and low-key intersections. Particle Wave adds two perspective particle sheets, row-batched dots and subtle contours. Both use the existing Canvas 2D clock, adaptive resolution, theme palette, opacity, motion speed, intensity, low-power mode and still thumbnails. Expose only the scene parameters used by each renderer. Both are opt-in; all prior backgrounds and defaults remain. Contrast estimation is intentionally unavailable for the two layered scenes; inspect actual preview. No external images, WebGL requirement, dependencies or report changes. Review motion and contrast in light/dark, reduced-motion and 125% Windows scaling; actual rendering performance is not yet measured.

## Existing background refinement
Aurora Flow uses bounded layered ribbons, fine fibres, localized light pools and a quieter reading zone. Liquid Glass adds asymmetric panes and layered optical highlights without introducing additional backdrop filters. Obsidian Flow keeps the existing GPU scene and fallback; the overhead reflection uses defined smoothstep ordering and a restrained secondary strip light. No settings migration or new dependencies. Actual WebGL compilation, animation cost, contrast and appearance still require browser/Windows verification. The existing Canvas Obsidian fallback is unchanged; its scene controls are not expanded here.

## External shader evaluation (experimental)
The owner rejected the quality of the handwritten background motifs. Evaluate actual Paper Shaders in `experiments/visual-lab`, using the independently installed, pinned package; compare with the original Aurora renderer under a sample dashboard. Do not claim visual approval from static code or conceptual illustrations. No production settings, report changes, or dependency integration until the owner approves rendered examples and the dependency/license/Windows QA gates pass.

## React Bits evaluation
Visual Lab now offers optional local downloads of five real React Bits components, pinned to `6d8aba2fb120c47160fa415418daff032386372a` with verified file digests at install time. Compare against Paper Shaders using the same demo and palettes. Keep third-party source out of git and review the Commons Clause before product distribution. No production integration or release until visual and runtime QA.

## Paper Shaders workspace pilot
The owner approved the comparative Visual Lab direction. Add four opt-in Paper backgrounds to Appearance Studio, pinned to the evaluated version 0.0.84. Old defaults, themes and background IDs remain. Selected effects are loaded lazily; gallery tiles are approximate static swatches rather than GPU renders. Low-power and reduced-motion pause the shader. Theme palettes, per-theme preferences, scene scale, accent influence, opacity, glass and profile export follow the existing settings. WebGL context availability/errors use theme fallback; no claim of measured contrast or verified render success. Root package.json now pins the dependency; npm registry access was unavailable to the agent, so run npm install on the owner's workstation and review/commit the resulting root package-lock.json before npm ci or release. Check license notices, full tests, Chrome and WebView2 rendering and performance. React Bits stays in private local Visual Lab pending distribution review. No release/version bump.

## Chart engine evaluation
The isolated Visual Lab adds Chart Lab with a compact bento dashboard, real ECharts 6.1.0 gauges, trend, Pareto, and heatmap, and direct comparison with the current radial. All values are synthetic; no production formulas or chart renderer changes. Use shared scales that expand above 100%, no imputation of missing observations, and preserve targets. Before adopting ECharts, verify labels/targets, responsive layout, bundle and rendering cost, Windows/WebView2, accessibility and report parity. Do not infer visual approval from source code. The new dependency remains experimental.

## Executive ECharts pilot
Owner approved Chart Lab direction. Executive Overview now offers a session-only ECharts/Classic selector, default ECharts, using modular SVG gauge and trend charts. Existing bullet mode and classic SVG remain. Gauge uses the original dynamic common scale and explicit target marks, and the supplied OEE center value (no calculation changes). Trends preserve calendar gaps and stepwise effective targets; no imputation. Custom theme palette, tooltip preference and reduced-motion are respected. Other modules, report charts and calculation engines are unchanged. Lazy loading and error fallback retain old charts. New root dependency echarts 6.1.0 requires npm install and root lockfile review/commit before npm ci/release. Three pure-model tests added; compile, actual screenshot, ECharts target-marker geometry, performance, keyboard/tooltip and WebView2 verification pending. No release bump.

## Flame Productivity ECharts pilot
Reuse Executive gauge (source-supplied aggregate OEE, independent pillars, target markers, dynamic scale) and SVG chart lifecycle for Flame Premium. Premium has session-local ECharts/Classic charts selection; Classic page still uses its original KPI tiles and Recharts. Machine trend retains day/week/month and OEE/A/P/Q selectors, original summed-component values and run-time tooltip; insert empty calendar buckets only between observed endpoints, including in the classic comparison. Both-machines ratio uses available observed records and does not prove full machine coverage. Explicit gaps stay null, zero and above-100% raw values survive. OEE Studio, loss cascade, six big losses, programs/orders/shifts, evidence, filters, policies, calculations and reports remain untouched. Compact cards use existing tokens, no new dependency. Three pure model tests added; compile, screenshot and native performance/target geometry checks remain outstanding. No release bump.

## Workloss Analytics ECharts pilot
Premium and Pareto tabs share an in-session engine switch. Premium hero renders signed daily Net Workloss and a separate aligned FGC chart, retains area/line/bar/dots and step/smooth preferences (matrix retains the original), with missing dates and effective-target tooltip. Defect mix uses ECharts independent gauges or donut for existing radial/donut choices; bars keep original. Full Pareto adds a chart for up to ten positive groups, using the existing complete-denominator cumulative shares and rank numbers mapped to the existing clickable table. No new aggregate, no credit deletion, no change to source queries, filter scope, target service, cost-flow, personnel, reports or drill-downs. Static fallback remains. Three model tests added, no new dependency. Verify compile, tooltip and actual rendering, especially long labels, signed costs, custom colors, light/dark and Windows before release.

## Downtime ECharts pilot
Summary and Loss Analysis have a session-only ECharts/Classic charts selector. Existing Classic presentation, event drill-downs, time model, recurrence, reasons, treatment mix, frequency/duration scatter, programs and machine/shift details remain. New SVG weekly and selected-reason duration bars use the same source aggregation, mark weeks with fewer than seven observed dates and preserve empty calendar buckets between observed endpoints. Summary includes compact machine duration comparison above existing clickable rankings. Machine/day heatmap uses existing scoped metric values, 28-day pages (latest by default), a constant full-selection scale, and blank cells distinct from numeric zero. No inference of complete import: grouped source rows can contain missing durations; the heatmap is not proof of no downtime or complete timing. No changes to classifications, denominator, raw data, or reports. Three pure-model tests added; actual rendering, color legend, typecheck and Windows validation pending. No new dependency or release bump.

## Component Studio evaluation
Compare actual Radix Themes 3.2.1 (MIT) components with a scoped Omikora adaptation in the isolated Visual Lab. Preserve functional sample filtering, keyboard interactions, dialog focus, density and theme switches. Test real rendered composition and choose components before any global replacement. Paper backdrop is optional; no root dependency, production data, component or appearance changes. Local npm install, lockfile and runtime QA required. No release bump.
