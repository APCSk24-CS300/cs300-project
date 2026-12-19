# Research: Calendar Management

## Decision 1: Reuse existing registration and follow data

**Decision:** Reuse registration and follow records as the underlying calendar data sources; expose a normalized calendar through the dedicated read/export operations in Decision 2 rather than assembling existing endpoint responses in the client. Include activities currently followed by the student only when they have an available schedule; registration is not required. Do not create a persisted Calendar entity.

**Rationale:** `registration_schema.sql` defines `RegistrationSession` with composite foreign keys tying each selected schedule to the registration's activity and backfills session rows for active registrations. `RegistrationRepository` returns selected session IDs and filters student-registration reads by `r.user_id`; its compatibility path treats all activity sessions as booked when a legacy registration has no selection rows. `ActivityFollow.user_id` references `Student`, and `ActivityDiscoveryRepository.listFollowed(userId)` scopes results to that user. Migration `003_activity_management.sql` adds `access_mode` and `access_link`, but the discovery summary query aggregates schedule times and location instead of returning each session with access details; registration reads only provide selected IDs. The dedicated calendar read must assemble current selected schedules and their access information.

**Alternatives considered:** Client-side composition from the existing registration and followed-activity endpoints; rejected because those responses do not provide a complete per-session calendar model. A separate Calendar table; rejected because UC-15/16 are derived views of existing records.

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

## Decision 7: Confirmed participation windows

**Decision:** Add the idempotent migration `008_calendar_participation_windows.sql` with a `RegistrationParticipationWindow` table. It stores one or more registration-owned intervals, separate from selected `ActivitySchedule` rows, including optional location and access details. When a confirmed registration has window rows, calendar read/export returns those windows instead of activity schedule rows. The OpenAPI shape already supports `ParticipationWindow`, so no API contract change is needed.

**Rationale:** Existing `ActivitySchedule` and `RegistrationSession` records cannot distinguish flexible participation windows. `Participation` records post-activity verification and has no interval fields. The user approved this schema model before implementation; the calendar feature itself remains read-only and does not create or modify registrations or windows.
