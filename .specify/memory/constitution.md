# myHCMUS Constitution

## Core Principles

### I. Scoped Fullstack Ownership

- For the feature in progress, specs, plans, tasks, and code MAY create or modify files in
  `src/client/`, `src/server/`, `src/db/`, `docs/api/`, and the Docker/Compose files and
  `.env.example` files that those layers need.
- `docs/requirements/` and `docs/analysis-and-design/` are read-only context. If a requirement or
  design change appears necessary, it MUST be recorded as an issue and MUST NOT be edited in place.
- Changes to another member's functional group (for example University Service Hub, Profile, AI
  assistant, seed data) MUST be limited to what the feature requires, MUST NOT refactor or restyle
  that code, and MUST be listed in the PR description.
- Files owned by a named teammate (currently `src/db/schema_constraints_test.sql`) MUST NOT be
  edited.

**Rationale**: A feature is only useful when FE, BE, DB and contract move together; scoping
ownership by path keeps that possible without silent changes to requirements or others' work.

### II. OpenAPI-First Contract and Traceability

- Every feature, screen, and user-facing action MUST cite at least one UC-ID from
  `docs/requirements/use-case-specifications.md`.
- When an endpoint or schema is added or changed, `docs/api/openapi.yaml` MUST be updated FIRST
  (together with `docs/api/openapi-changes.md` and a bumped contract version), then the server,
  then the client. Regenerated client types (`npm run gen:api`) MUST follow the spec.
- Every data read or write MUST map to an operation (method + path) in `docs/api/openapi.yaml`,
  and request/response fields MUST match its schemas, including the `{ success, data }` envelope
  and `ErrorResponse`. Endpoints or fields MUST NOT exist in code without being in the spec.
- A missing endpoint or field ("API gap") is not a blocker: the spec MUST list it and the plan MUST
  turn it into backend tasks in the same feature. In real mode the UI MUST NOT substitute mock or
  invented data for it. The development mock MAY serve it only until the backend task lands.
- Business rules MUST follow `docs/analysis-and-design/business-rules.md`; NFRs follow
  `docs/requirements/vision-document.md`.

**Rationale**: A single contract, changed first, keeps client, server and reviewers aligned and
makes each screen verifiable against agreed requirements.

### III. Single Role per Account

- The only valid roles are `student`, `manager`, and `administrator`. No other role name
  (in particular "organizer") may appear in code, copy, types, or specs.
- Each account has exactly one role. Role is modeled as a single value (e.g., a TypeScript union
  `'student' | 'manager' | 'administrator'`), never as an array or a set of flags.
- Role-dependent UI MUST be expressed as a function of that single role value.

**Rationale**: The domain model defines exactly one role per account; multi-role logic would
introduce states the system can never be in.

### IV. Server-Side Enforcement; UI Role Checks Are Cosmetic

- The server is the sole enforcement point and MUST implement full authorization: every protected
  endpoint MUST verify the bearer token and check the required permission server-side, derived
  from the database role, and MUST NOT trust role or permission claims sent by the client.
- Frontend role checks (in components, layouts, or `proxy.ts` routing) MAY only show, hide,
  disable, or redirect UI. They MUST NOT be treated as an authorization boundary.
- The UI MUST handle `401` (re-authenticate) and `403` (show a forbidden state) gracefully even
  when it believed the action was allowed.
- Secrets, tokens, and privileged logic MUST NOT be hard-coded or exposed to client bundles beyond
  what the auth flow requires. Dev-only bypasses MUST be disabled when `NODE_ENV` is
  `production` and MUST require an explicit flag that defaults to off.

**Rationale**: Client code is fully controlled by the user; only the server can enforce access.

### V. Complete Screen States (Loading / Empty / Error)

- Every screen and every independently-loaded data region MUST implement three explicit states
  in addition to the success state:
  - **Loading**: a visible indicator (skeleton or spinner) while data is pending.
  - **Empty**: a meaningful message (and next action where relevant) when the result is empty.
  - **Error**: a user-readable message derived from `ErrorResponse`, with a retry action where
    retrying makes sense.
- Mutations (forms, buttons) MUST show pending state, prevent duplicate submission, and display
  success or error feedback.
- Specs MUST describe these states per screen, and tests MUST cover at least the error and empty
  states of each screen.

**Rationale**: Unhandled intermediate states are the most common source of broken-looking UI and
confused users.

### VI. Consistent UI and Behavior

- Screens MUST reuse shared components, layout, design tokens (Tailwind theme), and copy
  conventions; a new one-off variant of an existing pattern (button, table, form field, dialog,
  state view) MUST NOT be introduced when a shared one exists.
- Loading, empty, and error states MUST use the same shared state components across all screens.
- Logic MUST be consistent: API access goes through a single shared client/fetch layer; form
  validation uses `zod` schemas with `react-hook-form`; error mapping, date/number formatting,
  and role checks use shared helpers rather than per-screen reimplementation.
- The same action MUST behave the same way everywhere (same confirmation, same feedback, same
  navigation outcome).

**Rationale**: Consistency reduces cognitive load for users and maintenance cost for the team,
and keeps behavior predictable across roles.

### VII. Database & Migration Discipline

- Schema changes MUST live only in numbered files `src/db/migrations/NNN_<feature>.sql`, applied
  in order by `src/db/migrate.sh`, with the run order documented in `src/db/README.md`.
- Every migration MUST be idempotent and run without error on an empty database and on an
  existing one. A table `schema_migrations(name, applied_at)` records what ran, and each
  migration MUST insert its own row in the same transaction as its changes.
- A migration that has been pushed MUST NOT be edited; fix forward with a new file.
- `schema.sql`, the seed files and the pre-2.0.1 `*_schema.sql` files (`ai_schema.sql`,
  `hub_schema.sql`) MUST NOT be edited to add new changes.
- Applying a migration to the shared Supabase database is a team action: it MUST be announced
  before the push, and the time recorded in the feature's `pr-notes.md`.
- Schema changes MUST be consistent with the DB design docs in `docs/analysis-and-design/db/`. If
  a design doc must change, it MUST be recorded as an issue (Principle I).
- Databases MUST NOT be edited manually (no ad-hoc DDL or data fixes in a shared environment);
  everything required to reproduce the schema and seed data MUST be in the repository.
- Repositories MUST return plain typed values, and existence checks MUST come from the real query
  result.

**Rationale**: Every teammate's Docker database is built from these files; untracked or
non-reproducible changes break everyone's environment.

### VIII. Contract-Tested Backend

- Every backend change MUST have unit tests, and integration tests where persistence or HTTP
  behavior is involved. Server tests MUST validate responses (status, envelope, schema, error
  codes) against `docs/api/openapi.yaml`.
- The frontend MSW mock MUST be generated from, or kept in sync with, the same OpenAPI spec, using
  the same paths, envelope and status codes, so that mock and real mode behave identically.
- A change to the contract MUST NOT merge while server tests or the mock disagree with the spec.

**Rationale**: Tests tied to the spec are what stop the three layers drifting apart.

## Technology & Contract Constraints

- Frontend (`src/client`): Next.js (App Router, v16) with React 19 and TypeScript; Tailwind CSS v4;
  `zod` + `react-hook-form`; `jose` for token handling; Vitest + Testing Library + MSW for tests;
  `axe-core` for accessibility checks.
- Backend (`src/server`): Node.js with Express in ESM TypeScript run directly by Node (no build
  step); `node:test` for tests; JWT bearer authentication and bcrypt for passwords; layering
  routes → controllers → services → repositories.
- Database (`src/db`): PostgreSQL with pgvector, initialised through `src/db/docker-init`; AI
  assistant uses Gemini.
- Commands:
  - Client (in `src/client`): lint `npx eslint .`; test `npm run test`; build `npm run build`.
  - Server (in `src/server`): test `npm test`; lint: TODO(SERVER_LINT) none defined yet; build:
    none (run directly by Node).
  - Full stack (in `src`): `docker compose up --build`.
- The API contract is `docs/api/openapi.yaml` and `docs/api/openapi-changes.md`. Client types MUST
  be derived from the spec (`npm run gen:api`).
- Every service contract MUST have a real implementation that calls the shared API client. The
  mock MAY be a network-level mock (MSW handlers following the OpenAPI paths, envelope and status
  codes) that drives the real implementation. Switching mock ↔ real MUST require configuration
  only (`NEXT_PUBLIC_API_MODE`), with no change to pages or components.
- New runtime dependencies MUST be justified in the feature plan.

## Development Workflow & Quality Gates

- Spec Kit flow: `/speckit-specify` → `/speckit-clarify` (as needed) → `/speckit-plan` →
  `/speckit-tasks` → `/speckit-implement`.
- Every spec MUST contain: UC-ID references, the endpoints used, role visibility per screen,
  loading/empty/error state descriptions, and an "API gaps" section (may state "none"). Gaps MUST
  appear as backend tasks in the same feature.
- Every plan MUST include a Constitution Check covering Principles I–VIII; any violation MUST be
  justified in the plan's complexity tracking or the plan is rejected.
- Before merge, the diff MAY touch `src/client`, `src/server`, `src/db`, and `docs/api`, and:
  client lint, test and build; server tests (and lint once defined); and the contract/DB checks
  MUST all pass.
- Each feature MUST have a working end-to-end flow in real mode (`docker compose up --build`,
  `/health` check, and the feature's flows), not only in mock mode.

### Team Workflow & PR Rules

**Ownership and definition of done**

- Each member owns one functional group. A complete functional group MUST include FE + BE + DB (if
  applicable) + API (OpenAPI) + tests.
- A `fix/<feature-name>` task does NOT count as a complete functional group.

**Deadlines (submission week)**

- Everything required for submission MUST be complete and submittable by Friday 23:59. The
  designated submitter does the final check on Saturday morning and submits before 12:00 Saturday.

**Fix workflow**

- Bugs and feedback from the team MUST be handled on a `fix/<feature-name>` branch, and the fix PR
  MUST be opened before the next team meeting.

**Demo & communication**

- Anything a teammate may be unable to run (gitignored files, config changes such as `.env.local`,
  `.env.example`, config files, Docker, DB) MUST be noted in the PR description or documented in
  `docs/guides/`, AND mentioned to the team at demo.
- Any feature that may bug out or conflict/overlap with another member's feature MUST be mentioned
  at demo AND noted in the PR description with the post-merge check to perform (e.g. "after merge,
  verify AI chatbot + auth work together").
- Any change touching the DB (schema, migrations, seed, Docker DB config) MUST be explicitly noted
  in the PR description, because it affects every teammate's Docker environment.

**PR description format** (short bullets)

- What was done (optional; the PR title may suffice).
- For `fix/*` PRs: the teammate feedback being addressed (REQUIRED).
- Sensitive / gitignored files touched, DB changes, config/Docker changes, and potential conflicts
  with other features (REQUIRED whenever applicable).
- PR review MUST verify these notes are present when applicable.

## Governance

- This constitution supersedes other practices. `CLAUDE.md` and `src/client/AGENTS.md` provide
  runtime guidance and MUST NOT contradict it.
- Amendments are made through `/speckit-constitution`, reviewed in a pull request, and approved by
  at least one other team member.
- Versioning follows semantic versioning: MAJOR for removing or redefining a principle, MINOR for
  adding a principle or materially expanding guidance, PATCH for clarifications and wording.
- All PR reviews MUST verify compliance with Principles I–VIII and the Team Workflow & PR Rules;
  `/speckit-analyze` SHOULD be run before implementation to catch inconsistencies.

**Version**: 2.0.1 | **Ratified**: 2026-11-27 | **Last Amended**: 2026-12-02
