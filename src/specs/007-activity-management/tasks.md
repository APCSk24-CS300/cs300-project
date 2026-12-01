---

description: "Task list for Activity Management (UC-18, UC-19, UC-20)"
---

# Tasks: Activity Management (Activities, Announcements, Activity Reports)

**Input**: Design documents from `src/specs/007-activity-management/`

**Prerequisites**: plan.md, spec.md (clarified, D-012 scope), research.md (R1 to R19), data-model.md, contracts/manager-api.md, quickstart.md, decisions.md (D-001 to D-014)

**Tests**: REQUIRED (constitution Principle VIII and spec FR-005). Write each test task first and see it fail before the matching implementation. Server responses are validated against `docs/api/openapi.yaml`; every client screen has loading, empty, error, 401, 403 and axe tests.

**Organization**: Grouped by user story. Contract first, then database, then server, then client (constitution Principle II). Phases 3 and 4 both serve US1 (UC-18); the import (UC-18 A11) is its own phase because it builds on the activity rules.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no unfinished dependency)
- **[Story]**: US1 manage activities (UC-18, including import), US2 announcements (UC-19), US3 reports and export (UC-20)
- Paths are from the repository root. `S/` = `src/server/`, `C/` = `src/client/`, `D/` = `src/db/`, `SPEC/` = `src/specs/007-activity-management/`, `DOCS/` = `docs/api/`.

## Conventions for every task

- Server: ESM TypeScript with `.ts` import suffixes, layering routes, controllers, services, repositories, tabs for indentation, contract envelope (`{ success: true, data }` / `ErrorResponse { success, code, message, errors[] }`) as in the admin controllers. Check order on every `/manager/*` operation: method (405), token (401), account active (403), permission (403), organization or activity scope (404 or 403), content type (415), validation (400), state (409, 412, 422). Use `createRequireAccess` (T017) for the first four.
- Every write and its `AuditLog` row run in ONE transaction. Repositories return plain typed values, never raw rows. Notices and notifications are created AFTER that commit, in a second transaction (D-008).
- Client: constitution rules (shared state components, theme tokens only, `zod` + `react-hook-form`, services through `*.service.factory.ts`, no page change when switching mock and real). Every new screen's tests include loading, empty, error, a `401` case (the user is sent to sign-in), a `403` case (forbidden state) and an axe check. A failed save never clears typed values.
- Every new client path goes into `C/src/libs/backend-path.ts` the moment its service exists (T020 scan test fails otherwise).
- Git (CLAUDE.md and the request): one commit per completed phase, one line `type(scope): subject`, 72 characters at most, no body, only when the gates pass (server `npm test`; client `npx eslint .`, `npx tsc --noEmit`, `npm run test`, `npm run build`); no push per commit; never commit to `dev`; the branch is created at the start of implementation (T001a). Record every judgment call in `SPEC/decisions.md` and keep `SPEC/pr-notes.md` current.

---

## Phase 1: Setup (branch, contract, dependency, database)

**Purpose**: Contract first, then the dependency, assets and migration every later phase needs.

- [ ] T001a Create the feature branch `feat/activity-management` from the latest `dev` if the system-admin PR is merged, otherwise from `feat/system-admin`; state which in `SPEC/pr-notes.md` ("Branch" section). Do not commit to `dev`.
- [ ] T001 Edit `DOCS/openapi.yaml` (activities, UC-18, API-GAP-ACT-01): bump `info.version` 1.4.0 to 1.5.0; add tag `Manager - Activities`; add `GET`/`POST /manager/activities`, `GET`/`PATCH /manager/activities/{activityId}`, `POST /manager/activities/{activityId}/publish`, `POST /manager/activities/{activityId}/transitions` with schemas `ManagerActivitySummary`, `ManagerActivity`, `ManagerActivityInput`, `ManagerActivityPatch`, `ActivitySession`, `ActivitySessionInput`, `ActivityEligibility`, `ActivityTransitionRequest` exactly as in `SPEC/contracts/manager-api.md`; `capacity` nullable (null is unlimited); `cancellationDeadline` read-only and absent from every request schema; `ETag` on 200/201 and required `If-Match` on `PATCH`, publish and transitions; error codes `VALIDATION_FAILED` (400, `errors[]` paths such as `sessions[1].endsAt`), `NOT_PUBLISHABLE` (422), `INVALID_TRANSITION` (409, `allowed[]`), `CAPACITY_CONFIRMATION_REQUIRED` (409, `confirmedCount`, `excessCount`), `ACTIVITY_CLOSED` (409), `PRECONDITION_FAILED` (412, body carries the latest activity), `PRECONDITION_REQUIRED` (428), 401, 403, 404, 405, 415; permission `activity.manage` named in each description. Check first whether the registration or landing group already added any `/activities` paths and do not duplicate them.
- [ ] T002 Edit `DOCS/openapi.yaml` (announcements, lookups, student read; UC-19, UC-18, API-GAP-ACT-03, 06, 07): add `GET`/`POST /manager/activities/{activityId}/announcements`, `POST /manager/activities/{activityId}/announcements/{announcementId}/notifications/retry` with `ActivityAnnouncement`, `ActivityAnnouncementInput` (`title`, `message`, both required, non-blank), `NotificationOutcome { status: queued|failed, recipientCount, failedReason? }`; add `GET /manager/organizations` (permission `activity.manage` or `activity.reports.view`, only the caller's active organizations) and `GET /manager/faculties` (`activity.manage`); add `GET /activities/{activityId}` returning `StudentActivityDetail` (visible statuses only, eligible students only, announcements embedded newest first, 404 for drafts, never-published cancelled and ineligible activities).
- [ ] T003 Edit `DOCS/openapi.yaml` (reports and export, UC-20, API-GAP-ACT-04, 05, 08): add `GET /manager/reports/activities`, `/registrations`, `/training-scores` with query `scope` (`activity|department`), `activityId`, `organizationId`, `from`, `to` (both dates required, `from` not after `to`, at most 366 days) and typed responses `ManagerActivitiesReport`, `ManagerRegistrationsReport`, `ManagerTrainingScoresReport` (every count an integer; `confirmed`, `waitlisted`, `cancelled` separate, never summed; five fixed bands `0-49`, `50-64`, `65-79`, `80-89`, `90-100`, verified awards only); add `GET /manager/reports/activities/export`, `/registrations/export`, `/training-scores/export` with the same query plus `format` (`csv|pdf`), success content types `text/csv; charset=utf-8` and `application/pdf`, headers `Cache-Control: no-store`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, errors as JSON (`EXPORT_FAILED` 503, 400, 401, 403, 404); permission `activity.reports.view`.
- [ ] T004 Edit `DOCS/openapi.yaml` (imports, UC-18 A11, API-GAP-ACT-02, 09): add `activities` to the `ImportResource` enum with a description that it is served by the manager family only; add `POST /manager/imports` (multipart `file`, CSV or XLSX, 2 MB, 5,000 rows), `GET /manager/imports/{importId}`, `POST /manager/imports/{importId}/confirm`, `DELETE /manager/imports/{importId}`, `GET /manager/imports/templates/activities` (query `format=csv`); document the column list and the row error codes `REQUIRED`, `INVALID_VALUE`, `UNKNOWN_CATEGORY`, `UNKNOWN_SEMESTER`, `UNKNOWN_ORGANIZATION`, `ORGANIZATION_NOT_ALLOWED`, `INVALID_RANGE`, `RULE_VIOLATION`, `DUPLICATE_ROW` from `SPEC/research.md` R16, plus `UNSUPPORTED_FILE` (400) and `ALREADY_CONFIRMED` (409); state in the `/admin/imports` description that `activities` is not available to administrators.
- [ ] T005 Edit `DOCS/openapi-changes.md`: add an entry for 1.5.0 listing API-GAP-ACT-01 to 09 with status, the new operations, schemas and error codes, and the note that announcement edit and a manual cancellation deadline are not supported; then run `npm run gen:api` in `C/` and commit the regenerated `C/src/types/openapi.gen.ts`. Contract changes are done before any server or client task starts.
- [ ] T006 [P] Add the server dependency: in `S/` run `npm install --save-exact pdfkit@0.21.0` so `S/package.json` and `S/package-lock.json` pin it; run `npm audit` and record the version, the result and the date in `SPEC/pr-notes.md` ("New dependency"); verify the lockfile adds no package with an install script.
- [ ] T007 [P] Add the font assets: `S/assets/fonts/NotoSans-Regular.ttf`, `S/assets/fonts/NotoSans-Bold.ttf` and `S/assets/fonts/OFL.txt` copied from the font's official release (SIL Open Font License 1.1); confirm the licence text is the OFL 1.1 and note the source URL and release in `SPEC/pr-notes.md`.
- [ ] T008 Create `D/activity_schema.sql` (part 1, `Activity`): `BEGIN;` header comment in the style of `D/admin_schema.sql` (run after `schema.sql`, `seed.sql`, `hub_schema.sql`, `admin_schema.sql`; safe to run twice); a pre-flight `DO` block that stops with a clear message if existing rows would break a rule (a non-positive `capacity`); `ALTER TABLE "Activity"` with `ADD COLUMN IF NOT EXISTS`: `second_semester_id INT NULL REFERENCES "Semester"`, `scoring_semester_id INT NULL REFERENCES "Semester"`, `topic TEXT NOT NULL DEFAULT 'neither'` with a check for `a`, `b`, `neither`, `cancellation_deadline TIMESTAMPTZ NULL`, `waitlist_enabled BOOLEAN NOT NULL DEFAULT FALSE`, `min_attended_sessions INT NULL`, `version INT NOT NULL DEFAULT 1`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`; `ALTER COLUMN capacity DROP NOT NULL` (NULL is unlimited; the existing positive check stays); backfill `scoring_semester_id` from `semester_id` and `cancellation_deadline` from 72 hours before the first session start, only where they are NULL.
- [ ] T009 Edit `D/activity_schema.sql` (part 2, sessions and eligibility): `ALTER TABLE "ActivitySchedule"`: `access_mode TEXT NOT NULL DEFAULT 'offline'` with a check for `online`, `offline`, `hybrid`; `access_link TEXT NULL`; `capacity INT NULL` with a check that it is positive when set; `ALTER COLUMN location DROP NOT NULL` and keep a non-blank check when present; index `(activity_id, starts_at)` if missing; `CREATE TABLE IF NOT EXISTS "ActivityEligibleYear"` (`activity_id TEXT NOT NULL REFERENCES "Activity"`, `enrollment_year INT NOT NULL CHECK (enrollment_year > 0)`, `PRIMARY KEY (activity_id, enrollment_year)`); index `(activity_id, published_at DESC)` on `"ActivityAnnouncement"` if missing.
- [ ] T010 Edit `D/activity_schema.sql` (part 3, permission, notifications, imports): insert the `activity.reports.view` permission ("View activity reports for the manager's department") with the next free `permission_id` (computed, not hard-coded) and `ON CONFLICT DO NOTHING`, then grant it to the `manager` role only in `"RolePermission"`; pre-flight check that no duplicate `(recipient_user_id, announcement_id)` exists, then `CREATE UNIQUE INDEX IF NOT EXISTS` on `"Notification"(recipient_user_id, announcement_id) WHERE announcement_id IS NOT NULL`; widen the `"ImportSession"` resource check to include `activities` (drop the constraint by name and re-add it inside a `DO` block that does nothing when `activities` is already allowed); `COMMIT;`.
- [ ] T011 Create `D/activity_schema_test.sql` (manual, never run by Docker init, style of `D/admin_schema_test.sql`): checks that every new column and index exists, that the permission exists and is granted to `manager` only, that `capacity` accepts NULL, that a second run of the migration succeeds, and that the `ImportSession` check accepts `activities`; and the fixture rows for the real-mode scope run: manager M2 (active `OrganizationMember` in the same organization as the demo activity, no `ActivityManage` row) and manager M3 (no membership, no link), created through the admin account flow first (the script only adds membership rows and documents the account creation).
- [ ] T012 Edit `D/README.md` (run order after `admin_schema.sql`, the new columns, the new permission code, the widened import check) and `D/docker-init/00-myhcmus.sh` (one more `$PSQL --dbname myHCMUS -f /myhcmus-db/activity_schema.sql` line and the final echo); do not edit `D/schema.sql`, any seed file or `D/schema_constraints_test.sql`.
- [ ] T013 Apply `D/activity_schema.sql` twice to the Docker database and run `D/activity_schema_test.sql`; record the output in `SPEC/pr-notes.md`. If Docker is not available, mark this task BLOCKED in a note under it and carry it to Phase 7 (T070) as the 006 feature did.

**Checkpoint (commit)**: `feat(db): add activity management contract and migration`

---

## Phase 2: Foundational (blocks every user story)

**Purpose**: Shared rules, types, access chain, fixtures, writers and client plumbing.

- [ ] T014 [P] Write `S/tests/unit/ActivityRules.test.ts` first: `validateDraft`, `publishReadiness`, `allowedTransitions`, `computeCancellationDeadline`, `nextConsecutiveSemester` cases from `SPEC/data-model.md` "Validation summary" (session start before end; registration opens before closes; limited capacity positive and unlimited has none; at most two consecutive semesters; scoring semester is one of them; waiting list only with exactly one session; minimum attended sessions 1 to the session count and revalidated when sessions change; online has a link, offline a location, hybrid both; BR-ACT-06 transitions; completed and cancelled terminal; deadline = earliest session start minus 72 hours, never after the latest session end, recalculated on any session change including start-only).
- [ ] T015 Implement `S/src/helper/activityRules.ts` (pure functions, no I/O) and `S/src/types/ManagerActivity.ts` (activity, session, input, patch, eligibility, announcement, notification outcome, row result types) and `S/src/types/ManagerReport.ts` (the three report shapes and the scope query), so T014 passes.
- [ ] T016 [P] Write `S/tests/unit/CsvWriter.test.ts` then implement `S/src/services/export/csvWriter.ts`: UTF-8 with BOM (`EF BB BF`), CRLF, quote a field containing a comma, quote or newline, double inner quotes, prefix a cell starting with `=`, `+`, `-` or `@` with a single quote, plain integers, ISO 8601 dates, a final `TOTAL` row helper, Vietnamese text round-trips (used by the T062 export and the T046 import template).
- [ ] T017 Edit `S/src/middleware/RequireAdminAccess.ts`: add `export const createRequireAccess = createRequireAdminAccess;` with a comment that manager routes use it (additive; no behavior change); extend the existing middleware test with one case showing a manager token passes `permission('activity.manage')` and is refused 403 for `permission('users.manage')`.
- [ ] T018 [P] Create `S/tests/helpers/managerWorld.ts` and `S/tests/helpers/managerActivityFake.ts`: in-memory store implementing the repository interfaces (written in T028 and later), and the fixture accounts from D-005: M1 manager in organization A and in `ActivityManage` for activity ACT-1; M2 manager in organization A but not in `ActivityManage` for ACT-1; M3 manager with no membership and no link; M4 manager of organization B; a student (eligible) and a student (ineligible faculty or year); an administrator; plus activities in every status, registrations (confirmed, waitlisted, cancelled, pending, rejected), attendance, participation and followers.
- [ ] T019 [P] Create `S/tests/helpers/managerContract.ts` (or extend `S/tests/helpers/openapiContract.ts`) with `assertMatchesContract` support for the new paths and a `assertFileResponse` helper that checks status, `Content-Type`, `Content-Disposition: attachment`, `Cache-Control: no-store` and the first bytes (`EF BB BF` for CSV, `%PDF-` for PDF).
- [ ] T020 [P] Edit `C/src/libs/backend-path.ts`: allow the prefixes `manager/activities`, `manager/organizations`, `manager/faculties`, `manager/reports`, `manager/imports` and the exact path `activities/{id}` (one segment) for the student read; extend `C/src/libs/backend-path.test.ts` so the scan covers `features/manager-*/services/*.service.ts` and fails for any `/manager/...` or `/activities/...` path not allowed.
- [ ] T021 [P] Edit `C/src/app/api/backend/[...path]/route.ts`: add `content-disposition` to `FORWARD_RESPONSE_HEADERS`; add a test (next to the existing forwarder test, or a new `route.test.ts`) that a binary body and `content-disposition`, `content-type` and `cache-control` pass through unchanged.
- [ ] T022 [P] Edit `C/src/libs/navigation.ts` and `C/src/libs/route-access.ts` (+ their tests): the manager item "Activity Management" (`/manager/activities`, UC-18) becomes live and an item "Activity Reports" (`/manager/reports`, UC-20) is added; `/manager/*` is allowed for `manager` only; student and administrator navigation unchanged.
- [ ] T023 [P] Create `C/src/mocks/db/manager-activities.ts` (organizations A and B, categories, semesters, faculties from existing mock data; activities in every status with sessions, versions and confirmed counts; registrations, attendance, participation; managers M1 to M4 as in T018) and extend `C/src/mocks/db/types.ts` with the failure switches `listManagerActivities`, `saveManagerActivity`, `publishManagerActivity`, `transitionManagerActivity`, `listAnnouncements`, `publishAnnouncement`, `viewManagerReport`, `exportManagerReport`, `importActivities` so tests can force error states.
- [ ] T024 [P] Create `C/src/features/manager-activities/types/index.ts` and `C/src/features/manager-reports/types/index.ts` with the domain types derived from `C/src/types/openapi.gen.ts` (no hand-written copy of contract shapes), and `C/src/libs/downloadFile.ts` (+ test): takes a response, reads the file name from `Content-Disposition`, saves the blob through a temporary object URL, and turns a non-2xx response into the shared `ApiError` from its JSON body.

**Checkpoint (commit)**: `feat(manager): add activity rules, csv writer and plumbing`

---

## Phase 3: User Story 1 - Create, publish and run activities (Priority: P1), UC-18

**Goal**: A manager lists, creates, edits, publishes and moves activities through their lifecycle, with scope, audit, concurrency and notices; a draft is never visible to students.

**Independent Test**: Sign in as a manager (mock or real), create a draft, break one rule and see the error with all fields kept, fix, publish, then move it to Ongoing and Completed; M2 and M3 are refused the writes; a student gets 404 for the draft and 200 once published.

### Tests for User Story 1 (write first, they must fail)

- [ ] T025 [P] [US1] Write `S/tests/integration/managerActivities.test.ts` (validated with `assertMatchesContract`): list scoped to the manager's organizations with `canManage`; create returns 201 + `ETag` and links M1 in `ActivityManage` in the same transaction; blank or invalid fields return 400 with `errors[]` and store nothing; unlimited capacity accepted with no number; waiting list with several sessions rejected; minimum attended sessions outside 1 to the session count rejected; more than two or non-consecutive semesters and scoring semester outside them rejected at publish (422 `NOT_PUBLISHABLE`, draft unchanged); BR-ACT-06 transitions and 409 `INVALID_TRANSITION` with `allowed[]`; `ACTIVITY_CLOSED` for completed and cancelled; capacity below confirmed count returns 409 `CAPACITY_CONFIRMATION_REQUIRED` and nothing changes, then with `confirmCapacityReduction` the excess most recently confirmed move to the front of the waiting list (waiting list enabled) or become cancelled (disabled, D-009) and are notified; session change recalculates `cancellationDeadline` (also a start-only change) and the request schema has no deadline field; stale `If-Match` returns 412 with the latest activity, missing returns 428; every write has an audit row with who, when, before and after; 405, 401, disabled account 403, missing permission 403, content type 415 in the documented order.
- [ ] T026 [P] [US1] Write `S/tests/integration/activityPublic.test.ts`: `GET /activities/{id}` returns 404 for a draft and for an activity never published that was cancelled, 200 for published, ongoing and completed for an eligible student, 404 for an ineligible student (faculty or enrollment year), 401 without a token; response validated against the contract.
- [ ] T027 [P] [US1] Write `S/tests/integration/managerLookups.test.ts`: `GET /manager/organizations` returns only the caller's active organizations (M3 gets an empty list), accepts `activity.manage` or `activity.reports.view`; `GET /manager/faculties` requires `activity.manage`; both contract-validated.
- [ ] T028 [US1] Write `S/tests/integration/managerAccessMatrix.test.ts` (activity rows): every operation of Phase 3 against anonymous, student, administrator, M1, M2, M3, M4; M2 (same organization, not linked) gets 403 on every write of ACT-1 and can read it; M3 and M4 get 404 on ACT-1 reads and writes and an audit row `access_denied`; a route-coverage scan fails when a router file under `S/src/routes/Manager*Route.ts` has an operation that is not in the matrix (extended in T053, T059 and T067).

### Implementation for User Story 1 (server)

- [ ] T029 [P] [US1] Write `S/tests/unit/ManagerActivityService.test.ts` (scope order, validation before state, audit payloads without secrets, notice outcome when notification creation fails: the edit stays committed and the outcome is `failed`, D-008).
- [ ] T030 [US1] Create `S/src/repositories/ManagerActivityRepository.ts`: `listForManager`, `getById` with sessions, eligibility, `confirmedCount`, scope lookups (`isMember(userId, organizationId)` using `ends_at IS NULL OR ends_at > now()`, `isLinked(userId, activityId)`), `create` (activity, sessions, eligibility years and faculties, `ActivityManage` row, `AuditLog` row in one transaction), `update` (compare `version`, replace sessions as a whole when present, recalculated `cancellation_deadline`, audit), `publish`, `transition`, `applyCapacityReduction` (one transaction: set capacity, move the excess most recently confirmed registrations to waitlisted before every current waitlisted row using decreasing `queue_sequence` values below the current minimum and renumber the queue when no value is free, or set them cancelled when the waiting list is disabled; audit), and `queueNotices` (after commit: one `Notification` per distinct student with a `confirmed` or `waitlisted` registration plus followers, with a pending email `NotificationDelivery`); repositories return plain typed values and existence checks come from the real result.
- [ ] T031 [US1] Create `S/src/services/ManagerActivityService.ts`: scope step before validation (organization member else 404; linked else 403 for writes; creation requires membership), field validation (`activityRules`), publish readiness, transition rules, capacity confirmation flow, version handling (412/428), audit on every write and on refusals (`access_denied`), notices after commit with the `notifications` outcome, `ACTIVITY_CLOSED` for terminal states.
- [ ] T032 [P] [US1] Create `S/src/repositories/ManagerLookupRepository.ts`, `S/src/services/ManagerLookupService.ts`, `S/src/controllers/ManagerLookupController.ts` and `S/src/routes/ManagerLookupsRoute.ts` (`/manager/organizations`, `/manager/faculties`; `anyPermission` for organizations).
- [ ] T033 [P] [US1] Create `S/src/repositories/ActivityPublicRepository.ts`, `S/src/services/ActivityPublicService.ts`, `S/src/controllers/ActivityPublicController.ts` and `S/src/routes/ActivityPublicRoute.ts` for `GET /activities/{activityId}` (visible statuses, faculty and enrollment-year eligibility from `ActivityEligibility` and `ActivityEligibleYear`, empty sets mean everyone; announcements embedded in T061); the student read uses the existing sign-in chain, not the manager chain.
- [ ] T034 [US1] Create `S/src/controllers/ManagerActivityController.ts` and `S/src/routes/ManagerActivitiesRoute.ts` with the middleware order method, token, account, `activity.manage`, content type, then the controller (`ETag` on responses, `If-Match` read helper shared with the admin controllers).
- [ ] T035 [US1] Edit `S/src/app.ts`: add `AppOptions` fields `managerActivityStore`, `managerLookupStore`, `activityPublicStore`, build the repository, service, controller and route chain by hand, mount `/api/v1/manager/activities`, `/api/v1/manager/organizations`, `/api/v1/manager/faculties` and `/api/v1/activities/:activityId`; run `npm test` in `S/` so T025 to T029 pass.

### Implementation for User Story 1 (client)

- [ ] T036 [P] [US1] Write `C/src/features/manager-activities/services/manager-activity.service.test.ts` and `C/src/mocks/handlers/manager-activities.test.ts` (mock mirrors the server: same status codes, same validation cases as T025 from one shared table of cases, `ETag` and `If-Match`, 412 returns the latest state, 403 and 404 for M2 and M3).
- [ ] T037 [US1] Create the services `C/src/features/manager-activities/services/manager-activity.service.ts` (real, through `libs/api-client.ts`), `mock.manager-activity.service.ts`, `manager-activity.service.factory.ts`, and the MSW handlers `C/src/mocks/handlers/manager-activities.ts` (register in the existing handler index); add the paths to the allowlist (T020 test must stay green).
- [ ] T038 [P] [US1] Create hooks `C/src/features/manager-activities/hooks/useManagerActivities.ts`, `useManagerActivity.ts`, `useManagerLookups.ts` using `useAsyncResource`, and a `zod` schema `C/src/features/manager-activities/mappers/activityForm.schema.ts` mirroring the server rules (the server stays the authority; messages are English).
- [ ] T039 [US1] Write `C/src/features/manager-activities/components/ActivityList.test.tsx` then create `ActivityList.tsx` and the page `C/src/app/(protected)/manager/activities/page.tsx`: paged table (title, status badge, dates, registrations against capacity, `canManage`), status filter, "Create activity" button; loading skeleton, empty state ("No activities yet" with Create), error with retry, 401 redirect, 403 forbidden state, axe.
- [ ] T040 [US1] Write `C/src/features/manager-activities/components/ActivityForm.test.tsx` then create `ActivityForm.tsx`, `SessionsEditor.tsx` and the pages `C/src/app/(protected)/manager/activities/new/page.tsx` and `C/src/app/(protected)/manager/activities/[activityId]/page.tsx` (Details and Sessions tabs): every UC-18 field, unlimited capacity toggle that drops the number with a visible note, the calculated cancellation deadline shown read-only, waiting-list control disabled with a reason when there is more than one session, field errors from `errors[]` mapped by path, every typed value kept after a failed save, pending state and no double submit, a 412 reloads the latest state with a message, loading, empty (no sessions: "Add a session"), error, 401, 403 and axe tests.
- [ ] T041 [US1] Create `C/src/features/manager-activities/components/LifecycleControls.tsx` and `CapacityConfirmDialog.tsx` (shared `ConfirmDialog`): Publish with the 422 reasons listed and the draft unchanged, transitions limited to `allowedTransitions` (cancel asks for confirmation), the 409 capacity confirmation showing `confirmedCount` and `excessCount` then resending with `confirmCapacityReduction`; tests for each outcome including the 409 `INVALID_TRANSITION` message.
- [ ] T042 [US1] Edit `C/src/mocks/db/manager-activities.ts` and handler wiring so the manager flow is complete in mock mode (create, edit, publish, transition, capacity reduction with the same excess rules as the server, notices counted); run `npx eslint .`, `npx tsc --noEmit`, `npm run test`, `npm run build` in `C/` and `npm test` in `S/`.

**Checkpoint (commit)**: `feat(manager): manage activities end to end (UC-18)`

---

## Phase 4: User Story 1, continued - Import activities (Priority: P1), UC-18 A11

**Goal**: A manager imports activities from a CSV or XLSX file: review per-row results, then confirm; valid rows become drafts together with one audit row each (D-012, D-013, D-014).

**Independent Test**: Download the template, upload 3 valid and 2 invalid rows, see the two reasons, confirm, find exactly 3 drafts and 3 audit rows, and see a second confirm refused.

### Tests for the import (write first)

- [ ] T043 [P] [US1] Write `S/tests/unit/ActivityImportValidators.test.ts`: every row error code from `SPEC/research.md` R16 (`REQUIRED`, `INVALID_VALUE`, `UNKNOWN_CATEGORY`, `UNKNOWN_SEMESTER`, `UNKNOWN_ORGANIZATION`, `ORGANIZATION_NOT_ALLOWED`, `INVALID_RANGE`, `RULE_VIOLATION`, `DUPLICATE_ROW`), header case-insensitivity, unknown columns ignored, empty `capacity` is unlimited, dates read as Vietnam time when they have no offset, and that each row uses the same `activityRules` functions as a manual create.
- [ ] T044 [P] [US1] Write `S/tests/integration/managerImports.test.ts` (contract-validated): upload returns 201 with per-row results and creates no activity; a file with an organization the manager is not a member of rejects that row; confirm creates only the valid rows as drafts, all in one transaction (force a failure on the last row and check nothing was created and the session is still `validated`), one `AuditLog` row per created activity, the creator linked in `ActivityManage`; a second confirm returns 409 `ALREADY_CONFIRMED` and creates nothing; another manager gets 404 for the session; DELETE cancels; empty, oversized, unreadable and non-CSV/XLSX files return 400 `UNSUPPORTED_FILE`; the template download is a CSV with BOM; `POST /admin/imports` with `resource=activities` is still refused for an administrator (`NOT_AVAILABLE`); extend `managerAccessMatrix.test.ts` rows for the five import operations.

### Implementation for the import

- [ ] T045 [US1] Create `S/src/services/import/validators/activities.ts`: row validation returning the shared `ImportRow` shape, calling `activityRules.validateDraft` and the organization membership check; no edit to the existing `users`, `user-role`, categories or criteria validators.
- [ ] T046 [US1] Create `S/src/services/ManagerImportService.ts`: calls the shared parsers (`S/src/services/import/parsers.ts`, same limits), the T045 validator and the existing `ImportSession` repository (new `activities` resource), review, `confirm` in one transaction through the `ManagerActivityRepository.create` method (one audit row per row, import id in `reason`), idempotent confirm, creator-only access, cancel; create `S/src/services/import/activitiesTemplate.ts` (header row plus one example row through `csvWriter`).
- [ ] T047 [US1] Create `S/src/controllers/ManagerImportController.ts` and `S/src/routes/ManagerImportsRoute.ts` (`/manager/imports`, `/:importId`, `/:importId/confirm`, `/templates/activities`; chain method, token, account, `activity.manage`, then the upload handler `S/src/middleware/ImportUpload.ts` reused unchanged); edit `S/src/app.ts` to mount `/api/v1/manager/imports`; confirm in `S/src/services/AdminImportService.ts` that `activities` stays unavailable (add nothing there; add a test line only).
- [ ] T048 [US1] Run `npm test` in `S/` so T043 and T044 pass.

### Client for the import

- [ ] T049 [P] [US1] Write `C/src/features/manager-activities/components/ActivityImportPage.test.tsx` and `C/src/mocks/handlers/manager-imports.test.ts` (upload, review with reasons, confirm, repeat confirm refused, template link, 401, 403, empty file message, error with retry, axe).
- [ ] T050 [US1] Edit `C/src/features/admin-users/components/ImportWizard.tsx` minimally and additively: new optional props (`resource`, `endpointBase`, `templateHref`, column help text) with defaults equal to today's behavior; the existing `ImportWizard.test.tsx` must stay green unchanged.
- [ ] T051 [US1] Create `C/src/features/manager-activities/services/manager-import.service.ts` (+ mock and factory), `C/src/mocks/handlers/manager-imports.ts` (same row rules as the server, shared case table with T043), the page `C/src/app/(protected)/manager/activities/import/page.tsx` using the wizard, and an "Import" button on `ActivityList.tsx`; add the paths to the allowlist.
- [ ] T052 [US1] Run the client gates (`npx eslint .`, `npx tsc --noEmit`, `npm run test`, `npm run build`) and the server gate.

**Checkpoint (commit)**: `feat(manager): import activities from csv or xlsx (UC-18 A11)`

---

## Phase 5: User Story 2 - Publish announcements (Priority: P2), UC-19

**Goal**: A manager publishes an announcement for an activity they manage; it appears on the student detail; notices are queued per recipient; a notice failure never undoes the announcement.

**Independent Test**: Publish an announcement on a seeded published activity as M1, read it back (manager list and student detail), check one notification per recipient, force a notification failure and check the announcement stays and Retry works; M2, M3 and administrator are refused.

### Tests for User Story 2 (write first)

- [ ] T053 [P] [US2] Write `S/tests/integration/managerAnnouncements.test.ts` (contract-validated): publish 201 with `notifications` outcome; blank title or message 400 with `errors[]`, nothing published; activity completed, cancelled or draft refused with an explanation (UC-19 A4); M2 and M3 refused (BR-ACT-11) with an `access_denied` audit row; list newest first and paged; exactly one notification per distinct Confirmed or Waitlisted registrant and follower, none for rejected or cancelled registrants; a forced notification failure leaves the announcement published, returns `status: failed`, and `.../notifications/retry` completes it once (no duplicate notifications, the unique index from T010); an audit row per announcement; extend `managerAccessMatrix.test.ts` rows for the three operations.
- [ ] T054 [P] [US2] Extend `S/tests/integration/activityPublic.test.ts`: the student detail embeds published announcements newest first and nothing for drafts.

### Implementation for User Story 2 (server)

- [ ] T055 [US2] Create `S/src/repositories/ManagerAnnouncementRepository.ts` (insert announcement and audit row in one transaction; list; recipients query; `createNotifications` idempotent through the unique index; outcome reads), `S/src/services/ManagerAnnouncementService.ts` (scope: linked through `ActivityManage`, validation, availability, then notices after commit with the `NotificationOutcome`), `S/src/controllers/ManagerAnnouncementController.ts` and `S/src/routes/ManagerAnnouncementsRoute.ts`; edit `S/src/app.ts` (option `managerAnnouncementStore`, mount under `/api/v1/manager/activities/:activityId/announcements`) and `S/src/repositories/ActivityPublicRepository.ts` (embed announcements); run `npm test` in `S/`.

### Implementation for User Story 2 (client)

- [ ] T056 [P] [US2] Write `C/src/features/manager-activities/components/AnnouncementsTab.test.tsx`, `C/src/mocks/handlers/manager-announcements.test.ts` and the service test: list, empty ("No announcements yet"), error with retry, create with blank text keeps the typed text and shows field errors, pending state and no double submit, success message, delivery-failure banner with Retry, 401, 403 (M2), axe.
- [ ] T057 [US2] Create `C/src/features/manager-activities/services/manager-announcement.service.ts` (+ mock, factory), `C/src/mocks/handlers/manager-announcements.ts`, `C/src/features/manager-activities/hooks/useAnnouncements.ts`, `AnnouncementsTab.tsx` and `AnnouncementForm.tsx`; wire the tab into `C/src/app/(protected)/manager/activities/[activityId]/page.tsx`; add the paths to the allowlist; run the client gates and the server gate.

**Checkpoint (commit)**: `feat(manager): publish activity announcements (UC-19)`

---

## Phase 6: User Story 3 - Statistics, reports and export (Priority: P3), UC-20

**Goal**: A manager sees three report areas for one activity or the department and a period, and downloads each as CSV or PDF with the same figures.

**Independent Test**: On the seed data compare every figure of each area for one activity and for the department with the SQL in `SPEC/quickstart.md`; download CSV and PDF and compare with the screen; stop the database and see an error, no file.

### Tests for User Story 3 (write first)

- [ ] T058 [P] [US3] Write `S/tests/unit/ManagerReports.test.ts`: counts per area from the fake data (confirmed, waitlisted, cancelled separate; pending and rejected in their own fields; attendance; verified participation; unverified excluded from awarded scores; bands from `S/src/helper/reportBands.ts`), period validation (`from` after `to`, over 366 days, missing dates), zero results, no estimates.
- [ ] T059 [P] [US3] Write `S/tests/integration/managerReports.test.ts` (contract-validated): the three areas for activity and department scope; M1 and M2 may read their department, M3 and M4 get 403 (department) or 404 (activity of another organization); `activity.reports.view` required (the administrator and students get 403); 400 for a bad period; a repository failure returns an error and no values; extend `managerAccessMatrix.test.ts` rows for the three reports and the three exports and make its route-coverage scan cover `ManagerReportsRoute.ts` and `ManagerExportRoute.ts`.
- [ ] T060 [P] [US3] Write `S/tests/unit/PdfReport.test.ts`: the buffer starts with `%PDF-`, contains the title, filters, generated time and totals text, a string with every Vietnamese diacritic is extractable, long tables break across pages with the header repeated, a missing font file raises a clear error; and `S/tests/integration/managerExport.test.ts` using `assertFileResponse`: CSV with BOM and English headers and a `TOTAL` row, PDF, both with `no-store`, attachment and `nosniff`; the file figures equal the JSON report for the same query; same permission and scope checks (403, 404 as the screen); a query failure returns 503 `EXPORT_FAILED` JSON and no file; a formula cell is written as text; the export writes no data and no audit row except `access_denied`.

### Implementation for User Story 3 (server)

- [ ] T061 [US3] Create `S/src/repositories/ManagerReportRepository.ts` (one aggregate query per area; activities counted by first session in the period, or `registration_opens_at` when there is no session; membership check for the department scope; add the indexes through `D/activity_schema.sql` only if `EXPLAIN` on the seed data shows a sequential scan above 3 seconds, otherwise record "not needed" in `SPEC/decisions.md`), `S/src/services/ManagerReportService.ts` (scope and permission, validation, then queries), `S/src/controllers/ManagerReportController.ts` and `S/src/routes/ManagerReportsRoute.ts` (`activity.reports.view`).
- [ ] T062 [US3] Create `S/src/services/export/pdfReport.ts` (pdfkit, fonts loaded from `S/assets/fonts/`, A4, title, filters block, generated time in Vietnam time, tables with repeated headers, totals, page numbers, metadata title only, no remote resources, the manager's name not printed) and `S/src/services/ManagerExportService.ts` (calls the same `ManagerReportService` method as the screen, builds the whole buffer before any header is sent, file name `activity-report-<area>-<scope>-<from>_<to>.<ext>` from ids and dates only), `S/src/controllers/ManagerExportController.ts` and `S/src/routes/ManagerExportRoute.ts` (`GET /manager/reports/{area}/export?format=csv|pdf`, `Cache-Control: no-store`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`); edit `S/src/app.ts` (options `managerReportStore`, mount `/api/v1/manager/reports`); run `npm test` in `S/`.

### Implementation for User Story 3 (client)

- [ ] T063 [P] [US3] Write `C/src/features/manager-reports/components/ManagerReportsView.test.tsx`, `ExportButtons.test.tsx`, `C/src/mocks/handlers/manager-reports.test.ts` and the service test: scope and period form (an end before the start shows a message and sends no request), three area tabs, tables and charts with totals, zero and empty state ("No activities in this period"), error with retry that clears earlier values, 401, 403 (M3), loading, axe; export buttons: pending and disabled while downloading, CSV and PDF success, download failure shows an error with retry and no file (UC-20 A7), and that no export control exists for a user without the permission.
- [ ] T064 [US3] Create `C/src/features/manager-reports/services/manager-report.service.ts` (+ mock, factory) including `downloadReport(area, format, query)` using `C/src/libs/downloadFile.ts`; the MSW handlers `C/src/mocks/handlers/manager-reports.ts` (JSON areas from the mock data with the same band logic; CSV built with the same rules as the server; PDF is one fixed small sample document, recorded as a limitation in `SPEC/pr-notes.md`); add the paths to the allowlist.
- [ ] T065 [US3] Create `C/src/features/manager-reports/hooks/useManagerReport.ts`, `ManagerReportsView.tsx`, `ReportScopeForm.tsx`, `ExportButtons.tsx` and the page `C/src/app/(protected)/manager/reports/page.tsx`, reusing the admin reports chart and table components (extract the shared part from `C/src/features/admin-reports/components/ReportsView.tsx` without restyling or changing its tests, or import it if already exported); run the client gates and the server gate.
- [ ] T066 [P] [US3] Create `SPEC/samples/manager-report-timing.ps1`: signs in as the demo manager and times the three report areas and the three exports for the department scope against the real server, printing seconds and failing above 3 (reports) or 5 (exports); mirror `src/specs/006-system-admin/samples/timing-check.ps1` and do not run it in CI.

**Checkpoint (commit)**: `feat(manager): activity reports with csv and pdf export (UC-20)`

---

## Phase 7: Polish and cross-cutting

**Purpose**: End-to-end verification, documentation, and the items that need Docker.

- [ ] T067 [P] Finish `S/tests/integration/managerAccessMatrix.test.ts`: all 23 operations against the seven callers, M2 and M3 fixtures for every activity write, and the route-coverage scan failing on any `S/src/routes/Manager*Route.ts` operation missing from the matrix; add `activity.reports.view` to the matrix header comment and to the permission list tests.
- [ ] T068 [P] Add a "no secrets in audit" test (`S/tests/integration/managerAudit.test.ts`): audit `before_values` and `after_values` of every manager write contain only the changed fields and no token, password or personal data beyond ids.
- [ ] T069 [P] Run the server timing check against the Docker database with `SPEC/samples/manager-report-timing.ps1` and record the numbers in `SPEC/pr-notes.md` (SC-005, SC-011). BLOCKED without Docker.
- [ ] T070 Run `SPEC/quickstart.md` section 3 in real mode (`docker compose up --build`, `/health`, UC-18, the import, UC-19, UC-20 with CSV and PDF, the M2 and M3 scope run) and record the results; remove the stale `node_modules` volume first (not `down -v`). BLOCKED without Docker; if blocked, list exactly what was not run in `SPEC/pr-notes.md`.
- [ ] T071 Compare each report figure with the SQL in `SPEC/quickstart.md` section 4 on the seed data, for one activity and for the department (SC-004); record the counts.
- [ ] T072 [P] Verify the registration and landing overlaps: `C/src/features/activities/*`, `GET /activities/landing` and any `/activities` operation another group added; check that a NULL `Activity.capacity` does not break the registration code paths (read their queries; no edits to their code); record findings in `SPEC/pr-notes.md` "Overlaps".
- [ ] T073 [P] Verify the admin import and reports still behave: run the existing admin import and report test suites unchanged, and the manual check "an administrator cannot import activities, admin user import still works"; record in `SPEC/pr-notes.md`.
- [ ] T074 [P] Accessibility and states sweep: every new screen has the loading, empty, error, 401, 403 and axe tests listed in the conventions; add any missing test; the forwarder test (T021) and the allowlist scan (T020) pass.
- [ ] T075 Update `SPEC/pr-notes.md` into the PR description: what was done, DB changes (columns, permission, widened import check), new dependency and font licence, Docker `node_modules` volume step, PDF mock limitation, overlaps with the registration, landing and admin groups, the student read (D-007), notice transactions (D-008), capacity-reduction fallback (D-009), the import row shape (D-013), and the post-merge checks; update `D/README.md` if anything changed since T012.
- [ ] T076 Run `/speckit-analyze`-style consistency pass by hand: every FR and SC has at least one task above, every operation of `SPEC/contracts/manager-api.md` is in `DOCS/openapi.yaml`, the server routes and the mock handlers; record gaps in `SPEC/decisions.md`.
- [ ] T077 Final gates: server `npm test`; client `npx eslint .`, `npx tsc --noEmit`, `npm run test`, `npm run build`; `git diff --check`; check the commit list is one line per phase; do not push until the real-mode run (T070) is done or its block is accepted by the user.

**Checkpoint (commit)**: `chore(manager): verify activity management end to end`

---

## Dependencies and execution order

- Phase 1 (T001a to T013) first; contract tasks T001 to T005 are sequential (same file); T006 and T007 are parallel with them; T008 to T010 are sequential (same file); T011 and T012 after T010.
- Phase 2 (T014 to T024) needs T005 (types) and T010 for the SQL-facing parts only; T014 before T015, T016 before its users; T017 before every server route; the client tasks T020 to T024 are parallel.
- Phase 3 (US1) needs Phase 2. Phase 4 (US1 import) needs Phase 3 (the repository `create` and the rules). Phase 5 (US2) needs Phase 3 (activities exist) and T033 (student detail). Phase 6 (US3) needs only Phase 2 plus the report fixtures from T018, so it can be built in parallel with Phases 4 and 5 by a second person.
- Phase 7 needs all stories.

## Parallel examples

- Phase 1: T006, T007 together while T001 to T005 are written.
- Phase 2: T014, T016, T018, T019, T020, T021, T022, T023, T024 together (different files).
- Phase 3: T025, T026, T027, T029 together; T032 and T033 together after T030; client T036 and T038 together.
- Phase 6: T058, T059, T060 together; T063 and T066 together.

## Implementation strategy

- **MVP**: Phases 1, 2 and 3 (US1 without import) give a working UC-18 in mock and real mode. Stop and demo there.
- **Increment 2**: Phase 4 (import) or Phase 5 (announcements), independent of each other.
- **Increment 3**: Phase 6 (reports and export); can run in parallel from the end of Phase 2.
- Each phase ends with its gates and one commit; the push happens once after Phase 7.
