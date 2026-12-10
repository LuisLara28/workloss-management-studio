# Material Studio 2.0 — first increment

This is a workspace-only extension on top of visual-studio-phase-1. No database migration, dependencies, report formulas or PDF renderers changed. Existing preferences parse with defaults. Settings are persisted by the existing appearance provider and mirrored for early paint. The global material affects cards and KPI tiles; secondary buttons retain theme by default except Hybrid/Neumorphism. Explicit overrides take priority over the theme and Motion Studio glass; choosing Follow theme retains those original styles. Primary and danger buttons, navigation and form inputs retain semantic styles.

Liquid glass is a CSS approximation (static optical highlights, not physical refraction). Six built-in presets are provided; user-saved presets, per-theme material profiles, navigation/input styling, PDF expansion and new backgrounds remain pending.

Validation: run npm run typecheck, npm test and npm run build. In the desktop app, test each material on light/dark and an animated/custom background, check contrast with bright/dark videos, verify persistence after restart, keyboard focus, low-power mode and previous PDF behavior. Automated preference tests added; desktop rendering and full build not executed here.
