---

description: "Task list for System Administration (UC-29, UC-30, UC-31)"
---

# Tasks: System Administration (Users & Permissions, Configuration, Reports)

**Input**: Design documents from `src/specs/006-system-admin/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R15), data-model.md, contracts/admin-api.md, contracts/ui-contract.md, quickstart.md

**Tests**: REQUIRED. The constitution (Principle VIII) and the spec ask for server tests validated against OpenAPI and client tests for the error and empty states of every screen. Write each test task first and see it fail before the matching implementation.

**Organization**: Grouped by user story. Contract first, then database, then server, then client (constitution Principle II).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no unfinished dependency)
- **[Story]**: US1 users and roles, US2 user imports, US3 configuration, US4 reports, US5 baseline real-mode check
- Paths are from the repository root. `S/` = `src/server/`, `C/` = `src/client/`, `D/` = `src/db/`, `SPEC/` = `src/specs/006-system-admin/`.

## Conventions for every task

- Server: ESM TypeScript with `.ts` import suffixes, layering routes → controllers → services → repositories, tabs for indentation, contract envelope (`{ success: true, data }` / `ErrorResponse { success, code, message, errors[] }`) as in `S/src/controllers/SessionController.ts`. Check order: method → token → account active and permission → content type → validation → state (contracts/admin-api.md section 3).
- Every write and its `AuditLog` row run in ONE transaction. Repositories return plain typed values, never raw rows.
- Client: follow `C/.specify/memory/constitution.md`, use shared state components, theme tokens only, `zod` + `react-hook-form`, services via `*.service.factory.ts`, no changes to pages when switching mock/real.
- Every new or changed screen's component tests include a `401` case (session ended: the user is sent to sign-in) and a `403` case (the forbidden state is shown), in addition to loading, empty and error (constitution Principle IV).
- Git (CLAUDE.md): atomic commits with a one-line `type(scope): subject` (≤100 chars, no body); push once after the feature passes its gates; never commit to `dev`.

---

## Phase 1: Setup (contract, dependencies, samples)

**Purpose**: Contract first, then the dependencies and fixtures every phase needs.

- [X] T001 Get the team's (or user's) go-ahead to align `CLAUDE.md` with constitution v2.0.0, then edit only its "Scope" bullet about `docs/` and its "Database rules" wording about migrations in `CLAUDE.md`; if not approved, record the objection in `SPEC/research.md` and stop before T002
- [X] T002 Edit `docs/api/openapi.yaml` (users and roles): add `409` with codes `SELF_PROTECTION` and `LAST_ADMINISTRATOR` to `PUT /admin/users/{userId}/role` and `PATCH /admin/users/{userId}/status`; add `initialPassword` (string, minLength 8) and `400 ROLE_POLICY_VIOLATION` to `POST /admin/users`; add `400 ROLE_POLICY_VIOLATION` to `PUT /admin/roles/{roleId}/permissions` (removing a protected permission from the administrator role); add `mustChangePassword` (boolean) to `Profile`/current-user context and make `Profile.role` nullable; document `ACCOUNT_DISABLED` as returned by administration operations and sign-in only (spec KG-01); add `ErrorResponse.code` values `SELF_PROTECTION`, `LAST_ADMINISTRATOR`, `CATEGORY_IN_USE`, `ACCOUNT_DISABLED`, `PASSWORD_CHANGE_REQUIRED`; document the permission map (`users.manage`, `roles.manage`, `criteria.manage`, `audit.read`, `reports.view`) per contracts/admin-api.md section 1 (before editing, check whether the auth group already added any of these and do not duplicate)
- [X] T003 Edit `docs/api/openapi.yaml` (configuration and imports): add `409 CATEGORY_IN_USE` to `DELETE /admin/activity-categories/{categoryId}`; add read-only `activityCount` to `ActivityCategory` and `awardCount` to `ScoreCriterion`; add `impact { affectedSemesters[], affectedRecords }` to `ImportSession`; add `result.credentials[]` (`rowNumber`, `userId`, `email`, `temporaryPassword`; present only on the confirm response that created accounts) to `ImportSession`; write the import column templates and `ImportRowResult.errors[].code` list from contracts/admin-api.md section 5 into the `createImport` description
- [X] T003a Edit `docs/api/openapi.yaml` (temporary-password re-issue, API-GAP-08): add `POST /admin/users/{userId}/temporary-password` (permission `users.manage`, body `{ reason }` minLength 1, `200 { success, data: { temporaryPassword } }`, `404`, `409` for an inactive account, `401`, `403`) per contracts/admin-api.md; include it in the T005 change-log entry
- [X] T004 Edit `docs/api/openapi.yaml` (reports): replace the untyped `GenericReportResponse` for `GET /admin/reports/activities` and `/admin/reports/registrations` with the typed shapes in contracts/admin-api.md section 4; document the five fixed bands (`0-49`, `50-64`, `65-79`, `80-89`, `90-100`) and the "never summed" rule on `training-scores` and `registrations`
- [X] T005 Edit `docs/api/openapi-changes.md`: add an entry listing every change from T002–T004 against its API-GAP id, bump `info.version` in `docs/api/openapi.yaml` to `1.3.0`, add a change-log row dated 2026-11-30, and mark the 003 GAPs it closes (GAP-C, H, M, N, O)
- [X] T006 Run `npm run gen:api` in `C/` to regenerate `C/src/types/openapi.gen.ts`; check that `git diff` shows only the contract changes from T002–T004
- [X] T007 [P] Add server dependencies in `S/package.json` (`busboy`, `csv-parse`, `read-excel-file`; dev `ajv`, `yaml`, `@types/busboy`): run `npm view <pkg> version` and `npm audit` for each, install exact versions, and note each package's version and advisory result in `SPEC/research.md` R9
- [X] T008 [P] Add client dev dependencies in `C/package.json` (`ajv`, `yaml`) with the same version and advisory check
- [X] T009 [P] Create sample import files in `SPEC/samples/`: `users-valid.csv`, `users-mixed.csv` (a duplicate email, an unknown faculty, an invalid role, a student without student number), `user-role.xlsx`, `categories.csv`, `criteria-conflict.csv` (min greater than max, a second version for the same criterion, semester and activation time), `not-a-table.pdf`; document each file's expected row results in `SPEC/samples/README.md`

**Checkpoint**: Contract at 1.3.0, types regenerated, dependencies chosen.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: Database migration, server plumbing and client plumbing that every story uses. No story starts before this phase ends.

### Database

- [X] T010 Create `D/admin_schema.sql` per data-model.md: one transaction; pre-flight that stops with a readable list if any user has more than one role or two category names differ only by case or spaces, or two existing `"ScoringPolicyVersion"` rows share the same `(criterion_id, semester_id, activation_at)` (check the seeded versions explicitly so the new constraint cannot fail half-way); add `version INT NOT NULL DEFAULT 1` to `"User"`, `"Role"`, `"ActivityCategory"`, `"ScoreCriterion"`, `"ScoringPolicyVersion"`; add `activated_at TIMESTAMPTZ` (NULL = draft) to `"ScoringPolicyVersion"` and a unique constraint on `(criterion_id, semester_id, activation_at)`; add `is_active BOOLEAN NOT NULL DEFAULT TRUE` to `"ActivityCategory"`; add `must_change_password BOOLEAN NOT NULL DEFAULT FALSE` to `"User"`; unique index on `"UserRole"(user_id)`; create `"ImportSession"` (import_id, resource in `users`/`user-role`/`score-criteria`/`activity-categories`, status, file_name, total_rows, valid_rows, invalid_rows, rows JSONB, impact JSONB, result JSONB, created_by_user_id, created_at, expires_at, version); trigger rejecting `UPDATE` and `DELETE` on `"AuditLog"`; insert permissions `users.manage`, `roles.manage`, `audit.read` with `ON CONFLICT DO NOTHING` and grant them plus existing `criteria.manage` and `reports.view` to the administrator role only (existence checks); idempotent (`IF NOT EXISTS` / `pg_constraint` / `pg_trigger` checks); header comment in the style of `D/hub_schema.sql`. Do not edit `D/schema.sql`, seed files or `D/schema_constraints_test.sql`
- [X] T011 Create `D/admin_schema_test.sql` (manual, never run by Docker): checks single-role index, versions default 1, `activated_at` is NULL for existing policy versions, the unique constraint rejects a duplicate `(criterion_id, semester_id, activation_at)`, audit `UPDATE`/`DELETE` rejected, the administrator role holds the five protected codes and student and manager hold none, and a second run of `admin_schema.sql` changes nothing, in the style of `D/hub_schema_test.sql`
- [X] T012 Update `D/docker-init/00-myhcmus.sh` to apply `admin_schema.sql` after `hub_schema.sql` and update its echo line; update `D/README.md` with the run order, the new columns, the new permission codes, the manual apply command for an existing volume, and the one-role pre-flight; mount nothing new in `src/docker-compose.yml` unless the directory mount does not already include the new file (check first)
- [X] T013 (run by the author on a scratch copy of myHCMUS: second run idempotent, `admin_schema_test.sql` passes and rolls back clean) Apply T010 to a scratch database twice, then run T011; record the outcome in `SPEC/research.md` (not on shared data; ask before `docker compose down -v`)

### Server plumbing

- [X] T014 [P] Add optional import limits to `S/src/config/config.ts` (`ADMIN_IMPORT_MAX_BYTES` default 2097152, `ADMIN_IMPORT_MAX_ROWS` default 5000, `ADMIN_IMPORT_TTL_MINUTES` default 60; invalid values fall back to defaults) and document them in `S/.env.example`
- [X] T015 [P] Create `S/src/helper/adminResponses.ts`: `ok(res, data, status?)`, `fail(res, status, code, message, errors?)` with `WWW-Authenticate` on 401, `withEtag(res, version)`, re-export the existing `parseIfMatch` from `S/src/helper/validateServiceLinkRequest.ts` instead of writing a new one (move it to a shared helper only if it cannot be imported without pulling in hub code, and keep the hub import working), and `pageParams(query)` (Page and Limit from the contract, with limits) plus unit tests in `S/tests/unit/adminResponses.test.ts`
- [X] T016 (done as a separate `AdminAccessStore extends IdentityStore` in `S/src/repositories/AdminAccessRepository.ts` and `S/tests/helpers/adminFakes.ts`, so the teammates' `IdentityStore`, its repository and fakes stay untouched) Extend `IdentityStore` in `S/src/repositories/IdentityRepository.ts` with `getAccountState(userId): Promise<{ exists: boolean, isActive: boolean, mustChangePassword: boolean }>` (is_active `IS NOT FALSE` is active); keep existing methods unchanged; add the matching method to the fake in `S/tests/helpers/fakes.ts`
- [X] T017 Create `S/src/middleware/RequireAdminAccess.ts` (`createRequireAdminAccess(store)` returning `(permissionCode) => RequestHandler[]` for token → account → permission, contract envelope): `401 UNAUTHENTICATED` (reuse the JWT verification in `S/src/middleware/ValidatorMiddleware.ts`, then convert its failures to the contract shape), `403 ACCOUNT_DISABLED` for an inactive account, `403 PASSWORD_CHANGE_REQUIRED` when `mustChangePassword` is true, `403 FORBIDDEN` when the permission is missing, `503` when a lookup throws; a method guard returning contract-shaped `405` with `Allow`; no caching of any lookup; unit tests first in `S/tests/unit/RequireAdminAccess.test.ts` covering each outcome and "permission removed between two requests is refused on the second"
- [X] T018 Create `S/src/repositories/AdminAudit.ts`: `writeAudit(client, entry)` inserting into `"AuditLog"` using a `PoolClient` so callers pass their transaction, and `withTransaction(pool, fn)` that begins, commits and rolls back; the `reason` column is `NOT NULL`, so default it to the action name when the caller gives none; unit tests in `S/tests/unit/AdminAudit.test.ts` with a fake client (rollback on throw, audit written inside the same client)
- [X] T019 [P] Create `S/tests/helpers/openapiContract.ts`: loads `docs/api/openapi.yaml` with `yaml`, resolves `$ref`, converts `nullable` for `ajv`, and exports `assertMatchesContract(method, path, status, body)` that fails with the path, status and first validation error; self-test in `S/tests/unit/openapiContract.test.ts` using a known good and a known bad body
- [X] T020 [P] Create the shared admin types in `S/src/types/AdminUser.ts`, `AdminRole.ts`, `AdminConfig.ts`, `AdminImport.ts`, `AdminAudit.ts`, `AdminReport.ts` (plain interfaces and store interfaces such as `AdminUserStore`, `AdminRoleStore`, `AdminConfigStore`, `AdminImportStore`, `AdminAuditStore`, `AdminReportStore`) matching the contract fields
- [X] T021 Extend `AppOptions` and `createApp` in `S/src/app.ts` with the optional stores from T020 (production builds the repositories over `DbConnection.pool`, tests inject fakes) and a `createAdminRoutes(...)` mount point at `/api/v1/admin` placed after the hub admin route and before the 404 handler; no behavior change for existing routes; run the existing server suite to confirm nothing regressed
- [X] T022 [P] Add in-memory fakes for every admin store to `S/tests/helpers/fakes.ts` (`FakeAdminUserStore`, `FakeAdminRoleStore`, `FakeAdminConfigStore`, `FakeAdminImportStore`, `FakeAdminAuditStore`, `FakeAdminReportStore`) that implement the same business rules as the SQL (single role, last administrator, versions, audit entries recorded with each change, atomic apply) so integration tests exercise real logic

### Client plumbing

- [X] T023 (not needed: `api.*` already takes `headers`, `api.request` returns the response headers, and the hub service sends `If-Match` that way; the admin service does the same, and the new error codes were added to `api-client.ts`) Add an optional `ifMatch` argument (version) to the request options in `C/src/libs/api-client.ts` that sets `If-Match: "<version>"`, and read the `ETag` response header into the returned value where a caller asks for it; keep existing hub calls working; tests in `C/src/libs/api-client.test.ts` (sends the header, maps `412` to an `ApiError` with code `PRECONDITION_FAILED`, maps `403 ACCOUNT_DISABLED` to the existing disabled handling)
- [X] T024 [P] Create `C/tests/contract.ts`: the same OpenAPI validation helper as T019 for client tests (`assertMatchesContract(method, path, status, body)`), with a self-test
- [X] T025 [P] Extend the mock state in `C/src/mocks/db/types.ts` and `C/src/mocks/db/seed.ts` with `version` on accounts, roles, categories, criteria and policy versions, role-permission sets, categories with `activityCount`, criteria with policy versions and awards, import sessions, and an audit list; update `C/src/mocks/db/store.test.ts`
- [X] T026 (no change needed: every `/admin/*` path is already guarded by the administrator prefix rule in `getRoleForPath`, and the routes live at `/admin/users/[userId]`, `/admin/users/import` and `/admin/audit-logs`) Add the new admin routes to the cosmetic route guard in `C/src/libs/route-access.ts` (`/admin/users/[userId]`, `/admin/users/import`, `/admin/config`, `/admin/reports`, `/admin/audit`: administrator only) and its test; no change to `C/src/proxy.ts` unless the guard reads a separate list

**Checkpoint**: Migration applies twice cleanly; server has admin plumbing with tests; client has version and contract helpers.

---

## Phase 3: User Story 1 - Manage user accounts and roles (Priority: P1) 🎯 MVP

**Goal**: Administrators list, edit, change role, enable/disable accounts and edit role permissions, audited, enforced on the next administration request and current-user read, safe against self-lock-out and concurrent edits.

**Independent Test**: Against the real server, change a student's role to manager and see `GET /api/v1/auth/me` show the new role on the next request and the old one after reverting; grant the manager role `reports.view` and see a manager's reports call flip from refused to allowed and back; the audit shows every change (spec US1, SC-002).

### Tests for User Story 1 (write first, they must fail)

- [X] T027 [P] [US1] Unit tests `S/tests/integration/adminUsers.test.ts`: list/search/filter/pagination; edit with `reason`; role change leaves exactly one role; more than one role rejected with `ROLE_POLICY_VIOLATION`; disable and enable; `SELF_PROTECTION` when target equals the actor; `LAST_ADMINISTRATOR` when the target is the only active administrator (role change and disable); stale version returns a precondition-failed result carrying the current account; create stores a bcrypt hash of `initialPassword`, sets `mustChangePassword`, rejects a duplicate email or student number with `DUPLICATE_VALUE`; every change produces one audit entry with before and after; a failure part-way through a multi-field update (store throws after the first step) leaves the account unchanged and writes no audit entry
- [X] T028 [P] [US1] Unit tests `S/tests/integration/adminUsers.test.ts`: list roles and permissions; replace permissions bumps the role version, requires a `reason`, audits before and after code lists; removing any of `users.manage`, `roles.manage`, `criteria.manage`, `reports.view`, `audit.read` from the administrator role returns `ROLE_POLICY_VIOLATION` and changes nothing; unknown permission code returns `VALIDATION_FAILED`; stale version returns precondition-failed
- [X] T027a [P] [US1] Repository unit tests with a fake `query` (the style of `S/tests/unit/ProfileRepository.test.ts`) in `S/tests/unit/AdminRepositories.test.ts` and `AdminRoleRepository.test.ts`: the SQL issued for search, `UPDATE ... WHERE user_id = $1 AND version = $2`, role replacement and `FOR UPDATE` on administrator rows; a query that throws after the first statement causes `ROLLBACK`, no `COMMIT`, and no audit insert; a `0 rows` update is reported as precondition-failed with the current account; parameters are bound, never concatenated
- [X] T029 [P] [US1] Integration tests `S/tests/integration/adminUsers.test.ts` using `createApp({...fakes})` on a random port (set `process.env.JWT_SECRET` before `config.ts` is imported, as the other integration tests do): every admin users, faculties, roles and permissions operation returns a body that passes `assertMatchesContract`; `401` without a token, `403 FORBIDDEN` for a student and a manager, `403 ACCOUNT_DISABLED` for a disabled administrator, `405` with `Allow`; `ETag` on single-resource reads and `412` on a stale `If-Match`; a role change by administrator A shows in the target's very next `GET /auth/me` without a new token; granting or removing `reports.view` for the manager role flips that manager's next `GET /admin/reports/overview` between `403 FORBIDDEN` and `200`; a disabled account gets `ACCOUNT_DISABLED` on its next admin call and at sign-in
- [X] T030 [P] [US1] Integration tests `S/tests/integration/adminAudit.test.ts`: `GET /admin/audit-logs` is newest first, filters by `actorId`, `action`, `entityType`, `entityId`, `from`, `to`, rejects `to` before `from` with `VALIDATION_FAILED`, requires `audit.read`, and no `POST`/`PATCH`/`DELETE` exists (`405`)
- [X] T031 [P] [US1] Client tests: `C/src/mocks/handlers/admin-users.test.ts` extended for edit, role change, status and role permissions (each response passes `assertMatchesContract`; single role; `SELF_PROTECTION`; `LAST_ADMINISTRATOR`; `412`; protected-permission refusal; the audit handler is tested in T045); component tests listed in T042–T046

### Server implementation for User Story 1

- [X] T032 [US1] Create `S/src/repositories/AdminUserRepository.ts` implementing `AdminUserStore` over `"User"`, `"UserRole"`, `"Role"`, `"Student"`, `"Faculty"`: paginated search over full name, email and student number with `role`, `status`, `facultyId`, `sortBy` (`createdAt`, `fullName`, `email`), `sortOrder`; `getById`; `create` (user, role row, student row, bcrypt hash, `must_change_password = TRUE`); `update` (`UPDATE ... WHERE user_id = $1 AND version = $2`, version +1, 0 rows means precondition failed with the current account); `changeRole` (single `UserRole` row replaced; `SELECT ... FOR UPDATE` on administrator rows to apply the last-administrator rule inside the transaction); `changeStatus` (same locking); `updateAcademicInfo`; each write through `withTransaction` and `writeAudit` (actions `user.create`, `user.update`, `user.role.update`, `user.status.update`); `listFaculties`
- [X] T033 [US1] Create `S/src/repositories/AdminRoleRepository.ts`: list roles and permissions, `getRolePermissions`, `replaceRolePermissions` (delete and insert in one transaction, `Role.version` +1, audit `role.permissions.replace` with before and after code lists, checks the protected-code rule against the final set when the role is `administrator`)
- [X] T034 [US1] Create `S/src/repositories/AdminAudit.ts`: `list(filters, page)` newest first with the contract filters, joining the actor's full name; read-only (no write method)
- [X] T035 [US1] Create `S/src/services/AdminUserService.ts` and `S/src/services/AdminRoleService.ts`: validate input (field rules from the contract: `fullName` minLength 1, `reason` minLength 1, role one of `student`, `manager`, `administrator`, student requires `studentNumber` and `facultyId`, `initialPassword` minLength 8), call the stores, return typed results (`ok`, `notFound`, `invalid`, `duplicate`, `policyViolation`, `selfProtection`, `lastAdministrator`, `preconditionFailed`); no HTTP types in services
- [X] T036 [US1] Create `S/src/controllers/AdminUserController.ts`, `AdminRoleController.ts`, `AdminAuditController.ts` mapping results to contract responses with `ETag` on single-resource reads and writes, `201` with `Location` on create, `409` for `SELF_PROTECTION`, `LAST_ADMINISTRATOR` and `DUPLICATE_VALUE`, `412` with the current resource, `400 ROLE_POLICY_VIOLATION`, and `503` with a retryable message when the store throws (log the user id and kind, never the body)
- [X] T037 [US1] Create `S/src/routes/AdminUsersRoute.ts`, `AdminRolesRoute.ts`, `AdminAuditRoute.ts` with the check order from the Conventions section and permissions `users.manage` (users, faculties), `roles.manage` (roles, permissions), `audit.read`; mount them in `S/src/app.ts` under `/api/v1/admin/users`, `/roles`, `/permissions`, `/faculties`, `/audit-logs`
- [X] T037a [US1] Tests first for the password-change wiring: `S/tests/integration/forcedPasswordChange.test.ts` (an account whose `must_change_password` is set changes its temporary password through `PATCH /api/v1/profile/password` on `createApp` with an injected credential store: a wrong current password changes nothing, the right one stores the new hash and clears the flag, the temporary password stops working), the SQL of `PasswordCredentialRepository` (one `UPDATE` that sets the hash, clears `must_change_password` and bumps `version`), and `SessionService.me` reporting `mustChangePassword` from the database value. Finding corrected during implementation: the class named `InMemoryAuthRepository` already reads and writes the `"User"` table, so password changes already persisted; only the flag was missing. Login and `/auth/me` against a real database are covered by the real-mode run (T080)
- [X] T037b [US1] Add `S/src/repositories/PasswordCredentialRepository.ts` (the older store's two queries plus `must_change_password = FALSE` and `version = version + 1` in the same `UPDATE`) and use it in `S/src/app.ts` for `PasswordController` (`new AuthService(new PasswordCredentialRepository(DbConnection.pool))`, optional `passwordCredentialStore` in `AppOptions` for tests); the legacy `AuthRepository.ts`, `/api/auth/*` routes, `register` and `login` are not touched. Needs `admin_schema.sql` applied (the column), like every task of this feature. Auth/profile overlap: list it in the plan table and `SPEC/pr-notes.md`
- [X] T038 [US1] Make the session context read `User.must_change_password` instead of the hard-coded `false` in `S/src/services/SessionService.ts` and `S/src/repositories/SessionRepository.ts` (`getContext`), and update the session unit tests; this touches the auth group, so list it in the PR description

### Client implementation for User Story 1

- [X] T039 [P] [US1] Extend `C/src/features/admin-users/types/admin-users.ts` and `admin-users.dto.ts`, `mappers/admin-users.mapper.ts` (+ test) for `version`, `reason`, role-permission editing (no audit types here); extend `services/admin-users.service.ts` and its factory with `getAccount`, `updateAccount`, `changeRole`, `changeStatus`, `replaceRolePermissions` (real implementations pass `ifMatch`; audit reading lives only in `admin-audit`, T045); extend the mock service accordingly
- [X] T040 [US1] Extend MSW handlers in `C/src/mocks/handlers/admin-users.ts` (and `C/src/mocks/handlers/index.ts` if a new file is added) for `GET/PATCH /admin/users/{id}`, `PUT .../role`, `PATCH .../status`, and `PUT /admin/roles/{id}/permissions` with the same rules as the server (single role, last administrator, self-protection, protected permissions, `ETag`/`If-Match`, audit entries written to the mock audit list) so T031 passes
- [X] T041 [P] [US1] Create hooks in `C/src/features/admin-users/hooks/`: `useAccount.ts`, `useUpdateAccount.ts`, `useChangeRole.ts`, `useChangeStatus.ts`, `useRolePermissionEditor.ts` built on `useAsyncResource` and the existing mutation pattern; each mutation exposes pending, success, error, and a `conflict` state with the latest resource on `412`
- [X] T042 [US1] Create `C/src/features/admin-users/components/AccountDetailsView.tsx` (+ test) showing details, edit form (`zod` + `react-hook-form`, `reason` required), `ChangeRoleDialog.tsx` (single select of the three roles, confirm step, server guidance for the one-role rule), `StatusToggle.tsx` (confirm dialog, explanation for `SELF_PROTECTION` and `LAST_ADMINISTRATOR`), and a conflict banner that loads the latest values on `412`; loading, not-found and error states, plus `401` (sent to sign-in) and `403` (forbidden state) cases; mutations show pending, block double submit, show success or error
- [X] T043 [US1] Make `C/src/features/admin-users/components/RolePermissionsPanel.tsx` editable (+ update its test): checkbox list per role, review of added and removed permissions with a `reason`, confirm, `ROLE_POLICY_VIOLATION` explanation for the protected set, `412` handling, `401` and `403` cases; keep the read-only layout when the role cannot be edited
- [X] T044 [US1] Add the account details route `C/src/app/(protected)/admin/users/[userId]/page.tsx`, link rows in `UserListView.tsx` to it, and update `UserListView.test.tsx` (still covers loading, empty, error)
- [X] T045 [P] [US1] Create `C/src/features/admin-audit/` (the only home of the audit types, mapper, `services/admin-audit.service.ts` + factory + mock, `hooks/useAuditLog.ts`, and the MSW handler `C/src/mocks/handlers/admin-audit.ts` for `GET /admin/audit-logs` with its contract test, `components/AuditLogView.tsx` with filters for actor, action, entity type, date range, pagination) and the route `C/src/app/(protected)/admin/audit-logs/page.tsx`; tests for loading, empty ("No entries match"), error with retry, `401` and `403`; link from the admin navigation in `C/src/libs/navigation.ts`
- [X] T046 [US1] Add an `axe` check to the new and changed US1 component tests (account details, role dialog, permissions panel, audit view) following the pattern already used in the 003 tests

**Checkpoint**: US1 works in mock and real mode; role and status changes apply on the next administration request and current-user read; audit visible.

---

## Phase 4: User Story 2 - Bulk import users and roles (Priority: P1)

**Goal**: Upload CSV/XLSX → review valid and invalid rows → confirm applies valid rows atomically, once; cancel changes nothing; created accounts get one-time temporary passwords.

**Independent Test**: Upload `SPEC/samples/users-mixed.csv`; review shows each planted problem with a reason; confirm creates only valid accounts; second confirm changes nothing (spec US2).

### Tests for User Story 2 (write first)

- [X] T047 [P] [US2] Unit tests `S/tests/unit/importParsers.test.ts`: CSV and XLSX parse to rows with lowercase trimmed headers; unreadable, empty, over-limit (bytes and rows) and wrong-type files fail with `UNSUPPORTED_FILE`; extension and content signature must agree; blank rows skipped; formulas in XLSX read as plain values only
- [X] T048 [P] [US2] Unit tests `S/tests/unit/importValidators.test.ts`: `users` template (columns in contracts/admin-api.md section 5): duplicate email or student number inside the file and against existing accounts flagged `DUPLICATE_VALUE`; invalid role `INVALID_ROLE`; student without studentNumber or facultyId `REQUIRED`; unknown faculty `UNKNOWN_FACULTY`; `user-role` template: unknown user `UNKNOWN_USER`, two rows for one account `ROLE_POLICY_VIOLATION`, demoting the last administrator `ROLE_POLICY_VIOLATION`, unchanged role action `none`
- [X] T049 [P] [US2] Unit tests `S/tests/unit/AdminImportService.test.ts`: validate stores a session and writes nothing else; confirm applies only valid rows in one transaction and returns `created`, `updated`, `skipped`; created accounts get a generated temporary password (same rule as the wizard), `must_change_password` set, credentials returned once; second confirm returns the stored counts and no credentials; cancel then confirm returns `INVALID_STATE`; expired session returns `IMPORT_EXPIRED`; data changed since validation returns a conflict asking to validate again; a failure while applying leaves no partial changes and no audit entries
- [X] T050 [P] [US2] Integration tests `S/tests/integration/adminImports.test.ts`: multipart upload through `createApp({...fakes})` for the sample files, every response passes `assertMatchesContract`, `UNSUPPORTED_FILE` for `not-a-table.pdf`, `403` when a manager uploads, permission follows the `resource` (`users` needs `users.manage`; `score-criteria` needs `criteria.manage`), `GET`/`DELETE`/confirm lifecycle including the double-confirm case
- [X] T051 [P] [US2] Client tests: `C/src/mocks/handlers/admin-imports.test.ts` (CSV only, contract-valid responses, lifecycle, idempotent confirm) and the component tests in T058
- [X] T050a [P] [US2] Tests first for temporary-password re-issue: unit tests in `S/tests/integration/adminUsers.test.ts` (new value by the wizard rule, only the bcrypt hash stored, `mustChangePassword` set, audit `user.password.reissue` whose before/after values and reason never contain the password, `NOT_FOUND`, `409` for an inactive account) and an integration test in `S/tests/integration/adminImports.test.ts` for the lost-response recovery: confirm an import, discard the credentials, confirm again (counts only), re-issue for one created account, sign in with it, change the password; the response passes `assertMatchesContract`

### Server implementation for User Story 2

- [X] T052 [US2] Create `S/src/services/import/parsers.ts` (`parseUpload(fileName, buffer, limits)` using `csv-parse` and `read-excel-file`, first sheet only, limits from `S/src/config/config.ts`) and `S/src/middleware/ImportUpload.ts` (`busboy` multipart reader: exactly one `file` part and a `resource` field from the `ImportResource` enum, size limit enforced while streaming, contract-shaped `400 UNSUPPORTED_FILE` / `VALIDATION_FAILED`)
- [X] T053 [US2] Create `S/src/services/import/validators/userValidators.ts` and `userRoleValidator.ts` implementing the T048 rules against an `AdminUserStore` lookup interface and returning `ImportRowResult` objects (`rowNumber`, `status`, `action`, `errors[{ field, code, message }]`, `proposedValues`)
- [X] T054 [US2] Create `S/src/services/import/temporaryPassword.ts` implementing the same rule as the create-account wizard (spec 003 GAP-C: `KHTN@` + initials + last 4 digits of the student number; staff: 4 random digits using `crypto.randomInt`), with unit tests that mirror the client wizard's expected values for the same inputs (read the rule from `C/src/features/admin-users/components/CreateAccountWizard.tsx` and its test so both sides stay identical)
- [X] T055 [US2] Create `S/src/repositories/AdminImportRepository.ts` (`create`, `get`, `cancel`, `confirm`): `confirm` locks the session row (`FOR UPDATE`), returns the stored result if already confirmed, checks expiry and "data changed since validation" (for users: re-check email and student-number uniqueness; for user-role: re-check target roles), applies valid rows with the existing `AdminUserRepository` operations inside the SAME transaction, writes one audit entry per applied row (`import.confirm`, entity id = the affected user, reason includes the import id), stores `result`, sets `confirmed`; everything rolls back if any apply fails
- [X] T056 [US2] Create `S/src/services/AdminImportService.ts`, `S/src/controllers/AdminImportController.ts`, `S/src/routes/AdminImportsRoute.ts` (method → token → permission by `resource` → upload → controller; for `GET/DELETE/confirm` the permission comes from the stored session's resource) and mount at `/api/v1/admin/imports`; responses carry `impact` and, on the creating confirm, `result.credentials`; expired sessions return `409 IMPORT_EXPIRED`; confirmed-then-cancel returns `409 INVALID_STATE`
- [X] T056a [US2] Implement `POST /api/v1/admin/users/{userId}/temporary-password` (permission `users.manage`, reuse `S/src/services/import/temporaryPassword.ts` from T054, one transaction with the audit entry, value returned once, never logged) in `AdminUserService`, `AdminUserController` and `AdminUsersRoute`; make T050a pass

### Client implementation for User Story 2

- [X] T057 [US2] Create `C/src/features/admin-users/` import pieces: types and mapper for `ImportSession`/`ImportRowResult`, `services/admin-imports.service.ts` (real: multipart `FormData` via `api-client`) + factory + mock service, MSW handlers `C/src/mocks/handlers/admin-imports.ts` (CSV only; XLSX uploads return `UNSUPPORTED_FILE` with a message that the mock supports CSV only; this is the spec FR-035 exception; XLSX is verified by the backend tests in T047 and T050 and in the real-mode run; list it in the PR notes) with the same lifecycle and one-time credentials rules as the server
- [X] T058 [US2] Create `C/src/features/admin-users/components/ImportWizard.tsx` with steps upload → review (table of rows with status and reasons, exclude invalid rows, counts) → confirm → result (`created`, `updated`, `skipped`; temporary passwords shown once with a copy action and a note that they are not shown again; list cleared when leaving) plus cancel at any step, and a hook `useImportSession.ts`; tests for unsupported file, empty file, all-invalid file (confirm disabled), partial confirm, cancel, expired session, double-click confirm blocked, `401` and `403` cases, and an `axe` check; route `C/src/app/(protected)/admin/users/import/page.tsx` and a link from `UserListView.tsx`
- [X] T058a [US2] Add a "Re-issue temporary password" action to the account details view and to the import result in `C/src/features/admin-users/` (service in real, mock and factory, MSW handler, hook, confirm dialog, the value shown once with a copy action and a note that it is not shown again); tests for pending, success, error, `401` and `403`, and an `axe` check
- [X] T059 [US2] Add a client contract test in `C/src/mocks/handlers/admin-imports.test.ts` that validates every handler response against `docs/api/openapi.yaml` with `C/tests/contract.ts`

**Checkpoint**: US1 and US2 both work independently; import is atomic and idempotent.

---

## Phase 5: User Story 3 - Configure criteria and categories (Priority: P2)

**Goal**: System Configuration screen to list, create, edit, deactivate criteria (with policy-version ranges) and categories manually or by import, with impact review, effective semester and preserved history.

**Independent Test**: Edit a criterion range for next semester, review the impact, confirm: effective semester shown, current semester rules and awards unchanged, change audited (spec US3).

### Tests for User Story 3 (write first)

- [X] T060 [P] [US3] Unit tests `S/tests/unit/AdminConfigRepository.test.ts`: category name 1 to 100 characters, unique ignoring case and outer spaces (`DUPLICATE_VALUE`); `DELETE` returns `CATEGORY_IN_USE` when any activity uses it and deactivates otherwise; reactivation via `isActive: true`; criterion `code` unique; policy version `min_points <= max_points`, `semester_cap >= 0`, `weight >= 0`, one version per criterion, semester and activation time (`VALIDATION_FAILED` for range conflicts, `DUPLICATE_VALUE` for a second version with the same activation time; a second version in the same semester with a different activation time is accepted); a used version cannot be edited (`POLICY_VERSION_IMMUTABLE`); activation of a future `activationAt` leaves the current active version active (`scheduled`); activation supersedes the earlier version only when its time is reached; preview returns affected semesters, `affectedActivityCount`, `existingAwardCount` and never changes data; every change audited with before and after; stale version returns precondition-failed; a failure part-way through a manual update (for example a version activation that cannot finish) leaves the last valid configuration unchanged and writes no audit entry
- [X] T061 [P] [US3] Unit tests `S/tests/unit/AdminConfigImport.test.ts`: `activity-categories` and `score-criteria` templates (contracts/admin-api.md section 5): duplicates, missing fields, `RANGE_CONFLICT` for min greater than max, cap below zero, or a second version for the same criterion, semester and activation time; deactivating a used category row `CATEGORY_IN_USE`; rows touching a used version flagged `POLICY_VERSION_IMMUTABLE`; impact summary lists affected semesters and counts; partial confirm applies only valid rows atomically; cancel changes nothing
- [X] T062 [P] [US3] Integration tests `S/tests/integration/adminConfig.test.ts`: all category, criteria and policy-version operations pass `assertMatchesContract`; `403` without `criteria.manage`; `ETag`/`412`; imports with `resource` `activity-categories` and `score-criteria` end to end including a history check (awards and the active version before and after are equal)
- [X] T063 [P] [US3] Client tests: `C/src/mocks/handlers/admin-config.test.ts` (contract validation, rules above) and the component tests in T069–T070
- [X] T060a [P] [US3] Repository unit tests with a fake `query` in `S/tests/unit/AdminConfigRepository.test.ts` and `AdminImportRepository.test.ts` (style of `S/tests/unit/ProfileRepository.test.ts`): category-in-use check inside the transaction, `UPDATE ... WHERE ... AND version = $n`, status derivation from `activated_at` and `activation_at`, import confirm locking (`FOR UPDATE`) and idempotence, a throw after the first statement causes `ROLLBACK`, no `COMMIT` and no audit insert; parameters are bound, never concatenated

### Server implementation for User Story 3

- [X] T064 [US3] Create `S/src/repositories/AdminConfigRepository.ts` over `"ActivityCategory"`, `"ScoreCriterion"`, `"ScoringPolicyVersion"`, `"Semester"`, `"Activity"`, `"ActivityScore"`, `"TrainingScore"`: list with `activityCount` and `awardCount`, create, update (version check), deactivate (category in use check inside the transaction), policy version create (draft), activate (status rules; a used version is immutable), preview; policy version status is derived, never stored (`draft` = `activated_at IS NULL`; `scheduled` = activated and `activation_at` in the future; `active` = the latest activated version of the criterion and semester whose `activation_at <= now`; `superseded` = activated, `activation_at <= now`, with a later such version), and activation sets `activated_at` in the same transaction; audit actions `category.*`, `criterion.*`, `policy.create`, `policy.activate`
- [X] T065 [US3] Create `S/src/services/import/validators/configValidators.ts` and `criteriaValidator.ts` (rules from T061), extend `AdminImportRepository.confirm` to apply `activity-categories` and `score-criteria` rows through `AdminConfigRepository` inside the same transaction (creating drafts for policy versions, never editing a used version), and fill `impact` during validation
- [X] T066 [US3] Create `S/src/services/AdminConfigService.ts`, `S/src/controllers/AdminConfigController.ts`, `S/src/routes/AdminConfigRoute.ts` for `/api/v1/admin/activity-categories` and `/api/v1/admin/score-criteria` (including policy-version sub-routes), permission `criteria.manage`, same check order, `ETag`/`If-Match`, `409 CATEGORY_IN_USE`; mount in `S/src/app.ts`

### Client implementation for User Story 3

- [X] T067 [P] [US3] Create `C/src/features/admin-config/` types, DTOs, mappers (+ test), services (`admin-config.service.ts`, mock, factory) for categories, criteria, policy versions, preview and the shared import service from US2 (resource `activity-categories` and `score-criteria`)
- [X] T068 [US3] Add MSW handlers `C/src/mocks/handlers/admin-config.ts` with the same rules as the server (unique names, category in use, policy version immutability, effective semester, preview, `ETag`/`412`, audit) and register them in `C/src/mocks/handlers/index.ts`; seed at least one used category and one used policy version in `C/src/mocks/db/seed.ts`
- [X] T069 [US3] Create `C/src/features/admin-config/components/ConfigurationView.tsx` (criteria with active range and effective semester, categories with status and activity count; loading skeleton, empty ("No criteria", "No categories") and error with retry per list), `CategoryForm.tsx`, `CriterionForm.tsx`, `PolicyVersionForm.tsx` (`zod`: min at most max, cap at least 0, weight at least 0, semester required), `ImpactReview.tsx` (affected semesters, record counts, effective semester, explanation that the current rules stay active until a future semester, no retroactive edits), and a deactivate confirm that explains `CATEGORY_IN_USE`; mutations show pending, block double submit, show success or error, handle `412`
- [X] T070 [US3] Reuse the US2 `ImportWizard` for configuration imports by passing the resource (no duplicate component): extend it with the `impact` panel and per-resource column help; tests for conflicting ranges flagged, partial confirm and cancel; route `C/src/app/(protected)/admin/configuration/page.tsx`; link from navigation; `axe` checks on the new components
- [X] T071 [US3] Component tests `C/src/features/admin-config/components/ConfigurationView.test.tsx` for loading, empty, error, used-category block, future-semester effective-date message, `401` and `403` cases, and failed save keeping the last valid configuration

**Checkpoint**: US3 works in mock and real mode; history unchanged after any configuration change.

---

## Phase 6: User Story 4 - View system reports (Priority: P3)

**Goal**: System Reports screen with the three areas, filters, metrics, chart, table, breakdown, zero-data and error states.

**Independent Test**: Open each area with a semester filter and compare totals with SQL counts on the seed; an empty range shows zero-data; a stopped database shows error with retry (spec US4).

### Tests for User Story 4 (write first)

- [X] T072 [P] [US4] Unit tests `S/tests/unit/AdminReports.test.ts`: `to` before `from` returns `VALIDATION_FAILED` with field `to`; registrations report returns separate `confirmed`, `waitlisted`, `cancelled` totals never summed and Monday-start weekly rows inside the scope only; training-scores returns exactly the bands `0-49`, `50-64`, `65-79`, `80-89`, `90-100`, each student counted once by summed `points_awarded`, students without awards in `0-49`, unverified attendance not counted; activities report returns `byStatus`, `byCategory`, `byOrganization`; no matching data returns zeros and empty arrays; a store failure surfaces as an error (never cached data)
- [X] T073 [P] [US4] Integration tests `S/tests/integration/adminReports.test.ts`: the four report operations pass `assertMatchesContract` including the empty case, `403` without `reports.view` (student, manager), `400` for a bad date range, `503` when the store throws
- [X] T074 [P] [US4] Client tests: `C/src/mocks/handlers/admin-reports.test.ts` (contract validation, same band, weekly and zero rules) and the component tests in T078

### Server implementation for User Story 4

- [X] T075 [US4] Create `S/src/repositories/AdminReportRepository.ts` with read-only aggregate SQL over `"Activity"`, `"Registration"`, `"Participation"`, `"Attendance"`, `"TrainingScore"`, `"Organization"`, `"ActivityCategory"`, `"Semester"` for overview, activities, registrations (weekly via `date_trunc('week', registered_at)` filtered by scope) and training scores (per-student sum of `points_awarded`, band counts); no writes; parameterized queries only
- [X] T076 [US4] Create `S/src/services/AdminReportService.ts`, `S/src/controllers/AdminReportController.ts`, `S/src/routes/AdminReportsRoute.ts` for `/api/v1/admin/reports/{overview,activities,registrations,training-scores}` with permission `reports.view`, filter parsing (`semesterId`, `academicYear`, `from`, `to`, `organizationId`), `Cache-Control: no-store`, mount in `S/src/app.ts`; keep the existing dashboard overview shape unchanged

### Client implementation for User Story 4

- [X] T077 [US4] Create `C/src/features/admin-reports/` types, mappers (+ test), `services/admin-reports.service.ts` (+ mock, factory), MSW handlers `C/src/mocks/handlers/admin-reports.ts` computed from the mock state with the same rules as the server, and hooks `useReport.ts` that clear previous data on filter change and on error (never show old values as current)
- [X] T078 [US4] Create `C/src/features/admin-reports/components/ReportsView.tsx` (area selector, filters semester, date range, organization with client-side range validation before any request), `MetricsPanel.tsx`, `ReportChart.tsx` (simple accessible bars from existing tokens, with a text table alternative), `ReportTable.tsx`, `BreakdownPanel.tsx` (shown inline under the metrics, D-014), and zero-data, loading and error-with-retry states; no export control; tests for each state, invalid range message, zero-data, error clears values, breakdown opens, `401` and `403` cases, and an `axe` check; route `C/src/app/(protected)/admin/reports/page.tsx`; navigation link

**Checkpoint**: US4 works in mock and real mode; totals match the seed.

---

## Phase 7: User Story 5 - Verify the admin baseline against the real server (Priority: P2)

**Goal**: The spec 003 admin screens and sign-in flows run in real mode against the Docker stack, and defects are fixed. Depends on US1 (server users) and US2 only for the wizard's temporary password.

**Independent Test**: Switch `NEXT_PUBLIC_API_MODE` to `real`, run the 003 quickstart and `t105-checklist.md`; no page or component code changes for the switch (spec US5).

- [X] T079 [US5] Make the create-account wizard's real service send the chosen temporary password as `initialPassword` in `C/src/features/admin-users/services/admin-users.service.ts` and map `ROLE_POLICY_VIOLATION`, `DUPLICATE_VALUE` and `ACCOUNT_DISABLED` responses; update the mapper and tests so mock and real send the same body (GAP-C, GAP-H)
- [ ] T080 **BLOCKED (needs the Docker daemon (not running in the autonomous session))** [US5] Start the stack with `docker compose up --build` in `src/` (ask the user before `docker compose down -v`), apply `D/admin_schema.sql` if the volume already existed, set `NEXT_PUBLIC_API_MODE=real` and `BACKEND_API_URL` in `C/.env.local`, and run `C/specs/003-auth-dashboard-admin-users/quickstart.md` and `t105-checklist.md` sections A–H against it; write each result and defect into `C/specs/003-auth-dashboard-admin-users/t105-checklist.md`
- [ ] T081 **BLOCKED (depends on T080 findings)** [US5] Fix each defect found in T080 in the smallest correct place (client for client defects, server for server defects), each with a test, as separate atomic commits; confirm `git status` shows no changes under `C/src/app`, `C/src/components` or `C/src/features` from the mock to real switch itself (SC-009 of spec 003)
- [ ] T082 **BLOCKED (needs real-mode timings from T080)** [US5] Fill the "Manual timing (SC-007)" table in the 003 checklist with real-mode timings, tick T105 in `C/specs/003-auth-dashboard-admin-users/tasks.md`, and update that spec's `HANDOFF.md` with the real-mode result

**Checkpoint**: Baseline verified in real mode; T105 closed.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Gates, documents, PR notes, end-to-end run.

- [X] T083 [P] Create `SPEC/pr-notes.md` (the PR description source) listing the database migration and Docker init change (affects every teammate's Docker DB; how to apply to an existing volume), new env vars, new server dependencies with versions, the contract version bump, files touched in other groups (auth `SessionService`, `PasswordController`, `app.ts` password store and the new `PasswordCredentialRepository`, the move of the password store from memory to the database; profile password change), known gap KG-01 (disabled users with a valid token can still call profile, hub and AI routes; the auth owner fixes it on a `fix/` branch), the demo points and the post-merge checks from plan.md "Overlap" table, and the mock's CSV-only limitation (spec FR-035 exception)
- [X] T084 [P] Update `S/README` or the existing server docs only where they list routes or environment variables (check first; skip if none), and regenerate server docs comments for new controllers following the existing JSDoc style in `S/src/controllers/HubController.ts`
- [X] T085 [P] Security pass on the new surface: confirm no admin route is reachable without token and permission (iterate every route in `S/tests/integration/adminAccessMatrix.test.ts`, a table of operation, method and expected status for no token, student, manager, administrator, disabled administrator), no secrets or passwords in logs or audit values (audit `before_values`/`after_values` never include `password_hash` or temporary passwords), upload limits enforced, SQL parameterized; automated accessibility checks exist for the account list, account details, create-account wizard, role permissions, audit log, import wizard, configuration and reports screens
- [X] T086 Run the full gates: `npm test` in `S/`; `npm run test`, `npx eslint .` and `npm run build` in `C/`; fix failures; record the results in `SPEC/pr-notes.md`
- [ ] T087 **PARTIAL: `admin_schema.sql` run twice on the Docker database OK; remaining: quickstart in real mode, `admin_schema_test.sql` on a scratch database, `samples/timing-check.ps1`** Run `SPEC/quickstart.md` sections 3 to 8 manually in real mode against Docker for all three use cases, and sections 2 to 6 in mock mode; record pass or fail per step in `SPEC/pr-notes.md`; add a repeatable seed-based timing script `SPEC/samples/timing-check.ps1` (or a documented command list): generate a 500-row valid users CSV, time upload, validate, review and confirm against the real server, and time each of the four report operations ten times on the seeded data; pass criteria: the 500-row server steps finish in seconds and every report answers in under 3 seconds (SC-003, SC-007); record the numbers; run `D/admin_schema_test.sql` on a scratch database and `admin_schema.sql` twice
- [X] T088 Run `/speckit-analyze` over the spec, plan and tasks before the final push, fix any inconsistencies it reports, and confirm every FR and SC in `SPEC/spec.md` is covered by at least one task and one test
- [X] T089 Allow the new admin paths through the `/api/backend` forwarder allowlist `C/src/libs/backend-path.ts` (shared with the hub and profile groups; listed in `SPEC/pr-notes.md`), with a test that scans the admin services for every `/admin/...` path (commit `b2765b9`); found in the first real-mode run

---

## Phase 9: Select lookups (decision D-021)

**Goal**: replace the typed semester and organization inputs with selects filled from read-only endpoints.

- [X] T090 Contract first: `GET /admin/semesters` (new, `AdminSemester`), read permissions and `400` on `GET /admin/organizations`, version 1.4.0, `openapi-changes.md`, regenerated client types
- [X] T091 [P] Server: `AdminLookupRepository`, `AdminLookupService`, `AdminLookupController`, `AdminLookupsRoute` (any-of permission check `anyPermission` in `RequireAdminAccess`), mounted in `app.ts`; unit tests `S/tests/unit/AdminLookups.test.ts`, integration tests `S/tests/integration/adminLookups.test.ts` validated by `assertMatchesContract`, and both routes in `S/tests/integration/adminAccessMatrix.test.ts`
- [X] T092 [P] Client: `C/src/features/admin-lookups/` (service, hooks, `LookupSelect`, `SemesterSelect`, `OrganizationSelect`), MSW handlers `C/src/mocks/handlers/admin-lookups.ts` with the server's rules, forwarder allowlist entries
- [X] T093 Replace the typed inputs in the reports filters (`ReportsView`) and the rule-version form (`CriteriaSection`); the user list filters have no semester or organization input and the `listUsers` contract has none, so they are unchanged
- [X] T094 Tests for each select: loading, empty, error with retry, `403`, `401` and `axe` (`LookupSelect.test.tsx`), contract-validated handler tests (`admin-lookups.test.ts`), and the screens' tests updated to pick from the selects
- [X] T095 Open the category and criterion edit forms in a modal pop-up, and add the missing criterion edit (name and description), with tests (D-022)
- [X] T096 Merge the "Service Links" and "University Services" navigation items into one "University Links" page with in-page management for administrators (D-023)

---

## Dependencies & Execution Order

### Phase dependencies

- **Phase 1 (Setup)**: T001 first (approval); T002–T006 in order (contract before types); T007–T009 any time after T001.
- **Phase 2 (Foundational)**: needs T002–T006 for contract helpers; database T010–T013 in order; server T014–T022 and client T023–T026 can run in parallel with each other. Blocks all stories.
- **US1 (Phase 3)**: after Phase 2. Server T032–T038 before real-mode use; client T039–T046 can proceed in mock mode in parallel with the server.
- **US2 (Phase 4)**: after Phase 2; reuses `AdminUserRepository` (T032) for applying rows, so start the server part after T032.
- **US3 (Phase 5)**: after Phase 2; its import part (T065, T070) needs the import engine from US2 (T052–T056, T058).
- **US4 (Phase 6)**: after Phase 2; independent of US1–US3.
- **US5 (Phase 7)**: after US1 server work (T032–T038) and T079; best run after US2 so the wizard and import both exist.
- **Polish (Phase 8)**: after the desired stories.
- **Select lookups (Phase 9, D-021)**: after US3 and US4, because it changes the rule-version form and the reports filters.

### Added-task ordering (letter-suffixed IDs keep the original numbers stable)

- T003a (re-issue operation in the contract) comes before T005's change-log entry and T006.
- T037a (tests) → T037b (password store moves to the database) → T038 (session reads the flag). T037b needs T032 (`POST /admin/users` with `initialPassword`) and T010.
- T050a (tests) → T056a (re-issue operation) → T058a (client action); T056a reuses T054.
- T027a runs with the other US1 tests; T060a with the other US3 tests; both come before the repositories they cover.

### Within each story

Tests first (they must fail) → types and repositories → services → controllers and routes → client service and mocks → hooks → components → routes → `axe`.

### Parallel opportunities

- Phase 1: T007, T008, T009 together.
- Phase 2: T014, T015, T019, T020, T022 (server) and T023, T024, T025 (client) together.
- US1: T027–T031 together; T039 and T045 together.
- US2: T047–T051 together; US3: T060–T063 together; US4: T072–T074 together.
- After Phase 2, US1, US4 and the server half of US2 can be done by different people at once; US3 follows US2's import engine.

### Parallel example: User Story 1 tests

```text
Task: "Unit tests S/tests/integration/adminUsers.test.ts"
Task: "Unit tests S/tests/integration/adminUsers.test.ts"
Task: "Integration tests S/tests/integration/adminUsers.test.ts"
Task: "Integration tests S/tests/integration/adminAudit.test.ts"
```

---

## Implementation Strategy

### MVP first (User Story 1 only)

1. Phase 1 (contract and dependencies) and Phase 2 (migration, plumbing).
2. Phase 3 (US1).
3. Stop and validate: change a role against Docker and see the new role in `/auth/me` and the reports permission flip on the next request; audit shows it.

### Incremental delivery

1. US1 → demo (accounts, roles, permissions, audit).
2. US2 → demo (bulk import with review and one-time passwords).
3. US3 → demo (configuration with impact and effective semester).
4. US5 → close T105 in real mode.
5. US4 → demo (reports).
6. Polish → PR with the notes from T083.

### Submission-week note (constitution)

Everything required must be complete and submittable by Friday 23:59. If time runs short, cut in this order: US4 report breakdown panel (T078 part), the audit filters (T045), then US3 imports (T065, T070); keep US1, US2 and the real-mode check (US5).

---

## Notes

- [P] tasks touch different files with no unfinished dependency.
- Each story is independently completable and testable; US3 imports and US5 depend on earlier work as listed above.
- Verify tests fail before implementing; commit after each task or logical group using the one-line format.
- Open items to confirm during the work: whether the auth group already added any of the T002 contract items (check before editing); the exact `activities` report totals against the seed (T004, T075); the category deactivation rule (research R12) at the demo; known gap KG-01 (spec) is left to the auth owner.
