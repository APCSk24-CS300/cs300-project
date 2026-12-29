# Contract: Administration API (delta to `docs/api/openapi.yaml`)

Base path `/api/v1`. Envelope: `{ success: true, data }` and `ErrorResponse { success: false, code, message, errors[] }`. Single-resource responses carry `ETag: "<version>"`; mutations accept `If-Match` (stale value returns `412 PRECONDITION_FAILED`). All operations below already exist in v1.2.0 unless marked **NEW** or **CHANGE**. Per constitution Principle II these edits go into `docs/api/openapi.yaml` and `openapi-changes.md` first, with a version bump (proposed 1.3.0).

## 1. Operations used (all require a bearer token)

| Area | Operations | Permission | UC |
|---|---|---|---|
| Users | `GET/POST /admin/users`, `GET/PATCH /admin/users/{userId}`, `PATCH .../academic-info`, `PUT .../role`, `PATCH .../status`, **NEW** `POST .../temporary-password` | `users.manage` | UC-29 |
| Faculties | `GET /admin/faculties` | `users.manage` | UC-29 |
| Roles and permissions | `GET /admin/roles`, `GET/PUT /admin/roles/{roleId}/permissions`, `GET /admin/permissions` | `roles.manage` | UC-29 |
| Categories | `GET/POST /admin/activity-categories`, `PATCH/DELETE .../{categoryId}` | `criteria.manage` | UC-30 |
| Criteria | `GET/POST /admin/score-criteria`, `GET/PATCH/DELETE .../{criteriaId}` | `criteria.manage` | UC-30 |
| Policy versions | `GET/POST .../policy-versions`, `POST .../{versionId}/activate`, `POST .../{versionId}/preview` | `criteria.manage` | UC-30 |
| Imports | `POST /admin/imports`, `GET/DELETE /admin/imports/{importId}`, `POST .../confirm` | by `resource`: `users`, `user-role` → `users.manage`; `score-criteria`, `activity-categories` → `criteria.manage` | UC-29, UC-30 |
| Audit | `GET /admin/audit-logs` | `audit.read` | UC-29, UC-30 |
| Reports | `GET /admin/reports/{overview,activities,registrations,training-scores}` | `reports.view` | UC-31 |
| Semester lookup | `GET /admin/semesters` | `criteria.manage` or `reports.view` | UC-30, UC-31 |
| Organization lookup | `GET /admin/organizations` (read-only) | `users.manage` or `reports.view` | UC-31 |

Not used: `/admin/services` (done), the write and membership operations of `/admin/organizations*` (out of scope), `GET /admin/users/{userId}/academic-info` flows beyond the wizard.

## 2. Contract changes (map to spec API gaps)

| ID (spec) | Change | Kind |
|---|---|---|
| API-GAP-01 | Type the responses of `GET /admin/reports/activities` and `/registrations` (see section 4); keep `overview` and `training-scores` as is, add `bands` semantics to `training-scores.distribution` (fixed bands, section 4). | CHANGE |
| API-GAP-02 | Document import column templates per resource (section 5); `ImportRowResult.errors[].code` list. | CHANGE |
| API-GAP-03 | `PUT .../role` and `PATCH .../status` add `409` with `code` `SELF_PROTECTION` or `LAST_ADMINISTRATOR`. | CHANGE |
| API-GAP-04 | `ActivityCategory.activityCount` (readOnly); `ImportSession.impact { affectedSemesters[], affectedRecords }`; `ScoreCriterion.awardCount` (readOnly). | NEW fields |
| API-GAP-05 | `DELETE .../activity-categories/{categoryId}` adds `409 CATEGORY_IN_USE`. | CHANGE |
| API-GAP-06 | `POST /admin/users` adds `initialPassword` (min 8, see 003 GAP-C) and `400 ROLE_POLICY_VIOLATION` (GAP-H); `Profile.mustChangePassword` (GAP-M); `403 ACCOUNT_DISABLED` and `403 PASSWORD_CHANGE_REQUIRED` in `ErrorResponse` codes (GAP-N, GAP-M); `Profile.role` nullable (GAP-O). Some may already be handled by the auth group; confirm before editing. | CHANGE |
| API-GAP-07 | Document permission codes `users.manage`, `roles.manage`, `audit.read` next to `criteria.manage` and `reports.view` (permission map in section 1). | CHANGE (docs only) |
| new (Clarification Q2) | `ImportSession.result.credentials[]` (`rowNumber`, `userId`, `email`, `temporaryPassword`), present only in the confirm response that created accounts; never returned again. | NEW field |
| API-GAP-08 | **NEW** `POST /admin/users/{userId}/temporary-password` (permission `users.manage`, body `{ reason }`): generates a temporary password by the wizard rule, stores only its hash, sets `mustChangePassword`, writes audit `user.password.reissue` without the password, returns `{ success: true, data: { temporaryPassword } }` once; `404` unknown user, `409` for an inactive account. Used to recover from a lost import-confirm response. | NEW operation |
| API-GAP-09 | `ACCOUNT_DISABLED` is documented as returned by administration operations and sign-in only (see section 3 and spec KG-01). | CHANGE (docs only) |
| new (Clarification Q1) | `PUT /admin/roles/{roleId}/permissions` documents `400 ROLE_POLICY_VIOLATION` when a protected permission is removed from the administrator role. | CHANGE |

New `ErrorResponse.code` values: `SELF_PROTECTION`, `LAST_ADMINISTRATOR`, `CATEGORY_IN_USE`, `ACCOUNT_DISABLED`, `PASSWORD_CHANGE_REQUIRED`. Existing values reused: `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_FAILED`, `UNSUPPORTED_FILE`, `DUPLICATE_VALUE`, `INVALID_STATE`, `ROLE_POLICY_VIOLATION`, `POLICY_VERSION_IMMUTABLE`, `IMPORT_EXPIRED`, `PRECONDITION_FAILED`.

## 3. Behavior rules the server and the mock must share

- **Order of checks**: method (405) → token (401) → account active and permission (403) → content type (400/415 for bodies) → validation (400) → state (404/409/412).
- **Account disabled** (scope: `/api/v1/admin/*` and sign-in only): an authenticated request to an administration operation from an inactive account returns `403 ACCOUNT_DISABLED`; sign-in returns the same code; `GET /auth/me` still returns the profile with `status: inactive`. Other routes (profile, hub, AI) are not changed by this feature (spec KG-01); the contract wording for `ACCOUNT_DISABLED` says so.
- **Permissions are read from the database on every administration request** and on `GET /auth/me`, so a role, status or role-permission change applies to the affected user's next administration request and next current-user read. Verification uses `GET /auth/me` (new role and permissions) and an administration operation whose permission is granted or removed for a role.
- **One role**: any body that tries more than one role is `400 VALIDATION_FAILED` (or `ROLE_POLICY_VIOLATION` for policy cases).
- **Safeguards**: `409 SELF_PROTECTION` when the target is the acting administrator; `409 LAST_ADMINISTRATOR` when the target is the last active administrator.
- **Atomic writes**: each mutation and its `AuditLog` row commit or roll back together; a failed update leaves existing data unchanged.
- **Concurrency**: stale `If-Match` returns `412`; the body carries the current resource so the client can show the latest state.
- **Audit**: entry per change with actor, action, entity, reason, before/after; actions listed in the data model.
- **Imports**: validate writes nothing but the session; confirm applies valid rows in one transaction and is idempotent; invalid rows never applied; sessions expire (default 60 minutes).
- **Pagination**: `page`, `limit` (contract `Page`/`Limit` parameters); reports are not paginated.

## 4. Report response shapes (API-GAP-01)

All are `{ success: true, data }` with `data` as below. Filters: `semesterId`, `academicYear`, `from`, `to`, `organizationId`; `to < from` returns `400 VALIDATION_FAILED` with `errors[].field = "to"`. No matching records returns zeros and empty arrays. A database failure returns `503 SERVICE_UNAVAILABLE`; the client never keeps old numbers as current.

**`GET /admin/reports/registrations`**

```json
{ "scope": { "semesterId": "...", "from": null, "to": null, "organizationId": null },
  "totals": { "confirmed": 0, "waitlisted": 0, "cancelled": 0 },
  "weekly": [ { "weekStart": "2026-09-07", "confirmed": 0, "waitlisted": 0, "cancelled": 0 } ] }
```

Totals are three separate counts, never summed into one figure. Weeks start on Monday; only weeks inside the scope appear.

**`GET /admin/reports/training-scores`** (existing shape, fixed bands)

```json
{ "semesterId": "...", "totalStudents": 0, "averageScore": 0,
  "distribution": [ { "range": "0-49", "studentCount": 0 }, { "range": "50-64", "studentCount": 0 },
                    { "range": "65-79", "studentCount": 0 }, { "range": "80-89", "studentCount": 0 },
                    { "range": "90-100", "studentCount": 0 } ] }
```

Each student's score is the sum of awarded points (`TrainingScore.points_awarded`) for the semester; unverified attendance has no row and so counts as nothing. The five bands are always returned, with zero counts when empty.

**`GET /admin/reports/activities`**

```json
{ "scope": { },
  "totals": { "activities": 0, "published": 0, "completed": 0, "cancelled": 0,
              "registrationsConfirmed": 0, "verifiedParticipations": 0 },
  "byStatus": [ { "status": "published", "count": 0 } ],
  "byCategory": [ { "categoryId": "...", "name": "...", "count": 0 } ],
  "byOrganization": [ { "organizationId": "...", "name": "...", "count": 0 } ] }
```

Each `by*` row is the breakdown opened from a chart or table row (FR-027). The exact set of totals is confirmed against the seed during the contract task.

**`GET /admin/reports/overview`**: unchanged (`totalUsers`, `totalStudents`, `totalManagers`, `totalActivities`, `totalRegistrations`), used by the dashboard.

## 5. Import templates (API-GAP-02)

First row is the header; column names are lowercase and case-insensitive; unknown columns are ignored with a warning; blank rows are skipped. Limits: 2 MB, 5,000 rows.

| `resource` | Columns (required in bold) | Row actions and typical errors |
|---|---|---|
| `users` | **email**, **fullName**, **role**, studentNumber, facultyId, phoneNumber | `create`; `DUPLICATE_VALUE` (email or student number, also within the file), `INVALID_ROLE`, `REQUIRED` (student needs studentNumber and facultyId), `UNKNOWN_FACULTY` |
| `user-role` | **email** (or userId), **role** | `update`; `UNKNOWN_USER`, `INVALID_ROLE`, `ROLE_POLICY_VIOLATION` (more than one role per account in the file, or last administrator), `NO_CHANGE` → action `none` |
| `activity-categories` | **name**, description, isActive | `create` or `update` by name; `DUPLICATE_VALUE`, `CATEGORY_IN_USE` (deactivate a used category) |
| `score-criteria` | **code**, **name**, description, semesterId, activationAt, weight, minPoints, maxPoints, semesterCap | `create` criterion and/or a new draft policy version; `DUPLICATE_VALUE`, `RANGE_CONFLICT` (min > max, cap < 0, or a version already exists for the same criterion, semester and activation time), `POLICY_VERSION_IMMUTABLE`, `REQUIRED` |

Row result: `{ rowNumber, status, action, errors[{ field, code, message }], proposedValues }`. Session `impact` lists affected semesters and record counts. Confirm applies the valid rows only.
