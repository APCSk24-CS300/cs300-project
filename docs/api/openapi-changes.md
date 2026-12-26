# OpenAPI Change Proposals

> Frontend-requested contract changes for the phase-2 myHCMUS frontend work.
>
> Status values: `PROPOSED / awaiting backend agreement`, `accepted`, `rejected`, `deferred`.
>
> The tracked contract is `docs/api/openapi.yaml` (version 1.16.2). Published planned operations require implementation before callers enable them; the three retired participation-review operations remain planned and deprecated.

## Semester 3 eligibility (UI-009)

Status: `accepted`. Additive.

1. The registration activity detail gains `ineligibleReason`: `TERM_NOT_IN_PROGRAM` when every session of the activity falls (by its Vietnam date) in a regular semester 3 (HK3) term of an active calendar of one academic year, and the student's own active program calendar for that year has no HK3 and no regular term on those dates. Session dates decide, not the activity's `Semester`, whose labels are calendar quarters. `eligible` is then `false`, and registering or joining the waiting list answers `409 NOT_ELIGIBLE` with a message naming the missing semester. The calendar is resolved like `GET /lookups/my-terms` (the faculty mapping first, then the program-wide one). Students with no program, or with no calendar for that year, are not blocked. Otherwise `null`. No program is named in code.

## Room floor (UI-019)

Status: `accepted`. Additive.

1. `Room`, `RoomInput`, `RoomPatch` and the rooms of `GET /lookups/locations` gain the optional `floor` (string, 1 to 20 characters, no leading or trailing spaces, or `null`). It is stored only when an administrator enters it (migration `058_room_floor`, numbered release v29) and is never derived from the room code. The activity room picker groups rooms Building → Floor → Room when it is set, and lists them directly under the building otherwise.

## 1.16.2 - Knowledge upload errors

1. `POST /admin/ai/knowledge` returns `429 AI_QUOTA_EXCEEDED` with `Retry-After` when the embedding quota is used up (it was `503`). Other embedding failures stay `503 SERVICE_UNAVAILABLE`. When some pieces were saved before the failure, both carry `errors: [{ field: "contentMd", code: "PARTIALLY_INDEXED", message }]`; uploading the same document again embeds only the rest (specs/003 T076).

## 1.15.0 - AI flags, sources, usage bars, limits and administration

1. `AiChatReply` gains the required `flagged` (true when a blocked question was saved for admin review) and `sources` (at most 6 `AiChatSource` entries: a training policy section `{ kind: "policy", policy_key, section_key, label }` or a handbook passage `{ kind: "handbook", ref, label }`). `sources` is empty unless the question was answered.
2. `POST /ai/chat` `429` is now `AiLimitError` or `AiServiceError`. `AiLimitError.payload.data` is `{ reason: "paused", resumes_at }` (FR-020; `resumes_at` is null when an administrator turned the assistant off for the user) or `{ reason: "quota", bar: "5h" | "week", limit, used, resets_at }` (FR-017), with `Retry-After` when the end is known. The per-minute limit keeps `AiServiceError`.
3. New `GET /ai/me/quota` (`ai.chat`): both usage bars (`AiUsageBar`: `used`, `limit`, `resets_at`), `paused_until` and `enabled` (`AiQuotaResponse`). The 5-hour window starts at the first question; the week resets on Monday 00:00 Asia/Saigon.
4. New `GET /admin/ai/flags`, `GET /admin/ai/flags/{flagId}` and `PATCH /admin/ai/flags/{flagId}` (`ai.flags.review`, FR-033) in the admin `{ success, data }` envelope with camelCase fields (`AiFlagSummary`, `AiFlagDetail`, `AiFlagReviewRequest`). The list is newest first, `status` defaults to `open` (`all` for every status). `PATCH` takes `{ status: "false_positive" | "confirmed_abuse" | "bypass_found", note }`; a second review is `409 INVALID_STATE`. This differs from specs/003 contracts/ai-admin-api.md (ServiceResponse, `review_note`, severity-first order), which is updated to match.
5. `POST /ai/chat` `429` adds `{ reason: "ip_limit" }` (more than 30 requests in a minute from one client address) and `{ reason: "in_flight" }` (the caller's previous question is still being answered, `Retry-After: 2`). `503` also covers the whole-project Gemini limits (`ai.limit.project_rpm`, `ai.limit.project_rpd`, at most 5 questions talking to the model at once), with `Retry-After`. The same question from the same user within 2 minutes gets the earlier answer again (no units), unless it showed activities, a registration proposal or read live data. At the monthly budget every question gets `200` with the unavailable reply (`blocked: true`).
6. New administration endpoints under `/admin/ai` in the admin `{ success, data }` envelope with camelCase fields (specs/003 FR-025 to FR-027): `GET /usage/summary`, `GET /usage/series`, `GET /usage/top-users`, `GET /requests`, `GET /requests/{requestId}` (`ai.usage.read`); `GET` and `PUT /settings`, `GET` and `PUT /users/{userId}/quota` (`ai.settings.manage`). Writes take a `reason` and write one `AuditLog` row. This differs from specs/003 contracts/ai-admin-api.md (ServiceResponse, snake_case bodies such as `limit_5h` and `clear_cooldown`, `pageSize` with `{ items, total }`): the request list returns `{ items, pagination }` and quota bodies use `limit5h`, `limitWeek`, `aiDisabled`, `clearCooldown`.
7. New `GET` and `POST /admin/ai/knowledge` and `DELETE /admin/ai/knowledge/{sourceType}/{sourceId}` (`ai.knowledge.manage`, specs/003 T076): upload (at most 200 KB, camelCase body `sourceType`, `sourceId`, `title`, `contentMd`, `audience`, `facultyIds`, `validUntil`, `reason`), list and stop using procedures, FAQ, hosting rules and venue lists. Uploads are chunked and embedded; chunks with injection text are flagged and never retrieved. `POST /knowledge/reindex` of the contract is not built (T072).

### Server contract alignment (2026-12-22)

Status: `accepted` (documentation sync). No server or client behavior changes.

- Added `POST /auth/login` and `POST /auth/logout`, which the server has served under `/api/v1/auth` and the client has called since the real-auth integration. Login returns `{ success, data: { token, expiresAt } }` (a 1-hour JWT, no refresh token); the user, role and permissions come from `GET /auth/me`, so the login response is smaller than the `user` + `permissions` shape API-GAP-002 proposed. Logout only acknowledges; no token is revoked. This closes API-GAP-002.
- Added `GET /activities/landing` (public, snake_case card fields, new schema `LandingActivityCard`) and `GET /admin/training-assessments/{studentId}/{semesterId}` (read-only preview, `reports.view`), both already served.
- Removed `x-implementation-status: planned` from the 30 operations the server now serves: the 16 Requests operations, the seven `training-score-evidence` operations, the five `attendance-result` proposal, version and export operations, and `non-activity-scores/faculties` and `/semesters`. Three retired participation-review operations stay `planned` and `deprecated`.
- Marked `deprecated`, with a pointer to the served replacement, the operations the server does not serve and that other operations replaced: `GET /training-scores/me`, `GET /training-scores/me/criteria/{criterionId}/contributions` (see `.../current-policy-summary`, `.../policy-summary`, `.../policy-contributions`) and the `manager/non-activity-scores` criteria and preview operations (see `manager/training-score-evidence/*`). Known gap: the client still requests `GET /training-scores/me` in `student-overview.service.ts` and `training-scores-api.ts`, which the server does not serve. The team has to decide whether to serve it again or move the client.
- Rewrote the `info.description` and tag descriptions in present tense and listed the out-of-contract endpoints (`GET /`, `GET /health`, the `/api/v1/ai` alias, legacy `/api/auth/*`).
- Open decision, unchanged: `newPassword.minLength` is 6 in `ChangePasswordRequest`, and BR-ACC-09 and the client say 8.

## 1.14.0 - Admin reference data: programs, academic calendars, locations, organizations

Status: `accepted` (specs/011-admin-reference-data, Step 0 approved 2026-12-20). Implemented: the operations were published
before the server and are now served (`ReferenceDataRoute`), and the client calls them. Database release d3.2-v15 (migrations 047-051).

- New admin operations (`reference.manage`, a new administrator permission): `/admin/programs`, `/admin/academic-years`,
  `/admin/term-calendars` (with `/{calendarId}/next-year-draft` for "Copy from previous year"), `/admin/terms`,
  `/admin/program-calendars`, `/admin/campuses`, `/admin/buildings`, `/admin/rooms`, and create/update/move/remove on
  `/admin/organizations`. Updates take `If-Match` and return `ETag`. `DELETE` removes an unreferenced item and otherwise
  deactivates it (`ReferenceRemoval`). Calendar responses carry warnings (gaps, unconfirmed or missing end dates); field
  error codes: `TERM_OVERLAP`, `TERM_OUTSIDE_YEAR`, `TOO_MANY_REGULAR_TERMS`, `TOO_MANY_SUMMER_TERMS`,
  `END_DATE_REQUIRED`, `DUPLICATE_MAPPING`, `CALENDAR_YEAR_MISMATCH`, `ORGANIZATION_CYCLE`, `ORGANIZATION_TOO_DEEP`,
  `FACULTY_LINK_TYPE`, `FACULTY_ALREADY_LINKED`.
- New read-only lookups for any signed-in account (active items only): `/lookups/programs`, `/lookups/locations`
  (campus → building → room), `/lookups/organizations`, `/lookups/my-terms` (students: the terms of their own calendar).
- Bilingual reference data: every item returns `nameVi`, `nameEn` and `name`, resolved from `Accept-Language` (new
  parameter `AcceptLanguage`), falling back vi → en → code.
- `ActivityRegistrationDetail`: optional `scoringTerm` (`ResolvedTerm`, resolved per student from the first session date,
  the student program and faculty) and `scoringTermReason`; `scoringSemester` and every semester field are unchanged
  (the Term ↔ Semester link is an open team decision). `eligiblePrograms` next to `eligibleFaculties`.
- `ActivityEligibility.programIds` (manager create/update; empty means every program).
- Sessions: `roomId` and the structured `room` (`SessionRoom`, with the campus `mapUrl`) on `ActivitySession`,
  `ActivitySessionInput` (`roomId`) and `ActivityRegistrationSession`; `location` stays the composed label or the legacy
  text.
- `Organization`: `code`, `nameVi`, `nameEn`, `facultyId`, `version`, `updatedAt`; `parentOrganizationId` is no longer
  read-only; the type enum adds `office`, `union`, `association`, `center`, `external` (the four legacy types stay).

Drift fixed where touched: `GET /admin/organizations` declared the `type` query parameter twice (the second list had
`faculty_unit`, which the server never accepted) and `Organization.type` listed `faculty_unit`; both are removed.
`ActivityRegistrationSession` declared `campus` and `room` strings that were never implemented; `room` is now the
structured `SessionRoom` and `campus` is removed.

## 1.13.0 - AI chat activity cards and ranking reasons

Documents what `POST /ai/chat` already returns on `AiChatReply`: the `activities` cards and the registration `proposal` (new schema `AiChatActivity`), and the new optional `recommendation` on each card (`AiActivityRecommendation`: `missing_points` with `section`, `preference` or `suggestion`, plus the English `text`). A student's open activity search is ranked toward the score sections they are missing points in and their preferred categories (specs/003 contracts/ai-chat-api.md, "Ranking"). Additive only; existing fields are unchanged.

## 1.12.0 - Function 10 Requests contract

Adds 18 planned Requests operations for UC-25, UC-26, UC-27, UC-28 and UC-33. They cover Student filing, private multipart evidence staging and protected binary retrieval, owner lifecycle and exact retry, assigned Manager review, scoped faculty appeal windows and separately authorized Administrator routing. Existing decimal Appeal IDs and namespaced managed IDs use the same request paths. The existing bearer scheme, error envelope and shared 403, 404 and 409 responses are reused. The 162 operations on the shared baseline retain their wire contracts.

Unresolved authority and source dependencies return scoped errors or explicit unavailable context. Recognition, internal base-award Appeal approval, shared UC-22 changes and unified scoring reads remain gated on their owners and integrated evidence. This revision defines the wire contract. Server operations must be implemented before real client wiring.

## 1.11.0 - Function 7 policy scoring rebaseline

Adds planned policy evidence options, records and reviewed manual/CSV/XLSX operations for UC-22 and UC-21 Additional Awards, plus owned semester summary and contribution drill-down for UC-24. Existing `criterionId` operations, attendance, official participation, PDF and history retain their wire contracts. Owner and managed activation gates remain open.

## 1.10.0 - Function 7 and dev contract integration

Combines upstream 1.9.0 with the revised UC-21 Attendance & Result API and existing UC-22/23/24 contracts. Preserves conditional proposal and confirmation requests, the latest-only PDF response, account permission operations, calendar, AI and notification operations. Owner-gated official writes and planned score workflows retain their release gates.

## 1.8.1 - UC-21 Increment B1

Clarifies revised `COMPLETION_UNAVAILABLE` and preserves legacy `COMPLETION_ANCHOR_UNAVAILABLE`. Defines whole-activity proposal ETags and 428/412/409 ordering before future implementation. Manual attendance drafts accept repeated identifiers for review and deduplication. B1 enables attendance list operations and retires deprecated attendance writers with scoped contract errors. Official participation confirmation remains planned.

## 1.8.0 - UC-21 Attendance and Result Management

Publishes the planned `/manager/attendance-result` namespace for the Completed queue, session list drafts, participation proposals and immutable official versions, history and latest-version PDF. CSV and XLSX use a student-number-only template. The 1.7 attendance and review operations remain documented with their existing schemas and are deprecated. Coordinate legacy writer shutdown when enabling the revised writers, remove the old application calls and keep any temporary legacy reads owner-scoped. UC-22/23/24 wire shapes stay compatible. No route enablement or migration is part of Phase A.

## 1.7.0 - Function 7 Increment 1

Added UC-21 roster, revisioned manual and CSV/XLSX previews, confirmation receipts, and read-only eligibility review. The additive contract includes scoped access, unavailable evidence, scoring blockers, explicit row selection and 409/412/428 review preconditions. UC-21 verification and PDF, UC-22 non-activity scoring, and UC-23/24 student reads have typed planned contracts. The Recognition and Appeal boundary remains with Requests.

## 1.7.0 - Function 7 Increment 2

Activated the published UC-23 history list, owned detail, and student semester reference operations. Request and response schemas retain their 1.7.0 shapes.

## API-GAP-UC17 — Notification inbox and delivery management

| Field | Value |
|---|---|
| Feature | Notification Management |
| Use case | UC-17 |
| Status | accepted — applied in OpenAPI 1.7.0 |
| Operations | `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/{notificationId}/read`, `POST /notifications/{notificationId}/delivery/retry` |
| Authorization | Every operation is owner-scoped to the bearer subject; Student and Manager inboxes exclude other recipients |
| Delivery semantics | Email is best-effort. Notification creation and in-app visibility remain independent of external email retries |

### Convergence Addendum — Authorized target resolution and delivery audit

OpenAPI 1.8.0 adds `GET /notifications/{notificationId}/target` for owner-only safe target resolution and `NotificationDelivery.lastAttemptAt` for delivery auditability. Notification routes authorize active Students and Activity Managers from the server-side role store; Administrators are excluded. Unavailable targets return `available: false` and `href: null` without target details.

## API-GAP-001 — Read active activity categories for interests

| Field | Value |
|---|---|
| Feature | Profile Management — interests |
| Use case | A student selects interests from the active activity-category list |
| Current contract | Only `/admin/activity-categories` exists; it is administrator-scoped and accepts `includeInactive` |
| Proposed operation | `GET /activity-categories` |
| Proposed security | `bearerAuth`; authenticated users |
| Proposed query | `includeInactive` (default `false`) if needed; otherwise return active only |
| Proposed response | `200` — `{ success: boolean, data: ActivityCategory[] }` using the existing `ActivityCategory` schema |
| Reason | The Profile spec requires `GET /activity-categories`; the supplied YAML does not define a non-admin read operation |
| Priority | High (blocks the interests panel) |
| Frontend impact | Without this operation, the interests UI cannot load a contract-backed category list; do not reuse the admin endpoint |
| Status | `accepted` — applied in 1.2.0: `GET /activity-categories` |

Proposed YAML shape:

```yaml
/activity-categories:
  get:
    tags:
    - Profile
    summary: List active activity categories
    operationId: listActivityCategoriesForInterests
    security:
    - bearerAuth: []
    responses:
      '200':
        description: Active categories retrieved.
        content:
          application/json:
            schema:
              type: object
              required: [success, data]
              properties:
                success:
                  type: boolean
                data:
                  type: array
                  items:
                    $ref: '#/components/schemas/ActivityCategory'
      '401':
        $ref: '#/components/responses/Unauthorized'
```

## API-GAP-002 — Define the authentication/session lifecycle

| Field | Value |
|---|---|
| Feature | Shared authentication / all protected routes |
| Use case | Sign in, sign out and restore the current session |
| Current contract | Only `GET /auth/me` exists. The frontend currently posts to the local mock route `/api/auth/login` |
| Proposed operations | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` (already present) |
| Proposed login request | `{ email: string, password: string }` — no role selector; the role comes from the account |
| Proposed login response | `{ success: boolean, data: { user: Profile, permissions: string[], activeOrganizationMemberships: OrganizationMembership[], activeActivityAssignments: string[] } }` or the same envelope as `/auth/me` |
| Proposed logout response | `{ success: boolean, message: string }` |
| Reason | The OpenAPI contract does not define login or logout; `getCurrentUserContext` is the only auth operation. The FE cannot claim a real login integration without this |
| Priority | High (blocks WP-1 real-auth integration) |
| Frontend impact | `authService` and `AuthProvider` must adapt to the contract envelope and the `Profile.role` field. The local `/api/auth/*` route remains a development mock only |
| Status | `accepted` — implemented and added to the contract in 1.15.0. The login response is `{ success, data: { token, expiresAt } }`; the user context comes from `GET /auth/me` |

Notes:

- The current `/auth/me` response is `CurrentUserContextResponse`: `data.user` is a `Profile` with a single `role`, and `data.permissions` is a `string[]`. The FE `getMe()` currently expects a bare `SessionUser`.
- Do not keep the mock login request's `role` field in the production contract; the server reads the role from the account.

## API-GAP-003 — Administrative audit log read operation

| Field | Value |
|---|---|
| Feature | System Administration — audit logs and dashboard activity feed |
| Use case | Administrators review recent audited actions |
| Current contract | The admin spec states `GET /admin/audit-logs` exists, but the tracked YAML has no such path |
| Proposed operation | `GET /admin/audit-logs` |
| Proposed query | Contract-defined pagination (`page`, `limit`), `from`, `to`, `actorId`, `action`, `resource` only if approved |
| Proposed response | `{ success: boolean, data: { items: AuditLogEntry[], pagination: Pagination } }` |
| Proposed schema | `AuditLogEntry` with fields agreed by BE (for example `id`, `createdAt`, `actor`, `action`, `resourceType`, `resourceId`, `summary`) |
| Reason | The spec claims the operation exists; it does not. An audit feed must not be fabricated |
| Priority | Medium (blocks the audit screen and any audit-backed dashboard panel) |
| Frontend impact | Do not render a working audit feed until the operation and schema are agreed |
| Status | `accepted` — applied in 1.2.0: `GET /admin/audit-logs` |

## API-GAP-004 — Administrative import validate/confirm operations

| Field | Value |
|---|---|
| Feature | System Administration — imports |
| Use case | Administrators validate and confirm a resource import |
| Current contract | No `/admin/imports/*` paths exist |
| Proposed operations | `POST /admin/imports/{resource}/validate`, `POST /admin/imports/{resource}/confirm` |
| Proposed `resource` | Closed enum agreed with BE (for example `users`, `activities`, `registrations`) |
| Proposed request | Multipart upload or a contract-defined file reference; do not assume CSV/XLSX |
| Proposed response | Validation summary with row-level errors; confirm summary with created/updated/failed counts |
| Reason | The admin spec describes imports but the contract does not define them |
| Priority | Low (only if imports are approved for the release) |
| Frontend impact | Keep the import entry points absent until the resource enum and upload schema are confirmed |
| Status | `accepted` — applied in 1.2.0: `POST /admin/imports`, `GET|DELETE /admin/imports/{importId}`, `POST /admin/imports/{importId}/confirm` (session-based instead of `{resource}/validate`) |

## API-GAP-005 — Pagination metadata for organizations

| Field | Value |
|---|---|
| Feature | System Administration — organizations |
| Use case | Paginate the organization list |
| Current contract | `GET /admin/organizations` accepts `page` and `limit` but the `200` schema has only `success` and `data: Organization[]` |
| Proposed change | Return `data: { items: Organization[], pagination: Pagination }`, matching `UserListResponse` |
| Reason | The contract advertises pagination inputs without pagination outputs; the FE cannot display total pages or detect the last page |
| Priority | Medium |
| Frontend impact | Until fixed, the organization table can render an unpaginated page with no reliable total |
| Status | `accepted` — applied in 1.2.0: `OrganizationListResponse` with `items` + `pagination` |

## API-GAP-006 — Unify student-number field naming

| Field | Value |
|---|---|
| Feature | System Administration — users; Profile Management |
| Use case | Display and edit a student's academic identity consistently |
| Current contract | `AdminUser.studentId`, `CreateUserRequest.studentNumber`, `AcademicInfo.studentNumber` |
| Proposed change | Use `studentNumber` consistently in `AdminUser` and related responses |
| Reason | Two names for the same institutional identifier invite mapping mistakes and inconsistent forms |
| Priority | Medium |
| Frontend impact | WP-3/WP-5 mappers must handle the current inconsistency explicitly; do not silently alias without recording it |
| Status | `accepted` — applied in 1.2.0: `AdminUser.studentNumber` |

## API-GAP-007 — Distinguish incorrect current password from unauthenticated

| Field | Value |
|---|---|
| Feature | Profile Management — change password |
| Use case | Show an accurate error when the current password is wrong |
| Current contract | `PATCH /profile/password` returns `401` for both "unauthenticated" and "current password is incorrect" |
| Proposed change | Keep `401` for unauthenticated and return a distinct `400`/`422` error code or field error for an incorrect current password, or explicitly confirm that the FE must show a generic message |
| Reason | The Profile spec forbids special-casing a status code as "wrong current password" without contract evidence |
| Priority | Low |
| Frontend impact | Until confirmed, show a generic, non-destructive error and preserve the form |
| Status | `accepted` — applied in 1.2.0: `400` with `code: CURRENT_PASSWORD_INCORRECT`; `401` only for unauthenticated |

## API-GAP-008 — Remove Organizer terminology from schemas

| Field | Value |
|---|---|
| Feature | API hygiene / System Administration |
| Use case | Keep role language consistent with the canonical role model |
| Current contract | `POST /admin/users` summary says "Create a Student or Organizer account"; `OverviewReportResponse.totalOrganizers` exists |
| Proposed change | Replace "Organizer" with manager/administrator terminology; rename `totalOrganizers` to a canonical field such as `totalManagers` (or remove it) |
| Reason | The only roles are `student`, `manager`, `administrator`. `organizer` is invalid |
| Priority | Medium |
| Frontend impact | Do not render `totalOrganizers` or the Organizer label; reports must wait for a canonical field |
| Status | `accepted` — applied in 1.2.0: summary `Create a user account`; `totalManagers` |

## API-GAP-009 — Reconcile contract version references

| Field | Value |
|---|---|
| Feature | API governance |
| Use case | Keep specs, tracker and YAML traceable to one contract version |
| Current contract | `docs/api/openapi.yaml` says `info.version: 1.1.0`; the phase-2 specs cite "OpenAPI v1.2.0" |
| Proposed change | Confirm the authoritative version and update either the YAML or the spec references |
| Reason | Version drift makes it unclear which contract the frontend is implementing |
| Priority | Low (documentation/traceability) |
| Frontend impact | None at runtime; affects audit evidence and future gap analysis |
| Status | `accepted` — applied in 1.2.0: `info.version: 1.2.0` |

## Review-driven changes in 1.2.0

| Item | Decision | Contract change |
|---|---|---|
| Versioned base path | accepted | `servers[0].url` is `/api/v1` |
| `/users/{id}/role` takes a list | rejected (reviewer read outdated docs) | each user has one role: `PUT /admin/users/{userId}/role` with `{ role, reason }`; `Profile`, `AdminUser` and `CreateUserRequest` use a single `role` |
| `organization_id` snake_case | accepted, field removed | BR `ServiceLink` has no organization; field dropped from service schemas |
| Pagination consistency | accepted for unbounded lists | users, organizations, memberships, audit logs paginated; small reference lists stay whole |
| ETag / If-Match | accepted (UC-29 A8, UC-30 A9) | `ETag` header + `version` field; optional `If-Match`; `412 PreconditionFailed` |
| Policy field semantics | accepted (from BR) | `weight` is a multiplier; `minPoints <= maxPoints`; `semesterCap` bounds the criterion-semester total |
| RFC 7807 errors | partly accepted | kept the `{success, message}` envelope; added required machine-readable `code` and `errors[].code` |
| Idempotency | accepted where this contract writes in bulk | import confirm is idempotent per session |
| Score ledger, student score endpoints, attendance/award/appeal endpoints, double-award protection | out of scope | belong to the training-score and requests contracts; BR already models `TrainingScore`, `ScoreChange`, `ScoreAdjustment` and unique (source, criterion) |
| Semester score lock | not adopted | no requirement in Vision, UC or BR; needs stakeholder decision |

Other fixes: removed invalid `paths.admin: null`; declared all tags; `Permission.code` replaces `name`; `Role.name` added; reasons required for role-permission, status and staff profile changes; response bodies defined for previously empty 200/201 responses; `nullable` `$ref` siblings wrapped in `allOf`; report filter renamed `semester` -> `semesterId`; added `PATCH /admin/organizations/{organizationId}/members/{membershipId}` to end a membership.

## Version index

The headings below were added over time and some version numbers repeat (1.6.0 to 1.12.0 appear in two numbering lines). Use this table as the chronological reference; `docs/api/openapi.yaml` `info.version` is the authority.

| Version | Topic | Status |
|---|---|---|
| 1.2.0 | Review-driven changes, API-GAP-001, 003-009 | accepted |
| 1.3.0 | System Administration, `POST /ai/chat` | accepted |
| 1.4.0 | Semester and organization lookups | accepted |
| 1.5.0 | Activity Management (UC-18, UC-19, UC-20) | accepted |
| 1.6.0 | Organization-tree scope for manager operations | accepted |
| 1.7.0 to 1.12.0 (first line) | Calendar, Function 7 increments, attendance and results, policy scoring, Requests (UC-25..UC-28) | accepted, served |
| 1.7.0 to 1.12.0 (second line) | Activity change history, account permission model, manager list filters, paged discovery, notification preferences, training policy sections | accepted, served |
| 1.13.0 | AI chat activity cards and ranking reasons | accepted, served |
| 1.14.0 | Admin reference data | accepted, served |
| 1.15.0 | Contract aligned with the implemented server | accepted |

## Change log

| Date | Change |
|---|---|
| 2026-11-20 | Initial gap register created during WP-0 repository/API audit. No OpenAPI YAML edit was made. |
| 2026-11-25 | Contract 1.2.0: applied API-GAP-001, 003-009 and accepted review items; API-GAP-002 remains proposed. |
| 2026-11-26 | Single-role model: reverted `/roles` to `/role` with `{ role, reason }`; `roles[]` -> `role`; removed multi-duty wording and BR v1.2.0 references; import resource `user-roles` -> `user-role`. |
| 2026-11-30 | Contract 1.3.0 (System Administration, spec `src/specs/006-system-admin`): safeguard codes, category-in-use, `initialPassword`, `mustChangePassword`, import columns, credentials and impact, typed reports, temporary-password re-issue (see the section below). |
| 2026-12-22 | Contract 1.15.0: documentation sync (login/logout, landing, training assessments, `planned` flags, deprecations). API-GAP-002 accepted. |
| 2026-12-02 | Contract 1.4.0 (System Administration lookups): `GET /admin/semesters`, and read permissions and `400` documented on `GET /admin/organizations` (see the section below). |
| 2026-11-30 | Contract 1.3.0: added `POST /ai/chat` (UC-06) with the `AiChat*` and `AiServiceError` schemas; see API-GAP-AI-01. |

## API-GAP-HUB-01 — University Services Hub implementation notes

| Field | Value |
|---|---|
| Feature | University Services Hub (UC-07), spec `src/specs/004-university-service-hub/` |
| Status | `accepted` — implemented in `src/server` (HubRoute / HubController) |

Differences between the implementation and `openapi.yaml` 1.2.0 for the hub operations:

1. **Envelope.** Hub endpoints use the backend's existing `ServiceResponse` envelope, like every other backend endpoint: `{ success, statusCode, payload: { message, data } }`. Field errors are in `payload.data.details[]` as `{ field, code, message }`. The YAML's `{ success, data }` / `ErrorResponse` shape is not used yet.
2. **409 on create and update.** `POST /admin/services` and `PATCH /admin/services/{serviceId}` return `409` with `details[0].code = DUPLICATE_VALUE` when the name (case and outer spaces ignored) is already used.
3. **DELETE returns the link.** `DELETE /admin/services/{serviceId}` returns `200` with the deactivated `UniversityService` (and its `ETag`) instead of `MessageSuccess`. Deactivating an inactive link is a no-op `200`.
4. **Reactivation** is `PATCH` with `{ "isActive": true }`.
5. **Optional `reason`** (≤ 200 chars) on POST/PATCH bodies, stored in `AuditLog.reason`.
6. **Validation:** name 1–100, URL absolute `http`/`https` without credentials and ≤ 2048, description ≤ 500, `displayOrder` 0–9999; unknown fields are rejected with `UNKNOWN_FIELD`.
7. **Frontend access** goes through the Next.js route `/api/backend/*`, which adds the Bearer token from an httpOnly cookie.

## API-GAP-ADM-01 — System Administration changes in 1.3.0

| Field | Value |
|---|---|
| Feature | System Administration (UC-29, UC-30, UC-31), spec `src/specs/006-system-admin/` |
| Status | `accepted` in the contract; implemented in `src/server` and `src/client` by the same feature |

Changes to `openapi.yaml` (version 1.2.0 to 1.3.0):

1. **Safeguards.** `PUT /admin/users/{userId}/role` and `PATCH /admin/users/{userId}/status` return `409` with `code` `SELF_PROTECTION` (the target is the acting administrator) or `LAST_ADMINISTRATOR` (the target is the only active administrator). Closes spec API-GAP-03.
2. **Protected permissions.** `PUT /admin/roles/{roleId}/permissions` returns `400 ROLE_POLICY_VIOLATION` when the change would remove `users.manage`, `roles.manage`, `criteria.manage`, `audit.read` or `reports.view` from the administrator role.
3. **Create account.** `POST /admin/users` requires `initialPassword` (min 8, write-only; only its hash is stored) and documents `400 ROLE_POLICY_VIOLATION` (003 GAP-C, GAP-H). `Profile.mustChangePassword` is added and `Profile.role` becomes nullable (003 GAP-M, GAP-O).
4. **Category in use.** `DELETE /admin/activity-categories/{categoryId}` returns `409 CATEGORY_IN_USE` when activities use the category (spec API-GAP-05). `ActivityCategory.activityCount` and `ScoreCriterion.awardCount` are read-only fields used for the impact review (API-GAP-04).
5. **Imports.** The `createImport` description lists the column template per resource, the row error codes and the limits (2 MB, 5,000 rows) (API-GAP-02). `ImportSession` gains `impact { affectedSemesters, affectedRecords }` and, in the confirm response that created accounts only, `result.credentials[]` with one-time temporary passwords.
6. **Temporary password.** New `POST /admin/users/{userId}/temporary-password` (`users.manage`, body `{ reason }`) returns a new temporary password once, for recovery after a lost import-confirm response (API-GAP-08).
7. **Reports.** `GET /admin/reports/registrations` and `/activities` get typed responses (`RegistrationReportResponse`, `ActivityReportResponse`); `training-scores.distribution` is defined as five fixed bands (API-GAP-01).
8. **Error codes and permissions.** New `ErrorResponse.code` values `SELF_PROTECTION`, `LAST_ADMINISTRATOR`, `CATEGORY_IN_USE`, `ACCOUNT_DISABLED`, `PASSWORD_CHANGE_REQUIRED`. `ACCOUNT_DISABLED` is documented for administration operations and sign-in only (spec KG-01). The permission codes per operation group are documented in the API description (API-GAP-07).
9. **List filters.** `GET /admin/users` documents `400 VALIDATION_FAILED` for an invalid `role`, `status`, `sortBy`, `sortOrder`, `page` or `limit`.
10. **Policy version create.** `POST /admin/score-criteria/{criteriaId}/policy-versions` documents `409` (`DUPLICATE_VALUE` for the same criterion, semester and activation time, `POLICY_VERSION_IMMUTABLE` when that version is already used by awards). `ActivityCategory.description` and `ScoreCriterion.description` are always strings (empty when there is none).
11. **List filters.** `GET /admin/activity-categories` and `GET /admin/score-criteria` document `400 VALIDATION_FAILED` for an invalid `includeInactive`.

## API-GAP-ADM-02 — Semester and organization lookups in 1.4.0

Spec `src/specs/006-system-admin`, decision D-021. The reports filters and the scoring rule form need to pick a semester and an organization instead of typing an id.

1. **`GET /admin/semesters`** (new, read-only, `listAdminSemesters`): `AdminSemester { semesterId, code, name, startDate, endDate, isCurrent }`, newest first. Permission `criteria.manage` or `reports.view`.
2. **`GET /admin/organizations`** (existing, implemented now, read-only): permission `users.manage` or `reports.view`; `400 VALIDATION_FAILED` documented for invalid `page`, `limit`, `type` or `isActive`. The database stores the faculty type as `faculty`; the response maps it to the contract value `faculty_unit`. Write and membership operations stay out of scope.
3. The older `GET /semesters` (Reference Data, any signed-in user) is unchanged and still has no server implementation.

## API-GAP-ACT-01 to 07 — Activity Management in 1.5.0

| | |
|---|---|
| Feature | Activity Management for managers (`src/specs/007-activity-management`): UC-18 manage activities, UC-19 announcements, UC-20 reports |
| Version | 1.4.0 to 1.5.0 (minor, additive; no existing operation changes) |
| Status | `accepted` in this feature, applied in 1.5.0 |

Gaps closed (numbering follows the spec; old gaps 08 and 09 were merged into 05 and 02):

- **ACT-01** manager activities: `GET`/`POST /manager/activities`, `GET`/`PATCH /manager/activities/{activityId}`, `POST .../publish`, `POST .../transitions`. `ETag` and required `If-Match` on writes. The cancellation deadline is calculated by the server and is not in any request schema. Errors: `NOT_PUBLISHABLE` (422), `INVALID_TRANSITION`, `CAPACITY_CONFIRMATION_REQUIRED`, `ACTIVITY_CLOSED` (409), `PRECONDITION_FAILED` (412), 428.
- **ACT-02** activity import: `/manager/imports` (create, get, cancel, confirm) and `/manager/imports/templates/activities`. A separate family: the admin `ImportResource` enum and `/admin/imports` operations are unchanged except that their descriptions say manager sessions are refused there with 403.
- **ACT-03** announcements: list, create, notification retry. The create response carries `notifications` (`queued` or `failed`) because the notice step runs after the announcement is committed.
- **ACT-04** reports: `GET /manager/reports/activities`, `/registrations`, `/training-scores` (typed responses).
- **ACT-05** export: `GET /manager/reports/{area}/export?format=csv|pdf` for the three areas (documented as three paths). `text/csv; charset=utf-8` with a byte order mark, or `application/pdf`; `Cache-Control: no-store`; `Content-Disposition: attachment`.
- **ACT-06** lookups: `GET /manager/organizations`, `GET /manager/faculties`.
- **ACT-07** student read: `GET /activities/{activityId}` with embedded announcements (drafts and ineligible activities are 404). The list and landing views stay with the registration group.

New permission `activity.reports.view` (manager only). Not supported by design: editing an announcement, setting the cancellation deadline by hand.

Added during implementation: **ACT-06b** `GET /manager/categories` and `GET /manager/semesters`. The non-admin `GET /activity-categories` and `GET /semesters` are in the contract (1.2.0) but this backend does not serve them (only the `/admin/*` variants exist), and implementing them would collide with the profile group's work, so the manager form gets its own read-only lookups (spec 007 D-035). Total new operations in 1.5.0: 25.

## Version 1.6.0 — organization-tree scope for the manager operations (007, D-055, D-071)

| | |
|---|---|
| Feature | Activity Management, scope by the organization hierarchy (`src/specs/007-activity-management`, Phase 8) |
| Version | 1.5.0 to 1.6.0 (1.5.0 was never pushed or merged, so descriptions and the enum value change in place) |
| Status | `accepted`, applied in 1.6.0 |

- **Scope wording** of the manager operations (list, create, read, update, publish, transitions, announcements, notification retry, the three reports and exports, `GET /manager/organizations`): scope is the caller's active memberships with a scope level, plus the organizations below a faculty membership, or every organization for an office membership. Writes also need the ActivityManage link, except for an office manager, whose unlinked write is audited with `actorScope: office-override` (D-057, D-062). A department report covers the organization and every organization below it that the scope contains. No request or response field changes in this entry.
- **Correction row (D-067)**: the `type` enum of `Organization`, `ManagerOrganization` and the `type` query of `GET /admin/organizations` used `faculty_unit`, a mapping of the database value `faculty` made in 1.4.0. It is now `faculty`, the database value. Admin clients that send or compare `faculty_unit` must use `faculty`. References the 1.4.0 entry "API-GAP-ADM-02" and the 1.5.0 entry above.
- **Scope on screen and membership assignment (C-31 to C-33, Phase 9, still 1.6.0 because 1.6.0 is not pushed)**: `ManagerOrganization` gains `scopeLevel`, `parentOrganizationId` and `via`; `GET /manager/organizations` gains `data.summary` (`ManagerScopeSummary`: `label`, `childCounts`); `Organization` gains read-only `parentOrganizationId`; `OrganizationMembership` gains `scopeLevel`; `POST /admin/organizations/{organizationId}/members` requires `scopeLevel` (must match the organization type, else 400 `VALIDATION_FAILED`; duplicate active membership 409 `DUPLICATE_VALUE`); `PATCH .../members/{membershipId}` gains 409 `INVALID_STATE` (already ended); `GET .../members` gains 400 and 404. The three membership operations were declared in 1.3.0 and are implemented now (UC-29, permission `users.manage`).
- `OrganizationMembership` also gains read-only `userFullName` so the administration screen can list members by name.
- **Rich content (C-25 to C-27, Phase 10, still 1.6.0)**: new schemas `RichDocument` and `RichNode`; `descriptionDoc` on `ManagerActivity` (read), `ManagerActivityInput` and `ManagerActivityPatch` (write, instead of `description`) and on `StudentActivityDetail`; `bodyDoc` on `ActivityAnnouncement` (read) and `ActivityAnnouncementInput` (write, instead of `message`; `message` is no longer required on its own). `description` and `message` stay in responses as the plain text the server writes from the document. Existing plain-text callers keep working; plain text is stored as paragraphs.
- **Attachments (C-28 to C-30, Phase 11, still 1.6.0)**: new operations `GET` and `POST /manager/activities/{activityId}/attachments`, `GET` and `DELETE /manager/activities/{activityId}/attachments/{attachmentId}` and the student download `GET /activities/{activityId}/attachments/{attachmentId}`; schemas `ActivityAttachment`, `ActivityAttachmentResponse`, `ActivityAttachmentListResponse`; `files` and `inlineImages` on the manager activity and `files` on the student activity. Error codes: `ATTACHMENT_LIMIT` (409, 10 files and 20 inline images, each cap on its own), `ATTACHMENT_IN_USE` (409), `INVALID_STATE` (409, Completed or Cancelled), `FILE_TOO_LARGE` (413), `UNSUPPORTED_FILE` (400). The files are stored outside PostgreSQL (env `ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY`, Docker volume `activity_attachments`).
- **Rich-text allowlist widened (refinement of 2026-12-02, D-091, D-092; still 1.6.0 because it is not pushed)**: `RichNode` gains the node `horizontalRule` and heading level 1; marks gain `underline`, `strike` and `textColor` with `attrs.color` limited to the keys `gray`, `red`, `orange`, `amber`, `green`, `teal`, `blue`, `purple`. Nothing is removed; stored documents stay valid.
- **Text alignment (refinement of 2026-12-02, D-096; still 1.6.0 because it is not pushed)**: `RichNode.attrs` gains `textAlign` (`left`, `center`, `right`, `justify`) for `paragraph` and `heading` outside lists. Stored documents stay valid.
- **Image alignment (refinement of 2026-12-02, D-097; still 1.6.0 because it is not pushed)**: an `image` node may carry `attrs.textAlign` of `left`, `center` or `right`. Stored documents stay valid.

## Version 1.7.0 — student Calendar Management (UC-15/UC-16)

| | |
|---|---|
| Feature | Calendar Management (`src/specs/008-calendar-management`) |
| Version | 1.6.0 to 1.7.0 |
| Status | `accepted`, applied in 1.7.0 |

- Adds Student-only `GET /calendar` and `GET /calendar/export`. Both derive ownership from the authenticated subject; neither accepts a student identifier.
- `GET /calendar` returns `{ success, data: CalendarView }`, with `timezone` and `CalendarEntry[]`. Entries cover Confirmed and Waitlisted registrations plus currently followed activities with available schedules; cancelled and unavailable entries are excluded. Conflict flags apply only to overlapping Confirmed entries.
- `GET /calendar/export` returns `text/calendar; charset=utf-8` with attachment filename `myHCMUS-calendar.ics`, `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`. It exports only Confirmed sessions/windows, serializes `DTSTART`/`DTEND` as UTC instants ending in `Z`, and returns a valid empty calendar when there are no eligible events.
- Both operations document 401, 403 and 503 responses. Export generation failures return JSON `ErrorResponse`, never partial file bytes.

## Version 1.8.0 — Calendar owner query rejection

| | |
|---|---|
| Feature | Calendar Management (`src/specs/008-calendar-management`) |
| Version | 1.7.0 to 1.8.0 |
| Status | `accepted`, applied in 1.8.0 |

- Both `GET /calendar` and `GET /calendar/export` reject supplied `studentId` or `userId` query parameters with `400 VALIDATION_FAILED`. Ownership remains derived solely from the authenticated identity.

## API-GAP-AI-01 — AI Student Assistant implementation notes

| Field | Value |
|---|---|
| Feature | AI Student Assistant (UC-06), specs `src/specs/002-ai-prompt-endpoint/` and `src/specs/003-ai-assistant-safety/` |
| Status | `accepted` — implemented in `src/server` (AIRoute / AIController / AIGateway) and `src/client` (`features/assistant`) |

Differences between the implementation and the conventions of `openapi.yaml`:

1. **Paths.** The router is mounted at `/api/v1/ai` (this contract's base) and also at the unversioned `/api/ai`, with `/api/ai/prompt` kept as the phase 1 alias of `/chat`. Both mounts share one rate limiter. The web client calls `/api/v1/ai/chat` through the `/api/backend` forwarder, which allows only `ai/chat` and waits up to 25 s for it (the BE allows the Gemini call 20 s).
2. **Envelope.** Like the hub (API-GAP-HUB-01), the AI endpoint uses the backend `ServiceResponse` envelope `{ success, statusCode, payload: { message, data } }`. `400` lists problems in `payload.data.details[]` as plain strings, not `{ field, code, message }`, and there is no machine-readable `code`; clients branch on the HTTP status.
3. **snake_case.** `request_id` in the answer is snake_case, unlike the camelCase convention.
4. **429 and 503** carry `Retry-After`; no other contract operation defines them.
5. **Not implemented yet** (in `src/specs/003-ai-assistant-safety/contracts/ai-chat-api.md` but not served by the BE on `dev`): history `signature` checking, `flagged`, `sources`, `usage`, `428` notice acceptance, `GET /ai/me/quota`, `GET /ai/notice`, `POST /ai/notice/accept` and the `/api/admin/ai/*` endpoints. They are left out of this contract until the BE serves them.
## API-GAP-REG-01 — Activity Registration implementation notes

| Field | Value |
|---|---|
| Feature | Activity Registration (UC-10..UC-14), spec `src/specs/006-activity-registration/` |
| Status | `accepted` — implemented in `src/server` (RegistrationRoute / RegistrationController) |

The UC-14 assigned-activities list is `GET /manager/registrations/activities`; `GET /manager/activities` remains the Activity Management list (UC-18).

Notes on the registration operations added to `openapi.yaml` (tag `Activity Registration`):

1. **Envelope.** Like API-GAP-HUB-01, these endpoints use the backend's `ServiceResponse` envelope `{ success, statusCode, payload: { message, data } }`, not the YAML's `{ success, data }`. Field and rule errors are in `payload.data.details[]` as `{ field, code, message }`.
2. **Rule failures are 409 with a machine code** (`REGISTRATION_CLOSED`, `NOT_ELIGIBLE`, `ALREADY_REGISTERED`, `WAITLIST_AVAILABLE`, `ACTIVITY_FULL`, `SESSION_FULL`, `SCHEDULE_CONFLICT`, `CANCELLATION_CLOSED`, `INVALID_STATE`). The full table is in `src/specs/006-activity-registration/contracts/registration-api.md`.
3. **Two-step confirmations are resends.** `WAITLIST_AVAILABLE` is answered by resending with `joinWaitlist: true`; `SCHEDULE_CONFLICT` by resending with `acknowledgeConflicts: true`.
4. **Leaving a waiting list** is `DELETE /registrations/{registrationId}` (204) and keeps no Cancelled row (BR-REG-20); cancelling a Confirmed registration is `POST /registrations/{registrationId}/cancel`.
5. **Schema additions** (`src/db/registration_schema.sql`): `Activity.waitlist_enabled`, `Activity.cancellation_deadline`, `Activity.min_sessions_required`, `ActivitySchedule.capacity`, table `RegistrationSession`, sequence `registration_queue_seq`.
6. **Contract version** is not bumped here, to avoid clashing with the 1.3.0 bump on `feat/ai-assistant-ui`; bump it when both are merged.


## API-GAP-DISC-01 — Activity Discovery integration

`GET /activities` combines UC-04 filters and accent-insensitive text search for Students and Activity Managers. `GET /activities/{activityId}` is one shared response with Activity Registration; its registration fields and mutations remain authoritative. `POST|DELETE /activities/{activityId}/follow` are student-only, idempotent, and do not reserve a place. The additive `src/db/activity_discovery_schema.sql` migration grants `activity.discovery.read` to both read roles and adds topic, year eligibility and session access fields. UC-17 event producers use current `ActivityFollow` membership via `ActivityDiscoveryRepository.followerIds(activityId)`; notification creation and delivery remain with UC-17. All implemented responses use `ServiceResponse`, with filter errors in `payload.data.details[]`.

## Version 1.7.0 — change history of an activity (007 amendment, D-099, D-100)

| Field | Value |
|---|---|
| Version | 1.6.0 to 1.7.0 |
| Status | `accepted`, applied in 1.7.0 |

- **New operation** `GET /manager/activities/{activityId}/history` (permission `activity.manage`, scope as for reading the activity); schemas `ActivityHistoryEntry`, `ActivityHistoryChange`, `ActivityHistoryListResponse`.
- **Audit marker**: the descriptions of the manager writes no longer promise `actorScope: office-override`. A change from a parent scope is now recorded with `actorScope` `faculty` or `office` and the organizations. No request or response body of an existing operation changes.

## Version 1.8.0: account permission model (spec 008, UC-29)

Permissions move from the role to the account. Each role has a fixed allowed set and an editable default; each account has its own set inside the allowed set.

| Operation | Change |
|---|---|
| `GET /admin/users/{userId}/permissions` | new: the account set, the allowed set, the role default, version |
| `PUT /admin/users/{userId}/permissions` | new: replace one account's set (`If-Match`, reason) |
| `GET`, `POST /admin/roles/{roleId}/default-application` | new: preview and apply a role default to existing accounts |
| `GET /admin/roles`, `GET /admin/roles/{roleId}/permissions` | also allowed with `users.manage`; the response gains `allowed`; `permissions` is the default |
| `PUT /admin/roles/{roleId}/permissions` | edits the default only, no longer existing accounts; new `403`, `422` |
| `POST /admin/users`, `PUT /admin/users/{userId}/role` | optional `permissionIds` (the reviewed set); new `403`, `422` |
| `PATCH /admin/users/{userId}/status`, `POST /admin/users/{userId}/temporary-password` | `403 ADMINISTRATORS_MANAGE_REQUIRED` for another administrator; status adds `409 LAST_PERMISSION_HOLDER` |
| `AdminUser.permissions` | the account set |
| User and user-role import | a row concerning an administrator is invalid without `administrators.manage` |

New error codes: `PERMISSION_NOT_ALLOWED_FOR_ROLE` (422), `ADMINISTRATORS_MANAGE_REQUIRED` (403), `LAST_PERMISSION_HOLDER` (409). New permission code: `administrators.manage`.

Breaking for clients that relied on `PUT /admin/roles/{roleId}/permissions` changing existing accounts.

## Version 1.9.0: two filters of the manager activity list (007 amendment, D-105)

| Field | Value |
|---|---|
| Version | 1.8.0 to 1.9.0 |
| Status | `accepted`, applied in 1.9.0 |

`GET /manager/activities` gains two optional boolean query parameters: `manageable` (only rows whose `canManage` is true) and `createdByMe` (only activities the caller created). Both narrow the caller's scope and never widen it. Any value other than `true` or `false` is `400`. No response body changes.

## Version 1.10.0: paged Activity Discovery

| Field | Value |
|---|---|
| Version | 1.9.0 to 1.10.0 |
| Status | `accepted`, applied in 1.10.0 |

`GET /activities` gains optional `page` (default 1) and `limit` (default 12, at most 50) and returns `data.pagination { page, limit, hasMore }`. The server reads `limit + 1` rows to set `hasMore`, so no COUNT query runs. A non-integer or out-of-range value is `400`. A request with neither parameter now returns the first 12 activities, not all of them, so a client that needs more must ask for the next page.

## Version 1.11.0: notification preferences

| Field | Value |
|---|---|
| Version | 1.10.0 to 1.11.0 |
| Status | `accepted`, applied in 1.11.0 |

New `GET` and `PATCH /notifications/preferences` (student and manager). The object is `{ matrix, markReadOnOpen }`; `matrix` has one `{ inApp, email, push }` entry per notification type (`registration_result`, `activity_reminder`, `activity_change`, `activity_availability`, `activity_new`, `announcement`). A user with no saved row gets the defaults. `PATCH` is partial; a locked cell (`inApp` of `registration_result`, `activity_change`, `announcement`) set to false is `400 LOCKED_PREFERENCE`. The server skips creating a notification whose `inApp` is false and skips queueing the email delivery whose `email` is false. `push` is stored only. Types with no row here (requests, participation verification) are always delivered. New table `NotificationPreference` in migration `010`.

## Version 1.12.0: training policy sections and AI section suggestions (spec 010)

| Field | Value |
|---|---|
| Version | 1.11.0 to 1.12.0 |
| Status | `accepted`, applied in 1.12.0 |
| Spec | `src/specs/010-rag-section-suggestions/` |

1. `GET /manager/training-sections` (`activity.manage`): the 29 sections of the current training policy with a title and summary, for the section picker of the activity form.
2. `POST /manager/training-sections/suggestions` (`activity.manage` and `ai.chat.manager_tools`): the AI's top 3 sections for a description that has not been saved yet, each with a reason, a cosine distance and a confidence band. Retrieval-augmented: the model may only choose among sections retrieved from the pgvector index. `429` (`RATE_LIMITED`, `AI_QUOTA_EXCEEDED`) and `503` (`AI_UNAVAILABLE`) carry `retryAfterSeconds` (schema `AiRetryErrorResponse`). Unlike `/ai/chat` (API-GAP-AI-01) these use the `{ success, data }` envelope.
3. `ManagerActivity.trainingSection` (`ActivityTrainingSection`, nullable) and `trainingSection` in `ManagerActivityInput` and `ManagerActivityPatch` (`ActivityTrainingSectionInput`, nullable). A section chosen by a manager is stored as `proposed` in the existing `Activity.training_policy_key`, `training_section_key`, `section_classification` and `section_classification_reason` columns (migration 010). It never awards points.
4. New `ErrorResponse.code` values: `RATE_LIMITED`, `AI_QUOTA_EXCEEDED`, `AI_UNAVAILABLE`.
