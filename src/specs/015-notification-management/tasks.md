# Tasks: Notification Management

**Input**: Design documents from `src/specs/009-notification-management/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/notification-api.md, quickstart.md

**Organization**: Tasks are grouped by user story so UC-17 can be implemented and tested independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: US1 receives relevant notifications, US2 opens and reads notifications, US3 handles failures and stale links
- Every task includes an exact repository file path

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Prepare feature structure and contract first

- [X] T001 Create notification feature directories for `src/client/src/features/notifications/`, `src/server/src/types/`, `src/server/src/repositories/`, `src/server/src/services/`, `src/server/src/controllers/`, `src/server/src/routes/` and `src/specs/009-notification-management/contracts/`
- [X] T002 [P] Add UC-17 tag, paths and schemas to `docs/api/openapi.yaml` using `src/specs/009-notification-management/contracts/notification-api.md`
- [X] T003 [P] Record UC-17 API-gap resolution and contract version bump in `docs/api/openapi-changes.md`
- [X] T004 [P] Add notification feature route placeholders and shared feature exports under `src/client/src/features/notifications/`
- [X] T005 [P] Update generated API types with `npm run gen:api` from `src/client/`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared database, contract, auth and data access needed by every user story

**CRITICAL**: No user story work starts until this phase is complete

- [X] T006 Add idempotent migration `src/db/migrations/008_notification_management.sql` for `Notification.eventKey`, `Notification.targetType`, `Notification.targetId`, and the unique partial index and indexes defined in `src/specs/009-notification-management/data-model.md`
- [X] T007 Update `src/db/README.md` to document migration 008 and its order after migration 007
- [X] T008 [P] Add DB constraint coverage for `Notification.eventKey`, `Notification.targetType`, `Notification.targetId`, `Notification.recipientUserId`, `Notification.readAt`, `NotificationDelivery.status`, `NotificationDelivery.attemptCount`, `NotificationDelivery.lastError`, `NotificationDelivery.sentAt` and delivery uniqueness in new feature-owned `src/db/notification_schema_test.sql`; do not edit named-owned `src/db/schema_constraints_test.sql`
- [X] T009 [P] Define notification repository and response types for `Notification.notificationId`, `Notification.recipientUserId`, `Notification.activityId`, `Notification.announcementId`, `Notification.appealId`, `Notification.eventKey`, `Notification.targetType`, `Notification.targetId`, `Notification.type`, `Notification.message`, `Notification.createdAt`, `Notification.readAt`, `NotificationDelivery.deliveryId`, `NotificationDelivery.notificationId`, `NotificationDelivery.channel`, `NotificationDelivery.status`, `NotificationDelivery.attemptCount`, `NotificationDelivery.lastError` and `NotificationDelivery.sentAt` from `src/specs/009-notification-management/data-model.md` in `src/server/src/types/Notification.ts`
- [X] T010 Implement PostgreSQL inbox/query and owned-notification update methods in `src/server/src/repositories/NotificationRepository.ts`
- [X] T011 Implement notification authorization and pagination helpers in `src/server/src/services/NotificationService.ts`
- [X] T012 Implement shared route middleware for bearer auth and account-role checks in `src/server/src/routes/NotificationRoute.ts`
- [X] T013 Implement HTTP controller envelope/error mapping in `src/server/src/controllers/NotificationController.ts`
- [X] T014 Mount `/api/v1/notifications` routes in `src/server/src/app.ts`
- [X] T015 [P] Add notification contract response types and shared service methods in `src/client/src/features/notifications/notification.service.ts`
- [X] T016 [P] Add network-level UC-17 MSW handlers in `src/client/src/mocks/handlers/notifications.ts`
- [X] T017 [P] Add backend notification repository unit fixtures and test helpers in `src/server/tests/helpers/notificationFakes.ts`

**Checkpoint**: Contract, migration and notification foundation are ready

---

## Phase 3: User Story 1 - Receive Relevant Notifications (Priority: P1) MVP

**Goal**: Create exactly one in-app notification and pending email intent for each distinct authorized recipient.

**Independent Test**: Trigger confirmed registration, promotion, activity change, announcement, reminder, request or manager-duty event and verify recipient filtering, deduplication and independent email intent.

### Tests for User Story 1

- [X] T018 [P] [US1] Add repository tests for recipient filtering and `Notification.eventKey` uniqueness in `src/server/tests/unit/NotificationService.test.ts`
- [X] T019 [P] [US1] Add integration tests for inbox creation and cross-recipient isolation in `src/server/tests/integration/notifications.test.ts`
- [X] T020 [P] [US1] Add MSW coverage for recipient notification creation and list envelopes in `src/client/src/mocks/handlers/notifications.test.ts`

### Implementation for User Story 1

- [X] T021 [P] [US1] Implement batch recipient resolution for confirmed registration, waitlisted promotion, activity, follow, request ownership and authorized Manager scope in `src/server/src/services/NotificationService.ts`
- [X] T022 [P] [US1] Implement idempotent notification queue creation with `Notification.eventKey` from `src/specs/009-notification-management/data-model.md` and pending email intent rows in `src/server/src/repositories/NotificationRepository.ts`
- [X] T023 [US1] Implement notice type/message helpers for UC-17 event classes in `src/server/src/helper/notificationNotices.ts`
- [X] T024 [US1] Integrate confirmation and waitlist-promotion notification creation at committed source boundaries in `src/server/src/services/RegistrationService.ts`
- [X] T025 [US1] Integrate activity-change and announcement notification creation with existing source flows in `src/server/src/services/ManagerActivityService.ts` and `src/server/src/services/ManagerAnnouncementService.ts`
- [X] T026 [US1] Implement the request and participation-verification event adapter in `src/server/src/services/NotificationService.ts`, using `Notification.targetType`, `Notification.targetId`, `Notification.eventKey`, `Notification.recipientUserId` and `Notification.type` from `src/specs/009-notification-management/data-model.md`, so existing or future owning services can emit them without UC-17 implementing another use case
- [X] T027 [US1] Add owner-only list and unread-count controller actions for `GET /notifications` and `GET /notifications/unread-count` in `src/server/src/controllers/NotificationController.ts`
- [X] T028 [US1] Add Student and Manager inbox loading and unread-count UI in `src/client/src/features/notifications/NotificationPanel.tsx`

**Checkpoint**: US1 creates deduplicated, scope-authorized in-app and email-pending notifications

---

## Phase 4: User Story 2 - Open Notifications and Related Status (Priority: P1)

**Goal**: List newest notifications, open a valid target, and mark only the owned notification read.

**Independent Test**: Seed unread/read notifications, open a valid item, verify read state and authorized target, then verify empty and stale states.

### Tests for User Story 2

- [X] T029 [P] [US2] Add read-state and cross-recipient authorization tests in `src/server/tests/integration/notifications.test.ts`
- [X] T030 [P] [US2] Add inbox loading, empty, success and read-state component tests in `src/client/src/features/notifications/notification-panel.test.tsx`

### Implementation for User Story 2

- [X] T031 [P] [US2] Implement newest-first paginated inbox mapping and delivery summary in `src/server/src/repositories/NotificationRepository.ts`
- [X] T032 [US2] Implement owner-only `PATCH /notifications/{notificationId}/read` and idempotent read behavior in `src/server/src/services/NotificationService.ts`; apply `Notification.readAt` and `Notification.createdAt` rules from `src/specs/009-notification-management/data-model.md`
- [X] T033 [US2] Add owned-notification detail/read route handling in `src/server/src/routes/NotificationRoute.ts` and `src/server/src/controllers/NotificationController.ts`
- [X] T034 [P] [US2] Build notification list, unread/read labels and empty/loading/error states in `src/client/src/features/notifications/NotificationPanel.tsx`
- [X] T035 [P] [US2] Build notification detail context and stale-link unavailable state in `src/client/src/features/notifications/NotificationDetail.tsx`
- [X] T036 [US2] Add protected Notifications route and navigation entry for Student/Manager users in `src/client/src/app/(protected)/notifications/page.tsx`
- [X] T037 [US2] Format notification timestamps for Asia/Ho_Chi_Minh with `dd/MM/yyyy` and 24-hour time in `src/client/src/features/notifications/notification-format.ts`

**Checkpoint**: US1 and US2 provide independent notification delivery and inbox/read experiences

---

## Phase 5: User Story 3 - Handle Unavailable Links and Delivery Failures (Priority: P2)

**Goal**: Preserve in-app state and source transactions while isolating email, stale-link and retry failures.

**Independent Test**: Simulate email failure and stale target; verify source data remains committed, in-app item remains readable and retry updates one delivery row.

### Tests for User Story 3

- [X] T038 [P] [US3] Add email-failure, 3-attempt retry, exhausted and already-sent delivery tests in `src/server/tests/unit/NotificationService.test.ts`
- [X] T039 [P] [US3] Add stale-target and cross-recipient detail integration tests in `src/server/tests/integration/notifications.test.ts`
- [X] T040 [P] [US3] Add retry/stale-link component tests in `src/client/src/features/notifications/notification-detail.test.tsx`

### Implementation for User Story 3

- [X] T041 [US3] Implement the External Email Service adapter and independent delivery intents plus 3-attempt retry state transitions for `NotificationDelivery.status`, `NotificationDelivery.attemptCount`, `NotificationDelivery.lastError` and `NotificationDelivery.sentAt` from `src/specs/009-notification-management/data-model.md` in `src/server/src/clients/EmailClient.ts` and `src/server/src/services/NotificationService.ts`
- [X] T042 [US3] Implement owner-only `POST /notifications/{notificationId}/delivery/retry` without creating duplicate `Notification` or `NotificationDelivery` rows in `src/server/src/repositories/NotificationRepository.ts`
- [X] T043 [US3] Implement safe stale-target resolution for `Notification.targetType` and `Notification.targetId` in `src/server/src/services/NotificationService.ts`
- [X] T044 [P] [US3] Add retry action and user-readable delivery-failure state in `src/client/src/features/notifications/NotificationDetail.tsx`
- [X] T045 [P] [US3] Add retry MSW success/failure handlers in `src/client/src/mocks/handlers/notifications.ts`

**Checkpoint**: US3 isolates email, stale-link and retry failures from source business transactions

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Contract, accessibility, database, security and end-to-end validation

- [X] T046 [P] Add notification feature unit tests for owner isolation, empty state and duplicate handling in `src/server/tests/unit/NotificationService.test.ts` and `src/client/src/features/notifications/notification-panel.test.tsx`
- [X] T048 [P] Update `src/db/README.md` and migration run documentation with migration 008 and shared-database announcement requirements
- [X] T049 [P] Add OpenAPI contract tests for list, unread count, read and retry operations in `src/server/tests/integration/notifications.test.ts`
- [X] T050 [P] Regenerate client API types and verify mock/real service parity in `src/client/src/features/notifications/` and `src/client/src/mocks/handlers/notifications.ts`
- [X] T051 Run `npm run test`, `npx eslint .` and `npm run build` in `src/client/`
- [X] T054 [P] Add and run a 1,000-recipient notification-wave integration test covering recipient isolation and the 95% in-app delivery success criterion in `src/server/tests/integration/notifications.test.ts`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies
- **Foundational (Phase 2)**: depends on Phase 1 and blocks every user story
- **User Stories (Phase 3+)**: all depend on Phase 2
  - US1 and US2 can proceed after foundation, but US2 reuses US1 list records
  - US3 can proceed after US1 data and delivery records exist
- **Polish (Phase 6)**: depends on all desired stories

### User Story Dependencies

- **US1 (P1)**: foundational notification data and contract only
- **US2 (P1)**: US1 notification records plus foundational read/update support
- **US3 (P2)**: US1 delivery records plus US2 owner/detail behavior

### Within Each User Story

- Tests before implementation
- Types/repository before service
- Service before routes/controllers
- Backend contract before frontend integration
- Core story complete before moving to lower-priority work

### Parallel Opportunities

- T002-T005 can run in parallel after setup structure starts
- T008-T9 and T15-T17 can run in parallel
- US1 tests T018-T020 can run in parallel
- US1 repository, helper and UI tasks can run in parallel after foundational types exist
- US2 list/detail UI tasks T034-T37 can run in parallel
- US3 retry UI/MSW tasks T044-T45 can run in parallel

## Parallel Example: User Story 1

```text
T018 Notification unit tests
T019 Notification integration tests
T020 Notification MSW tests
T021 Recipient-resolution service implementation
T022 Idempotent notification repository implementation
T023 Notification notice helper implementation
T028 Student/Manager inbox UI
```

## Parallel Example: User Story 2

```text
T031 Notification repository inbox mapping
T034 Notification panel UI
T035 Notification detail UI
T037 Vietnam-time formatting helper
```

## Parallel Example: User Story 3

```text
T038 Delivery unit tests
T039 Stale-target integration tests
T040 Retry/detail component tests
T044 Retry UI state
T045 Retry MSW handlers
```

## Implementation Strategy

### MVP First (User Story 1)

1. Complete Setup and Foundational phases
2. Complete US1 notification creation and recipient filtering
3. Stop and validate US1 with independent recipient/deduplication tests

### Incremental Delivery

1. Foundation ready
2. Add US1 → create and queue notifications
3. Add US2 → inbox and read state
4. Add US3 → retry, stale-link and email-failure handling
5. Run Polish and quickstart validation

### Parallel Team Strategy

1. Team completes Setup and Foundational together
2. Developer A implements US1
3. Developer B implements US2
4. Developer C implements US3 after shared foundation and delivery records exist

## Notes

- [P] tasks affect different files and have no incomplete-task dependencies
- [US1]/[US2]/[US3] labels appear only in user-story phases
- `data-model.md` constrained fields are cited in their implementing tasks
- All tasks include exact file paths
- Final validation completed on 2026-12-05: client suite 985/985 passed; server suite 671 passed, 4 database-dependent tests skipped; client lint and production build passed. Focused notification suites passed (server 16/16, client 13/13). The public discovery integration fixture now injects its discovery store, and the client discovery tests preserve stale-response protection without passing a jsdom AbortSignal to Node fetch.

## Phase 7: Convergence

**Purpose**: Close remaining implementation gaps found by comparing the current code with the feature specification, plan, and constitution.

- [X] T055 Enforce authenticated Student/Manager authorization and deny Administrator access on all notification routes; add role-boundary coverage in `src/server/src/routes/NotificationRoute.ts`, `src/server/src/app.ts` and `src/server/tests/integration/notifications.test.ts` per Constitution IV, FR-004, FR-005 (contradicts, CRITICAL)
- [X] T056 Scope notification MSW list, unread-count, read and retry handlers to the authenticated recipient and test cross-recipient denial in `src/client/src/mocks/handlers/notifications.ts` and `src/client/src/mocks/handlers/notifications.test.ts` per Constitution VIII, FR-003 (contradicts, CRITICAL)
- [X] T057 Dispatch initial email attempts for newly queued delivery intents and provide independent processing/retry for pending or retrying rows without changing committed source or inbox state in `src/server/src/services/NotificationService.ts`, `src/server/src/repositories/NotificationRepository.ts`, `src/server/src/clients/EmailClient.ts` and server tests per FR-009–FR-011, US1/AC1 (missing, HIGH)
- [X] T058 Add an OpenAPI-first owner-authorized target-resolution operation and connect notification detail navigation to authorized activity/status context with a safe stale/unavailable state in `docs/api/openapi.yaml`, `docs/api/openapi-changes.md`, `src/server/src/routes/NotificationRoute.ts`, `src/server/src/controllers/NotificationController.ts`, `src/server/src/services/NotificationService.ts`, `src/server/src/repositories/NotificationRepository.ts` and `src/client/src/features/notifications/NotificationDetail.tsx` per FR-007, FR-013, SC-004, US2/AC2, US3/AC3 (partial, HIGH)
- [X] T059 Implement an invokable, idempotent three-day activity reminder producer for confirmed registrants, using the Vietnam-time 72-hour window and a stable recipient event key, in `src/server/src/services/NotificationService.ts`, `src/server/src/repositories/NotificationRepository.ts`, `src/server/src/jobs/notificationReminders.ts` and server tests per FR-002, SC-001, US1/AC2 (missing, HIGH)
- [X] T060 Persist and expose the latest email attempt timestamp through a forward-only migration, OpenAPI schema, generated client type and delivery-state tests in `src/db/migrations/009_notification_attempt_timestamp.sql`, `docs/api/openapi.yaml`, `docs/api/openapi-changes.md`, `src/server/src/repositories/NotificationRepository.ts`, `src/server/src/types/Notification.ts` and `src/server/tests/` per FR-016 (partial, HIGH)
- [X] T061 Make delivery-attempt claiming atomic so concurrent retries cannot dispatch duplicate emails or lose attempt counts; cover concurrent retry behavior in `src/server/src/repositories/NotificationRepository.ts`, `src/server/src/services/NotificationService.ts` and `src/server/tests/unit/NotificationService.test.ts` per FR-015, SC-005 (partial, HIGH)
- [X] T062 Add an inbox error-state test that verifies the user-readable failure and retry recovery in `src/client/src/features/notifications/notification-panel.test.tsx` per Constitution V, FR-017 (partial, CRITICAL)
## Phase 8: Convergence

**Purpose**: Address remaining contract, authorization-scope, delivery-reliability and scope-discipline gaps found by reassessing the implementation against the spec, plan, tasks and constitution.

- [ ] T063 Validate actual success and error response bodies for every notification API operation against the corresponding OpenAPI schemas in `src/server/tests/integration/notifications.test.ts`, using the shared contract assertion helper per Constitution VIII and T049 (partial, CRITICAL)
- [ ] T064 Recheck current Manager activity/request assignment scope when listing, counting, reading or retrying owned notifications; hide or refuse notifications whose Manager scope has ended, and cover assignment revocation in `src/server/tests/integration/notifications.test.ts` per FR-005 and Constitution IV (partial, CRITICAL)
- [ ] T065 Add a forward-only migration to backfill `last_attempt_at` from known `sent_at` timestamps on existing sent deliveries, with populated-database and rerun coverage per FR-016 and T060 (partial, HIGH)
- [ ] T066 Prevent duplicate provider submissions when an email send outlasts its two-minute claim; keep in-flight attempts fenced or use provider idempotency, and test concurrent workers with a delayed send beyond the lease per FR-015, SC-005 and T061 (partial, HIGH)
- [ ] T067 Restore cancellation of in-flight Activity Discovery requests while keeping tests compatible with the Node/jsdom fetch signal boundary; cover superseded filters and unmount behavior per Constitution I (unrequested, MEDIUM)
