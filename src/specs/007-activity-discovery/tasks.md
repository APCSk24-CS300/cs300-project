---
description: "Executable implementation checklist for Activity Discovery after deploy merge"
---

# Tasks: Activity Discovery

**Input**: Design documents from `specs/007-activity-discovery/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/activity-discovery-api.md`, `quickstart.md`

**Tests**: Required by the spec and constitution for schema conversion, public detail, registration privacy, cancellation and Follow behavior.

**Organization**: Tasks are grouped by user story after deployment and shared-schema prerequisites.

## Phase 1: Setup

**Purpose**: Preserve the deployed schema history and put activity migrations on the current branch.

- [X] T001 Confirm deploy merge commit `299af71` and retain the timestamped Supabase migration order in `specs/007-activity-discovery/plan.md` and `db/README.md`.
- [X] T002 [P] Add ordered Activity migrations and ActivityEligibleYear runtime grant migration under `supabase/migrations/` and push them to `origin/feat/functional-group-5` in commit `66d2144`.

## Phase 2: Foundational schema alignment

**Purpose**: Ensure fresh and migrated databases expose the same canonical fields and runtime access.

- [X] T003 [P] Add populated legacy-conversion and migration-rerun regression cases in `server/tests/integration/activityDiscoveryPersistence.test.ts`.
- [X] T004 Reconcile topic, eligibility, access, nullable capacity and minimum-attendance legacy fields with Group 11's canonical schema in `db/activity_discovery_schema.sql` and `supabase/migrations/20261202103200_activity_discovery_group11_alignment.sql`.
- [X] T005 Grant app_runtime access and RLS policy for ActivityEligibleYear after the deploy runtime migration in `supabase/migrations/20261202103300_activity_eligible_year_runtime_access.sql`.
- [X] T006 Align Docker initialization, Supabase history notes, and migration ordering in `db/docker-init/00-myhcmus.sh` and `db/README.md`.

**Checkpoint**: Hosted migration history and fresh initialization use canonical schema with runtime access; no duplicate Discovery columns remain.

## Phase 3: User Story 1 — Find activities (Priority: P1)

**Goal**: Students and Activity Managers can filter the visible catalog using canonical data, including unlimited capacity and lowercase topic values.

**Independent Test**: Use all UC-04 filters and diacritic-insensitive Vietnamese search; confirm canceled activities are not registrable and unlimited activities never show Full.

### Tests for User Story 1

- [X] T007 [P] [US1] Cover lowercase topics, nullable capacity, multi-semester filters and canceled exclusion in `server/tests/integration/activityDiscovery.test.ts`.
- [X] T008 [P] [US1] Cover nullable capacity display and topic filters in `client/src/features/activity-discovery/ActivityDiscoveryView.test.tsx`.

### Implementation for User Story 1

- [X] T009 [US1] Map canonical topic, nullable capacity, lifecycle status and semester fields in `server/src/types/ActivityDiscovery.ts` and `server/src/repositories/ActivityDiscoveryRepository.ts`.
- [X] T010 [US1] Render lower-case topic filters and Unlimited capacity in `client/src/features/activity-discovery/types.ts` and `client/src/features/activity-discovery/ActivityDiscoveryView.tsx`.

## Phase 4: User Story 2 — Review activity details (Priority: P1)

**Goal**: Anyone can review public activity details; students retain their registration panel; prior-publication cancellations remain readable without registration.

**Independent Test**: Open anonymous, student and manager detail for published, cancelled-after-publish, cancelled-draft, unknown and unpublished records; assert privacy, status and unavailable fallback.

### Tests for User Story 2

- [X] T011 [P] [US2] Cover anonymous detail privacy and audit-backed cancellation visibility in `server/tests/integration/activityDiscovery.test.ts` and `server/tests/integration/registration.test.ts`.
- [X] T012 [P] [US2] Cover public detail and unavailable states in `client/src/features/registrations/components/registration-flows.test.tsx`.

### Implementation for User Story 2

- [X] T013 [US2] Map discrete eligibility years, minimum attendance, canonical access mode/link, scoring semester and multiple semesters in `server/src/repositories/ActivityDiscoveryRepository.ts` and `server/src/controllers/RegistrationController.ts`.
- [X] T014 [US2] Read canonical ActivityEligibleYear and min_attended_sessions in `server/src/repositories/RegistrationRepository.ts`; allow detail for audit-proven canceled activities while registration stays closed in `server/src/services/RegistrationService.ts`.
- [X] T015 [US2] Align detail DTO/domain mapping for nullable location/capacity, activity status, semesters, scoring semester and canonical session access fields in `client/src/features/registrations/types/registration.dto.ts`, `client/src/features/registrations/types/registration.ts`, and `client/src/features/registrations/mappers/registration.mapper.ts`.
- [X] T016 [US2] Render shared activity details, read-only canceled status, public route and unavailable fallback in `client/src/features/registrations/components/ActivityRegistrationView.tsx` and `client/src/app/(public)/activities/[activityId]/page.tsx`.
- [X] T017 [US2] Align anonymous and canonical detail fixtures with the Activity Management response in `client/src/mocks/handlers/registrations.ts`.

## Phase 5: User Story 3 — Follow an activity (Priority: P2)

**Goal**: Students can Follow eligible activities and Unfollow existing follows after closure or cancellation.

**Independent Test**: Follow, reload and Unfollow; prove no duplicate follow, registration, or capacity change; preserve existing follows until removal.

### Tests for User Story 3

- [X] T018 [P] [US3] Cover no-new-follow and existing-follow retention after cancellation in `server/tests/integration/activityDiscovery.test.ts` and `server/tests/integration/activityDiscoveryPersistence.test.ts`.
- [X] T019 [P] [US3] Cover canceled Follow/Unfollow controls in `client/src/features/activity-discovery/ActivityDiscoveryView.test.tsx` and `client/src/features/registrations/components/registration-flows.test.tsx`.

### Implementation for User Story 3

- [X] T020 [US3] Retain audit-proven canceled activities in an existing follower's list while rejecting new follows in `server/src/repositories/ActivityDiscoveryRepository.ts` and `server/src/services/ActivityDiscoveryService.ts`.
- [X] T021 [US3] Show Follow only when permitted and retain Unfollow for a caller's existing follow in `client/src/features/activity-discovery/ActivityDiscoveryView.tsx` and `client/src/features/registrations/components/ActivityRegistrationView.tsx`.

## Phase 6: Polish and cross-cutting verification

**Purpose**: Verify deploy migration composition, data safety, documentation and user flows.

- [X] T022 Update canonical detail contract and runnable migration scenarios in `specs/007-activity-discovery/contracts/activity-discovery-api.md` and `specs/007-activity-discovery/quickstart.md`.
- [ ] T023 Run migrations in order and twice against isolated PostgreSQL with populated legacy fixtures; record data preservation and RLS/grant checks in `specs/007-activity-discovery/verification.md`.
- [ ] T024 Run Discovery/Registration tests, client type/lint checks and all quickstart scenarios; record outcomes and activity-content source limitation in `specs/007-activity-discovery/verification.md`.

## Dependencies and execution order

- Setup precedes foundational schema alignment.
- T003–T006 complete before catalog/detail API changes.
- US1 and US2 follow schema alignment; US3 follows caller Follow state in US2.
- Polish follows all stories.

## Parallel opportunities

- T003 can proceed alongside T004/T005 because it adds tests in a separate file.
- T007/T008 and T011/T012 and T018/T019 touch separate test files.
- US1 server and client implementation can proceed independently after schema alignment.

## Implementation strategy

Deliver the foundational schema/runtime grant first, then the P1 catalog and public detail stories, then P2 Follow retention. Do not seed homepage activity content until authoritative descriptions and registration facts are provided. All tasks must be checked only after implementation and validation.


## Phase 7: Convergence

- [X] T025 Reconcile the Next.js/React implementation with the constitution's Flutter stack entry and record the approved resolution per Constitution: Core tech stack (contradicts).
- [X] T026 Render waiting-list availability for all detail viewers, including anonymous visitors and Activity Managers, per FR-004 and US2/AC1 (partial).
- [X] T027 Show both lifecycle status and registration state on activity catalog cards per FR-002 and US1/AC1 (partial).

## Phase 8: Convergence — Web Hosting Readiness

- [X] T028 Verify the production-only dependency install includes `tsx`, starts the server, and serves its health and shared Activity Discovery detail routes per plan: Docker/Express deployment target (partial; Docker daemon unavailable for image execution).
- [ ] T029 Connect Activity Discovery follower recipients to UC-17 activity-change, announcement, and deadline producers; verify current followers are notified once and users who unfollowed are excluded per FR-013 and US3/AC7 (partial).
- [ ] T030 Replay the full ordered deployment migration sequence twice against a compatible isolated PostgreSQL setup with populated legacy fixtures; record preserved data, RLS, and runtime grants per T023 and plan: migration order (partial).
- [ ] T031 Run the real-mode production client and backend against a hosted-equivalent stack; verify public detail, authenticated catalog, registration, Follow/Unfollow, and UC-17 flows per T024 and plan: hosted target (partial).
