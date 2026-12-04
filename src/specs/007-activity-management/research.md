# Research: Activity Management (007)

Every unknown from the plan, with the decision, the reason and the alternatives. No `NEEDS CLARIFICATION` remains. Amended 2026-12-01 for D-012 (import and export in scope): R11 and R15 changed, R16 to R19 added.

## R1 Where the manager endpoints live

- **Decision**: a new `/manager/*` family: `manager/activities`, `manager/activities/{id}/...`, `manager/reports/{area}` and `manager/reports/{area}/export`, `manager/imports`, `manager/organizations`, `manager/faculties`.
- **Rationale**: the contract has no manager operations; `/admin/*` is administrator-scoped by name and permission, and the spec says administrators are not changed. A separate family keeps the access matrix and the forwarder allowlist clear (`manager/` prefix).
- **Alternatives**: put them under `/activities` (collides with the student and landing group's paths); reuse `/admin/*` with permissions (mixes audiences, risk of exposing admin data).

## R2 Access middleware

- **Decision**: reuse `createRequireAdminAccess` unchanged (method, token, account, permission, `anyPermission`). Scope is a service-layer step after it. Export a second name `createRequireAccess` pointing at the same factory so manager routes do not read as admin code.
- **Rationale**: it already reads the database on every request and returns contract errors. It checks permission, not role name, which is what the constitution wants.
- **Alternatives**: copy it (duplication); put scope in middleware (needs the loaded activity, which belongs in the service).

## R3 Scope rules and which status code hides what (D-005)

- **Decision**:
  - Activity writes: load the activity; if the manager has no active `OrganizationMember` row for its organization, return **404** (existence hidden); if they have membership but no `ActivityManage` row, return **403 `FORBIDDEN`**.
  - Activity read and list: any activity in an organization where the manager has an active membership; each item has `canManage` (true when linked in `ActivityManage`).
  - Create: the organization must be one where the manager has an active membership (else 403); the server inserts the activity and the creator's `ActivityManage` row in one transaction.
  - Department report: active membership in the organization or **403**; activity report: activity in such an organization, else 404.
  - Every refusal after authentication writes an audit entry (`action: access_denied`).
- **Rationale**: membership is the department boundary; `ActivityManage` is the per-activity write grant. Hiding existence only across departments matches the spec ("403, or 404 where the contract hides existence").
- **Alternatives**: always 403 (leaks that another department's activity id exists); membership only (does not satisfy the fixture "in the department but not in ActivityManage").
- **Seed note**: the seed links `SEED-MANAGER` to every seeded activity and all seeded organizations. The two fixture managers are created in tests (fakes) and, for the real run, through the admin create-account flow plus an `OrganizationMember` row from `activity_schema_test.sql`. No seed file is rewritten.

## R4 New columns (additive migration `activity_schema.sql`)

- **Decision**: add to `Activity`: `second_semester_id INT NULL`, `scoring_semester_id INT NULL`, `topic TEXT NOT NULL DEFAULT 'neither'` (`a`/`b`/`neither`), `cancellation_deadline TIMESTAMPTZ NULL`, `waitlist_enabled BOOLEAN NOT NULL DEFAULT FALSE`, `min_attended_sessions INT NULL`, `version INT NOT NULL DEFAULT 1`, `updated_at`, and make `capacity` nullable (unlimited). Add to `ActivitySchedule`: `access_mode TEXT NOT NULL DEFAULT 'offline'` (`online`/`offline`/`hybrid`), `access_link TEXT NULL`, `capacity INT NULL`; make `location` nullable (online sessions). New table `ActivityEligibleYear(activity_id, enrollment_year)`.
- **Rationale**: `Activity.semester_id` stays as the first semester so existing readers keep working. Draft rows are incomplete, so the new columns are nullable and **publish readiness is a service check** (BR-ACT-02), not a column constraint. Existing rows keep valid values: `scoring_semester_id` is backfilled from `semester_id`, `cancellation_deadline` from 72 hours before the first session start, `access_mode = 'offline'`.
- **Alternatives**: a new `ActivityDraft` table (doubles the model); a JSON column for sessions (loses FKs and attendance links).
- **Unlimited capacity**: `capacity IS NULL` means unlimited. A CHECK keeps limited values positive. The existing `CHECK (capacity > 0)` allows NULL already, so only `NOT NULL` is dropped. Registration-group code that reads `capacity` must treat NULL as unlimited; listed in the PR as an overlap and covered by a test that the registration code path is not broken by a NULL (read-only check of its queries during implementation).
- **Eligible enrollment years**: stored and entered as enrollment years (for example 2024), never as year of study, because year of study changes over time (D-017). The UI label is "Enrollment year". Empty set means every year; empty faculty set means every faculty (as the seed has both faculties for all).

## R5 Concurrency

- **Decision**: `Activity.version`, returned as `ETag`, required as `If-Match` on `PATCH`, `publish` and `transitions`; a stale value gives **412** with the latest activity in the body, a missing header gives **428**, the same behavior as the admin config endpoints.
- **Rationale**: spec FR-019, existing pattern (`ServiceLink.version`, admin config).
- **Alternatives**: last write wins (rejected by the spec); row locks only (no user-visible message).

## R6 Cancellation deadline (D-001, BR-REG-19)

- **Decision**: the server computes `cancellation_deadline = earliest session start - 72 hours`, never after the latest session end; it is recomputed on every save that changes any session. The client shows it read-only. The request schema has no field for it.
- **Rationale**: the clarified rule (no override, start-only change recalculates). BR-REG-19 says "72 hours before the activity starts", so the first session start is the activity start.
- **Edge**: if the computed value is before the registration opening, it is still stored; publish readiness warns nothing, because students simply cannot cancel in a window that closed. If the computed value is earlier than "now" on a published activity, it stays as computed.
- **Alternatives**: a stored configurable default (the admin "system-wide policies" idea is `Proposed`, not built).

## R7 Capacity reduction (BR-ACT-13, D-005 effect on registration data)

- **Decision**: `PATCH` with a lower capacity than the confirmed count returns **409 `CAPACITY_CONFIRMATION_REQUIRED`** with `confirmedCount` and `excessCount`. The client shows a `ConfirmDialog`, then resends with `confirmCapacityReduction: true`. The server, in one transaction: updates capacity; moves the `excessCount` most recently confirmed registrations to waitlisted at the front of the queue **if the waiting list is enabled**, otherwise to cancelled (this is the only reading that keeps confirmed <= capacity when there is no waiting list); writes audit; then queues notices.
- **Rationale**: the rule text moves them to the waiting list "if enabled" and is silent otherwise. The fallback is recorded as D-009 for the team to confirm; it is not a spec change.
- **Locking rule (D-019)**: the capacity change takes `SELECT ... FOR UPDATE` on the activity row at the start of its transaction, and registering takes the same lock on the same row, so a registration cannot slip in between the count and the update. The repository method has a test that asserts the `FOR UPDATE` SQL, and `activity_schema_test.sql` has a manual two-session scenario. The registration code belongs to another group: T072 reads it and records the result; this feature does not edit it.
- **Registration table rules**: a waitlisted row needs `waitlisted_at` and a `queue_sequence` that is unique; "front of the queue" needs sequence numbers lower than all current waitlisted rows. The service takes the minimum existing `queue_sequence` and assigns decreasing numbers below it, keeping the most recent confirmed participant last among the displaced. If no sequence exists below 1, the repository renumbers the queue inside the same transaction. This is the one place the registration group's data is written; it is isolated in one repository method with its own tests.

## R8 Notices and announcements: transactions (D-008)

- **Decision**: two steps. Step 1 commits the business change (activity edit, or announcement row) with its audit entry. Step 2, after commit, inserts one `Notification` per recipient plus a pending `NotificationDelivery` (email) row in a second transaction. Step 2 failing never rolls back step 1; the response carries `notifications: { status: 'queued' | 'failed', recipientCount, failedReason? }` and HTTP 201/200 as normal. A retry operation (`POST .../announcements/{id}/notifications/retry`) repeats step 2 and is idempotent.
- **Rationale**: UC-19 A6 and spec FR-017/FR-033 require the change to survive a notification failure. `schema.sql` says notification creation "must commit with the business event", which describes registration events; the spec for this feature chooses the opposite on purpose, so the exception is recorded.
- **Idempotency**: a partial unique index on `Notification(recipient_user_id, announcement_id)` where `announcement_id IS NOT NULL` makes a retry safe. For activity-change notices there is no announcement row; a notice is keyed by `(recipient_user_id, activity_id, type, created_at bucket)` and the retry is not offered for them (they are reported only).
- **Recipients**: students with a registration in `confirmed` or `waitlisted` status, plus followers, each person once. Rejected and cancelled registrants get nothing. Email sending itself is not in this release (rows stay `pending`); same as the existing notification design.
- **Alternatives**: one transaction (violates A6); a job queue (new infrastructure, no benefit at this size).

## R9 Publish readiness and lifecycle

- **Decision**: `helper/activityRules.ts` holds pure functions: `validateDraft` (field rules for save), `publishReadiness` (BR-ACT-02, A15, A16, session rules), `allowedTransitions` (BR-ACT-06). `PATCH` validates field rules; `publish` also runs readiness and returns **422 `NOT_PUBLISHABLE`** with an `errors[]` list and leaves the draft unchanged. Invalid transition returns **409 `INVALID_TRANSITION`** with `allowed[]`.
- **Rationale**: keeps rules testable without a database, and gives the client the same error shape the admin features use.
- **Edge decisions**: consecutive semesters means `second_semester_id` is the semester that directly follows the first by `starts_at` order; a scoring semester must equal one of the two. Completed and cancelled activities reject every edit (409 `ACTIVITY_CLOSED`). Editing a published or ongoing activity may not change the organization. Moving to **cancelled** also queues notices.
- **Alternatives**: DB triggers (hidden logic, hard to test).

## R10 Student reads (D-007)

- **Decision**: two read-only operations, `GET /activities/{activityId}` (published, ongoing or completed activity visible to the caller; drafts and cancelled-before-publish give 404; eligibility by faculty and enrollment year; announcements embedded newest first) and nothing else. List, landing and registration remain with their owners.
- **Rationale**: it is the smallest surface that lets "a draft is never visible to students" and "the announcement appears on the detail page" be tested end to end, and it is needed by BR-ACT-15. The landing 404 is left alone.
- **Risk**: another teammate may already be building this path. Recorded in `pr-notes.md` as the first overlap to check; if they merge theirs first, ours is dropped and the manager pages stay unchanged.
- **Alternatives**: no student read (acceptance criteria untestable); full student list and filters (out of scope, belongs to registration/landing).

## R11 Reports (UC-20)

- **Decision**: three report areas, one operation each, like the admin reports: `GET /manager/reports/activities`, `/registrations`, `/training-scores`, all with `scope=activity|department`, `activityId`, `organizationId`, `from`, `to`. Definitions:
  - **Activities area**: total activities (first session in the period; activities without a session by `registration_opens_at`), status breakdown, session count, and a per-activity breakdown for the department scope.
  - **Registrations area**: `confirmed`, `waitlisted`, `cancelled` as separate counts, never summed; `pending_approval` and `rejected` in their own fields; attendance (`attended`, `absent`); verified participation (rows in `Participation`).
  - **Training-scores area**: distribution of verified awards in the fixed bands of `helper/reportBands.ts`, students per band.
  - The period must have `from <= to`, at most 366 days; both required.
- **Rationale**: UC-20 step 4 ("excluding unverified results"); one area per export (R17) and the same bands as the admin report keep the screens consistent.
- **Performance**: single aggregate queries per area with indexes on `Registration(activity_id)` (exists through UNIQUE) and `ActivitySchedule(activity_id)` (added if missing); target well under 3 seconds for about 100 activities.
- **Alternatives**: one summary operation (cannot export one area at a time, and a failed measure blocks the others); materialized views (overkill).

## R12 Permissions

- **Decision**: `activity.reports.view` (new, manager only, D-006) guards `manager/reports/*` and the exports. `activity.manage` also guards `manager/imports`. `activity.manage` guards activities and announcements. `manager/organizations` and `manager/faculties` accept either (`anyPermission`). The manager role gets the new code in the migration with `ON CONFLICT DO NOTHING`, and `permission_id` is taken from the next free id above the existing ones (not hard-coded).
- **Rationale**: spec FR-004; `reports.view` stays administrator-only.

## R13 Client design

- **Decision**: new features `manager-activities` and `manager-reports` with services from `*.service.factory.ts`, real and mock (MSW) implementations; `react-hook-form` + `zod` for the form with a field-error map from the server `errors[]`; `Dialog`/`ConfirmDialog` for confirmations; draft values are never reset on a failed save. Routes: `/manager/activities`, `/manager/activities/new`, `/manager/activities/[activityId]` (tabs: Details, Sessions, Announcements), `/manager/reports`. Navigation item "Activity Management" (UC-18) goes live and "Activity Reports" (UC-20) is added; route access allows `manager` only for `/manager/*`. Charts reuse the admin reports component(s); if they are admin-specific, extract the shared part without restyling.
- **Alternatives**: wizard-style multi-step form (more states to test, no spec need).

## R14 Mock fidelity and forwarder

- **Decision**: MSW handlers use the same validation helpers shape as the server (a client copy of the rules, kept equal by a shared table of cases in both test suites) and the same status codes; every new service path is added to `backend-path.ts`, and the existing scan test extends to `features/manager-*/services/*.service.ts`.
- **Rationale**: two defects in the last feature came from a missing allowlist entry and a mock that was looser than the server.

## R15 New dependencies, env vars, Docker

- **Decision**: one runtime dependency, `pdfkit` 0.21.0, and one font file set (see R17 and the plan's Technical Context); no new env vars. Docker init gets one extra line applying `activity_schema.sql`; compose and env files unchanged. Because `node_modules` is a named volume, teammates must remove it once (the `csv-parse` crash seen in the last feature came from exactly this).

## R16 Activity import (UC-18 A11, D-012, D-013, D-014)

- **Decision**: the manager import is its own resource (D-015). It stores sessions in the shared `ImportSession` table through its own `ManagerImportRepository` (resource always `activities`, creator-scoped queries), imports the parsers (`csv-parse`, `read-excel-file`, same limits: 2 MB, 5,000 rows, 20 columns) and `ImportUpload.ts` as libraries without editing them, and has its own `ManagerImportService`, `ManagerImportController` and `ManagerImportsRoute`. On confirm it re-validates and creates every valid row in **one transaction** through the same repository methods `ManagerActivityService.create` uses; one `AuditLog` row per created activity, `action: import_create`, with the import id in `reason`. The upload still carries a `resource` field (the shared reader requires it); the manager route accepts only the value `activities`.
- **Row shape** (D-013): `title`, `organizationId`, `categoryId`, `topic`, `semesterId`, `secondSemesterId?`, `scoringSemesterId`, `registrationOpensAt`, `registrationClosesAt`, `capacity` (empty = unlimited), `waitlistEnabled`, `sessionStartsAt`, `sessionEndsAt`, `accessMode`, `location?`, `accessLink?`, `description?`, `eligibleEnrollmentYears?`, `eligibleFacultyIds?`, `minAttendedSessions?`. List values (enrollment years, faculty ids) are separated by semicolons. Header names are lowercase, case-insensitive, unknown columns ignored (the admin rule). Test vectors: `SPEC/samples/import-vectors.csv` with the expected results in `SPEC/samples/rule-cases.json` (D-021). Dates are ISO 8601 with offset or `YYYY-MM-DD HH:mm` read as Vietnam time.
- **Row errors**: `REQUIRED`, `INVALID_VALUE`, `UNKNOWN_CATEGORY`, `UNKNOWN_SEMESTER`, `UNKNOWN_ORGANIZATION`, `ORGANIZATION_NOT_ALLOWED` (not a member), `INVALID_RANGE`, `RULE_VIOLATION` (semesters, waiting list, minimum sessions, online link, offline location), `DUPLICATE_ROW` (same title, organization and start in the file). Messages are English and name the column.
- **Atomicity**: the confirm step creates all valid rows or none; if one insert fails, the transaction rolls back, the session stays `validated` and the manager can retry. Invalid rows were already rejected at review, so they are never partly applied.
- **Idempotency**: confirm sets the session to `confirmed` in the same transaction; a second confirm returns 409 `ALREADY_CONFIRMED` and creates nothing.
- **Ownership**: a session may be read, confirmed or cancelled only by the manager who created it (404 for others). The admin routes refuse such sessions with 403 `FORBIDDEN` through a guard in `AdminImportController.ts` (D-015); the admin controller checks permission by resource only and has no creator check, so without the guard any holder of a mapped permission could read another manager's rows.
- **Template**: `GET /manager/imports/templates/activities?format=csv` returns the header row and one example row; the CSV uses the same BOM and escaping helper as the export. Only CSV is offered as a template, because `read-excel-file` reads XLSX but cannot write it and adding a writer would be a second new dependency. Upload still accepts CSV and XLSX.
- **Alternatives**: adding `activities` to the admin `ImportResource` and `IMPORT_PERMISSION` (rejected by D-015: it would let any `activity.manage` holder reach other managers' sessions through `/admin/imports/{id}`); a second table for manager sessions (more migration for no gain).

## R17 Report export, CSV and PDF (UC-20 A6/A7, D-012)

- **Decision**: `GET /manager/reports/{area}/export?format=csv|pdf` (area: `activities`, `registrations`, `training-scores`) with the same query parameters as the screen. `ManagerExportService` calls the same `ManagerReportService` method the screen uses, so figures cannot differ; then renders. The whole file is built in memory before any header is sent, so a failure gives a normal JSON error (503 or the usual 4xx) and never a half file. Headers: `Cache-Control: no-store`, `Content-Disposition: attachment; filename="activity-report-<area>-<scope>-<from>_<to>.<ext>"` (ASCII only, from ids and dates), `X-Content-Type-Options: nosniff`, `Content-Type: text/csv; charset=utf-8` or `application/pdf`. Same chain as the screen: method, token, account, `activity.reports.view`, scope, validation.
- **CSV**: UTF-8 with BOM (`EF BB BF`), CRLF line endings, English headers per area (for example `activity_id,title,status,confirmed,waitlisted,cancelled`), every field quoted when it contains a comma, quote or newline, and a cell starting with `=`, `+`, `-` or `@` prefixed with a single quote so a spreadsheet does not run it. Numbers are plain integers, dates ISO 8601. Totals are a last row labelled `TOTAL`.
- **PDF**: A4, title (area and scope name), a filters block (scope, period, generated time in Vietnam time and the signed-in manager's name is **not** printed), the table(s) with the same columns as the screen and a totals row, page numbers, fonts Noto Sans Regular and Bold embedded from `src/server/assets/fonts/`. Long tables break across pages with the header repeated. `pdfkit` `info` metadata holds the title only. No images, no remote resources.
- **Failure paths**: unreadable font file, render error or query error gives a logged 500/503 JSON error with a request-safe message; the client shows an error with retry (A7) and nothing is saved. Export is read only and writes no audit row except `access_denied` on refusal.
- **Alternatives**: client-side PDF (cannot be trusted to match the server query, the request says server-generated); streaming (a mid-stream failure produces a partial file, rejected by FR-055).

## R18 Forwarder and client download

- **Decision**: the `/api/backend` forwarder already passes binary bodies and `content-type`, `cache-control`; it must also forward `content-disposition` (one entry in its response header allowlist) and `libs/backend-path.ts` must allow `manager/reports/*/export`, `manager/imports` and the template path. The client downloads with the shared API layer's blob path (a small `downloadReport` helper in `features/manager-reports`), reads the file name from `Content-Disposition`, creates a temporary object URL and clicks a link; a non-2xx response is read as the JSON error. A test covers the forwarder keeping the header and the bytes.
- **Mock limitation**: MSW returns a CSV built from the mock figures (same writer logic as the server, kept in step by shared test cases) and a **fixed small PDF** (a static document that says it is sample data). This is recorded in `pr-notes.md`; real mode is the only place the PDF content is checked.

## R19 Fonts and Vietnamese text

- **Decision**: Noto Sans (SIL OFL 1.1) Regular and Bold; Vietnamese needs Latin Extended Additional plus combining marks, which this family covers. A unit test renders a string with all Vietnamese diacritics and checks the text is extractable from the PDF content (the font is embedded as a subset, so the text layer keeps the characters). The font files and `OFL.txt` are added in the implementation, not in this planning step.
- **Alternatives**: Roboto (Apache 2.0, also fine, but Noto Sans has the wider coverage and the OFL is simpler to ship); the built-in PDF fonts (no Vietnamese).
