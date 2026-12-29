# Contract Plan: Manager Activity API (007)

This is the plan for the change to `docs/api/openapi.yaml` (1.4.0 to **1.5.0**, minor, additive) and `docs/api/openapi-changes.md`. The YAML is the source of truth; this file lists what goes into it. Base path `/api/v1`, envelope `{ success, data }`, errors `ErrorResponse { success, code, message, errors[] }`, bearer token.

Check order on every `/manager/*` operation: method (405) → token (401) → account (403 `ACCOUNT_DISABLED`, `PASSWORD_CHANGE_REQUIRED`) → permission (403 `FORBIDDEN`) → content type (415, middleware) → organization or activity scope (404 or 403, service) → validation (400) → state (409/412/422).

## Operations

| # | Method and path | Permission | UC | Success | Notes |
|---|---|---|---|---|---|
| 1 | `GET /manager/activities` | `activity.manage` | UC-18 | 200 | paged; `status`, `organizationId`, `q` filters; items carry `canManage` |
| 2 | `POST /manager/activities` | `activity.manage` | UC-18 | 201 + `ETag` | creates a draft; `organizationId` must be one of the manager's |
| 3 | `GET /manager/activities/{activityId}` | `activity.manage` | UC-18 | 200 + `ETag` | full detail with sessions, eligibility, `confirmedCount`, `allowedTransitions` |
| 4 | `PATCH /manager/activities/{activityId}` | `activity.manage` | UC-18 | 200 + `ETag` | `If-Match`; partial fields; sessions replaced as a whole when present; `confirmCapacityReduction` |
| 5 | `POST /manager/activities/{activityId}/publish` | `activity.manage` | UC-18 | 200 + `ETag` | `If-Match`; 422 `NOT_PUBLISHABLE` leaves the draft unchanged |
| 6 | `POST /manager/activities/{activityId}/transitions` | `activity.manage` | UC-18 | 200 + `ETag` | body `{ to: "ongoing" \| "completed" \| "cancelled" }`, `If-Match` |
| 7 | `GET /manager/activities/{activityId}/announcements` | `activity.manage` | UC-19 | 200 | newest first, paged |
| 8 | `POST /manager/activities/{activityId}/announcements` | `activity.manage` | UC-19 | 201 | body `{ title, message }`; response includes `notifications` outcome |
| 9 | `POST /manager/activities/{activityId}/announcements/{announcementId}/notifications/retry` | `activity.manage` | UC-19 | 200 | idempotent re-run of notice creation |
| 10 | `GET /manager/reports/activities` | `activity.reports.view` | UC-20 | 200 | `scope`, `activityId`, `organizationId`, `from`, `to` |
| 10b | `GET /manager/reports/registrations` | `activity.reports.view` | UC-20 | 200 | same parameters; registrations, attendance, verified participation |
| 10c | `GET /manager/reports/training-scores` | `activity.reports.view` | UC-20 | 200 | same parameters; distribution by band |
| 10d | `GET /manager/reports/{area}/export` (three paths: `activities`, `registrations`, `training-scores`) | `activity.reports.view` | UC-20 A6/A7 | 200 file | `format=csv\|pdf` plus the same parameters as the screen; `text/csv; charset=utf-8` or `application/pdf`; `Cache-Control: no-store`; `Content-Disposition: attachment`; errors as JSON; read only |
| 11 | `GET /manager/organizations` | `activity.manage` or `activity.reports.view` | UC-18, UC-20 | 200 | the manager's own active organizations only |
| 12 | `GET /manager/faculties` | `activity.manage` | UC-18 | 200 | read-only list for the eligibility select |
| 13 | `GET /activities/{activityId}` | any signed-in student | UC-18, UC-19 | 200 | student read (D-007): visible statuses only, eligible only, announcements embedded; 404 otherwise |
| 14 | `POST /manager/imports` | `activity.manage` | UC-18 A11 | 201 | multipart `file` (CSV or XLSX, 2 MB, 5,000 rows); form field `resource` must equal `activities` (any other value is 400 `VALIDATION_FAILED`); validates, stores a review session, creates nothing |
| 15 | `GET /manager/imports/{importId}` | `activity.manage` | UC-18 A11 | 200 | review: valid and invalid rows with reasons; creator only |
| 16 | `POST /manager/imports/{importId}/confirm` | `activity.manage` | UC-18 A11 | 200 | creates all valid rows as drafts in one transaction, one audit row each; 409 `ALREADY_CONFIRMED` on repeat |
| 17 | `DELETE /manager/imports/{importId}` | `activity.manage` | UC-18 A11 | 204 | cancels the review session; creates nothing |
| 18 | `GET /manager/imports/templates/activities` | `activity.manage` | UC-18 A11 | 200 file | `format=csv`; header row plus one example row; UTF-8 with BOM |

Already in the contract and reused unchanged: `GET /activity-categories`, `GET /semesters`.

Not in this release (no operation, no control): announcement edit and manual cancellation deadline. Activity import and report export (CSV and PDF) are in (D-012). The admin operations under `/admin/imports` and the `ImportResource` enum are not changed; the manager import is a separate family and its sessions are refused on every `/admin/imports/*` operation with 403 `FORBIDDEN` (not 404). On `/manager/imports/*` a session is visible only to its creator (404 for any other manager, including one in the same department).

(Superseded, see the 1.6.0 additions below.) Total new operations: 23 (22 manager: 6 activity, 3 announcement, 3 report, 3 export, 2 lookup, 5 import; plus 1 student read).

## Schemas (names)

`ManagerActivitySummary`, `ManagerActivity`, `ManagerActivityInput` (create), `ManagerActivityPatch`, `ActivitySession`, `ActivitySessionInput`, `ActivityEligibility { enrollmentYears[], facultyIds[] }`, `ActivityTransitionRequest`, `ActivityAnnouncement`, `ActivityAnnouncementInput`, `NotificationOutcome { status, recipientCount, failedReason? }`, `ManagerActivitiesReport`, `ManagerRegistrationsReport`, `ManagerTrainingScoresReport`, `ReportScopeQuery`, `ManagerImportSession`, `ManagerImportRow`, `ManagerOrganization`, `ManagerFaculty`, `StudentActivityDetail`.

Key fields of `ManagerActivity`: `activityId`, `organizationId`, `title`, `description`, `categoryId`, `topic` (`a|b|neither`), `semesterId`, `secondSemesterId?`, `scoringSemesterId`, `eligibility`, `registrationOpensAt`, `registrationClosesAt`, `cancellationDeadline` (read-only, calculated), `waitlistEnabled`, `capacity` (`null` = unlimited), `minAttendedSessions?`, `sessions[]`, `status`, `confirmedCount`, `canManage`, `version`, `createdAt`, `updatedAt`. A session has `sessionId?`, `startsAt`, `endsAt`, `accessMode`, `location?`, `accessLink?`, `capacity?`.

Report responses (all counts are integers, nothing is estimated): every area returns `scope`, `period { from, to }` and its own figures. `activities`: `totals { activities, sessions }`, `byStatus{}`, `breakdown[]` per activity for the department scope. `registrations`: `registrations { confirmed, waitlisted, cancelled, pendingApproval, rejected }`, `attendance { attended, absent }`, `participation { verified }`, `breakdown[]`. `training-scores`: `verifiedAwards`, `distribution[ { band, students } ]`.

Export files: column names are the field names above in snake case, English; the last row is `TOTAL`. The PDF has the title, the filters, the generated time, the tables and the totals.

## Error codes added

`NOT_PUBLISHABLE` (422), `INVALID_TRANSITION` (409), `CAPACITY_CONFIRMATION_REQUIRED` (409, with `confirmedCount`, `excessCount`), `ACTIVITY_CLOSED` (409), `PRECONDITION_FAILED` (412, existing, body carries the latest activity), `PRECONDITION_REQUIRED` (428, existing), `ALREADY_CONFIRMED` (409), `UNSUPPORTED_FILE` (400, existing import code), `EXPORT_FAILED` (503, JSON, no file), `VALIDATION_FAILED` (400, existing, `errors[]` has `{ field, message }` with paths such as `sessions[1].endsAt`). 404 for another department's activity; 403 `FORBIDDEN` when in the department but not linked.

## Client screens (UI contract)

| Screen | Route | UC | Endpoints | Loading | Empty | Error | 401 / 403 |
|---|---|---|---|---|---|---|---|
| Activity list | `/manager/activities` | UC-18 | 1, 11 | skeleton table | "No activities yet" with Create | retry | sign-in redirect / forbidden state |
| Activity form (create, edit) | `/manager/activities/new`, detail "Details" and "Sessions" tabs | UC-18 | 2, 3, 4, 11, 12, `/activity-categories`, `/semesters` | skeleton form | no sessions: "Add a session" | field errors kept; banner for server failure; 412 reloads latest with a message | same |
| Lifecycle and publish | detail header | UC-18 | 5, 6 | button pending | n/a | 422 lists reasons; 409 shows allowed states | same |
| Capacity confirmation | `ConfirmDialog` | UC-18 | 4 | pending | n/a | 409 shows counts | same |
| Announcements | detail "Announcements" tab | UC-19 | 7, 8, 9 | skeleton list | "No announcements yet" | text kept; delivery failure banner with Retry | same |
| Activity import | `/manager/activities/import` | UC-18 A11 | 14-18, 11 | upload pending, review skeleton | file with no rows: message and re-upload | row errors listed per row; whole-file errors as a banner; confirm failure keeps the session | same |
| Activity reports (three area tabs) | `/manager/reports` | UC-20 | 10, 10b, 10c, 1, 11 | skeleton cards and chart | zero state "No activities in this period" | error with retry, values cleared | same |

Every mutation shows pending state, disables its button, and shows success or error. Each report area has two export buttons (CSV, PDF) calling operation 10d; they show a pending state, disable while downloading, and on failure show an error with retry (UC-20 A7). Each screen has an axe check.

## Contract 1.6.0 additions (2026-12-02, D-046 to D-060)

| # | Method and path | Permission | UC | Success | Notes |
|---|---|---|---|---|---|
| 26 | `GET /manager/activities/{activityId}/attachments` | `activity.manage` | UC-18 | 200 | in-scope read; items split by `inline` |
| 27 | `POST /manager/activities/{activityId}/attachments` | `activity.manage` | UC-18 | 201 | multipart `file` and `inline`; 400 `VALIDATION_FAILED` (type, signature mismatch), 413 over 10 MB, 409 `ATTACHMENT_LIMIT` over 10 downloadable files or 20 inline images (D-063); write scope |
| 28 | `GET /manager/activities/{activityId}/attachments/{attachmentId}` | `activity.manage` | UC-18 | 200 binary | any status; `Content-Disposition`, `nosniff`, `no-store` |
| 29 | `DELETE /manager/activities/{activityId}/attachments/{attachmentId}` | `activity.manage` | UC-18 | 204 | soft delete, audited; write scope |
| 30 | `GET /activities/{activityId}/attachments/{attachmentId}` | signed-in, no permission | UC-18 | 200 binary | visible status and eligible, else 404; serves files and inline images alike (D-073); `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` |
| (existing) | `GET`, `POST /admin/organizations/{organizationId}/members`, `DELETE /admin/organizations/{organizationId}/members/{membershipId}` | `users.manage` | UC-29 | 200, 201, 200 | implemented by this feature; `scopeLevel` required on assign, 400 when it does not match the organization type |

Changed (no new operation): manager activity create, update and read and the student read carry `descriptionDoc` (`RichDocument`); announcement create and reads carry `bodyDoc`; `description` and `body` in responses are the plain-text copies. `GET /manager/organizations` returns every organization in scope with `scopeLevel`, `parentOrganizationId`, `via`, and a `summary`. New schemas: `RichDocument`, `ActivityAttachment`, `ActivityAttachmentListResponse`. New error codes: `ATTACHMENT_LIMIT`, `ATTACHMENT_IN_USE` (409, deleting an inline image used by a published description or an announcement, D-079). Upload and delete on a Completed or Cancelled activity give 409 `INVALID_STATE` (D-077).

Total in this feature after 1.6.0: 30 operations (25 plus 5), plus the 3 admin membership operations implemented.

`Organization.parentOrganizationId` (read only) is shown by the admin "Organization managers" screen (D-083). No operation sets it.
