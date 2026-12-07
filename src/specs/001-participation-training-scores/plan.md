# Implementation Plan: Participation and Training Scores

**Branch**: `feat/functional-group-7` | **Date**: 2026-12-05 | **Spec**: [Function 7](spec.md)

**Input**: Clarified UC-21–UC-24, FR-001–FR-022 and SC-001–SC-007. Spec Kit resolves this feature at `src/specs/001-participation-training-scores/`. Its setup output uses the feature directory slug in the BRANCH field. Git reports the branch above.

## Summary

Deliver UC-21 before remaining UC-22/23/24 functionality. The real Manager workflow lists scoped Completed activities by actual completion, manages one saved attendee list per configured session and explicitly confirms immutable participation versions. Incomplete evidence blocks proposals. Saving attendance leaves official records and credits intact. Existing UC-22 cumulative scoring, UC-23 history and UC-24 score scope remains in their original tasks, with minimal official-result compatibility work in UC-21.

Reuse Express, PostgreSQL, Next App Router and MSW, the shared client/proxy, import and PDF services, and project primitives. Phase A is the documentation review checkpoint. Begin application changes after approval.

## Technical Context

| Area | Plan |
| --- | --- |
| Language and platform | TypeScript on Node.js 22 and Express 5. Next.js 16 App Router, React 19, Tailwind v4, React Hook Form and Zod. Docker Compose for local real mode, PostgreSQL 18 with pgvector installed, and the existing Supabase deployment path. |
| Primary dependencies | Existing pg pool and transaction helper, bearer-token identity and staff guard, shared client and Next API forwarder, CSV/XLSX parsers and upload limits, PDFKit with Noto Sans, MSW, and the shared localization integration when available. B3 reuses the server's pinned read-excel-file package through its browser-compatible export, loaded only for XLSX parsing in MSW. Real file validation and parsing continue on the server. |
| Storage | Retain Activity, Registration, RegistrationSession, Attendance, Participation, TrainingScore, ScoreAdjustment, AuditLog, Notification, and NotificationDelivery. The [data model](data-model.md) specifies the additive constraints and records. |
| Testing | Node test runner, canonical OpenAPI schema assertions, PostgreSQL integration with multiple connections, Vitest/RTL/MSW/axe, and real-mode browser acceptance in local Compose. |
| Performance goals | Use Vision NFR-PER-01/02/03/08 as the existing response, page-load, feedback, and query-efficiency targets. Page growing lists, use set-based attendance and score reads, bound upload parsing and confirm payloads with published limits, and index pending work and ownership/date filters. Benchmark with representative data and record the fixture size and environment. |
| Constraints and scope | UC-21–UC-24, UC-08 and authorized upstream integrations. Fixed semester policy and signed decimal scoring, staff resource scope, atomic reviewed writes, archival traceability, and no replacement of reports, registration, requests, or localization infrastructure. |

## Constitution Check

| Principle | Before research | After design |
| --- | --- | --- |
| I. Scoped ownership | Explicit Phase A instruction | The user expressly authorized narrow UC-21 edits to Function 7, the use-case specification and Business Rules despite the usual read-only paths. Record the owner-facing discrepancies below and seek owner alignment for shared rollout. Preserve unrelated requirements, existing migrations and teammate-owned tests. |
| II. OpenAPI first and traceability | Pass | Canonical 1.8.1 and its changelog describe active B1 attendance routes and planned official result routes. The deprecated 1.7 wire schemas remain documented. Regenerated types accompany the B1 contract. |
| III. Single role | Pass | Use student, manager, and administrator. Student Affairs scope is an assignment plus permissions on a manager account. |
| IV. Server enforcement | Pass | Resolve identity, active account, current role, operation permission, and object/faculty scope on the server. Revalidate mutable authority in the confirmation transaction. Local test seams are off by default and unavailable in production. |
| V. Screen states | Pass | Screen/state matrix below, contract and UI tests for empty/error, and visible confirmation pending, retry and results. |
| VI. Shared UI and behavior | Pass | App shell, table/filter/dialog/state primitives, existing client and locale interface. No second app locale provider or alternate client. |
| VII. Migrations | Pass | Number new idempotent files after the latest migration at implementation, record each in schema_migrations in the transaction, update DB README, add separate owned migration checks, coordinate Supabase mirrors and grants with deployment owner. Approved rollout and demo notes precede any shared database change. |
| VIII. Contract-tested backend | Pass | Unit, integration and OpenAPI tests plus contract-aligned MSW. Release requires PostgreSQL and real-mode acceptance. |

No architecture or runtime-dependency exception is proposed. Plan records the design and release gates. No release test or implementation gate is represented as already passed.

**Persistence ownership.** Function 7 owns AttendanceList and membership, immutable ParticipationListVersion and the existing UC-22 changes. Reuse AuditLog for committed deltas and the shared notice substrate. Completion/registration provenance, policy, faculty and award enforcement remain with their owners. See the [persistence matrix](data-model.md#persistence-ownership).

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
docs/api/                              canonical contract and changelog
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
| Attendance and verification | Use the Completed transition event, scoped ActivitySchedule and Confirmed RegistrationSession evidence. Persist explicit saved list state, member deltas and a monotonic revision, including a Missing tombstone after deletion. Gate proposal generation on all saved lists and supported threshold evidence. Confirm full-activity version/effects under lock. |
| Commands and imports | Reuse `ImportUpload`, `parseUpload`, `ImportSession` and `AdminAudit.ts`. Parse CSV/XLSX before selecting a file operation. Compare reviewed live roster and list revisions before saving any draft. Require acknowledgement for Replace and destructive saves. Empty and invalid-only imports cannot clear a list. Keep exact retry receipts, explicit cancel and the standard 428/412/409 preconditions. |
| Correction | Attendance saves only impact progress and evidence. Only reconfirmation invalidates lost eligibility, reactivates requalified contributions or creates newly earned credit. Preserve effective values, approved adjustments and independent credit. Store batch deltas and compact version/audit references. |
| PDF and reads | Pull the latest immutable snapshot for bilingual PDF. Retain history in a scoped popup with newest default. Read latest official evidence for UC-23 and synchronize eligible activity contributions only on successful confirmation. Coordinate narrow Report and AI result/source predicates and keep existing public shapes. |
| Integrity | Detect legacy award conflicts before projecting totals. If reliable committed verification evidence has no Participation row, return the UC-23 exception and idempotently report it for authorized review. Check reliable success-without-Participation evidence before returning a retry receipt. Audit and secure diagnostics omit unauthorized private details. Do not populate missing records, alter source awards, or implement remediation. |

### Score calculation and policy

1. Resolve the activity's unique criterion and designated scoring semester from the approved owner integration. Resolve that semester's approved policy and fixed value independently of submission, award or correction time. Missing, ambiguous, unapproved or incompatible configuration blocks the relevant mutation. The existing fields for weights/minimums remain the policy owner's concern. The adapter consumes the approved fixed value and applicable maxima, without treating legacy fields as formulas or inferring defaults. Future policy activation changes no prior award.
2. UC-22 uses the cumulative key Student + Criterion + Semester. An increase/decrease applies the exact signed difference times the fixed semester value. A zero difference is a no-op. Store the unchanged provenance and the full signed effect before limits. Do not introduce per-occurrence records. An authorized negative delta may reverse a positive award and a positive delta may reverse a deduction.
3. For UC-24, read verified active participation credit, approved recognition, standalone signed events aggregated by cumulative key, and approved adjustments using a consistent snapshot. Where `TrainingScore.points_awarded` already reflects approved deltas, include that effective value and show adjustments as provenance, not additional contributions to the sum. Use the sum of UC-22 signed events once and keep the cumulative count row for comparison and concurrency only. Use exact numeric arithmetic until presentation.
4. Sum signed contributions per criterion and apply that criterion's approved upper bound. Sum bounded criterion subtotals, then clamp the semester total to 0–100. Do not mutate records, trim individual awards, impose an unapproved criterion floor, or use a historical cap as an extra formula without policy confirmation. If a necessary bound cannot be resolved, report an unavailable affected total. Retain actual authorized source values for inspection.
5. Every internal activity contribution uses the validated Activity ID, its designated scoring semester and approved historical policy, including delayed verification, an internal Appeal award, and an Appeal adjustment. Request or approval dates never rebook it. Preserve valid independent credit. External Recognition uses its approved Recognition identity, target semester and policy and has no internal Activity ID.
6. Enforce Student + Activity at the database boundary for Participation and internal Appeal producers. An internal Appeal must reference an existing Activity and use the authorized score source or adjustment path. Invalid legacy sources, missing required IDs, wrong-semester awards and duplicate awards are integrity exceptions. The affected total is withheld without inferring an ID or moving an award. Submission, approval and remediation belong to Requests.

### Transactions and contention

- Use the existing Activity lock before mutable preview/list/source locks in each Attendance & Result command. Re-read live role, scope, session, roster, threshold and reviews under compatible owner locks or version guards. The strong proposal ETag is a digest of canonical ordered evidence independent of pagination. It binds the actual completion event, all configured session IDs and list states/revisions/members, eligible and evaluated participant/registration identities, qualifying associations, threshold, latest official version, authoritative policy and award inputs. After authorization and exact committed replay lookup, rederive the token under lock. Missing If-Match is 428, a changed digest is 412 even when counts match, and matching evidence with an unavailable business prerequisite is 409. The evidence digest follows the data model. A committed exact retry returns its own receipt and does not rewind the latest version. Still-current already-confirmed evidence returns the latest result with no new writes. A stale new intent conflicts.
- Lock the shared award key, using the same protocol for internal Appeals and participation. Claim identity and record any Participation, award and audit in one transaction. For cohort operations acquire keys in deterministic order. Competing creation of a previously absent count must serialize on its unique key. Lock cumulative keys in deterministic order and compare their previous counts and versions before writing, including the empty-row case.
- Notifications do not roll back successful verification or score changes. Keep the rule-driven reminder and overdue jobs separate from externally delivered email. Never hold a business transaction open during a network delivery.
- For historical data use additive migration and managed backfill. Keep opaque registration IDs and audit and score references intact. Do not modify shared database data during Plan. Detailed field-level requirements and rollback rules live in the data model.

### Completion and notifications

Use the uniquely attributable ongoing-to-Completed transition. Capture database wall-clock time at the locked status write and retain it in the existing audit payload. Legacy `occurred_at` records transaction start and needs reliable provenance to be used as an exact anchor. Show unresolved timing as unavailable after known completion dates. The deadline is 120 elapsed hours, reminder is due 24 hours before it and overdue starts strictly after it. Record the confirmation instant after locking and validation. Keep overdue and result state separate from blockers.

Reuse shared Notification/NotificationDelivery. Derive due work independently of page loads and bind it to the original Activity completion and notice type. Recheck first-version absence, due window and responsible Manager under the Activity lock before enqueuing a deduplicated event. The reminder is eligible from due time through deadline equality; overdue work starts strictly afterward. If confirmation commits first, unqueued work is suppressed. Queued delivery/retries are owned by UC-17. The first official version, including an empty one, ends the lifecycle. Reconfirmation creates no notice work.

## Frontend and localization

Use the existing `/manager/attendance-result` route and nested App Router routes `/[activityId]` and `/[activityId]/sessions/[sessionId]`. Reuse Activity Discovery's shared layout, card/list, search/filter and pagination patterns with scoped Manager data. Use shared tables, forms, buttons, dialogs and state components. The select-all checkbox applies to the visible filtered page only, with selections explicitly summarized across page changes if retained. Place Import from file and Download templates side by side. The verified list popup shows the latest version by default, with a history picker for inspection. The single PDF action always retrieves the latest version.

| Screen | Visibility and data regions | Loading, empty and error behaviors |
| --- | --- | --- |
| Completed queue | Manager with `attendance.record`. Show only live scoped matches, with timing, overdue, progress and result. | Shared skeleton, no matching activities with clear filter reset, retry on fetch error. Unknown legacy timing shows its dependency inline. |
| Activity detail | Same activity write scope. Scheduled session cards, progress, proposal diff, official popup, history and export use individually loaded regions where needed. | Skeleton by region, missing-sessions/result/history messages, empty proposal distinct from unavailable, retries where applicable. Official empty result remains viewable and exportable. |
| Session attendance | Completed and scoped. Candidate search, attendee table, draft review and file operations. Scoped history stays on the activity detail. | Skeleton, explicit Missing/Saved empty and no candidate matches, retryable load or row errors. Saving disables repeat actions and reports committed, unchanged or conflicting outcomes. |
| UC-22 count review | Authorized Student Affairs Manager, assigned faculty. | Preserve existing scoped choice, preview, empty, error and confirmation feedback. |
| UC-23 participation history | Student with `participation.read_own`. | Preserve list and owned-detail loading, empty and retry states. Authorized readers use the latest official outcome and confirmed attendance once available. |
| UC-24 training scores | Student with `score.read_own`. | Preserve semester/criterion loading, zero, missing-configuration and retry states. Pending attendance does not change credit. |

Use Vietnamese default, English through the UC-08 preference integration and existing feature resources as fallback, Vietnam time and accessible keyboard/focus behavior. Localize stable status, blocker, row disposition, confirmation, PDF and notice text. Maintain one locale flow and use contract-equivalent MSW in both languages.

## Cross-feature release gates

Activity Management must supply a single accountable owner for the review and reminder recipient. The existing schema allows multiple ActivityManage links and the database requirements describe multiple assigned Managers. Keep those existing authorized access paths. Do not infer owner from creator or assignment order when the authoritative owner is unavailable.

| Owner | Current state and boundary | What can proceed and final gate |
| --- | --- | --- |
| Activity Management and Registration | Transactional completion audit and actual ActivitySchedule/RegistrationSession exist. Exact locked transition time, legacy provenance and the responsible Manager, plus completeness of required links and cancellation cutoff, need owner alignment. | Allow supported attendance and show unknown completion without substituting timing. Cover lock-delayed transition and legacy timing cases before acceptance. |
| System Administration · criterion and policy | Existing criterion/version metadata, historical semester and activation support. Fixed semester value and exactly one applicable activity link still need the approved integration. | Tests inject approved policy responses in test/disposable data. Real verification and score mutation require the policy adapter and an approved mapping. There is no normal-environment deferred scoring or implicit zero. |
| System Administration · faculty | Existing academic data supplies current faculty where authoritative. Historical membership and explicit Student Affairs faculty assignment require owner-provided evidence. | Test against fixtures. Real confirmation checks the current active Manager assignment, trusted current faculty for the current term and verified selected-semester faculty for prior terms. Unverifiable historical entries fail closed. No Function 7 faculty-management subsystem. |
| Requests · Appeals and Recognition | Existing award and adjustment schema. UC-25, BR-REQ-01/02 and the database later-semester rule still cover internal recognition. The confirmed integration requires internal Appeal + Activity ID + designated semester, and external Recognition only. | Develop compliant fixtures including concurrent participation/Appeal writers. Production needs Requests owner alignment of the contract and producer, approved adjustment semantics on requalification, and shared DB uniqueness. An internal missing-score Appeal without a compliant Participation-backed award source remains blocked pending Requests owner confirmation. No resolver or UI redesign. |
| UC-17 · notifications | In-app and pending email persistence exists. Scheduling and delivery integration remain. | Adapter, clock, local worker tests and tests with captured mail stop at an isolated environment. Production readiness requires a runner, current responsible-recipient mapping and a provider or shared delivery adapter. |
| UC-08 · localization | Shared state/layout exist, current document language is English, no shared bilingual selector/catalog found. | Build bilingual feature resources and fixtures. Release requires coordinated shared language preference, default, selection and fallback. |
| API and DB owners | 1.8.1 includes B1 attendance routes. Numbered migration 012 adds attendee lists. Full migration-order/grant parity remains open. | Coordinate new migration IDs, grants, legacy verification holds and cutover. Validate fresh/populated PostgreSQL and applicable Supabase migration equivalents in isolation. |

## Requirements and shared readers

Phase A records the user's explicit authorization for narrow edits to three normally read-only requirements artifacts. Coordinate the legacy row/status and threshold override discrepancy in the DB business requirements with its owners. Report and AI owners must confirm result/source predicates. UC-23 uses the latest official outcome and attendance snapshot with documented legacy fallback. UC-24 preserves official activity credit until successful reconfirmation. UC-22 needs regression checks for its existing preview, multipart metadata and permission boundaries only.

## Incremental delivery

| Phase | Acceptance checkpoint |
| --- | --- |
| A | Source assessment, revised requirements and design, generated task coverage, canonical 1.8.0 marked planned and read-only Spec Kit consistency analysis. User review before application edits. |
| B | Scoped oldest-first queue, three routes, explicit saved-list revision/evidence, authorized manual and CSV/XLSX operations, scoped attendance history and disposable PostgreSQL. Coordinate legacy writer cutover and leave official outcomes intact. |
| C | Complete evidence gate, read-only eligibility diff, version publication, locked award reconciliation and narrow student/report/AI reader integration. A test-only approved policy/Appeal fixture proves behavior in isolation. Production confirmation requires authoritative owner interfaces. |
| D | Version popup, history, latest-version PDF, notification rules and scheduler integration, bilingual UI and contract-equivalent MSW, including XLSX. |
| E | Run the revised real browser/API/PostgreSQL acceptance matrix, migration compatibility, cross-functional regressions and owner contract checks. Record actual outcomes and blockers before considering UC-21 accepted. |

Phase B may proceed after Phase A review using supported roster data while scoring and Requests remain open. Use numbered additive migrations after checking current IDs with the DB owner. Apply to clean and populated disposable PostgreSQL, directly replay migration SQL, verify legacy references and snapshots, and test intended runtime grants and Supabase parity offline. Shared rollout requires owner evidence and separate authorization.

## Traceability and testing

| Requirements | Technical coverage | Test layers and release evidence |
| --- | --- | --- |
| FR-001, FR-002, FR-003 · SC-001, SC-005 | Session association, authorized roster, preview/revalidation and cancellation dependency | Unit evidence and file rows, contract validation outcomes, PostgreSQL stale roster and unsuccessful batch, real manual and import flows |
| FR-004, FR-005, FR-006 · SC-002, SC-004 | All-session gate, full proposal, atomic official version and initial deadline | Clock and notices, valid empty results, missing policy, scoped history and paired PostgreSQL award writers |
| FR-007, FR-008 · SC-001/002/005 | Pending Reconfirmation, atomic credit reconciliation, latest-version PDF and audit | Stale/rollback paths, deletion preserving official projection, requalification, independent credit, changed evidence with unchanged eligibility, PDF from immutable evidence |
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
