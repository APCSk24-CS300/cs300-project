# Implementation Plan: Participation and Training Scores

**Branch**: `feat/functional-group-7` | **Date**: 2026-12-05 | **Spec**: [Function 7](spec.md)

**Input**: Clarified UC-21–UC-24, FR-001–FR-022 and SC-001–SC-007. Spec Kit resolves this feature at `src/specs/001-participation-training-scores/`. Its setup output uses the feature directory slug in the BRANCH field. Git reports the branch above.

## Summary

Build four user workflows on the existing application stack. UC-21 writes session attendance independently, evaluates confirmed registrants at Completed, and verifies the reviewed eligible population with audit and any required award in one commit. UC-22 posts signed changes to cumulative occurrence counts within a verified faculty scope. UC-23 and UC-24 expose authenticated student-owned outcomes and bounded semester scores. Shared award identity covers participation and internal Appeals. External Recognition uses its own approved source identity. Independently authorized credit, historical policy, and complete audit history are preserved.

Keep the route/controller/service/repository split and the existing client transport. Deliver attendance and review first. Use contract-shaped fixtures and controlled local integration tests to develop the dependent slices until real configuration, authority, notification, and award producers are integrated.

## Technical Context

| Area | Plan |
| --- | --- |
| Language and platform | TypeScript on Node.js 22 and Express 5. Next.js 16 App Router, React 19, Tailwind v4, React Hook Form and Zod. Docker Compose for local real mode, PostgreSQL 18 with pgvector installed, and the existing Supabase deployment path. |
| Primary dependencies | Existing pg pool and transaction helper, bearer-token identity and staff guard, shared client and Next API forwarder, CSV/XLSX parsers and upload limits, PDFKit with Noto Sans, MSW, and the shared localization integration when available. No new runtime library proposed. |
| Storage | Retain Activity, Registration, RegistrationSession, Attendance, Participation, TrainingScore, ScoreAdjustment, AuditLog, Notification, and NotificationDelivery. The [data model](data-model.md) specifies the additive constraints and records. |
| Testing | Node test runner, canonical OpenAPI schema assertions, PostgreSQL integration with multiple connections, Vitest/RTL/MSW/axe, and real-mode browser acceptance in local Compose. |
| Performance goals | Use Vision NFR-PER-01/02/03/08 as the existing response, page-load, feedback, and query-efficiency targets. Page growing lists, use set-based attendance and score reads, bound upload parsing and confirm payloads with published limits, and index pending work and ownership/date filters. Benchmark with representative data and record the fixture size and environment. |
| Constraints and scope | UC-21–UC-24, UC-08 and authorized upstream integrations. Fixed semester policy and signed decimal scoring, staff resource scope, atomic reviewed writes, archival traceability, and no replacement of reports, registration, requests, or localization infrastructure. |

## Constitution Check

| Principle | Before research | After design |
| --- | --- | --- |
| I. Scoped ownership | Pass | Feature artifacts only in Plan. Later changes stay in the allowed application/contract layers. Coordinate and document the narrow report active-participation filter, completion transition, registration cutoff, migration and producer integrations with owners. Keep requirements, existing pushed migrations, and teammate-owned tests intact. |
| II. OpenAPI first and traceability | Pass with contract alignment before implementation | The contract companion maps screens and each data operation, including API gaps. Publish the additive operations in canonical OpenAPI first, update the changelog and bump contract version, then server, client and generated types. Existing response models remain compatible. Constitution requires endpoint references and an API-gaps section in the feature spec itself. The refined feature spec points to the operation matrix and records the API gaps. Canonical publication and client type generation remain implementation gates. |
| III. Single role | Pass | Use student, manager, and administrator. Student Affairs scope is an assignment plus permissions on a manager account. |
| IV. Server enforcement | Pass | Resolve identity, active account, current role, operation permission, and object/faculty scope on the server. Revalidate mutable authority in the confirmation transaction. Local test seams are off by default and unavailable in production. |
| V. Screen states | Pass | Screen/state matrix below, contract and UI tests for empty/error, and visible confirmation pending, retry and results. |
| VI. Shared UI and behavior | Pass | App shell, table/filter/dialog/state primitives, existing client and locale interface. No second app locale provider or alternate client. |
| VII. Migrations | Pass | Number new idempotent files after the latest migration at implementation, record each in schema_migrations in the transaction, update DB README, add separate owned migration checks, coordinate Supabase mirrors and grants with deployment owner. Approved rollout and demo notes precede any shared database change. |
| VIII. Contract-tested backend | Pass | Unit, integration and OpenAPI tests plus contract-aligned MSW. Release requires PostgreSQL and real-mode acceptance. |

No architecture or runtime-dependency exception is proposed. Plan records the design and release gates. No release test or implementation gate is represented as already passed.

**Persistence ownership.** Function 7 owns cumulative count and signed events and the attendance/participation extensions. Activity completion and award enforcement are shared. Approved semester policy, historical faculty evidence and staff assignments are upstream. ActivityVerification, VerificationNotice and IntegrityFinding are optional persistence, subject to evidence that existing audit and owner infrastructure cannot meet the requirements. See the [persistence matrix](data-model.md#persistence-ownership).

## Project Structure

### Documentation (this feature)

```text
src/specs/001-participation-training-scores/
  spec.md
  checklists/requirements.md
  plan.md
  research.md
  data-model.md
  contracts/
  quickstart.md
```

### Source Code (repository root)

```text
docs/api/                              canonical contract and change log at implementation
src/db/migrations/                     numbered additive schema and permissions
src/supabase/migrations/               deployment equivalents coordinated with DB owner
src/server/src/{routes,controllers}/   manager and student participation and scoring routes
src/server/src/services/               attendance, review, score, policy and notice orchestration
src/server/src/repositories/           scoped reads and transaction-backed commands
src/server/src/services/import/        reuse transport parsers, add Function 7 validation
src/server/src/services/export/        reuse PDF rendering
src/server/tests/{unit,integration}/    rule, contract, HTTP and PostgreSQL coverage
src/client/src/app/(protected)/         four role-visible Feature 7 routes
src/client/src/features/               manager-participation, non-activity-scores, student-participation,
                                       student-training-scores, with shared feature types as needed
src/client/src/{components,libs}/       reuse shared UI, transport, routing and localization integration
src/client/src/mocks/                  canonical contract handlers and fixture states
```

**Structure decision.** Mount thin feature routers using the existing app composition root. Keep authorization, business rules and persistence testable behind interfaces, including an injectable clock and adapters for approved policy, historical faculty, registration evidence, recognition identity, and notification delivery. Keep narrowly shared transactions with repositories and the existing pool. Extend the Next backend allowlist for only the new canonical paths and required multipart or PDF handling. Preserve If-Match, ETag, Location on preview creation, and download headers in real-mode forwarding.

## Phase 0 · Research and design decisions

See [research](research.md) for evidence, alternatives and risks. See [data model](data-model.md) for entity constraints, lock strategy, migration and legacy treatment. The [contract designs](contracts/) define proposed wire operations and API gaps, and [quickstart](quickstart.md) defines validation after implementation.

## Phase 1 · Backend design

| Layer | Responsibilities and integration |
| --- | --- |
| Route and controller | Wire manager and student routes in `src/server/src/app.ts`. Use the active-account and permission chain in `RequireAdminAccess.ts` via `createRequireAccess` and identity checks. Scope in the service and transaction. Parse IDs, paging, file and JSON media types, revisions and conditional headers. Return the contract's stable codes and privacy-safe field errors. |
| Manager authorization | Check effective manager role, `attendance.record`, and the same activity write-scope policy as `ManagerActivityService`/`ManagerActivityRepository` including any already authorized office scope. Apply the activity attendance-correction grant to post-verification corrections without requiring separate score-adjustment approval. UC-22 checks authorized Student Affairs assignment independently of activity office visibility. Use one accountable Activity Manager per activity for responsibility and notices, with existing authorized access and no collaborative editing. An authorized manager role or access to a general faculty list alone is insufficient. |
| Student authorization | Bind student-owned operations to the authenticated subject and active student profile. Check `participation.read_own` or `score.read_own` as applicable. Resolve detail through owner-scoped queries with a non-enumerating response for unknown/foreign IDs. Do not accept a target student ID in either student flow. |
| Attendance and verification | Reuse ActivitySchedule and RegistrationSession associations and Confirmed status. A window configuration is not proof of attendance. Derive No Information from absence of a recorded row. Verify roster eligibility only on Completed. Snapshot the reviewed eligibility inputs and compare current membership, attendance, policy and existing award identity under lock. Persist verified Participation and required audit with the applicable FR-006 outcome. Awarded creates required credit when no valid award exists. Already Credited preserves an independently authorized internal award. Requalified reactivates the existing participation-derived contribution under its historical fixed base and preserves approved adjustments. |
| Commands and imports | Reuse `ImportUpload`, `parseUpload`, `ImportSession` persistence pattern, and shared audit/transaction primitives in `AdminAudit.ts`. Manual and file input pass through the same validator. Preview stores normalized review inputs, source and row outcomes, relevant current values/versions and authority scope. ETag and If-Match use the existing proxy. A missing precondition is 428, a mismatched resource revision is 412, and a matching preview revision with changed reviewed business inputs is 409 STALE_PREVIEW. Confirmation locks the preview and affected data, rejects stale inputs, and requires explicit acknowledgement of any lower count. Preserve excluded/rejected rows as preview outcomes. Persist the receipt in the same commit, so safe retries produce no additional effects. The existing activity import's confirm-time row skipping is unsuitable for a previously valid confirmed Function 7 row. |
| Correction | Mark Participation inactive when eligibility is lost and exclude its participation-derived award at read time. Preserve the linked TrainingScore, approved adjustments and independent credit. Requalification enters the supplemental workset and requires authorized verification. Reactivate the same Participation/award reference with the historical fixed base. Keep its authorized effective amount and adjustment history when the base and attribution are compatible. A discrepant historical base or unclear adjustment effect goes to the Requests owner without a guessed overwrite. |
| PDF and reads | Use scoped repository queries for the selected activity and permitted session/participation data, with a consistent read snapshot. Reuse the PDF renderer and fonts with localized columns and Vietnam-time output, no-store, and safe filenames. Preserve UC-20/31 endpoints, schemas, authority, formulas, sources, filters, and UI. Coordinate only the active-participation predicates necessary for existing verified counts and participation-derived sums, including existing AI consumers where affected. Result values reflect authorized corrections. UC-22 does not expand staff report sources. |
| Integrity | Detect legacy award conflicts before projecting totals. If reliable committed verification evidence has no Participation row, return the UC-23 exception and idempotently report it for authorized review. Check reliable success-without-Participation evidence before returning a retry receipt. Audit and secure diagnostics omit unauthorized private details. Do not populate missing records, alter source awards, or implement remediation. |

### Score calculation and policy

1. Resolve the activity's unique criterion and designated scoring semester from the approved owner integration. Resolve that semester's approved policy and fixed value independently of submission, award or correction time. Missing, ambiguous, unapproved or incompatible configuration blocks the relevant mutation. The existing fields for weights/minimums remain the policy owner's concern. The adapter consumes the approved fixed value and applicable maxima, without treating legacy fields as formulas or inferring defaults. Future policy activation changes no prior award.
2. UC-22 uses the cumulative key Student + Criterion + Semester. An increase/decrease applies the exact signed difference times the fixed semester value. A zero difference is a no-op. Store the unchanged provenance and the full signed effect before limits. Do not introduce per-occurrence records. An authorized negative delta may reverse a positive award and a positive delta may reverse a deduction.
3. For UC-24, read verified active participation credit, approved recognition, standalone signed events aggregated by cumulative key, and approved adjustments using a consistent snapshot. Where `TrainingScore.points_awarded` already reflects approved deltas, include that effective value and show adjustments as provenance, not additional contributions to the sum. Use the sum of UC-22 signed events once and keep the cumulative count row for comparison and concurrency only. Use exact numeric arithmetic until presentation.
4. Sum signed contributions per criterion and apply that criterion's approved upper bound. Sum bounded criterion subtotals, then clamp the semester total to 0–100. Do not mutate records, trim individual awards, impose an unapproved criterion floor, or use a historical cap as an extra formula without policy confirmation. If a necessary bound cannot be resolved, report an unavailable affected total. Retain actual authorized source values for inspection.
5. Every internal activity contribution uses the validated Activity ID, its designated scoring semester and approved historical policy, including delayed verification, an internal Appeal award, and an Appeal adjustment. Request or approval dates never rebook it. Preserve valid independent credit. External Recognition uses its approved Recognition identity, target semester and policy and has no internal Activity ID.
6. Enforce Student + Activity at the database boundary for Participation and internal Appeal producers. An internal Appeal must reference an existing Activity and use the authorized score source or adjustment path. Invalid legacy sources, missing required IDs, wrong-semester awards and duplicate awards are integrity exceptions. The affected total is withheld without inferring an ID or moving an award. Submission, approval and remediation belong to Requests.

### Transactions and contention

- Use the existing Activity row lock shared by Registration and Activity Management. Lock the preview before mutations and compare its revision. Attendance updates, verification and corrections use a single transaction per confirmed action, with re-read scopes and relevant lock-protected state. Treat a changed reviewed row as stale for the whole confirmed batch. An owner-scoped verification ETag represents the reviewed workset. Check committed audit evidence before replay. A historical success without its Participation is an integrity exception, not a repair request. Avoid multi-manager editing sessions and separate conflict infrastructure. A policy or authorization failure produces no partial effects.
- Lock the shared award key, using the same protocol for internal Appeals and participation. Claim identity and record any Participation, award and audit in one transaction. For cohort operations acquire keys in deterministic order. Competing creation of a previously absent count must serialize on its unique key. Lock cumulative keys in deterministic order and compare their previous counts and versions before writing, including the empty-row case.
- Notifications do not roll back successful verification or score changes. Keep the rule-driven reminder and overdue jobs separate from externally delivered email. Never hold a business transaction open during a network delivery.
- For historical data use additive migration and managed backfill. Keep opaque registration IDs and audit and score references intact. Do not modify shared database data during Plan. Detailed field-level requirements and rollback rules live in the data model.

### Completion and notifications

Stamp the Completed time in the transition transaction using server/database time. Backfill only from reliable evidence for a Completed transition. A missing legacy anchor is a configuration/integrity blocker for verification timing, with no fabricated deadline. Derive `deadlineAt = completedAt + 120 elapsed hours`, with Pending Verification through equality and Overdue only at a later instant. Use an injected clock for evaluations. The timestamp for successful verification is taken after concurrency locks during the committing operation. The same boundary drives late audit and Vietnamese-time display.

Use the shared notification scheduler where it supports durable work and retry deduplication. Derive due work from the original completion anchor and committed review evidence. A bounded polling entry point is the fallback. Default the operational reminder lead time to 24 hours. Recheck the accountable owner and applicable status before materializing the in-app notice and email intent together. Deduplicate by activity, original completion and notice kind through the shared key, with a minimal marker only if needed. Preserve a preexisting overdue obligation when late verification wins the dispatch race. Supplemental review reuses the original rules and notice identities without a new reminder/overdue series. Do not send an upcoming reminder after the deadline. UC-17 owns delivery retries. Local worker and clock tests can proceed while the existing persistence is connected to production scheduling and email delivery.

## Frontend and localization

Show activity-level outstanding work separately from individual status. Supplemental verification targets only newly eligible or requalified students who still require verification. Prior Verified outcomes and receipts remain unchanged. The original completion timestamp and 120-hour deadline govern all later work and late audit.

| Route and actor | Regions and reusable UI | State and feedback |
| --- | --- | --- |
| `/manager/attendance-result` · scoped Activity Manager · UC-21 | AppShell and protected navigation, existing activity selector and session data, DataTable, FilterBar, StatusBadge and ConfirmDialog. Attendance preview follows ActivityImportPage. Review and correction share the roster's selected activity and revision. | Each activity/session/roster/review region shows loading, targeted empty or retryable error, then success. Manual/import preview and confirmation expose pending, conflict refresh, Already Credited, configuration blockers, deadline state and audit outcome. Export provides progress and error. |
| `/manager/non-activity-training-scores` · Student Affairs manager · UC-22 | Shared Select, FormField and pagination; scoped reference options; RHF/Zod for entry; import picker, count/impact preview and reduction dialogue. | Show no assigned faculties, no approved criteria and empty preview distinctly. Retry failed loads. Keep reviewed choices through recoverable validation. Disable duplicate submits and require explicit acknowledgement on reductions. On stale attempt show a refresh workflow and discard stale confirmation. |
| `/student/participation-history` · Student · UC-23 | Shared page, filter, table/accessible detail and status patterns. Use scoped semester/activity options. | Separate loading, no history/no filter matches and retriable failures. Display four normal outcomes and Corrected as an indicator. A verified-record exception displays a separate explanation with no Verified label. |
| `/student/training-scores` · Student · UC-24 | Shared Select, table/cards and contribution detail. Show source, signed amount, policy/semester context, and authorized adjustment detail. | Distinguish loading, empty/zero, retryable error, and integrity-blocked totals. Avoid showing a zero or finalized number for an unavailable total. |

Use `src/client/src/libs/navigation.ts`, the role-aware protected layout and `api-client.ts`. Navigation permissions aid discovery and do not authorize data access. Use response metadata and stable error/warning codes for localization. Reuse shared messages and number/date helpers when available. Extend the shared UC-08 resource convention for Vietnamese and English, with Vietnamese default, the existing selection preference and fallback. Cover navigation, form values, headers, status and outcome labels, warnings, row validation, confirmation, results, integrity messages, and accessible loading/error/empty states. Use Vietnam time and established date formats, locale-aware number rendering, stable wire decimals and locale-independent import identifiers. For PDFs and notifications use the selected/shared recipient locale according to the UC-08/17 boundary. Keep Vietnamese diacritics through input, storage and rendering. Use isolated test providers before the shared locale owner has integrated production support.

## Cross-feature release gates

Activity Management must supply a single accountable owner for the review and reminder recipient. The existing schema allows multiple ActivityManage links and the database requirements describe multiple assigned Managers. Keep those existing authorized access paths. Do not infer owner from creator or assignment order when the authoritative owner is unavailable.

| Owner | Current state and boundary | What can proceed and final gate |
| --- | --- | --- |
| Activity Management and Registration | Existing activity/session roster, locks and transition, with missing durable completion timestamp and start-time cutoff gaps. Mandatory/flexible evidence support is conditional. | Attendance against existing associations and a test clock can proceed. Confirm production cutoff semantics and persisted transition time. Unsupported configurations return an explicit evidence gap until their owners provide approved associations/evidence. |
| System Administration · criterion and policy | Existing criterion/version metadata, historical semester and activation support. Fixed semester value and exactly one applicable activity link still need the approved integration. | Tests inject approved policy responses in test/disposable data. Real verification and score mutation require the policy adapter and an approved mapping. There is no normal-environment deferred scoring or implicit zero. |
| System Administration · faculty | Existing academic data supplies current faculty where authoritative. Historical membership and explicit Student Affairs faculty assignment require owner-provided evidence. | Test against fixtures. Real confirmation checks the current active Manager assignment, trusted current faculty for the current term and verified selected-semester faculty for prior terms. Unverifiable historical entries fail closed. No Function 7 faculty-management subsystem. |
| Requests · Appeals and Recognition | Existing award and adjustment schema. UC-25, BR-REQ-01/02 and the database later-semester rule still cover internal recognition. The confirmed integration requires internal Appeal + Activity ID + designated semester, and external Recognition only. | Develop compliant fixtures including concurrent participation/Appeal writers. Production needs Requests owner alignment of the contract and producer, approved adjustment semantics on requalification, and shared DB uniqueness. An internal missing-score Appeal without a compliant Participation-backed award source remains blocked pending Requests owner confirmation. No resolver or UI redesign. |
| UC-17 · notifications | In-app and pending email persistence exists. Scheduling and delivery integration remain. | Adapter, clock, local worker tests and tests with captured mail stop at an isolated environment. Production readiness requires a runner, current responsible-recipient mapping and a provider or shared delivery adapter. |
| UC-08 · localization | Shared state/layout exist, current document language is English, no shared bilingual selector/catalog found. | Build bilingual feature resources and fixtures. Release requires coordinated shared language preference, default, selection and fallback. |
| API and DB owners | Canonical contract 1.6.0 and numbered migrations are present. Function 7 paths and additions are missing. | Contract tests and proposed operations can be reviewed now. Canonical contract first, then generated types, migration sequence and grants verified on fresh and populated PostgreSQL plus supported shared environment. |

## Incremental delivery

1. **Attendance and data access.** Establish contract, scope checks and session roster, then end-to-end manual and file preview/confirmation. Preserve historical attendance. Deliver a scoped PDF slice once verified result shape is available.
2. **Completion review and personal history.** Wire the completion anchor, eligibility and 120-hour state. Develop reminders with a local runner and UC-23 against own outcome fixtures. Manager review remains usable during policy configuration gaps.
3. **Verified participation and correction.** Integrate approved policy and shared award uniqueness. Prove concurrency with internal Appeal award hooks and Already Credited behavior. Exercise late success and audited invalidation, requalification and supplemental verification. Connect record-level PDF.
4. **Cumulative non-activity entry.** Deliver signed calculation, CSV/XLSX and reduction review with test faculty/policy. Enable real confirmation after scope/historical membership and policy owners provide approved inputs.
5. **Personal scores and release integration.** Combine approved sources behind UC-24, suppress affected totals in integrity cases, connect notifications and shared language selection, and run real-mode release checks. Keep bilingual messages, access controls, and state coverage part of each slice.

## Traceability and testing

| Requirements | Technical coverage | Test layers and release evidence |
| --- | --- | --- |
| FR-001, FR-002, FR-003 · SC-001, SC-005 | Session association, authorized roster, preview/revalidation and cancellation dependency | Unit evidence and file rows, contract validation outcomes, PostgreSQL stale roster and unsuccessful batch, real manual and import flows |
| FR-004, FR-005, FR-006 · SC-002, SC-004 | Completed-driven eligibility and deadline, one atomic award/Already Credited | Injected-clock unit boundaries, missing policy and later success, notification idempotency/recipient tests, PostgreSQL duplicate writers, real pending/late verification |
| FR-007, FR-008 · SC-001, SC-005 | Corrections, authorized award lifecycle and localized PDF | HTTP scope matrix, rollback, eligibility both ways, no-op eligibility/repeated correction, preserve independent credit and approved adjustments, supplemental review and original cutoff, unchanged report contracts with updated results, PDF permission and diacritics |
| FR-009, FR-010, FR-011, FR-012, FR-013 · SC-003, SC-005 | Current and historical faculty, signed counts, preview and confirmation | Unit signed increases/reversals and invalid counts/zero/limits, duplicate/conflicting files, explicit acknowledgement, concurrent empty and existing count keys, audit and batch rollback |
| FR-014, FR-016, FR-017, FR-022 · SC-004 | Bounded personal scores, source uniqueness, fixed semester-policy applicability | Exact decimal unit vectors, unchanged historical awards after activation, delayed activity/Appeal credit and correction under designated policy, invalid internal ID and external Recognition target semester, effective adjustment counted once, competing producers and quarantined legacy conflicts, source detail contract |
| FR-015 · SC-007 | Personal history, outcome/correction and integrity exception | Ownership integration, all statuses, absence vs verified-evidence inconsistency, filter/paging and localized explanatory state |
| FR-018, FR-019 · SC-005 | Current permissions, conflicts, repeat-safe writes | HTTP and DB permission changes, cross-faculty and cross-student reads, concurrent preview and rollback, retries |
| FR-020, FR-021 · SC-006 | Shared screen states, safe retry, bilingual UX | MSW/RTL/axe for both languages across four workflows, real shared switcher, Vietnam-time boundary and PDF/notification diacritics |

Mock development validates contracts and UI behavior. Real release validation requires actual authentication/scope, canonical server responses, populated and clean DB behavior, durable clocks, concurrent writes, and notification/locale integrations. See [quickstart](quickstart.md) for commands and fixtures. Before merge run client lint/test/build, server tests, API generation/contract checks, migration checks, and the real-mode regression suite, including existing Manager/Admin reports and Registration. Document ownership boundaries, configuration, database changes, and post-merge checks in the PR and demo notes.

## Source references

- [Clarified specification](spec.md), [requirements checklist](checklists/requirements.md), [Function 7 requirements](../../../docs/requirements/function_7.md), [Use-Case Specifications](../../../docs/requirements/use-case-specifications.md), [Vision/NFRs](../../../docs/requirements/vision-document.md), [Business Rules](../../../docs/analysis-and-design/business-rules.md)
- [Codebase assessment](../../../docs/analysis-and-design/function-7-codebase-assessment.md), [database business requirements](../../../docs/analysis-and-design/db/business-requirements.md), [architecture stack](../../../docs/analysis-and-design/architecture/tech-stack.md), [OpenAPI](../../../docs/api/openapi.yaml), [OpenAPI changelog](../../../docs/api/openapi-changes.md)
- [Constitution](../../../.specify/memory/constitution.md), [Spec Kit convention](../../../docs/guides/spec-kit-convention.md), [project Spec Kit workflow](../../../docs/guides/vercel-spec-kit.md)
