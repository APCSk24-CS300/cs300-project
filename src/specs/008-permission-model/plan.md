# Implementation Plan: account permission model

**Branch**: `feat/permission-model` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

## Change Log

| Date | Change | Decision IDs | Files touched | Impact on tasks/plan | Commit |
|---|---|---|---|---|---|
| 2026-12-03 | Plan written. | D-001 to D-019 | plan.md, research.md, data-model.md, contracts/, quickstart.md | tasks.md follows | 3486ea3 |
| 2026-12-03 | Analyze round 1 fixes: fifth permission reader, triggers, re-runnable catalogue function. | D-021, D-022, D-027, D-029 | plan.md (Design, Overlaps), research.md | T004, T011 | c80757f |
| 2026-12-03 | Database phase: ceiling stored by code, repair inside the catalogue function. | D-031 | data-model.md | T004 | 421b673 |
| 2026-12-03 | Client phase: how the mock keeps account sets. | D-032 | decisions.md | T020 | pending |

## Summary

`"RolePermission"` becomes each role's default. Migration 008 adds the ceiling (`"RoleAllowedPermission"`) and each account's set (`"UserPermission"`), copies today's grants to every account and adds `administrators.manage`. The server authorizes from the account set only, enforces ceiling, governance and invariants inside the write transaction, and audits every change. User Management edits one account, reviews the set at creation and role change, and edits defaults with a confirmed "apply to existing accounts".

## Technical Context

- **Server**: Express 5, ESM TypeScript, `node:test`; layering routes → controllers → services → repositories.
- **Client**: Next.js 16, React 19, Vitest, Testing Library, MSW, axe.
- **Database**: PostgreSQL; one migration `008_permission_model.sql`.
- **Contract**: 1.8.0, see `contracts/permission-api.md`.
- **Dependencies**: none added.
- **Constraints**: no edit of `schema.sql`, seed files or `*_schema.sql`; no shared database is touched.

## Constitution Check

| Principle | Check |
|---|---|
| I Scoped ownership | client, server, db, Docker init, docs/api only. Changes in other groups' files are listed under Overlaps. `docs/analysis-and-design/db/` does not describe the new tables: recorded as an issue in `pr-notes.md`, not edited. |
| II Contract first | contract 1.8.0 and `openapi-changes.md` before server and client; UC-29. |
| III Single role | unchanged; a set belongs to the account of one role. |
| IV Server enforcement | all rules on the server; the screen only hides and explains. |
| V Screen states | loading, empty, error, pending and double submit on every new region (FR-020). |
| VI Consistency | existing `ConfirmDialog`, `FormField`, state components, `ChangeFeedback`; one permission checklist component used by the three places. |
| VII Migrations | one idempotent numbered file with `schema_migrations`; runs on an empty database; apply step in `pr-notes.md`. |
| VIII Contract tests | `assertMatchesContract` for every operation; the mock follows the same rules and is checked against the contract. |

No violation to justify. Re-checked after design: unchanged.

## Design

**Database** (`data-model.md`): tables, triggers, backfill, bootstrap, invariant check. `docker-init` applies migrations up to 007, then `activity_discovery_schema.sql`, then the rest (D-015); `migrate.sh` gets an optional `MIGRATE_UNTIL`.

**Server**:

- `types/PermissionModel.ts`: protected codes, `administrators.manage`, change results.
- `helper/permissionRules.ts`: pure rules (ceiling, governance, self, invariants, departure from default), used by the SQL repositories and the test fakes.
- `repositories/AccountPermissionRepository.ts`: lock administrators, read holders, write an account set, verify invariants; used by `AdminUserRepository` and `AdminRoleRepository` inside their transactions. A broken rule throws and rolls back.
- `IdentityRepository`, `SessionRepository`, `routes/SessionRoute.ts`, `AdminUserRepository`: read the account set.
- Services, controllers, routes: the four new operations and the new fields and codes.
- `RequireAdminAccess` stays; it already reads on every request.

**Client** (`features/admin-users`): `PermissionChecklist` (ceiling only), used by the create review, the role change and the account page; `RolePermissionsEditor` becomes the default editor with the read-only ceiling and the apply dialog; services, mappers, types; MSW handlers and mock database follow `helper/permissionRules.ts`.

**States per screen**: account permissions (loading, error with retry, forbidden, read-only with reason, "No permissions", pending, success, conflict reload); create review and role change (same for the default and ceiling load); defaults editor (loading, empty, error, forbidden, pending); apply dialog (loading, "No account would change", list, error, changed-since-preview).

## Overlaps with other groups

| Group | Effect |
|---|---|
| Administration (006) | User Management, Create Account, role permission screens and `RolePermissionsPanel`: the role-wide editor is replaced. Role replace now edits a default. |
| Activity management (007) | manager checks read the account set; no code change in 007 routes. Part A (history) ships on this branch. |
| AI | `ai.*` codes are in the catalogue; AI permission checks read the account set through `IdentityRepository`. Behaviour unchanged; the group should re-check the chatbot after merge. |
| Auth / session | `/auth/me` (both routes) and sign-in context read the account set; accounts made by the legacy registration receive the role default through the database trigger. |
| Hub, Registration | permission checks read the account set; no code change. |
| Activity discovery | `activity.discovery.read` is in the catalogue; Docker init order changes and 008 repairs the id clash of their schema file (D-015). |

## Project Structure

```text
src/specs/008-permission-model/  spec, plan, research, data-model, contracts/, quickstart, tasks, decisions, pr-notes
src/db/migrations/008_permission_model.sql, src/db/permission_model_test.sql
src/server/src/{types,helper,repositories,services,controllers,routes}
src/client/src/{features/admin-users,mocks}
docs/api/{openapi.yaml,openapi-changes.md}
```

## Risks

- A teammate's later permission that is granted only in `"RolePermission"` reaches new accounts only, and the ceiling trigger refuses it without a ceiling row: a permission migration must add ceiling, default and account grants. Noted in `src/db/README.md` and `pr-notes.md`.
- An existing database that never ran `activity_discovery_schema.sql` must run it before 008.

## Phases

1. Contract and documents. 2. Database. 3. Server. 4. Client. 5. End-to-end checks and notes.
