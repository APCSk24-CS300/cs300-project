# Training Score Policy & Integration Handover

**Project:** myHCMUS · **Audience:** all functional-group owners · **Baseline:** 22 December 2026 (`dev` through migration `044` / `migration-plan-v9.tsv`)

This document describes the implemented handbook policy, the contracts other functional groups must follow, and the remaining integration and data preparation work. It is a handover, not a claim that every consumer has already been validated. The `fix/f7-f10-database-integration` work has been merged into `dev`, followed by migrations `038`–`044` (handbook localization, AI policy views/published points, confirmed-section policy guard, and Topic A/B mandatory sessions).

## 1. Policy change and source of truth

The previous policy did not fully match the university training-score handbook. The new catalogue implements Decision 1028/QĐ-KHTN-CTSV (4 September 2020) for the standard full-time program.

| Item | Legacy | Handbook |
|---|---|---|
| Policy key | `hcmus-1028-2020-v1` | `hcmus-1028-2020-handbook-v1` |
| Interpretation revision | Historical revisions, including `function7-v2.2` | `training-policy-config-v1` |
| Sections | 29 | 51 |
| Rule variants | 74 | 75 |
| Category 1 | 20 | 30 |
| Category 2 | 25 | 20 |
| Category 3 | 20 | 25 |
| Category 4 | 25 | 25 |
| Category 5 | 10 | 30 |
| Category 6 | Legacy incentives | Signed deductions; no positive category cap |

New catalogue: [migration 037](../src/db/migrations/037_handbook_training_policy.sql), [policy specification](assets/training-score-policy.md), [catalogue JSON](assets/handbook-catalogue.json), [implementation notes](handbook-policy-implementation.md). Use the installed catalogue and the semester's approved binding as runtime authority; do not copy the table above into application logic or select the newest policy merely by creation time.

### 1.1 Scoring semantics

For an ordinary assessed semester, first resolve verified contributions, eligibility, rule limits, repeatability, corrections and duplicate/overlapping entitlements. Then apply the category bounds. Let `C1...C5` be the effective positive category amounts after those bounds, and `D` the signed effective category 6 deductions (non-positive).

```text
C1 <= 30; C2 <= 20; C3 <= 25; C4 <= 25; C5 <= 30
semester_total = min(100, max(0, C1 + C2 + C3 + C4 + C5 + D))
```

Special assessment conditions can override ordinary assessment. The evaluator handles these conditions; consumers must use its result. The formula is not an instruction to sum raw evidence or `TrainingScore` rows.

| Classification | Unrounded score interval | API value |
|---|---|---|
| Kém / Poor | [0, 35) | `poor` |
| Yếu / Weak | [35, 50) | `weak` |
| Trung bình / Average | [50, 65) | `average` |
| Khá / Fairly good | [65, 80) | `fairly_good` |
| Tốt / Good | [80, 90) | `good` |
| Xuất sắc / Excellent | [90, 100] | `excellent` |

Verified disciplinary reprimand caps classification at Khá; disciplinary warning caps it at Trung bình. These ceilings do not change the numeric total. Eligible temporary leave or no-course-registration cases can receive a fixed 50; suspension, expulsion and completion awaiting graduation eligibility can yield non-assessment. Conflicting or unsupported conditions are not guessed. Academic-year and degree assessment use the mean of eligible assessed semesters, not the sum of semester totals; complete degree-level adjudication is not yet wired.

### 1.2 Project interpretations and limitations

The project adopted the final 0–100 clamp, continuous unrounded classification, one reviewed assessment per group and semester when frequency is unspecified, and no automatic stacking for the same achievement. Explicit highest-outcome/exclusion rules take priority; otherwise overlapping claims require review of independent entitlements. These are implementation decisions where clarification was needed, not verbatim handbook rules.

The catalogue contains review-gated rules. Do not imply every catalogue rule can be awarded automatically. Unresolved interpretations include maintaining Excellent (1.3), actual-week volunteer service (4.3), multiple disciplinary outcomes, degree bonuses, delayed-graduation deduction exemptions and summer/special-program allocation. Council workflows, institutional adjudication and special training programs are outside the current implementation scope. Academic measurements are Manager-reviewed facts, not automatic imports from an academic information system.

## 2. Database compatibility

**The core relational model remains in place. Migration 037 is additive, but the schema and runtime contracts are not entirely unchanged.**

| Database object | Contract / change |
|---|---|
| `TrainingPolicy`, `TrainingPolicySection`, `TrainingPolicyRule` | Existing tables; 037 installs the new immutable catalogue and verifies exact metadata. Historical rows remain. |
| `SemesterTrainingPolicy` | Approved, immutable semester-to-policy/revision binding. 037 does not publish it. |
| `Activity.training_policy_key`, `Activity.training_section_key` | Existing classification fields reconciled by 033, with composite FK. Descriptive mapping does not itself award points. |
| `ActivityTrainingPolicy` | Published scoring configuration pinned to the designated semester; existing schema retained by 037. |
| `ScoreCriterion`, `ScoringPolicyVersion`, `ActivityScore`, `TrainingScore`, `TrainingScoreRuleLink` | Existing compatibility storage and award links; retain these objects. They do not replace the handbook catalogue. |
| `TrainingPolicyEvidence` | Existing evidence table; 037 adds a trigger checking verified handbook evidence against its permitted rule amount and eligibility. Negative activity-linked evidence is rejected by this guard. |
| `TrainingAssessmentContext` | 037 adds nullable `handbook_status` with a CHECK constraint and service-role column grants. |
| `TrainingEvidenceReview`, `TrainingEvidenceState`, `TrainingEvidenceEvent` | Existing reviewed evidence, current state and revision history. |
| `ManagerFaculty`, `StudentSemesterFaculty`, `FacultyAppealWindow` | Existing faculty scope, historical student roster and appeal window. |
| `Activity`, `Registration`, `Participation`, `ManagedRequest*` | Core workflow tables retained by 037. Continue through existing workflow services. |

`handbook_status` accepts `temporary_leave`, `within_training_period_no_registered_courses`, `completed_program_awaiting_graduation_eligibility`, `requires_review`, or NULL. Only verified facts should establish these states.

Earlier reconciliation releases also matter: 033 reconciles Activity classification fields and topic-credit storage; 034 reconciles privileges; 035 adds scoped private scoring access; 036 fixes UC21 snapshot/session eligibility; 038 adds handbook localization; 039–042 align AI policy views and published points; 043–044 restore Topic A/B classifications and mark their sessions mandatory (`ActivitySchedule.is_mandatory = true`). Use the numbered migration runner and [plan v9](../src/db/migration-plan-v9.tsv) (loaded after v1–v8 by `src/db/migrate.sh`). Do not edit applied migration files, assume all database origins have identical ledger counts, or use an old schema snapshot as a replacement for the runner. See [database migration reconciliation implementation](database-migration-reconciliation-implementation.md).

### 2.1 Conceptual data flow (not a physical ERD)

```mermaid
flowchart TD
    P[TrainingPolicy / Section / Rule] --> S[SemesterTrainingPolicy]
    S --> A[ActivityTrainingPolicy]
    S --> E[Reviewed evidence / assessment context]
    A --> W[Participation and compatible award storage]
    R[Managed Request decisions] --> E
    R --> W
    W --> V[Shared evaluator and verified source reconciliation]
    E --> V
    S --> V
    V --> U[UC24 / Dashboard / Reports / AI]
    P -. descriptive mapping .-> D[Activity classification / discovery]
```

`ActivityCategory` (business category), handbook section/rule (scoring semantics), and legacy `ScoreCriterion`/`ScoringPolicyVersion` (numeric compatibility) are separate concepts. Do not treat their IDs as interchangeable. All section references must be interpreted together with their policy key.

## 3. Shared scoring contracts

Reuse the existing service instance assembled in `src/server/src/app.ts`. Do not create a second calculator, an unrestricted scoring pool, or an API that bypasses existing authorization. The server, not frontend or AI, determines awarded points.

| Component (under `src/server/src/`) | Responsibility |
|---|---|
| `services/TrainingPolicyInterpretation.ts` | Load and validate the pinned catalogue |
| `services/TrainingPolicyEvaluator.ts` | Rule evaluation, bounds, classification, assessed-semester aggregation helper, and rule `6.4` civic-orientation deduction (`civicOrientationDeduction()`, applying `-20` for `mandatory_not_completed` without double-counting explicit `6.4.*` entries) |
| `services/OwnedTrainingPolicyScore.ts` | Authoritative student-owned score and contribution read |
| `services/TrainingPolicyOccurrence.ts` | Occurrence / entitlement identity and overlap handling |
| `services/TrainingScoreReportSummary.ts` | Authorized report aggregation with coverage |
| `repositories/TrainingPolicyRepository.ts` | Historical policy resolution, preview, legacy-write retirement guard |
| `repositories/LegacyScoringConfiguration.ts` | Numeric compatibility checks |
| `services/ActivityPolicyPublisher.ts` | Authorized Activity scoring publication |

### 3.1 Student-facing reads

All paths use `/api/v1` and existing authenticated student authorization.

| Method and path | Purpose |
|---|---|
| `GET /training-scores/me/current-policy-summary` | Current resolved semester |
| `GET /training-scores/me/policy-summary?semesterId=20261` | Selected semester |
| `GET /training-scores/me/policy-contributions?semesterId=20261` | Contribution detail; optional `category`, `sectionKey`, `ruleKey`, `page`, `limit` |

Backend callers use the already-composed `OwnedTrainingPolicyScoreService` with the authenticated actor ID:

```ts
const summary = await ownedTrainingScores.current(actorUserId);
const { summary: selected, items } = await ownedTrainingScores.read(actorUserId, semesterId);
```

`current()` can return null if a current semester cannot be resolved. The route handles that case as missing. Do not substitute a different semester silently.

Important summary fields: `semesterId`, `policyKey`, `interpretationRevision`, `status`, `total`, `classification`, `classificationStatus`, `reasonCodes`, `categories`. Category detail includes `category`, `maximum`, `label` and `polarity` for the configured handbook, `rawPoints`, `effectivePoints`, `sections` and rule breakdowns. Contribution detail includes `contributionId`, `sectionKey`, `ruleKey`, `groupKey`, `state`, `source`, `rawPoints`, `effectivePoints`, `adjustmentPoints` and `reasonCodes`.

- `total` is a number when available; otherwise null. Zero is a valid score, not a missing value.
- Detail amounts are signed decimal strings or null. Preserve sign and precision; follow the actual API types rather than forcing unsigned integers.
- `maximum` can be null for deductions. Do not compute a progress percentage against a null cap.
- Score states include `available`, `no_records`, `incomplete`, `unavailable`, `not_assessed`, `integrity_exception`. Classification can be unavailable even where a numeric total is available. Use the status and reason codes, not a default zero or a fabricated grade.
- `TrainingScore` alone is not the authoritative result. Verified non-activity evidence can contribute without a `TrainingScore` row.

### 3.2 Authorized report reads

Reports already have a shared helper:

```ts
const result = await summarizeTrainingScoreReport(db, subjects, dates);
// db: authorized PoolClient within the existing report transaction
// subjects: { studentId, semesterId, activityIds? }[]
// dates: optional { from?, to? }
```

The helper returns coverage, totalStudents, averageScore, distribution and verifiedAwards. Retain existing cohort/organization authorization and the selected activity scope. Do not use student-owned endpoints to impersonate students for aggregate reports.

**Known follow-up:** the current helper sums selected semesters per student. That is not an official academic-year or degree average. Existing report bands also combine Poor and Weak into 0–49. The Reports owner must distinguish scoped contribution reports from official assessment summaries and agree on presentation before claiming handbook-compliant multi-semester statistics.

## 4. Activity scoring publication

The Activity owner should review the creation/editing, publication and discovery flows against the following three modes:

| Mode | Meaning | Example |
|---|---|---|
| `required_numeric_base` | Ordinary eligible Participation may receive a fixed, nonnegative base award | `1.9.seminar`: 5 points |
| `outcome_deferred` | Participation alone is insufficient; a reviewed outcome is required | `1.6.first-round`: complete first round, 5 points |
| `participation_only` | No automatic base award | Attendance-only activity |

The existing publisher is invoked through `POST /api/v1/manager/activities/{activityId}/training-policy`. The following is an illustrative payload for a fixed seminar, not a reusable seed with hardcoded IDs:

```json
{
  "semesterId": "20261",
  "policyKey": "hcmus-1028-2020-handbook-v1",
  "interpretationRevision": "training-policy-config-v1",
  "mode": "required_numeric_base",
  "ruleKey": "1.9.seminar",
  "criterionId": "<compatible criterion ID>",
  "policyVersionId": "<compatible version ID>",
  "publicationRef": "<stable publication reference>",
  "reason": "Approved seminar scoring configuration"
}
```

Non-numeric modes omit the numeric tuple and base rule. Resolve actual IDs from the environment. The publisher requires explicit authorized Activity assignment, category, matching designated semester and no conflicting published scoring history. It validates the base rule and compatible numeric tuple; it does not automatically populate the descriptive Activity section fields. The owner must keep classification and scoring publication consistent. A title match is not an approved rule mapping.

Compatibility tuples require the correct semester and criterion, weight 1, an amount within min/max, and valid configured and actual activation dates no later than the semester start. The current demo tuples cover 0–10 points. Higher awards through paths requiring these tuples need properly provisioned compatible versions; do not backdate actual activation or bypass validation. This is an integration dependency, not a reason to change the handbook amount.

Registration alone does not prove participation. UC21 verifies actual completed sessions, mandatory-session eligibility and the official list; UC26 is for a missing eligible base award, not additional awards. UC22/UC33 use reviewed evidence, and UC25 Recognition uses verified external occurrences. Retain the existing permission, faculty, provenance, transaction, idempotency and audit requirements.

## 5. Work by functional-group owner

Each owner reviews their own implementation and modifies only what is incompatible. Existing shared integrations should be reused rather than rewritten.

| Owner | Review and expected result |
|---|---|
| Activity Management / Registration | Use policy-scoped section mapping and the three publication modes; distinguish activity semester from scoring semester; preserve session eligibility and actual outcome requirements. Verify cancellation before Activity start. |
| Activity Discovery | Show appropriate section/rule semantics, distinguish potential points from guaranteed awards, check filters that still use legacy criterion IDs; do not infer points from activity title or category. |
| Dashboard | Current and historical student score/classification match UC24 for the same scope; handle deductions, null maxima, null scores and unavailable classification. |
| Manager/Admin Reports | Use the shared report helper and authorized population. Review 6 grade bands, multi-semester mean versus sum, coverage and scoped reports. |
| AI Assistant | Use authoritative owned-score reads and versioned category gaps; do not interpret missing data as zero. Index and retrieve the handbook applicable to the bound semester. Verify old knowledge cannot override new policy. No AI award authority. |
| System Administration | Review catalogue/preview, publication and compatible scoring configuration; ensure permissions, ManagerFaculty and certified roster are provisionable and audited. Do not overwrite historical bindings. |
| F7/F10 | Retain existing integration contracts; finish UC21 confirmation, UC25/UC33 approvals and a genuine UC26 positive missing-award scenario in integrated acceptance. |

Known source review findings: Discovery has read paths selecting legacy `ActivityScore` and `ScoreCriterion`; Admin/Manager Reports already call `summarizeTrainingScoreReport`; AI composition already receives the owned scoring service. These are targeted review points, not evidence every consumer needs rewriting. Confirm the latest merged code and test behavior before making changes.

## 6. Database activation and cutover (merge dependency)

037 installs the new catalogue independently of semester publication. With 037 installed, `trainingPolicyRetiredForWrites()` blocks new legacy assignments and scoring writes in the updated application flows. Historical reads and established receipts remain available; the guard is application-side, not a blanket database-level prohibition of all legacy writes.

**Do not merge/deploy into a shared environment without a coordinated plan for its current semester.** An old binding remains immutable and will not switch automatically. The current term could otherwise become unable to accept new scoring operations.

| Current database condition | Safe next step |
|---|---|
| Semester has no policy binding | Publish the new policy using the existing authorized semester publication workflow. |
| Current term is bound to legacy policy; data is disposable mock data | With team agreement, initialize a separate clean demo database, run the migration plan, seed foundation data, publish the handbook and prepare the business dataset. |
| Current term is bound to legacy policy; data must be retained | Back up and inventory first. Agree on a controlled transition design; do not directly update/delete immutable bindings or reinterpret existing evidence. A production-grade in-place transition is not implemented. |

For local HandbookDemo, the verified environment used DB 15436, API 18086 and client 13006. The original DB 15432 is preserved. These are one developer's local ports, not required shared settings. The launcher `src/local-f7-f10.ps1` provides HandbookDemo mode. Bootstrap alone does **not** publish the semester policy or fully prepare authority. Coordinate environment secrets and restricted roles without committing `.env` files. Dev-origin databases with private scoring RLS must use the existing matching scope-key provisioning and service roles; never disable RLS to make a seed work.

Publish only an approved standard-program semester. Use actual term dates and applicable metadata. Existing demo `20261` spans 2026-09-01 through 2027-01-31; MCS appeal window currently closes 20 December 2026 at 18:43 Vietnam time. Recheck current dates and window validity for later demos.

## 7. Common demo dataset and seed plan

The 13 December 2026 read-only HandbookDemo inventory contained 96 public base tables, 5 users (3 students, 1 manager, 1 administrator), 2 faculties, 2 majors, 16 organizations, 10 Activity categories, 21 activities, 22 schedules, 2 confirmed registrations, 1 Activity scoring binding, no official Participation or TrainingScore rows, 4 verified non-activity evidence rows, 1 assessment context, 2 pending ManagedRequests and 7 ServiceLinks. Only 1 of 21 activities has published scoring configuration; all 21 have null descriptive training section fields. The single AI knowledge chunk is inactive; the 29 section-text rows require handbook-version compatibility review.

Current dataset is insufficient for system-level demonstration. Preserve existing valid fixtures and build a reproducible, coherent shared dataset. The numbers below are planning targets, not mandatory institutional coverage or verified current contents.

| Dataset | Proposed target / coverage |
|---|---|
| Students / Managers / Admin | ~30 / 4–6 / 1–2; several faculties, cohorts and authority scopes |
| Semesters | ~3, with approved applicable bindings and at least one historical assessed term |
| Activities / Registrations / Participation | ~40 / 150–250 / 80–120; mix of published, ongoing, completed and other supported states; actual attendance evidence |
| Score evidence | All six grades where feasible, verified zero, no records, deductions, caps, corrections, revocations, review-required cases |
| Requests | ~20–30; Recognition, both appeal types and supported lifecycle states, with real workflow provenance |
| Supporting data | Notifications, follow/eligibility, organization memberships, hub links and applicable AI knowledge, owned by relevant feature teams |

Retain `src/db/seed.sql`, `seed_entities.sql`, `seed_lookups_and_junctions.sql`, `seed_ai.sql` and the existing JSON datasets (`hcmus-organizations.json`, `policy-activities.json`, `policy-edge-activities.json`) as the starting point; inspect them after integration before reorganizing.

Recommended layers:

1. Foundation: reference data, synthetic accounts and roles, terms, organizations, catalogue, compatible scoring versions, authority and semester publication.
2. Business demo: approved Activity mappings, sessions, registrations, official participation, reviewed evidence, requests and notifications generated through the appropriate service/API workflows where history and invariants matter.
3. Acceptance fixtures: named, repeatable scenarios with stable synthetic occurrence IDs and expected outcomes; separate from general demo data.

Seed completeness means business coverage, not filling every table. Never fabricate replay receipts, audit trails, request approval, official Participation or signed evidence just to populate tables. Use controlled fixture setup for foundation data and existing workflow services for decisions. Avoid real student personal information and credentials. Validate referential integrity, ownership, semester dates, provenance, repeat-run behavior and expected scores. Keep destructive reset opt-in and local-only; do not copy a developer's cluster-bound script or database dump as the canonical seed.

## 8. Integration sequence and acceptance gates

| Phase | Deliverable / exit condition |
|---|---|
| 1. Handover | Owners agree on policy contracts, responsibility boundaries and cutover approach. |
| 2. Adapt functions | Owners review/patch incompatible consumers; design common data scenarios in parallel. |
| 3. Integrate | Merge coordinated changes and run the pinned migration plan on an isolated/shared agreed environment. Verify bindings, roles and configuration. |
| 4. Inspect database and code | Check schema, FK/constraints, RLS, old score calculations, duplicated logic and business consistency. Refactor only where necessary. |
| 5. Seed | Complete and document reproducible shared seed, validate initialization and safe rerun. This phase is required even if no refactor is needed. |
| 6. Accept | Execute end-to-end workflows and compare all consumers on identical authorized data and scope. |

Minimum end-to-end checks: Activity publication → discovery → registration → actual attendance → official Participation → authoritative score; UC22 reviewed evidence and signed deductions; UC25 Recognition and UC33 Appeal approval; UC26 genuine missing base-award case; request idempotency and overlap prevention; historical reads and cross-faculty denial; Dashboard/UC24 agreement and corresponding authorized Reports/AI results. Include fractional grade boundaries, verified zero vs null, deduction display and multi-semester semantics. Record actual results, not only expected outcomes.

### 8.1 Verified baseline and outstanding work

The migration/implementation report records targeted tests, server TypeScript checks, catalogue verification, fresh/upgrade and replay checks for the tested local origins. The 13 December local runtime evidence confirms MCS authority and IT denial, UC22 four verified contributions, Recognition/Appeal submission and authorized reviewer context. Student 3's authoritative summary was `available`, total 15, `poor`, `classified`, with no reason codes (+10 GPA, +15 compliance, +5 course feedback, −15 residence).

UC21 fixture `ACT-88D30375` is prepared but not officially confirmed; Requests `m-1` and `m-2` remain pending review. Expected progression if the eligible +5 Participation and the two independently verified +10 approvals succeed is 15 → 20 → 30 → 40. That progression has **not** been observed. A genuine UC26 positive fixture has not been prepared. Admin UI reported an unavailable service; the demo's missing `appeal.window.manage` permission was added by guarded local SQL, not an audited Admin API operation. Fresh setup must address this properly. A shared database cutover, complete seed, full system consistency review, and integrated acceptance are outstanding. The local fixture files are not required application dependencies and may be excluded from the PR until generalized.

## 9. References and verification boundaries

Primary implementation references (repository-relative):

- [Handbook specification](assets/training-score-policy.md) and [catalogue](assets/handbook-catalogue.json).
- [Migration 037](../src/db/migrations/037_handbook_training_policy.sql), [migration plan v4](../src/db/migration-plan-v4.tsv), [database reconciliation report](database-migration-reconciliation-implementation.md).
- [Handbook implementation report](handbook-policy-implementation.md), [OpenAPI](api/openapi.yaml), [student score route](../src/server/src/routes/StudentTrainingPolicyScoreRoute.ts), [owned score service](../src/server/src/services/OwnedTrainingPolicyScore.ts), [report helper](../src/server/src/services/TrainingScoreReportSummary.ts), [Activity publisher](../src/server/src/services/ActivityPolicyPublisher.ts), [compatibility adapter](../src/server/src/repositories/LegacyScoringConfiguration.ts).

This handover was consolidated from those implementation artifacts, D3.5–D3.7 source exports and runtime logs, and the D3.8 read-only inventory (`d38-seed-inventory.txt`, 13 December 2026). Local exports are evidence, not files that must be committed. Repository links follow the implementation reports; confirm their paths and any changes against the integrated branch. This document does not certify production readiness, the complete handbook beyond the implemented scope, the latest remote PR state, or execution of every consumer's acceptance test.
