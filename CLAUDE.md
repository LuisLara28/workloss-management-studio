# Development and Version Control Rules

## Git workflow
- Never make development changes directly on the main branch.
- Always verify the current branch and working tree before modifying files.
- Use separate branches for bug fixes and new features.
- Create descriptive commits after completing and validating each logical change.
- Never merge into main without explicit user approval.
- Never delete or modify baseline tags.
- Never use destructive Git commands without explicit approval.
- Never push source code or company data to external repositories.

## Database safety
- Never delete, overwrite or reset the production database.
- Create and verify a database backup before migrations.
- Use isolated test databases during development.
- Preserve historical records and existing user configurations.
- Never commit production databases, Cognos reports, credentials or confidential plant data.

## Quality requirements
- Investigate root causes before implementing corrections.
- Run relevant automated tests and production builds after modifications.
- Preserve existing functionality unless explicitly instructed otherwise.
- Report modified files, test results, known limitations and commit hashes.
- Never suppress discrepancies to make reconciliation appear successful.

## Current baseline
- Application version: 1.7.0
- Baseline tag: v1.7.0-baseline
- Baseline commit: eda72bf
- Current development task: Workloss reconciliation investigation and correction.