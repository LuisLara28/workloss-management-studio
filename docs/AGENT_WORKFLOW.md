# Shared development workflow

Purpose: ChatGPT and Claude Code can work on one repository without repeating large prompts, losing approved features or spending quota on redundant work.

## Use
Project skills live in .claude/skills/<skill-name>/SKILL.md. Claude Code discovers them when the relevant branch is checked out; start a new session if necessary. The root CLAUDE.md carries short global rules. Skills can be invoked with /wms-design, /wms-charts, /wms-manufacturing, /wms-mori, /wms-qa, or /wms-release. The last one is manual-only. These are project instructions, not a new plugin installation or additional permissions.

For each task, invoke only the relevant skill(s), point to the exact screen or file, and describe the intended change and exclusions. Example: "/wms-design Redesign Flame Productivity against docs/DESIGN_SYSTEM.md; retain the current OEE engine, filters, evidence capture and drill-downs." Add /wms-charts if implementing rings and /wms-qa for verification. Avoid loading all skills for a small change.

If a third-party plugin is already available, use it when helpful (e.g., frontend design, Playwright, documentation lookup). Never install or enable a plugin, grant access to external services, or send actual plant data without authorization. Prefer local demo data.

## Handoff
- Record branch/head, baseline, scope, files changed and pending work. Check ancestry before merging; do not infer an implementation is missing simply because it is on a different branch.
- Use a small commit per cohesive change. Do not overwrite an agent's work or publish a release automatically.
- For visual tasks, agree on a reference, implement one screen, inspect real rendering, correct differences, then reuse components. Keep a sanitized before/after and test results. No visual success claim from a prototype alone.
- For calculation tasks, verify sources and scope before changing any approved metric. For releases, use the manual wms-release skill and original signed-manifest procedure.

Current work sequence: validate Premium Overview (including Classic switch and real rendering with synthetic data), then Flame Productivity, advanced reusable charts, Analytics, Mori contextual refinement. The owner chooses which changes become a release. No new release number is assigned by these docs.

## Updating the skills
Keep CLAUDE.md short. Move repeated procedures into the corresponding skill and refer to source docs instead of duplicating formulas. Review rules when the owner changes requirements. Do not store personal preferences unrelated to this repository, actual production data, secrets or private signing keys here.
