# Research: System Administration

All Technical Context unknowns are resolved below. Each entry: Decision, Rationale, Alternatives. Facts come from the repository as of 2026-11-30 (`docs/api/openapi.yaml` v1.2.0, `src/db/schema.sql`, `src/server`, `src/client`).

## R1. Response envelope for the new endpoints

**Decision**: Use the contract envelope: success `{ success: true, data }`, errors `ErrorResponse { success: false, code, message, errors[] }`, as `SessionController` (`/api/v1/auth`) already does. Do not use the legacy `ServiceResponse` envelope that the hub uses.

**Rationale**: `CLAUDE.md` and the constitution say new endpoints follow `openapi.yaml` exactly. The client `api-client` already handles both shapes, so mixing is safe, and the hub's deviation is a recorded exception (`openapi-changes.md` API-GAP-HUB-01).

**Alternatives**: Legacy envelope (rejected: breaks contract tests, repeats the hub gap).

**Known wrinkle**: `ValidatorMiddleware.validateAccessToken` and `validateMethod` still send the legacy shape for `401` and `405`. The admin router uses its own contract-shaped middleware for token, permission and method errors so every admin response is contract-shaped (R4).

## R2. Route layout and middleware order

**Decision**: Mount under `/api/v1/admin/...` with one router per resource group (users, roles+permissions+faculties, categories, criteria, imports, audit-logs, reports). Order per constitution and CLAUDE.md: method → token → permission → content type (for bodies) → controller. `If-Match` is read in the controller and passed to the repository.

**Rationale**: Matches the hub routes (`createAdminServicesRoute`) and keeps files small. Lets the admin service-link router stay untouched.

**Alternatives**: One giant admin router (harder to review and test).

## R3. Database migration scope

**Decision**: One additive, idempotent `src/db/admin_schema.sql`, run after `hub_schema.sql`, added to `docker-init/00-myhcmus.sh` and `src/db/README.md`. It starts with a pre-flight check (like `hub_schema.sql`) and stops with a clear message if existing rows would break a new rule. Contents:

| Need | Current schema | Change |
|---|---|---|
| Exactly one role per account (BR-ADM-12) | `UserRole` primary key is `(user_id, role_id)`, so several roles are allowed | Pre-flight: fail with a list if any user has more than one role; then add a unique index on `UserRole(user_id)` |
| ETag / `If-Match` versions | No `version` on admin-edited tables (only `ServiceLink` has it) | Add `version INT NOT NULL DEFAULT 1` to `"User"`, `"Role"`, `"ActivityCategory"`, `"ScoreCriterion"`, `"ScoringPolicyVersion"` |
| Category active flag | `ActivityCategory` has no `is_active` | Add `is_active BOOLEAN NOT NULL DEFAULT TRUE` |
| Forced password change (003 GAP-M) | No column; `SessionService` returns `mustChangePassword: false` | Add `must_change_password BOOLEAN NOT NULL DEFAULT FALSE` to `"User"` |
| Import sessions | No table | Create `"ImportSession"` (id, resource, status, file name, validated rows as JSON, impact, result, created by, created/expires times, version) |
| Audit protection (BR-ADM-09) | `AuditLog` is just a table; the schema comment says append-only needs privileges | Add a trigger that rejects `UPDATE` and `DELETE` on `"AuditLog"` |
| Permission codes | Seeded: `criteria.manage`, `reports.view`, `hub.services.*`, `ai.*`; none for users, roles, audit | Insert `users.manage`, `roles.manage`, `audit.read`; grant them and the existing `criteria.manage`, `reports.view` to the administrator role only |
| Reports and impact queries | Tables exist | Add indexes only if the seeded-data timing (SC-007) fails; none planned |

**Rationale**: Constitution VII (additive, idempotent, documented) and CLAUDE.md database rules. Seed files are not edited; the migration adds codes with `ON CONFLICT DO NOTHING`.

**Alternatives**: Edit `schema.sql`/seed (forbidden); drop the old primary key (needs a pre-flight and risks data); app-only enforcement of one role (loses consistency under concurrency).

## R4. Authorization and "applies on the next request"

**Decision**: A new `RequireAdminAccess` factory (contract envelope) does: validate bearer token → look up the account state and permission in the database on every request (no caching) → `401 UNAUTHENTICATED`, `403 ACCOUNT_DISABLED` for an inactive account, `403 FORBIDDEN` when the permission is missing, `503` when the lookup fails. It reuses `IdentityStore.hasPermission` and adds an account-status lookup.

**Rationale**: `IdentityRepository.hasPermission` already reads `UserRole → RolePermission → Permission` and requires `is_active IS NOT FALSE` per call, so role, status and permission edits take effect on the next request (UC-29 A10) as long as nothing caches. JWT claims carry only `sub` and `name`, never the role.

**Permission map**:

| Operations | Permission |
|---|---|
| `/admin/users*`, `/admin/faculties`, imports for `users` and `user-role` | `users.manage` |
| `/admin/roles*`, `/admin/permissions` | `roles.manage` |
| `/admin/activity-categories*`, `/admin/score-criteria*`, imports for `score-criteria` and `activity-categories` | `criteria.manage` |
| `/admin/audit-logs` | `audit.read` |
| `/admin/reports/*` | `reports.view` |
| `/admin/semesters` (read-only lookup) | `criteria.manage` or `reports.view` |
| `/admin/organizations` (read-only list) | `users.manage` or `reports.view` |

An import is authorized by the permission of its `resource`. All five codes are protected from removal on the administrator role (spec FR-005).

**Alternatives**: One `admin.*` code (too coarse); reuse legacy `requirePermission` (wrong envelope, no `ACCOUNT_DISABLED`).

## R5. Safeguards for self-demotion and the last administrator

**Decision**: In one transaction, lock the administrator rows, and refuse (`409`) `PUT /admin/users/{id}/role` and `PATCH /admin/users/{id}/status` when the target is the acting administrator, or is the last active administrator. Codes: `SELF_PROTECTION` and `LAST_ADMINISTRATOR`. Refuse role-permission replacement that drops a protected code from the administrator role with `400 ROLE_POLICY_VIOLATION`.

**Rationale**: Closes the lock-out cases in the spec (FR-004, FR-005). Locking inside the transaction prevents two administrators demoting each other at once.

**Alternatives**: Client-only checks (not a boundary); allow self changes with a confirm (still locks out).

## R6. Optimistic concurrency

**Decision**: Follow the contract: single-resource responses carry `ETag: "<version>"`; mutations accept `If-Match`; a stale value returns `412 PRECONDITION_FAILED` with the current resource in the body; each successful write increments `version` in the same statement (`UPDATE ... WHERE id = $1 AND version = $2`). Requests without `If-Match` are accepted only where the contract does not require it (create, activate). The client keeps the version from the last read and, on 412, shows the latest state and asks for review.

**Rationale**: Same pattern as the hub (`parseIfMatch`, `generate412Response`), tested there.

## R7. Role-permission editing

**Decision**: `PUT /admin/roles/{roleId}/permissions` replaces the whole set in one transaction (delete + insert), bumps `Role.version`, requires `reason`, writes one audit entry with before/after code lists, and enforces the protected-code rule (R5). Role edits apply to all accounts of that role on their next request.

**Rationale**: Matches the contract (`replaceRolePermissions`) and spec FR-005/FR-006.

## R8. Audit trail

**Decision**: Every admin write inserts into `AuditLog` inside the same transaction (actor, entity type and id, action such as `user.role.update`, reason, before/after JSON). The audit table is append-only by trigger (R3). `GET /admin/audit-logs` is read-only, newest first, with the contract filters. `AuditLog.reason` is `NOT NULL`, so operations without a reason from the user get a fixed default text (for example the action name) instead of failing.

**Rationale**: BR-ADM-03, BR-ADM-09, spec FR-030/FR-031. Same approach as `ServiceLinkRepository`.

## R9. File upload and parsing (new dependencies)

**Decision**: Add `busboy` for multipart (the app uses `body-parser` only, with no upload support), `csv-parse` for CSV, and `read-excel-file` for XLSX (reads the first sheet to rows; no formula evaluation, smaller surface than the full SheetJS package). Parsing runs in memory with limits: 2 MB, 5,000 rows, 20 columns, one sheet, first sheet only; `.csv` and `.xlsx` accepted by extension and content signature. Limits come from optional env vars `ADMIN_IMPORT_MAX_BYTES`, `ADMIN_IMPORT_MAX_ROWS` and `ADMIN_IMPORT_TTL_MINUTES` (defaults 2,097,152, 5,000 and 60), listed in `server/.env.example`. Exact versions are chosen at install time after an advisory check.

**Rationale**: Hand-rolled CSV/XLSX parsing is riskier than maintained libraries. In-memory with hard limits avoids temp files and keeps Docker unchanged.

**Alternatives**: `multer` (heavier, writes files by default); full `xlsx` package (larger attack surface, history of advisories); CSV only (violates UC-29/UC-30 "CSV/XLSX").

**Installed versions (2026-11-30)**: server `busboy` 1.6.0, `csv-parse` 7.0.3, `read-excel-file` 9.3.20 (runtime), `ajv` 8.20.0, `yaml` 2.9.1, `@types/busboy` 1.5.5 (dev); client dev `ajv` 8.20.0 and `yaml` 2.9.1. `npm audit` lists no advisory for any of them. The four advisories in the server (`body-parser` high, `minimatch`, `qs`, `typedoc`) and none in the client were already present and are not from this feature.

## R10. Import session lifecycle

**Decision**: `POST /admin/imports` parses and validates in one request, stores an `ImportSession` (status `validated`, rows and per-row results as JSON, impact summary, expiry) and writes nothing else. `DELETE` cancels (status `cancelled`). `POST .../confirm` locks the session row, re-checks that nothing changed since validation (for users: the email/student-number set; for configuration: row versions), applies all valid rows in **one transaction** plus audit entries, stores `result`, and sets `confirmed`. Repeating confirm on a confirmed session returns the stored result without reapplying (idempotent). Expired sessions return `409 IMPORT_EXPIRED`. Invalid rows are skipped, never applied.

**Rationale**: Contract wording (UC-29 A2-A5, UC-30 A1-A4; spec FR-009..FR-014, SC-004).

**Generated passwords (Clarification Q2)**: Confirm creates accounts with a server-generated temporary password using the same rule as the create-account wizard (initials plus digits, per spec 003 GAP-C), stores only the bcrypt hash, sets `must_change_password`, and returns the plaintext values once in the confirm response (`result.credentials`). A repeated confirm returns the counts without credentials. This is a new response field, recorded as an API gap (see contracts/admin-api.md).

**Alternatives**: Validate lazily at confirm (no review step); store parsed file in a temp folder (cleanup and Docker volume issues).

## R11. Impact preview (UC-30 step 5)

**Decision**: Policy versions already have `POST .../preview`. For the other cases: `ActivityCategory` responses carry a read-only `activityCount`; the import review carries an `impact` summary (`affectedSemesters`, `affectedRecords`, plus per-row counts); criterion name/description edits show the count of `TrainingScore` rows referencing the criterion. Historical rules are protected by the policy-version model: a new range is always a new version with an effective semester, a used version is never edited (`POLICY_VERSION_IMMUTABLE`), and activation of a future semester leaves the current active version in force until its `activationAt`.

**Rationale**: Contract fields only need small additive additions; no new endpoint is needed.

**Alternatives**: A separate `/impact` endpoint per resource (more surface, same data).

## R12. Category in use

**Decision**: `DELETE /admin/activity-categories/{id}` returns `409 CATEGORY_IN_USE` when any `Activity` references it (spec FR-020, UC-30 A6), otherwise sets `is_active = false`. Reactivation is `PATCH { isActive: true }`.

**Rationale and risk**: The contract describes deactivation as safe for existing references, but UC-30 A6 explicitly says to block removal of a used category. The spec follows the use case. Consequence: a category in use can be renamed but not retired. If the team prefers deactivation to be allowed, only this rule and one test change; flagged for the demo.

## R13. Report definitions

**Decision** (full shapes in `contracts/admin-api.md`):

- **Registration trends** (Q4): per week within the scope, counts of `confirmed`, `waitlisted` and `cancelled` registrations as separate series, never summed. Other statuses (`pending_approval`, `rejected`) are not part of this report.
- **Training-score distribution** (Q5): per student, total `points_awarded` from `TrainingScore` for the semester; students grouped into bands `0-49`, `50-64`, `65-79`, `80-89`, `90-100` with counts; only awarded rows count, so unverified attendance never counts. Students with no awarded score are counted in the first band.
- **Activity organization**: counts of activities by status, by category and by organization, with registration and participation totals for the scope. Defined during contract work; every figure is checked against the seeded data.
- **Overview**: administrator dashboard totals (accounts by role, active activities, confirmed registrations, average score), already used by the 003 dashboard.
- Filters: `semesterId`, `academicYear`, `from`, `to`, `organizationId`; `to < from` returns `400 VALIDATION_FAILED`; no match returns zeros; a database failure returns `503` and never a cached value.

**Alternatives**: Month grouping, 10-point bands (rejected in clarification).

## R14. Client strategy

**Decision**: Continue the baseline, do not rebuild. Extend `features/admin-users` (service, mapper, hooks, components) for edit, role change, status, permission editing and the import wizard; add `features/admin-config`, `admin-reports` and `admin-audit`. Services keep the `*.service.factory.ts` mock/real switch; real services use `libs/api-client.ts` (which adapts both envelopes). `If-Match` is not generic in the client: it is set per call in the hub admin service (`features/services/admin/services/admin-hub.service.ts`), so the admin services follow that same pattern, or the shared client gains an optional version argument if that is simpler (decided in tasks). MSW handlers are added next to the existing ones, enforce the same rules (single role, last administrator, 412, import lifecycle) so the mock behaves like the server. `npm run gen:api` regenerates types after the contract edit. Contract checks: a client test validates every MSW handler response against `openapi.yaml` with the same helper approach as the server.

**Rationale**: Constitution VI and VIII, and the user's "continue from this; do not rebuild".

## R15. Real-mode verification of spec 003 (T105)

**Decision**: The server already exposes `/api/v1/auth/login`, `/me` and `/logout` (`SessionV1Route`), which removes GAP-A/E for the real path. Remaining baseline gaps to close or confirm in real mode: `initialPassword` on `POST /admin/users` (GAP-C), `mustChangePassword` from the database (GAP-M), `ACCOUNT_DISABLED` (GAP-N), `Profile.role` nullable (GAP-O), `ROLE_POLICY_VIOLATION` on create (GAP-H). T105 is run after the server work, as the last phase, using the 003 quickstart and `t105-checklist.md`.

## Resolved clarifications

None outstanding. Spec clarifications (Session 2026-11-30) are applied in R5, R7, R10 and R13.
