# Pull request notes: `feat/permission-model`

Branched from `dev` at `ff1ca75`. Part A amends spec 007; Part B is spec 008.

## Part A: cross-scope activity edit history (spec 007, FR-056 to FR-059)

- A change to an activity made from a parent scope (a faculty on a club activity, or the office) is marked in the audit row with `actorScope` and the organizations (D-099).
- New operation `GET /manager/activities/{activityId}/history` (contract 1.7.0) and a History tab on the manager's activity page (D-100).
- No migration and nothing to apply on Supabase for Part A.
- **Deferred**: the child organization is not notified of a parent-scope change (D-101); for the next functional group.
- Rows written before this change have no organization and show "Organization not recorded"; the old value `office-override` reads as `office`.

## Overlaps with other groups (Part A)

| Group | File | Change | Why |
|---|---|---|---|
| Profile | `src/server/tests/integration/profilePersistence.test.ts` | registers a resolver for the `@/` alias before loading the client API client | the test could not load on `dev` (D-103) |
| Activity discovery | `src/server/tests/integration/activityPublic.test.ts` (a 007 file about their path) | two checks no longer expect 404 for `/activities/landing` | their endpoint now exists (D-103) |
| Registration | `src/client/src/mocks/handlers/registrations.ts` | `GET /activities/{id}` falls through for ids only the manager mock holds | two mocks answer the same path (D-104) |
| Registration | `src/client/src/mocks/handlers/registrations.test.ts` | one stale path corrected to `/manager/registrations/activities` | failed on `dev` (D-104) |
| All client tests | `src/client/tests/setup.ts` | `fetch` gets a Node abort signal | on Node 24 every cancellable request failed in tests (D-104) |
| Administration (006) | audit log screen | shows the new marker keys inside the after values | same audit rows |

## Please check by hand (Part A)

- On the real database: edit a club activity as a faculty manager, open its History tab as the club manager, and look at the badge and the values.
- Activity discovery group: the real server answers `GET /activities/{activityId}` without a token with 401, while your mock shows the detail to a visitor.

## Part B: account permission model (spec 008)

### DB changes (affect every teammate's database)

- `src/db/migrations/008_permission_model.sql`: tables `RoleAllowedPermission` and `UserPermission`, column `User.permissions_initialized`, permission `administrators.manage` (929), four triggers and the function `apply_permission_catalogue()`.
- Authorization reads the account set only. A new permission needs a numbered migration (see `src/db/README.md`, "Permissions since 008").
- The Docker init now applies the numbered migrations up to 007, then `activity_discovery_schema.sql`, then the rest.
- Pre-existing bug repaired: `activity_discovery_schema.sql` writes its permission with id 920 and so renamed `users.manage`. After 008, running that file again is refused with a message. **Activity discovery group**: please give the permission another id in your file.

### Supabase apply step (team action, not done)

1. Look at what is recorded: `SELECT name FROM schema_migrations`.
2. `registration_schema.sql` and `activity_discovery_schema.sql` must have been applied; 008 stops without `activity.discovery.read`.
3. If the first administrator is not `SEED-ADMIN` there, set `PGOPTIONS="-c myhcmus.bootstrap_admin=<user_id>"`.
4. Run `sh db/migrate.sh` (007 files first, as listed in the 007 notes, then 008) with the Supabase connection set.
5. It stops, changing nothing, when a role grant is outside the allowed set (the message lists them) or a protected permission has no active administrator.
6. Record here the date, time and who ran it. Deploy the server of this branch at the same time: the older server reads role grants, the newer one account grants.

**Applied on Supabase at: not applied.** Nothing in this work connected to Supabase.

### Database checks run (throwaway containers, 2026-12-03)

| Check | Result |
|---|---|
| Fresh Docker initialisation | 001 to 008 and the discovery schema applied in the new order |
| 008 on a database at 007 without the discovery schema | refused with the message, no table created |
| Upgrade with 920 renamed, seven accounts (one disabled) | the five non-administrator accounts keep exactly their codes; the two administrators have `users.manage` back instead of the clobbering `activity.discovery.read`; `SEED-ADMIN` also gets `administrators.manage`; one audit row |
| Second run, with one emptied account | no difference, no new audit row |
| Empty database: migrations, then seed, then the other files, then the function | works, same catalogue |
| `permission_model_test.sql` | passes |
| `activity_schema_test.sql`, `hub_schema_test.sql` | pass |
| `admin_schema_test.sql` | on a full database only its `activities` import check fails (known, the file is for 001 and 002); the other checks pass |
| `schema_constraints_test.sql` (teammate's, issue #10) | fails on its table list, already before this branch; 008 adds `RoleAllowedPermission` and `UserPermission` to that list |

### Server (T009 to T018)

- Every permission check reads the account set inside the allowed set of the role: administration and manager routes, AI, hub, registration and discovery routes, `/api/v1/auth/*` and the older `/api/auth/me`.
- Server suite: 716 tests, 712 pass, 0 fail, 4 skipped. `tsc` with Node module settings reports four errors, all in files this branch does not change (`pdfReport.ts`, `ManagerActivityService.ts`, `ManagerAnnouncementService.ts`).
- Client gates on this phase (client unchanged): eslint, `tsc`, build clean; 983 tests pass.
- **Administration group (006)**: their tests changed because the rules changed: `adminUsers`, `adminAudit`, `adminLookups`, `adminReports`, `adminAccessMatrix` (integration), `AdminRepositories` and `importValidators` (unit). A role change or creation now audits the permission list; a manager can no longer be given `users.manage` or `reports.view`.

### Client (T019 to T027)

- Account page: edits that account's own permissions (reason, confirmation, `If-Match`), read-only with the reason for your own account, without `administrators.manage` on an administrator, or without `roles.manage`.
- Create account and role change: the default of the role is pre-filled and the reviewed set is what gets saved; only the allowed set is offered. Without `roles.manage` the pre-filled set is read-only.
- Role defaults: the allowed set is shown read-only; saving a default changes no existing account; "Apply default to existing accounts" lists the accounts first.
- Mock mode follows the same rules. Data already in a browser is upgraded once (D-032).
- Client gates: eslint, `tsc --noEmit`, build clean; client suite 1009 tests in 115 files, all pass; server suite 716 tests, 712 pass, 0 fail, 4 skipped.
- **Administration group (006)**: `RolePermissionsPanel.tsx` and `useRolePermissions.ts` removed, `RolePermissionsEditor.tsx` now edits role defaults. Their tests changed: `AccountDetailsView`, `CreateAccountWizard`, `RolePermissionsEditor`, `admin-users.mapper`, `mocks/handlers/admin-users`, `mocks/handlers/admin-roles-audit`.
- **Auth group**: `app/first-sign-in.integration.test.tsx` now waits until Confirm is enabled (the account cannot be confirmed before the role default is read).
- **AI and hub groups**: no screen or test of theirs changed; please re-check the chatbot after the merge.
