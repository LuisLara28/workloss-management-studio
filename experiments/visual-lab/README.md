# Omikora Visual Lab — external shader evaluation

This is an isolated experiment, NOT an integrated Appearance Studio feature or production release. It uses the real Paper Shaders React package pinned to 0.0.84 (Apache-2.0), with Mesh Gradient, Warp, Grain Gradient and God Rays. Current Aurora is the existing Canvas renderer for visual comparison. The dashboard overlay is illustrative. No plant database or stored Omikora settings are accessed.

## Run (PowerShell, repository root)

```powershell
npm --prefix experiments/visual-lab install
npm --prefix experiments/visual-lab run typecheck
npm --prefix experiments/visual-lab run dev
```

Open http://localhost:1422. The production workspace can run on 1420 independently. The experiment has its own manifest and locally generated lockfile; the agent could not reach the npm registry to generate or verify the lockfile. Do not merge the experimental dependency into the root package or release a build before verifying license notices, the lockfile, WebView2 behavior and GPU cost. The root package and lock remain unchanged.

Compare with Current Aurora, turn off Dashboard overlay to inspect the effect, then restore it to assess text and chart legibility. Choose a palette or change four colors; adjust movement, optics, card opacity and reading veil. Low-power mode pauses the effect and lowers the pixel cap. Animation is disabled on blur and reduced-motion. WebGL2 availability only checks context creation; successful shader rendering is not established by that probe.

Official references: https://github.com/paper-design/shaders and https://shaders.paper.design/. Paper Shaders code is imported through npm, not copied or recreated. Preserve upstream LICENSE/NOTICE when distributing. React Bits is intentionally deferred until the applicable component license and dependencies have been reviewed.

Acceptance: actual screenshots/video in light/dark, compare the baseline, inspect in Windows Chrome and native WebView2 in a later integration, measure task-manager GPU use, confirm no errors and pause behavior. Only approved effects should enter Appearance Studio.

## React Bits comparison (phase 2)

```powershell
npm --prefix experiments/visual-lab run install:react-bits
npm --prefix experiments/visual-lab run typecheck
npm --prefix experiments/visual-lab run dev
```

Stop the previous Vite server before installing, then restart. The optional installer fetches the five official TypeScript/CSS variants of Silk, Liquid Chrome, Iridescence, Light Rays and Dot Grid, plus their license, from upstream revision `6d8aba2fb120c47160fa415418daff032386372a`. All eleven files are checked against their upstream Git blob digests before writing. No third-party component sources enter git; the local vendor directory is ignored. The inspected versions import React and CSS only; no extra npm package is needed. Runtime rendering is local. The initial download requires internet access to raw.githubusercontent.com.

React Bits license: MIT + Commons Clause, allowing use in applications while restricting standalone component redistribution and substantially similar hosted tools. Keep its full local LICENSE.md and check the intended distribution terms before release; this evaluation is not a distributed component library. The installed components are used unchanged through adapters. All control props were checked against the pinned upstream interfaces. Pointer interaction is opt-in; disabling animation, window focus loss, low-power mode and reduced motion request pause or speed zero and disable interaction. A settling frame may still be drawn by upstream. Only one effect mounts at a time. Dot Grid is pointer-driven, not time-driven. The vendor modules are transpiled by Vite; the optional glob is not a full upstream TypeScript validation. Real WebGL2 rendering, actual GPU load, license compliance of any final integration and native WebView2 behavior remain release gates. No visual quality claim is made until the owner evaluates the actual effects.

## Chart Lab (phase 3)
Install the new pinned dependency with `npm --prefix experiments/visual-lab install`, run the existing typecheck and dev scripts, and open http://localhost:1422/?view=charts. Apache ECharts 6.1.0 uses modular imports and SVG; the existing Omikora PillarChart is imported directly for comparison. No root dependency or production changes. The bento layout is a prototype. Compare normal, above-100% performance and missing observations; OEE is the product of the three independent ratios only when all are present. Gauge targets are listed rather than marked on rings (the existing radial retains markers). The trend does not connect missing observations; Pareto includes all five synthetic costs; heatmap blanks are missing. Verify the actual renderer and chart labels, tooltip behavior, responsive composition and license notices. ECharts package is Apache-2.0. Local npm install and lockfile verification required; agent has not compiled/rendered this experiment.

## Component Studio (phase 4)
Install the pinned `@radix-ui/themes@3.2.1` dependency using `npm --prefix experiments/visual-lab install`, run typecheck and dev, then open http://localhost:1422/?view=components. Uses the real Radix Themes cards, buttons, tabs, segmented controls, selects, text field, dropdown menus, table, progress, badges, tooltip, switch and modal dialog. No copied component-library source. Library mode uses default Radix styling; Omikora mode compares a locally styled composition using the same components and state. Four illustrative palettes, radius, scale, solid/translucent panels, layout, optional real Paper Mesh Gradient and motion controls. All action filtering, ordering and status changes operate only on in-memory sample data; reset restores the sample. Opportunity is not verified savings. No existing app UI is replaced. Radix Themes MIT license: https://github.com/radix-ui/themes; API documentation https://www.radix-ui.com/themes/docs/components. The agent has not installed the dependency, updated the lockfile, compiled or inspected the actual browser rendering. Verify keyboard focus, modal Escape/return focus, light/dark contrast, theme portals, reduced motion, WebGL availability and Windows scaling before integration. Do not treat this as a production component system or claim accessibility compliance without testing.
