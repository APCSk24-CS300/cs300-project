# Implementation Plan: Notification Management

**Branch**: `009-notification-management` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/src/specs/009-notification-management/spec.md`

## Summary

Implement UC-17 as a full-stack notification inbox for Students and Activity Managers. The design reuses the existing `Notification` and `NotificationDelivery` tables, adds generic target and idempotency fields through a numbered migration, exposes OpenAPI-defined inbox/read/retry operations, and connects the existing shared API client and MSW mock. Source business transactions remain responsible for triggering notifications; UC-17 only creates, lists, reads and retries notification delivery.

## Technical Context

**Language/Version**: TypeScript, Next.js 16 / React 19 frontend; Node.js ESM / Express backend

**Primary Dependencies**: Existing shared API client, JWT bearer auth, PostgreSQL `pg`, MSW, Vitest, Testing Library, axe-core, `node:test`

**Storage**: PostgreSQL tables `"Notification"` and `"NotificationDelivery"` with one numbered migration

**Testing**: Vitest + Testing Library + MSW for client; `node:test` for backend unit/integration; DB constraint tests for migration

**Target Platform**: Responsive web application

**Project Type**: Full-stack web application

**Performance Goals**: Inbox of 1,000+ notifications is paginated; 1,000-recipient event notification creation remains batch-capable and does not hold the source business transaction longer than necessary

**Constraints**: Email is external and best-effort; in-app state is authoritative; no notification API may expose another recipient's private data; no runtime dependency is required

**Scale/Scope**: Student and manager inboxes, unread/read state, email retry, three UC-17 user journeys

**UC-17 API Operations**: `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/{notificationId}/read`, `POST /notifications/{notificationId}/delivery/retry`

**Email Delivery**: Use an external email adapter with at most 3 attempts per `NotificationDelivery` row; `pending` -> `retrying` -> `sent` or `exhausted`. Email failure never rolls back in-app notification or source transaction state.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Plan response |
|---|---|---|
| I. Scoped Fullstack Ownership | Pass | Modify only feature-owned FE/BE/DB/API files; source emitters are shared integration points only |
| II. OpenAPI-First Contract | Pass | Add UC-17 operations and schemas to `docs/api/openapi.yaml` before runtime code |
| III. Single Role per Account | Pass | Use `student` and `manager` from authenticated account context only |
| IV. Server-Side Enforcement | Pass | Filter every inbox query and read/retry mutation by authenticated `sub` plus account scope |
| V. Complete Screen States | Pass | Inbox and notification detail must have loading, empty, error and success states |
| VI. Consistent UI | Pass | Use shared layouts, API client, error mapping and existing state components |
| VII. Database & Migration Discipline | Pass | Add idempotent `008_notification_management.sql`; do not edit `schema.sql` or named-teammate DB files |
| VIII. Contract-Tested Backend | Pass | Contract tests, backend tests and MSW mock stay synchronized |

## Project Structure

### Documentation (this feature)

```text
src/specs/009-notification-management/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── notification-api.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── client/src/
│   ├── app/
│   ├── features/notifications/
│   ├── libs/api-client.ts
│   └── mocks/handlers/
├── server/src/
│   ├── routes/NotificationRoute.ts
│   ├── controllers/NotificationController.ts
│   ├── services/NotificationService.ts
│   ├── repositories/NotificationRepository.ts
│   └── helper/notificationNotices.ts
└── db/migrations/008_notification_management.sql

docs/api/
├── openapi.yaml
└── openapi-changes.md
```

**Structure Decision**: Use the existing Next.js client and Express/PostgreSQL server monorepo, with a dedicated notification feature following the route → controller → service → repository layering.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| None | No constitution violations identified | — |

## Post-Design Constitution Re-check

*GATE: Re-evaluate after Phase 1 design.*

| Principle | Status | Evidence |
|---|---|---|
| I. Scoped Fullstack Ownership | Pass | Data, contract, backend, frontend and tests are in allowed feature paths |
| II. OpenAPI-First Contract | Pass | `contracts/notification-api.md` defines the operations that must be added to `docs/api/openapi.yaml` before runtime implementation |
| III. Single Role per Account | Pass | Inbox ownership is derived from `sub` and role-specific scope; no role array is introduced |
| IV. Server-Side Enforcement | Pass | Repository/filter and controller/service authorization tasks are included in the design |
| V. Complete Screen States | Pass | Loading, empty, error and success are explicit in the quickstart and requirements |
| VI. Consistent UI | Pass | Shared API client and existing UI/state patterns are designated |
| VII. Database & Migration Discipline | Pass | A numbered, idempotent migration is defined; prohibited files remain untouched |
| VIII. Contract-Tested Backend | Pass | Contract, unit, integration and MSW synchronization are included in validation |
