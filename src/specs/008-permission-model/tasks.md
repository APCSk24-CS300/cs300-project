# Tasks: account permission model

**Input**: [spec.md](./spec.md), [plan.md](./plan.md), [data-model.md](./data-model.md), [contracts/permission-api.md](./contracts/permission-api.md)

Paths: `S` = `src/server`, `C` = `src/client`. One commit per phase; every phase passes the gates (client eslint, `tsc --noEmit`, build, suite run alone; server `npm test`).

## Change Log

| Date | Change | Decision IDs | Files touched | Impact on tasks/plan | Commit |
|---|---|---|---|---|---|
| 2026-12-03 | Tasks generated. | D-001 to D-019 | tasks.md | T001 to T030 | 3486ea3 |
| 2026-12-03 | Analyze round 1 fixes: extended T004, T006, T011, T013, T017. | D-021, D-022, D-025 to D-029 | tasks.md | No task added or removed | c80757f |
| 2026-12-03 | Database phase: ceiling stored by code, repair inside the catalogue function. T004 to T008 done. | D-031 | tasks.md, data-model.md, pr-notes.md | No task added or removed | 421b673 |
| 2026-12-03 | Server phase done: T009 to T018. | D-006 to D-030 | tasks.md, pr-notes.md | No task added or removed | dfe1d9e |
| 2026-12-03 | Client phase done: T019 to T027. | D-012, D-024, D-032 | tasks.md, decisions.md, pr-notes.md | No task added or removed | 1202700 |
| 2026-12-03 | End-to-end checks and notes: T028 to T030. | D-007 to D-011, D-024 | tasks.md, pr-notes.md, docs-changes.md | No task added or removed | pending |

## Phase 1: Contract and documents

- [X] T001 Contract 1.8.0 in `docs/api/openapi.yaml`: new operations, fields and error codes of `contracts/permission-api.md` (FR-001, FR-005, FR-007 to FR-012, FR-014)
- [X] T002 [P] `docs/api/openapi-changes.md` section "Version 1.8.0"
- [X] T003 `npm run gen:api` into `C/src/types/openapi.gen.ts`

## Phase 2: Database

- [X] T004 [US5] `src/db/migrations/008_permission_model.sql` as in `data-model.md` (FR-001, FR-002, FR-006, FR-011, FR-018; D-008, D-015, D-019), with `apply_permission_catalogue()` and the triggers on `"UserRole"` and `"Permission"` (D-022, D-027, D-029)
- [X] T005 [US5] Docker init order: `src/db/migrate.sh` optional `MIGRATE_UNTIL`; `src/db/docker-init/00-myhcmus.sh` applies the discovery schema between 007 and 008 (D-015)
- [X] T006 [US5] `src/db/permission_model_test.sql` (rolls back): upgrade keeps every account's codes, seed ceilings and defaults, triggers refuse a code outside the ceiling, bootstrap grant, invariants, the id repair, re-run changes nothing, a role inserted for a new account copies the default, a database migrated before seeding can be seeded, a permission code cannot be renamed (FR-002, FR-006, FR-018, SC-007)
- [X] T007 [US5] Run in a throwaway container: fresh initialisation, upgrade of a database at 007, second run; record the results in `pr-notes.md`
- [X] T008 [P] `src/db/README.md`: run order, the two tables, how a later permission migration adds ceiling, default and grants

## Phase 3: Server

- [X] T009 [US3] `S/src/types/PermissionModel.ts` and `S/src/helper/permissionRules.ts`: ceiling, self, governance, departure from default, invariants (FR-007 to FR-014)
- [X] T010 [US3] Unit tests `S/tests/unit/permissionRules.test.ts`: every invariant and governance rule, three administrators
- [X] T011 [US1] Enforcement from the account set: `S/src/repositories/{IdentityRepository,SessionRepository,AdminUserRepository}.ts` and `S/src/routes/SessionRoute.ts` (FR-006, FR-017)
- [X] T012 [US1] `S/src/repositories/AccountPermissionRepository.ts`: locks, holders, read and replace a set, verify after change, audit (FR-010, FR-014 to FR-016)
- [X] T013 [US2] Create, role change, status, temporary password and import apply the rules in `AdminUserRepository`, `AdminUserService`, `AdminImportRepository`/`AdminImportService` (FR-008, FR-009, FR-012, FR-013), including `400` for a different set with an unchanged role (D-025)
- [X] T014 [US4] Role default: ceiling in the response, default edit rules, preview and apply in `AdminRoleRepository`, `AdminRoleService` (FR-003 to FR-005)
- [X] T015 [US1] Controllers, routes and `S/src/app.ts` wiring for the account permission and default application operations (D-012, D-013)
- [X] T016 [US1] Repository tests with a recording query: lock order, ROLLBACK on a broken invariant and on a failed audit write, one audit row per change `S/tests/unit/AccountPermissionRepository.test.ts` (FR-015, FR-016)
- [X] T017 [US1] Fakes and integration tests through `createApp` with `assertMatchesContract` for every changed and new operation `S/tests/integration/permissionModel.test.ts`, including a revoked code refused on an administration, a manager (007), an AI and a hub route and absent from both session routes, and the import rules (FR-012, FR-017, SC-001 to SC-006)
- [X] T018 [US3] Access matrix `S/tests/integration/permissionAccessMatrix.test.ts`: student, manager, administrator without and with `administrators.manage`, disabled administrator; the 006 and 007 matrices pass

## Phase 4: Client

- [X] T019 [US1] Types, DTOs, mappers, service and error messages in `C/src/features/admin-users`, `C/src/libs/error-messages.ts` (FR-019)
- [X] T020 [US1] Mock database and handlers with the same rules `C/src/mocks/{db,handlers}`; session permissions from the account set (FR-017)
- [X] T021 [P] [US1] `C/src/features/admin-users/components/PermissionChecklist.tsx`: ceiling only
- [X] T022 [US1] Account page: edit the account's permissions, read-only with reason (FR-010, FR-013, FR-019)
- [X] T023 [US2] Create review and role change: pre-filled, editable, saved as reviewed (FR-008, FR-009)
- [X] T024 [US4] Role defaults editor with read-only ceiling and the apply dialog (FR-001, FR-003 to FR-005)
- [X] T025 [US1] Tests of the account editor and mock handlers: 401, 403, empty, error, pending, double submit, axe (FR-020)
- [X] T026 [US2] Tests of create and role change: default pre-filled, saved set equals reviewed set, nothing outside the ceiling offered (SC-003)
- [X] T027 [US4] Tests of the defaults editor and apply dialog, axe (FR-020)

## Phase 5: End-to-end checks and notes

- [X] T028 Real mode in a throwaway stack: `/health`, sign-in, a revoked permission refused on the next request, last-holder refusal, apply default, audit entries (`quickstart.md`)
- [X] T029 `pr-notes.md`: Supabase apply step, overlaps, provisional decisions, manual checks, design-doc issue
- [X] T030 `docs-changes.md` for the design documents that do not describe the new tables

## Dependencies and execution order

Phase 1 → 2 → 3 → 4 → 5. Inside phase 3: T009 → T010; T011 and T012 → T013, T014 → T015 → T017, T018. Inside phase 4: T019 and T020 → T021 → T022 to T024 → T025 to T027.

## Implementation strategy

US1 to US3 are the minimum: enforcement, reviewed sets and governance. US4 and US5 complete the upgrade and the defaults.
