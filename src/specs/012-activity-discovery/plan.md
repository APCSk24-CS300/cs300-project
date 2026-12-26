# Implementation Plan: Activity Discovery

**Branch**: `007-activity-discovery` | **Date**: 2026-12-02 | **Spec**: [spec.md](./spec.md)

**Input**: UC-04/UC-05 requirements, Activity Registration detail integration, and deploy branch Supabase baseline.

## Summary

Provide searchable activity discovery, public activity details, and student Follow/Unfollow while preserving the Activity Registration panel. Use Activity Management's canonical persistence fields and reconcile legacy Discovery columns in a transaction. Deploy's migrations establish the core schema and `app_runtime` grants first; Activity Registration, Discovery, canonical alignment, and the new eligibility-year runtime grants follow in timestamp order. Keep anonymous responses free of caller-specific registration or Follow data. Public details for activities cancelled after publication remain readable.

## Technical Context

**Language/Version**: TypeScript 5 (client), TypeScript 6 / Node.js 22 (server), SQL (PostgreSQL 17)

**Primary Dependencies**: Next.js 16, React 19, Express 5, `pg`, existing session/auth middleware, MSW, Vitest/Testing Library

**Storage**: PostgreSQL managed through ordered Supabase SQL migrations; local Docker initialization remains supported through `db/docker-init/00-myhcmus.sh`.

**Testing**: Client `tsc` and Vitest; server TypeScript and Node integration tests; migration application and rerun against PostgreSQL; manual public, Student, and Activity Manager scenarios.

**Target Platform**: Existing Next.js web client, Express API, Docker development database, hosted Supabase PostgreSQL.

**Project Type**: Web application with client, server, and database layers.

**Performance Goals**: Meet UC-04/UC-05 acceptance criteria; catalog and detail should remain responsive for the current seeded dataset.

**Constraints**: Public read-only details; student-only registration and Follow; maintain caller privacy; preserve existing Activity Registration flows; no fabricated activity content; protect existing data during schema conversion; never commit dotenv secrets.

**Scale/Scope**: Existing Activity, ActivitySchedule, ActivityEligibleYear, ActivityEligibility, ActivityScore, ActivityFollow, Registration, Semester, ActivityAnnouncement, and Notification records.

## Constitution Check

- Architecture: PASS — persistence/repository, service rules, HTTP route, and UI responsibilities remain separated and documented in `docs/`.
- Maintainability: PASS — reuse existing discovery and registration contracts/components; no new runtime dependency.
- Specification/workflow: PASS — feature requirements and clarified cancellation behavior are captured in `spec.md`.
- Testing: NEEDS COMPLETION — add regression/integration coverage for canonical migrations, public detail, cancellation, nullable capacity, and Follow.
- Security/data integrity: PASS WITH VALIDATION REQUIRED — optional authentication applies only to reads; mutations stay protected; migration preflights nonrepresentable/conflicting values.
- Simplicity: PASS — use additive, ordered SQL and existing UI/API layers.

**Gate result**: Planning may proceed. Implementation completion remains gated on the required tests and schema checks.

## Deployment migration order

1. `20261130074049_initial_schema.sql`
2. `20261130080000_service_hub.sql`
3. `20261130090000_ai_assistant.sql`
4. `20261201000000_app_runtime_access.sql`
5. `20261202103000_activity_registration_details.sql`
6. `20261202103100_activity_discovery_details.sql` (legacy Discovery fields)
7. `20261202103200_activity_discovery_group11_alignment.sql` (canonical shared schema)
8. `20261202103300_activity_eligible_year_runtime_access.sql` (RLS/grants for the newly introduced table)

New migration timestamps must follow the deployed baseline and preserve dependency order. The four deploy migrations and first three Activity migrations are already recorded in hosted `supabase_migrations.schema_migrations`; migration 03300 is applied and recorded as part of this pass.

## Project Structure

```text
src/
├── client/src/app/(public)/activities/[activityId]/page.tsx
├── client/src/features/activity-discovery/
├── client/src/features/registrations/
├── client/src/mocks/handlers/
├── db/activity_discovery_schema.sql
├── db/docker-init/00-myhcmus.sh
├── server/src/{controllers,helper,middleware,repositories,routes,services,types}/
├── server/tests/{integration,unit}/
├── specs/007-activity-discovery/{contracts,checklists}/
└── supabase/migrations/
```

**Structure Decision**: Extend the existing split client/server/database structure and reuse the shared Activity Registration detail component. Keep Supabase migration scripts in timestamp order with deployment runtime access before activity schema additions.

## Phase 0: Research

Resolved design decisions are recorded in [research.md](./research.md): deploy migration baseline and hosted history; canonical Group 11 field mapping; guarded legacy range conversion; anonymous response privacy; audit-backed visibility for cancelled-after-publish records; and no content seeding without authoritative activity details.

## Phase 1: Design

The shared entities and conversion rules are in [data-model.md](./data-model.md). Public catalog/detail/follow behavior is in [contracts/activity-discovery-api.md](./contracts/activity-discovery-api.md). Runnable verification scenarios are in [quickstart.md](./quickstart.md).

## Post-design Constitution Check

PASS — design reuses the approved module boundaries and schema, documents migration safety and runtime grants, and introduces no new dependencies. Test and runtime verification work remains in the implementation tasks.

## Complexity Tracking

No constitutional exceptions or additional architectural components are introduced.
