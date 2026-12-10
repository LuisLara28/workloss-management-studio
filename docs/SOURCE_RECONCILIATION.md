# Cognos source reconciliation

Migration 12 adds a nullable source_missing_on field; no existing rows are automatically excluded. A dated, error-free, single-snapshot workloss import can show existing orders missing from its observed production-date range. Dates are candidates only, not proof of full scope. In individual file review, select only orders independently confirmed absent from an equivalent complete export. Bulk imports never exclude. Confirmed orders stay stored; shared Workloss query scope excludes them. A same-date or newer snapshot containing the order reactivates it; older snapshots cannot. The import journal supports rollback. Reimport an already imported file with the existing force checkbox.

Test manually and run typecheck/tests/build. This change does not alter the Rolling 28-day period or reconcile differences between Cognos summary and detail. No production data is committed.
