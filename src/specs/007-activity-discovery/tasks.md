---

description: "Dependency-ordered implementation tasks for Activity Discovery"
---

# Tasks: Activity Discovery

**Input**: `specs/007-activity-discovery/{spec.md,plan.md,research.md,data-model.md,contracts/activity-discovery-api.md,quickstart.md}`

**Tests**: Included because the feature request explicitly requires an integration test and the project constitution requires automated business-rule coverage.

**Organization**: US1 is catalog search (UC-04); US2 is shared activity detail (UC-04); US3 is Follow/Unfollow (UC-05). Existing Discovery files are partial and must be reconciled, not assumed complete.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can proceed in parallel with other tasks whose files and prerequisites do not overlap.
- **[USn]**: User story in `spec.md`.
- Paths are relative to the working `src/` directory; `../docs/` is the repository's design documentation.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish one integration baseline without replacing Khoi's registration behavior.

- [X] T001 Reconcile `origin/feat/activity-registration` into the feature integration branch, preserving its `server/src/routes/RegistrationRoute.ts`, `client/src/features/registrations/components/RegisterPanel.tsx`, registration mutations, and the current Discovery work in `server/src/app.ts` and `client/src/app/(protected)/student/activities/page.tsx`.
- [X] T002 Resolve add/add page and navigation conflicts so there is one `client/src/app/(protected)/student/activities/page.tsx`, one `client/src/app/(protected)/student/activities/[activityId]/page.tsx`, and one Activities item in `client/src/libs/navigation.ts`; retain the registration panel on detail.
- [X] T003 [P] Reconcile mock handler registration so only one GET activity detail handler is active in `client/src/mocks/handlers/index.ts`, with existing Registration handlers still covering `/activities/open` and POST registration.
- [X] T004 [P] Update `specs/007-activity-discovery/contracts/activity-discovery-api.md` and `../docs/api/openapi.yaml` to describe one shared detail response, the full catalog, Follow/Unfollow, manager read access, validation errors, and unchanged registration operations.

**Checkpoint**: Branch contents coexist; no duplicate activity page, detail GET, or detail mock remains.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Add the structured fields, permission, and shared interfaces that all stories need.

- [X] T005 Add an idempotent `db/activity_discovery_schema.sql` migration for Activity `topic` (`A`, `B`, `neither`) and nullable eligibility year bounds, ActivitySchedule `format` (`online`, `offline`, `hybrid`), campus, room, and online access URL, with valid format/access combinations and neutral defaults for existing rows; preserve existing `db/schema.sql` and Activity Registration columns.
- [X] T006 Add `activity.discovery.read` to `Permission` and grant it to Student and Activity Manager in `db/activity_discovery_schema.sql`; update `db/docker-init/00-myhcmus.sh` so first-start initialization applies Registration then Discovery migrations after the base seed without re-running destructive schema creation.
- [X] T007 [P] Define the catalog, combined detail, announcement, score, filter, and follow types in `server/src/types/ActivityDiscovery.ts` and `client/src/features/activity-discovery/types.ts`, including nullable score/access fields and manager `isFollowed: null`.
- [X] T008 Add filter parsing/validation for `facultyId`, `date` (`YYYY-MM-DD`), `location`, `topic` (`A`, `B`, `neither`), `scoreCriterionId`, and `registrationStatus` (`upcoming`, `open`, `full`, `closed`) in `server/src/helper/validateActivityDiscoveryQuery.ts`; invalid values must identify their field and leave valid filters usable.
- [X] T009 Separate student/manager read authorization from student-only follow and registration writes in `server/src/routes/ActivityDiscoveryRoute.ts` and the shared detail route in `server/src/routes/RegistrationRoute.ts`; retain server-side guards for every operation.
- [X] T010 Create `server/src/services/ActivityDiscoveryService.ts` for visibility, follow eligibility, status/filter semantics, and UC-17 follower-recipient selection, keeping these rules out of `server/src/controllers/ActivityDiscoveryController.ts` and UI components.

**Checkpoint**: Existing data remains readable, both roles can reach authorized read paths, and new field validation is defined. No story is complete yet.

---

## Phase 3: User Story 1 — Find activities (Priority: P1) 🎯 MVP

**Goal**: Student and Activity Manager can find visible activities through all UC-04 filters and accent-insensitive search.

**Independent Test**: Using seeded visible/hidden records, both actors find a Vietnamese-titled activity without typing diacritics, combine all seven filters, see capacity/deadline/score, clear filters, and receive field-specific feedback for bad values.

### Tests for User Story 1

- [X] T011 [P] [US1] Add HTTP contract/integration cases for both read roles, hidden/cancelled exclusion, all filters combined, invalid dates/enums, and no results in `server/tests/integration/activityDiscovery.test.ts`.
- [X] T012 [P] [US1] Add PostgreSQL fixture cases for faculty restrictions, session dates/location, topic, score criterion, registration state, and Vietnamese titles in `server/tests/integration/activityDiscoveryPersistence.test.ts`.

### Implementation for User Story 1

- [X] T013 [US1] Extend `server/src/repositories/ActivityDiscoveryRepository.ts` with bound catalog queries for `facultyId`, date, location, topic, score criterion, registration status, and accent-insensitive `q`; preserve original UTF-8 text for display and avoid per-row detail queries.
- [X] T014 [US1] Wire `GET /api/v1/activities` through `server/src/controllers/ActivityDiscoveryController.ts` and `server/src/routes/ActivityDiscoveryRoute.ts`, returning visible card data, active filters, and field-specific 400 errors without changing Registration's `/activities/open`.
- [X] T015 [P] [US1] Extend catalog fixtures and the one catalog mock in `client/src/mocks/handlers/activity-discovery.ts` for all filter dimensions, both read roles, Vietnamese diacritics, empty/error states, and score/capacity/deadline cards.
- [X] T016 [US1] Refactor `client/src/features/activity-discovery/ActivityDiscoveryView.tsx` and `client/src/features/activity-discovery/service.ts` to use the existing Activity Registration card layout, shared form controls, active-filter/reset UI, Vietnam time formatting, and API validation feedback while retaining valid selections.
- [X] T017 [US1] Connect the catalog to both `client/src/app/(protected)/student/activities/page.tsx` and `client/src/app/(protected)/manager/activities/page.tsx`, with role-appropriate navigation in `client/src/libs/navigation.ts`.
- [X] T018 [US1] Add client interaction coverage for combined filters, reset, no results, bad date feedback, and manager read access in `client/src/features/activity-discovery/ActivityDiscoveryView.test.tsx`; run the US1 HTTP, database, and client checks.

**Checkpoint**: US1 is usable and independently testable without Follow or new detail metadata.

---

## Phase 4: User Story 2 — Review activity details (Priority: P1)

**Goal**: Both read roles see complete UC-04 detail; Student keeps the existing Register panel.

**Independent Test**: Open a visible activity directly and verify semester, all sessions, physical/online access, faculty/year eligibility, capacity/deadlines/waitlist/status, score, announcements, and an operational Register panel; hidden/cancelled IDs are unavailable.

### Tests for User Story 2

- [X] T019 [P] [US2] Add shared-detail HTTP/database cases for score absent/present, multiple sessions, year/faculty eligibility, online/offline/hybrid access, ordered published announcements, manager reads, and hidden/cancelled IDs in `server/tests/integration/activityDiscovery.test.ts` and `server/tests/integration/activityDiscoveryPersistence.test.ts`.
- [X] T020 [P] [US2] Add a regression test proving Register panel/session/waitlist behavior survives the shared detail extension in `client/src/features/registrations/components/registration-flows.test.tsx`.

### Implementation for User Story 2

- [X] T021 [US2] Read semester, topic, eligibility years, score, all sessions, access details, and announcements for a single activity in `server/src/repositories/ActivityDiscoveryRepository.ts`; empty score/announcement sets must remain explicit and not imply zero points.
- [X] T022 [US2] Compose Discovery metadata with Registration's authoritative detail fields in `server/src/controllers/RegistrationController.ts` and `server/src/routes/RegistrationRoute.ts`, retaining one GET `/activities/{activityId}` in `server/src/app.ts` and removing the competing detail handler from `server/src/routes/ActivityDiscoveryRoute.ts`.
- [X] T023 [US2] Extend the shared DTO/mapping in `client/src/features/registrations/types/registration.dto.ts` and `client/src/features/registrations/mappers/registration.mapper.ts` for semester, topic, eligibility years, score, announcements, and access fields without changing registration result semantics.
- [X] T024 [US2] Extend `client/src/features/registrations/components/ActivityRegistrationView.tsx` and `client/src/app/(protected)/student/activities/[activityId]/page.tsx` with Discovery facts and announcements alongside the existing `RegisterPanel`; provide a manager read view in `client/src/app/(protected)/manager/activities/[activityId]/page.tsx` without registration controls.
- [X] T025 [US2] Reconcile one detail mock in `client/src/mocks/handlers/registrations.ts` or `client/src/mocks/handlers/activity-discovery.ts`, and run the US2 detail plus Registration regression checks.

**Checkpoint**: US2 works from a direct detail URL and preserves Khoi's registration flow.

---

## Phase 5: User Story 3 — Follow an activity (Priority: P2)

**Goal**: A Student can save an accessible, not-closed activity without registering; relevant later updates address current followers through UC-17.

**Independent Test**: Follow twice, reload catalog/detail, verify one persisted row and no seat/registration change; unfollow; reject manager/expired-session/closed/hidden attempts; trigger a relevant update and verify only current followers are selected.

### Tests for User Story 3

- [X] T026 [P] [US3] Add follow HTTP and PostgreSQL integration cases for unique `(user_id, activity_id)`, idempotent POST/DELETE, student-only access, closed/hidden rejection, session expiry, and unchanged Registration/capacity rows in `server/tests/integration/activityDiscovery.test.ts` and `server/tests/integration/activityDiscoveryPersistence.test.ts`.
- [X] T027 [P] [US3] Add a UC-17 recipient-selection integration case for followed/unfollowed students and one unique UC-17 notification recipient per relevant event in `server/tests/integration/activityFollowerNotifications.test.ts`.

### Implementation for User Story 3

- [X] T028 [US3] Implement atomic Follow/Unfollow against `ActivityFollow` in `server/src/repositories/ActivityDiscoveryRepository.ts`, enforcing unique `(user_id, activity_id)` and allowing removal of an existing follow after closure.
- [X] T029 [US3] Enforce accessible published activity and unclosed registration window for new follows in `server/src/services/ActivityDiscoveryService.ts`; ensure no `Registration` write or capacity reservation occurs.
- [X] T030 [US3] Wire student-only `GET /activities/me/followed`, `POST /activities/{activityId}/follow`, and `DELETE /activities/{activityId}/follow` through `server/src/controllers/ActivityDiscoveryController.ts` and `server/src/routes/ActivityDiscoveryRoute.ts`, preserving prior state on failed writes.
- [X] T031 [US3] Expose active follower IDs to the owning UC-17 event flow in `server/src/repositories/ActivityDiscoveryRepository.ts` and document the handoff in `specs/007-activity-discovery/contracts/activity-discovery-api.md`; do not duplicate notification delivery or inbox logic.
- [X] T032 [US3] Add Follow/Following controls to `client/src/features/activity-discovery/ActivityDiscoveryView.tsx` and the shared `client/src/features/registrations/components/ActivityRegistrationView.tsx`, with saved state after reload and clear failure/session-expiry feedback.
- [X] T033 [US3] Extend follow mocks and client interaction coverage in `client/src/mocks/handlers/activity-discovery.ts` and `client/src/features/activity-discovery/ActivityDiscoveryView.test.tsx`; run US3 tests with a real PostgreSQL fixture.

**Checkpoint**: US3 is independently testable through direct detail/API access and does not require a registration.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Verify the combined feature and preserve neighboring functionality.

- [X] T034 [P] Align `specs/007-activity-discovery/quickstart.md` and `../docs/api/openapi-changes.md` with final migration, shared detail shape, permission grants, and UC-17 handoff.
- [X] T035 Check keyboard access, assistive labels, narrow layout, consistent Activity Registration styling, and Vietnam `dd/MM/yyyy`/24-hour time in `client/src/features/activity-discovery/ActivityDiscoveryView.tsx` and `client/src/features/registrations/components/ActivityRegistrationView.tsx`.
- [X] T036 Run `server/tests/integration/activityDiscovery.test.ts`, `server/tests/integration/activityDiscoveryPersistence.test.ts`, `server/tests/integration/registration.test.ts`, relevant client Vitest checks, and the six scenarios in `specs/007-activity-discovery/quickstart.md`; record results and any environment limits in `specs/007-activity-discovery/verification.md`.

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2**: Registration branch reconciliation comes first so route and page ownership is known. Additive migration/permission and shared types/validation then unblock all stories.
- **US1** begins after Phase 2. It is the MVP and can be validated alone through the catalog.
- **US2** begins after Phase 2; direct detail URL makes it independently testable. Its shared handler and page composition must finish before the combined app is considered integrated.
- **US3** backend and persistence can begin after Phase 2; its detail control depends on US2's shared page, and UC-17 event handoff depends on follower membership being implemented.
- **Polish** depends on all three stories and the Registration regression gate.

### Parallel opportunities

- In Phase 1, T003 mock reconciliation and T004 contract documentation may run in parallel after branch contents are available.
- In Phase 2, T007 types may run alongside T005–T006 migration, but T008–T010 consume their results.
- In US1, T011 HTTP tests and T012 database fixtures may run in parallel; T015 mocks may run while T013 repository work proceeds.
- In US2, T019 detail tests and T020 Register panel regression test may run in parallel before implementation.
- In US3, T026 Follow tests and T027 notification-recipient tests may run in parallel before implementation.

### Parallel example: US1

```text
T011: Add HTTP catalog/authorization/filter cases in server/tests/integration/activityDiscovery.test.ts
T012: Add PostgreSQL catalog fixtures in server/tests/integration/activityDiscoveryPersistence.test.ts
T015: Extend client/src/mocks/handlers/activity-discovery.ts after contract shape is fixed
```

### Parallel example: US2

```text
T019: Add detail API/database cases in server/tests/integration/activityDiscovery.test.ts
T020: Add Register panel regression case in client/src/features/registrations/components/registration-flows.test.tsx
```

### Parallel example: US3

```text
T026: Add Follow persistence/API cases in server/tests/integration/activityDiscoveryPersistence.test.ts
T027: Add UC-17 follower-recipient case in server/tests/integration/activityFollowerNotifications.test.ts
```

## Implementation Strategy

1. Deliver Setup and Foundation, then US1 catalog as the smallest independently useful UC-04 slice.
2. Add US2 detail as a direct-link slice while keeping Registration's panel and mutations authoritative.
3. Add US3 Follow as a separate student action; integrate follower membership with UC-17 without taking over delivery.
4. Run the combined quickstart and regression gates before calling the functional group complete.

## Notes

- Existing Discovery code is partial and intentionally remains unchecked until it meets the corrected UC-04/UC-05 acceptance criteria.
- `[P]` is reserved for work in separate files with no incomplete dependency.
- Do not duplicate Khoi's `/activities/open`, detail handler, Register panel, registration mutations, My Registrations, or manager registration tools.

## Phase 7: Convergence

- [X] T037 Add `ActivityDiscoveryService.publishFollowerUpdate` as the UC-17 event-producer handoff for activity changes, announcements, and deadlines. It selects current followers, deduplicates recipients per event, and calls the injected UC-17 publisher; integration tests cover all event types and the empty-follower case. Notification persistence/delivery remain with UC-17 (FR-013, SC-007, plan: UC-17 handoff; partial).
