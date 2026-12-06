# Research: Participation and Training Scores

## Sources and method

This is a design review of the working checkout, not runtime certification. The [clarified feature spec](spec.md) and its [requirements checklist](checklists/requirements.md) control scope. [Function 7](../../../docs/requirements/function_7.md), the [current use cases](../../../docs/requirements/use-case-specifications.md), the [Vision](../../../docs/requirements/vision-document.md), [Business Rules](../../../docs/analysis-and-design/business-rules.md), and [database requirements](../../../docs/analysis-and-design/db/business-requirements.md) provide traceability. The [codebase assessment](../../../docs/analysis-and-design/function-7-codebase-assessment.md) and [architecture document](../../../docs/analysis-and-design/architecture/tech-stack.md) are implementation context. Where older feature or architecture documents differ, the current source and configuration establish availability. The [Spec Kit convention](../../../docs/guides/spec-kit-convention.md) and [workflow](../../../docs/guides/vercel-spec-kit.md) govern artifact shape. Parallel research reviewed persistence, API conventions, and validation tooling.

## R1 · Current UC-21 and retained infrastructure

| Area | Checked-in behavior and implementation decision |
| --- | --- |
| Frontend | `AttendanceResultView` uses a Manager Activity picker and post-fetch `canManage` filter, then session selection and a three-state roster. `ParticipationReviewView` reads the real review, while verification and receipt controls are mock-only. Reuse the route, UI primitives, locale adapter and shared transport. Use Activity Discovery presentation patterns with a scoped server query. |
| Server | `ManagerAttendanceRoute` mounts roster and preview lifecycle. `requireRecord` rejects draft/cancelled but allows some pre-Completed edits and guards already-verified records. `ManagerParticipationReviewRoute` mounts GET only. Reuse authentication, scope, import parser, previews and the Activity lock. Add Completed-only commands. |
| Database | `RegistrationSession` links activity, registration and session. Legacy attended/absent rows have revisions and per-row audit. Migrations 009–011 add preview resources, student permissions, attendance row revisions and participation invalidation. List markers, immutable results and shared award identity are missing. Preserve existing rows and migrations. |
| Activity and registration | The status change and `activity.transition` audit share a transaction. Existing review reads `occurred_at`, which defaults to transaction start and can predate the status write while waiting for a lock. Capture exact transition time for new events and have the owner validate legacy provenance. New multi-session registrations persist selected sessions and single-session registrations persist their session. The calendar's legacy all-sessions fallback cannot establish attendance. |
| Tests and mock | Existing HTTP/PostgreSQL tests cover scoped previews, real CSV/XLSX parsing, drift/rollback and read-only eligibility. RTL/MSW cover bilingual forms and mock verification receipts. MSW attendance parses CSV only and uses a one-session heuristic. Extend tests and use actual associations and XLSX parsing. |
| Readers | UC-23 is mounted and reads mutable attendance and legacy verification/correction audit. UC-24 has mock views and tested aggregation. Real score wiring remains open. Report and PostgreSQL/Supabase AI readers need narrow owner-coordinated eligibility/source predicates. |

[Attendance UI](../../client/src/features/manager-participation/AttendanceResultView.tsx) · [Attendance service](../../server/src/services/AttendanceService.ts) · [Review route](../../server/src/routes/ManagerParticipationReviewRoute.ts) · [Registration data model](../006-activity-registration/data-model.md) · [Local evidence](pr-notes.md)

Keep list state independent of attendance row count. Preserve legacy rows intact by adding a list head and attendee membership, recording audit deltas and preserving official evidence in immutable versions.

## R2 · Authoritative semester policy and faculty scope

**Decision** — Consume an owner-approved criterion/semester fixed value and maximum. Use existing authoritative current student faculty where supported and owner-verified semester evidence for historical writes. Recheck the current Student Affairs assignment and membership on confirmation. Treat SemesterCriterionPolicy, StudentSemesterFaculty and StaffFacultyAssignment as owner interfaces. No default Function 7 tables for those capabilities.

**Rationale** — The existing policy version tracks semester, version, activation and legacy weights/ranges/caps. The manager activity model does not guarantee one criterion at publication, and the legacy ActivityScore relation can hold multiple policies with activity-level base points. The student record stores current faculty only. Office activity scope does not identify faculties assigned for UC-22. Use the existing one-role/permission model as an authorization foundation, with explicit faculty assignment.

**Alternatives considered** — Picking the largest version ID, treating a legacy range/weight as fixed points, and substituting current faculty for a previous term each risks incorrect scoring or access. Auto-recalculating awards on activation would violate the confirmed rule. Keep the quoted next-semester rule under the current incomplete BR-SCO- identifier and cite BR-SCO-12–14/19 and UC-30. UC-30's existing activation test supports prior award preservation. [Legacy ActivityScore](../../db/schema.sql#L225) · [Policy config](../../server/src/repositories/AdminConfigRepository.ts#L215) · [Activation test](../../server/tests/integration/adminConfig.test.ts#L177) · [Student faculty](../../db/schema.sql#L133) · [Activity scope](../../server/src/repositories/ManagerActivityRepository.ts#L119) · [Business Rules](../../../docs/analysis-and-design/business-rules.md#L104)

## R3 · Non-activity count and signed effect storage

**Decision** — Keep a current cumulative row with a unique student/criterion/semester key and append signed events with policy and audit linkage. Sum signed events once in personal aggregation and use the count row for current-state comparison. Show event details for explanation. Store integer counts and exact decimal effects. Do not store individual occurrences.

**Rationale** — TrainingScore requires one Participation or Recognition and nonnegative award fields. ScoreAdjustment requires an existing score and linked change. A standalone deduction starts with neither. Separate additive storage protects current foreign keys, reports, AI projections, and appeals. Count state and immutable events let the server repeat a confirmation safely and recover the history behind corrections to zero.

**Alternatives considered** — Widening TrainingScore to a third source and signed values would change constraints and existing assumptions about score origin. A delta-only event store would require reconstructing current counts and additional concurrency guard rows. Synthetic participation or recognition would corrupt provenance. [Score schema](../../db/schema.sql#L392) · [Scoring semantics](../../../docs/analysis-and-design/db/business-requirements.md#L236) · [Manager report source projection](../../server/src/repositories/ManagerReportRepository.ts#L98)

## R4 · Award identity, integrity and correction

**Decision** — Reuse awards and the shared Student + Activity database claim for participation and internal Appeals. Confirm whole-activity eligibility and reconcile only on that commit. Preserve independent awards, adjustments, source values and prior evidence.

**Rationale** — Existing source/criterion keys cannot prevent two independent awards, and preserving underlying score rows keeps appeal references and audit intact. A single Participation invalidation marker is enough. Keep stored amounts and approved adjustment records untouched; do not use a separate effective-zero write or saved restoration field. Any conflict with historical base or approved adjustment processing is a Requests owner gate. Use only the data-access filter needed for existing reports and AI projections to reflect corrections without changing their contract or formulas.

**Alternatives considered** — A service-only check races with an Appeal writer. Destructive deduplication and synthetic sources corrupt provenance. Audit alone does not provide reproducible version evidence. Persist the required version snapshot and compact audit.

## R5 · Review confirmation and wire conventions

**Decision** — Reuse ImportSession, bounded parsers and owned previews. Recompute the whole-list diff after operation selection and row repair or exclusion. Bind each save to live scope, reviewed roster and list revision. Keep attendance save and result confirmation in separate transactions.

**Rationale** — Existing manager import already validates file shape, has ownership and expiration and locks on confirmation. Its specific confirm-time skip behavior is not suitable when a Function 7 batch has become stale. The canonical API contains top-level admin and manager envelopes and legacy registration wrappers. The API client handles both. A compatible additive update is preferable to reshaping old responses.

**Alternatives considered** — Stateless previews that trust client-calculated values allow stale confirmations. Forcing reupload for each valid row would obstruct batch review. Reusing the old import application validator would mingle distinct resources. Have the canonical change reserve the next additive version, update OpenAPI scope and changelog, and retain all existing routes and envelopes. [Import repository](../../server/src/repositories/ManagerImportRepository.ts#L28) · [Import service](../../server/src/services/ManagerImportService.ts#L59) · [Client transport](../../client/src/libs/api-client.ts#L289) · [Canonical ErrorResponse](../../../docs/api/openapi.yaml#L3768) · [Current version notes](../../../docs/api/openapi-changes.md#L269)

## R6 · State and durable notification scheduling

**Decision** — Reuse the original completion event for the 120-hour boundary. Derive result state from list evidence and the latest version. The reminder is due 24 hours before the deadline. Overdue starts strictly after it. Deduplicate by original completion and kind, and stop eligibility at first confirmation.

**Rationale** — Updated status and audit are already written transactionally but `updated_at` is a generic value and scheduled session end is a separate concept. Current producers persist notices and pending email intents. A worker needs retries and logical idempotency under multiple instances. Read access must report overdue immediately after the boundary independently of dispatch timing. No missing criterion condition pauses the clock.

**Alternatives considered** — In-memory timers lose state on restart and duplicate work under scaling. Sending notices synchronously inside verification entangles business commits with external availability. UI-driven overdue creation misses unopened reviews. A new email queue competes with the existing delivery records. [Transition audit](../../server/src/repositories/ManagerActivityRepository.ts#L361) · [Existing notification insertion](../../server/src/repositories/ManagerActivityRepository.ts#L389) · [Delivery schema](../../db/schema.sql#L468) · [BR-NOT-11/13](../../../docs/analysis-and-design/business-rules.md#L154)

## R7 · Shared frontend and bilingual behavior

**Decision** — Use protected App Router pages and the existing app shell, UI primitives, shared API layer and network MSW pattern. Integrate UC-08 shared preference and locale resources, with a narrow feature resource boundary for test providers, not a competing locale system. Localize stable codes and use existing PDF font and Vietnam-time patterns.

**Rationale** — ActivityImportPage and the existing manager reports provide review and download examples. Existing root locale is English and does not establish UC-08. Shared selection and locale rendering must be coordinated. Both locales exercise the same business logic. [Activity import UI](../../client/src/features/manager-activities/components/ActivityImportPage.tsx) · [Shared UI](../../client/src/components/ui) · [Navigation](../../client/src/libs/navigation.ts) · [App locale](../../client/src/app/layout.tsx#L21) · [API client](../../client/src/libs/api-client.ts) · [Mock provider](../../client/src/mocks/MockProvider.tsx) · [PDF renderer](../../server/src/services/export/pdfReport.ts)

**Alternatives considered** — Feature-owned language selection and independent fetch wrappers would compete with the project's shared conventions. Returning localized prose as a programmatic error identifier would make clients and tests language-dependent.

## R8 · Test and release boundaries

**Decision** — Use unit tests for clock, signed amounts and eligibility, server HTTP contract tests for authorization and response schemas, and opt-in disposable PostgreSQL tests with controlled race barriers. Use MSW and RTL for front-end states and real-mode browser checks for release. Require owner integration gates before claiming production completeness.

**Rationale** — The current repository has client Vitest/MSW, server Node tests and canonical schema assertions, and an existing Compose database bootstrap. MSW can cover review UI but cannot demonstrate cross-connection uniqueness or atomic commit. Signed values and stage-specific failures need persistence-level evidence. [Server scripts](../../server/package.json) · [Client scripts](../../client/package.json) · [Migration guide](../../db/README.md) · [Constitution](../../../.specify/memory/constitution.md)

**Alternatives considered** — Full infrastructure replacement and browser-only verification introduce cost without proving transactional invariants. A fixture-only release conflicts with the Constitution.

## Remaining coordination

- **Release gates** — Owners confirm and expose trusted faculty evidence, exact approved policy and criterion bindings, activity/registration associations and completion, compatible participation/internal Appeal writers and approved external Recognition, the UC-17 recipient and delivery path, and the shared UC-08 locale path. Unsupported configurations receive explicit unavailable outcomes.
- **Technical tuning** — Resolve migration numbering at implementation, check query plans before adding indexes, align file size/row limits with existing import guards, and confirm deployment worker cadence, dispatch monitoring and PDF locale fallback. Use the proposed resource and job boundaries to start implementation without choosing those tuning values now.
- **Requirements references** — DB business requirements retain the older row-state model, a reasoned threshold override, activity semester and weighted award rules, and a separate adjustment permission. Revised UC-21 uses explicit lists, the configured threshold, the designated semester and approved fixed values, with authorized reconfirmation changing only dependent credit. Coordinate those design discrepancies and legacy adoption with Activity Management, System Administration, Requests and the DB owner.
- **Requests source conflict** — [UC-25](../../../docs/requirements/use-case-specifications.md#L398), BR-REQ-01/02, BR-SCO-15, and [database business requirements](../../../docs/analysis-and-design/db/business-requirements.md#L231) describe internal recognition and legacy later-semester attribution. The supplied Function 7 rule instead requires an internal Appeal and designated semester. Preserve old data and escalate alignment to Requests, without implementing a classifier or migration heuristic. The same document allows several assigned Managers. One accountable owner is needed for review and notices, while existing assignment-based authority remains in scope.
