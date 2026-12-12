# Dev merge into F7/F10 database integration

The merge retains the Phase A?D2 runtime providers, faculty authority and request security boundaries, mandatory session audit values, and the authoritative owned policy score. Dev policy retrieval, section selection and recommendations remain composed with that score service. The obsolete administrator request-routing UI remains deleted. Centralized translations retain the confirmed request review and occurrence wording.

## Migration compatibility

No migration was edited or applied during this merge. The runner keys migrations by full basename, so repeated numeric prefixes (including 012, 026 and 027) are not ledger collisions. Dev 026 requires the Activity section columns from dev 010; dev 027 requires participation invalidation from 011. Both coexist with the faculty migrations sharing their numeric prefixes.

An existing Phase A?D2 database cannot run the merged numbered migration directory unchanged: incoming 010_training_policy_sections unconditionally creates TrainingPolicy, TrainingPolicySection, TrainingPolicyRule, TrainingPolicyEvidence and TrainingAssessmentContext, which already exist after 019_function7_training_policy. Conversely, 019 does not install dev 010's Activity section columns or ActivityTopicCredit. Skipping 010 without a reviewed compatibility upgrade would leave the new manager activity queries incompatible. Database-owner reconciliation of the ledger and an additive upgrade is required before deployment. Do not replay 010 or modify the applied 019 file. The 74 rule metadata objects in 010 and 019 compare equal; this does not establish target schema or privilege equivalence. Hosted active/pending packages also require target-ledger reconciliation; no shared Supabase access was used.

## Verification

- Server and client TypeScript compilation pass.
- Focused server suite: 83 passed, four database-dependent tests skipped; six section API tests validate OpenAPI responses and permission checks.
- Additional audit/embedding suite: 13 passed, including a new audit test covering mandatory-session and training-section classification changes together.
- Focused client suite: 30 passed across dashboard, request forms/workflows and section selection/mocks.
- Added combined AI provider/role test verifies both tools, student-only score access, verified identity, invalid arguments and absent providers.
- No full regression, persistent database migrations, database resets or push performed.
- Conflict files have no remaining markers. Diff whitespace checks identify incoming dev whitespace in weekly-reports.md, scroll.test.ts and TrainingSectionController.ts; these unrelated lines were left unchanged.

Environment examples are excluded from the merge commit as requested and left in the working tree. Dependency manifests and lockfiles from dev are retained; installed dependencies and generated artifacts are excluded.
