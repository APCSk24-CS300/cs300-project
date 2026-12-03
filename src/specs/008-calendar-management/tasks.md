# Tasks: Calendar Management

**Input**: Design documents from `src/specs/008-calendar-management/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/calendar-api.md, quickstart.md

**Organization**: Tasks are grouped by user story so UC-15 and UC-16 can be implemented and validated independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 or US2)
- Every task includes an exact file path

## Phase 1: Setup

**Purpose**: Establish the feature structure and confirm existing project conventions.

- [X] T001 Create the feature-first client directories `src/client/src/features/calendar/{components,services,types,mappers,mocks}` and confirm the route location for My Calendar in `src/client/src/app/`.
- [X] T002 [P] Review existing shared date/time, API client, loading/empty/error, badge, and download patterns in `src/client/src/libs/`, `src/client/src/features/registrations/`, and `src/client/src/components/`.
- [X] T003 [P] Review existing route-controller-service-repository layering and file-download response helpers in `src/server/src/{routes,controllers,services,repositories,helper}/`.
- [X] T004 [P] Confirm active selected-session coverage and owner scoping in `src/db/registration_schema.sql`, `src/db/schema.sql`, `src/server/src/repositories/RegistrationRepository.ts`, and `src/server/src/repositories/ActivityDiscoveryRepository.ts`.

---

## Phase 2: Foundational (Blocking)

**Purpose**: Resolve and contract the read/export API before application code.

**CRITICAL**: No user-story implementation starts until this phase is complete.

- [X] T005 Update `docs/api/openapi.yaml` and `docs/api/openapi-changes.md` first with `GET /calendar`, `GET /calendar/export`, CalendarEntry/CalendarView schemas, 401/403/503 responses, iCalendar download headers, and the 1.7.0 version bump based on `src/specs/008-calendar-management/contracts/calendar-api.md`.
- [X] T006 [P] Add calendar and export contract types to `src/server/src/types/Calendar.ts`, including `CalendarEntry.status`, `CalendarEntry.entryType`, `CalendarEntry.startsAt`, `CalendarEntry.endsAt`, and `CalendarEntry.conflict` from `data-model.md` as canonical fields.
- [X] T007 [P] Add calendar read/export contract types or generated integration types in `src/client/src/features/calendar/types.ts`; keep server and client DTO fields aligned with `docs/api/openapi.yaml`.
- [X] T008 [P] Implement a shared calendar read/export repository interface in `src/server/src/types/Calendar.ts` for owner-derived reads and latest current schedule assembly.
- [X] T009 [P] Add contract fixtures and helpers for JSON and iCalendar responses in `src/server/tests/helpers/` and `src/client/src/features/calendar/mocks/`.
- [X] T010 Regenerate client types against the versioned OpenAPI contract with `cd src/client && npm run gen:api`.
- [X] T011 [P] Add server unit fixtures for Confirmed, Waitlisted, Followed, Cancelled, unavailable, and multi-date calendar records in `src/server/tests/helpers/`.
- [X] T012 [P] Add client fixtures for loading, empty, success, error, period/view changes, and export states in `src/client/src/features/calendar/mocks/`.

**Checkpoint**: Contract, types, fixtures, and owner-derived read/export foundations are ready.

---

## Phase 3: User Story 1 - View Personal Activity Calendar (Priority: P1) MVP

**Goal**: An authenticated Student can view only authorized current registration and followed schedules, with Confirmed conflict flags and complete states.

**Independent Test**: Sign in as a Student with Confirmed, Waitlisted, Followed, Cancelled, overlapping, multi-date, empty, and unavailable fixtures; verify owner scoping, distinct entries, status labels, Confirmed-only conflicts, and no registration mutation.

### Tests for User Story 1

- [X] T013 [P] [US1] Add server contract tests for `GET /calendar` in `src/server/tests/contract/calendar.test.ts`, covering 200, 401, 403, 503, and owner isolation.
- [X] T014 [P] [US1] Add server integration tests for eligibility/status filtering and pairwise conflict assembly in `src/server/tests/integration/calendar.test.ts`.
- [X] T015 [P] [US1] Add client component tests for loading, empty, success, error/retry, period/view, status labels, conflict flags, and multi-date ranges in `src/client/src/features/calendar/components/calendar.test.tsx`.
- [X] T016 [P] [US1] Add client service tests for mock/real mode parity and DTO mapping in `src/client/src/features/calendar/services/calendar.service.test.ts`.

### Implementation for User Story 1

- [X] T017 [P] [US1] Implement `data-model.md` `CalendarEntry.status`, `CalendarEntry.entryType`, `CalendarEntry.startsAt`, `CalendarEntry.endsAt`, `CalendarEntry.location`, `CalendarEntry.accessMode`, and `CalendarEntry.accessLink` mapping in `src/server/src/services/CalendarService.ts`.
- [X] T018 [P] [US1] Implement grouped selected-session and followed-schedule reads in `src/server/src/repositories/CalendarRepository.ts`, excluding Cancelled/unavailable records and deriving owner identity from the JWT subject.
- [X] T019 [US1] Implement `GET /calendar` route/controller wiring in `src/server/src/routes/CalendarRoute.ts` and `src/server/src/controllers/CalendarController.ts`, applying server-side Student authorization.
- [X] T020 [P] [US1] Implement pairwise Confirmed-only interval conflict detection and adjacent/non-overlap rules using `data-model.md` `ConflictPair` in `src/server/src/services/CalendarService.ts`.
- [X] T021 [P] [US1] Implement DTO-to-domain mappers for `CalendarEntry` and `CalendarEntry.conflict` in `src/client/src/features/calendar/mappers/calendar.mapper.ts`.
- [X] T022 [P] [US1] Implement the shared API/MSW calendar service in `src/client/src/features/calendar/services/calendar.service.ts` and `src/client/src/features/calendar/mocks/calendar.mock.ts`.
- [X] T023 [US1] Implement the loading, empty, error/retry, and success calendar view in `src/client/src/features/calendar/components/CalendarView.tsx`.
- [X] T024 [US1] Add accessible period/view controls and multi-date/Confirmed conflict presentation to `src/client/src/features/calendar/components/CalendarView.tsx`.
- [X] T025 [US1] Add My Calendar route and page integration in `src/client/src/app/(protected)/student/calendar/page.tsx` and register the feature navigation entry.

**Checkpoint**: User Story 1 is independently functional and testable.

---

## Phase 4: User Story 2 - Export Activity Calendar (Priority: P2)

**Goal**: An authenticated Student can download a valid, fresh `.ics` containing only eligible Confirmed sessions/windows, or a valid empty calendar.

**Independent Test**: Export fixtures with multiple sessions, stale/cancelled records, Waitlisted/followed records, no Confirmed entries, and generation failure; verify distinct VEVENTs, fresh data, UTC `DTSTART`/`DTEND` values preserving Vietnam-time instants, location/access details, valid empty calendar, and no partial file or source mutation.

### Tests for User Story 2

- [X] T026 [P] [US2] Add server contract tests for `GET /calendar/export` in `src/server/tests/contract/calendar-export.test.ts`, covering content type, attachment headers, no-store, 401/403/503, and JSON-vs-file behavior.
- [X] T027 [P] [US2] Add server export tests for separate VEVENTs, Confirmed-only eligibility, valid empty `.ics`, UTC `DTSTART`/`DTEND` timestamps preserving Vietnam-time instants, location/access details, and stale/cancelled exclusion in `src/server/tests/unit/CalendarExport.test.ts`.
- [X] T028 [P] [US2] Add client export tests for pending, downloaded, empty, cancellation, blocked download, and retry states in `src/client/src/features/calendar/components/calendar-export.test.tsx`.

### Implementation for User Story 2

- [X] T029 [P] [US2] Implement standards-valid iCalendar generation for `data-model.md` `ExportFile`, including BEGIN/END, UID, DTSTART/DTEND, SUMMARY, LOCATION, and zero-VEVENT empty output in `src/server/src/services/CalendarExportService.ts`.
- [X] T030 [P] [US2] Implement latest-Confirmed-only repository selection for export in `src/server/src/repositories/CalendarRepository.ts`, excluding Waitlisted, Followed, Cancelled, unavailable, and stale entries.
- [X] T031 [US2] Implement `GET /calendar/export` route/controller file response in `src/server/src/routes/CalendarRoute.ts` and `src/server/src/controllers/CalendarController.ts`, with no partial file on generation failure.
- [X] T032 [P] [US2] Implement export download handling and duplicate-request suppression in `src/client/src/features/calendar/services/calendar.service.ts` and `src/client/src/features/calendar/components/CalendarExportButton.tsx`.
- [X] T033 [US2] Integrate export feedback and blocked-download guidance into `src/client/src/features/calendar/components/CalendarView.tsx`.
- [X] T034 [US2] Add aligned MSW export bytes/headers and failure fixtures in `src/client/src/features/calendar/mocks/calendar.mock.ts`.

**Checkpoint**: User Stories 1 and 2 are independently functional and can be demonstrated separately.

---

## Phase 5: Polish and Cross-Cutting Verification

**Purpose**: Close contract, accessibility, state, and implementation quality gaps across both stories.

- [X] T035 [P] Update `src/specs/008-calendar-management/quickstart.md` with final endpoint, fixture, download, and ownership validation commands if implementation findings change the current guide.
- [X] T036 [P] Add no-mutation assertions for calendar read/export in `src/server/tests/integration/calendar.test.ts` and `src/server/tests/unit/CalendarExport.test.ts`.
- [X] T037 [P] Audit the Student-only My Calendar UI for keyboard, focus, status announcements, loading/empty/error accessibility, and shared component reuse in `src/client/src/features/calendar/`.
- [X] T038 [P] Verify mock and real service parity against `docs/api/openapi.yaml` in `src/client/src/features/calendar/services/calendar.service.test.ts`.
- [X] T039 Run `npm run gen:api`, `npm test`, `npm run lint`, and `npm run build` in `src/client/`.
- [X] T040 Run `npm test` and contract checks in `src/server/`.
- [X] T041 Run the UC-15/UC-16 scenarios and real-mode Docker smoke check; record results in `src/specs/008-calendar-management/quickstart.md`.
- [X] T042 Add a repeatable performance test for `GET /calendar` and `GET /calendar/export` using 1,000 eligible sessions and 10 concurrent requests; measure end-to-end latency through complete response-body receipt and assert p95 is at most 2 seconds in a production-like test environment in `src/server/tests/performance/calendar-performance.test.ts`.

---

## Dependencies & Execution Order

### Phase Dependencies

- Phase 1 Setup: no dependencies.
- Phase 2 Foundational: depends on Phase 1; blocks all user-story work.
- Phase 3 US1: depends on Phase 2.
- Phase 4 US2: depends on Phase 2 and may reuse US1 calendar assembly, but remains independently testable.
- Phase 5: depends on the desired user stories.

### User Story Dependencies

- **US1 (P1)**: Independent after the shared contract and calendar foundations.
- **US2 (P2)**: Independent of US1 UI implementation, but should integrate with the US1 CalendarView after the shared read model exists.

### Within Each Story

- Contract or integration tests before implementation.
- Repository and service/model work before route/controller and UI integration.
- Core view/export behavior before cross-story polish.

## Parallel Execution Examples

### User Story 1

- T013-T016 tests can run in parallel.
- T017, T018, T020-T022 may run in parallel in separate server/client files.
- T019, T023-T025 integrate the already-defined read model and UI service.

### User Story 2

- T026-T028 tests can run in parallel.
- T029-T30 and T32/T34 may run in parallel.
- T31 and T33 integrate server download behavior and client feedback.

## Implementation Strategy

### MVP First

1. Complete Phases 1-2.
2. Complete Phase 3 User Story 1.
3. Stop and validate UC-15 independently.
4. Demo or deliver the read-only calendar MVP.

### Incremental Delivery

1. Deliver the shared contract and foundation.
2. Add US1 calendar view.
3. Add US2 export.
4. Complete cross-cutting verification.

### Parallel Team Strategy

- Developer A: OpenAPI/server calendar foundation.
- Developer B: US1 client view and fixtures.
- Developer C: US2 export generation and download handling.

## Phase 6: Convergence

**Purpose**: Close the remaining contract, data-source, cancellation, ownership, download, and production-verification gaps found against the specification and constitution.

- [X] T043 [CRITICAL] Route calendar mock and real modes through the shared API client and complete OpenAPI-aligned MSW handlers for `GET /calendar` and `GET /calendar/export`, including documented 401/403/503 responses and file headers; cover parity in `src/client/src/features/calendar/services/calendar.service.ts`, `src/client/src/features/calendar/mocks/calendar.mock.ts`, `src/client/src/mocks/handlers/calendar.ts`, and their tests per Constitution VIII (contradicts).
- [X] T044 Implement and test confirmed participation-window sourcing and mapping for calendar read/export; if the active schema cannot represent those windows, document the gap and obtain approval for a schema/API change before implementing it in `src/server/src/repositories/CalendarRepository.ts`, `src/server/src/services/CalendarService.ts`, and calendar tests per US1/AC2, US2/AC1-2, and `data-model.md` `CalendarEntry.entryType` (partial).
- [X] T045 Add a user-visible export cancellation action and propagate `AbortSignal` through the button, service, shared API request, and mock delay; verify cancellation creates no file in `src/client/src/features/calendar/components/CalendarExportButton.tsx`, `src/client/src/features/calendar/services/calendar.service.ts`, `src/client/src/features/calendar/mocks/calendar.mock.ts`, and their tests per US2/AC6 (missing).
- [X] T046 Provide an accessible manual-download fallback when automatic browser download is silently blocked, retaining the file until the fallback is used or dismissed; cover the fallback in `src/client/src/features/calendar/components/CalendarExportButton.tsx` and `src/client/src/features/calendar/components/calendar-export.test.tsx` per US2/AC5 and FR-012 (partial).
- [X] T047 Add export contract tests proving the authenticated Student identity scopes export data and an attempted owner override cannot expose another student's entries in `src/server/tests/contract/calendar-export.test.ts` per SC-001 (partial).
- [X] T048 Extend the calendar performance benchmark to use an isolated PostgreSQL-backed dataset of 1,000 eligible sessions and 10 concurrent requests per endpoint, measuring through complete response-body receipt and asserting p95 ≤ 2 seconds in `src/server/tests/performance/calendar-performance.test.ts` per SC-007 and the plan performance goal (partial).
- [ ] T049 Run and record the real-mode Docker Compose `/health`, student authorization, calendar-read, and export smoke flow in `src/specs/008-calendar-management/quickstart.md` per Constitution's real-mode end-to-end requirement (partial).
- [X] T050 Verify RFC 5545 escaping and UTF-8 75-octet line folding, plus standards-valid parsing or equivalent complete fixtures, in `src/server/tests/unit/CalendarExport.test.ts` per SC-005 and the plan verification decision (partial).

## Phase 7: Convergence

**Purpose**: Resolve remaining migration governance, owner-override, performance, and real-mode verification gaps.

- [X] T051 [CRITICAL] Add migration `008_calendar_participation_windows.sql` to the numbered migration inventory and clarify its application order in `src/db/README.md` per Constitution VII (partial).
- [ ] T052 [CRITICAL] Record an issue to reconcile the approved `RegistrationParticipationWindow` schema with the read-only database design documents; do not edit `docs/analysis-and-design/` in place per Constitution I and VII (missing).
- [X] T053 [HIGH] Update OpenAPI first to document rejection of supplied owner identifiers, then reject `studentId`/`userId` overrides on calendar read and export; assert the documented denial and no cross-student disclosure in contract tests per SC-001 and FR-002 (partial).
- [ ] T054 [HIGH] Run the isolated PostgreSQL benchmark with 1,000 eligible sessions and 10 concurrent requests per endpoint, record both complete-body p95 results in `src/specs/008-calendar-management/quickstart.md`, and resolve any threshold failures per SC-007 and the plan performance goal (partial).
- [ ] T055 [HIGH] Run the real-mode Docker Compose smoke flow after database configuration is available; verify `/health`, Student authorization, calendar read and export with migration 008 applied, then record results in `src/specs/008-calendar-management/quickstart.md` per Constitution's real-mode end-to-end requirement and T049 (partial).
