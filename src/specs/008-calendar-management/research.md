# Research: Calendar Management

## Decision 1: Reuse existing registration and follow data

**Decision:** Use `GET /registrations/me` for registration status and selected sessions, and `GET /activities/me/followed` for activities currently followed by the student. Include followed activities only when they have an available schedule; registration is not required. Do not create a persisted Calendar entity.

**Rationale:** The database already has `Registration`, `RegistrationSession`, `ActivitySchedule`, and `ActivityFollow`. The existing API returns registration and followed activity state, but the calendar contract must verify that selected sessions expose location/access details and current schedules.

**Alternatives considered:** A dedicated aggregation endpoint without existing reads; rejected for now because no implementation data gap is proven. A separate Calendar table; rejected because UC-15/16 are derived views of existing records.

## Decision 2: Read/export operations

**Decision:** Add dedicated `GET /calendar` and `GET /calendar/export` operations to OpenAPI because existing endpoints do not provide one consistent calendar model or an `.ics` download contract.

**Rationale:** The dedicated read can return normalized calendar entries for a single authenticated student. The dedicated export can produce the server-built file from the latest current records and protect owner scope.

**Alternatives considered:** Client-side assembly from `/registrations/me` and `/activities/me/followed`; rejected as the primary design because an export then depends on browser-visible source data and may diverge from server authorization/freshness. Reusing only existing endpoints; deferred because their response coverage must be confirmed in contract and implementation.

## Decision 3: Eligibility and status

**Decision:** Confirmed registrations are calendar and export eligible. Any activity currently followed by the student with an available schedule is a calendar-only display entry with Followed status, whether or not the student has a registration. Waitlisted registrations are calendar-only display entries with Waitlisted status. Cancelled and unavailable schedules are excluded.

**Rationale:** The clarifications resolved export and conflict scope. BR-REG-17 permits Waitlisted and followed entries in the calendar, while the clarified export and conflict behavior limits them from export and overlap detection.

**Alternatives considered:** Include Waitlisted/followed entries in export or conflicts; rejected by the accepted clarification decisions.

## Decision 4: Empty export

**Decision:** Export without eligible Confirmed entries as a valid empty iCalendar document.

**Rationale:** The accepted clarification provides deterministic behavior and avoids a success/failure ambiguity.

**Alternatives considered:** Show an empty-export message and download nothing; rejected by the clarified requirement.

## Decision 5: Time and iCalendar serialization

**Decision:** Store and transport timestamps as ISO 8601 date-time values. Display in `Asia/Ho_Chi_Minh` as `dd/MM/yyyy`, 24-hour time. Serialize exported `DTSTART` and `DTEND` as UTC timestamps with the `Z` suffix, preserving source instants; implement a standards-valid iCalendar document without adding a new runtime package unless needed.

**Rationale:** Existing project code already uses `Asia/Ho_Chi_Minh`, and PostgreSQL timestamps are `TIMESTAMPTZ`. `UTC` serialization avoids ambiguous local conversion, while the API can retain source ISO instants.

**Alternatives considered:** Fixed UTC+7 strings without UTC offsets; rejected because it is ambiguous and not standards-aligned for calendar consumers.

## Decision 6: Conflict detection

**Decision:** Detect pairwise interval overlaps only among distinct Confirmed entries. Adjacent intervals do not overlap. Multi-date and flexible-window intervals use their full start/end ranges.

**Rationale:** This is testable and follows UC-15 while avoiding waitlist/followed registration changes.

**Alternatives considered:** Conflicts for every displayed status; rejected by clarification.
