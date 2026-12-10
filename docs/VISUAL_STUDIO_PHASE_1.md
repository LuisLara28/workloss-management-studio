# Visual Studio — phase 1

Independent workspace surface materials (theme, flat, glass, neumorphism, hybrid), glass opacity/blur and relief depth, early-start persistence, and light/dark/follow-workspace report modes. PDF materials use vector gradients, strokes and layered shapes in the shared preview/PDF scene. Default report mode is still light. No changes to data, filters or calculations.

Manual verification: choose each material in Settings > Appearance, adjust controls, reload; inspect light and dark workspace and all report modes, export real PDFs, check contrast and clipping. Run npm ci, npm run typecheck, npm test and npm run build. New automated report test is included but has not been run. This phase does not include custom video fixes, new animated backgrounds, 3D scenes or a full theme-specific report layout redesign.
