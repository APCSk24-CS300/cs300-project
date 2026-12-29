# Implementation Plan: Participation and Training Scores

**Branch**: `feat/functional-group-7` | **Date**: 2026-12-05 | **Spec**: [Function 7](spec.md)

**Input**: Clarified UC-21–UC-24, FR-001–FR-022 and SC-001–SC-007. Spec Kit resolves this feature at `src/specs/001-participation-training-scores/`. Its setup output uses the feature directory slug in the BRANCH field. Git reports the branch above.

## Summary

Preserve the completed independent E2/M4 attendance, official versions, deadline, PDF and UC-23 readers. Resolution V2 adds a shared historical policy foundation, one evidence lifecycle for UC-22 and Additional Awards, and an owned category/section/rule score view. The new wire operations are planned in OpenAPI 1.11.0.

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
| II. OpenAPI first and traceability | Pass | Canonical 1.11.0 adds planned policy scoring while preserving published attendance and legacy score contracts. Regenerated types accompany the canonical change. |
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

Resolution V2 and the M5 source handoff establish the design in [research](research.md) and [data model](data-model.md). Reuse immutable policy tables with versioned interpretation, controlled authoritative provider contracts and additive sidecars.

## Phase 1 · Backend design

### Score calculation and policy

Use one pure evaluator over the historical policy/interpretation and normalized, authorized inputs. UC-22 and Additional Awards use it for entry and preview validation. UC-21 reuses it for approved base entry. UC-24 uses its semester evaluation over one owned consistent snapshot. Resolve approval, authority, dates, provenance and effective revisions in adapters. Reuse proven equivalent helpers where compatible.

1. Validate applicability, source/semester consistency, provenance, effective state and possible cross-source duplicates before filtering. Resolve compatible adjustment lineage once. The reader does not add mapping, linked evidence or history to effective contributions.
2. Resolve allowed fixed, discrete and reviewed values, conditions and signed deductions. Apply explicit prerequisites and exclusivity. P02 separates 1.3.1 participation and prize groups; prize levels stay exclusive. P03 separates 3.4 participation, qualifying leader award and distinction. Sections 1.3.2/3.1 retain replacement semantics. P04 preserves documented occurrence limits and logical assessments, including 4.6. An unresolved case such as a 4.2/4.3 overlap or ordering unequal effective amounts under an occurrence limit yields targeted review.
3. Per rule, apply occurrence and point limits to eligible effects. Three eligible +5 seminars yield at most 10. P05 allows responsible Managers to enter bounded values, with 2.4 capped at 10 across its semester inputs. P06 requires integers on new entries and exact arithmetic for retained history. A legacy fractional value needing interpretation is withheld for review.
4. Sum each category's signed effects and clamp at 0 and maxima 20,25,20,25,10,20. P08 mandatory orientation non-completion forces Category 2 to zero without rewriting source credit. Completed has no override. Unknown mandatory status means incomplete. A/B topics confer no numeric effects. P01 caps the sum of all six categories at 100. Raw subtotals 28,23,18,30,8,15 yield 20,23,18,25,8,15 and 100 overall.
5. Compute classification separately from the numeric score: 90–100 Excellent, 80–89 Good, 65–79 Fairly good, 50–64 Average, 35–49 Weak, 0–34 Poor. P07 reprimand ceiling is Fairly good, warning ceiling Average and disability floor Fairly good. An incompatible ceiling and floor requires review. Applicable suspension or expulsion gives Not assessed. Missing classification-only facts leave classification incomplete independently of a resolved score. Missing scoring facts such as mandatory orientation leave the total incomplete. Return privacy-safe reasons.

Return current accumulating results, including pre-limit and effective amounts, reasons and assessment state. No records, explicit zero, incomplete, unavailable, integrity exception, Requires Review and Not assessed have distinct meanings. Only a complete compatible calculation carries an authoritative total. Classification conflicts with an otherwise resolved numeric score withhold the label only. Optional nonapplicable inputs require no evidence.

### Transactions and contention

Reuse the established parser, review, conditional request, scoped replay and audit patterns. Share lifecycle semantics between UC-22 and Additional Awards. Keep change inputs on a locked snapshot with live scope, policy, expected revisions and atomic state/history/audit/receipt. Preserve the existing Activity and base claim lock order. See the [data model](data-model.md#evidence-lifecycle-and-current-state) for local keys and external lock boundaries.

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
| UC-22 evidence review | Authorized Student Affairs Manager, assigned faculty. | Preserve existing scoped choice, preview, empty, error and confirmation feedback. |
| UC-23 participation history | Student with `participation.read_own`. | Preserve list and owned-detail loading, empty and retry states. Authorized readers use the latest official outcome and confirmed attendance once available. |
| UC-24 training scores | Student with `score.read_own`. | Preserve semester/category loading, zero, missing-configuration and retry states. Pending attendance does not change credit. |

Use Vietnamese default, English through the UC-08 preference integration and existing feature resources as fallback, Vietnam time and accessible keyboard/focus behavior. Localize stable status, blocker, row disposition, confirmation, PDF and notice text. Maintain one locale flow and use contract-equivalent MSW in both languages.

## Cross-feature release gates

Activity Management must supply a single accountable owner for the review and reminder recipient. The existing schema allows multiple ActivityManage links and the database requirements describe multiple assigned Managers. Keep those existing authorized access paths. Do not infer owner from creator or assignment order when the authoritative owner is unavailable.

| Owner | Current state and boundary | What can proceed and final gate |
| --- | --- | --- |
| Activity Management and Registration | Transactional completion audit and actual ActivitySchedule/RegistrationSession exist. Exact locked transition time, legacy provenance and the responsible Manager, plus completeness of required links and cancellation cutoff, need owner alignment. | Allow supported attendance and show unknown completion without substituting timing. Cover lock-delayed transition and legacy timing cases before acceptance. |
| Policy and Activity Management | Approve historical policy bindings, interpretation and base rule modes. Reuse compatible legacy adapters. | Controlled work can proceed. Real writes require applicable policy, authorized evidence persistence and approved mappings. |
| System Administration · faculty | Existing academic data supplies current faculty where authoritative. Historical membership and explicit Student Affairs faculty assignment require owner-provided evidence. | Test against fixtures. Real confirmation checks the current active Manager assignment, trusted current faculty for the current term and verified selected-semester faculty for prior terms. Unverifiable historical entries fail closed. No Function 7 faculty-management subsystem. |
| Function 10 · Appeal and Recognition | Owns approvals and remedies. Function 7 consumes only approved source, semester, identity and effective adjustment facts under Q10/Q12/Q13. | Test approved fixtures. Activation needs owner review of CHK028, compatible duplicate protections and paired concurrency. |
| UC-17 · notifications | In-app and pending email persistence exists. Scheduling and delivery integration remain. | Adapter, clock, local worker tests and tests with captured mail stop at an isolated environment. Production readiness requires a runner, current responsible-recipient mapping and a provider or shared delivery adapter. |
| UC-08 · localization | Shared state/layout exist, current document language is English, no shared bilingual selector/catalog found. | Build bilingual feature resources and fixtures. Release requires coordinated shared language preference, default, selection and fallback. |
| API and DB owners | 1.11.0 adds planned policy scoring routes. Numbered migration 012 adds attendee lists. Full migration-order/grant parity remains open. | Coordinate new migration IDs, grants, legacy verification holds and cutover. Validate fresh/populated PostgreSQL and applicable Supabase migration equivalents in isolation. |

## Requirements and shared readers

Phase A records the user's explicit authorization for narrow edits to three normally read-only requirements artifacts. Coordinate the legacy row/status and threshold override discrepancy in the DB business requirements with its owners. Report and AI owners must confirm result/source predicates. UC-23 uses the latest official outcome and attendance snapshot with documented legacy fallback. UC-24 preserves official activity credit until successful reconfirmation. UC-22 needs revised occurrence, assessment, lifecycle and scope acceptance, including multipart and permission regressions.

## Incremental delivery

| Increment | Implementation and focused acceptance |
| --- | --- |
| F1 | Policy-only numbered schema parity, immutable historical binding reader, versioned metadata interpretation, shared evaluator and controlled providers. Test P01–P08, historical delay, invalid/unavailable policy, schema and seed parity, and prospective activation. |
| F2 | Reusable evidence lifecycle and UC-22 backend/frontend, faculty consumer, manual and CSV/XLSX review and atomic correction/revocation. Test scope revocation, identity/retry, rollback and bilingual flow. |
| G | UC-24 owned snapshot and bilingual summary/drill-down. Start evaluator-based fixture work with F1's contract. Real evidence reads need F2's schema/read slice only. Add base-mapping reads as H exposes them and keep unsupported authoritative totals unavailable. |
| H | UC-21 approved base binding and mapping, atomic scoring adapter and separate Additional Awards. Uses F1 and the F2 lifecycle slice. Test participation-only versus missing base configuration, replacement/fallback, supplementary/independent eligibility and unchanged E2 behavior. |
| I | Integrate verified owner contracts, managed-target reader-first rollout and final authorized acceptance. |

## Traceability and testing

The [task graph](tasks.md#dependencies-and-execution-order) gives the dependencies and acceptance scope. Preserve the M4/M5 evidence. Revised scoring acceptance remains open until it runs against the revised cases.

## Source references

- [Clarified specification](spec.md), [requirements checklist](checklists/requirements.md), [Function 7 requirements](../../../docs/requirements/function_7.md), [Use-Case Specifications](../../../docs/requirements/use-case-specifications.md), [Vision/NFRs](../../../docs/requirements/vision-document.md), [Business Rules](../../../docs/analysis-and-design/business-rules.md)
- [Codebase assessment](../../../docs/analysis-and-design/function-7-codebase-assessment.md), [database business requirements](../../../docs/analysis-and-design/db/business-requirements.md), [architecture stack](../../../docs/analysis-and-design/architecture/tech-stack.md), [OpenAPI](../../../docs/api/openapi.yaml), [OpenAPI changelog](../../../docs/api/openapi-changes.md)
- [Constitution](../../../.specify/memory/constitution.md), [Spec Kit convention](../../../docs/guides/spec-kit-convention.md), [project Spec Kit workflow](../../../docs/guides/vercel-spec-kit.md)
