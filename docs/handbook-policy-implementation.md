# Handbook training policy implementation

`hcmus-1028-2020-handbook-v1` is an immutable catalogue for the standard full-time program. The runtime loads it through an approved semester binding and validates the entire catalogue against its metadata fingerprint. The migration leaves publication to the existing approval workflow and preserves the bindings, fingerprints and scoring behavior of `function7-v2.1` and `function7-v2.2`.

The 51 sections and 75 variants were checked against the prepared catalogue and the scoring tables in the rewritten specification. The local handbook PDF named in the specification was absent, so its recorded SHA-256 could not be verified. HCMUS’s online handbook and amendment corroborate the assessment exceptions. [Prepared catalogue](assets/handbook-catalogue.json) · [Policy specification](assets/training-score-policy.md) · [HCMUS handbook, Article 8](https://hcmus.edu.vn/wp-content/uploads/2024/09/STSV-2024-ONLINE.pdf#page=123) · [HCMUS decision and amendment](https://hcmus.edu.vn/wp-content/uploads/2024/03/QD-1028-QC-DRL-2020_20231.pdf#page=15)

## Implementation

- The configured evaluator caps positive categories, adds all signed category 6 deductions, and clamps the final semester total to [0, 100]. Deduction detail retains the signed amount. Continuous classification uses the unrounded score and applies verified ceilings afterward. Assessed-semester means retain their precision. These are approved project decisions for the handbook version.
- UC-22 and UC-33 reuse the evidence review, audit and revision records for authorized Manager-reviewed non-activity facts, including academic measurements. The bound configuration supplies occurrence scope, entitlement grouping and repeatability. Unspecified frequency permits one reviewed assessment per criterion group and semester. For repeatable entries, the verified issuer and occurrence reference generate the canonical identity and display code. Corrections and revocations resolve the stored identity.
- Activity, manual evidence and Request writers compare claims through the existing occurrence locks. The evaluator applies explicit highest-outcome and exclusion rules, and it holds other overlaps on the same achievement for review. Civic orientation topic credits continue through their own workflow, while reviewed orientation failures use signed evidence.
- UC-21 and UC-26 use the published Activity configuration and the designated semester binding. An automatic base award needs a rule configured for ordinary Participation. Additional Awards and Recognition can accept a reviewed first-round outcome. UC-25 and UC-28 resolve the filed semester, check a verified Recognition date against the calendar, and retain the existing transaction and replay boundaries. Participation and Recognition awards remain nonnegative.
- UC-24 uses the shared evaluator. The API exposes versioned category labels and polarity, signed contribution strings and a nullable maximum for the deduction category. Verified temporary leave and eligible no-course-registration cases produce 50 when there is no conflicting exception. Suspension, expulsion and completion pending graduation eligibility can produce a non-assessment. Reviewed classification ceilings preserve the numeric result.

## Changed files and migration

- [Migration 037](../src/db/migrations/037_handbook_training_policy.sql) seeds the handbook metadata, adds the optional reviewed assessment status, and checks handbook evidence amounts. Its metadata, runtime fingerprint and [numbered plan v4 checksum](../src/db/migration-plan-v4.tsv) were synchronized for the approved floor, thresholds and frequency metadata. The migration was untracked and absent from Git history when refined. Its known applications were in disposable databases.
- [Interpretation](../src/server/src/services/TrainingPolicyInterpretation.ts), [evaluator](../src/server/src/services/TrainingPolicyEvaluator.ts) and [occurrence comparison](../src/server/src/services/TrainingPolicyOccurrence.ts) carry the versioned scoring semantics. The affected entry points are the [semester policy repository](../src/server/src/repositories/TrainingPolicyRepository.ts), [Activity scoring repository](../src/server/src/repositories/ActivityTrainingPolicyRepository.ts), [evidence review](../src/server/src/services/TrainingEvidenceReview.ts), [assessment publication](../src/server/src/services/TrainingAssessmentPublisher.ts), [Recognition approval](../src/server/src/services/RecognitionApproval.ts), [non-activity appeals](../src/server/src/services/NonActivityAppealApproval.ts) and [owned-score read](../src/server/src/services/OwnedTrainingPolicyScore.ts).
- [OpenAPI](api/openapi.yaml), [client API types](../src/client/src/types/openapi.gen.ts), [manual evidence form](../src/client/src/features/non-activity-scores/NonActivityTrainingScoresView.tsx) and [student score view](../src/client/src/features/student-training-scores/TrainingScoresView.tsx) expose the new configured values. The historical CSV HTTP fixture was corrected to include the source-reference column.

## Verification

- Finalization passed 139 targeted tests and the server TypeScript check. The tests covered the new bounds and fractional thresholds, UC-24 with Manager-reviewed measurements and deductions, UC-22 identity and replay, and historical policy evaluation and persistence. The handbook migration applied and replayed on disposable PostgreSQL with populated historical bindings. The database rejected an invalid handbook evidence amount.
- All 55 numbered entries and their LF-normalized checksums matched. The runtime accepted the exact 037 metadata fingerprint. The migration scripts and local launcher passed syntax checks.
- Prior verification covered all three Activity scoring modes, Recognition approval, UC-26, signed UC-33 approval and 14 affected client tests. The full numbered Compose replay across fresh, F7/F10 and dev origins remains unverified in this workspace. The restricted-role cross-source test still requires its pre-provisioned Phase D database.

## Git integration check

- Local `origin/dev` at `7f64f6c` is an ancestor of branch HEAD `f48ecbb`. The branch is 21 commits ahead with zero missing commits relative to that reference. GitHub was unreachable on the remote check, so live branch freshness remains unverified.
- The integration diff passed `git diff --check` with no unmerged paths. A credential-pattern scan covered the added lines against local `origin/dev` and the intended untracked integration files, with no matches. Historical migration files and semester bindings were preserved. Tests used a disposable loopback database.

## Open interpretations

| Decisions | Treatment |
| --- | --- |
| D02, D04 | Calendar gaps receive no automatic summer reassignment. Manual evidence requires the authorized reviewer to attest the applicable standard-program term. Overlapping special cases are held for review. |
| D05–D07 | Maintaining Excellent (1.3), measurement of a week of actual volunteer service (4.3), and multiple disciplinary outcomes in a semester remain gated. Short and intermediate volunteer outcomes use reviewed actual service. |
| D08–D09 | The assessed-semester mean is available in the evaluator. Degree bonus adjudication and the delayed-graduation deduction exemption need approved interpretations. |
| D10 | The no-stacking default is approved. A reviewer must establish that a 2.3 social survey differs from course/program feedback under 2.2. Specific overlapping claims outside the explicit rules still need a reviewed determination. |
| D11–D13, D15 | Council publication, institutional transition, expanded special circumstances and exact provisional feedback deadlines remain open. |

## Remaining compatibility work

- **Activity** needs approved handbook mappings for real activities and policy-specific eligibility sources. The existing legacy score tuple still needs to be configured for numeric base awards and Recognition. Civic A/B activity records remain cohort- and stage-specific.
- **Admin** needs operational approval references, semester applicability and transition procedures. The current calendar lacks a program-type discriminator, so handbook publication depends on an authorized standard-program semester designation. The institutional council workflow remains out of scope.
- **Dashboard and Reports** need presentation and validation of handbook labels, signed amounts and coverage. Filtered reports use the selected policy bounds. Academic-year and degree reports still need their assessed-semester populations and approved adjustments wired to the aggregate.
- **AI** needs handbook-versioned knowledge retrieval and indexing. Score and category-gap reads use the bound version. Retrieved content carries no authority to award points.
