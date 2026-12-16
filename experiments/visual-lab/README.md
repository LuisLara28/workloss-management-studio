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
