# Calendar API Contract

The implementation must update `docs/api/openapi.yaml` before server or client code. The contract below is a design target.

## Read calendar

`GET /calendar`

- Authentication: bearer token required.
- Ownership: derive the student identity from the authenticated subject. Do not accept another student's identifier.
- Role: Student only.
- Response: `{ success: true, data: CalendarView }`.
- `CalendarView` contains `timezone`, `entries`, and no records belonging to another student.
- `entries` contains Confirmed and Waitlisted registrations, plus any activity currently followed by the student that has an available schedule, whether or not the student has a registration.
- Cancelled and unavailable entries are omitted.
- Conflict flags are calculated only from Confirmed entries.
- 401: unauthenticated.
- 403: authenticated non-student or forbidden account.
- 503: calendar data unavailable.

## Export calendar

`GET /calendar/export`

- Authentication: bearer token required.
- Ownership: derive the student identity from the authenticated subject.
- Role: Student only.
- Response `200`:
  - `Content-Type: text/calendar; charset=utf-8`
  - `Content-Disposition: attachment; filename="myHCMUS-calendar.ics"`
  - `Cache-Control: no-store`
  - `X-Content-Type-Options: nosniff`
  - Body: RFC 5545 iCalendar bytes.
- Export only Confirmed sessions/windows.
- Serialize `DTSTART` and `DTEND` as UTC timestamps with the `Z` suffix, preserving the instants from the Vietnam-time schedule.
- No eligible Confirmed entries: return a valid calendar body with no VEVENT entries.
- 401: unauthenticated.
- 403: authenticated non-student or forbidden account.
- 503: source data unavailable or export generation failed; return JSON `ErrorResponse`, not partial file bytes.

## Contract constraints

- The current contract's `{ success, data }` envelope applies to JSON read responses and `ErrorResponse` applies to JSON failures.
- File responses are binary `text/calendar` responses and must not use the JSON success envelope.
- OpenAPI must include schemas for `CalendarView`, `CalendarEntry`, status, export headers, and errors.
- The frontend must not call an unregistered endpoint or substitute mock/calendar data in real mode.
