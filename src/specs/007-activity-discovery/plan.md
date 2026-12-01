# Implementation Plan: Activity Discovery

**Branch**: `feat/functional-group-5` (feature directory `007-activity-discovery`) | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

**Input**: UC-04 and UC-05 from `docs/requirements/use-case-specifications.md`, reconciled into the feature specification and its UI clarification.

## Summary

Complete Activity Discovery for authenticated Students and Activity Managers: visible catalog, all UC-04 search/filter dimensions, detailed schedules/eligibility/score/announcements, and student Follow/Unfollow with UC-17 recipient handoff. Extend existing UI and PostgreSQL entities. Integrate with `origin/feat/activity-registration` through one shared detail response and one student detail page that retains its Register panel. Current in-tree Discovery code is a partial starting point; it does not yet satisfy the newly corrected UC-04/UC-05 scope.

## Technical Context

**Language/Version**: Client TypeScript 5, Next.js 16.4.6, React 19.3; server TypeScript 6/Node 22 ESM.

**Primary Dependencies**: Existing Next.js, Express 5, `pg`, auth/session and shared UI libraries; no new runtime package planned.

**Storage**: PostgreSQL 18, existing Activity/Follow/Announcement/Notification tables plus an additive Discovery migration for missing structured activity fields.

**Testing**: Server `node --test` with HTTP integration and PostgreSQL persistence; client Vitest/Testing Library; manual student/manager flow and accessibility review. Existing focused Discovery tests cover only a subset and must expand.

**Target Platform**: Existing Docker Compose server/database and Next.js web client; desktop and narrow mobile layouts.

**Project Type**: Web application with existing client/server/database split.

**Performance Goals**: Main catalog page loads within 2 seconds on stable connection (NFR-PER-02); 20-activity discovery task under 60 seconds (SC-001).

**Constraints**: Preserve Khoi's registration rules and Register panel; one detail route; student-only Follow writes; Vietnamese accent-insensitive search and Vietnam date/time formatting; no notification-delivery reimplementation.

**Scale/Scope**: Existing 100 seeded activities, two UC-04 actor roles, seven filter dimensions, one follow relation per student/activity, one catalog and one shared detail experience.

## Constitution Check

*Gate evaluated before research and re-evaluated after design.*

| Principle | Plan response | Gate |
|---|---|---|
| Architecture and `docs/` alignment | UC-04/UC-05, vision NFRs, BR-ACT rules, existing schema and registration branch are cited; one detail interface is designated. | Pass |
| Clear interfaces and UI/business separation | Catalog/follow rules live behind service/repository interfaces; HTTP validates boundaries; presentational UI uses hooks/services and shared components. | Pass |
| Maintainability | Reuse registration detail and panel, shared activity DTO and formatting; avoid a second competing detail route or duplicate registration rule calculations. | Pass |
| Reviewed spec and acceptance | Corrected spec is the source of design; integration tasks must close current code gaps before completion. | Pass |
| Automated and integration testing | Add missing filter, manager, announcement, notification-recipient and database tests; preserve registration regression coverage. | Pass |
| Security and data integrity | Server-side read/follow authorization, bound queries, unique follow key, additive migration with existing-row defaults, no secrets. | Pass |
| Simplicity | Extend existing entities and UI; no new client framework or delivery worker. | Pass |
| UI consistency | Student catalog/detail follow existing Activity Registration layout, cards, badges, states and Register panel placement. | Pass |
| Constitution says Flutter; repository client is Next.js | User explicitly requires existing pages/components. This plan uses the repository's working client and records the pre-existing constitution mismatch without introducing another frontend. | Documented existing mismatch |

**Post-design re-check**: Decisions R1–R6 and the data model preserve each gate. The only existing mismatch is the constitution's Flutter line; changing the app stack is outside this feature and would conflict with the user's direction.

## Project Structure

### Documentation (this feature)

```text
specs/007-activity-discovery/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/activity-discovery-api.md
└── checklists/requirements.md
```

### Source Code (repository `src/`)

```text
db/
├── schema.sql                         # existing entity definitions, retained
└── activity_discovery_schema.sql      # planned additive fields/indexes
server/src/
├── app.ts                              # compose one activity route after branch integration
├── routes/ActivityDiscoveryRoute.ts    # catalog and follow; shared detail delegated to Registration
├── controllers/ActivityDiscoveryController.ts
├── services/ActivityDiscoveryService.ts
├── repositories/ActivityDiscoveryRepository.ts
└── types/ActivityDiscovery.ts
server/tests/integration/activityDiscovery.test.ts
client/src/
├── app/(protected)/student/activities/{page.tsx,[activityId]/page.tsx}
├── app/(protected)/manager/activities/page.tsx
├── features/activity-discovery/{components,hooks,services,types}
├── features/registrations/components/ActivityRegistrationView.tsx  # extend existing detail, retain RegisterPanel
└── mocks/handlers/activity-discovery.ts
```

**Structure Decision**: Keep the existing split. During branch integration resolve overlapping `app.ts`, navigation, mock handler index, and activity page files by composing features. Registration keeps `/activities/open`, POST registration and the Register panel. Discovery keeps the full catalog and follow actions. There must be exactly one mounted GET detail route and one detail mock.

## Delivery sequence

1. Apply the additive schema change and seed representative topic/year/access/announcement cases while keeping existing rows readable.
2. Complete backend catalog and follow service rules, manager read authorization, all filters and accent-insensitive search; expose announcement and score detail fields.
3. Merge the registration branch into the feature integration branch and compose a single detail controller/DTO and page; preserve its registration panel and all registration mutations.
4. Extend catalog and detail UI from existing components; handle filter validation, loading/empty/error, Follow state, Vietnam time, keyboard and narrow layouts.
5. Wire current follower membership to UC-17 event handling without taking over UC-17 delivery; document the event/recipient contract.
6. Run the quickstart scenarios and relevant server/client/database and registration regression checks.

## Complexity Tracking

None introduced beyond the additive schema required by UC-04 and the shared detail composition required by the two overlapping functional groups.
