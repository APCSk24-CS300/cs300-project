# Implementation Plan: System Administration (Users & Permissions, Configuration, Reports)

**Branch**: `feat/system-admin` (the git branch in use; the feature directory and spec number are `006-system-admin`) | **Date**: 2026-11-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `src/specs/006-system-admin/spec.md` (UC-29, UC-30, UC-31)

## Summary

Build the full administrator area end to end. `docs/api/openapi.yaml` v1.2.0 already defined the `/admin/*` operations (this feature raises it to 1.4.0 with `GET /admin/semesters`), so the work is mostly (1) a small contract update first, (2) one additive database migration, (3) a new `/api/v1/admin/*` surface in `src/server` that does not exist yet, and (4) extending the existing client `admin-users` feature plus two new screens (System Configuration, System Reports) and a small audit-trail view.

Approach, in this order (constitution Principle II):

1. **Contract** (`docs/api/`): close the API gaps (typed report responses, import templates and row results, safeguard error codes, impact fields, credentials in the import result, `initialPassword`/`mustChangePassword`), update `openapi-changes.md`, bump the version.
2. **Database** (`src/db/admin_schema.sql`): additive, idempotent migration (versions for ETag, one role per account, category active flag, import sessions, audit protection, new permission codes, `must_change_password`), added to the Docker init order and `src/db/README.md`.
3. **Server**: routes → controllers → services → repositories for users, roles/permissions, faculties, categories, criteria and policy versions, imports (CSV/XLSX), audit logs, reports. Contract envelope (`{ success, data }` / `ErrorResponse`), `If-Match`/`ETag`, permission checks from the database on every request, one transaction per write that includes its audit entry.
4. **Client**: extend `features/admin-users` (edit, role, status, role-permission editing, import wizard), add `features/admin-config` and `features/admin-reports` (plus an audit-trail view), MSW handlers that mirror the server, regenerate types.
5. **Verification**: contract tests on both server responses and MSW handlers against the same OpenAPI file, then the 003 T105 real-mode walkthrough and a manual end-to-end run against Docker.

## Technical Context

**Language/Version**: TypeScript. Server: ESM run directly by Node with no build step (`tsconfig` strict, `.ts` import suffixes). Client: Next.js 16, React 19.

**Primary Dependencies**: Existing: Express 5, `pg`, `jsonwebtoken`, `bcrypt`, `body-parser`; client `zod`, `react-hook-form`, Tailwind v4, Vitest, MSW. **New (to justify, see research R9)**: server `busboy` (multipart upload), `csv-parse` (CSV), `read-excel-file` (XLSX), dev `ajv` + `yaml` (OpenAPI contract check); client dev `ajv` + `yaml` for the mock contract check. Versions are pinned at install time after checking advisories (same practice as the 16.4.6 Next.js upgrade in 003).

**Storage**: PostgreSQL (existing schema + one new additive migration `admin_schema.sql`); no new service.

**Testing**: Server `node:test` with in-memory fakes (`tests/helpers/fakes.ts`) and a new OpenAPI response validator helper; repository SQL covered by a manual SQL test script `src/db/admin_schema_test.sql` in the style of `hub_schema_test.sql` (never run by Docker init). Client Vitest + Testing Library + MSW + axe.

**Target Platform**: Docker Compose (server :8080, pgvector Postgres :5432) and a Next.js client calling it through the same-origin `/api/backend/[...path]` forwarder.

**Project Type**: Web application (client + server + database) in one repository.

**Lookups (D-021)**: read-only `AdminLookup*` repository, service, controller and routes serve `GET /admin/semesters` and `GET /admin/organizations`; either of two permissions opens each (`anyPermission` in `RequireAdminAccess`), and the client selects use them instead of typed ids.

**Forwarder allowlist**: every new endpoint the client calls in real mode MUST be added to `C/src/libs/backend-path.ts` (the `/api/backend` forwarder refuses anything else with 404); a test scans the admin services for every `/admin/...` path.

**Performance Goals**: Report responses in under 3 seconds on the seeded dataset (SC-007); a 500-row import validated in seconds and the whole review/confirm flow under 5 minutes of administrator time (SC-003); list endpoints paginated.

**Constraints**: Server is the only authorization boundary; permissions read from the database on every request (no caching) so changes apply on the next administration request and current-user read (other routes: spec KG-01); every write plus its audit row in one transaction; migrations additive and idempotent; no change to teammates' envelopes (hub, profile); no edits to `src/db/schema_constraints_test.sql`.

**Scale/Scope**: About 5 seeded demo accounts today; design for thousands of accounts; imports up to 5,000 rows and 2 MB (configurable limits); ~34 contract operations; 3 new screens plus the baseline.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design (below).*

| Principle | Check | Result |
|---|---|---|
| I. Scoped Fullstack Ownership | Edits limited to `src/client`, `src/server`, `src/db`, `docs/api`, Docker/Compose and `.env.example`. `docs/requirements` and `docs/analysis-and-design` untouched. Auth, profile, hub and seed overlaps are limited and listed in the PR (see "Overlap" below). `schema_constraints_test.sql` untouched. | PASS |
| II. OpenAPI-First | Contract task is first; each API gap in the spec becomes a contract change, then a server task, then a client task. UC-IDs are cited per screen in the UI contract. | PASS |
| III. Single Role | One role per account, enforced in the database (unique per user) and validated on the server; UI uses a single `role` value. | PASS |
| IV. Server-Side Enforcement | New admin middleware checks token, then permission from the database, then (for writes) content type; `401`/`403` handled in the client; FE role checks stay cosmetic. Protected administration permissions cannot be removed from the administrator role. | PASS |
| V. Screen States | Each new screen has loading, empty and error states and tests for error and empty (UI contract). | PASS |
| VI. Consistent UI | Reuse shared state components, tokens, `api-client`, `zod` + `react-hook-form`, the baseline's `useAsyncResource`. | PASS |
| VII. Database & Migration Discipline | One additive, idempotent `admin_schema.sql` (pre-flight check for existing multi-role rows like `hub_schema.sql`), documented in `src/db/README.md` and the Docker init script; consistent with `docs/analysis-and-design/db`; no manual edits. | PASS |
| VIII. Contract-Tested Backend | Server tests validate responses against `openapi.yaml`; MSW handlers are checked against the same file by a client contract test. | PASS |

**Open conflict to resolve before implementation (not a violation of the constitution)**: `CLAUDE.md` still says "Do NOT edit `docs/` directly" and "no migrations framework / record doc changes in `docs-changes.md`". Constitution v2.0.0 (Principles I, II, VII) supersedes it, and Governance says `CLAUDE.md` must not contradict it. The plan follows the constitution: it edits `docs/api/` directly. The first task is a small `CLAUDE.md` alignment, or a team confirmation, before the contract edit.

**Post-design re-check**: unchanged, all PASS. The design adds a database migration and new dependencies, both justified in `research.md` (R3, R9).

## Project Structure

### Documentation (this feature)

```text
src/specs/006-system-admin/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1–R14
├── data-model.md        # Phase 1: entities, migration, state transitions
├── quickstart.md        # Phase 1: validation scenarios (mock and real)
├── contracts/
│   ├── admin-api.md     # Contract delta for docs/api, error codes, permissions, audit actions
│   └── ui-contract.md   # Screens, routes, UC-IDs, role visibility, states
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks, not created here)
```

### Source Code (repository root)

```text
docs/api/
├── openapi.yaml                    # edit first (version bump)
└── openapi-changes.md              # change-log entry

src/db/
├── admin_schema.sql                # NEW additive migration
├── admin_schema_test.sql           # NEW manual SQL checks (not run by Docker)
├── docker-init/00-myhcmus.sh       # add admin_schema.sql after hub_schema.sql
└── README.md                       # document run order, new codes, new columns

src/server/
├── src/
│   ├── app.ts                      # mount /api/v1/admin/* (users, roles, permissions, faculties,
│   │                               #   activity-categories, score-criteria, imports, audit-logs, reports)
│   ├── config/config.ts            # optional import limits (env, defaults)
│   ├── middleware/RequireAdminAccess.ts   # contract-envelope 401/403 + ACCOUNT_DISABLED
│   ├── routes/Admin*Route.ts       # one router per resource group
│   ├── controllers/Admin*Controller.ts
│   ├── services/Admin*Service.ts   # users, roles, config, imports, audit, reports
│   ├── services/import/            # parsers (csv, xlsx) and per-resource validators
│   ├── repositories/Admin*Repository.ts   # each write + audit row in one transaction
│   ├── helper/adminResponses.ts    # contract envelope + ETag/If-Match helpers
│   └── types/Admin*.ts
└── tests/
    ├── helpers/{fakes.ts,openapiContract.ts}
    ├── unit/                       # services, validators, parsers, middleware
    └── integration/admin*.test.ts  # createApp({...fakes}), response checked against OpenAPI

src/client/
├── src/features/
│   ├── admin-users/                # extend: edit, role, status, role-permissions, import wizard
│   ├── admin-config/               # NEW: System Configuration (criteria, categories, imports)
│   ├── admin-reports/              # NEW: System Reports
│   └── admin-audit/                # NEW: audit-trail list
├── src/app/(protected)/admin/{config,reports,audit,users/[userId]}/
├── src/libs/route-access.ts        # add the new admin routes (cosmetic guard)
├── src/mocks/{handlers,db}/        # new handlers + state mirroring the server rules
└── src/types/openapi.gen.ts        # regenerated (npm run gen:api)

src/docker-compose.yml, .env.example files   # only if new env vars are added
```

**Structure Decision**: Follow the existing layering on the server (routes → controllers → services → repositories, helpers, types) and the feature-folder layout on the client (`features/<feature>/{components,hooks,services,mappers,types}` with `*.service.factory.ts`). The University Services Hub (`HubRoute`/`HubController`/`ServiceLinkRepository`) is the template for ETag, audit-in-transaction and permission checks. The admin surface uses the contract envelope like `SessionController`, not the hub's legacy envelope (CLAUDE.md: new endpoints follow `openapi.yaml` exactly).

## Overlap with other functional groups (for the PR and demo)

| Group | Overlap | Post-merge check |
|---|---|---|
| Auth / session | `User.must_change_password` and the `ACCOUNT_DISABLED` code on admin routes and sign-in only; `SessionService` and `SessionRepository` now read the flag from the database instead of the hard-coded `false`; **password change moves to a new `PasswordCredentialRepository`** (the same two queries as the older store, which already wrote to the database, plus clearing the flag), wired in `app.ts`; `POST /admin/users` gains `initialPassword`; a new temporary-password re-issue operation. | Sign in as admin, student, manager; create an account, sign in with its temporary password, change it (it persists in the database and the flag clears), sign in with the new one. |
| Profile | Administrators edit the same `User` fields the profile edits; `User.version` is added; the password-change path is touched (see Auth). | Profile edit and avatar still work; an admin edit does not break a profile save. |
| University Services Hub | Shares the administrator role and the permission tables; new codes are added to the administrator role only. | Hub list and service-link admin still work for every role. |
| Seed data | New permission codes and columns are added by the migration, not by editing the seed files. | `docker compose down -v` (ask first) then up; seed users still sign in. |
| AI assistant | Uses the same permission tables (`ai.*`). Role-permission editing can change them. | Chatbot still allowed for student/manager/admin after a role-permission edit and revert. |

## Known gaps carried to the PR and demo

- **KG-01 (spec)**: disabled users, or users whose role changed, with a still-valid token can still call profile, hub and AI routes. This feature enforces status and permissions on `/api/v1/admin/*`, sign-in and the current-user context only. The auth owner fixes the rest on a `fix/` branch.
- The mock accepts CSV import files only (spec FR-035 exception); XLSX is covered by the backend tests and the real-mode run.

## Complexity Tracking

| Item | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| New server dependencies (multipart, CSV, XLSX) | UC-29/UC-30 require CSV and XLSX import; the server has no file-upload or spreadsheet support. | Hand-written parsers are error-prone (quoting, XLSX zip format) and a worse security risk than maintained libraries. |
| New database migration | The current schema cannot support single-role enforcement, versions for ETag, category active flag, import sessions, or audit protection. | None of these can be done in application code alone without losing data-consistency guarantees (BR-ADM-10). |
| Contract test helper on both server and client | Constitution VIII requires the mock and server to stay in sync with one spec. | Duplicating hand-written expected shapes would drift from `openapi.yaml`. |
