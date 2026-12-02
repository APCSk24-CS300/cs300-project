# Tasks: Activity Registration

**Input**: Design documents from `src/specs/006-activity-registration/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/registration-api.md

**Tests**: required by the constitution (IV) for new business logic and critical workflows.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency)
- **[Story]**: US1 register (UC-10), US2 track (UC-12), US3 cancel (UC-11), US4 waiting list (UC-13), US5 manage (UC-14)

## Phase 1: Setup

- [X] T001 Create the feature folder with `create-new-feature.ps1` (`src/specs/006-activity-registration`)
- [X] T002 [P] Write `src/db/registration_schema.sql` (columns, `RegistrationSession`, queue sequence, indexes, backfill), idempotent
- [X] T003 [P] Apply it on first start in `src/db/docker-init/00-myhcmus.sh`

## Phase 2: Foundational (blocks all stories)

- [X] T004 Types, store/tx interfaces and errors in `src/server/src/types/Registration.ts`
- [X] T005 [P] Request parsing in `src/server/src/helper/validateRegistrationRequest.ts`
- [X] T006 PostgreSQL store in `src/server/src/repositories/RegistrationRepository.ts` (activity lock, rollback, unique-violation mapping)
- [X] T007 [P] `FakeRegistrationStore` in `src/server/tests/helpers/registrationFakes.ts` (serialized transactions, rollback on error)
- [X] T008 Routers in `src/server/src/routes/RegistrationRoute.ts`; mount in `src/server/src/app.ts` with an injectable `registrationStore`
- [X] T009 [P] Client DTO + domain types, mappers and service contract in `src/client/src/features/registrations/{types,mappers,services}`
- [X] T010 [P] Mock store `src/client/src/mocks/db/registration-store.ts` and MSW handlers `src/client/src/mocks/handlers/registrations.ts`; register in `handlers/index.ts`
- [X] T011 [P] Allow `activities/*`, `registrations/*`, `manager/*` in `src/client/src/libs/backend-path.ts` (+ test)

## Phase 3: US1 — Register for an activity (P1) 🎯 MVP

- [X] T012 [US1] `RegistrationService.listOpenActivities`, `getActivity`, `register` (window, status, eligibility, duplicate, sessions, min-session warning, activity/session capacity, conflicts) 
- [X] T013 [US1] Controller handlers `listOpen`, `getActivity`, `register`
- [X] T014 [P] [US1] Unit tests: every UC-10 alternative flow (A2–A14) and the last-seat race (20 concurrent attempts → 1 confirmed)
- [X] T015 [P] [US1] Integration tests: `/activities/open`, `/activities/{id}`, `POST /activities/{id}/registrations` (401/403/404/405/415/409/201)
- [X] T016 [US1] Client: `useOpenActivities`, `useActivityDetail`, `OpenActivitiesView`, `ActivityRegistrationView` (register, session picker, conflict warning, waiting-list offer); pages `/student/activities`, `/student/activities/[activityId]`
- [X] T017 [P] [US1] Client tests: mapper, MSW handlers (register paths), registration view (success, closed, full → waitlist, conflict acknowledge)

## Phase 4: US2 — Track registration status (P1)

- [X] T018 [US2] Service `listMine`, `getMine` (ownership) + controller + routes
- [X] T019 [US2] Client `useMyRegistrations`, `MyRegistrationsView` (four states), page `/student/registrations`
- [X] T020 [P] [US2] Tests: server ownership (403), client empty/error/success

## Phase 5: US3 — Cancel a registration (P2)

- [X] T021 [US3] Service `cancelMine` (deadline, state, FIFO promotion with eligibility re-check, notification)
- [X] T022 [US3] Client cancel action with `ConfirmDialog`, result alerts
- [X] T023 [P] [US3] Tests: deadline passed, already cancelled, other student, promotion order, ineligible entry skipped, no double promotion

## Phase 6: US4 — Waiting list (P2)

- [X] T024 [US4] Service: join (`joinWaitlist`), seat-free → confirmed, disabled / multi-session → not offered; `leaveWaitlist`
- [X] T025 [US4] Client: Join Waiting List offer, position display, Leave action
- [X] T026 [P] [US4] Tests: FIFO positions, leave keeps others' order, no Cancelled row created

## Phase 7: US5 — Manage activity registrations (P3)

- [X] T027 [US5] Service `listManaged`, `listForManager` (filters, FIFO order), `cancelByManager` (reason, audit, notify, promotion)
- [X] T028 [US5] Client `useManagedActivities`, `useActivityRegistrations`, `ManagerRegistrationsView` (activity picker, filters, table, cancel with reason); page `/manager/registrations`
- [X] T029 [P] [US5] Tests: assignment check (403), filters, audit row, manager cancel promotes

## Phase 8: Polish

- [X] T030 Switch nav items (student Activities, My Registrations; manager Registration Management) to `available` in `src/client/src/libs/navigation.ts`
- [X] T031 [P] OpenAPI: add the operations and schemas to `docs/api/openapi.yaml`; record API-GAP-REG-01 in `docs/api/openapi-changes.md`
- [X] T032 [P] `quickstart.md` with run/verify steps
- [X] T033 Run server tests + `tsc`, client tests + `tsc` + lint; fix failures

## Dependencies

Phase 1 → Phase 2 → US1 → (US2, US3, US4 in any order; US3/US4 reuse the US1 transaction helpers) → US5 → Polish.
Within a story: service → controller/route → client hooks → components → pages; tests alongside.
