# Implementation Plan: Activity Registration

**Branch**: `feat/activity-registration` | **Date**: 2026-11-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `src/specs/006-activity-registration/spec.md`

## Summary

One vertical slice for UC-10..UC-14. The backend adds a `RegistrationService` (rules, HTTP-free) over a `RegistrationStore` (PostgreSQL in production, in-memory fake in tests), a controller, three routers and an idempotent schema add-on. The frontend adds a `registrations` feature (service contract → real HTTP implementation, MSW handlers as the network-level mock, DTO/domain types, mappers, hooks, components) and four pages: open activities, activity detail with register / join waiting list, My Registrations, and the manager's Registration Management.

## Technical Context

**Language/Version**: TypeScript (server: Node 26, ESM, `--experimental-strip-types` via `node --test`; client: TypeScript 5, Next.js 16 App Router, React 19)

**Primary Dependencies**: server: Express 5, `pg`, `jsonwebtoken` (existing); client: existing API client, MSW 2, Vitest, Testing Library. No new dependency.

**Storage**: PostgreSQL `myHCMUS` (`schema.sql` + new `registration_schema.sql`)

**Testing**: server `node --test` (unit + integration over an in-process app with fakes); client Vitest + MSW (`src/mocks/node.ts`)

**Target Platform**: Docker Compose (db, server, client); browser

**Project Type**: web application (`src/server`, `src/client`, `src/db`)

**Performance Goals**: an activity list of ≤ 200 published activities in one response; a registration in one transaction of ≤ 10 statements

**Constraints**: capacity never exceeded under concurrency; strict FIFO; mock/real switch by configuration only

**Scale/Scope**: course project scale (hundreds of activities, thousands of students)

## Constitution Check

| Principle | How the plan complies |
|---|---|
| Server I. Architecture — docs alignment, clear interfaces, logic separate from HTTP | Rules live only in `RegistrationService`; `RegistrationController` maps outcomes to responses; storage behind `RegistrationStore`/`RegistrationTx` interfaces; follows the Hub feature's layering |
| Server III. Workflow — reviewed spec, acceptance criteria | spec.md + this plan + tasks.md precede code; acceptance scenarios map to tests in tasks.md |
| Server IV. Testing — business logic and critical workflows tested | unit tests for every rule (FakeRegistrationStore), integration tests over HTTP, a concurrency test for the last seat |
| Server V. Security & integrity — validated input, authorization, schema changes consider existing data | ids, body and query validated in `validateRegistrationRequest`; permission middleware + ownership/assignment checks in the service; `registration_schema.sql` only adds nullable/defaulted columns and backfills session links |
| Server V. Simplicity | no new dependency; manager edits other than cancellation deferred to Activity Management |
| Client I. App Router + TS | pages under `src/app/(protected)/student/...` and `/manager/...`, thin, delegate to the feature |
| Client II. Feature-first | everything in `src/features/registrations/{components,hooks,services,types,mappers}`; no import of another feature's internals |
| Client III. Central HTTP | only `@/libs/api-client` |
| Client IV. Service contract + mock | `RegistrationService` interface + `RealRegistrationService`; MSW handlers `src/mocks/handlers/registrations.ts` answer exactly like the backend (preferred network-level mock) |
| Client V. DTO/domain + mappers | `types/registration.dto.ts` mirrors the contract; `types/registration.ts` domain types (Date objects, unions); `mappers/registration.mapper.ts` |
| Client VI. Tokens | only existing token utilities (`text-success`, `bg-surface`, …); no hard-coded colours |
| Client VII. Four data states | every list/detail renders loading (skeleton), empty, error (retry) and success |
| Client VIII. Accessibility | buttons/links with names, labelled filters, `ConfirmDialog` for confirmations, `Alert` for results |

**Exceptions (documented)**: the feature brief asks to write only new files. Wiring needs small edits in existing files: `src/server/src/app.ts` (mount routes), `src/client/src/mocks/handlers/index.ts` (register handlers), `src/client/src/libs/backend-path.ts` (+ test) (allow the new paths through the forwarder), `src/client/src/libs/navigation.ts` (switch the three nav items to available), `src/db/docker-init/00-myhcmus.sh` (apply the new SQL), `docs/api/openapi.yaml` + `docs/api/openapi-changes.md` (contract). Each edit is additive.

## Project Structure

### Documentation (this feature)

```text
src/specs/006-activity-registration/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/registration-api.md
└── tasks.md
```

### Source Code

```text
src/db/
└── registration_schema.sql                     # new: columns, RegistrationSession, queue sequence, indexes

src/server/src/
├── types/Registration.ts                       # records, views, store/tx interfaces, errors
├── helper/validateRegistrationRequest.ts       # id/body/query parsing
├── services/RegistrationService.ts             # UC-10..UC-14 rules
├── repositories/RegistrationRepository.ts      # PostgreSQL store (row locks, transactions)
├── controllers/RegistrationController.ts       # outcomes → ServiceResponse
└── routes/RegistrationRoute.ts                 # /activities, /registrations, /manager
src/server/tests/
├── helpers/registrationFakes.ts                # FakeRegistrationStore (serialized transactions, rollback)
├── unit/RegistrationService.test.ts
├── unit/validateRegistrationRequest.test.ts
└── integration/registration.test.ts

src/client/src/
├── features/registrations/
│   ├── config/content.ts
│   ├── types/{registration.dto.ts, registration.ts}
│   ├── mappers/registration.mapper.ts
│   ├── services/registration.service.ts        # interface + RealRegistrationService
│   ├── hooks/{useOpenActivities, useActivityDetail, useMyRegistrations, useManagedActivities, useActivityRegistrations}.ts
│   ├── components/…                            # pages' building blocks
│   └── index.ts
├── mocks/handlers/registrations.ts             # MSW handlers (backend-equivalent rules)
├── mocks/db/registration-store.ts              # mock activities/registrations (own storage key)
└── app/(protected)/
    ├── student/activities/page.tsx
    ├── student/activities/[activityId]/page.tsx
    ├── student/registrations/page.tsx
    └── manager/registrations/page.tsx
```

**Structure Decision**: web application; backend follows the Hub feature (route → controller → service → store interface → repository); frontend follows the `services` (hub) feature and its MSW handlers.

## Design notes

1. **Transactions in the service, SQL in the repository.** `RegistrationStore.transaction(activityId, work)` locks the activity row and hands `work` a `RegistrationTx` with small read/write operations. The service performs every check inside `work`, so the rules stay testable with the fake while the database guarantees serialization.
2. **Outcomes, not exceptions.** Service methods return discriminated unions (`{ kind: 'ok' } | { kind: 'full' } | …`), as `HubService` does; only infrastructure failures throw (→ 503).
3. **Schedule conflicts** are a two-step protocol: the first attempt answers 409 `SCHEDULE_CONFLICT` with one detail per overlap; the client shows them and resubmits with `acknowledgeConflicts: true`.
4. **FIFO promotion** runs in the cancelling transaction: free seats = `min(activity free, session free)`; walk waiting entries by `queue_sequence`, skip ineligible ones, confirm and notify until seats run out.
5. **Envelope.** The backend `ServiceResponse` envelope is used (like the hub); the client reuses `unwrapServiceResponse`, and machine codes are read from `ApiError.details[].code`, so `api-client.ts` stays unchanged.
6. **Mock data.** Activity Management is not built: the MSW store seeds deterministic activities (open, upcoming, closed, full with waiting list, multi-session with session capacity, faculty-restricted) relative to the current date, registrations for `user-001`, and assigns them to `user-002`.

## Complexity Tracking

| Violation | Why needed | Simpler alternative rejected because |
|---|---|---|
| Edits to 7 existing files (see Exceptions) | routes, mocks, forwarder allow-list, navigation, DB init and the API contract have one registration point each | duplicating them in new files would create parallel mechanisms (forbidden by the client constitution) |
