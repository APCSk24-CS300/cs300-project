# PR notes: System Administration (UC-29, UC-30, UC-31)

Source for the PR description and the team demo. Kept up to date while the feature is built. Spec: `src/specs/006-system-admin/spec.md`.

## Database changes (affect every teammate's Docker DB)

- New migration `src/db/admin_schema.sql`, applied by `src/db/docker-init/00-myhcmus.sh` after `hub_schema.sql` (only when the data volume is empty). Documented in `src/db/README.md`.
- To get it on an existing volume without re-seeding: `psql -h localhost -U <user> -d myHCMUS -v ON_ERROR_STOP=1 -f db/admin_schema.sql`. Do not run `docker compose down -v` without asking.
- It stops before changing anything if an account has more than one role, two category names differ only by case or spaces, or two policy versions share criterion, semester and activation time.
- Adds: `version` on `"User"`, `"Role"`, `"ActivityCategory"`, `"ScoreCriterion"`, `"ScoringPolicyVersion"`; `"User".must_change_password`; `"ActivityCategory".is_active` and an identity on its id; `"ScoringPolicyVersion".activated_at`; unique indexes (one role per account, category names, policy version per criterion, semester and activation time); table `"ImportSession"`; a trigger that rejects UPDATE and DELETE on `"AuditLog"`; permissions `users.manage` (920), `roles.manage` (921), `audit.read` (922), granted with `criteria.manage` and `reports.view` to the administrator role only.
- Verified by the author on a scratch copy of myHCMUS: run twice (second run idempotent), `admin_schema_test.sql` passes and rolls back clean.

## Overlap with other functional groups (check after merge)

| Group | What this PR touches | Post-merge check |
|---|---|---|
| Auth / session | `src/server/src/app.ts` (admin routes, password store), `SessionRepository` and `SessionService` (read `must_change_password` instead of the hard-coded `false`), new `PasswordCredentialRepository` used by the password-change route (same queries as before plus clearing the flag). The legacy `/api/auth/*` routes and `AuthRepository.ts` are not changed. | Sign in as admin, manager and student; an administrator-created account signs in with its temporary password and must change it; after the change it works normally. |
| Profile | The password-change path (see Auth). Administrators edit `User` full name and phone through the admin API; `User.version` is added. | Profile edit, avatar and password change still work. |
| University Services Hub | Shares the permission tables and the administrator role; new codes are granted to the administrator only. The two hub tabs are merged into one "University Links" page (D-023): hub page title and navigation label renamed for every role, `AdminServiceLinks` gets an `embedded` prop, `/admin/services` redirects to `/services?manage=1`. | Hub list for every role; "Manage links" on the page for the administrator only; add, edit, deactivate and reactivate a link. |
| Seed data | Not edited. New codes and columns come from the migration. | Seed accounts still sign in. |
| AI assistant | Role-permission editing can change `ai.*` permissions. | Chatbot still works for all three roles after a role-permission edit and revert. |

## Known gap (for the auth owner, a `fix/` branch)

- **KG-01**: a disabled user, or one whose role changed, with a still-valid token can still call profile, hub and AI routes. This feature enforces status and permissions on `/api/v1/admin/*`, sign-in and the current-user context only.

## Gitignored or local-only files

- `CLAUDE.md` is gitignored in this repository. Its edit for this feature (the `docs/` and migrations wording, aligned with constitution v2.0.0) exists only locally; the team has to apply the same wording to their copy.
- `src/client/gates.log` is a scratch file and is not committed.

## New dependencies and environment variables

- Server: `busboy` 1.6.0, `csv-parse` 7.0.3, `read-excel-file` 9.3.20 (runtime); `ajv` 8.20.0, `yaml` 2.9.1, `@types/busboy` 1.5.5 (dev). Client dev: `ajv` 8.20.0, `yaml` 2.9.1. `npm audit` lists no advisory for any of them.
- Optional server variables (defaults apply): `ADMIN_IMPORT_MAX_BYTES` (2097152), `ADMIN_IMPORT_MAX_ROWS` (5000), `ADMIN_IMPORT_TTL_MINUTES` (60). Listed in `src/server/.env.example`.
- No Docker or Compose file changed (the init script gained one line).

## Contract

- `docs/api/openapi.yaml` 1.2.0 to 1.3.0 and `openapi-changes.md` (API-GAP-ADM-01). Types regenerated with `npm run gen:api`.

## Mock mode

- The mock accepts CSV import files only (XLSX is verified by the backend tests and in real mode), spec FR-035 exception.

## US3 (System Configuration)

- **Database**: no new change; it uses the columns added by `admin_schema.sql` (`ActivityCategory.is_active` and identity, `ScoringPolicyVersion.activated_at` and the unique index, `version` columns).
- **Overlap**: none outside the admin area. The Profile interests panel reads categories; `ActivityCategory.description` is now always a string.
- **Not verified against a real database**: the SQL of `AdminConfigRepository` (categories with usage counts, criteria with versions and award counts, policy version creation and activation, preview counts) is checked only with scripted queries. Run the quickstart section 5 against Docker.
- **Mock**: configuration state lives in the mock database under `config` and is created on first use; imports of categories and criteria work for CSV only.

## US4 (System Reports)

- **Database**: no change. Read-only SELECTs over existing tables (`Activity`, `Registration`, `Participation`, `TrainingScore`, `Recognition`, `Student`, `User`, `UserRole`, `Role`, `Organization`, `ActivityCategory`, `Semester`).
- **Not verified against a real database**: `AdminReportRepository` SQL was written against the column names in `schema.sql` (checked by reading, not executed) and tested only with a recording pool. Run the four reports on the seeded Docker database before merging; the 3-second target (SC-003) is untested.
- **Behaviour to review**: weeks start on Monday in Vietnam time; a student's score is the sum of all awarded points in the filter scope; students without awards are in the 0-49 band; responses carry `Cache-Control: no-store`.
- **Overlap**: none with teammates' files. The existing `/admin/dashboard` overview is unchanged.

## Polish

- **Security pass**: `tests/integration/adminAccessMatrix.test.ts` runs all 34 administration operations as no token, student, manager, disabled administrator and administrator, and fails when a route file declares a route the matrix does not list. Passwords and hashes are asserted absent from audit values and the audit response. Import permission is checked after the upload is read (D-018).
- **Blocked, needs a human with Docker**: T080 to T082 (real-mode baseline of spec 003), T087 (real-mode quickstart, `admin_schema.sql` twice, `admin_schema_test.sql`, `samples/timing-check.ps1`).
- **No server docs to update**: the server has no README listing routes or env vars (T084); controllers carry the JSDoc.

- **Gates at the last commit**: server `npm test` 290 tests (289 pass, 1 skipped, 0 fail); client `npx eslint .` clean, `npx tsc --noEmit` clean, `npm run test` 76 files / 556 tests pass, `npm run build` compiled.

## Found in the first real-mode run

- **Forwarder allowlist** (`src/client/src/libs/backend-path.ts`, shared with the hub and profile groups): the new admin paths (`admin/permissions`, `admin/audit-logs`, `admin/imports/*`, `admin/activity-categories/*`, `admin/score-criteria/*`, the four `admin/reports/*`) were missing, so real mode answered 404 from Next without reaching the backend. Added, with a test that scans the admin services for every `/admin/...` path so a future endpoint cannot be forgotten. Mock mode never passes through the forwarder, which is why no earlier test caught it.

## Semester and organization lookups (D-021)

- **Contract**: 1.4.0. New `GET /admin/semesters`; `GET /admin/organizations` is now implemented (read-only) and documents `400`.
- **Database**: no change (SELECT over `Semester` and `Organization`).
- **Not verified against a real database**: `AdminLookupRepository` SQL (`Semester.quarter_academic_year`, `starts_at`, `ends_at`; `Organization.name`, `type`, `is_active`) was written from `schema.sql`, not executed. Check the semester `name` and `isCurrent` against the seeded semester (`20261`, `12026`, 2026-09-01 to 2027-01-31).
- **Overlap**: `libs/backend-path.ts` (forwarder allowlist, shared) gained `admin/semesters` and `admin/organizations`; the organizations endpoint belongs to the organizations area of the contract, but only the list is implemented here.
