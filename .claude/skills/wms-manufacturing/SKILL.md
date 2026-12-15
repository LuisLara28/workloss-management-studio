---
name: wms-manufacturing
description: Analyze or implement manufacturing metrics, Workloss, OEE, downtime, Flame Setup parameters, Cognos imports, program investigation, class grouping, and source reconciliation.
---

# Manufacturing intelligence

Read docs/CALCULATIONS.md, docs/PRODUCTIVITY.md, docs/SOURCE_RECONCILIATION.md, docs/REPORT_PROGRAM_CLASS.md and docs/ROLLING_CUTOFF.md as relevant. Check the active calc.config, approved OEE definition and source quality status. If a spec is unclear, distinguish observed data, assumption and validated business rule.

- Use src/services/calc/engine.ts, targets.service.ts and existing productivity services; SQL only aggregates in repositories. Compute rates from aggregated numerators/denominators, not averages of percentages. Retain signed financial adjustments and do not duplicate order-level quantities.
- Maintain exact scope (inclusive dates, machine attribution, program ID and class ID including null, personnel filters, active snapshots, configured category inclusion). Do not mix rolling 28-day cutoff with the daily report date.
- Workloss and productivity sources remain distinct. OEE follows the approved definition in Settings, including planned time treatment and source availability; distinguish planned/unplanned downtime from inclusion in OEE. Do not double-count overlapping events.
- Reconcile totals against trusted source before reporting improvement. Clearly label missing, pending, partial, preliminary, unclassified and excluded records; no arbitrary zeros.
- Investigations: preserve historical evidence snapshots and effective-dated targets; distinguish recurring loss from isolated high-impact PO. Do not present correlations as causal conclusions. Recommend verification, not unsupported process changes.
- Flame Setup Library: store documented nominal parameters by setup ID, machine and revision/effective date; separate nominal from actual run settings. Keep raw units, missing values and source references. Prioritize frequency when asked. Do not automate intranet access, upload proprietary PDFs or change machine parameters without explicit authorization; offline extraction only from authorized local files.
- Test fixture sums, program/class splits, date/target scope, machine attribution, exclusions and missing-data behavior. Use local synthetic fixtures; authorized real source validation stays in the plant environment.
