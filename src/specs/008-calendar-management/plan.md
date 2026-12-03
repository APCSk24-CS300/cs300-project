# Implementation Plan: Calendar Management

**Branch**: `008-calendar-management` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: UC-15 - View personal activity calendar; UC-16 - Export activity calendar in `docs/requirements/use-case-specifications.md`

## Summary

Deliver the two student-facing Calendar Management use cases only: a read-only personal calendar of current authorized activity schedules (UC-15) and an optional iCalendar `.ics` export from that calendar (UC-16). Reuse existing activity, schedule, registration, selected-session, and follow data where the current schema and API are sufficient. Specify any new read/export API in OpenAPI before implementing it. Do not change registration state or integrate with an external calendar.

## Technical Context

**Language/Version**: TypeScript; existing project versions

**Primary Dependencies**: Existing Next.js App Router/React client, Express API, shared API client, PostgreSQL. No new dependency is approved by this plan.

**Storage**: PostgreSQL stores activity schedules, student registrations, selected sessions where deployed, and followed activities. The calendar is a derived read-only view; no separate calendar table is assumed.

**Testing**: Client Vitest + Testing Library; server `node:test`; API/contract tests must match `docs/api/openapi.yaml`. Add focused coverage for identity ownership, date/time conversion, conflict flags, multi-session mapping, iCalendar validity, empty/error states, and no data mutation.

**Target Platform**: Existing Next.js web client, Express API, and PostgreSQL deployment.

**Project Type**: Web application (Next.js frontend + Express backend + PostgreSQL).

**Performance Goals**: With 1,000 eligible sessions and 10 concurrent requests in a production-like test environment, calendar read and export must each achieve a 95th-percentile end-to-end HTTP response time of at most 2 seconds, measured until the complete response body is received. Use a single grouped read or bounded batch queries rather than per-entry database queries.

**Constraints**:

- Scope is limited to UC-15 and UC-16. `docs/requirements/` and `docs/analysis-and-design/` remain read-only.
- Student ownership and authorization must be enforced server-side from the authenticated identity.
- API contract changes must be written to `docs/api/openapi.yaml` before server/client implementation.
- Reuse existing registration/activity services and their interfaces; do not change unrelated registration behavior.
- Dates display as `dd/MM/yyyy`, 24-hour time, Vietnam time (UTC+7), per NFR-LOC-04.
- Export current eligible schedule data into `.ics`; do not change external calendars or emit stale/partial files.
- No eligible Confirmed entries produce a valid empty `.ics` calendar. Any activity currently followed by the student with an available schedule is display-only, whether or not the student has a registration, and is excluded from export and conflict detection.
- If a database migration is needed, follow the current constitution's numbered, ordered, idempotent migration discipline. Do not assume a schema change before verifying deployed schema and data.
- Do not add a runtime package unless implementation research demonstrates that existing platform/project utilities are insufficient and records the rationale.

**Scale/Scope**: One student calendar screen and one optional export action; no staff calendar, reminders, scheduling editor, or external synchronization.

## Constitution Check

| Principle | Plan alignment | Status |
|---|---|---|
| I. Scoped full-stack ownership | Keep all changes within calendar-required client/server/API/database paths; do not edit requirements or unrelated functional groups. | Pass |
| II. OpenAPI-first traceability | UC-15/16 are traced. Missing read/export contracts are documented; implementation remains blocked until OpenAPI is updated. | Pass after contract |
| III. Single role per account | Calendar screen is for the Student role only; do not introduce new roles or multi-role logic. | Pass |
| IV. Server-side enforcement | JWT subject owns all calendar queries and export assembly; no target student ID is accepted. | Pass |
| V. Complete screen states | Loading, empty, success, error/retry, export generating, downloaded, and blocked-download states are specified. | Pass |
| VI. Consistent UI and behavior | Reuse shared API client, UI states, date helpers, mappers, and feature-first structure. | Pass |
| VII. Database and migration discipline | No migration is planned. Existing registration, schedule, session, and follow tables remain read-only unless implementation verification proves a gap. | Pass |
| VIII. Contract-tested backend | Read/export contracts require server tests, OpenAPI response checks, export parsing, ownership tests, and mock parity. | Pass after implementation |
| Frontend constitution | Feature-first App Router/TypeScript, shared service, DTO/domain mapper, and MSW mock pattern are planned. | Pass |

## Project Structure

### Documentation (this feature)

```text
src/specs/008-calendar-management/
├── spec.md
├── plan.md
└── task.md
```

### Expected implementation areas

```text
src/client/src/app/(protected)/student/              # My Calendar page, route to confirm in planning
src/client/src/features/calendar/                    # Calendar components, hooks, service, types, mappers
src/client/src/libs/                                 # Reuse shared API/date helpers only where appropriate
src/server/src/routes/                               # Authenticated calendar read/export routes
src/server/src/controllers/                          # HTTP and download response mapping
src/server/src/services/                             # Calendar event assembly and export behavior
src/server/src/repositories/                         # Current authorized schedule/registration reads
src/server/tests/                                    # Unit and integration/contract tests
src/client/src/mocks/                                # OpenAPI-aligned calendar mock/handlers
docs/api/openapi.yaml                                # Calendar read and export contracts, before code
src/db/migrations/                                   # Only if required by verified schema gaps
```

**Structure Decision**: Follow the existing `features/activities` and `features/registrations` client patterns and the server route → controller → service → repository layering. Reuse registration data contracts where sufficient. Final endpoint paths, route location, DTO shapes, and whether a database migration is needed remain planning outputs, not assumptions in this document.

## Delivery Sequence

1. **Foundation and contract review**: Verify deployed schema/migrations and existing `GET /registrations/me` and `GET /activities/me/followed` response data. Followed entries are display-only; no eligible Confirmed entries produce a valid empty `.ics`. Identify existing date/time and `.ics` utilities before choosing an implementation.
2. **Contract first**: Define the authenticated calendar read model and export/download response in OpenAPI, including ownership, errors, UTC `DTSTART`/`DTEND` encoding, and cache/download behavior. Update mock contracts before code.
3. **US1 - View personal calendar**: Implement a student-only, server-authorized calendar data read and accessible UI with current status, actual per-session ranges, conflict flags, period/view changes, and loading/empty/error states.
4. **US2 - Export calendar**: Generate a valid `.ics` file from current eligible records, keeping separate sessions distinct and preserving times, location/access details, and UTC `DTSTART`/`DTEND` instants; provide download and failure feedback.
5. **Verification**: Run focused client/server/contract tests, validate `.ics` output with an independent parser or standards-focused fixtures, and confirm viewing/export do not mutate source records.

## Decisions and Blockers to Resolve

- Confirm whether active deployed schema/migrations provide selected sessions and flexible participation windows needed by UC-15/16. The base schema contains `ActivitySchedule`, `Registration`, and `ActivityFollow`; the active deployment path for registration-session data must be checked.
- Any activity currently followed by the student with an available schedule counts as a display entry, whether or not the student has a registration; it is excluded from export and conflict detection. Waitlisted registrations are display-only and also excluded from export and conflict detection.
- UC-16 empty-export behavior is fixed: generate a valid empty `.ics` calendar.
- `.ics` time-zone encoding is resolved: serialize `DTSTART` and `DTEND` as UTC timestamps with the `Z` suffix, preserving the instants from the Vietnam-time schedule.
- No dedicated calendar path was found in the OpenAPI contract. Endpoint path(s) and response shapes must be approved in the contract before implementation.

## Complexity Tracking

No new dependency, persistent Calendar entity, external calendar integration, or schema change is approved by this plan. A derived read model and generated file are preferred unless verified requirements/data gaps require an approved design change.
