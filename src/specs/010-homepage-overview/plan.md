# Implementation Plan: Personalized Homepage and Overview

**Feature**: `010-homepage-overview` | **Working branch**: `feat/func-group-13` | **Date**: 2026-12-06 | **Spec**: [spec.md](spec.md)

## Summary

Complete the existing role dashboard with current, authorized overview values from registration and reporting services. Keep the dashboard read-only. Calculate student and manager metrics in pure feature logic; consume administrator reports through the existing service; give each source its own loading, error, and retry state. This branch already contains initial `OverviewData.tsx` and tests, which implementation tasks should finish rather than duplicate.

## Technical Context

**Language/Version**: TypeScript 5, React 19, Next.js 16.4.6
**Primary Dependencies**: Existing App Router, `useAsyncResource`, registration and admin-report services, centralized API client, Tailwind CSS; no new dependency
**Storage**: Existing PostgreSQL-backed service APIs or client MSW mocks; no new tables
**Testing**: Vitest 3, React Testing Library, ESLint, TypeScript checks
**Target Platform**: Signed-in browser client
**Project Type**: Feature-first web application with REST backend
**Performance Goals**: One request per independent source and period; share report result between related cards
**Constraints**: One assigned role; server-enforced scope; current year or all records until a semester source is available; no invented totals or unsupported links
**Scale/Scope**: Three protected dashboard routes and existing registration/report endpoints

## Constitution Check

| Principle | Gate and compliance |
|---|---|
| Architecture | Pass. Follow `../docs/analysis-and-design/architecture/component-diagram-fe.md`, `component-diagram-be.md`, and `container-diagram.md`. Keep business rules outside UI and HTTP in existing services. |
| Quality | Pass. Share pure projection functions and document date/status semantics. |
| Workflow | Pass. `spec.md` is Reviewed; plan traces UC-32 and its acceptance scenarios. |
| Testing | Pass. Unit tests for calculations and edge cases; UI/integration tests for role, period, empty, failure, retry, and links. |
| Security/data | Pass. Existing endpoints and route guards enforce permissions. Never request broader data to build a card. |
| Simplicity/UX | Pass. Read-only UI, no new dependency, clear empty/unavailable states and accessible controls. |

## Project Structure

### Documentation

```text
specs/010-homepage-overview/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── contracts/overview-ui.md
├── quickstart.md
└── tasks.md
```

### Source Code

```text
client/src/
├── app/(protected)/{student,manager,admin}/dashboard/page.tsx
├── features/dashboard/
│   ├── components/{RoleDashboard,OverviewData,UnavailableSection,ShortcutGrid}.tsx
│   ├── model/overview.ts                  # proposed pure projections
│   └── types.ts
├── features/registrations/{services,types,mappers}/
├── features/admin-reports/{services,types}/
├── hooks/useAsyncResource.ts
├── libs/{navigation,roles,api-client}.ts
├── mocks/handlers/{registrations,admin-reports}.ts
└── proxy.ts
```

**Structure Decision**: Extend the current dashboard feature and role routes. Existing services provide source data. A new backend endpoint or schema is not justified for this read-only overview.

## Phase 0: Research

[research.md](research.md) resolves endpoint availability, period semantics, scope, and status rules. No technical clarification remains for this scope.

## Phase 1: Design and Contracts

[data-model.md](data-model.md) defines read-only projections, [contracts/overview-ui.md](contracts/overview-ui.md) defines UI/service behavior, and [quickstart.md](quickstart.md) defines validation. No new public HTTP route is introduced.

## Post-design Constitution Check

Pass. Pure projection functions separate business rules from UI. Existing source permissions and destination guards remain authoritative. Validation covers UC-32 role, period, zero, failure, and navigation paths. No exception or new dependency.

## Complexity Tracking

No violations.
