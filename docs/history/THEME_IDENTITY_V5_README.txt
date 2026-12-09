THEME IDENTITY V5 — Workloss Management Studio
Base: workloss-studio-source.zip uploaded on 2026-12-07, including the user's latest Claude changes.
Extract into the existing project root and overwrite the included files. Back up first.
No changes to calculations, migrations, dependency versions, import logic, or database content.

Settings > Appearance: 11 different material and chart identities, with a local miniature for each style.
Settings > Appearance > Chart Studio: Follow theme identity (default, also for saved preferences without the new field) or Custom visualization (restores the previously stored bar/line/hero selections).
Per-chart overrides remain available. Existing style, density, dashboard arrangement, accent and motion settings are retained under the existing upgrade rules.
Glass uses translucent surfaces and backdrop blur; Verdant uses a local SVG contour/leaf pattern; Frosted keeps its technical weave; Carbon uses a composite grid, and other styles have distinct panel geometry and graphic defaults. No external image assets.
Palette source scripts/palettes.py generates the CSS. Core marks retain prior contrast and colour-separation checks. Categorical colours use a wider lightness/chroma range to avoid forcing orange/brown; simulated protan/deutan separation is still checked between adjacent categories. Amber remains available for actual warning states. Text/mark contrast is checked against the base surface, not all composited backgrounds.
Metric roles use semantic tokens; unexplained is salmon, above-target marks use the alert color, normal action/savings cards no longer use a categorical warm fallback. Printed reports remain on their separate white palette with adjusted accents and neutral labels.
Performance trend in Program Investigation uses a flex-growing plot, with a 300px minimum, so the chart can fill the height beside the defect fingerprint.

Verification performed in this environment:
- palette generator completed for 22 style/mode combinations;
- TypeScript transpile diagnostics for 18 changed TS/TSX files;
- strict standalone tsc check for theme-identities.ts and kpi-accents.ts;
- direct Node assertions: 22 first-paint/preset comparisons, 11 distinct chart presets, 4 semantic mappings;
- CSS parse checks for both stylesheets and SVG XML check.
Full npm typecheck, Vitest, build and browser/Tauri appearance were NOT run: offline npm cache lacks zod and other project dependencies, local Node is also older than several locked dependencies require.
On your working installation: npm run typecheck; npm test; npm run build; npm run dev (or npm run tauri dev).
Visual acceptance: switch all styles in dark/light; verify Glass translucency, Verdant organic pattern, Frostered no mustard line, chart settings switching both ways, Overview above-target marks, PDF print colors, and Program Investigation trend beside eight defects.
