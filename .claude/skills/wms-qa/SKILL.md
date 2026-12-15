---
name: wms-qa
description: Run targeted or full regression tests, verify a UI against approved screenshots, review diffs, check calculation consistency and document honest test coverage.
---

# Quality gate

Read docs/REGRESSION.md and package.json. Capture current branch, head SHA and working tree; preserve unrelated edits. Choose targeted tests based on changed paths, then the full suite for release candidates.

- Standard checks: `npm run typecheck`, `npm test`, `npm run build`. For desktop/security or release checks also `cargo test --manifest-path src-tauri/Cargo.toml`. Install dependencies only when required and authorized; prefer the lockfile with npm ci.
- Cover empty, loading, error, large values, long labels, invalid/zero rates, signed adjustments, missing targets, filters, program/class grouping and persistence where affected. Test against actual service outputs rather than mocking away the behavior under test.
- UI: run existing dev/browser setup with demo data. Capture before/after at 1366x768, 1440x900 and 1920x1080; inspect Glass/light, Obsidian/dark and changed themes. Check keyboard, contrast, no clipping/overflow, scrolling, reduced motion and real drill-down. Use available Playwright/browser tools, not unverified screenshot claims.
- Reports: preview/PDF same scene, pagination, selectable text, full tabular export, correct filters, historical dates. Update: verify accepted signature, installer hash, backup and Windows update on authorized test machine; never bypass verification.
- Review the diff for unrelated changes, new dependencies, exposed secrets, real data, duplicated formulas, missing permissions, and performance. Do not access the original release key for general testing.
- Report exact commands, pass/fail/skipped counts, screenshots and untested scope. A successful build does not prove visual fidelity or Windows installation. Do not mark a gate passed if tools or fixtures are missing.
