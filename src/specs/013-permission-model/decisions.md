# Decisions: account permission model (spec 008)

## Change Log

| Date | Change | Decision IDs | Files touched | Impact on tasks/plan | Commit |
|---|---|---|---|---|---|
| 2026-12-03 | Specification written and clarified | D-001 to D-019 | spec.md, data-model.md, decisions.md | New feature | 3486ea3 |
| 2026-12-03 | Analyze round 1 fixes | D-020 to D-030 | spec.md, plan.md, tasks.md, data-model.md, research.md, contracts/permission-api.md, decisions.md | T004, T006, T011, T013, T017 | c80757f |
| 2026-12-03 | Client phase: mock account sets | D-032 | decisions.md, spec.md, plan.md | T020 | 1202700 |

D-001 to D-005 are the defaults D1 to D5 given with the request. "PROVISIONAL" marks a choice made without a product answer; it is also listed in `pr-notes.md`.

## D-001 Bootstrap holder of `administrators.manage` (decided, D1)
- **Decision**: `SEED-ADMIN` (`admin@example.com`).
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-002 Revoking the right from another administrator (decided, D2)
- **Decision**: allowed only while another active holder remains.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-003 A new default never reaches existing accounts by itself (decided, D3)
- **Decision**: "apply default to existing accounts" is an explicit, separate, confirmed action.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-004 Ceilings change by migration only (decided, D4)
- **Decision**: no screen or operation writes `"RoleAllowedPermission"`.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-005 Student ceiling (decided, D5)
- **Decision**: exactly what a student holds today: `registration.create`, `appeal.submit`, `ai.chat`, `hub.services.read`, `activity.discovery.read`.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-006 Storage
- **Decision**: `"RolePermission"` stays and becomes the role default; two new tables hold the ceiling and the account sets.
- **Why**: today's rows already mean "what a new holder of the role gets"; the seed files and teammates' schema files keep working.
- **Rejected**: a new default table (every existing grant file would have to move); a JSON column on `"User"` (no foreign keys).
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-007 Codes that no document assigns clearly (PROVISIONAL, confirm with user)
- **Decision**: each ceiling is what the role holds today. So administrators cannot hold `ai.chat` or `activity.discovery.read`; managers cannot hold `hub.services.manage` or `reports.view`.
- **Why**: narrowest choice; widening later is one migration.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-008 Grants already outside a ceiling (PROVISIONAL, confirm with user)
- **Decision**: migration 008 stops and lists them; the operator removes them first.
- **Rejected**: removing them silently (breaks "keeps exactly its permissions"); keeping them (breaks the ceiling).
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-009 Other actions on another administrator (PROVISIONAL, confirm with user)
- **Decision**: disabling or enabling another administrator and reissuing their temporary password also need `administrators.manage`.
- **Why**: a reissued password hands the account, with its rights, to whoever reads it; disabling removes all of them.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-010 `administrators.manage` is never a default (PROVISIONAL, confirm with user)
- **Decision**: it cannot be put in the administrator default and "apply default" leaves it as each account has it; it is given account by account.
- **Why**: "granted by default to the bootstrap administrator only".
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-011 Departing from a default (PROVISIONAL, confirm with user)
- **Decision**: `users.manage` is enough to create an account or change a role with exactly the role default; any other set also needs `roles.manage`.
- **Why**: otherwise `users.manage` alone could hand out any permission of the ceiling.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-012 Who edits what
- **Decision**: an account's set needs `roles.manage`; a role default needs `roles.manage`; when the account or role is an administrator, also `administrators.manage`. Reading a role's ceiling and default needs `users.manage` or `roles.manage` (the create form shows them).
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-013 Error codes
- **Decision**: `422 PERMISSION_NOT_ALLOWED_FOR_ROLE` (a code outside the ceiling, or `administrators.manage` in a default); `403 ADMINISTRATORS_MANAGE_REQUIRED`; `409 SELF_PROTECTION` (existing); `409 LAST_ADMINISTRATOR` (existing, the last active administrator); `409 LAST_PERMISSION_HOLDER` (the other invariants), naming the codes in `errors`. The rule about the administrator default keeping the protected codes stays `400 ROLE_POLICY_VIOLATION` (006).
- **Check order**: token, account state, permission, validation, self, governance right, version, ceiling, invariants.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-014 Preview and apply
- **Decision**: the preview returns the role version and the accounts that would change, each with codes added and removed. Apply sends the role version (`If-Match`), the listed account ids and a reason; if the set of affected accounts differs now, `412 PRECONDITION_FAILED`.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-015 The discovery schema overwrites permission 920
- **Found**: `activity_discovery_schema.sql` inserts `activity.discovery.read` with id 920 and `ON CONFLICT (permission_id) DO UPDATE`, but 920 is `users.manage` (migration 002). On a fresh Docker database, which applies it after the migrations, `users.manage` disappears.
- **Decision**: the old file is not edited (instruction). Docker init applies migrations up to 007, then the discovery schema, then the rest; migration 008 repairs the clash and requires `activity.discovery.read` to exist.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-016 Role change resets the set
- **Decision**: changing the role replaces the set with the reviewed set of the new role. Saving the same role changes no permission.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-017 The administrator default keeps the protected codes
- **Decision**: the 006 rule on the role stays, now on the default. The new invariants protect the accounts.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-018 Audit actions
- **Decision**: `user.create` (after values include the codes), `user.role.update` (before and after include the codes), `user.permissions.replace`, `administrator.governance.update` (an account change that adds or removes `administrators.manage`), `role.permissions.replace` (a default), `role.default.apply` (one row per changed account). One row per changed record; a reason is required, and creation without one records "Account created with the reviewed permissions".
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-019 Re-running the migration
- **Decision**: an account is filled once (`"User".permissions_initialized`); the bootstrap grant happens only while nobody holds the right.
- **Link**: Change log: 2026-12-03, "Specification written and clarified".

## D-020 Finding C1: screens section
- **Decision**: spec.md lists endpoints, role visibility and loading, empty and error states per screen.
- **Why**: the project constitution requires them in every spec.
- **Rejected**: leaving them to plan.md only.
- **Link**: Change log: 2026-12-03, "Analyze round 1 fixes".

## D-021 Finding H1: the second session route
- **Decision**: `routes/SessionRoute.ts` reads the account set too.
- **Why**: `/api/auth/me` would otherwise keep reporting the role default.
- **Rejected**: removing the legacy route (needs a team decision).
- **Link**: Change log: 2026-12-03, "Analyze round 1 fixes".

## D-022 Finding H2: every path gives an account its set
- **Decision**: a trigger on `"UserRole"` copies the role default when a role is given or changed; the admin repository then writes the reviewed set.
- **Why**: legacy registration and seed files create accounts without the admin repository and must not be edited to do this.
- **Rejected**: changing `AuthRepository` (does not cover seeds or manual inserts); falling back to the default when a set is empty (an emptied account would regain rights).
- **Link**: Change log: 2026-12-03, "Analyze round 1 fixes".

## D-023 Finding H4: what the invariants refuse
- **Decision**: a change is refused when it would take the last holder of a protected code or of `administrators.manage` away; a database that is already without one can still be changed, and so repaired.
- **Why**: matches "no disable, demote or revoke may break".
- **Rejected**: refusing every change while a count is zero.
- **Link**: Change log: 2026-12-03, "Analyze round 1 fixes".

## D-024 Finding M1: what "the interface reflects it" means (PROVISIONAL, confirm with user)
- **Decision**: the session context returns the new set on the next load and refused screens show the forbidden state; navigation stays by role as today.
- **Why**: smallest change; the client does not hide navigation by permission anywhere today.
- **Rejected**: hiding navigation items per permission.
- **Link**: Change log: 2026-12-03, "Analyze round 1 fixes".

## D-025 Finding M3: same role with a different set
- **Decision**: `400 VALIDATION_FAILED`; the account permissions operation is the way to change a set.
- **Why**: one operation per purpose, and a role change keeps its meaning.
- **Rejected**: silently ignoring the set; applying it.
- **Link**: Change log: 2026-12-03, "Analyze round 1 fixes".

## D-026 Finding M2: test coverage
- **Decision**: T017 names revocation on administration, manager, AI, hub and session routes, and the import rules.
- **Why**: FR-017 says "everywhere".
- **Rejected**: relying on the shared repository alone.
- **Link**: Change log: 2026-12-03, "Analyze round 1 fixes".

## D-027 Finding H3: a database migrated before seeding
- **Decision**: ceiling triggers skip a role without ceiling rows; the catalogue steps are a re-runnable function run after such a seed. Authorization still needs a ceiling row, so it fails closed.
- **Why**: the constitution requires migrations to work on an empty database.
- **Rejected**: inserting roles from the migration (clashes with the seed files).
- **Link**: Change log: 2026-12-03, "Analyze round 1 fixes".

## D-028 Finding L1: disabled accounts and backfill audit
- **Decision**: "apply default" includes disabled accounts of the role; the backfill writes no audit rows, the bootstrap grant writes one.
- **Why**: a re-enabled account should not keep an outdated set; copying existing grants changes nothing.
- **Rejected**: one audit row per existing account.
- **Link**: Change log: 2026-12-03, "Analyze round 1 fixes".

## D-029 Finding M4: permission codes cannot be renamed
- **Decision**: a trigger refuses an update of `"Permission".code`.
- **Why**: running the discovery schema again after 008 would otherwise turn `users.manage` into another code; now it fails with a message.
- **Rejected**: editing the old schema file (forbidden).
- **Link**: Change log: 2026-12-03, "Analyze round 1 fixes".

## D-030 Finding L2 (round 2): audit of defaults copied by the database
- **Decision**: the trigger writes no audit entry; every change made through User Management or the API is audited by the application.
- **Why**: the trigger has no actor or reason, and the legacy registration surface is deprecated.
- **Rejected**: audit rows with an invented actor.
- **Link**: Change log: 2026-12-03, "Analyze round 1 fixes".

## D-031 Database phase: how the catalogue is stored and applied
- **Decision**: `"RoleAllowedPermission"` stores the permission **code**, not its id. The id-clash repair and the pre-checks live inside `apply_permission_catalogue()`. The code guard acts only once the catalogue has ceiling rows. `administrators.manage` has the fixed id 929. The function stops when `activity.discovery.read` is missing.
- **Why**: a ceiling written by code can name a permission that a later seed creates; a database seeded after migrating needs the same repair; a fixed id in the administration range cannot collide with a seed.
- **Rejected**: ceiling by permission id (needs every permission row before the migration); next free id (collides with a later seed).
- **Link**: Change log: 2026-12-03, "Database phase: ceiling stored by code, repair inside the catalogue function".

## D-032 Client phase: account sets in the mock
- **Decision**: in mock mode an account without its own entry follows its role default; the mock handlers write the entry before a default is changed through the API, at account creation and at every account change. A browser store written before this feature is upgraded once and keeps its users and edits.
- **Why**: the same visible behaviour as the server, without rewriting teammates' tests that set role permissions directly in the mock store.
- **Rejected**: copying every account at seed time (breaks the hub and AI tests of other groups); resetting stored mock data.
- **Link**: Change log: 2026-12-03, "Client phase: mock account sets".

## D-033 Merge of `dev` at `0ae2df2`
- **Decision**: in `registrations.ts` and `profilePersistence.test.ts` the version of `dev` replaces the Part A fixes (007 D-103, D-104). The two landing checks of `activityPublic.test.ts` stay as on this branch. `permission_model_test.sql` finds permissions by code, because migration 002 of `dev` no longer gives `users.manage` the id 920; it builds the old clash itself to test the repair. Migration 008 is unchanged.
- **Why**: the other group fixed the same two failures in their own files. Their two new landing checks expect 200 and get 503 without a database, on `dev` as well.
- **Rejected**: keeping both fixes (duplicate code); taking the failing checks.
- **Link**: Change log: 2026-12-03, "Merge of `dev` (`0ae2df2`)".
