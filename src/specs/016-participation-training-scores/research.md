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

## R2 · Historical policy and faculty authority

M5 verified that the numbered runner lacks the hosted policy tables and that the old policy adapter consumes a separate numeric version and criterion. Reuse immutable policy metadata with a versioned interpretation and the additive binding and parity plan in the [data model](data-model.md#policy-and-faculty-prerequisites). Current faculty is available from `Student.faculty_id`; historical membership and Manager assignment are different authoritative inputs. Q08 is deferred outside Function 7. Use controlled adapters without investigating the faculty producer in F0.

## R3 · Evidence and signed effects

The existing evidence table accepts rule-backed facts and a nonblank reference. M5 verified an internal reference shape and SELECT-only runtime access. Correction across rule identities, confirmed zero without a rule, explicit unknown and revocation require the [current-state and history sidecars](data-model.md#evidence-lifecycle-and-current-state). Keep one effective revision; append-only storage and the live insert boundary require restricted owner approval before activation.

## R4 · Award identity and historical integrity

Keep Migration 014's Student + Activity claim and existing Participation/Recognition constraints. A base rule mapping describes the same award, and an Additional Award uses a policy-defined exclusive or supplementary entitlement. Agree cross-source keys and writer behavior with Function 10 under Q10/CHK028 and Q12. Withhold Q13's ambiguous effective amounts rather than selecting a number from the award/change/adjustment chain. [M5 source evidence](m5-source-handoff.md)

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
