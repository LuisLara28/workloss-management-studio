Workloss Management Studio — Immersive Workspace V10
Apply over V9 (workloss-report-custom-themes-v9.zip). Back up the project first.
Extract this ZIP into the project root, replacing the listed source files. No npm dependencies or SQLite schema changes.

Settings > Appearance > Workspace layout:
- Follow theme (default): Glass uses the immersive workspace; all other themes use classic navigation.
- Immersive: use the floating workspace with any of the 15 themes.
- Classic: keep the original navigation geometry (including the Field frame).
Ctrl+B expands/collapses the sidebar, with separate remembered states for classic and immersive.
All existing routes remain accessible in the side rail; dock links return to the last visited route in each group during the mounted dock session. Module form/session and global filters remain unchanged.
Glass now uses a pearl/emerald material identity, light and dark; the theme gallery displays the new workspace. Normal text and semantic status colors remain distinct. Dark line/area glows use the actual series color. No simulated measurements added. PDF uses the existing V9 light palette resolution, so Glass prints with its revised colors; PDF layouts and pagination not changed.

Run npm run typecheck; npm test; npm run build; npm run dev (or npm run tauri dev).
Validation here: 16 TS/TSX files transpiled without syntax diagnostics; 60 direct assertions for the pure layout and chart preference functions; palette generator passed all 30 blocks (only 2 Glass palettes changed versus V9); Chromium standalone representative shell fixture tested at 520, 768, 1024, 1600 pixels in light and dark. No horizontal overflow in fixture; dock stayed outside the scroll area; rail color verified. Fixture is not a rendering of the React app. Added Vitest tests for legacy preference parsing and layout selection; full npm compilation/Vitest/Tauri and live rendering of modules are pending (dependencies absent in this environment). Existing calculations, DB and report models not edited.
