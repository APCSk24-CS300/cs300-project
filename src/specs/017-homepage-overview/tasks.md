---
description: "Dependency-ordered implementation tasks for UC-32 homepage and overview"
---

# Tasks: Personalized Homepage and Overview

**Input**: `specs/010-homepage-overview/{spec,plan,research,data-model,quickstart}.md` and `contracts/overview-ui.md`
**Tests**: Required by `.specify/memory/constitution.md` for new business logic and critical workflows.
**Organization**: One independently verifiable increment per user story. Existing uncommitted dashboard files are the starting point; do not overwrite their work blindly.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Different files and no incomplete-task dependency.
- **[Story]**: User story from `spec.md`.
- Paths are relative to repository root `src/`.

## Phase 1: Setup

**Purpose**: Align with the existing dashboard and contracts; no project initialization is needed.

- [X] T001 Review the current changes in `client/src/features/dashboard/components/OverviewData.tsx`, `RoleDashboard.tsx`, and their tests against `specs/010-homepage-overview/contracts/overview-ui.md`; preserve working behavior and identify gaps before editing.
- [X] T002 [P] Verify existing source and destination contracts in `client/src/features/registrations/services/registration.service.ts`, `client/src/features/admin-reports/services/admin-reports.service.ts`, and `client/src/libs/navigation.ts`; record any unavailable metric as unavailable rather than inventing a source.

## Phase 2: Foundational

**Purpose**: Establish shared overview semantics before role-specific UI work.

- [X] T003 Define `OverviewPeriod`, card state, date basis, and supported destination types in `client/src/features/dashboard/types.ts`, matching `specs/010-homepage-overview/data-model.md`.
- [X] T004 [P] Add a dashboard link helper in `client/src/features/dashboard/model/overview-links.ts` that resolves only `available` entries in `client/src/libs/navigation.ts` for the current role and rejects another role's routes; keep route/backend authorization active.

**Checkpoint**: Role views can use common period, state, and link semantics.

## Phase 3: User Story 1 - See my role's overview (P1) 🎯 MVP

**Goal**: Show current scoped metrics for each role without counting cancelled or unverified records.

**Independent Test**: Render each role with known source data and verify only its summaries and permitted links appear.

- [X] T005 [P] [US1] Add failing unit tests in `client/src/features/dashboard/model/overview.test.ts` for cancelled registration/activity, duplicate future sessions, year boundaries, null activity date, separate confirmed/waitlisted/cancelled states, verified participation and zero-student score.
- [X] T006 [P] [US1] Extend `client/src/features/dashboard/components/OverviewData.test.tsx` with failing role-isolation tests for student, manager and administrator source data, separate status counts, and one administrator activities-report fetch per period.
- [X] T007 [US1] Add student, manager and administrator pure projections in `client/src/features/dashboard/model/overview.ts`: student statuses use `registeredAt`; upcoming requires `status === confirmed`, non-cancelled activity and a future selected session in the period, counted once; manager uses only `listManagedActivities()` results and non-null `startsAt` for year; administrator uses report totals and treats `totalStudents === 0` as empty.
- [X] T008 [US1] Refactor `client/src/features/dashboard/components/OverviewData.tsx` to render the pure projections, show confirmed, waitlisted and cancelled values distinctly where available, and reuse one activities report request for activity and verified-participation cards.
- [X] T009 [US1] Verify the student, manager and administrator dashboard pages in `client/src/app/(protected)/student/dashboard/page.tsx`, `client/src/app/(protected)/manager/dashboard/page.tsx`, and `client/src/app/(protected)/admin/dashboard/page.tsx` pass the authenticated role through `RoleDashboard.tsx` to the overview.
- [X] T010 [US1] Run and resolve the US1 projection and role-isolation tests in `client/src/features/dashboard/model/overview.test.ts` and `client/src/features/dashboard/components/OverviewData.test.tsx`.

**Checkpoint**: P1 roles show correct read-only summaries with no fabricated values.

## Phase 4: User Story 2 - Understand missing information (P2)

**Goal**: Distinguish real zero, unsupported data, fetch failure and forbidden access for each independent source.

**Independent Test**: Make one source empty or fail while other sources succeed; retry just that source.

- [X] T011 [US2] Add failing UI tests in `client/src/features/dashboard/components/OverviewData.test.tsx` for real zero, zero-student score, static unsupported sections, partial failure, retry recovery, forbidden state, and no stale number after failure.
- [X] T012 [US2] Render explicit empty, loading, error/retry, forbidden and static unsupported states in `client/src/features/dashboard/components/OverviewData.tsx`; student score/requests and manager verification must have no numeric substitute or retry until an authoritative source exists.
- [X] T013 [US2] Keep independent administrator report sections usable when another report fails and make retry refresh only the failed source in `client/src/features/dashboard/components/OverviewData.tsx`; run the US2 tests in `OverviewData.test.tsx`.

**Checkpoint**: Every source communicates its state without implying unavailable data equals zero.

## Phase 5: User Story 3 - Change period and navigate (P3)

**Goal**: Recalculate applicable cards for current year/all records and follow permitted summary links.

**Independent Test**: Switch period with records in different years, then follow a summary link and confirm its route.

- [X] T014 [P] [US3] Add failing period-switch, stale-response and one-click navigation tests in `client/src/features/dashboard/components/OverviewData.test.tsx`; verify current-year and all-record administrator report filters.
- [X] T015 [P] [US3] Add role destination filtering tests in `client/src/features/dashboard/model/overview-links.test.ts` and direct cross-role route tests in `client/src/proxy.test.ts`; use the destination's existing not-found behavior for removed records.
- [X] T016 [US3] Wire current-year/all-record period changes in `client/src/features/dashboard/components/OverviewData.tsx`; explain registration-date versus session-date basis and show loading while each new period response is pending.
- [X] T017 [US3] Use the available-destination helper from `client/src/features/dashboard/model/overview-links.ts` for summary cards in `client/src/features/dashboard/components/OverviewData.tsx`; omit unsupported/coming-soon links and run the US3 tests in `OverviewData.test.tsx`, `overview-links.test.ts`, and `client/src/proxy.test.ts`.

**Checkpoint**: Applicable values follow the selected period and links reach only allowed features.

## Phase 6: Polish and cross-cutting checks

- [X] T018 Review card labels and keyboard/screen-reader access in `client/src/features/dashboard/components/OverviewData.tsx`; make the period, unavailable, retry and link wording understandable without relying on color.
- [X] T019 Run dashboard tests, relevant route tests, ESLint and TypeScript checks using `specs/010-homepage-overview/quickstart.md`; fix failures in the files touched by this feature.
- [X] T020 Validate all UC-32 acceptance scenarios with mock data and document any genuine backend/source limitation in `specs/010-homepage-overview/quickstart.md`.

## Dependencies and execution order

```text
T001,T002 → T003,T004 → US1 (T005–T010) → US2 (T011–T013) → US3 (T014–T017) → T018–T020
```

- Setup has no dependency. T002 can run alongside T001.
- T003 and T004 are foundational. T004 can proceed independently of T003.
- US1 can be validated as the MVP after foundational work. Write its tests first, then projections, UI wiring and route checks.
- US2 uses the role views from US1 and is independently validated with failure/empty fixtures.
- US3 uses the role views and link helper and is independently validated with period/navigation fixtures.
- Final checks follow all included stories.

## Parallel examples

- **US1**: Write projection tests in `client/src/features/dashboard/model/overview.test.ts` (T005) alongside role UI tests in `OverviewData.test.tsx` (T006), then implement their shared behavior.
- **US2**: Add independent failure fixtures to `client/src/features/dashboard/components/OverviewData.test.tsx` (T011) before editing state handling in `OverviewData.tsx` (T012–T013).
- **US3**: Write period/navigation tests in `OverviewData.test.tsx` (T014) alongside link and route tests in `overview-links.test.ts` and `client/src/proxy.test.ts` (T015), then implement period and links.

## Implementation strategy

1. Complete setup/foundation and US1; verify all three roles with known fixture data as the MVP.
2. Add US2 source-state behavior and test empty/failure/retry without breaking US1.
3. Add US3 period and navigation behavior; run the final checks in `quickstart.md`.

## Phase 7: Convergence

- [X] T021 Share the administrator activities report result between the activity and verified-participation summaries in `client/src/features/dashboard/components/OverviewData.tsx` so one report request supplies both cards per period (plan: source reuse decision) (partial).
- [X] T022 Render distinct confirmed, waitlisted and cancelled values in the administrator registration summary in `client/src/features/dashboard/components/OverviewData.tsx`; remove any placeholder state count in the detail text (FR-004, FR-005) (partial).
- [X] T023 Use the report empty-state rules from `client/src/features/admin-reports/types/admin-reports.ts` in `client/src/features/dashboard/components/OverviewData.tsx` so zero-record activity and registration reports show explicit zero/empty content (US2/AC1) (partial).
- [X] T024 Add unit coverage for student, manager and administrator projections, including cancelled records, duplicate future sessions, year boundaries, null dates and zero-student score in `client/src/features/dashboard/model/overview.test.ts` (FR-002–FR-005, SC-002) (missing).
- [X] T025 Add tests for available role link resolution in `client/src/features/dashboard/model/overview-links.test.ts` and confirm every summary destination in `client/src/features/dashboard/components/OverviewData.test.tsx` is permitted for its role (FR-008, US3/AC2) (missing).
- [X] T026 Add UI tests for switching reporting period, hiding stale values during reload, and verifying admin date filters in `client/src/features/dashboard/components/OverviewData.test.tsx` (FR-006, US3/AC1) (missing).
- [X] T027 Add tests proving a single source failure leaves unrelated dashboard sections usable and retry reloads the failed section in `client/src/features/dashboard/components/OverviewData.test.tsx` (FR-007, US2/AC2, SC-003) (missing).
- [X] T028 Complete the accessibility review and run the full dashboard, proxy, lint and TypeScript checks; record UC-32 scenario outcomes in `specs/010-homepage-overview/quickstart.md` (T018–T020, Constitution IV) (partial).

## Phase 8: Convergence

- [X] T029 Extract administrator card values, state interpretation, and zero-student behavior from `client/src/features/dashboard/components/OverviewData.tsx` into pure projections in `client/src/features/dashboard/model/overview.ts`; use those projections for all roles and add unit tests per Constitution I, FR-004, FR-005 (contradicts).
- [X] T030 Apply the selected period to manager upcoming activity counts in `client/src/features/dashboard/model/overview.ts` and test year boundaries, cancelled activities, and null start dates per FR-003, US1/AC2 (partial).
- [X] T031 Share one administrator activities report resource between the activity and verified-participation cards in `client/src/features/dashboard/components/OverviewData.tsx`, with one request per period per the plan performance decision (partial).
- [ ] T032 Verify the student participation and score adapter endpoints against an authoritative functional-group contract; use the selected period correctly or keep unsupported values unavailable, and add service tests per FR-002 and plan source constraints (partial).
- [X] T033 Add `client/src/features/dashboard/model/overview.test.ts` coverage for each role's projections, registration states, cancelled records, duplicate future sessions, year boundaries, null dates, verified participation, and zero-student reports per FR-002–FR-005 and SC-002 (missing).
- [X] T034 Add `OverviewData.test.tsx` coverage for period switching, hiding stale values while loading, and administrator date filters per FR-006 and US3/AC1 (missing).
- [X] T035 Add `overview-links.test.ts` and dashboard UI coverage for available destinations by role, plus direct cross-role dashboard route coverage in `client/src/proxy.test.ts` per FR-008 and US3/AC2 (missing).
- [X] T036 Complete empty, forbidden, partial-failure, retry-recovery, and no-stale-number UI coverage; use `isEmptyReport` for administrator report empty states and verify unrelated sections remain usable per FR-007, SC-003 (partial).
- [X] T037 Define and use the shared period, card-state, date-basis, and destination types in `client/src/features/dashboard/types.ts` per T003 and the data-model decision (partial).
- [X] T038 After convergence work, complete the keyboard/screen-reader review and run dashboard, proxy, lint, and TypeScript checks; record UC-32 scenario results and remaining authoritative-source limits in `specs/010-homepage-overview/quickstart.md` per T018–T020 and Constitution IV (partial).
