# Decisions: account permission model (spec 008)

## Change Log

| Date | Change | Decision IDs | Files touched | Impact on tasks/plan | Commit |
|---|---|---|---|---|---|
| 2026-12-03 | Specification written and clarified | D-001 to D-019 | spec.md, data-model.md, decisions.md | New feature | pending |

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
