# Quickstart: Calendar Management Validation

## Prerequisites

- The active database migrations and seeds are running.
- An authenticated Student account exists.
- The Student has Confirmed, Waitlisted, followed, and Cancelled activity fixtures.
- `docs/api/openapi.yaml` includes the Calendar read/export operations and schemas.

## Contract and generation

Calendar read and export use `GET /api/v1/calendar` and
`GET /api/v1/calendar/export`; the authenticated identity is the only owner
input. The export response is a `text/calendar; charset=utf-8` attachment named
`myHCMUS-calendar.ics`, with `Cache-Control: no-store`. Mock mode serves the
same iCalendar bytes and download headers through the calendar MSW handler.

```powershell
python .specify/scripts/python/check_prerequisites.py --json --paths-only
Set-Location src/client
npm run gen:api
npm test -- src/features/calendar/components/calendar.test.tsx src/features/calendar/components/calendar-export.test.tsx src/features/calendar/services/calendar.service.test.ts src/mocks/handlers/calendar.test.ts src/libs/backend-path.test.ts
Set-Location ../server
npm test
Set-Location ../client
npm test
npm run lint
npm run build
```

## UC-15 validation

1. Sign in as a Student and open My Calendar.
2. Confirm each selected session or participation window appears once with title, status, start/end, and location/access.
3. Confirm Waitlisted entries have Waitlisted status and followed entries have Followed status.
4. Confirm Cancelled/unavailable entries do not appear.
5. Confirm only overlapping Confirmed intervals are flagged.
6. Confirm changing period/view updates entries and loading/empty/error states remain usable.
7. Confirm viewing data does not change registration, session, follow, or external-calendar state.

### Participation-window support

Migration `008_calendar_participation_windows.sql` adds the registration-owned time-window source. Apply it with `sh src/db/migrate.sh` after the registration schema, then ensure the registration workflow populates `RegistrationParticipationWindow`; calendar read and export map confirmed windows separately from selected sessions. The existing CalendarEntry OpenAPI contract already permits `ParticipationWindow`, so no response-shape change is required.

## UC-16 validation

1. Select Export Calendar.
2. Confirm the browser receives `text/calendar` attachment bytes with `Content-Disposition` and `no-store`.
3. Parse the `.ics` file and confirm each exported Confirmed session/window is one distinct `VEVENT`.
4. Confirm title, UTC `DTSTART`/`DTEND` timestamps preserving Vietnam-time instants, and current location or access details.
5. Confirm Waitlisted and followed entries are absent.
6. Confirm no eligible Confirmed entries produces a valid `.ics` with zero `VEVENT` entries.
7. Confirm export failure returns a retryable JSON error and never partial/corrupt file bytes.

## Authorization validation

- Unauthenticated read/export requests return 401.
- Non-students and disallowed accounts cannot access personal calendar operations.
- Requests cannot supply a target student ID to read or export another student's data.
- Verify the Student subject from the bearer token is passed to the calendar store; neither endpoint accepts an owner query or path parameter.

## PostgreSQL performance benchmark

Set `CALENDAR_PERFORMANCE_DATABASE_URL` to a disposable PostgreSQL test database, then
run `node --test tests/performance/calendar-performance.test.ts` from `src/server`.
The benchmark creates a uniquely named isolated schema, seeds 1,000 confirmed
sessions, measures 10 concurrent requests per endpoint through complete response
bodies, and drops the schema afterward. It asserts p95 <= 2 seconds for both
calendar read and export. The test is skipped when the environment variable is
unset; do not treat the former in-memory benchmark results as PostgreSQL results.

## Verification record

- The focused client UC-15/UC-16 suite passed: CalendarView/export UI, real/mock services, MSW export handler, and backend path allowlist (33 tests).
- The focused server UC-15/UC-16 suite passed: calendar read integration, export contract, generation, and source selection (8 tests).
- The PostgreSQL-backed performance test was not measured in this environment because `CALENDAR_PERFORMANCE_DATABASE_URL` is not configured. Run the benchmark above in a disposable PostgreSQL test database before claiming SC-007 performance results.
- The client production build and ESLint passed. The full client test suite reported 991 passing and 7 failing tests outside Calendar Management (Activity Discovery and SideNav). The full server suite reported 671 passing and 2 failing tests in `activityPublic.test.ts` (landing route returned 503).
- The real-mode Docker smoke check remains pending. `docker compose ps` could not connect to `dockerDesktopLinuxEngine` because the Docker daemon is not running, and `src/db/.env` is absent, so no services were started and `/health`, student authorization, calendar read, or export could be exercised. Start Docker Desktop and provide the database environment file before rerunning the smoke steps above.
