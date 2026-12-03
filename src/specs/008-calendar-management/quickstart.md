# Quickstart: Calendar Management Validation

## Prerequisites

- The active database migrations and seeds are running.
- An authenticated Student account exists.
- The Student has Confirmed, Waitlisted, followed, and Cancelled activity fixtures.
- `docs/api/openapi.yaml` includes the Calendar read/export operations and schemas.

## Contract and generation

```powershell
python .specify/scripts/python/check_prerequisites.py --json --paths-only
Set-Location src/client
npm run gen:api
Set-Location ../server
npm test
Set-Location ../client
npm run test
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
