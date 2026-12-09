WORKLOSS STUDIO - Two-month crew rotation

Install over the latest project (including Visual & Report Fix V2): copy the src/ and tests/ directories into the project root, preserving relative paths. No migration or new dependency is needed.

Settings > Personnel Management > Two-month crew rotation.
1. The calendar must already contain all four machine/shift rows covering the day before the first new rotation (e.g. Jan 31, 2027). Import the confirmed calendar if missing, without losing any manual changes.
2. Select the first new rotation date (first of a month) and 1-6 periods. The default is the day after the latest closed schedule end if it is a month start; otherwise Feb 1, 2027.
3. Preview crew rotations. Verify names and dates, confirm, and Save planned rotations.
4. Future periods are planned assignments, not attendance evidence. The existing Personnel changes and Assignment history tools remain available. For personnel changes affecting several already-generated periods, review every affected period (including alternating shifts) individually.

No existing schedule rows are replaced. Any overlap (including open-ended rows) stops generation; resolve it manually rather than overwrite exceptions. The generator uses the roster on the day before the requested start, so a temporary substitution active that day must be reviewed before saving. Historic irregular rotation boundaries remain unchanged. No unattended generation is implemented.

Validation in this environment: TypeScript transpilation syntax checks; independent Node execution of the actual repository functions; in-memory SQLite append test, preservation of prior rows, rejection of duplicate saves, overlap/open-ended/conflict/missing roster and invalid date checks; subsequent extension. Vitest and full application typecheck were not run (dependencies not installed here). Run npm run typecheck, npm test, npm run tauri dev locally.
