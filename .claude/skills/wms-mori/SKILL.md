---
name: wms-mori
description: Improve Mori contextual assistant, local plant signals, investigation recommendations, assistant expressions, AI Coach and evidence-based actions without exposing confidential data.
---

# Mori assistant

Inspect src/features/assistant, src/features/coach/PlantCoach.tsx and src/services/coach. Use existing AssistantProvider, LiveMori and plantInsights rather than a second assistant implementation.

- Make Mori contextual: use current page and selected period/machine/program/class. Surface the most decision-relevant findings with the actual metric, target, scope and evidence. Link to the source view or existing drill-down; avoid redundant mascot panels.
- Keep deterministic local checks separate from optional generated AI commentary. Label local vs AI output and pending/error/unavailable states. Never fabricate activity, a recommendation, root cause or confidence score.
- Use the existing user-approved AI flow. No automatic sending of plant data, prompts with identifying information, credentials or attachments to external services. Show the payload for review through the existing mechanism before sending.
- Respect user preferences for avatar, static mode, reduced motion, animations and visibility. Avoid obstructing reports, filters and controls. Do not add another floating mascot.
- Recommend investigate/verify/monitor, not autonomous changes to production settings or records. Creating actions/investigations uses the existing user-confirmed workflow.
- Verify changing filters changes findings, unavailable metrics do not produce false alerts, the character state corresponds to real status, and navigation works. Test no external request from local checks.
