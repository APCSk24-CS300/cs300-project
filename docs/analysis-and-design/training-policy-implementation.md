# Training policy schema and scoring decisions

The policy guide in `docs/assets/training-score-policy.md` retains authority. `training-score-rules.json` is a versioned transcription of its numeric rules, not new policy. Version `hcmus-1028-2020-v1` represents 29 sections and 74 role/outcome variants. A section cannot map to one scalar point value: examples include research participation versus prizes, category 2's zero override, deductions, additional awards, GPA bands, evidence, and semester limits.

## Schema and application

`TrainingPolicy`, `TrainingPolicySection` and `TrainingPolicyRule` retain versioned metadata. Policy records cannot be updated or deleted; changes require a new version. `Activity.training_policy_key` and `training_section_key` form a composite foreign key. `section_classification` distinguishes proposed content matches from reviewed assignments. Neither status creates points. Multiple outcomes belong to the same section rather than duplicating activity rows.

`TrainingPolicyEvidence` identifies a student, semester, rule and real-world occurrence; evidence references and reviewer/time are required for verified rows. One real-world occurrence must use the same key across sections, preventing unsupported double claims. Additional awards expressly allowed by the policy reference their underlying rule. Reviewers must validate organizer eligibility, all required sessions, role/outcome, certificates and voting records before marking evidence verified. Unverified activity registrations never become scoring evidence automatically. `TrainingAssessmentContext` records reviewed disciplinary, disability and assessment-exclusion facts separately. Application roles have SELECT-only access to these new records; writes require a trusted database administration workflow. No client can submit point values to the preview endpoint.

`GET /api/v1/admin/training-assessments/:studentId/:semesterId` requires `reports.view` and returns a provisional evidence-based calculation, category caps/floors and overrides, core total, separate incentives, evidence count and context-review status. It reads a consistent database snapshot. Missing student/semester returns 404; invalid or conflicting evidence returns 409 rather than a fabricated score. It never persists an award. Existing reports continue to describe historical `TrainingScore` awards, not this provisional policy assessment. Discovery responses additionally expose the proposed normalized section and its reason.

`ActivityTopicCredit` stores cohort, stage, academic year and topic separately. The old `topic` column remains compatible with existing applications. These synthetic demo activities have no official topic-credit rows and remain `neither`; official notices about the real examples do not establish credit for synthetic schedules.

## Rules left unresolved

- Core categories are independently clamped to 20/25/20/25/10. Incentives are clamped to 20 and reported separately; the source does not specify their incorporation into the overall semester total.
- The survey subsection has a semester maximum of 10 but no per-survey rate. A reviewer supplies the supported semester total, never an invented fixed rate.
- Where frequency is unspecified, the preview accepts one reviewed assessment per semester. This conservative boundary is explicitly not a claim about authoritative frequency. Records needing repeated awards require policy clarification and a new rule version.
- Research participation/prize combinations, volunteer campaign outcomes, and other unsupported combinations for the same occurrence are rejected. The reviewer selects one supported outcome pending clarification. Only expressly additional awards are combined.
- Categories 1.3.4, 3.3 and 4.4 allow two eligible occurrences; 3.5 allows four. GPA bands require their numeric measurement. Deductions remain negative until category aggregation; 2.5 overrides the whole category to zero.
- Classification uses the stated integer ranges without inventing rounding. Fractional gaps return no classification. Disability and disciplinary constraints together require official review. Suspension/expulsion produces no assessment.
- Year/program helpers calculate arithmetic means of supplied assessed scores, excluding null (unassessed) entries, without credit weighting or rounding. Administrative rules for transfers, dual programs, leave and late graduates remain metadata/workflow responsibilities; they do not invent additional numeric awards.
- A/B completion does not automatically trigger the separately documented orientation deductions: the applicable official assessment must confirm them.

## Intended dataset and backup

The exact 20 IDs are committed in `src/db/datasets/policy-activities.json`, matching the prior demo dataset. Migration 011 updates their titles, descriptions and proposed section classifications in place, preserving identifiers, schedules, ownership, eligibility, capacity/windows, registrations, follows and attendance. It never deletes rows. A missing expected ID aborts the transaction instead of broadening the scope. A stale rich-description document is cleared so the updated text is displayed.

Ten clearly labeled synthetic fixtures in `policy-edge-activities.json` cover overlapping times, one-seat capacity, completed activity, closed/future registration, a long description, hybrid attendance, required multiple sessions, draft visibility and disabled waitlists. Dates are fixed in December 2026 for repeatability; the manifest contains no claims about official schedules, topic credit or numeric awards. Test IDs must be absent or the transaction aborts. Lookup names and date coverage are resolved in the actual database, never assumed from local integer IDs. Historical real examples with unknown semester/capacity remain source records and are not misrepresented as published official events.

Before remote changes, the exact intended activities and all FK-descendant records were backed up to `/tmp/cs300-private-backups/activities-before-policy.json` with directory mode 700 and file mode 600. The backup includes 20 activities, 20 schedules, 20 manager links, one follow, two registrations and two registration-session links. It is private, outside Git, and contains no database credentials. Retain it securely if needed beyond temporary-directory cleanup. No unrelated activities or personal accounts were replaced.

## Remote and migration history

Repository metadata identifies project **cs300-project**, ref **irefklcsezfcuvirzsib**. CLI 3.5.0 supports `--remote`; because it did not initially recognize the older link cache, commands specify `--remote=irefklcsezfcuvirzsib` and `--workdir src`. Docker uses `DOCKER_HOST=unix:///var/run/docker.sock` because the configured Desktop socket was unavailable.

The first pull was compared against only already-applied migrations in an isolated directory. A read-only `db diff` allowed review before pull consent; the pull captures only existing RLS on `schema_migrations` and the existing automatic-RLS event trigger. No destructive generated diff was applied. The permission migration uses the repository's `DEMO-ADMIN` identity when `SEED-ADMIN` is absent; existing active-administrator and permission checks still run.

Shared remote migrations use identical timestamps/files across branch histories. Notification and calendar schema migrations are copied to dev without merging feature application code. All four affected branches retain the same Supabase migration files after final history synchronization; application code is changed only on the policy branch. Before any subsequent remote push from another older branch, copy the canonical already-applied migration files from this branch: do not repair history to mark real migrations reverted, rename applied versions, or reapply equivalent DDL under new timestamps. The Supabase history table is the ledger of actual applications; numbered migration-name records are also retained. Ordinary Git pushes only.


## Verification results (6 December 2026, Asia/Ho_Chi_Minh)

- All 430 server unit tests passed; all 18 affected activity discovery/public HTTP regression tests passed. The new scoring tests cover caps, GPA boundaries, penalties, category zero override, mutually exclusive/unsupported cumulative awards, duplicate evidence, survey totals and classification restrictions.
- TypeScript server compilation and Git whitespace checks passed. SQL assertions validate 29 sections, 74 rules, section FK/reason constraints, immutable rules, SELECT-only evidence permissions, overlapping/multiple sessions, long descriptions, and absence of invented awards/topic credits.
- A real local PostgreSQL repository test passed, including NULL normalization, verified evidence, semester caps, reviewed context, missing-resource behavior and equality of installed rules to the structured source. A loopback HTTP test verifies the reports permission gate and input validation.
- All 29 Supabase migrations, including the unrelated AI/vector schema, replayed successfully in the CLI shadow database. Final `db diff --remote=irefklcsezfcuvirzsib` returned an empty diff.
- The remote ledger confirms all seven newly tracked versions: 20261205175640 (existing remote RLS capture), 20261205180000 (permission), 20261205180100/180200 (notification), 20261205180300 (calendar), 20261205180400 (policy), and 20261205180500 (dataset).
- Remote verification found 20 updated intended activities and ten new fixtures (30 total). All 65 backed-up rows matched after excluding only the intended activity text changes; original registrations, session links and follows were preserved exactly. All 30 classifications match the manifests. All 74 stored rules match the structured source; an in-memory calculation using those remote rules correctly capped three seminar claims at 10 points. No personal score evidence was created for this check.

No access or migration application is blocked. Authoritative clarifications listed above remain necessary for a final official assessment; the preview intentionally does not resolve them.
