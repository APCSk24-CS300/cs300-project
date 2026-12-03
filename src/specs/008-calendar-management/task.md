# Tasks: Calendar Management

**Input**: [spec.md](spec.md), [plan.md](plan.md), and UC-15/UC-16 in `docs/requirements/use-case-specifications.md`

**Prerequisites**: Review the specification and plan; resolve the listed data, API, and empty-export decisions before implementation.

**Organization**: Tasks are ordered by dependency and user story. This is a planning checklist; no task is marked complete.

## Phase 1: Foundation and contract verification

**Purpose**: Verify existing data/API capabilities and close decisions that affect both user stories.

- [ ] T001 Inspect the active database schema/migrations and `GET /registrations/me` response for selected sessions, current statuses, activity schedules, and flexible participation windows; record gaps without changing registration behavior.
- [ ] T002 Inspect `GET /activities/me/followed` and UC-15/16 to establish which followed activities are eligible for calendar display and export; record any unresolved product decision.
- [ ] T003 Resolve UC-16 A2 empty-export behavior and the `.ics` time-zone representation consistent with NFR-LOC-04; record the decisions before implementation.
- [ ] T004 Define authenticated calendar-read and `.ics`-export operations, paths, response/error schemas, download behavior, and student ownership in `docs/api/openapi.yaml` before application code. Reuse existing registration/follow operations where their contracts fully satisfy the use cases.
- [ ] T005 Inspect existing shared date/time formatting, conflict detection, and available iCalendar generation utilities; prefer existing code/platform APIs and justify any proposed dependency in `plan.md`.

## Phase 2: User Story 1 - View my activity calendar (Priority: P1)

**Goal**: A student views only their own eligible, current schedule records, including status and conflict information.

**Independent Test**: With fixtures for confirmed, waitlisted, followed, cancelled, overlapping, multi-session, and empty records, verify student-only ownership, correct current event details, visible overlap flags, and no changes to registrations.

### Tests

- [ ] T006 [P] [US1] Add server tests for calendar read authorization, current-student ownership, eligible status/filtering, selected-session/window mapping, and exclusion of cancelled or unavailable entries.
- [ ] T007 [P] [US1] Add client tests for loading, empty, success, error/retry, period/view changes, status labels, conflict flags, and multi-date sessions.

### Implementation

- [ ] T008 [US1] Implement the server-side calendar read model and route/controller/repository integration using only authenticated student identity and current authorized source records.
- [ ] T009 [US1] Add calendar DTO/domain types and an explicit mapper for current schedule records and statuses under `src/client/src/features/calendar/`.
- [ ] T010 [US1] Implement the calendar service, hook, and accessible My Calendar page using the shared API client, shared UI states, and approved Vietnam-time formatting.
- [ ] T011 [US1] Add deterministic mock/calendar fixtures aligned with the OpenAPI contract and verify mock and real service behavior match.

## Phase 3: User Story 2 - Export my activity calendar (Priority: P2)

**Goal**: A student downloads a current, valid `.ics` representation of eligible personal calendar entries.

**Independent Test**: Export fixtures with multiple sessions, changed/cancelled records, and no exportable records; validate event separation, current timestamps/details, time-zone representation, empty behavior, failure handling, and no data mutation.

### Tests

- [ ] T012 [P] [US2] Add server tests for `.ics` content type/attachment response, valid calendar structure, distinct events, location/access information, applicable timezone, current-data selection, empty behavior, and no partial file on generation failure.
- [ ] T013 [P] [US2] Add client tests for export action, browser download success, cancellation, blocked-download guidance, and retryable export failure.

### Implementation

- [ ] T014 [US2] Implement server-side export generation from current authorized eligible records; preserve separate sessions and do not mutate registration or calendar records.
- [ ] T015 [US2] Integrate the export operation with the calendar page and handle download, cancellation, empty result, and failure states without bypassing the shared API client.

## Phase 4: Cross-cutting verification

- [ ] T016 Verify all UC-15/16 acceptance scenarios and API response/download contracts; confirm that no manager/admin calendar or external calendar integration was added.
- [ ] T017 Run relevant client and server tests, client lint/build, and contract checks; record actual results and resolve feature-introduced regressions.

## Dependencies

- T001-T005 are prerequisites for implementation and must resolve any scope-affecting contract decisions first.
- T006-T011 depend on T001, T002, and T004.
- T012-T015 depend on T003-T005 and the calendar read model from US1.
- T016-T017 depend on both user stories' implementation and tests.

## Completion

Calendar Management is complete when the reviewed UC-15 and UC-16 scenarios pass, the authenticated student can view only their own current calendar data, export produces a valid current `.ics` file, all relevant states are covered, and the feature changes no external calendar or registration state.
